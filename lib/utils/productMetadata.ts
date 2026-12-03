export type ProductCatalogMetadata = {
  sku?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  publication?: string | null;
  author?: string | null;
  isbn?: string | null;
  edition?: string | null;
  subject?: string | null;
  language?: string | null;
  pack_size?: string | null;
  material?: string | null;
  binding?: string | null;
  grade_level?: string | null;
};

export const SUBCATEGORY_SUGGESTIONS: Record<string, string[]> = {
  books: [
    'Textbooks',
    'Reference & Guides',
    'Exam & Competitive Prep',
    'Solved Papers & MLQ',
    'Workbooks',
    'Storybooks & Novels',
    'Dictionaries & Atlas',
  ],
  notebooks: [
    'Single Line Ruled',
    'Unruled & Plain',
    'Spiral Bound',
    'Hardbound Registers',
    'Lab & Practical Journals',
    'Graph & Drawing Books',
    'Diaries & Planners',
  ],
  'pens & pencils': [
    'Gel Pens',
    'Ball Pens',
    'Fountain & Ink Pens',
    'Mechanical Pencils',
    'Graphite & HB Pencils',
    'Markers & Highlighters',
    'Refills & Ink Cartridges',
  ],
  'art supplies': [
    'Watercolors & Acrylics',
    'Sketchbooks & Canvas',
    'Crayons & Oil Pastels',
    'Color Pencils',
    'Brushes & Palettes',
    'Craft Paper & Origami',
    'Clay & Sculpting',
  ],
  'school supplies': [
    'Geometry Boxes',
    'Calculators',
    'Erasers & Sharpeners',
    'Rulers & Scales',
    'Adhesives & Tapes',
    'School Pouches & Bags',
    'ID Cards & Labels',
  ],
  'office supplies': [
    'Files & Folders',
    'A4 Copier & Printing Paper',
    'Sticky Notes & Flags',
    'Staplers & Punches',
    'Desk Organizers',
    'Whiteboards & Dusters',
    'Envelopes & Mailing',
  ],
};

export const ALL_SUBCATEGORY_SUGGESTIONS: string[] = Array.from(
  new Set(Object.values(SUBCATEGORY_SUGGESTIONS).flat())
);

export function getSuggestedSubcategories(categoryName?: string | null): string[] {
  const key = (categoryName || '').trim().toLowerCase();
  if (!key) return ALL_SUBCATEGORY_SUGGESTIONS;

  if (SUBCATEGORY_SUGGESTIONS[key]) {
    return SUBCATEGORY_SUGGESTIONS[key];
  }

  for (const [k, vals] of Object.entries(SUBCATEGORY_SUGGESTIONS)) {
    if (key.includes(k) || k.includes(key)) {
      return vals;
    }
  }

  return ALL_SUBCATEGORY_SUGGESTIONS;
}

const META_STRING_FIELDS: Array<{ key: keyof ProductCatalogMetadata; maxLen: number }> = [
  { key: 'sku', maxLen: 48 },
  { key: 'subcategory', maxLen: 64 },
  { key: 'brand', maxLen: 64 },
  { key: 'publication', maxLen: 96 },
  { key: 'author', maxLen: 96 },
  { key: 'isbn', maxLen: 32 },
  { key: 'edition', maxLen: 48 },
  { key: 'subject', maxLen: 64 },
  { key: 'language', maxLen: 40 },
  { key: 'pack_size', maxLen: 48 },
  { key: 'material', maxLen: 64 },
  { key: 'binding', maxLen: 48 },
  { key: 'grade_level', maxLen: 48 },
];

export function sanitizeCatalogMetadata(
  raw?: Partial<ProductCatalogMetadata> | null
): ProductCatalogMetadata | null {
  if (!raw || typeof raw !== 'object') return null;

  const cleaned: ProductCatalogMetadata = {};
  let hasAny = false;

  for (const { key, maxLen } of META_STRING_FIELDS) {
    const val = raw[key];
    if (typeof val === 'string') {
      const trimmed = val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
      if (trimmed) {
        cleaned[key] = trimmed;
        hasAny = true;
      }
    }
  }

  return hasAny ? cleaned : null;
}

