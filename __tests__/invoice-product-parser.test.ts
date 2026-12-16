import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  extractEmbeddedMrpFromTitle,
  normalizeAiInvoiceResponse,
  normalizeParsedInvoiceItem,
  parseInvoiceTextLocally,
} from '@/lib/utils/invoiceParser';

const mocks = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  isAdminEmailMock: vi.fn(),
  getCategoriesMock: vi.fn(),
  getProductsMock: vi.fn(),
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: mocks.getCurrentUserMock,
  isAdminEmail: mocks.isAdminEmailMock,
  assertAdmin: vi.fn(async () => {
    const user = await mocks.getCurrentUserMock();
    if (!user || !(await mocks.isAdminEmailMock(user.email))) {
      throw new Error('Unauthorized');
    }
    return user;
  }),
}));

vi.mock('@/lib/actions/products', () => ({
  getCategories: mocks.getCategoriesMock,
  getProducts: mocks.getProductsMock,
}));

vi.mock('@/lib/utils/logger', () => ({
  createRequestId: () => 'req-test-123',
  logAppEvent: vi.fn(async () => {}),
}));

import { GET, POST } from '@/app/api/admin/products/invoice-extract/route';

const SAMPLE_CATEGORIES = [
  { id: 'cat-art', name: 'Art & Craft' },
  { id: 'cat-pen', name: 'Pens & Stationery' },
  { id: 'cat-books', name: 'Books' },
];

