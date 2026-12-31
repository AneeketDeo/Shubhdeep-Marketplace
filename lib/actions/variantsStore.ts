import * as nextCache from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { Product } from '@/lib/types/database';
import { ProductVariantOptions, sanitizeVariantOptions } from '@/lib/utils/variants';

const VARIANTS_SETTINGS_KEY = 'product_variants_map';

function hasAdminEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function safeInvalidateProductsCache() {
  try {
    if (typeof nextCache.revalidateTag === 'function') {
      nextCache.revalidateTag('products', 'max');
    }
  } catch {
    // Safe no-op outside Next.js request context (e.g. unit tests)
  }
}

async function fetchProductVariantsMapUncached(): Promise<
  Record<string, ProductVariantOptions>
> {
  if (!hasAdminEnv()) return {};
  try {
    const adminSupabase = createAdminClient();
    const { data, error } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', VARIANTS_SETTINGS_KEY)
      .single();

    if (error || !data || !data.value || typeof data.value !== 'object') {
      return {};
    }
    return data.value as Record<string, ProductVariantOptions>;
  } catch {
    return {};
  }
}

let cachedVariantsGetter: (() => Promise<Record<string, ProductVariantOptions>>) | null = null;

export async function getProductVariantsMap(): Promise<
  Record<string, ProductVariantOptions>
> {
  if (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') {
    return fetchProductVariantsMapUncached();
  }
  try {
    const uc = (nextCache as { unstable_cache?: typeof import('next/cache').unstable_cache })
      .unstable_cache;
    if (typeof uc !== 'function') {
      return fetchProductVariantsMapUncached();
    }
    if (!cachedVariantsGetter) {
      cachedVariantsGetter = uc(
        fetchProductVariantsMapUncached,
        ['product-variants-map'],
        { revalidate: 300, tags: ['products'] }
      );
    }
    return await cachedVariantsGetter();
  } catch {
    return fetchProductVariantsMapUncached();
  }
}

export async function saveProductVariantsEntry(
  productId: string,
  variants: ProductVariantOptions | null | undefined
): Promise<void> {
  if (!hasAdminEnv() || !productId) return;
  try {
    const current = await fetchProductVariantsMapUncached();
    const sanitized = sanitizeVariantOptions(variants);
    const next = { ...current };
    if (sanitized) {
      next[productId] = sanitized;
    } else {
      delete next[productId];
    }
    const adminSupabase = createAdminClient();
    await adminSupabase
      .from('settings')
      .upsert({ key: VARIANTS_SETTINGS_KEY, value: next }, { onConflict: 'key' });
    safeInvalidateProductsCache();
  } catch {
    // Non-blocking fallback
  }
}

export async function saveBulkProductVariants(
  entries: Array<{ id: string; variants?: ProductVariantOptions | null }>
): Promise<void> {
  const valid = entries
    .map((e) => ({ id: e.id, variants: sanitizeVariantOptions(e.variants) }))
    .filter((e) => Boolean(e.id && e.variants));
  if (!hasAdminEnv() || valid.length === 0) return;

  try {
    const current = await fetchProductVariantsMapUncached();
    const next = { ...current };
    for (const item of valid) {
      if (item.variants) {
        next[item.id] = item.variants;
      }
    }
    const adminSupabase = createAdminClient();
    await adminSupabase
      .from('settings')
      .upsert({ key: VARIANTS_SETTINGS_KEY, value: next }, { onConflict: 'key' });
    safeInvalidateProductsCache();
  } catch {
    // Non-blocking fallback
  }
}

export async function removeVariantsEntries(productIds: string[]): Promise<void> {
  if (!hasAdminEnv() || productIds.length === 0) return;
  try {
    const current = await fetchProductVariantsMapUncached();
    let changed = false;
    const next = { ...current };
    for (const id of productIds) {
      if (id in next) {
        delete next[id];
        changed = true;
      }
    }
    if (!changed) return;
    const adminSupabase = createAdminClient();
    await adminSupabase
      .from('settings')
      .upsert({ key: VARIANTS_SETTINGS_KEY, value: next }, { onConflict: 'key' });
    safeInvalidateProductsCache();
  } catch {
    // Non-blocking fallback
  }
}

export function attachVariantsToProducts<T extends Product>(
  products: T[],
  variantsMap: Record<string, ProductVariantOptions>
): T[] {
  return products.map((p) => {
    const fromRow = sanitizeVariantOptions(p.variants);
    const fromMap = sanitizeVariantOptions(variantsMap[p.id]);
    const resolved = fromRow || fromMap || null;
    return resolved ? { ...p, variants: resolved } : { ...p, variants: null };
  });
}
