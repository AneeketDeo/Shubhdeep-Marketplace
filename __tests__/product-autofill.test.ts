import { describe, it, expect } from 'vitest';
import {
  buildAutofillPatchFromProduct,
  findAutofillProductMatches,
} from '@/lib/utils/productAutofill';
import { Product } from '@/lib/types/database';

const MOCK_CATALOG: Product[] = [
  {
    id: 'p1',
    title: 'Classmate Pulse A4 Spiral Notebook 300 Pages',
    description: 'Smooth ruled spiral notebook.',
    price: 165,
    mrp: 180,
    stock: 42,
    category_id: 'cat-nb',
    subcategory: 'Notebooks & Paper',
    sku: 'NB-CLM-300',
    brand: 'Classmate',
    pack_size: '300 Pages',
    binding: 'Spiral',
    images: ['https://example.com/nb1.jpg', 'https://example.com/nb2.jpg'],
    variants: { colors: ['Blue', 'Red'], sizes: ['A4'], styles: [] },
    created_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'p2',
    title: 'NCERT Mathematics Class 10 Textbook',
    description: 'Official CBSE Class 10 Mathematics book.',
    price: 160,
    mrp: 160,
    stock: 15,
    category_id: 'cat-book',
    subcategory: 'Textbooks',
    sku: 'BK-NCERT-10M',
    publication: 'NCERT',
    author: 'NCERT Editorial',
    isbn: '9788174506344',
    edition: '2026 Edition',
    subject: 'Mathematics',
    language: 'English',
    grade_level: 'Class 10',
    images: ['https://example.com/ncert.jpg'],
    variants: null,
    created_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'p3',
    title: 'Polo Acrylic Met.Gold 10ml',
    description: 'Metallic fabric & hobby acrylic colour.',
    price: 25,
    mrp: 25,
    stock: 12,
    category_id: 'cat-art',
    subcategory: 'Art & Craft Supplies',
    sku: 'ART-POLO-001',
    brand: 'Polo',
    pack_size: '10ml',
    images: [],
    variants: null,
    created_at: '2026-12-01T00:00:00Z',
  },
];

describe('Admin Product Upload: Existing Product Autofill', () => {
  it('ranks matching products by title, SKU, ISBN, or publication as the admin types', () => {
    expect(findAutofillProductMatches('c', MOCK_CATALOG)).toEqual([]);

    const byPrefix = findAutofillProductMatches('Classmate', MOCK_CATALOG);
    expect(byPrefix.map((p) => p.id)).toEqual(['p1']);

    const byToken = findAutofillProductMatches('spiral 300', MOCK_CATALOG);
    expect(byToken.map((p) => p.id)).toEqual(['p1']);

    const byIsbn = findAutofillProductMatches('9788174506', MOCK_CATALOG);
    expect(byIsbn.map((p) => p.id)).toEqual(['p2']);

    const bySku = findAutofillProductMatches('ART-POLO', MOCK_CATALOG);
    expect(bySku.map((p) => p.id)).toEqual(['p3']);
  });

  it('populates every catalog, pricing, image, and variant field from the selected existing product', () => {
    const patchBook = buildAutofillPatchFromProduct(MOCK_CATALOG[1]);
    expect(patchBook.title).toBe('NCERT Mathematics Class 10 Textbook');
    expect(patchBook.price).toBe(160);
    expect(patchBook.mrp).toBe(160);
    expect(patchBook.stock).toBe(15);
    expect(patchBook.category_id).toBe('cat-book');
    expect(patchBook.subcategory).toBe('Textbooks');
    expect(patchBook.sku).toBe('BK-NCERT-10M');
    expect(patchBook.publication).toBe('NCERT');
    expect(patchBook.author).toBe('NCERT Editorial');
    expect(patchBook.isbn).toBe('9788174506344');
    expect(patchBook.edition).toBe('2026 Edition');
    expect(patchBook.subject).toBe('Mathematics');
    expect(patchBook.language).toBe('English');
    expect(patchBook.grade_level).toBe('Class 10');
    expect(patchBook.images).toEqual(['https://example.com/ncert.jpg']);
    expect(patchBook.enableVariants).toBe(false);

    const patchNotebook = buildAutofillPatchFromProduct(MOCK_CATALOG[0]);
    expect(patchNotebook.enableVariants).toBe(true);
    expect(patchNotebook.colorsInput).toBe('Blue, Red');
    expect(patchNotebook.sizesInput).toBe('A4');
    expect(patchNotebook.images).toHaveLength(2);
    expect(patchNotebook.binding).toBe('Spiral');
  });
});
