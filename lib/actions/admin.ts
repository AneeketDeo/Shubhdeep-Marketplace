'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertAdmin } from '@/lib/actions/auth';
import {
  DuplicateInvoiceConflict,
  findAlreadyImportedInvoiceConflicts,
} from '@/lib/actions/invoiceTracking';
import {
  ProductVariantOptions,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';
import {
  removeVariantsEntries,
  saveBulkProductVariants,
  saveProductVariantsEntry,
} from '@/lib/actions/variantsStore';
import {
  getCatalogMetadataMap,
  removeCatalogMetadataEntries,
  saveBulkCatalogMetadata,
  saveCatalogMetadataEntry,
} from '@/lib/actions/catalogMetaStore';
import {
  DuplicateCheckCandidate,
  ExistingCatalogIdentity,
  ProductCatalogMetadata,
  findDuplicateProductConflict,
  normalizeIdentifierKey,
  normalizeTitleKey,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';
import { safelyDeleteProductImageObjects } from '@/lib/actions/productImages';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';

export type ProductInput = {
  title: string;
  description: string;
  price: number;
  mrp?: number | null;
  stock: number;
  category_id: string;
  images: string[];
  variants?: ProductVariantOptions | null;
} & ProductCatalogMetadata;

async function fetchExistingCatalogIdentities(
  adminSupabase: ReturnType<typeof createAdminClient>
): Promise<ExistingCatalogIdentity[]> {
  try {
    const table = adminSupabase.from('products');
    if (!table || typeof table.select !== 'function') {
      return [];
    }
    const { data, error } = await table.select('id, title');
    if (error || !Array.isArray(data)) {
      return [];
    }
    const metaMap = await getCatalogMetadataMap();
    return (data as Array<{ id: string; title: string; sku?: string | null; isbn?: string | null }>).map(
      (row) => ({
        id: row.id,
        title: row.title || '',
        sku: row.sku ?? metaMap[row.id]?.sku ?? null,
        isbn: row.isbn ?? metaMap[row.id]?.isbn ?? null,
      })
    );
  } catch {
    return [];
  }
}

async function checkSingleProductDuplicate(
  adminSupabase: ReturnType<typeof createAdminClient>,
  candidate: DuplicateCheckCandidate,
  excludeProductId?: string
): Promise<string | null> {
  const existing = await fetchExistingCatalogIdentities(adminSupabase);
  if (existing.length === 0) return null;
  const conflict = findDuplicateProductConflict(candidate, existing, excludeProductId);
  return conflict ? conflict.message : null;
}

function revalidateStoreAndAdmin(productId?: string) {
  revalidateTag('products', 'max');
  revalidateTag('categories', 'max');
  revalidatePath('/');
  revalidatePath('/category/all');
  revalidatePath('/admin/products');
  revalidatePath('/admin/billing');
  revalidatePath('/admin/categories');
  if (productId) {
    revalidatePath(`/product/${productId}`);
  }
}

function isMissingColumnError(error: { message?: string } | null | undefined, col: string): boolean {
  const msg = (error?.message || '').toLowerCase();
  return msg.includes(col.toLowerCase()) && (msg.includes('column') || msg.includes('schema cache'));
}

export async function createProduct(
  data: ProductInput
): Promise<{ success: boolean; productId?: string; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const sanitizedVariants = sanitizeVariantOptions(data.variants);
  const sanitizedMeta = sanitizeCatalogMetadata(data);

  const duplicateError = await checkSingleProductDuplicate(adminSupabase, {
    title: data.title,
    sku: sanitizedMeta?.sku,
    isbn: sanitizedMeta?.isbn,
  });
  if (duplicateError) {
    return { success: false, error: duplicateError };
  }

  const payload = {
    title: data.title.trim(),
    description: data.description,
    price: data.price,
    stock: data.stock,
    category_id: data.category_id,
    images: data.images,
    ...(data.mrp !== undefined ? { mrp: data.mrp } : {}),
    ...(sanitizedVariants ? { variants: sanitizedVariants } : {}),
  };

  let { error } = await adminSupabase.from('products').insert(payload);

  // Graceful fallback if DB hasn't added `variants` or `mrp` column yet
  if (error && (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))) {
    const fallbackPayload: Record<string, unknown> = {
      title: data.title.trim(),
      description: data.description,
      price: data.price,
      stock: data.stock,
      category_id: data.category_id,
      images: data.images,
    };
    if (data.mrp !== undefined && !error.message?.toLowerCase().includes('mrp')) {
      fallbackPayload.mrp = data.mrp;
    }
    const retry = await adminSupabase.from('products').insert(fallbackPayload);
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  let createdProductId: string | undefined;
  try {
    const table = adminSupabase.from('products');
    if (table && typeof table.select === 'function') {
      const { data: latestRow } = await table
        .select('id')
        .eq('title', data.title.trim())
        .order('created_at', { ascending: false })
        .limit(1)
        .single();
      if (latestRow?.id) {
        createdProductId = latestRow.id;
        if (sanitizedVariants || sanitizedMeta) {
          await Promise.all([
            sanitizedVariants
              ? saveProductVariantsEntry(latestRow.id, sanitizedVariants)
              : Promise.resolve(),
            sanitizedMeta
              ? saveCatalogMetadataEntry(latestRow.id, sanitizedMeta)
              : Promise.resolve(),
          ]);
        }
      }
    }
  } catch {
    // Safe fallback when mocked or offline
  }

  revalidateStoreAndAdmin(createdProductId);
  return { success: true, productId: createdProductId };
}

export async function updateProduct(
  id: string,
  data: ProductInput
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const sanitizedVariants = sanitizeVariantOptions(data.variants);
  const sanitizedMeta = sanitizeCatalogMetadata(data);

  const duplicateError = await checkSingleProductDuplicate(
    adminSupabase,
    {
      title: data.title,
      sku: sanitizedMeta?.sku,
      isbn: sanitizedMeta?.isbn,
    },
    id
  );
  if (duplicateError) {
    return { success: false, error: duplicateError };
  }

  const payload = {
    title: data.title.trim(),
    description: data.description,
    price: data.price,
    stock: data.stock,
    category_id: data.category_id,
    images: data.images,
    ...(data.mrp !== undefined ? { mrp: data.mrp } : {}),
    variants: sanitizedVariants,
  };

  let previousImages: string[] = [];
  try {
    const prodTable = adminSupabase.from('products');
    if (prodTable && typeof prodTable.select === 'function') {
      const { data: prevRow } = await prodTable.select('images').eq('id', id).single();
      if (Array.isArray(prevRow?.images)) {
        previousImages = prevRow.images.filter((u: unknown): u is string => typeof u === 'string');
      }
    }
  } catch {
    // Non-blocking fallback when mocked
  }

  let { error } = await adminSupabase.from('products').update(payload).eq('id', id);

  if (error && (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))) {
    const fallbackPayload: Record<string, unknown> = {
      title: data.title.trim(),
      description: data.description,
      price: data.price,
      stock: data.stock,
      category_id: data.category_id,
      images: data.images,
    };
    if (data.mrp !== undefined && !error.message?.toLowerCase().includes('mrp')) {
      fallbackPayload.mrp = data.mrp;
    }
    const retry = await adminSupabase.from('products').update(fallbackPayload).eq('id', id);
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  await Promise.all([
    saveProductVariantsEntry(id, sanitizedVariants),
    saveCatalogMetadataEntry(id, sanitizedMeta),
  ]);

  const removedImages = previousImages.filter((url) => !(data.images || []).includes(url));
  if (removedImages.length > 0) {
    await safelyDeleteProductImageObjects(adminSupabase, removedImages, id);
  }

  revalidateStoreAndAdmin(id);
  return { success: true };
}

export async function deleteProduct(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();

  let previousImages: string[] = [];
  try {
    const prodTable = adminSupabase.from('products');
    if (prodTable && typeof prodTable.select === 'function') {
      const { data: prevRow } = await prodTable.select('images').eq('id', id).single();
      if (Array.isArray(prevRow?.images)) {
        previousImages = prevRow.images.filter((u: unknown): u is string => typeof u === 'string');
      }
    }
  } catch {
    // Non-blocking fallback
  }

  const { error } = await adminSupabase.from('products').delete().eq('id', id);

  if (error) {
    return { success: false, error: error.message };
  }

  await Promise.all([
    saveProductVariantsEntry(id, null),
    saveCatalogMetadataEntry(id, null),
  ]);

  if (previousImages.length > 0) {
    await safelyDeleteProductImageObjects(adminSupabase, previousImages);
  }

  revalidateStoreAndAdmin(id);
  return { success: true };
}

export async function bulkDeleteProducts(
  ids: string[]
): Promise<{ success: boolean; deleted?: number; error?: string }> {
  const startedAt = Date.now();
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim())
    )
  ).slice(0, 500);

  if (uniqueIds.length === 0) {
    return { success: false, error: 'No product IDs selected for deletion' };
  }

  const adminSupabase = createAdminClient();

  let removedImages: string[] = [];
  try {
    const prodTable = adminSupabase.from('products');
    if (prodTable && typeof prodTable.select === 'function') {
      const { data: prevRows } = await prodTable.select('id, images').in('id', uniqueIds);
      if (Array.isArray(prevRows)) {
        removedImages = prevRows.flatMap((row: { images?: unknown }) =>
          Array.isArray(row?.images)
            ? row.images.filter((u: unknown): u is string => typeof u === 'string')
            : []
        );
      }
    }
  } catch {
    // Non-blocking fallback
  }

  const { error } = await adminSupabase
    .from('products')
    .delete()
    .in('id', uniqueIds);

  if (error) {
    return { success: false, error: error.message || 'Bulk delete failed' };
  }

  await Promise.all([
    removeVariantsEntries(uniqueIds),
    removeCatalogMetadataEntries(uniqueIds),
  ]);

  if (removedImages.length > 0) {
    await safelyDeleteProductImageObjects(adminSupabase, removedImages);
  }

  await logAppEvent({
    level: 'info',
    category: 'admin',
    event: 'admin.products.bulk_delete',
    message: `Bulk deleted ${uniqueIds.length} product(s)`,
    durationMs: Date.now() - startedAt,
    metadata: { count: uniqueIds.length },
  });

  revalidateStoreAndAdmin();
  return { success: true, deleted: uniqueIds.length };
}

