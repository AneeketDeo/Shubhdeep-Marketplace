import { describe, it, expect, beforeEach, vi } from 'vitest';
import { utils, write } from 'xlsx';
import { NextRequest } from 'next/server';
import {
  buildProductSpecificationRows,
  findDuplicateProductConflict,
  generateProductSku,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';
import { computeProductDashboardKpis } from '@/lib/utils/productDashboard';
import { fuzzySearchProducts } from '@/lib/utils/fuzzySearch';
import { Product } from '@/lib/types/database';

const {
  mockRevalidatePath,
  mockServerGetUser,
  mockAdminFrom,
  mockCategories,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockServerGetUser: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockCategories: vi.fn(),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    cache: (fn: unknown) => fn,
  };
});

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockServerGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
  })),
}));

vi.mock('@/lib/actions/products', () => ({
  getCategories: mockCategories,
}));

import {
  bulkCreateProducts,
  bulkDeleteProducts,
  createProduct,
} from '@/lib/actions/admin';
import { POST as bulkDeletePost } from '@/app/api/admin/products/bulk-delete/route';
import { POST as bulkUploadPost } from '@/app/api/admin/products/bulk-upload/route';

describe('Admin Product Dashboard, Book/Stationery Fields, Subcategory, Duplicate Validation & Fast Bulk Delete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.ADMIN_EMAIL = 'admin@shubhdeep.com';
    process.env.NEXT_PUBLIC_ADMIN_EMAIL = 'admin@shubhdeep.com';
  });

  it('sanitizes book/stationery attributes, generates unique SKU, and builds clean spec rows', () => {
    const cleaned = sanitizeCatalogMetadata({
      sku: '  BK-NIR-101 ',
      subcategory: ' Solved Papers & MLQ ',
      publication: ' Nirali Prakashan ',
      author: ' Prof. Kulkarni ',
      isbn: '978-9354512345',
      language: 'English',
      pack_size: '264 Pages',
      brand: '  ',
    });

    expect(cleaned).toEqual({
      sku: 'BK-NIR-101',
      subcategory: 'Solved Papers & MLQ',
      publication: 'Nirali Prakashan',
      author: 'Prof. Kulkarni',
      isbn: '978-9354512345',
      language: 'English',
      pack_size: '264 Pages',
    });
    expect(sanitizeCatalogMetadata({ publication: '   ' })).toBeNull();

    const sku = generateProductSku('Mathematics Part 1', 'Books', 42);
    expect(sku).toBe('BOO-MATH-PART-42');

    const rows = buildProductSpecificationRows(cleaned || {});
    expect(rows.some((r) => r.label === 'Publication / Publisher' && r.value === 'Nirali Prakashan')).toBe(true);
    expect(rows.some((r) => r.label === 'Subcategory' && r.value === 'Solved Papers & MLQ')).toBe(true);
  });

  it('detects duplicate product titles, SKUs, and ISBNs case-insensitively', () => {
    const existing = [
      {
        id: 'p1',
        title: 'Classic Ruled Notebook A5',
        sku: 'NB-CLM-200',
        isbn: '978-81-1234-567-0',
      },
    ];

    expect(
      findDuplicateProductConflict({ title: '  classic   ruled notebook a5 ' }, existing)?.field
    ).toBe('title');
    expect(
      findDuplicateProductConflict({ title: 'Distinct Title', sku: 'nbclm200' }, existing)?.field
    ).toBe('sku');
    expect(
      findDuplicateProductConflict({ title: 'Distinct Book', isbn: '9788112345670' }, existing)?.field
    ).toBe('isbn');
    expect(
      findDuplicateProductConflict({ title: 'Classic Ruled Notebook A5' }, existing, 'p1')
    ).toBeNull();
  });

  it('rejects duplicate products in createProduct and bulkCreateProducts/bulk-upload', async () => {
    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } },
    });
    mockCategories.mockResolvedValue([{ id: 'cat-bk', name: 'Books' }]);

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: async () => ({
            data: [{ id: 'existing-1', title: 'NCERT Physics Std 12' }],
            error: null,
          }),
          insert: (rows: unknown) => ({
            select: async () => ({
              data: Array.isArray(rows)
                ? rows.map((r, i) => ({ ...(r as Record<string, unknown>), id: `new-${i}` }))
                : [],
              error: null,
            }),
          }),
        };
      }
      if (table === 'settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  value: {
                    'existing-1': { sku: 'BK-NCERT-12', isbn: '9788174506313' },
                  },
                },
                error: null,
              }),
            }),
          }),
          upsert: async () => ({ error: null }),
        };
      }
      return { upsert: async () => ({ error: null }) };
    });

    const dupCreate = await createProduct({
      title: ' ncert physics std 12 ',
      description: 'Text book',
      price: 150,
      stock: 10,
      category_id: 'cat-bk',
      images: ['/placeholder-product.svg'],
    });
    expect(dupCreate.success).toBe(false);
    expect(dupCreate.error).toContain('Duplicate product title');

    const dupSkuBulk = await bulkCreateProducts([
      {
        title: 'Fresh Unique Workbook',
        description: 'Practice set',
        price: 120,
        stock: 15,
        category_id: 'cat-bk',
        images: ['/placeholder-product.svg'],
        sku: 'BK-NCERT-12',
      },
      {
        title: 'Unique Stationery Item',
        description: 'New fountain pen',
        price: 90,
        stock: 20,
        category_id: 'cat-bk',
        images: ['/placeholder-product.svg'],
        subcategory: 'Fountain Pens',
      },
    ]);
    expect(dupSkuBulk.success).toBe(true);
    expect(dupSkuBulk.created).toBe(1);
    expect(dupSkuBulk.failed).toBe(1);
    expect(dupSkuBulk.duplicateErrors?.[0]).toContain('Duplicate SKU');

    // In-file duplicate validation in bulk upload endpoint
    const wb = utils.book_new();
    const ws = utils.json_to_sheet([
      {
        title: 'Chemistry Guide Vol 1',
        description: 'Detailed guide',
        price: 220,
        stock: 12,
        category: 'Books',
        subcategory: 'Reference & Guides',
        publication: 'Arihant',
      },
      {
        title: 'chemistry guide vol 1',
        description: 'Duplicate inside same sheet',
        price: 220,
        stock: 12,
        category: 'Books',
      },
    ]);
    utils.book_append_sheet(wb, ws, 'Products');
    const xlsxBuf = write(wb, { type: 'buffer', bookType: 'xlsx' });
    const file = new File([xlsxBuf], 'books.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const formData = new FormData();
    formData.append('file', file);

    const req = new NextRequest('http://localhost/api/admin/products/bulk-upload', {
      method: 'POST',
      body: formData,
    });
    const res = await bulkUploadPost(req);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.created).toBe(1);
    expect(body.failed).toBe(1);
    expect(body.validationErrors?.[0]).toContain('Duplicate product title');
  });

  it('executes fast single-batch bulkDeleteProducts and protects /api/admin/products/bulk-delete', async () => {
    mockServerGetUser.mockResolvedValue({ data: { user: null } });
    const unauthRes = await bulkDeletePost(
      new NextRequest('http://localhost/api/admin/products/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ['p1', 'p2'] }),
      })
    );
    expect(unauthRes.status).toBe(401);

    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } },
    });

    const deleteInCalls: string[][] = [];
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          delete: () => ({
            in: async (_col: string, ids: string[]) => {
              deleteInCalls.push(ids);
              return { error: null };
            },
          }),
        };
      }
      if (table === 'settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { value: { p1: { sku: 'S1' }, p3: { sku: 'S3' } } },
                error: null,
              }),
            }),
          }),
          upsert: async () => ({ error: null }),
        };
      }
      return { insert: async () => ({ error: null }) };
    });

    const batchRes = await bulkDeleteProducts(['p1', 'p2', 'p1']);
    expect(batchRes).toEqual({ success: true, deleted: 2 });
    expect(deleteInCalls).toEqual([['p1', 'p2']]);
  });

  it('computes Product Dashboard KPIs and searches across publication, ISBN, SKU, and subcategory', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    const categories = [
      { id: 'c-bk', name: 'Books', created_at: '2026-01-01T00:00:00Z' },
      { id: 'c-nb', name: 'Notebooks', created_at: '2026-01-01T00:00:00Z' },
    ];
    const products: Product[] = [
      {
        id: 'p1',
        title: 'Secretarial Practice MLQ',
        description: 'Solved question papers',
        price: 200,
        mrp: 250,
        stock: 3,
        category_id: 'c-bk',
        images: ['/a.jpg'],
        subcategory: 'Solved Papers & MLQ',
        publication: 'Nirali Prakashan',
        isbn: '9789354512345',
        sku: 'BK-SP-12',
        created_at: '2026-12-03T08:00:00Z',
        category: categories[0],
      },
      {
        id: 'p2',
        title: 'A4 Spiral Register',
        description: '300 pages ruled notebook',
        price: 100,
        mrp: null,
        stock: 0,
        category_id: 'c-nb',
        images: [],
        subcategory: 'Spiral Bound',
        brand: 'Classmate',
        created_at: '2026-11-29T10:00:00Z',
        category: categories[1],
      },
    ];

    const kpis = computeProductDashboardKpis(
      products,
      categories,
      { p1: { average: 4.5, count: 2 } },
      now
    );

    expect(kpis.totalProducts).toBe(2);
    expect(kpis.addedToday).toBe(1);
    expect(kpis.addedLast7Days).toBe(2);
    expect(kpis.lowStockCount).toBe(1);
    expect(kpis.outOfStockCount).toBe(1);
    expect(kpis.totalUnits).toBe(3);
    expect(kpis.totalInventoryValue).toBe(600);
    expect(kpis.discountedCount).toBe(1);
    expect(kpis.avgDiscountPct).toBe(20);
    expect(kpis.missingImagesCount).toBe(1);
    expect(kpis.withSubcategoryCount).toBe(2);
    expect(kpis.withBookOrBrandMetaCount).toBe(2);
    expect(kpis.withSkuCount).toBe(1);
    expect(kpis.totalReviewsCount).toBe(2);
    expect(kpis.avgCatalogRating).toBe(4.5);

    expect(fuzzySearchProducts(products, 'Nirali')[0]?.id).toBe('p1');
    expect(fuzzySearchProducts(products, 'Spiral Bound')[0]?.id).toBe('p2');
    expect(fuzzySearchProducts(products, 'BK-SP-12')[0]?.id).toBe('p1');
  });
});
