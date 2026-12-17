import crypto from 'node:crypto';
import { revalidatePath, revalidateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertAdmin } from '@/lib/actions/auth';
import { getCatalogMetadataMap } from '@/lib/actions/catalogMetaStore';
import { CatalogImageMatchTarget } from '@/lib/utils/productImageMatching';
import {
  extractProductImageStoragePath,
  isProductImageReferencedByOthers,
  PRODUCT_IMAGES_BUCKET,
  validateProductImageBuffer,
} from '@/lib/utils/productImageUpload';

export type AdminCatalogImageProduct = {
  id: string;
  title: string;
  sku: string | null;
  isbn: string | null;
  brand: string | null;
  pack_size: string | null;
  category_id: string | null;
  categoryName: string | null;
  images: string[];
  price: number;
  mrp: number | null;
  stock: number;
};

function revalidateImageTargets(productId?: string) {
  try {
    revalidateTag('products', 'max');
    revalidatePath('/');
    revalidatePath('/category/all');
    revalidatePath('/admin/products');
    revalidatePath('/admin/products/images');
    if (productId) {
      revalidatePath(`/product/${productId}`);
    }
  } catch {
    // Safe fallback outside Next.js request context (e.g. unit tests)
  }
}

/**
 * Loads all products + catalog metadata (SKU, ISBN, brand, pack_size) for admin image workflows.
 * Uses admin service role directly without altering storefront query files.
 */
export async function fetchAdminCatalogImageProducts(): Promise<AdminCatalogImageProduct[]> {
  await assertAdmin();
  const adminSupabase = createAdminClient();

  const [productsRes, categoriesRes, metaMap] = await Promise.all([
    adminSupabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false }),
    adminSupabase.from('categories').select('id, name'),
    getCatalogMetadataMap(),
  ]);

  if (productsRes.error || !Array.isArray(productsRes.data)) {
    throw new Error(productsRes.error?.message || 'Failed to load catalog products');
  }

  const categoryMap = new Map<string, string>();
  if (Array.isArray(categoriesRes?.data)) {
    for (const c of categoriesRes.data as Array<{ id: string; name: string }>) {
      if (c?.id && c?.name) categoryMap.set(c.id, c.name);
    }
  }

  return (productsRes.data as Array<Record<string, any>>).map((row) => {
    const id = String(row.id);
    const meta = metaMap[id] || {};
    const rawImages = Array.isArray(row.images)
      ? row.images.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];

    return {
      id,
      title: String(row.title || ''),
      sku: (row.sku ?? meta.sku ?? null) ? String(row.sku ?? meta.sku) : null,
      isbn: (row.isbn ?? meta.isbn ?? null) ? String(row.isbn ?? meta.isbn) : null,
      brand: (row.brand ?? meta.brand ?? null) ? String(row.brand ?? meta.brand) : null,
      pack_size:
        (row.pack_size ?? meta.pack_size ?? null) ? String(row.pack_size ?? meta.pack_size) : null,
      category_id: row.category_id ? String(row.category_id) : null,
      categoryName: row.category_id ? categoryMap.get(String(row.category_id)) || null : null,
      images: rawImages,
      price: Number(row.price ?? 0),
      mrp: row.mrp !== null && row.mrp !== undefined ? Number(row.mrp) : null,
      stock: Number(row.stock ?? 0),
    };
  });
}

export function toCatalogImageMatchTargets(
  products: AdminCatalogImageProduct[]
): CatalogImageMatchTarget[] {
  return products.map((p) => ({
    id: p.id,
    title: p.title,
    sku: p.sku,
    isbn: p.isbn,
    brand: p.brand,
    pack_size: p.pack_size,
    categoryName: p.categoryName,
    imagesCount: p.images.length,
  }));
}

/**
 * Deletes storage objects from `product-images` ONLY if no other product still uses that
 * exact URL or storage path. External URLs and placeholders are left untouched.
 */