export async function bulkCreateProducts(
  products: ProductInput[]
): Promise<{
  success: boolean;
  error?: string;
  created?: number;
  failed?: number;
  duplicateErrors?: string[];
}> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Unauthorized',
      created: 0,
      failed: products.length,
    };
  }

  const adminSupabase = createAdminClient();
  const existingCatalog = await fetchExistingCatalogIdentities(adminSupabase);

  const seenTitleKeys = new Set<string>(
    existingCatalog.map((item) => normalizeTitleKey(item.title)).filter(Boolean)
  );
  const seenSkuKeys = new Set<string>(
    existingCatalog.map((item) => normalizeIdentifierKey(item.sku)).filter(Boolean)
  );
  const seenIsbnKeys = new Set<string>(
    existingCatalog.map((item) => normalizeIdentifierKey(item.isbn)).filter(Boolean)
  );

  const duplicateErrors: string[] = [];
  const acceptedInputs: ProductInput[] = [];

  products.forEach((p, idx) => {
    const titleKey = normalizeTitleKey(p.title || '');
    const skuKey = normalizeIdentifierKey(p.sku);
    const isbnKey = normalizeIdentifierKey(p.isbn);

    if (titleKey && seenTitleKeys.has(titleKey)) {
      duplicateErrors.push(
        `Product #${idx + 1} ("${p.title}"): Duplicate product title skipped`
      );
      return;
    }
    if (skuKey && seenSkuKeys.has(skuKey)) {
      duplicateErrors.push(
        `Product #${idx + 1} ("${p.title}"): Duplicate SKU "${p.sku}" skipped`
      );
      return;
    }
    if (isbnKey && seenIsbnKeys.has(isbnKey)) {
      duplicateErrors.push(
        `Product #${idx + 1} ("${p.title}"): Duplicate ISBN "${p.isbn}" skipped`
      );
      return;
    }

    if (titleKey) seenTitleKeys.add(titleKey);
    if (skuKey) seenSkuKeys.add(skuKey);
    if (isbnKey) seenIsbnKeys.add(isbnKey);
    acceptedInputs.push(p);
  });

  if (acceptedInputs.length === 0) {
    return {
      success: false,
      error: duplicateErrors[0] || 'All uploaded products were duplicates.',
      created: 0,
      failed: products.length,
      duplicateErrors,
    };
  }

  const normalizedRows = acceptedInputs.map((p) => {
    const sanitizedVariants = sanitizeVariantOptions(p.variants);
    return {
      title: p.title.trim(),
      description: p.description,
      price: p.price,
      stock: p.stock,
      category_id: p.category_id,
      images: p.images,
      ...(p.mrp !== undefined ? { mrp: p.mrp } : {}),
      ...(sanitizedVariants ? { variants: sanitizedVariants } : {}),
    };
  });

  let { error, data } = await adminSupabase
    .from('products')
    .insert(normalizedRows)
    .select();

  if (
    error &&
    (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))
  ) {
    const stripMrp = error.message?.toLowerCase().includes('mrp');
    const stripped = normalizedRows.map((row) => {
      const copy: Record<string, unknown> = { ...row };
      delete copy.variants;
      if (stripMrp) delete copy.mrp;
      return copy;
    });
    const retry = await adminSupabase.from('products').insert(stripped).select();
    error = retry.error;
    data = retry.data;
  }

  if (error) {
    return {
      success: false,
      error: error.message,
      created: 0,
      failed: products.length,
      duplicateErrors,
    };
  }

  if (Array.isArray(data)) {
    const variantEntries = data.map((createdRow: { id: string }, index: number) => ({
      id: createdRow.id,
      variants: acceptedInputs[index]?.variants ?? null,
    }));
    const metaEntries = data.map((createdRow: { id: string }, index: number) => ({
      id: createdRow.id,
      meta: sanitizeCatalogMetadata(acceptedInputs[index]),
    }));
    await Promise.all([
      saveBulkProductVariants(variantEntries),
      saveBulkCatalogMetadata(metaEntries),
    ]);
  }

  revalidateStoreAndAdmin();
  return {
    success: true,
    created: data?.length || 0,
    failed: duplicateErrors.length,
    duplicateErrors,
  };
}

