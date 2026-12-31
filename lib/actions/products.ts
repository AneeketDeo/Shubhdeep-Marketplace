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
  if (process.env.USE_COLUMN_CATALOG_ONLY === 'true') {
    return products;
  }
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

function getStatelessPublicSupabase() {
  return createPublicClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );
}

export function getDiscountPercentage(price: number, mrp?: number | null): number {
  if (!mrp || mrp <= price || mrp <= 0) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}

const getCachedCategoriesData = unstable_cache(
  async (): Promise<Category[]> => {
    if (!hasPublicSupabaseEnv()) return [];
    const supabase = getStatelessPublicSupabase();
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
  },
  ['public-categories-list'],
  { revalidate: 300, tags: ['products', 'categories'] }
);

export const getCategories = cache(async (): Promise<Category[]> => {
  return getCachedCategoriesData();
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
  includeInactive?: boolean;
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

  if (!filters?.includeInactive) {
    results = results.filter((p) => p.is_active !== false);
  }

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

export type PaginatedProductsResult = {
  products: Product[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  subcategories: string[];
};

const getCachedSubcategories = unstable_cache(
  async (categoryId: string): Promise<string[]> => {
    if (!hasPublicSupabaseEnv()) return [];
    const supabase = createPublicClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
    const { data, error } = await supabase.rpc('get_category_subcategories', {
      p_category_id: categoryId === 'all' ? null : categoryId,
    });
    if (!error && Array.isArray(data)) {
      return data
        .map((r: { subcategory?: string }) => (r.subcategory || '').trim())
        .filter(Boolean);
    }
    return [];
  },
  ['category-subcategories'],
  { revalidate: 300, tags: ['products'] }
);

type ProductsPageFilters = {
  categoryId?: string;
  subcategory?: string;
  search?: string;
  sortBy?: ProductSortBy;
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
  discountOnly?: boolean;
  page?: number;
  pageSize?: number;
};

async function computeProductsPage(
  filters: ProductsPageFilters | undefined,
  useStatelessClient: boolean
): Promise<PaginatedProductsResult> {
  const pageSize = Math.max(1, Math.min(48, Math.floor(filters?.pageSize || 24)));
  const requestedPage = Math.max(1, Math.floor(filters?.page || 1));

  if (!hasPublicSupabaseEnv()) {
    return {
      products: [],
      totalCount: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      subcategories: [],
    };
  }

  const catKey = filters?.categoryId && filters.categoryId !== 'all' ? filters.categoryId : 'all';
  const subcategoriesPromise = getCachedSubcategories(catKey);

  // Fast SQL pagination path when no in-memory-only sort/search is required
  const hasSearch = Boolean(filters?.search?.trim());
  const needsInMemoryFilterOrSort =
    hasSearch || Boolean(filters?.discountOnly) || filters?.sortBy === 'discount_desc';

  if (!needsInMemoryFilterOrSort) {
    const supabase = useStatelessClient
      ? getStatelessPublicSupabase()
      : await createClient();
    let query = supabase
      .from('products')
      .select('*, category:categories(*)', { count: 'exact' })
      .neq('is_active', false);

    if (filters?.inStockOnly) {
      query = query.gt('stock', 0);
    }
    if (catKey !== 'all') {
      query = query.eq('category_id', catKey);
    }
    if (filters?.subcategory?.trim()) {
      query = query.ilike('subcategory', filters.subcategory.trim());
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

    const from = (requestedPage - 1) * pageSize;
    const to = from + pageSize - 1;
    query = query.range(from, to);

    const [{ data, count, error }, subcategories] = await Promise.all([
      query,
      subcategoriesPromise,
    ]);

    if (!error && Array.isArray(data)) {
      const enriched = await enrichProducts(data as Product[]);
      const totalCount = typeof count === 'number' ? count : enriched.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const derivedSubcategories =
        subcategories.length > 0
          ? subcategories
          : Array.from(
              new Set(enriched.map((p) => (p.subcategory || '').trim()).filter(Boolean))
            ).sort((a, b) => a.localeCompare(b));

      return {
        products: enriched,
        totalCount,
        page: Math.min(requestedPage, totalPages),
        pageSize,
        totalPages,
        subcategories: derivedSubcategories,
      };
    }
  }

  // In-memory filter/search path: in production use cached search catalog (0 DB queries on hit!)
  const [baseCatalog, subcategories] = await Promise.all([
    useStatelessClient
      ? getCachedSearchCatalog()
      : getProducts({
          categoryId: filters?.categoryId,
          subcategory: filters?.subcategory,
          search: filters?.search,
          sortBy: filters?.sortBy,
          minPrice: filters?.minPrice,
          maxPrice: filters?.maxPrice,
          inStockOnly: filters?.inStockOnly,
          discountOnly: filters?.discountOnly,
        }),
    subcategoriesPromise,
  ]);

  let allMatched = baseCatalog;
  if (useStatelessClient) {
    if (filters?.inStockOnly) {
      allMatched = allMatched.filter((p) => p.stock > 0);
    }
    if (catKey !== 'all') {
      allMatched = allMatched.filter((p) => p.category_id === catKey);
    }
    if (filters?.subcategory?.trim()) {
      const subKey = filters.subcategory.trim().toLowerCase();
      allMatched = allMatched.filter(
        (p) => (p.subcategory || '').trim().toLowerCase() === subKey
      );
    }
    if (filters?.minPrice !== undefined && Number.isFinite(filters.minPrice)) {
      allMatched = allMatched.filter((p) => Number(p.price) >= filters.minPrice!);
    }
    if (filters?.maxPrice !== undefined && Number.isFinite(filters.maxPrice)) {
      allMatched = allMatched.filter((p) => Number(p.price) <= filters.maxPrice!);
    }
    if (filters?.search?.trim()) {
      allMatched = fuzzySearchProducts(allMatched, filters.search);
    }
    if (filters?.discountOnly) {
      allMatched = allMatched.filter((p) => Boolean(p.mrp && p.mrp > p.price));
    }
    if (filters?.sortBy === 'price_asc') {
      allMatched = [...allMatched].sort((a, b) => Number(a.price) - Number(b.price));
    } else if (filters?.sortBy === 'price_desc') {
      allMatched = [...allMatched].sort((a, b) => Number(b.price) - Number(a.price));
    } else if (filters?.sortBy === 'discount_desc') {
      allMatched = [...allMatched].sort(
        (a, b) =>
          getDiscountPercentage(b.price, b.mrp) - getDiscountPercentage(a.price, a.mrp)
      );
    }
  }

  const totalCount = allMatched.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(requestedPage, totalPages);
  const start = (safePage - 1) * pageSize;
  const derivedSubcategories =
    subcategories.length > 0
      ? subcategories
      : Array.from(
          new Set(allMatched.map((p) => (p.subcategory || '').trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));

  return {
    products: allMatched.slice(start, start + pageSize),
    totalCount,
    page: safePage,
    pageSize,
    totalPages,
    subcategories: derivedSubcategories,
  };
}

const getCachedPublicProductsPage = unstable_cache(
  async (serializedFilters: string): Promise<PaginatedProductsResult> => {
    const parsed = JSON.parse(serializedFilters) as ProductsPageFilters;
    return computeProductsPage(parsed, true);
  },
  ['public-products-page'],
  { revalidate: 300, tags: ['products'] }
);

export async function getProductsPage(
  filters?: ProductsPageFilters
): Promise<PaginatedProductsResult> {
  if (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') {
    return computeProductsPage(filters, false);
  }
  const normalizedKey = JSON.stringify({
    categoryId: filters?.categoryId || 'all',
    subcategory: filters?.subcategory?.trim() || '',
    search: filters?.search?.trim() || '',
    sortBy: filters?.sortBy || 'newest',
    minPrice: filters?.minPrice ?? null,
    maxPrice: filters?.maxPrice ?? null,
    inStockOnly: Boolean(filters?.inStockOnly),
    discountOnly: Boolean(filters?.discountOnly),
    page: Math.max(1, Math.floor(filters?.page || 1)),
    pageSize: Math.max(1, Math.min(48, Math.floor(filters?.pageSize || 24))),
  });
  try {
    return await getCachedPublicProductsPage(normalizedKey);
  } catch {
    return computeProductsPage(filters, true);
  }
}

export const getCachedHomeCatalog = unstable_cache(
  async (): Promise<Product[]> => {
    if (!hasPublicSupabaseEnv()) return [];
    const supabase = createPublicClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
    const { data, error } = await supabase
      .from('products')
      .select('*, category:categories(id, name, created_at)')
      .neq('is_active', false)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return [];
    return enrichProducts((data || []) as unknown as Product[]);
  },
  ['home-catalog'],
  { revalidate: 300, tags: ['products'] }
);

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

    const activeOnly = ((data || []) as unknown as Product[]).filter(
      (p) => p.is_active !== false
    );
    return enrichProducts(activeOnly);
  },
  ['search-catalog'],
  { revalidate: 300, tags: ['products'] }
);

export async function searchProductsFast(query: string, limit = 8): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const trimmed = query.trim();

  if (trimmed) {
    try {
      const supabase = getStatelessPublicSupabase();
      if (typeof supabase.rpc === 'function') {
        const { data, error } = await supabase.rpc('search_catalog', {
          p_query: trimmed,
          p_limit: limit,
          p_offset: 0,
        });
        if (!error && Array.isArray(data)) {
          return data.map((row: Record<string, unknown>) => ({
            ...(row as unknown as Product),
            category: row.category_name
              ? {
                  id: String(row.category_id || ''),
                  name: String(row.category_name),
                  created_at: String(row.created_at || ''),
                }
              : undefined,
          }));
        }
      }
    } catch {
      // Fallback to cached catalog fuzzy search
    }
  }

  const enriched = await getCachedSearchCatalog();
  if (!trimmed) {
    return enriched.slice(0, limit);
  }
  return fuzzySearchProducts(enriched, trimmed, limit);
}

const getCachedProductById = unstable_cache(
  async (id: string): Promise<Product | null> => {
    if (!hasPublicSupabaseEnv()) return null;
    const supabase = getStatelessPublicSupabase();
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

    if (!data || (data as Product).is_active === false) return null;
    const enriched = await enrichProducts([data]);
    return enriched[0] || null;
  },
  ['product-by-id'],
  { revalidate: 300, tags: ['products'] }
);

export const getProductById = cache(async (id: string): Promise<Product | null> => {
  return getCachedProductById(id);
});

export async function getFeaturedProducts(): Promise<Product[]> {
  const all = await getCachedHomeCatalog();
  return all.slice(0, 8);
}

const getCachedRelatedProducts = unstable_cache(
  async (productId: string, categoryId: string): Promise<Product[]> => {
    if (!hasPublicSupabaseEnv()) return [];
    const supabase = getStatelessPublicSupabase();
    const { data, error } = await supabase
      .from('products')
      .select('*, category:categories(*)')
      .eq('category_id', categoryId)
      .neq('id', productId)
      .limit(8);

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

    const active = (data || []).filter((p: Product) => p.is_active !== false).slice(0, 4);
    return enrichProducts(active);
  },
  ['related-products'],
  { revalidate: 300, tags: ['products'] }
);

export async function getRelatedProducts(
  productId: string,
  categoryId: string
): Promise<Product[]> {
  return getCachedRelatedProducts(productId, categoryId);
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
