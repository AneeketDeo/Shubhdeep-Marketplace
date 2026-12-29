import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  formatOfflinePaymentLabel,
  InvoiceCatalogProduct,
  matchCatalogProductForInvoice,
  validateInvoiceDraftItems,
} from '@/lib/utils/offlineInvoice';
import {
  ADMIN_ROUTE_MAP,
  buildGeminiLiveHarnessSystemInstruction,
  getHarnessCommandPolicyEntry,
  HARNESS_ALLOWED_DECLARATIONS,
  isSensitiveHarnessCommand,
} from '@/lib/utils/geminiLiveHarness';

const SAMPLE_CATALOG: InvoiceCatalogProduct[] = [
  {
    id: 'prod-1111-aaaa',
    title: 'Classmate 172 Pages Notebook',
    price: 60,
    mrp: 65,
    stock: 10,
    sku: 'NB-CL-172',
    barcode: '8901234567890',
    brand: 'Classmate',
    is_active: true,
  },
  {
    id: 'prod-2222-bbbb',
    title: 'Reynolds Trimax Blue Gel Pen',
    price: 50,
    mrp: 55,
    stock: 3,
    sku: 'PEN-REY-BLU',
    brand: 'Reynolds',
    is_active: true,
  },
  {
    id: 'prod-3333-cccc',
    title: 'Camlin Whiteboard Marker Black',
    price: 30,
    mrp: 35,
    stock: 0,
    sku: 'MRK-CAM-BLK',
    brand: 'Camlin',
    is_active: true,
  },
];

describe('Unit — Offline Counter Invoice Matching & Stock Validation', () => {
  it('matches catalog products by ID, SKU, barcode, and fuzzy title, and returns null for missing items', () => {
    expect(matchCatalogProductForInvoice(SAMPLE_CATALOG, { productId: 'prod-1111-aaaa' })?.id).toBe(
      'prod-1111-aaaa'
    );
    expect(matchCatalogProductForInvoice(SAMPLE_CATALOG, { query: 'PEN-REY-BLU' })?.id).toBe(
      'prod-2222-bbbb'
    );
    expect(matchCatalogProductForInvoice(SAMPLE_CATALOG, { query: '8901234567890' })?.id).toBe(
      'prod-1111-aaaa'
    );
    expect(
      matchCatalogProductForInvoice(SAMPLE_CATALOG, { query: 'Classmate notebook' })?.id
    ).toBe('prod-1111-aaaa');
    expect(
      matchCatalogProductForInvoice(SAMPLE_CATALOG, { query: 'Apsara Geometry Box' })
    ).toBeNull();
  });

  it('flags missing products and stock shortages while computing totals for valid items', () => {
    const result = validateInvoiceDraftItems(
      SAMPLE_CATALOG,
      [
        { query: 'Classmate 172 Pages Notebook', quantity: 2 },
        { query: 'Reynolds Trimax Blue Gel Pen', quantity: 5 }, // only 3 in stock
        { query: 'Camlin Whiteboard Marker Black', quantity: 1 }, // out of stock
        { query: 'Unlisted Stapler Set', quantity: 1 }, // not in catalog
      ],
      20
    );

    expect(result.validItems).toHaveLength(1);
    expect(result.validItems[0].productId).toBe('prod-1111-aaaa');
    expect(result.validItems[0].lineTotal).toBe(120);

    expect(result.missingProducts).toHaveLength(1);
    expect(result.missingProducts[0].query).toBe('Unlisted Stapler Set');

    expect(result.stockIssues).toHaveLength(2);
    expect(result.stockIssues.map((s) => s.reason)).toEqual([
      'insufficient_stock',
      'out_of_stock',
    ]);

    expect(result.subtotal).toBe(120);
    expect(result.discountAmount).toBe(20);
    expect(result.totalAmount).toBe(100);
    expect(formatOfflinePaymentLabel('upi')).toBe('UPI');
  });
});