describe('Admin Side: Handwritten & Digital Invoice Product Parser', () => {
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGroq = process.env.GROQ_API_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = '';
    mocks.getCategoriesMock.mockResolvedValue(SAMPLE_CATEGORIES);
    mocks.getProductsMock.mockResolvedValue([]);
  });

  afterEach(() => {
    process.env.GEMINI_API_KEY = originalGemini;
    process.env.GROQ_API_KEY = originalGroq;
    global.fetch = originalFetch;
  });

  it('extracts embedded MRP from Swarajya-style product titles and defaults selling price to MRP', () => {
    const first = extractEmbeddedMrpFromTitle('Polo Acrylic Met.Gold 10ml MRP 25/-');
    expect(first.cleanTitle).toBe('Polo Acrylic Met.Gold 10ml');
    expect(first.embeddedMrp).toBe(25);

    const second = extractEmbeddedMrpFromTitle("Polo Fab Metalic Col 6'S MRP 140/-");
    expect(second.cleanTitle).toBe("Polo Fab Metalic Col 6'S");
    expect(second.embeddedMrp).toBe(140);

    const item = normalizeParsedInvoiceItem(
      {
        title: 'Polo Acrylic Met.Gold 10ml MRP 25/-',
        quantity: 12,
        purchaseRate: 15.43,
        hsn: '32139000',
        gstPercent: 18,
      },
      0,
      SAMPLE_CATEGORIES,
      []
    );

    expect(item).not.toBeNull();
    expect(item!.title).toBe('Polo Acrylic Met.Gold 10ml');
    expect(item!.mrp).toBe(25);
    expect(item!.price).toBe(25);
    expect(item!.mrpSource).toBe('title');
    expect(item!.stock).toBe(12);
    expect(item!.purchaseRate).toBe(15.43);
    expect(item!.brand).toBe('Polo');
    expect(item!.pack_size).toBe('10ml');
    expect(item!.category_id).toBe('cat-art');
    expect(item!.sku).toBeTruthy();
    expect(item!.needsReview).toBe(false);
  });

  it('supports explicit Gurudatta-style MRP + Free qty and flags missing MRP & amount mismatches on handwritten bills', () => {
    // Explicit MRP + Free quantity
    const marker = normalizeParsedInvoiceItem(
      {
        title: 'W B MARKER GREEN',
        mrp: 30,
        quantity: 10,
        freeQuantity: 2,
        purchaseRate: 17.8,
        lineAmount: 193.24,
      },
      0,
      SAMPLE_CATEGORIES,
      []
    );
    expect(marker!.mrp).toBe(30);
    expect(marker!.price).toBe(30);
    expect(marker!.stock).toBe(12);
    expect(marker!.mrpSource).toBe('column');
    expect(marker!.category_id).toBe('cat-pen');

    // Handwritten Vagad-style row missing MRP + Qty x Rate vs Amount pack mismatch:
    // Wholesale purchaseRate/lineAmount must NEVER be used as selling price!
    const batteryPack = normalizeParsedInvoiceItem(
      {
        title: 'Em AA+AAA Battery',
        quantity: 2,
        purchaseRate: 12,
        sellingPrice: 12,
        lineAmount: 240,
      },
      1,
      SAMPLE_CATEGORIES,
      []
    );
    expect(batteryPack!.mrp).toBeNull();
    expect(batteryPack!.purchaseRate).toBe(12);
    expect(batteryPack!.price).toBe(0);
    expect(batteryPack!.selected).toBe(false);
    expect(batteryPack!.mrpSource).toBe('missing');
    expect(batteryPack!.needsReview).toBe(true);
    expect(batteryPack!.reviewReason).toContain('No MRP on invoice');
    expect(batteryPack!.reviewReason).toContain('check pack/box qty');
  });

  it('matches existing catalog products for restocking instead of failing with duplicate errors', () => {
    const existingCatalog = [
      {
        id: 'prod-v7',
        title: 'V-7 Pen',
        price: 55,
        mrp: 60,
        stock: 4,
        category_id: 'cat-pen',
        sku: 'PEN-V7-001',
        isbn: null,
      },
    ];

    const parsed = parseInvoiceTextLocally(
      '1 | V-7 Pen | 6 pcs | 45 | 270\n2 | Polo Flat Brush 12 MRP 106/- | 9 pcs | 57.24 | 436.58',
      SAMPLE_CATEGORIES,
      existingCatalog
    );

    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].matchedProductId).toBe('prod-v7');
    expect(parsed.items[0].action).toBe('restock');
    expect(parsed.items[0].selected).toBe(true);
    expect(parsed.items[0].price).toBe(0);
    expect(parsed.items[0].purchaseRate).toBe(45);
    expect(parsed.items[0].stock).toBe(6);

    expect(parsed.items[1].matchedProductId).toBeNull();
    expect(parsed.items[1].action).toBe('create');
    expect(parsed.items[1].mrp).toBe(106);
    expect(parsed.items[1].price).toBe(106);
    expect(parsed.items[1].stock).toBe(9);
  });

  it('flags handwritten not-received items as unselected for admin confirmation', () => {
    const normalized = normalizeAiInvoiceResponse(
      {
        invoice: {
          supplierName: 'Swarajya Enterprises',
          invoiceNumber: 'SE/26-27/0879',
          invoiceDate: '31-Oct-2026',
          invoiceType: 'mixed',
          invoiceTotal: 2985,
          warnings: ['Sr. 23 & 24 not received'],
        },
        items: [
          {
            lineNumber: 23,
            title: "Polo Fab Metalic Col 6'S MRP 140/-",
            quantity: 3,
            purchaseRate: 93.1,
            notes: 'Sr. 23 not received initially',
          },
        ],
      },
      SAMPLE_CATEGORIES,
      [],
      'gemini',
      'gemini-2.5-flash'
    );

    expect(normalized.invoice.warnings).toContain('Sr. 23 & 24 not received');
    expect(normalized.items[0].selected).toBe(false);
    expect(normalized.items[0].needsReview).toBe(true);
    expect(normalized.items[0].mrp).toBe(140);
  });

  it('protects /api/admin/products/invoice-extract with 401 and parses raw text & Gemini multimodal photos', async () => {
    mocks.getCurrentUserMock.mockResolvedValueOnce(null);
    const unauthGet = await GET();
    expect(unauthGet.status).toBe(401);

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'u1', email: 'buyer@example.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(false);
    const nonAdminPost = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rawText: 'V-7 Pen | 6 | 45 | 270' }),
      })
    );
    expect(nonAdminPost.status).toBe(401);

    // Authorized text fallback without AI keys
    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);
    const localPost = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          rawText: 'Polo Acrylic Met.Gold 10ml MRP 25/- | 12 pcs | 15.43',
        }),
      })
    );
    expect(localPost.status).toBe(200);
    const localBody = await localPost.json();
    expect(localBody.ok).toBe(true);
    expect(localBody.providerUsed).toBe('local-text-parser');
    expect(localBody.items[0].title).toBe('Polo Acrylic Met.Gold 10ml');
    expect(localBody.items[0].mrp).toBe(25);
    expect(localBody.items[0].price).toBe(25);
    expect(localBody.items[0].stock).toBe(12);

    // Authorized image upload with GEMINI_API_KEY mocked
    process.env.GEMINI_API_KEY = 'test-gemini-invoice-key-123456';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1beta/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-2.5-flash',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      invoice: {
                        supplierName: 'Vagad Enterprises',
                        invoiceDate: '4/12/26',
                        invoiceType: 'handwritten',
                        invoiceTotal: 1190,
                        warnings: [],
                      },
                      items: [
                        {
                          lineNumber: 1,
                          title: 'V-7 Pen',
                          quantity: 6,
                          purchaseRate: 45,
                          lineAmount: 270,
                          mrp: null,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });
    global.fetch = fetchMock as typeof fetch;

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);
    const form = new FormData();
    form.append(
      'invoiceFile',
      new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])], {
        type: 'image/jpeg',
      }),
      'bill.jpg'
    );

    const visionPost = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: form,
      })
    );
    expect(visionPost.status).toBe(200);
    const visionBody = await visionPost.json();
    expect(visionBody.ok).toBe(true);
    expect(visionBody.providerUsed).toBe('gemini');
    expect(visionBody.invoice.supplierName).toBe('Vagad Enterprises');
    expect(visionBody.items[0].title).toBe('V-7 Pen');
    expect(visionBody.items[0].stock).toBe(6);
    expect(visionBody.items[0].needsReview).toBe(true);
  });

  it('allows creating or editing products without uploaded images in ProductForm and products API', () => {
    const formSrc = fs.readFileSync(
      path.join(process.cwd(), 'components/ProductForm.tsx'),
      'utf8'
    );
    expect(formSrc).not.toContain('Please upload at least one image');
    expect(formSrc).toContain('Images (Optional)');

    const apiSrc = fs.readFileSync(
      path.join(process.cwd(), 'app/api/admin/products/route.ts'),
      'utf8'
    );
    expect(apiSrc).toContain('images: z.array(z.string().min(1)).optional().default([])');
    expect(apiSrc).not.toContain('At least one image URL is required');
  });

  it('cascades across all Gemini 3.5/3.8/4/Gemma models past deprecated 404 and busy 503/429 models', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-cascade-key-999999';

    const attemptedModels: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1beta/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [
              // Include deprecated 2.5 first in API list plus modern 3.5/3.8/4 + Gemma
              { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-4-neon', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemma-3-27b-it', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 }
        );
      }

      const modelMatch = url.match(/\/models\/([^:]+):generateContent/);
      const modelId = decodeURIComponent(modelMatch?.[1] || '');
      attemptedModels.push(modelId);

      // Simulate 503 overload on top Flash models and 403 tier gate on Neon, succeeding on gemini-4-hydrogen
      if (
        modelId === 'gemini-3.5-flash-lite' ||
        modelId === 'gemini-3.8-flash' ||
        modelId === 'gemini-flash-latest'
      ) {
        return new Response(
          JSON.stringify({
            error: { code: 503, message: 'High demand temporary spike' },
          }),
          { status: 503 }
        );
      }
      if (modelId === 'gemini-4-neon') {
        return new Response(
          JSON.stringify({
            error: { code: 403, message: 'Model requires paid tier' },
          }),
          { status: 403 }
        );
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      invoice: {
                        supplierName: 'Shree Gurudatta Enterprises',
                        invoiceType: 'digital',
                        warnings: [],
                      },
                      items: [
                        {
                          lineNumber: 1,
                          title: 'W B Marker Green',
                          mrp: 30,
                          quantity: 10,
                          purchaseRate: 17.8,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });
    global.fetch = fetchMock as typeof fetch;

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);

    const form = new FormData();
    form.append(
      'invoiceFile',
      new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])], {
        type: 'image/jpeg',
      }),
      'bill.jpg'
    );

    const res = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: form,
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.providerUsed).toBe('gemini');
    expect(body.modelUsed).toBe('gemini-4-hydrogen');
    expect(body.items[0].mrp).toBe(30);
    expect(body.items[0].price).toBe(30);

    // Deprecated 2.5 models were NOT placed ahead of modern 3.5/3.8/4 models
    expect(attemptedModels).not.toContain('gemini-2.5-flash');
    expect(attemptedModels[0]).toBe('gemini-3.5-flash-lite');
    expect(attemptedModels).toContain('gemini-4-hydrogen');
  });
});