export async function safelyDeleteProductImageObjects(
  adminSupabase: ReturnType<typeof createAdminClient>,
  urlsToCheck: string[],
  excludeProductId?: string
): Promise<{
  deletedPaths: string[];
  keptBecauseShared: string[];
}> {
  const uniqueUrls = Array.from(
    new Set(urlsToCheck.map((u) => (u || '').trim()).filter(Boolean))
  );
  if (uniqueUrls.length === 0) {
    return { deletedPaths: [], keptBecauseShared: [] };
  }

  try {
    const productsTable = adminSupabase.from('products');
    if (!productsTable || typeof productsTable.select !== 'function') {
      return { deletedPaths: [], keptBecauseShared: [] };
    }

    const { data: allRows, error } = await productsTable.select('id, images');
    if (error || !Array.isArray(allRows)) {
      // Fail closed: do NOT delete files if we cannot verify other products don't use them
      return { deletedPaths: [], keptBecauseShared: uniqueUrls };
    }

    const otherRows = (allRows as Array<{ id: string; images?: string[] | null }>).filter(
      (r) => !excludeProductId || r.id !== excludeProductId
    );

    const pathsToDelete: string[] = [];
    const keptBecauseShared: string[] = [];

    for (const url of uniqueUrls) {
      const storagePath = extractProductImageStoragePath(url);
      if (!storagePath) continue;

      if (isProductImageReferencedByOthers(url, otherRows, excludeProductId)) {
        keptBecauseShared.push(url);
      } else {
        pathsToDelete.push(storagePath);
      }
    }

    const uniquePaths = Array.from(new Set(pathsToDelete));
    if (
      uniquePaths.length > 0 &&
      adminSupabase.storage &&
      typeof adminSupabase.storage.from === 'function'
    ) {
      await adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).remove(uniquePaths);
    }

    return { deletedPaths: uniquePaths, keptBecauseShared };
  } catch {
    return { deletedPaths: [], keptBecauseShared: [] };
  }
}

export type UploadProductImageResult = {
  success: true;
  publicUrl: string;
  storagePath: string;
  mimeType: string;
  bytes: number;
  productId?: string;
  images?: string[];
  mode: 'append' | 'replace' | 'draft';
};

/**
 * Validates image bytes strictly on the server, uploads via `service_role`,
 * and optionally attaches to `products.images` (append-by-default; explicit confirmation for replace).
 */
export async function uploadProductImageAdmin(params: {
  buffer: Buffer;
  fileName: string;
  declaredMime?: string | null;
  productId?: string | null;
  mode?: 'append' | 'replace';
  confirmReplace?: boolean;
}): Promise<
  | UploadProductImageResult
  | { success: false; status: number; error: string }
> {
  const validation = validateProductImageBuffer(
    params.buffer,
    params.fileName,
    params.declaredMime
  );
  if (!validation.valid) {
    return { success: false, status: validation.status, error: validation.error };
  }

  const adminSupabase = createAdminClient();
  const cleanProductId = (params.productId || '').trim();
  const attachToProduct = Boolean(cleanProductId && cleanProductId !== 'draft');
  const requestedMode: 'append' | 'replace' =
    params.mode === 'replace' ? 'replace' : 'append';

  let existingImages: string[] = [];
  if (attachToProduct) {
    const { data: productRow, error: prodErr } = await adminSupabase
      .from('products')
      .select('id, images')
      .eq('id', cleanProductId)
      .single();

    if (prodErr || !productRow) {
      return { success: false, status: 404, error: 'Target product not found.' };
    }

    existingImages = Array.isArray(productRow.images)
      ? productRow.images.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];

    if (requestedMode === 'replace' && existingImages.length > 0 && !params.confirmReplace) {
      return {
        success: false,
        status: 409,
        error:
          'This product already has image(s). Explicit confirmation is required before replacing existing images.',
      };
    }
  }

  const nonce = crypto.randomBytes(6).toString('hex');
  const folder = attachToProduct ? cleanProductId.replace(/[^a-zA-Z0-9_-]/g, '') : 'drafts';
  const storagePath = `products/${folder}/${Date.now()}-${nonce}.${validation.ext}`;

  const { error: uploadErr } = await adminSupabase.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .upload(storagePath, params.buffer, {
      contentType: validation.normalizedMime,
      upsert: false,
      cacheControl: '31536000',
    });

  if (uploadErr) {
    return {
      success: false,
      status: 500,
      error: uploadErr.message || 'Failed to store product image in bucket.',
    };
  }

  const {
    data: { publicUrl },
  } = adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).getPublicUrl(storagePath);

  if (!attachToProduct) {
    return {
      success: true,
      publicUrl,
      storagePath,
      mimeType: validation.normalizedMime,
      bytes: params.buffer.length,
      mode: 'draft',
    };
  }

  const nextImages =
    requestedMode === 'replace'
      ? [publicUrl]
      : [...existingImages.filter((u) => u !== publicUrl), publicUrl];

  const { error: updateErr } = await adminSupabase
    .from('products')
    .update({ images: nextImages })
    .eq('id', cleanProductId);

  if (updateErr) {
    // Roll back newly uploaded orphan on DB update failure
    await adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([storagePath]).catch(() => {});
    return {
      success: false,
      status: 500,
      error: updateErr.message || 'Image uploaded, but updating product record failed.',
    };
  }

  if (requestedMode === 'replace' && existingImages.length > 0) {
    await safelyDeleteProductImageObjects(adminSupabase, existingImages, cleanProductId);
  }

  revalidateImageTargets(cleanProductId);

  return {
    success: true,
    publicUrl,
    storagePath,
    mimeType: validation.normalizedMime,
    bytes: params.buffer.length,
    productId: cleanProductId,
    images: nextImages,
    mode: requestedMode,
  };
}