describe('Integration — POST /api/admin/billing/invoice', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('rejects unauthenticated (401) and non-admin (403) callers', async () => {
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue(null),
      isAdminEmail: vi.fn().mockResolvedValue(false),
    }));

    const route = await import('@/app/api/admin/billing/invoice/route');
    const req = new NextRequest('http://localhost/api/admin/billing/invoice', {
      method: 'POST',
      body: JSON.stringify({ items: [{ productId: 'prod-1111-aaaa', quantity: 1 }] }),
    });
    expect((await route.POST(req)).status).toBe(401);

    vi.resetModules();
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'u1', email: 'shopper@example.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(false),
    }));
    const route2 = await import('@/app/api/admin/billing/invoice/route');
    expect((await route2.POST(req)).status).toBe(403);
  });

  it('blocks missing catalog products (400) and insufficient stock (409), and deducts stock on valid invoice', async () => {
    const rpcMock = vi.fn().mockResolvedValue({ error: null });
    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === 'products') {
          return {
            select: () => ({
              in: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'prod-1111-aaaa',
                    title: 'Classmate 172 Pages Notebook',
                    price: 60,
                    stock: 5,
                    sku: 'NB-CL-172',
                    is_active: true,
                  },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === 'addresses') {
          return {
            insert: () => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'addr-1',
                    full_name: 'Rahul Sharma',
                    phone: '9876543210',
                    address_line: 'In-Store Counter Sale, Dhayari, Pune',
                  },
                  error: null,
                }),
              }),
            }),
            delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          };
        }
        if (table === 'orders') {
          return {
            insert: () => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'abcdef12-3456-7890-abcd-ef1234567890',
                    created_at: '2026-12-29T10:00:00.000Z',
                  },
                  error: null,
                }),
              }),
            }),
            delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          };
        }
        if (table === 'order_items') {
          return {
            insert: vi.fn().mockResolvedValue({ error: null }),
          };
        }
        return {};
      }),
      rpc: rpcMock,
    };

    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@shubhdeep.in' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
    }));
    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: () => mockSupabase,
    }));
    vi.doMock('@/lib/actions/orderMetaStore', () => ({
      upsertOrderMeta: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock('@/lib/utils/logger', () => ({
      logAppEvent: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock('next/cache', () => ({
      revalidatePath: vi.fn(),
      revalidateTag: vi.fn(),
    }));

    const route = await import('@/app/api/admin/billing/invoice/route');

    // 1. Missing product must be rejected so admin adds product first
    const missingReq = new NextRequest('http://localhost/api/admin/billing/invoice', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Rahul Sharma',
        paymentMode: 'upi',
        items: [{ productId: 'non-existent-id', quantity: 1 }],
      }),
    });
    const missingRes = await route.POST(missingReq);
    expect(missingRes.status).toBe(400);
    const missingJson = await missingRes.json();
    expect(missingJson.code).toBe('PRODUCT_NOT_FOUND');

    // 2. Insufficient stock must be rejected
    const overStockReq = new NextRequest('http://localhost/api/admin/billing/invoice', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Rahul Sharma',
        paymentMode: 'cash',
        items: [{ productId: 'prod-1111-aaaa', quantity: 9 }],
      }),
    });
    const overStockRes = await route.POST(overStockReq);
    expect(overStockRes.status).toBe(409);
    const overStockJson = await overStockRes.json();
    expect(overStockJson.code).toBe('INSUFFICIENT_STOCK');

    // 3. Valid in-stock invoice succeeds and deducts stock
    const okReq = new NextRequest('http://localhost/api/admin/billing/invoice', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Rahul Sharma',
        customerPhone: '9876543210',
        paymentMode: 'upi',
        discountAmount: 10,
        items: [{ productId: 'prod-1111-aaaa', quantity: 2 }],
      }),
    });
    const okRes = await route.POST(okReq);
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.ok).toBe(true);
    expect(okJson.invoice.invoiceNumber).toBe('INV-ABCDEF12');
    expect(okJson.invoice.totalAmount).toBe(110);
    expect(okJson.updatedStocks['prod-1111-aaaa']).toBe(3);
    expect(rpcMock).toHaveBeenCalledWith('decrement_stock', {
      product_id: 'prod-1111-aaaa',
      quantity: 2,
    });
  });
});

describe('Unit — Billing Route in Agentic Harness & AI Icon Replacement', () => {
  it('exposes /admin/billing and draft_sales_invoice while hard-blocking finalize_sales_invoice', () => {
    expect(ADMIN_ROUTE_MAP.billing).toBe('/admin/billing');

    const draftPolicy = getHarnessCommandPolicyEntry('draft_sales_invoice');
    expect(draftPolicy?.sensitivity).toBe('non_sensitive');
    expect(draftPolicy?.allowedInHarness).toBe(true);
    expect(isSensitiveHarnessCommand('draft_sales_invoice')).toBe(false);
    expect(HARNESS_ALLOWED_DECLARATIONS.some((d) => d.name === 'draft_sales_invoice')).toBe(true);

    const finalizePolicy = getHarnessCommandPolicyEntry('finalize_sales_invoice');
    expect(finalizePolicy?.sensitivity).toBe('sensitive');
    expect(finalizePolicy?.allowedInHarness).toBe(false);
    expect(isSensitiveHarnessCommand('finalize_sales_invoice')).toBe(true);
    expect(HARNESS_ALLOWED_DECLARATIONS.some((d) => d.name === 'finalize_sales_invoice')).toBe(
      false
    );

    const prompt = buildGeminiLiveHarnessSystemInstruction();
    expect(prompt).toContain('COUNTER BILLING / CREATE INVOICE (/admin/billing)');
    expect(prompt).toContain('draft_sales_invoice');
  });

  it('replaces the visible "Gemini 4 Live Harness" text label with a Sparkles AI icon', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'components', 'AdminGeminiLiveHarness.tsx'),
      'utf8'
    );
    expect(source).toContain('Sparkles');
    expect(source).not.toContain('Gemini 4 Live Harness');
    expect(source).toContain('aria-label="AI Assistant"');
    expect(source).toContain('fixed bottom-5 right-5 z-[60]');
    expect(source).not.toContain('fixed bottom-4 right-4 z-[60] relative');
  });
});
