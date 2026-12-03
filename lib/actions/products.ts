import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createClient as createPublicClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { Product, Category } from '@/lib/types/database';
import { fuzzySearchProducts } from '@/lib/utils/fuzzySearch';
import { logAppEvent } from '@/lib/utils/logger';
import {
  attachVariantsToProducts,
  getProductVariantsMap,
} from '@/lib/actions/variantsStore';
import {
  attachCatalogMetadataToProducts,
  getCatalogMetadataMap,
} from '@/lib/actions/catalogMetaStore';

async function enrichProducts(products: Product[]): Promise<Product[]> {
  if (products.length === 0) return [];
  const [variantsMap, metaMap] = await Promise.all([
    getProductVariantsMap(),
    getCatalogMetadataMap(),
  ]);
  const withVariants = attachVariantsToProducts(products, variantsMap);
  return attachCatalogMetadataToProducts(withVariants, metaMap);
}

function hasPublicSupabaseEnv() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getDiscountPercentage(price: number, mrp?: number | null): number {
  if (!mrp || mrp <= price || mrp <= 0) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}

export const getCategories = cache(async (): Promise<Category[]> => {
  if (!hasPublicSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('name');

  if (error) {
    await logAppEvent({
      level: 'error',
      category: 'catalog',
      event: 'catalog.get_categories.failed',
      message: error.message || 'Error fetching categories',
    });
    return [];
  }

  return data || [];
});

export type ProductSortBy = 'newest' | 'price_asc' | 'price_desc' | 'discount_desc';

export async function getProducts(filters?: {
  categoryId?: string;
  subcategory?: string;
  search?: string;
  sortBy?: ProductSortBy;
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
  discountOnly?: boolean;
  includeOutOfStock?: boolean;
}): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const supabase = await createClient();
  let query = supabase
    .from('products')
    .select('*, category:categories(*)');

  if (filters?.inStockOnly) {
    query = query.gt('stock', 0);
  }

  if (filters?.categoryId && filters.categoryId !== 'all') {
    query = query.eq('category_id', filters.categoryId);
  }

  if (filters?.minPrice !== undefined && Number.isFinite(filters.minPrice)) {
    query = query.gte('price', filters.minPrice);
  }

  if (filters?.maxPrice !== undefined && Number.isFinite(filters.maxPrice)) {
    query = query.lte('price', filters.maxPrice);
  }

  if (filters?.sortBy === 'price_asc') {
    query = query.order('price', { ascending: true });
  } else if (filters?.sortBy === 'price_desc') {
    query = query.order('price', { ascending: false });
  } else {
    query = query.order('created_at', { ascending: false });
  }

  const { data, error } = await query;

  if (error) {
    await logAppEvent({
      level: 'error',
      category: 'catalog',
      event: 'catalog.get_products.failed',
      message: error.message || 'Error fetching products',
    });
    return [];
  }

  let results = await enrichProducts(data || []);

  if (filters?.subcategory && filters.subcategory.trim()) {
    const subKey = filters.subcategory.trim().toLowerCase();
    results = results.filter(
      (p) => (p.subcategory || '').trim().toLowerCase() === subKey
    );
  }

  if (filters?.search && filters.search.trim()) {
    results = fuzzySearchProducts(results, filters.search);
  }

  if (filters?.discountOnly) {
    results = results.filter((p) => p.mrp && p.mrp > p.price);
  }

  if (filters?.sortBy === 'discount_desc') {
    results = [...results].sort(
      (a, b) =>
        getDiscountPercentage(b.price, b.mrp) - getDiscountPercentage(a.price, a.mrp)
    );
  }

  return results;
}

const getCachedSearchCatalog = unstable_cache(
  async (): Promise<Product[]> => {
    if (!hasPublicSupabaseEnv()) return [];
    const supabase = createPublicClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
    const { data, error } = await supabase
      .from('products')
      .select('*, category:categories(id, name, created_at)')
      .order('created_at', { ascending: false });

    if (error) {
      await logAppEvent({
        level: 'error',
        category: 'catalog',
        event: 'catalog.search_cache.failed',
        message: error.message || 'Error fetching search catalog',
      });
      return [];
    }

    return (data || []) as unknown as Product[];
  },
  ['search-catalog'],
  { revalidate: 30, tags: ['products'] }
);

export async function searchProductsFast(query: string, limit = 8): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const catalog = await getCachedSearchCatalog();
  const enriched = await enrichProducts(catalog);
  if (!query.trim()) {
    return enriched.slice(0, limit);
  }
  return fuzzySearchProducts(enriched, query, limit);
}

export const getProductById = cache(async (id: string): Promise<Product | null> => {
  if (!hasPublicSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*)')
    .eq('id', id)
    .single();

  if (error) {
    await logAppEvent({
      level: 'error',
      category: 'catalog',
      event: 'catalog.get_product.failed',
      message: error.message || 'Error fetching product',
      metadata: { productId: id },
    });
    return null;
  }

  if (!data) return null;
  const enriched = await enrichProducts([data]);
  return enriched[0] || null;
});

export async function getFeaturedProducts(): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*)')
    .order('created_at', { ascending: false })
    .limit(8);

  if (error) {
    await logAppEvent({
      level: 'error',
      category: 'catalog',
      event: 'catalog.get_featured.failed',
      message: error.message || 'Error fetching featured products',
    });
    return [];
  }

  return enrichProducts(data || []);
}

export async function getRelatedProducts(
  productId: string,
  categoryId: string
): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*)')
    .eq('category_id', categoryId)
    .neq('id', productId)
    .limit(4);

  if (error) {
    await logAppEvent({
      level: 'error',
      category: 'catalog',
      event: 'catalog.get_related.failed',
      message: error.message || 'Error fetching related products',
      metadata: { productId, categoryId },
    });
    return [];
  }

  return enrichProducts(data || []);
}

export async function getSuggestedAddOns(
  excludeIds: string[],
  cartTitles: string[] = [],
  limit = 4
): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const catalog = await getCachedSearchCatalog();
  const excluded = new Set(excludeIds);
  const candidates = catalog.filter((p) => !excluded.has(p.id) && p.stock > 0);
  if (candidates.length === 0) return [];

  const combinedTitles = cartTitles.join(' ').toLowerCase();
  const wantsWriting = /notebook|diary|register|book|pad|sketch/i.test(combinedTitles);
  const wantsPaper = /pen|marker|pencil|highlighter|crayon|paint/i.test(combinedTitles);

  const scored = candidates.map((product) => {
    let score = 0;
    const text = `${product.title} ${product.category?.name || ''}`.toLowerCase();
    if (wantsWriting && /pen|pencil|marker|highlighter|eraser|sharpener|ruler/i.test(text)) {
      score += 3;
    }
    if (wantsPaper && /notebook|diary|pad|book|folder|file/i.test(text)) {
      score += 3;
    }
    if (Number(product.price) <= 250) {
      score += 1;
    }
    if (product.mrp && product.mrp > product.price) {
      score += 1;
    }
    return { product, score };
  });

  scored.sort((a, b) => b.score - a.score || Number(a.product.price) - Number(b.product.price));
  return scored.slice(0, limit).map((s) => s.product);
}
