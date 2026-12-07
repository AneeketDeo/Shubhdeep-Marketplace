import { Product } from '@/lib/types/database';
import { hasConfiguredVariants } from '@/lib/utils/variants';

export type ProductAutofillFields = {
  title: string;
  description: string;
  price: number;
  mrp?: number;
  stock: number;
  category_id: string;
  subcategory: string;
  sku: string;
  brand: string;
  publication: string;
  author: string;
  isbn: string;
  edition: string;
  subject: string;
  language: string;
  pack_size: string;
  material: string;
  binding: string;
  grade_level: string;
  images: string[];
  enableVariants: boolean;
  colorsInput: string;
  sizesInput: string;
  stylesInput: string;
};

/**
 * Finds existing catalog products matching what the admin types in Product Title,
 * ranking exact prefix matches first, then substring matches, then multi-word hits.
 */
export function findAutofillProductMatches(
  query: string,
  catalog: Product[],
  limit = 6
): Product[] {
  const clean = String(query || '').trim().toLowerCase();
  if (clean.length < 2 || !Array.isArray(catalog) || catalog.length === 0) {
    return [];
  }

  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);
  const scored: Array<{ product: Product; score: number }> = [];

  for (const item of catalog) {
    const titleLower = (item.title || '').toLowerCase();
    const skuLower = (item.sku || '').toLowerCase();
    const isbnLower = (item.isbn || '').toLowerCase();
    const brandLower = (item.brand || '').toLowerCase();
    const pubLower = (item.publication || '').toLowerCase();
    const combined = `${titleLower} ${skuLower} ${isbnLower} ${brandLower} ${pubLower}`;

    let score = 0;
    if (titleLower === clean || skuLower === clean || isbnLower === clean) {
      score += 100;
    } else if (titleLower.startsWith(clean)) {
      score += 80;
    } else if (titleLower.includes(clean)) {
      score += 60;
    } else if (skuLower.includes(clean) || isbnLower.includes(clean)) {
      score += 55;
    } else if (tokens.length > 0 && tokens.every((tok) => combined.includes(tok))) {
      score += 40;
    } else {
      const matchedTokens = tokens.filter((tok) => combined.includes(tok)).length;
      if (matchedTokens > 0 && (tokens.length === 1 || matchedTokens >= Math.ceil(tokens.length / 2))) {
        score += matchedTokens * 15;
      }
    }

    if (score > 0) {
      scored.push({ product: item, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.product.title.localeCompare(b.product.title))
    .slice(0, limit)
    .map((entry) => entry.product);
}

/**
 * Builds a complete form population payload from an existing catalog product.
 */
export function buildAutofillPatchFromProduct(source: Product): ProductAutofillFields {
  const hasVariants = hasConfiguredVariants(source.variants);
  return {
    title: source.title || '',
    description: source.description || '',
    price: Number(source.price) || 0,
    mrp:
      source.mrp !== null && source.mrp !== undefined && Number.isFinite(Number(source.mrp))
        ? Number(source.mrp)
        : undefined,
    stock: Number.isFinite(Number(source.stock)) ? Number(source.stock) : 0,
    category_id: source.category_id || '',
    subcategory: source.subcategory || '',
    sku: source.sku || '',
    brand: source.brand || '',
    publication: source.publication || '',
    author: source.author || '',
    isbn: source.isbn || '',
    edition: source.edition || '',
    subject: source.subject || '',
    language: source.language || '',
    pack_size: source.pack_size || '',
    material: source.material || '',
    binding: source.binding || '',
    grade_level: source.grade_level || '',
    images: Array.isArray(source.images) ? [...source.images] : [],
    enableVariants: hasVariants,
    colorsInput: source.variants?.colors?.join(', ') || '',
    sizesInput: source.variants?.sizes?.join(', ') || '',
    stylesInput: source.variants?.styles?.join(', ') || '',
  };
}
