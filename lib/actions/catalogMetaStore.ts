import * as nextCache from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { Product } from '@/lib/types/database';
import {
  ProductCatalogMetadata,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';

const CATALOG_META_SETTINGS_KEY = 'product_catalog_meta_map';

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

async function fetchCatalogMetadataMapUncached(): Promise<
  Record<string, ProductCatalogMetadata>
> {
  if (!hasAdminEnv()) return {};
  try {
    const adminSupabase = createAdminClient();
    const query = adminSupabase.from('settings');
    if (!query || typeof query.select !== 'function') return {};
    const { data, error } = await query
      .select('value')
      .eq('key', CATALOG_META_SETTINGS_KEY)
      .single();

    if (error || !data || !data.value || typeof data.value !== 'object') {
      return {};
    }
    return data.value as Record<string, ProductCatalogMetadata>;
  } catch {
    return {};
  }
}

let cachedMetaGetter: (() => Promise<Record<string, ProductCatalogMetadata>>) | null = null;

export async function getCatalogMetadataMap(): Promise<
  Record<string, ProductCatalogMetadata>
> {
  if (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') {
    return fetchCatalogMetadataMapUncached();
  }
  try {
    const uc = (nextCache as { unstable_cache?: typeof import('next/cache').unstable_cache })
      .unstable_cache;
    if (typeof uc !== 'function') {
      return fetchCatalogMetadataMapUncached();
    }
    if (!cachedMetaGetter) {
      cachedMetaGetter = uc(
        fetchCatalogMetadataMapUncached,
        ['product-catalog-meta-map'],
        { revalidate: 300, tags: ['products'] }
      );
    }
    return await cachedMetaGetter();
  } catch {
    return fetchCatalogMetadataMapUncached();
  }
}

export async function saveCatalogMetadataEntry(
  productId: string,
  meta: Partial<ProductCatalogMetadata> | null | undefined
): Promise<void> {
  if (!hasAdminEnv() || !productId) return;
  try {
    const current = await fetchCatalogMetadataMapUncached();
    const sanitized = sanitizeCatalogMetadata(meta);
    const next = { ...current };
    if (sanitized) {
      next[productId] = sanitized;
    } else {
      delete next[productId];
    }
    const adminSupabase = createAdminClient();
    const query = adminSupabase.from('settings');
    if (query && typeof query.upsert === 'function') {
      await query.upsert(
        { key: CATALOG_META_SETTINGS_KEY, value: next },
        { onConflict: 'key' }
      );
      safeInvalidateProductsCache();
    }
  } catch {
    // Non-blocking fallback
  }
}

export async function saveBulkCatalogMetadata(
  entries: Array<{ id: string; meta?: Partial<ProductCatalogMetadata> | null }>
): Promise<void> {
  const valid = entries
    .map((e) => ({ id: e.id, meta: sanitizeCatalogMetadata(e.meta) }))
    .filter((e) => Boolean(e.id && e.meta));
  if (!hasAdminEnv() || valid.length === 0) return;

  try {
    const current = await fetchCatalogMetadataMapUncached();
    const next = { ...current };
    for (const item of valid) {
      if (item.meta) {
        next[item.id] = item.meta;
      }
    }
    const adminSupabase = createAdminClient();
    const query = adminSupabase.from('settings');
    if (query && typeof query.upsert === 'function') {
      await query.upsert(
        { key: CATALOG_META_SETTINGS_KEY, value: next },
        { onConflict: 'key' }
      );
      safeInvalidateProductsCache();
    }
  } catch {
    // Non-blocking fallback
  }
}

export async function removeCatalogMetadataEntries(
  productIds: string[]
): Promise<void> {
  if (!hasAdminEnv() || productIds.length === 0) return;
  try {
    const current = await fetchCatalogMetadataMapUncached();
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
    const query = adminSupabase.from('settings');
    if (query && typeof query.upsert === 'function') {
      await query.upsert(
        { key: CATALOG_META_SETTINGS_KEY, value: next },
        { onConflict: 'key' }
      );
      safeInvalidateProductsCache();
    }
  } catch {
    // Non-blocking fallback
  }
}

export function attachCatalogMetadataToProducts<T extends Product>(
  products: T[],
  metaMap: Record<string, ProductCatalogMetadata>
): T[] {
  return products.map((p) => {
    const fromRow = sanitizeCatalogMetadata(p);
    const fromMap = sanitizeCatalogMetadata(metaMap[p.id]);
    const merged = sanitizeCatalogMetadata({
      ...(fromMap || {}),
      ...(fromRow || {}),
    });

    if (!merged) return p;
    return {
      ...p,
      ...merged,
    };
  });
}
