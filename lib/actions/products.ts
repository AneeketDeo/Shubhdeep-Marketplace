import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { Product, Category } from '@/lib/types/database';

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
    console.error('Error fetching categories:', error);
    return [];
  }

  return data || [];
});

export type ProductSortBy = 'newest' | 'price_asc' | 'price_desc' | 'discount_desc';

export async function getProducts(filters?: {
  categoryId?: string;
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

  if (!filters?.includeOutOfStock || filters?.inStockOnly) {
    query = query.gt('stock', 0);
  }

  if (filters?.categoryId && filters.categoryId !== 'all') {
    query = query.eq('category_id', filters.categoryId);
  }

  if (filters?.search) {
    const term = filters.search.trim();
    if (term) {
      query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
    }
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
    console.error('Error fetching products:', error);
    return [];
  }

  let results = data || [];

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

export const getProductById = cache(async (id: string): Promise<Product | null> => {
  if (!hasPublicSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*)')
    .eq('id', id)
    .single();

  if (error) {
    console.error('Error fetching product:', error);
    return null;
  }

  return data;
});

export async function getFeaturedProducts(): Promise<Product[]> {
  if (!hasPublicSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*)')
    .gt('stock', 0)
    .order('created_at', { ascending: false })
    .limit(8);

  if (error) {
    console.error('Error fetching featured products:', error);
    return [];
  }

  return data || [];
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
    .gt('stock', 0)
    .limit(4);

  if (error) {
    console.error('Error fetching related products:', error);
    return [];
  }

  return data || [];
}