export function normalizeTitleKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function normalizeIdentifierKey(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function generateProductSku(
  title: string,
  categoryName?: string | null,
  suffix?: string | number
): string {
  const catLetters = (categoryName || 'SD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3) || 'SD';
  const titleToken =
    title
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.slice(0, 4).toUpperCase())
      .join('-') || 'ITEM';
  const tail =
    suffix !== undefined
      ? String(suffix).toUpperCase()
      : String(Math.floor(1000 + Math.random() * 9000));
  return `${catLetters}-${titleToken}-${tail}`;
}

export type DuplicateCheckCandidate = {
  title: string;
  sku?: string | null;
  isbn?: string | null;
};

export type ExistingCatalogIdentity = {
  id: string;
  title: string;
  sku?: string | null;
  isbn?: string | null;
};

export type DuplicateConflict = {
  field: 'title' | 'sku' | 'isbn';
  conflictingId: string;
  conflictingTitle: string;
  message: string;
};

export function findDuplicateProductConflict(
  candidate: DuplicateCheckCandidate,
  existingCatalog: ExistingCatalogIdentity[],
  excludeProductId?: string
): DuplicateConflict | null {
  const candidateTitleKey = normalizeTitleKey(candidate.title || '');
  const candidateSkuKey = normalizeIdentifierKey(candidate.sku);
  const candidateIsbnKey = normalizeIdentifierKey(candidate.isbn);

  for (const item of existingCatalog) {
    if (excludeProductId && item.id === excludeProductId) continue;

    if (candidateTitleKey && normalizeTitleKey(item.title) === candidateTitleKey) {
      return {
        field: 'title',
        conflictingId: item.id,
        conflictingTitle: item.title,
        message: `Duplicate product title: "${item.title}" already exists in the catalog. Use a distinct title or edit the existing item.`,
      };
    }

    if (candidateSkuKey && normalizeIdentifierKey(item.sku) === candidateSkuKey) {
      return {
        field: 'sku',
        conflictingId: item.id,
        conflictingTitle: item.title,
        message: `Duplicate SKU "${candidate.sku}": already assigned to "${item.title}".`,
      };
    }

    if (candidateIsbnKey && normalizeIdentifierKey(item.isbn) === candidateIsbnKey) {
      return {
        field: 'isbn',
        conflictingId: item.id,
        conflictingTitle: item.title,
        message: `Duplicate ISBN "${candidate.isbn}": already assigned to "${item.title}".`,
      };
    }
  }

  return null;
}

export type ProductSpecificationRow = {
  label: string;
  value: string;
};

export function buildProductSpecificationRows(
  product: Partial<ProductCatalogMetadata> & { categoryName?: string | null }
): ProductSpecificationRow[] {
  const rows: ProductSpecificationRow[] = [];

  if (product.subcategory) rows.push({ label: 'Subcategory', value: product.subcategory });
  if (product.publication) rows.push({ label: 'Publication / Publisher', value: product.publication });
  if (product.author) rows.push({ label: 'Author', value: product.author });
  if (product.isbn) rows.push({ label: 'ISBN', value: product.isbn });
  if (product.edition) rows.push({ label: 'Edition', value: product.edition });
  if (product.subject) rows.push({ label: 'Subject', value: product.subject });
  if (product.language) rows.push({ label: 'Language', value: product.language });
  if (product.brand) rows.push({ label: 'Brand', value: product.brand });
  if (product.pack_size) rows.push({ label: 'Pack Size / Pages', value: product.pack_size });
  if (product.material) rows.push({ label: 'Material / Spec', value: product.material });
  if (product.binding) rows.push({ label: 'Binding / Finish', value: product.binding });
  if (product.grade_level) rows.push({ label: 'Grade / Level', value: product.grade_level });
  if (product.sku) rows.push({ label: 'Product Code (SKU)', value: product.sku });

  return rows;
}
