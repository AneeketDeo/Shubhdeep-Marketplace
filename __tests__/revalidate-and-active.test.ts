import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockRevalidatePath, mockRevalidateTag, mockFrom } = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockRevalidateTag: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return { ...actual, cache: (fn: unknown) => fn };
});

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: mockRevalidateTag,
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: mockFrom,
  })),
}));

import { POST as revalidatePost } from '@/app/api/revalidate/route';
import { getProducts, getProductsPage } from '@/lib/actions/products';

function signPayload(secret: string, timestamp: string, body: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${body}`)
    .digest('hex');
}

describe('Phase 4: IMS Revalidate Webhook & is_active Filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.REVALIDATE_WEBHOOK_SECRET = 'test-webhook-secret';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.USE_COLUMN_CATALOG_ONLY = 'true';
  });

  it('rejects requests with missing secret, expired timestamp, or invalid HMAC signature', async () => {
    const body = JSON.stringify({ productIds: ['p1'] });
    const nowTs = String(Math.floor(Date.now() / 1000));

    const badSigRes = await revalidatePost(
      new NextRequest('http://localhost/api/revalidate', {
        method: 'POST',
        headers: { 'x-ims-timestamp': nowTs, 'x-ims-signature': 'deadbeef' },
        body,
      })
    );
    expect(badSigRes.status).toBe(401);

    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleRes = await revalidatePost(
      new NextRequest('http://localhost/api/revalidate', {
        method: 'POST',
        headers: {
          'x-ims-timestamp': staleTs,
          'x-ims-signature': signPayload('test-webhook-secret', staleTs, body),
        },
        body,
      })
    );
    expect(staleRes.status).toBe(401);
  });

  it('revalidates products tag and paths on valid HMAC signature', async () => {
    const body = JSON.stringify({
      tags: ['products'],
      productIds: ['prod-1'],
      categoryIds: ['cat-1'],
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signPayload('test-webhook-secret', ts, body);

    const res = await revalidatePost(
      new NextRequest('http://localhost/api/revalidate', {
        method: 'POST',
        headers: { 'x-ims-timestamp': ts, 'x-ims-signature': sig },
        body,
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(mockRevalidateTag).toHaveBeenCalledWith('products', 'max');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/category/all');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/product/prod-1');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/category/cat-1');
  });

  it('excludes is_active === false products for storefront queries unless includeInactive is true', async () => {
    const sampleProducts = [
      { id: '1', title: 'Active Book', price: 100, stock: 5, is_active: true },
      { id: '2', title: 'Archived Book', price: 100, stock: 5, is_active: false },
    ];

    const chain: Record<string, unknown> = {
      select: vi.fn(() => chain),
      gt: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      gte: vi.fn(() => chain),
      lte: vi.fn(() => chain),
      order: vi.fn(() => chain),
      then: (resolve: (val: unknown) => void) =>
        resolve({ data: sampleProducts, error: null }),
    };
    mockFrom.mockReturnValue(chain);

    const storefrontVisible = await getProducts();
    expect(storefrontVisible.map((p) => p.id)).toEqual(['1']);

    const adminVisible = await getProducts({ includeInactive: true });
    expect(adminVisible.map((p) => p.id)).toEqual(['1', '2']);
  });

  it('paginates category products cleanly in getProductsPage', async () => {
    const sampleProducts = Array.from({ length: 5 }, (_, idx) => ({
      id: `p-${idx + 1}`,
      title: `Item ${idx + 1}`,
      price: 100 + idx * 10,
      stock: 5,
      is_active: true,
      subcategory: idx % 2 === 0 ? 'Textbooks' : 'Workbooks',
    }));

    const chain: Record<string, unknown> = {
      select: vi.fn(() => chain),
      gt: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      neq: vi.fn(() => chain),
      ilike: vi.fn(() => chain),
      gte: vi.fn(() => chain),
      lte: vi.fn(() => chain),
      order: vi.fn(() => chain),
      range: vi.fn(() =>
        Promise.resolve({ data: sampleProducts.slice(2, 4), count: 5, error: null })
      ),
      then: (resolve: (val: unknown) => void) =>
        resolve({ data: sampleProducts, error: null }),
    };
    mockFrom.mockReturnValue(chain);

    const page2 = await getProductsPage({ page: 2, pageSize: 2 });
    expect(page2.page).toBe(2);
    expect(page2.totalPages).toBe(3);
    expect(page2.totalCount).toBe(5);
    expect(page2.products.map((p) => p.id)).toEqual(['p-3', 'p-4']);
  });
});
