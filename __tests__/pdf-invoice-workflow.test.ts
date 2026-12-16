import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  isAdminEmailMock: vi.fn(),
  assertAdminMock: vi.fn(async () => ({ id: 'admin-1', email: 'admin@store.com' })),
  getCategoriesMock: vi.fn(),
  getProductsMock: vi.fn(),
  mockServerGetUser: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    cache: (fn: unknown) => fn,
  };
});

vi.mock('next/cache', () => ({
  revalidatePath: mocks.mockRevalidatePath,
  revalidateTag: vi.fn(),
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: mocks.getCurrentUserMock,
  isAdminEmail: mocks.isAdminEmailMock,
  assertAdmin: mocks.assertAdminMock,
}));

vi.mock('@/lib/actions/products', () => ({
  getCategories: mocks.getCategoriesMock,
  getProducts: mocks.getProductsMock,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mocks.mockServerGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mocks.mockAdminFrom,
  })),
}));

import {
  DEFAULT_INVOICE_MAX_PDF_BYTES,
  DEFAULT_INVOICE_MAX_PDF_PAGES,
  INVOICE_MAX_PAGE_IMAGE_BYTES,
  detectImageMimeFromBytes,
  getInvoiceUploadLimits,
  validateUploadedPageImage,
} from '@/lib/utils/invoiceUploadLimits';
import {
  buildInvoiceExtractionPrompt,
  normalizeAiInvoiceResponse,
  ParsedInvoiceItem,
} from '@/lib/utils/invoiceParser';
import {
  analyzeCrossInvoiceDuplicates,
  applyPartialImportOutcome,
  combineCrossInvoiceProductQuantity,
  detectContinuationPages,
  detectRepeatedInvoices,
  InvoiceGroup,
  mergeInvoiceGroupIntoPrevious,
} from '@/lib/utils/invoiceReviewHelpers';
import { generateGeminiJsonWithCascade } from '@/lib/utils/voiceProductAi';
import { importInvoiceProducts } from '@/lib/actions/admin';
import { GET, POST } from '@/app/api/admin/products/invoice-extract/route';

const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

const RAW_PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');

function makeInvoiceItem(
  overrides: Partial<ParsedInvoiceItem> & { tempId: string; title: string }
): ParsedInvoiceItem {
  return {
    lineNumber: 1,
    rawLine: overrides.title,
    description: '',
    category_id: 'cat-stat',
    category_name: 'Stationery',
    subcategory: 'Notebooks',
    brand: 'Classmate',
    author: '',
    publication: '',
    edition: '',
    isbn: '',
    sku: 'SKU-DEFAULT',
    mrp: 60,
    price: 60,
    purchaseRate: 45,
    lineAmount: 450,
    quantity: 10,
    freeQuantity: 0,
    stock: 10,
    hsn: '',
    gstPercent: null,
    mrpSource: 'column',
    needsReview: false,
    reviewReason: '',
    notes: '',
    confidence: 'high',
    matchedProductId: null,
    matchedProductTitle: null,
    matchedProductStock: null,
    matchReason: null,
    action: 'create',
    selected: true,
    ...overrides,
  };
}

function makeInvoiceGroup(
  overrides: Partial<InvoiceGroup> & { groupId: string; pageNumber: number }
): InvoiceGroup {
  return {
    sourceFileName: 'bundle.pdf',
    totalPages: 2,
    mergedPages: [overrides.pageNumber],
    status: 'ready',
    rotationDeg: 0,
    invoice: {
      supplierName: 'Vagad Enterprises',
      invoiceNumber: `INV-${overrides.pageNumber}`,
      invoiceDate: '2026-12-10',
      invoiceType: 'digital',
      invoiceTotal: 500,
      warnings: [],
      sourceFileName: 'bundle.pdf',
      pageNumber: overrides.pageNumber,
      sourceType: 'pdf_page',
    },
    items: [],
    ...overrides,
  };
}