export async function createCategory(
  name: string
): Promise<{
  success: boolean;
  category?: { id: string; name: string };
  alreadyExisted?: boolean;
  error?: string;
}> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const trimmed = name.trim();
  if (!trimmed) {
    return { success: false, error: 'Category name is required' };
  }

  const adminSupabase = createAdminClient();

  // Check for existing category (case-insensitive) to avoid duplicate errors during agentic creation
  try {
    const catTable = adminSupabase.from('categories');
    if (catTable && typeof catTable.select === 'function') {
      const { data: existingRows } = await catTable.select('id, name');
      if (Array.isArray(existingRows)) {
        const hit = existingRows.find(
          (c: { id?: string; name?: string }) =>
            typeof c?.name === 'string' &&
            c.name.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (hit?.id && hit?.name) {
          return {
            success: true,
            category: { id: String(hit.id), name: String(hit.name) },
            alreadyExisted: true,
          };
        }
      }
    }
  } catch {
    // Non-blocking when mocked
  }

  const insertBuilder = adminSupabase.from('categories').insert({ name: trimmed });
  let createdRow: { id?: string; name?: string } | null = null;
  let error: { message: string } | null = null;

  if (insertBuilder && typeof (insertBuilder as any).select === 'function') {
    const res = await (insertBuilder as any).select('id, name').single();
    createdRow = res.data || null;
    error = res.error || null;
  } else {
    const res = await insertBuilder;
    error = (res as any)?.error || null;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return {
    success: true,
    category:
      createdRow?.id && createdRow?.name
        ? { id: String(createdRow.id), name: String(createdRow.name) }
        : undefined,
  };
}

export async function updateCategory(
  id: string,
  name: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const trimmed = name.trim();
  if (!trimmed) {
    return { success: false, error: 'Category name is required' };
  }

  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase
    .from('categories')
    .update({ name: trimmed })
    .eq('id', id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return { success: true };
}

export async function deleteCategory(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase.from('categories').delete().eq('id', id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return { success: true };
}

export type InvoiceCreateItemInput = ProductInput & {
  clientRowId?: string;
  documentId?: string;
  dbItemId?: string;
};

export type InvoiceRestockInput = {
  clientRowId?: string;
  documentId?: string;
  dbItemId?: string;
  productId: string;
  title?: string;
  addStock: number;
  price?: number;
  mrp?: number | null;
};

export type InvoiceImportRecordInput = {
  documentId?: string;
  supplierName: string;
  invoiceNumber: string;
  pageNumber?: number;
  itemCount: number;
};

export type InvoiceFailedItem = {
  rowId: string;
  title: string;
  error: string;
};

async function recordImportedInvoiceFingerprints(
  adminSupabase: ReturnType<typeof createAdminClient>,
  records: InvoiceImportRecordInput[]
): Promise<void> {
  if (!Array.isArray(records) || records.length === 0) return;
  try {
    const valid = records.filter((r) => String(r.invoiceNumber || '').trim().length > 0);
    if (valid.length === 0) return;

    const { data: currentRow } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', 'imported_invoice_fingerprints')
      .maybeSingle();

    const existingList = Array.isArray(currentRow?.value)
      ? (currentRow.value as Array<Record<string, unknown>>)
      : [];

    const nowIso = new Date().toISOString();
    const byKey = new Map<string, Record<string, unknown>>();
    for (const item of existingList) {
      if (item && typeof item === 'object' && item.invoiceNumber) {
        const key = `${String(item.supplierName || '').toLowerCase().replace(/[^a-z0-9]/g, '')}::${String(item.invoiceNumber).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        byKey.set(key, item);
      }
    }

    for (const rec of valid) {
      const supplierName = String(rec.supplierName || '').trim();
      const invoiceNumber = String(rec.invoiceNumber || '').trim();
      const key = `${supplierName.toLowerCase().replace(/[^a-z0-9]/g, '')}::${invoiceNumber.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      byKey.set(key, {
        supplierName,
        invoiceNumber,
        itemCount: rec.itemCount,
        importedAt: nowIso,
      });
    }

    const updated = Array.from(byKey.values()).slice(-500);
    await adminSupabase
      .from('settings')
      .upsert(
        { key: 'imported_invoice_fingerprints', value: updated },
        { onConflict: 'key' }
      );
  } catch {
    // Non-fatal if settings table unavailable
  }
}

/**
 * Imports confirmed invoice line items:
 * - Creates selected new items (reusing duplicate & metadata validation)
 * - Accumulates stock (and optionally updates price/MRP) for matched existing products
 * - Reports exact succeededRowIds & failedItems so retrying never double-restocks succeeded items
 */
export async function importInvoiceProducts(params: {
  createItems: InvoiceCreateItemInput[];
  restockItems: InvoiceRestockInput[];
  invoiceRecords?: InvoiceImportRecordInput[];
  confirmedDuplicateKeys?: string[];
}): Promise<{
  success: boolean;
  partialSuccess?: boolean;
  requiresDuplicateConfirmation?: boolean;
  duplicateInvoiceConflicts?: DuplicateInvoiceConflict[];
  created: number;
  restocked: number;
  failed: number;
  succeededRowIds: string[];
  alreadyImportedRowIds: string[];
  createdProductIds?: Record<string, string>;
  failedItems: InvoiceFailedItem[];
  duplicateErrors: string[];
  error?: string;
}> {
  let adminUser: { id?: string; email?: string | null } = {};
  try {
    adminUser = (await assertAdmin()) || {};
  } catch (err: any) {
    const failedItems: InvoiceFailedItem[] = [
      ...(params.createItems || []).map((c, idx) => ({
        rowId: c.clientRowId || `create-${idx}`,
        title: c.title || `Item #${idx + 1}`,
        error: err.message || 'Unauthorized',
      })),
      ...(params.restockItems || []).map((r, idx) => ({
        rowId: r.clientRowId || `restock-${idx}`,
        title: r.title || r.productId,
        error: err.message || 'Unauthorized',
      })),
    ];
    return {
      success: false,
      created: 0,
      restocked: 0,
      failed: failedItems.length,
      succeededRowIds: [],
      alreadyImportedRowIds: [],
      failedItems,
      duplicateErrors: [],
      error: err.message || 'Unauthorized',
    };
  }

  const adminSupabase = createAdminClient();
  const actorUserId =
    adminUser?.id &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(adminUser.id)
      ? adminUser.id
      : null;
  const actorEmail = adminUser?.email || null;

  // Server-side guard (Req #3): re-importing a previously imported invoice requires explicit confirmation
  if (Array.isArray(params.invoiceRecords) && params.invoiceRecords.length > 0) {
    try {
      const conflicts = await findAlreadyImportedInvoiceConflicts(
        params.invoiceRecords.map((rec) => ({
          documentId: rec.documentId,
          supplierName: rec.supplierName,
          invoiceNumber: rec.invoiceNumber,
        })),
        adminSupabase
      );
      const confirmedSet = new Set(
        (params.confirmedDuplicateKeys || []).map((k) => String(k).trim().toLowerCase())
      );
      const unconfirmed = conflicts.filter(
        (c) => !confirmedSet.has(c.key.toLowerCase())
      );

      if (unconfirmed.length > 0) {
        return {
          success: false,
          requiresDuplicateConfirmation: true,
          duplicateInvoiceConflicts: unconfirmed,
          created: 0,
          restocked: 0,
          failed: 0,
          succeededRowIds: [],
          alreadyImportedRowIds: [],
          failedItems: [],
          duplicateErrors: unconfirmed.map(
            (c) => `Invoice #${c.invoiceNumber}${c.supplierName ? ` (${c.supplierName})` : ''} was already imported previously.`
          ),
          error:
            unconfirmed.length === 1
              ? `Duplicate invoice confirmation required: ${unconfirmed[0].supplierName || 'Supplier'} Inv #${unconfirmed[0].invoiceNumber} was already imported.`
              : `Duplicate invoice confirmation required for ${unconfirmed.length} previously imported invoice(s).`,
        };
      }
    } catch {
      // Non-fatal if invoice_documents table isn't migrated yet
    }
  }

  let created = 0;
  let restocked = 0;
  let failed = 0;
  const succeededRowIds: string[] = [];
  const alreadyImportedRowIds: string[] = [];
  const createdProductIds: Record<string, string> = {};
  const failedItems: InvoiceFailedItem[] = [];
  const duplicateErrors: string[] = [];
  let fatalError: string | undefined;

  const markAtomicValidationFailure = async (
    documentId: string | undefined,
    clientRowId: string,
    dbItemId: string | undefined,
    errMsg: string
  ) => {
    if (!documentId) return;
    try {
      const q = adminSupabase
        .from('invoice_document_items')
        .update({
          import_status: 'failed',
          import_error: errMsg,
          updated_at: new Date().toISOString(),
        });
      await (dbItemId
        ? q.eq('id', dbItemId)
        : q.eq('document_id', documentId).eq('client_row_id', clientRowId));
      await adminSupabase.rpc('recompute_invoice_document_status', {
        p_document_id: documentId,
        p_actor_user_id: actorUserId,
        p_actor_email: actorEmail,
      });
    } catch {
      // Best-effort status sync
    }
  };

  if (Array.isArray(params.createItems) && params.createItems.length > 0) {
    const existingCatalog = await fetchExistingCatalogIdentities(adminSupabase);
    const seenTitleKeys = new Set<string>(
      existingCatalog.map((item) => normalizeTitleKey(item.title)).filter(Boolean)
    );
    const seenSkuKeys = new Set<string>(
      existingCatalog.map((item) => normalizeIdentifierKey(item.sku)).filter(Boolean)
    );
    const seenIsbnKeys = new Set<string>(
      existingCatalog.map((item) => normalizeIdentifierKey(item.isbn)).filter(Boolean)
    );

    const atomicCreateEntries: Array<{ input: InvoiceCreateItemInput; rowId: string }> = [];
    const legacyCreateEntries: Array<{ input: InvoiceCreateItemInput; rowId: string }> = [];

    for (let idx = 0; idx < params.createItems.length; idx++) {
      const p = params.createItems[idx];
      const rowId = p.clientRowId || `create-${idx}`;
      const titleKey = normalizeTitleKey(p.title || '');
      const skuKey = normalizeIdentifierKey(p.sku);
      const isbnKey = normalizeIdentifierKey(p.isbn);

      if (titleKey && seenTitleKeys.has(titleKey)) {
        const msg = `Duplicate product title "${p.title}" already exists in catalog or batch`;
        duplicateErrors.push(msg);
        failedItems.push({ rowId, title: p.title, error: msg });
        failed += 1;
        await markAtomicValidationFailure(p.documentId, rowId, p.dbItemId, msg);
        continue;
      }
      if (skuKey && seenSkuKeys.has(skuKey)) {
        const msg = `Duplicate SKU "${p.sku}" already assigned`;
        duplicateErrors.push(msg);
        failedItems.push({ rowId, title: p.title, error: msg });
        failed += 1;
        await markAtomicValidationFailure(p.documentId, rowId, p.dbItemId, msg);
        continue;
      }
      if (isbnKey && seenIsbnKeys.has(isbnKey)) {
        const msg = `Duplicate ISBN "${p.isbn}" already assigned`;
        duplicateErrors.push(msg);
        failedItems.push({ rowId, title: p.title, error: msg });
        failed += 1;
        await markAtomicValidationFailure(p.documentId, rowId, p.dbItemId, msg);
        continue;
      }

      if (titleKey) seenTitleKeys.add(titleKey);
      if (skuKey) seenSkuKeys.add(skuKey);
      if (isbnKey) seenIsbnKeys.add(isbnKey);

      if (p.documentId) {
        atomicCreateEntries.push({ input: p, rowId });
      } else {
        legacyCreateEntries.push({ input: p, rowId });
      }
    }

    // Tracked atomic Postgres RPC creates (single DB transaction per item)
    if (atomicCreateEntries.length > 0) {
      const variantEntries: Array<{ id: string; variants: ProductVariantOptions | null }> = [];
      const metaEntries: Array<{ id: string; meta: ProductCatalogMetadata | null }> = [];

      for (const entry of atomicCreateEntries) {
        const p = entry.input;
        const sanitizedVariants = sanitizeVariantOptions(p.variants);
        const { data: rpcData, error: rpcErr } = await adminSupabase.rpc(
          'import_invoice_document_item_atomic',
          {
            p_document_id: p.documentId,
            p_client_row_id: entry.rowId,
            p_item_id: p.dbItemId || null,
            p_mode: 'create',
            p_title: p.title.trim(),
            p_description: p.description || '',
            p_price: p.price,
            p_mrp: p.mrp ?? null,
            p_stock: Math.max(0, Math.round(Number(p.stock) || 0)),
            p_category_id: p.category_id || null,
            p_images: p.images || [],
            p_variants: sanitizedVariants || null,
            p_target_product_id: null,
            p_update_mrp: false,
            p_actor_user_id: actorUserId,
            p_actor_email: actorEmail,
          }
        );

        if (rpcErr) {
          failed += 1;
          fatalError = fatalError || rpcErr.message;
          failedItems.push({ rowId: entry.rowId, title: p.title, error: rpcErr.message });
          continue;
        }

        const outcome = (rpcData || {}) as {
          ok?: boolean;
          already_imported?: boolean;
          product_id?: string;
          error?: string;
        };

        if (outcome.already_imported) {
          alreadyImportedRowIds.push(entry.rowId);
          succeededRowIds.push(entry.rowId);
          if (outcome.product_id) createdProductIds[entry.rowId] = outcome.product_id;
          continue;
        }

        if (outcome.ok && outcome.product_id) {
          created += 1;
          succeededRowIds.push(entry.rowId);
          createdProductIds[entry.rowId] = outcome.product_id;
          variantEntries.push({ id: outcome.product_id, variants: p.variants ?? null });
          metaEntries.push({ id: outcome.product_id, meta: sanitizeCatalogMetadata(p) });
        } else {
          const msg = outcome.error || 'Failed to insert product atomically';
          failed += 1;
          fatalError = fatalError || msg;
          failedItems.push({ rowId: entry.rowId, title: p.title, error: msg });
        }
      }

      if (variantEntries.length > 0 || metaEntries.length > 0) {
        await Promise.all([
          variantEntries.length > 0 ? saveBulkProductVariants(variantEntries) : Promise.resolve(),
          metaEntries.length > 0 ? saveBulkCatalogMetadata(metaEntries) : Promise.resolve(),
        ]);
      }
    }

    const acceptedEntries = legacyCreateEntries;

    if (acceptedEntries.length > 0) {
      const toRowPayload = (p: InvoiceCreateItemInput) => {
        const sanitizedVariants = sanitizeVariantOptions(p.variants);
        return {
          title: p.title.trim(),
          description: p.description,
          price: p.price,
          stock: p.stock,
          category_id: p.category_id,
          images: p.images,
          ...(p.mrp !== undefined ? { mrp: p.mrp } : {}),
          ...(sanitizedVariants ? { variants: sanitizedVariants } : {}),
        };
      };

      const normalizedRows = acceptedEntries.map((e) => toRowPayload(e.input));
      let { error, data } = await adminSupabase
        .from('products')
        .insert(normalizedRows)
        .select();

      if (
        error &&
        (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))
      ) {
        const stripMrp = error.message?.toLowerCase().includes('mrp');
        const stripped = normalizedRows.map((row) => {
          const copy: Record<string, unknown> = { ...row };
          delete copy.variants;
          if (stripMrp) delete copy.mrp;
          return copy;
        });
        const retry = await adminSupabase.from('products').insert(stripped).select();
        error = retry.error;
        data = retry.data;
      }

      if (!error && Array.isArray(data)) {
        created = data.length;
        for (const entry of acceptedEntries) {
          succeededRowIds.push(entry.rowId);
        }
        const variantEntries = data.map((createdRow: { id: string }, index: number) => ({
          id: createdRow.id,
          variants: acceptedEntries[index]?.input?.variants ?? null,
        }));
        const metaEntries = data.map((createdRow: { id: string }, index: number) => ({
          id: createdRow.id,
          meta: sanitizeCatalogMetadata(acceptedEntries[index]?.input),
        }));
        await Promise.all([
          saveBulkProductVariants(variantEntries),
          saveBulkCatalogMetadata(metaEntries),
        ]);
      } else {
        // Fallback to per-row insert so valid items still succeed and exact failing items report cleanly
        for (const entry of acceptedEntries) {
          const rowPayload = toRowPayload(entry.input);
          let { data: singleData, error: singleErr } = await adminSupabase
            .from('products')
            .insert(rowPayload)
            .select('id')
            .single();

          if (
            singleErr &&
            (isMissingColumnError(singleErr, 'variants') ||
              singleErr.message?.toLowerCase().includes('mrp'))
          ) {
            const stripped: Record<string, unknown> = { ...rowPayload };
            delete stripped.variants;
            if (singleErr.message?.toLowerCase().includes('mrp')) delete stripped.mrp;
            const retrySingle = await adminSupabase
              .from('products')
              .insert(stripped)
              .select('id')
              .single();
            singleErr = retrySingle.error;
            singleData = retrySingle.data;
          }

          if (singleErr || !singleData) {
            const errMsg = singleErr?.message || error?.message || 'Failed to insert product';
            failed += 1;
            fatalError = fatalError || errMsg;
            failedItems.push({ rowId: entry.rowId, title: entry.input.title, error: errMsg });
          } else {
            created += 1;
            succeededRowIds.push(entry.rowId);
            await Promise.all([
              saveBulkProductVariants([
                { id: singleData.id, variants: entry.input.variants ?? null },
              ]),
              saveBulkCatalogMetadata([
                { id: singleData.id, meta: sanitizeCatalogMetadata(entry.input) },
              ]),
            ]);
          }
        }
      }
    }
  }

  if (Array.isArray(params.restockItems) && params.restockItems.length > 0) {
    const atomicRestocks = params.restockItems.filter((r) => Boolean(r.documentId));
    const legacyRestocks = params.restockItems.filter((r) => !r.documentId);

    for (const item of atomicRestocks) {
      const rowId = item.clientRowId || item.productId;
      const addQty = Math.max(0, Math.round(Number(item.addStock) || 0));
      const { data: rpcData, error: rpcErr } = await adminSupabase.rpc(
        'import_invoice_document_item_atomic',
        {
          p_document_id: item.documentId,
          p_client_row_id: rowId,
          p_item_id: item.dbItemId || null,
          p_mode: 'restock',
          p_title: item.title || '',
          p_description: '',
          p_price: typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0 ? item.price : null,
          p_mrp: item.mrp ?? null,
          p_stock: addQty,
          p_category_id: null,
          p_images: [],
          p_variants: null,
          p_target_product_id: item.productId || null,
          p_update_mrp: item.mrp !== undefined,
          p_actor_user_id: actorUserId,
          p_actor_email: actorEmail,
        }
      );

      if (rpcErr) {
        failed += 1;
        fatalError = fatalError || rpcErr.message;
        failedItems.push({ rowId, title: item.title || item.productId, error: rpcErr.message });
        continue;
      }

      const outcome = (rpcData || {}) as {
        ok?: boolean;
        already_imported?: boolean;
        product_id?: string;
        error?: string;
      };

      if (outcome.already_imported) {
        alreadyImportedRowIds.push(rowId);
        succeededRowIds.push(rowId);
        if (outcome.product_id) createdProductIds[rowId] = outcome.product_id;
        continue;
      }

      if (outcome.ok) {
        restocked += 1;
        succeededRowIds.push(rowId);
        if (outcome.product_id) createdProductIds[rowId] = outcome.product_id;
      } else {
        const msg = outcome.error || 'Failed to restock item atomically';
        failed += 1;
        fatalError = fatalError || msg;
        failedItems.push({ rowId, title: item.title || item.productId, error: msg });
      }
    }

    if (legacyRestocks.length > 0) {
      const targetIds = Array.from(
        new Set(legacyRestocks.map((r) => r.productId).filter(Boolean))
      );
      const { data: existingRows, error: fetchErr } = await adminSupabase
        .from('products')
        .select('id, title, stock, price, mrp')
        .in('id', targetIds);

      if (fetchErr) {
        failed += legacyRestocks.length;
        fatalError = fatalError || fetchErr.message;
        for (const item of legacyRestocks) {
          failedItems.push({
            rowId: item.clientRowId || item.productId,
            title: item.title || item.productId,
            error: fetchErr.message,
          });
        }
      } else {
        const existingMap = new Map<
          string,
          { id: string; title?: string; stock: number; price: number; mrp?: number | null }
        >((existingRows || []).map((row: any) => [row.id, { ...row }]));

        for (const item of legacyRestocks) {
          const rowId = item.clientRowId || item.productId;
          const current = existingMap.get(item.productId);
          if (!current) {
            failed += 1;
            failedItems.push({
              rowId,
              title: item.title || item.productId,
              error: 'Matching catalog product not found',
            });
            continue;
          }
          const addQty = Math.max(0, Math.round(Number(item.addStock) || 0));
          const nextStock = Math.max(0, Number(current.stock || 0) + addQty);
          const updatePayload: Record<string, unknown> = { stock: nextStock };

          if (typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0) {
            updatePayload.price = item.price;
          }
          if (item.mrp !== undefined) {
            updatePayload.mrp = item.mrp;
          }

          const { error: updErr } = await adminSupabase
            .from('products')
            .update(updatePayload)
            .eq('id', item.productId);

          if (updErr) {
            failed += 1;
            fatalError = fatalError || updErr.message;
            failedItems.push({
              rowId,
              title: item.title || current.title || item.productId,
              error: updErr.message,
            });
          } else {
            // Accumulate stock so subsequent invoices in the same import don't overwrite prior restocks
            current.stock = nextStock;
            restocked += 1;
            succeededRowIds.push(rowId);
          }
        }
      }
    }
  }

  if (succeededRowIds.length > 0 && Array.isArray(params.invoiceRecords)) {
    await recordImportedInvoiceFingerprints(adminSupabase, params.invoiceRecords);
  }

  revalidateStoreAndAdmin();

  const anySuccess = created > 0 || restocked > 0 || alreadyImportedRowIds.length > 0;
  return {
    success: created > 0 || restocked > 0,
    partialSuccess: (created > 0 || restocked > 0) && failed > 0,
    created,
    restocked,
    failed,
    succeededRowIds,
    alreadyImportedRowIds,
    createdProductIds,
    failedItems,
    duplicateErrors,
    error: anySuccess ? undefined : fatalError || duplicateErrors[0] || 'No items imported',
  };
}
