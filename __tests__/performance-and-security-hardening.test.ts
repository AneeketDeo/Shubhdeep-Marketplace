import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  getClientIpFromHeaders,
  resetRateLimitsForTest,
} from '@/lib/utils/rateLimit';

describe('Performance & Security Hardening Suite', () => {
  beforeEach(() => {
    vi.resetModules();
    resetRateLimitsForTest();
  });

  it('enforces sliding-window per-IP rate limiting cleanly', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.42, 10.0.0.1' });
    expect(getClientIpFromHeaders(headers)).toBe('203.0.113.42');

    expect(checkRateLimit('test:ip', { maxRequests: 2, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRateLimit('test:ip', { maxRequests: 2, windowMs: 60_000 }).allowed).toBe(true);
    const third = checkRateLimit('test:ip', { maxRequests: 2, windowMs: 60_000 });
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it('blocks Razorpay payment replay and tampered Razorpay order amounts in createOrder', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    process.env.VERIFY_RAZORPAY_ORDER_AMOUNT_IN_TEST = 'true';

    const mockFetchOrder = vi.fn();

    vi.doMock('next/cache', () => ({
      revalidatePath: vi.fn(),
      revalidateTag: vi.fn(),
      unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
    }));

    vi.doMock('razorpay', () => ({
      default: class MockRazorpay {
        orders = { fetch: mockFetchOrder };
      },
    }));

    vi.doMock('@/lib/supabase/server', () => ({
      createClient: vi.fn(async () => ({
        auth: {
          getUser: vi.fn(async () => ({
            data: { user: { id: 'u-1', email: 'buyer@shubhdeep.in' } },
          })),
        },
      })),
    }));

    const storedOrderMeta: Record<string, Record<string, unknown>> = {
      'existing-ord': {
        razorpay_order_id: 'order_replayed_1',
        razorpay_payment_id: 'pay_replayed_1',
      },
    };

    vi.doMock('@/lib/actions/orderMetaStore', () => ({
      getOrderMetaMap: vi.fn(async () => storedOrderMeta),
      upsertOrderMeta: vi.fn(async () => null),
      attachOrderMeta: (orders: unknown[]) => orders,
    }));

    vi.doMock('@/lib/actions/orderNotifications', () => ({
      sendOrderLifecycleEmail: vi.fn(async () => ({ sent: true })),
    }));

    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: vi.fn(() => ({
        from: (table: string) => {
          if (table === 'settings') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { value: { enabled: true } }, error: null }),
                }),
              }),
            };
          }
          if (table === 'products') {
            return {
              select: () => ({
                in: async () => ({
                  data: [
                    { id: 'p-500', title: 'Premium Art Kit', price: 600, stock: 10, is_active: true },
                  ],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'orders') {
            return {
              select: () => ({
                eq: () => ({
                  neq: async () => ({ count: 0, error: null }),
                }),
              }),
            };
          }
          if (table === 'addresses') {
            return {
              insert: () => ({
                select: () => ({
                  single: async () => ({ data: { id: 'addr-1' }, error: null }),
                }),
              }),
              delete: () => ({ eq: async () => ({ error: null }) }),
            };
          }
          return {};
        },
        rpc: vi.fn(async () => ({ error: null })),
      })),
    }));

    const { createOrder } = await import('@/lib/actions/orders');

    const replaySig = crypto
      .createHmac('sha256', 'rzp_test_secret')
      .update('order_replayed_1|pay_replayed_1')
      .digest('hex');

    // 1. Replayed payment ID is blocked immediately
    const replayRes = await createOrder({
      items: [{ productId: 'p-500', quantity: 1 }],
      address: {
        full_name: 'Buyer',
        phone: '9876543210',
        address_line: 'Lane 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'razorpay',
      razorpayOrderId: 'order_replayed_1',
      razorpayPaymentId: 'pay_replayed_1',
      razorpaySignature: replaySig,
    });
    expect(replayRes.orderId).toBe('');
    expect(replayRes.error).toContain('Duplicate payment reference');

    // 2. Tampered ₹1.00 Razorpay order for a ₹600.00 cart is blocked
    mockFetchOrder.mockResolvedValueOnce({
      id: 'order_tampered_1rs',
      amount: 100, // ₹1.00 paid vs ₹600.00 expected
      currency: 'INR',
    });

    const tamperedSig = crypto
      .createHmac('sha256', 'rzp_test_secret')
      .update('order_tampered_1rs|pay_fresh_1')
      .digest('hex');

    const tamperedRes = await createOrder({
      items: [{ productId: 'p-500', quantity: 1 }],
      address: {
        full_name: 'Buyer',
        phone: '9876543210',
        address_line: 'Lane 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'razorpay',
      razorpayOrderId: 'order_tampered_1rs',
      razorpayPaymentId: 'pay_fresh_1',
      razorpaySignature: tamperedSig,
    });
    expect(tamperedRes.orderId).toBe('');
    expect(tamperedRes.error).toContain('Payment amount mismatch');

    delete process.env.VERIFY_RAZORPAY_ORDER_AMOUNT_IN_TEST;
  });

  it('rejects spoofed non-Excel binary headers on /api/admin/products/bulk-upload', async () => {
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn(async () => ({ id: 'admin-1', email: 'admin@shubhdeep.in' })),
      isAdminEmail: vi.fn(async () => true),
    }));

    const { POST } = await import('@/app/api/admin/products/bulk-upload/route');
    const fakeFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'fake.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const fd = new FormData();
    fd.set('file', fakeFile);

    const res = await POST(
      new NextRequest('http://localhost/api/admin/products/bulk-upload', {
        method: 'POST',
        body: fd,
      })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain('Invalid Excel binary header');
  });

  it('keeps RootLayout & public catalog getters free of dynamic cookies() and stops per-navigation auth polling', () => {
    const productsSrc = fs.readFileSync(
      path.join(process.cwd(), 'lib', 'actions', 'products.ts'),
      'utf8'
    );
    expect(productsSrc).toContain("'public-categories-list'");
    expect(productsSrc).toContain('getStatelessPublicSupabase');

    const providersSrc = fs.readFileSync(
      path.join(process.cwd(), 'components', 'Providers.tsx'),
      'utf8'
    );
    expect(providersSrc).not.toContain('[refreshUser, pathname]');
  });

  it('enables marketplace ISR + generateStaticParams and instant streaming route skeletons + pending nav indicators', () => {
    const categoryPageSrc = fs.readFileSync(
      path.join(process.cwd(), 'app', 'category', '[id]', 'page.tsx'),
      'utf8'
    );
    expect(categoryPageSrc).toContain('export const revalidate = 300');
    expect(categoryPageSrc).not.toContain("dynamic = 'force-dynamic'");

    const productPageSrc = fs.readFileSync(
      path.join(process.cwd(), 'app', 'product', '[id]', 'page.tsx'),
      'utf8'
    );
    expect(productPageSrc).toContain('export const revalidate = 300');
    expect(productPageSrc).toContain('export async function generateStaticParams');

    const requiredLoadingFiles = [
      ['app', 'category', '[id]', 'loading.tsx'],
      ['app', 'product', '[id]', 'loading.tsx'],
      ['app', 'admin', '(protected)', 'loading.tsx'],
      ['app', 'admin', '(protected)', 'billing', 'loading.tsx'],
      ['app', 'admin', '(protected)', 'products', 'loading.tsx'],
      ['app', 'admin', '(protected)', 'orders', 'loading.tsx'],
      ['components', 'NavigationProgressBar.tsx'],
    ];
    for (const segments of requiredLoadingFiles) {
      expect(fs.existsSync(path.join(process.cwd(), ...segments))).toBe(true);
    }
    // Outer loading.tsx above auth layouts must NOT exist so unauthenticated requests return HTTP 307 headers
    expect(fs.existsSync(path.join(process.cwd(), 'app', 'loading.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(process.cwd(), 'app', 'admin', 'loading.tsx'))).toBe(false);

    const sidebarSrc = fs.readFileSync(
      path.join(process.cwd(), 'components', 'AdminSidebar.tsx'),
      'utf8'
    );
    expect(sidebarSrc).toContain('pendingHref');
    expect(sidebarSrc).toContain('animate-spin');
  });
});