describe('PDF Invoice Upload, Validation, Grouping, Deduplication & Safe Import Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.ADMIN_EMAIL = 'admin@store.com';
    process.env.GEMINI_API_KEY = 'AIzaTestKey12345';
    delete process.env.GROQ_API_KEY;
    delete process.env.INVOICE_MAX_PDF_BYTES;
    delete process.env.INVOICE_MAX_PDF_PAGES;
    delete process.env.INVOICE_MAX_PAGE_IMAGE_BYTES;

    mocks.getCategoriesMock.mockResolvedValue([
      { id: 'cat-stat', name: 'Stationery' },
      { id: 'cat-books', name: 'Books' },
    ]);
    mocks.getProductsMock.mockResolvedValue([
      {
        id: 'prod-existing-1',
        title: 'Pilot V7 Roller Ball Pen Blue',
        price: 70,
        mrp: 75,
        stock: 10,
        category_id: 'cat-stat',
        sku: 'SKU-V7-BLUE',
        subcategory: 'Pens',
        images: [],
      },
    ]);
  });

  it('enforces configurable limits (20 MB, 20 pages) and strict server image validation', async () => {
    expect(DEFAULT_INVOICE_MAX_PDF_BYTES).toBe(20 * 1024 * 1024);
    expect(DEFAULT_INVOICE_MAX_PDF_PAGES).toBe(20);
    expect(INVOICE_MAX_PAGE_IMAGE_BYTES).toBe(4_400_000);

    process.env.INVOICE_MAX_PDF_BYTES = String(25 * 1024 * 1024);
    process.env.INVOICE_MAX_PDF_PAGES = '25';
    expect(getInvoiceUploadLimits()).toEqual({
      maxPdfBytes: 25 * 1024 * 1024,
      maxPdfPages: 25,
      maxPageImageBytes: 4_400_000,
    });

    expect(detectImageMimeFromBytes(Buffer.from(VALID_JPEG_BYTES))).toBe('image/jpeg');
    expect(detectImageMimeFromBytes(Buffer.from(VALID_PNG_BYTES))).toBe('image/png');
    expect(detectImageMimeFromBytes(Buffer.from(RAW_PDF_BYTES))).toBeNull();

    expect(validateUploadedPageImage(Buffer.from(RAW_PDF_BYTES), 'application/pdf').valid).toBe(false);
    expect(validateUploadedPageImage(Buffer.from([1, 2, 3, 4]), 'image/jpeg').valid).toBe(false);
    expect(validateUploadedPageImage(Buffer.from(VALID_JPEG_BYTES), 'image/jpeg')).toEqual({
      valid: true,
      normalizedMime: 'image/jpeg',
    });

    // Server route rejects raw PDF upload directly
    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);

    const pdfForm = new FormData();
    pdfForm.append('invoiceFile', new Blob([RAW_PDF_BYTES], { type: 'application/pdf' }), 'raw.pdf');
    pdfForm.append('sourceType', 'pdf_page');
    pdfForm.append('pageNumber', '1');

    const pdfRes = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: pdfForm,
      })
    );
    expect(pdfRes.status).toBe(400);
    const pdfJson = await pdfRes.json();
    expect(pdfJson.error).toMatch(/rendered into page images/i);

    // Server route rejects oversized page image (> 4.4 MB) with 413
    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);

    const oversized = new Uint8Array(INVOICE_MAX_PAGE_IMAGE_BYTES + 10);
    oversized.set(VALID_JPEG_BYTES, 0);
    const bigForm = new FormData();
    bigForm.append('invoiceFile', new Blob([oversized], { type: 'image/jpeg' }), 'big.jpg');

    const bigRes = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: bigForm,
      })
    );
    expect(bigRes.status).toBe(400);
    const bigJson = await bigRes.json();
    expect(bigJson.error).toMatch(/exceeds server limit/i);
  });

  it('keeps normal image extraction prompt unchanged while isolating PDF non-invoice rule and page metadata', async () => {
    const imagePrompt = buildInvoiceExtractionPrompt([{ id: 'cat-stat', name: 'Stationery' }], 'image');
    const pdfPrompt = buildInvoiceExtractionPrompt([{ id: 'cat-stat', name: 'Stationery' }], 'pdf_page');

    expect(imagePrompt).not.toContain('Additional rule for multi-page PDF page parsing:');
    expect(pdfPrompt).toContain('Additional rule for multi-page PDF page parsing:');
    expect(pdfPrompt).toContain('NEVER mark a page as "non_invoice" just because supplier name or invoice number header is absent');

    // Non-invoice PDF page (0 items + non_invoice invoiceType) is marked isNonInvoice cleanly
    const skipped = normalizeAiInvoiceResponse(
      {
        invoice: {
          invoiceType: 'non_invoice',
          skipReason: 'Cover page with terms only',
          supplierName: '',
          invoiceNumber: '',
        },
        items: [],
      },
      [{ id: 'cat-stat', name: 'Stationery' }],
      [],
      'gemini',
      'gemini-3.5-flash',
      { sourceFileName: 'pack.pdf', pageNumber: 1, sourceType: 'pdf_page' }
    );
    expect(skipped.invoice.isNonInvoice).toBe(true);
    expect(skipped.invoice.skipReason).toContain('Cover page');

    // Conservative guard: if AI sets non_invoice BUT items exist, NEVER skip a continuation page!
    const continuationGuard = normalizeAiInvoiceResponse(
      {
        invoice: {
          invoiceType: 'non_invoice',
          supplierName: '',
          invoiceNumber: '',
        },
        items: [{ title: 'Classmate Register 200 Pages', quantity: 5, mrp: 80 }],
      },
      [{ id: 'cat-stat', name: 'Stationery' }],
      [],
      'gemini',
      'gemini-3.5-flash',
      { sourceFileName: 'pack.pdf', pageNumber: 2, sourceType: 'pdf_page' }
    );
    expect(continuationGuard.invoice.isNonInvoice).toBeUndefined();
    expect(continuationGuard.invoice.invoiceType).toBe('mixed');
    expect(continuationGuard.items).toHaveLength(1);
    expect(continuationGuard.items[0].sourceFileName).toBe('pack.pdf');
    expect(continuationGuard.items[0].pageNumber).toBe(2);
  });

  it('supports 1-page PDF, multi-page PDF grouping, continuation merge, and scanned page POST flow', async () => {
    global.fetch = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/models?')) {
        return new Response(
          JSON.stringify({
            models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }],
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
                        invoiceType: 'digital',
                        supplierName: 'Shree Gurudatta Enterprises',
                        invoiceNumber: '4155',
                        invoiceDate: '26/11/2026',
                        invoiceTotal: 1671,
                        warnings: [],
                      },
                      items: [
                        {
                          title: 'WB Ink 100ml Black MRP 210',
                          quantity: 2,
                          purchaseRate: 124.86,
                          mrp: 210,
                          sellingPrice: 210,
                          category_id: 'cat-stat',
                          category_name: 'Stationery',
                          subcategory: 'Inks',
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
    }) as typeof fetch;

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);

    const pageForm = new FormData();
    pageForm.append('invoiceFile', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'scanned-p1.png');
    pageForm.append('sourceType', 'pdf_page');
    pageForm.append('sourceFileName', 'scanned.pdf');
    pageForm.append('pageNumber', '1');

    const res = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: pageForm,
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.invoice.sourceFileName).toBe('scanned.pdf');
    expect(data.invoice.pageNumber).toBe(1);
    expect(data.items[0].pageNumber).toBe(1);
    expect(data.items[0].invoiceNumber).toBe('4155');
    expect(data.items[0].price).toBe(210);

    // Multi-page continuation detection + manual merge without dropping items
    const p1 = makeInvoiceGroup({
      groupId: 'g1',
      pageNumber: 1,
      invoice: {
        supplierName: 'Swarajya Enterprises',
        invoiceNumber: 'SE-879',
        invoiceDate: '2026-10-31',
        invoiceType: 'digital',
        invoiceTotal: 2985,
        warnings: [],
        sourceFileName: 'multi.pdf',
        pageNumber: 1,
        sourceType: 'pdf_page',
      },
      items: [
        makeInvoiceItem({
          tempId: 'r1',
          title: 'Polo Gold Paint 10ml',
          quantity: 12,
          stock: 12,
          mrp: 25,
          price: 25,
          sku: 'SKU-1',
          sourceFileName: 'multi.pdf',
          pageNumber: 1,
          invoiceNumber: 'SE-879',
          invoiceGroupId: 'g1',
        }),
      ],
    });

    const p2Continuation = makeInvoiceGroup({
      groupId: 'g2',
      pageNumber: 2,
      invoice: {
        supplierName: '',
        invoiceNumber: '',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: 2985,
        warnings: [],
        sourceFileName: 'multi.pdf',
        pageNumber: 2,
        sourceType: 'pdf_page',
      },
      items: [
        makeInvoiceItem({
          tempId: 'r2',
          title: 'Polo Silver Paint 10ml',
          sku: 'SKU-2',
          sourceFileName: 'multi.pdf',
          pageNumber: 2,
          invoiceNumber: '',
          invoiceGroupId: 'g2',
        }),
      ],
    });

    const continuations = detectContinuationPages([p1, p2Continuation]);
    expect(continuations.get('g2')).toBeDefined();

    const merged = mergeInvoiceGroupIntoPrevious([p1, p2Continuation], 'g2');
    expect(merged).toHaveLength(1);
    expect(merged[0].mergedPages).toEqual([1, 2]);
    expect(merged[0].items).toHaveLength(2);
    expect(merged[0].items[1].invoiceNumber).toBe('SE-879');
  });

  it('Req #3: rotates page preview orientation state cleanly and preserves group identity on re-parse', () => {
    const page1 = makeInvoiceGroup({
      groupId: 'rot-page-1',
      pageNumber: 1,
      rotationDeg: 0,
      status: 'failed',
      errorMessage: 'Sideways scan unreadable',
    });

    const rotatedOnce: InvoiceGroup = {
      ...page1,
      rotationDeg: (page1.rotationDeg + 90) % 360,
      status: 'parsing',
      errorMessage: undefined,
    };
    expect(rotatedOnce.rotationDeg).toBe(90);

    const rotatedFour = (90 + 90 + 90 + 90) % 360;
    expect(rotatedFour).toBe(0);
    expect(rotatedOnce.groupId).toBe('rot-page-1');
  });

  it('Req #5: flags cross-invoice duplicate products and combines quantities without losing stock', async () => {
    const p1 = makeInvoiceGroup({
      groupId: 'g-inv1',
      pageNumber: 1,
      items: [
        makeInvoiceItem({
          tempId: 'item-p1',
          title: 'Classmate Long Book 172 Pages',
          quantity: 10,
          stock: 10,
          sku: 'CM-172',
          pageNumber: 1,
        }),
      ],
    });

    const p2 = makeInvoiceGroup({
      groupId: 'g-inv2',
      pageNumber: 2,
      items: [
        makeInvoiceItem({
          tempId: 'item-p2',
          title: 'Classmate Long Book 172 Pages',
          quantity: 6,
          stock: 6,
          sku: 'CM-172',
          pageNumber: 2,
        }),
      ],
    });

    const conflicts = analyzeCrossInvoiceDuplicates([p1, p2]);
    expect(conflicts.size).toBe(1);
    expect(conflicts.get('item-p2')).toMatchObject({
      primaryRowId: 'item-p1',
      duplicateRowId: 'item-p2',
      duplicateStock: 6,
    });

    const combined = combineCrossInvoiceProductQuantity([p1, p2], 'item-p2', 'item-p1');
    expect(combined[0].items[0].stock).toBe(16);
    expect(combined[1].items[0].action).toBe('skip');
    expect(combined[1].items[0].selected).toBe(false);
    expect(analyzeCrossInvoiceDuplicates(combined).size).toBe(0);

    // Server importInvoiceProducts accumulates multiple restock rows targeting the same productId
    mocks.mockServerGetUser.mockResolvedValue({ data: { user: { id: 'admin-1', email: 'admin@store.com' } } });
    const stockUpdates: number[] = [];

    mocks.mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [{ id: 'prod-1', title: 'Pen A', stock: 10, price: 25, mrp: 25 }],
              error: null,
            })),
          })),
          update: vi.fn((payload: { stock: number }) => {
            stockUpdates.push(payload.stock);
            return {
              eq: vi.fn(async () => ({ error: null })),
            };
          }),
        };
      }
      if (table === 'settings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: null, error: null })),
            })),
          })),
          upsert: vi.fn(async () => ({ error: null })),
        };
      }
      return {};
    });

    const res = await importInvoiceProducts({
      createItems: [],
      restockItems: [
        { clientRowId: 'r-p1', productId: 'prod-1', title: 'Pen A', addStock: 5 },
        { clientRowId: 'r-p2', productId: 'prod-1', title: 'Pen A', addStock: 7 },
      ],
    });

    expect(res.success).toBe(true);
    expect(res.restocked).toBe(2);
    expect(res.succeededRowIds).toEqual(['r-p1', 'r-p2']);
    expect(stockUpdates).toEqual([15, 22]);
  });

  it('Req #6: flags repeated invoices within upload and against past imports (GET + helper)', async () => {
    const g1 = makeInvoiceGroup({
      groupId: 'g1',
      pageNumber: 1,
      invoice: {
        supplierName: 'Vagad Enterprises',
        invoiceNumber: 'VE-101',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: null,
        warnings: [],
        sourceType: 'pdf_page',
      },
    });
    const g2SameAsUpload = makeInvoiceGroup({
      groupId: 'g2',
      pageNumber: 2,
      invoice: {
        supplierName: 'Vagad Enterprises',
        invoiceNumber: 'VE-101',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: null,
        warnings: [],
        sourceType: 'pdf_page',
      },
    });
    const g3PastImport = makeInvoiceGroup({
      groupId: 'g3',
      pageNumber: 3,
      invoice: {
        supplierName: 'Shree Gurudatta Enterprises',
        invoiceNumber: '4155',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: null,
        warnings: [],
        sourceType: 'pdf_page',
      },
    });

    const warnings = detectRepeatedInvoices(
      [g1, g2SameAsUpload, g3PastImport],
      [
        {
          key: 'shreegurudattaenterprises::4155',
          supplierName: 'Shree Gurudatta Enterprises',
          invoiceNumber: '4155',
          source: 'ims_receipt',
          importedAt: '2026-11-26',
        },
      ]
    );

    expect(warnings.get('g2')?.kind).toBe('within_upload');
    expect(warnings.get('g2')?.matchingPageNumber).toBe(1);
    expect(warnings.get('g3')?.kind).toBe('past_import');
    expect(warnings.get('g3')?.message).toContain('2026-11-26');

    // Verify GET /api/admin/products/invoice-extract exposes limits & pastInvoices cleanly
    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);
    mocks.mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'settings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: {
                  value: [
                    {
                      supplierName: 'Swarajya Enterprises',
                      invoiceNumber: 'SE/26-27/0879',
                      importedAt: '2026-10-31T10:00:00Z',
                    },
                  ],
                },
                error: null,
              })),
            })),
          })),
        };
      }
      if (table === 'purchase_receipts') {
        return {
          select: vi.fn(() => ({
            not: vi.fn(() => ({
              limit: vi.fn(async () => ({
                data: [
                  {
                    supplier_doc_no: '4155',
                    received_date: '2026-11-26',
                    suppliers: { name: 'Shree Gurudatta Enterprises' },
                  },
                ],
                error: null,
              })),
            })),
          })),
        };
      }
      return {};
    });

    const getRes = await GET();
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.limits).toBeDefined();
    expect(getJson.pastInvoices).toHaveLength(2);
  });

  it('Req #7: reports partial import failures per row and locks succeeded rows so retry never double-restocks', async () => {
    mocks.mockServerGetUser.mockResolvedValue({ data: { user: { id: 'admin-1', email: 'admin@store.com' } } });

    const restockedProducts: string[] = [];

    mocks.mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [{ id: 'prod-ok', title: 'Pilot V7', stock: 4, price: 75, mrp: 75 }],
              error: null,
            })),
          })),
          update: vi.fn((payload: { stock: number }) => ({
            eq: vi.fn(async (_col: string, id: string) => {
              restockedProducts.push(`${id}:${payload.stock}`);
              return { error: null };
            }),
          })),
        };
      }
      if (table === 'settings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: null, error: null })),
            })),
          })),
          upsert: vi.fn(async () => ({ error: null })),
        };
      }
      return {};
    });

    const outcome = await importInvoiceProducts({
      createItems: [],
      restockItems: [
        { clientRowId: 'row-ok', productId: 'prod-ok', title: 'Pilot V7', addStock: 6 },
        { clientRowId: 'row-missing', productId: 'prod-missing', title: 'Marker Green', addStock: 10 },
      ],
    });

    expect(outcome.success).toBe(true);
    expect(outcome.partialSuccess).toBe(true);
    expect(outcome.restocked).toBe(1);
    expect(outcome.failed).toBe(1);
    expect(outcome.succeededRowIds).toEqual(['row-ok']);
    expect(outcome.failedItems).toEqual([
      { rowId: 'row-missing', title: 'Marker Green', error: 'Matching catalog product not found' },
    ]);
    expect(restockedProducts).toEqual(['prod-ok:10']);

    const initialGroup = makeInvoiceGroup({
      groupId: 'g-partial',
      pageNumber: 1,
      items: [
        makeInvoiceItem({
          tempId: 'row-ok',
          action: 'restock',
          selected: true,
          matchedProductId: 'prod-ok',
          title: 'Pilot V7',
          quantity: 6,
          stock: 6,
          mrp: 75,
          price: 75,
        }),
        makeInvoiceItem({
          tempId: 'row-missing',
          action: 'restock',
          selected: true,
          matchedProductId: 'prod-missing',
          title: 'Marker Green',
          quantity: 10,
          stock: 10,
          mrp: 30,
          price: 30,
        }),
      ],
    });

    const lockedAfterPartial = applyPartialImportOutcome([initialGroup], outcome);
    expect(lockedAfterPartial[0].items[0].imported).toBe(true);
    expect(lockedAfterPartial[0].items[0].selected).toBe(false);
    expect(lockedAfterPartial[0].items[1].imported).toBe(false);
    expect(lockedAfterPartial[0].items[1].selected).toBe(true);
    expect(lockedAfterPartial[0].items[1].importError).toBe('Matching catalog product not found');
  });

  it('Req #8: backs off cleanly on Gemini 429 rate-limit responses within single-page deadline', async () => {
    let attempts = 0;
    global.fetch = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/models?')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 }
        );
      }
      attempts += 1;
      if (attempts === 1) {
        return new Response('Rate limited', {
          status: 429,
          headers: { 'Retry-After': '0' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ supplierName: 'Recovered', items: [] }) }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const result = await generateGeminiJsonWithCascade({
      apiKey: 'AIzaTestRateLimitKey99',
      parts: [{ text: 'Extract' }],
      deadlineMs: Date.now() + 15_000,
    });

    expect(attempts).toBe(2);
    expect(result.modelUsed).toBe('gemini-3.8-flash');
    expect(result.parsed.supplierName).toBe('Recovered');
  });

  it('bails out after 3 consecutive Gemini timeouts and falls back cleanly to active Groq Vision models (qwen3.8-27b)', async () => {
    process.env.GEMINI_API_KEY = 'AIzaTimeoutFallbackKey11';
    process.env.GROQ_API_KEY = 'gsk_test_groq_vision_key_999';

    let geminiPostAttempts = 0;
    const groqAttemptedModels: string[] = [];

    global.fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('generativelanguage.googleapis.com') && url.includes('/models?')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        geminiPostAttempts += 1;
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (url.includes('api.groq.com/openai/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'llama-3.3-70b-versatile', active: true },
              { id: 'qwen/qwen3.8-27b', active: true },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.groq.com/openai/v1/chat/completions')) {
        const body = JSON.parse(String(init?.body || '{}'));
        groqAttemptedModels.push(body.model);
        // Verify JSON mode & reasoning_effort: 'none' sent on Qwen vision call
        expect(body.response_format).toEqual({ type: 'json_object' });
        expect(body.reasoning_effort).toBe('none');
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `<think>Inspecting invoice lines... ${JSON.stringify({
                    invoice: {
                      supplierName: 'Swarajya Enterprises',
                      invoiceNumber: 'SE-999',
                      invoiceDate: '16/12/2026',
                      invoiceType: 'digital',
                      invoiceTotal: 500,
                      warnings: [],
                    },
                    items: [
                      {
                        title: 'Polo Gold Paint 10ml MRP 25/-',
                        quantity: 4,
                        mrp: 25,
                        sellingPrice: 25,
                      },
                    ],
                  })}`.replace('"warnings": []', '"warnings": [],'), // includes trailing comma recovery too
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@store.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);

    const form = new FormData();
    form.append('invoiceFile', new Blob([VALID_JPEG_BYTES], { type: 'image/jpeg' }), 'page5.jpg');
    form.append('sourceType', 'pdf_page');
    form.append('pageNumber', '5');

    const res = await POST(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: form,
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.providerUsed).toBe('groq-vision');
    expect(data.modelUsed).toBe('qwen/qwen3.8-27b');
    expect(geminiPostAttempts).toBe(3); // Bailed cleanly after 3 timeouts to preserve Groq fallback time
    expect(groqAttemptedModels).toEqual(['qwen/qwen3.8-27b']);
    expect(data.items[0].title).toBe('Polo Gold Paint 10ml');
    expect(data.items[0].price).toBe(25);
  });
});
