import { createAdminClient } from '@/lib/supabase/admin';
import { ParsedInvoiceItem, InvoiceHeaderMetadata } from '@/lib/utils/invoiceParser';
import { sanitizeCatalogMetadata } from '@/lib/utils/productMetadata';

export type InvoiceDocumentStatus =
  | 'pending'
  | 'parsed'
  | 'parse_failed'
  | 'skipped'
  | 'partially_imported'
  | 'imported'
  | 'import_failed';

export type InvoiceItemImportStatus =
  | 'pending'
  | 'created'
  | 'restocked'
  | 'skipped'
  | 'failed';

export type PageImageEntry = {
  pageNumber: number;
  path: string;
  rotationDeg: number;
};

export type DuplicateInvoiceConflict = {
  key: string;
  supplierName: string;
  invoiceNumber: string;
  source: 'invoice_history' | 'ims_receipt' | 'legacy_settings';
  importedAt?: string;
  existingDocumentId?: string;
};

export type InvoiceUploadSummary = {
  id: string;
  file_name: string;
  file_type: 'pdf' | 'image' | 'text';
  file_size_bytes: number | null;
  page_count: number;
  uploaded_by: string | null;
  uploaded_by_email: string | null;
  created_at: string;
  updated_at: string;
};

export type InvoiceDocumentRecord = {
  id: string;
  upload_id: string;
  page_number: number;
  merged_pages: number[];
  merged_into_document_id: string | null;
  status: InvoiceDocumentStatus;
  skip_reason: string | null;
  error_message: string | null;
  parse_attempts: number;
  rotation_deg: number;
  supplier_name: string;
  invoice_number: string;
  supplier_key?: string;
  invoice_number_key?: string;
  invoice_date: string;
  invoice_type: string;
  invoice_total: number | null;
  warnings: string[];
  provider_used: string | null;
  model_used: string | null;
  page_image_path: string | null;
  page_image_paths: PageImageEntry[];
  retain_images_until: string;
  purchase_receipt_id: string | null;
  last_parsed_at: string | null;
  imported_by: string | null;
  imported_by_email: string | null;
  last_imported_at: string | null;
  created_at: string;
  updated_at: string;
};

export type InvoiceDocumentItemRecord = {
  id: string;
  document_id: string;
  line_number: number;
  client_row_id: string;
  action: 'create' | 'restock' | 'skip';
  selected: boolean;
  title: string;
  raw_line: string | null;
  category_id: string | null;
  category_name: string | null;
  subcategory: string | null;
  brand: string | null;
  publication: string | null;
  author: string | null;
  isbn: string | null;
  sku: string | null;
  hsn: string | null;
  gst_percent: number | null;
  quantity: number;
  free_quantity: number;
  stock: number;
  mrp: number | null;
  selling_price: number | null;
  purchase_rate: number | null;
  line_amount: number | null;
  mrp_source: string | null;
  confidence: string | null;
  notes: string | null;
  payload_snapshot: Record<string, unknown>;
  import_status: InvoiceItemImportStatus;
  product_id: string | null;
  stock_delta_applied: number;
  import_error: string | null;
  imported_at: string | null;
};

export type InvoiceHistoryRow = InvoiceDocumentRecord & {
  upload: InvoiceUploadSummary | null;
  item_counts: {
    total: number;
    imported: number;
    failed: number;
    pending: number;
  };
};

export type SignedPagePreview = {
  pageNumber: number;
  path: string;
  rotationDeg: number;
  signedUrl: string | null;
};

export const INVOICE_PAGES_BUCKET = 'invoice-pages';
export const RESOLVED_IMAGE_RETENTION_DAYS = 90;
export const UNRESOLVED_IMAGE_RETENTION_DAYS = 180;

export function normalizeInvoiceKey(supplierName?: string | null, invoiceNumber?: string | null): string {
  const s = String(supplierName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const n = String(invoiceNumber || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return n ? `${s}::${n}` : '';
}

export function computeRetainImagesUntilIso(
  status: InvoiceDocumentStatus,
  from = new Date()
): string {
  const days =
    status === 'imported' || status === 'skipped'
      ? RESOLVED_IMAGE_RETENTION_DAYS
      : UNRESOLVED_IMAGE_RETENTION_DAYS;
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function buildCanonicalPageImagePath(uploadId: string, pageNumber: number): string {
  return `${uploadId}/page-${String(Math.max(1, pageNumber)).padStart(3, '0')}.jpg`;
}

export function isInvoiceTrackingConfigured(): boolean {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return false;
  if (url.includes('ci-placeholder') || key.includes('placeholder') || key.includes('your_')) {
    return false;
  }
  return true;
}

export async function assertDocumentMutableForModification(
  documentId: string,
  adminSupabase = createAdminClient()
): Promise<{ mutable: boolean; importedCount: number; error?: string }> {
  if (!documentId) return { mutable: true, importedCount: 0 };

  const { count, error } = await adminSupabase
    .from('invoice_document_items')
    .select('id', { count: 'exact', head: true })
    .eq('document_id', documentId)
    .in('import_status', ['created', 'restocked']);

  if (error) {
    // Allow graceful error reporting if DB unavailable
    return { mutable: false, importedCount: 0, error: error.message };
  }

  const importedCount = count || 0;
  if (importedCount > 0) {
    return {
      mutable: false,
      importedCount,
      error: `Blocked: this invoice already has ${importedCount} imported item(s). Re-parsing, rotating, or merging is disabled to preserve imported product links and prevent duplicate stock.`,
    };
  }

  return { mutable: true, importedCount: 0 };
}

export async function createInvoiceUploadSession(params: {
  fileName: string;
  fileType: 'pdf' | 'image' | 'text';
  fileSizeBytes?: number | null;
  pageCount: number;
  uploadedBy?: string | null;
  uploadedByEmail?: string | null;
  initialPages: Array<{
    pageNumber: number;
    status?: 'pending' | 'skipped';
    skipReason?: string;
    rotationDeg?: number;
  }>;
}): Promise<{
  upload: InvoiceUploadSummary;
  documents: InvoiceDocumentRecord[];
}> {
  const adminSupabase = createAdminClient();
  const safeCount = Math.max(1, params.pageCount);

  const { data: uploadRow, error: uploadErr } = await adminSupabase
    .from('invoice_uploads')
    .insert({
      file_name: params.fileName.trim() || 'invoice-upload',
      file_type: params.fileType,
      file_size_bytes: params.fileSizeBytes ?? null,
      page_count: safeCount,
      uploaded_by: params.uploadedBy ?? null,
      uploaded_by_email: params.uploadedByEmail ?? null,
    })
    .select()
    .single();

  if (uploadErr || !uploadRow) {
    throw new Error(uploadErr?.message || 'Failed to create invoice upload record');
  }

  const pagesInput: Array<{
    pageNumber: number;
    status?: 'pending' | 'skipped';
    skipReason?: string;
    rotationDeg?: number;
  }> =
    params.initialPages && params.initialPages.length > 0
      ? params.initialPages
      : Array.from({ length: safeCount }, (_, idx) => ({
          pageNumber: idx + 1,
          status: 'pending' as const,
        }));

  const docRowsPayload = pagesInput.map((p) => {
    const status: InvoiceDocumentStatus = p.status === 'skipped' ? 'skipped' : 'pending';
    return {
      upload_id: uploadRow.id,
      page_number: p.pageNumber,
      merged_pages: [p.pageNumber],
      status,
      skip_reason: p.skipReason ?? null,
      rotation_deg: p.rotationDeg ?? 0,
      invoice_type: status === 'skipped' ? 'non_invoice' : 'mixed',
      retain_images_until: computeRetainImagesUntilIso(status),
    };
  });

  const { data: docRows, error: docErr } = await adminSupabase
    .from('invoice_documents')
    .upsert(docRowsPayload, { onConflict: 'upload_id,page_number' })
    .select();

  if (docErr || !docRows) {
    throw new Error(docErr?.message || 'Failed to initialize invoice document pages');
  }

  return {
    upload: uploadRow as InvoiceUploadSummary,
    documents: (docRows as InvoiceDocumentRecord[]).sort((a, b) => a.page_number - b.page_number),
  };
}

export async function storeUploadedInvoicePageImage(params: {
  uploadId: string;
  documentId?: string;
  pageNumber: number;
  imageBuffer: Buffer;
  mimeType: string;
  rotationDeg?: number;
}): Promise<{ path: string; signedUrl: string | null }> {
  const adminSupabase = createAdminClient();
  let targetDocId = params.documentId;

  if (!targetDocId) {
    const { data: doc } = await adminSupabase
      .from('invoice_documents')
      .select('id')
      .eq('upload_id', params.uploadId)
      .eq('page_number', params.pageNumber)
      .maybeSingle();
    targetDocId = doc?.id;
  }

  if (targetDocId) {
    const guard = await assertDocumentMutableForModification(targetDocId, adminSupabase);
    if (!guard.mutable) {
      throw new Error(guard.error || 'Document has imported items and cannot be modified.');
    }
  }

  const objectPath = buildCanonicalPageImagePath(params.uploadId, params.pageNumber);
  const { error: storageErr } = await adminSupabase.storage
    .from(INVOICE_PAGES_BUCKET)
    .upload(objectPath, params.imageBuffer, {
      contentType: params.mimeType || 'image/jpeg',
      upsert: true,
    });

  if (storageErr) {
    throw new Error(`Failed to store invoice page image: ${storageErr.message}`);
  }

  const nextRotation = Number.isFinite(params.rotationDeg) ? ((Number(params.rotationDeg) % 360) + 360) % 360 : 0;
  const pageEntry: PageImageEntry = {
    pageNumber: params.pageNumber,
    path: objectPath,
    rotationDeg: nextRotation,
  };

  if (targetDocId) {
    const { data: existingDoc } = await adminSupabase
      .from('invoice_documents')
      .select('page_image_paths')
      .eq('id', targetDocId)
      .maybeSingle();

    const currentPaths = Array.isArray(existingDoc?.page_image_paths)
      ? (existingDoc.page_image_paths as PageImageEntry[])
      : [];
    const mergedPaths = [
      ...currentPaths.filter((entry) => entry.pageNumber !== params.pageNumber),
      pageEntry,
    ].sort((a, b) => a.pageNumber - b.pageNumber);

    await adminSupabase
      .from('invoice_documents')
      .update({
        page_image_path: objectPath,
        page_image_paths: mergedPaths,
        rotation_deg: nextRotation,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetDocId);
  }

  const { data: signed } = await adminSupabase.storage
    .from(INVOICE_PAGES_BUCKET)
    .createSignedUrl(objectPath, 900);

  return { path: objectPath, signedUrl: signed?.signedUrl || null };
}

export async function loadStoredPageImageBuffer(
  documentId: string
): Promise<{ buffer: Buffer; mimeType: string; pageNumber: number; uploadId: string; path: string }> {
  const adminSupabase = createAdminClient();
  const { data: doc, error } = await adminSupabase
    .from('invoice_documents')
    .select('id, upload_id, page_number, page_image_path')
    .eq('id', documentId)
    .single();

  if (error || !doc || !doc.page_image_path) {
    throw new Error('Stored page image could not be found for this document.');
  }

  const { data: blob, error: dlErr } = await adminSupabase.storage
    .from(INVOICE_PAGES_BUCKET)
    .download(doc.page_image_path);

  if (dlErr || !blob) {
    throw new Error(dlErr?.message || 'Failed to download stored page image.');
  }

  const arrayBuf = await blob.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    mimeType: blob.type || 'image/jpeg',
    pageNumber: doc.page_number,
    uploadId: doc.upload_id,
    path: doc.page_image_path,
  };
}

function buildItemRowPayload(documentId: string, item: ParsedInvoiceItem, index: number) {
  const meta = sanitizeCatalogMetadata(item) || {};
  return {
    document_id: documentId,
    line_number: item.lineNumber || index + 1,
    client_row_id: item.tempId || `row-${index + 1}`,
    action: item.action,
    selected: Boolean(item.selected),
    title: item.title || `Line Item ${index + 1}`,
    raw_line: item.rawLine || '',
    category_id: item.category_id || null,
    category_name: item.category_name || '',
    subcategory: meta.subcategory || null,
    brand: meta.brand || null,
    publication: meta.publication || null,
    author: meta.author || null,
    isbn: meta.isbn || null,
    sku: meta.sku || null,
    hsn: item.hsn || null,
    gst_percent: item.gstPercent ?? null,
    quantity: Math.max(0, Math.round(Number(item.quantity) || 0)),
    free_quantity: Math.max(0, Math.round(Number(item.freeQuantity) || 0)),
    stock: Math.max(0, Math.round(Number(item.stock) || 0)),
    mrp: item.mrp ?? null,
    selling_price: item.price ?? 0,
    purchase_rate: item.purchaseRate ?? null,
    line_amount: item.lineAmount ?? null,
    mrp_source: item.mrpSource || 'missing',
    confidence: item.confidence || 'medium',
    notes: item.notes || null,
    payload_snapshot: {
      ...meta,
      description: item.description || '',
      needsReview: Boolean(item.needsReview),
      reviewReason: item.reviewReason || '',
      matchedProductId: item.matchedProductId || null,
      matchedProductTitle: item.matchedProductTitle || null,
      matchedProductStock: item.matchedProductStock ?? null,
      matchReason: item.matchReason || null,
    },
    import_status: item.action === 'skip' ? 'skipped' : 'pending',
    product_id: item.matchedProductId || null,
    import_error: null,
    updated_at: new Date().toISOString(),
  };
}

export async function recordPageParseResult(params: {
  documentId: string;
  status: 'parsed' | 'skipped' | 'parse_failed';
  invoice?: InvoiceHeaderMetadata;
  items?: ParsedInvoiceItem[];
  providerUsed?: string;
  modelUsed?: string;
  errorMessage?: string;
  rotationDeg?: number;
  pageImagePath?: string;
}): Promise<{
  itemsWithDbIds: ParsedInvoiceItem[];
  status: InvoiceDocumentStatus;
}> {
  const adminSupabase = createAdminClient();
  const guard = await assertDocumentMutableForModification(params.documentId, adminSupabase);
  if (!guard.mutable) {
    throw new Error(guard.error || 'Cannot re-parse an invoice that already has imported items.');
  }

  const { data: currentDoc, error: readErr } = await adminSupabase
    .from('invoice_documents')
    .select('*')
    .eq('id', params.documentId)
    .single();

  if (readErr || !currentDoc) {
    throw new Error(readErr?.message || 'Invoice document not found.');
  }

  const nextAttempts = Number(currentDoc.parse_attempts || 0) + 1;
  const nowIso = new Date().toISOString();
  const nextStatus: InvoiceDocumentStatus = params.status;
  const retainUntil = computeRetainImagesUntilIso(nextStatus);

  const docPatch: Record<string, unknown> = {
    status: nextStatus,
    parse_attempts: nextAttempts,
    error_message: nextStatus === 'parse_failed' ? (params.errorMessage || 'Failed to parse page') : null,
    retain_images_until: retainUntil,
    last_parsed_at: nowIso,
    updated_at: nowIso,
  };

  if (params.rotationDeg !== undefined) {
    docPatch.rotation_deg = params.rotationDeg;
  }
  if (params.pageImagePath) {
    docPatch.page_image_path = params.pageImagePath;
  }

  if (params.invoice) {
    docPatch.skip_reason =
      nextStatus === 'skipped'
        ? params.invoice.skipReason || 'Non-invoice or blank page'
        : null;
    docPatch.supplier_name = params.invoice.supplierName || '';
    docPatch.invoice_number = params.invoice.invoiceNumber || '';
    docPatch.invoice_date = params.invoice.invoiceDate || '';
    docPatch.invoice_type = params.invoice.invoiceType || 'mixed';
    docPatch.invoice_total = params.invoice.invoiceTotal ?? null;
    docPatch.warnings = params.invoice.warnings || [];
  }

  if (params.providerUsed) docPatch.provider_used = params.providerUsed;
  if (params.modelUsed) docPatch.model_used = params.modelUsed;

  const { error: updErr } = await adminSupabase
    .from('invoice_documents')
    .update(docPatch)
    .eq('id', params.documentId);

  if (updErr) {
    throw new Error(updErr.message);
  }

  if (nextStatus === 'parse_failed') {
    return { itemsWithDbIds: [], status: 'parse_failed' };
  }

  // Delete only unimported rows before inserting freshly extracted rows (safe because guard already confirmed 0 imported rows)
  await adminSupabase
    .from('invoice_document_items')
    .delete()
    .eq('document_id', params.documentId)
    .not('import_status', 'in', '("created","restocked")');

  const items = params.items || [];
  if (items.length === 0) {
    return { itemsWithDbIds: [], status: nextStatus };
  }

  const rowsToInsert = items.map((item, idx) =>
    buildItemRowPayload(params.documentId, item, idx)
  );

  const { data: insertedRows, error: insErr } = await adminSupabase
    .from('invoice_document_items')
    .upsert(rowsToInsert, { onConflict: 'document_id,client_row_id' })
    .select();

  if (insErr) {
    throw new Error(insErr.message);
  }

  const idByClientRow = new Map<string, string>(
    (insertedRows || []).map((r: any) => [String(r.client_row_id), String(r.id)])
  );

  const itemsWithDbIds = items.map((item, idx) => {
    const clientRowId = item.tempId || `row-${idx + 1}`;
    return {
      ...item,
      tempId: clientRowId,
      dbItemId: idByClientRow.get(clientRowId),
      documentId: params.documentId,
      uploadId: currentDoc.upload_id,
    };
  });

  return { itemsWithDbIds, status: nextStatus };
}

export async function mergeInvoiceDocumentsInDb(params: {
  primaryDocumentId: string;
  targetDocumentId: string;
}): Promise<void> {
  const adminSupabase = createAdminClient();
  if (params.primaryDocumentId === params.targetDocumentId) {
    throw new Error('Cannot merge an invoice with itself.');
  }

  const [primaryGuard, targetGuard] = await Promise.all([
    assertDocumentMutableForModification(params.primaryDocumentId, adminSupabase),
    assertDocumentMutableForModification(params.targetDocumentId, adminSupabase),
  ]);

  if (!primaryGuard.mutable || !targetGuard.mutable) {
    throw new Error(
      primaryGuard.error ||
        targetGuard.error ||
        'Blocked: cannot merge invoices that already have imported items.'
    );
  }

  const { data: docs, error: readErr } = await adminSupabase
    .from('invoice_documents')
    .select('*')
    .in('id', [params.primaryDocumentId, params.targetDocumentId]);

  if (readErr || !docs || docs.length < 2) {
    throw new Error(readErr?.message || 'Source or target invoice document not found.');
  }

  const primary = docs.find((d: any) => d.id === params.primaryDocumentId) as InvoiceDocumentRecord;
  const target = docs.find((d: any) => d.id === params.targetDocumentId) as InvoiceDocumentRecord;

  const mergedPages = Array.from(
    new Set([
      ...(primary.merged_pages || [primary.page_number]),
      ...(target.merged_pages || [target.page_number]),
    ])
  ).sort((a, b) => a - b);

  const primaryImages = Array.isArray(primary.page_image_paths) ? primary.page_image_paths : [];
  const targetImages = Array.isArray(target.page_image_paths) ? target.page_image_paths : [];
  const pathMap = new Map<number, PageImageEntry>();
  for (const img of [...primaryImages, ...targetImages]) {
    if (img && img.path) pathMap.set(img.pageNumber, img);
  }
  const combinedPaths = Array.from(pathMap.values()).sort((a, b) => a.pageNumber - b.pageNumber);

  const combinedWarnings = Array.from(
    new Set([...(primary.warnings || []), ...(target.warnings || [])])
  );

  // Move target items onto primary document cleanly
  const { data: targetItems } = await adminSupabase
    .from('invoice_document_items')
    .select('*')
    .eq('document_id', params.targetDocumentId)
    .order('line_number', { ascending: true });

  if (Array.isArray(targetItems) && targetItems.length > 0) {
    const movedRows = targetItems.map((it: any) => ({
      ...it,
      id: undefined,
      document_id: params.primaryDocumentId,
      client_row_id: `${it.client_row_id}-m${target.page_number}`,
      updated_at: new Date().toISOString(),
    }));
    const cleanMoved = movedRows.map(({ id: _drop, ...rest }) => rest);
    await adminSupabase
      .from('invoice_document_items')
      .upsert(cleanMoved, { onConflict: 'document_id,client_row_id' });

    await adminSupabase
      .from('invoice_document_items')
      .delete()
      .eq('document_id', params.targetDocumentId);
  }

  await adminSupabase
    .from('invoice_documents')
    .update({
      merged_pages: mergedPages,
      page_image_paths: combinedPaths,
      invoice_total: target.invoice_total ?? primary.invoice_total,
      warnings: combinedWarnings,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.primaryDocumentId);

  await adminSupabase
    .from('invoice_documents')
    .update({
      merged_into_document_id: params.primaryDocumentId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.targetDocumentId);
}

export async function saveEditableDocumentItems(params: {
  documentId: string;
  items: ParsedInvoiceItem[];
}): Promise<void> {
  if (!params.documentId || !Array.isArray(params.items)) return;
  const adminSupabase = createAdminClient();

  const { data: existingRows } = await adminSupabase
    .from('invoice_document_items')
    .select('client_row_id, import_status')
    .eq('document_id', params.documentId);

  const lockedClientIds = new Set(
    (existingRows || [])
      .filter((r: any) => r.import_status === 'created' || r.import_status === 'restocked')
      .map((r: any) => String(r.client_row_id))
  );

  const editablePayloads = params.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => !lockedClientIds.has(item.tempId))
    .map(({ item, idx }) => buildItemRowPayload(params.documentId, item, idx));

  if (editablePayloads.length === 0) return;

  const { error } = await adminSupabase
    .from('invoice_document_items')
    .upsert(editablePayloads, { onConflict: 'document_id,client_row_id' });

  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Checks whether any candidate invoice has ALREADY been imported (or partially imported) in another document,
 * IMS purchase receipt, or legacy settings fingerprint. Matches against other documents only (resuming same documentId is allowed).
 */
export async function findAlreadyImportedInvoiceConflicts(
  candidates: Array<{
    documentId?: string;
    supplierName: string;
    invoiceNumber: string;
  }>,
  adminSupabase = createAdminClient()
): Promise<DuplicateInvoiceConflict[]> {
  const normalizedCandidates = candidates
    .map((c) => ({
      ...c,
      key: normalizeInvoiceKey(c.supplierName, c.invoiceNumber),
      docKey: String(c.invoiceNumber || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
    }))
    .filter((c) => Boolean(c.docKey));

  if (normalizedCandidates.length === 0) return [];

  const [docsRes, receiptsRes, settingsRes] = await Promise.all([
    adminSupabase
      .from('invoice_documents')
      .select('id, supplier_name, invoice_number, supplier_key, invoice_number_key, last_imported_at')
      .in('status', ['imported', 'partially_imported'])
      .is('merged_into_document_id', null)
      .neq('invoice_number_key', '')
      .limit(500),
    adminSupabase
      .from('purchase_receipts')
      .select('supplier_doc_no, received_date, suppliers(name)')
      .not('supplier_doc_no', 'is', null)
      .limit(300),
    // Keep legacy fingerprint fallback until admin verifies migration
    adminSupabase
      .from('settings')
      .select('value')
      .eq('key', 'imported_invoice_fingerprints')
      .maybeSingle(),
  ]);

  const byFullKey = new Map<string, DuplicateInvoiceConflict>();
  const byDocOnly = new Map<string, DuplicateInvoiceConflict>();

  for (const doc of (docsRes?.data || []) as any[]) {
    const k = normalizeInvoiceKey(doc.supplier_name, doc.invoice_number);
    const entry: DuplicateInvoiceConflict = {
      key: k,
      supplierName: doc.supplier_name || '',
      invoiceNumber: doc.invoice_number || '',
      source: 'invoice_history',
      importedAt: doc.last_imported_at || undefined,
      existingDocumentId: doc.id,
    };
    if (k && !byFullKey.has(k)) byFullKey.set(k, entry);
    const dk = String(doc.invoice_number || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (dk && !byDocOnly.has(dk)) byDocOnly.set(dk, entry);
  }

  for (const rec of (receiptsRes?.data || []) as any[]) {
    const inv = String(rec?.supplier_doc_no || '').trim();
    const supObj = Array.isArray(rec?.suppliers) ? rec.suppliers[0] : rec?.suppliers;
    const sup = String(supObj?.name || '').trim();
    const k = normalizeInvoiceKey(sup, inv);
    if (!k) continue;
    const entry: DuplicateInvoiceConflict = {
      key: k,
      supplierName: sup,
      invoiceNumber: inv,
      source: 'ims_receipt',
      importedAt: rec?.received_date || undefined,
    };
    if (!byFullKey.has(k)) byFullKey.set(k, entry);
    const dk = inv.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (dk && !byDocOnly.has(dk)) byDocOnly.set(dk, entry);
  }

  const storedList = settingsRes?.data?.value;
  if (Array.isArray(storedList)) {
    for (const raw of storedList) {
      if (raw && typeof raw === 'object' && raw.invoiceNumber) {
        const sup = String(raw.supplierName || '').trim();
        const inv = String(raw.invoiceNumber || '').trim();
        const k = normalizeInvoiceKey(sup, inv);
        if (!k) continue;
        const entry: DuplicateInvoiceConflict = {
          key: k,
          supplierName: sup,
          invoiceNumber: inv,
          source: 'legacy_settings',
          importedAt: raw.importedAt ? String(raw.importedAt) : undefined,
        };
        if (!byFullKey.has(k)) byFullKey.set(k, entry);
        const dk = inv.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (dk && !byDocOnly.has(dk)) byDocOnly.set(dk, entry);
      }
    }
  }

  const conflicts: DuplicateInvoiceConflict[] = [];
  const seenKeys = new Set<string>();

  for (const cand of normalizedCandidates) {
    const hit =
      byFullKey.get(cand.key) ||
      (!cand.supplierName ? byDocOnly.get(cand.docKey) : undefined);

    if (!hit) continue;
    // Allow finishing the exact same partially imported document cleanly
    if (cand.documentId && hit.existingDocumentId && cand.documentId === hit.existingDocumentId) {
      continue;
    }
    if (!seenKeys.has(hit.key)) {
      seenKeys.add(hit.key);
      conflicts.push(hit);
    }
  }

  return conflicts;
}

export async function listInvoiceHistory(params?: {
  status?: string;
  search?: string;
  limit?: number;
}): Promise<{
  rows: InvoiceHistoryRow[];
  countsByStatus: Record<string, number>;
}> {
  const adminSupabase = createAdminClient();
  const limit = Math.min(200, Math.max(1, params?.limit ?? 100));
  const statusFilter = (params?.status || 'all').trim().toLowerCase();
  const search = (params?.search || '').trim().toLowerCase();

  const { data: docs, error } = await adminSupabase
    .from('invoice_documents')
    .select('*, invoice_uploads(*)')
    .is('merged_into_document_id', null)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  const rawDocs = (docs || []) as Array<InvoiceDocumentRecord & { invoice_uploads: InvoiceUploadSummary | null }>;
  const docIds = rawDocs.map((d) => d.id);
  const itemCountsMap = new Map<
    string,
    { total: number; imported: number; failed: number; pending: number }
  >();

  if (docIds.length > 0) {
    const { data: items } = await adminSupabase
      .from('invoice_document_items')
      .select('document_id, import_status, action')
      .in('document_id', docIds);

    for (const row of (items || []) as any[]) {
      const stats = itemCountsMap.get(row.document_id) || {
        total: 0,
        imported: 0,
        failed: 0,
        pending: 0,
      };
      stats.total += 1;
      if (row.import_status === 'created' || row.import_status === 'restocked') {
        stats.imported += 1;
      } else if (row.import_status === 'failed') {
        stats.failed += 1;
      } else if (row.import_status === 'pending' && row.action !== 'skip') {
        stats.pending += 1;
      }
      itemCountsMap.set(row.document_id, stats);
    }
  }

  const countsByStatus: Record<string, number> = {
    all: 0,
    pending: 0,
    parsed: 0,
    parse_failed: 0,
    skipped: 0,
    partially_imported: 0,
    imported: 0,
    import_failed: 0,
  };

  const allMapped: InvoiceHistoryRow[] = rawDocs.map((doc) => {
    countsByStatus.all += 1;
    countsByStatus[doc.status] = (countsByStatus[doc.status] || 0) + 1;
    return {
      ...doc,
      upload: doc.invoice_uploads || null,
      item_counts: itemCountsMap.get(doc.id) || { total: 0, imported: 0, failed: 0, pending: 0 },
    };
  });

  const filtered = allMapped.filter((row) => {
    if (statusFilter !== 'all' && row.status !== statusFilter) {
      return false;
    }
    if (search) {
      const haystack = [
        row.supplier_name,
        row.invoice_number,
        row.upload?.file_name,
        row.upload?.uploaded_by_email,
        row.imported_by_email,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  return { rows: filtered, countsByStatus };
}

async function signDocumentPageImages(
  doc: InvoiceDocumentRecord,
  adminSupabase = createAdminClient()
): Promise<SignedPagePreview[]> {
  const entries: PageImageEntry[] =
    Array.isArray(doc.page_image_paths) && doc.page_image_paths.length > 0
      ? doc.page_image_paths
      : doc.page_image_path
        ? [{ pageNumber: doc.page_number, path: doc.page_image_path, rotationDeg: doc.rotation_deg || 0 }]
        : [];

  return Promise.all(
    entries.map(async (entry) => {
      if (!entry.path) {
        return { ...entry, signedUrl: null };
      }
      const { data } = await adminSupabase.storage
        .from(INVOICE_PAGES_BUCKET)
        .createSignedUrl(entry.path, 900);
      return {
        pageNumber: entry.pageNumber,
        path: entry.path,
        rotationDeg: entry.rotationDeg || 0,
        signedUrl: data?.signedUrl || null,
      };
    })
  );
}

export async function getInvoiceDocumentDetail(documentId: string): Promise<{
  document: InvoiceDocumentRecord;
  upload: InvoiceUploadSummary | null;
  items: Array<
    InvoiceDocumentItemRecord & {
      linked_product?: { id: string; title: string; stock: number; price: number } | null;
    }
  >;
  pagePreviews: SignedPagePreview[];
  siblingDocuments: Array<{
    id: string;
    page_number: number;
    merged_pages: number[];
    status: InvoiceDocumentStatus;
    invoice_number: string;
    supplier_name: string;
  }>;
}> {
  const adminSupabase = createAdminClient();
  const { data: doc, error } = await adminSupabase
    .from('invoice_documents')
    .select('*, invoice_uploads(*)')
    .eq('id', documentId)
    .single();

  if (error || !doc) {
    throw new Error(error?.message || 'Invoice document not found');
  }

  const [{ data: items }, { data: siblings }, pagePreviews] = await Promise.all([
    adminSupabase
      .from('invoice_document_items')
      .select('*, products(id, title, stock, price)')
      .eq('document_id', documentId)
      .order('line_number', { ascending: true }),
    adminSupabase
      .from('invoice_documents')
      .select('id, page_number, merged_pages, status, invoice_number, supplier_name')
      .eq('upload_id', doc.upload_id)
      .is('merged_into_document_id', null)
      .order('page_number', { ascending: true }),
    signDocumentPageImages(doc as InvoiceDocumentRecord, adminSupabase),
  ]);

  const enrichedItems = ((items || []) as any[]).map(({ products, ...rest }) => ({
    ...(rest as InvoiceDocumentItemRecord),
    linked_product: products
      ? Array.isArray(products)
        ? products[0] || null
        : products
      : null,
  }));

  return {
    document: doc as InvoiceDocumentRecord,
    upload: doc.invoice_uploads || null,
    items: enrichedItems,
    pagePreviews,
    siblingDocuments: (siblings || []) as any[],
  };
}

export async function getUploadResumeData(params: {
  uploadId?: string;
  documentId?: string;
}): Promise<{
  upload: InvoiceUploadSummary;
  documents: Array<{
    document: InvoiceDocumentRecord;
    items: InvoiceDocumentItemRecord[];
    pagePreviews: SignedPagePreview[];
  }>;
}> {
  const adminSupabase = createAdminClient();
  let uploadId = params.uploadId;

  if (!uploadId && params.documentId) {
    const { data: doc } = await adminSupabase
      .from('invoice_documents')
      .select('upload_id')
      .eq('id', params.documentId)
      .single();
    uploadId = doc?.upload_id;
  }

  if (!uploadId) {
    throw new Error('Missing uploadId or documentId to resume.');
  }

  const { data: upload, error: upErr } = await adminSupabase
    .from('invoice_uploads')
    .select('*')
    .eq('id', uploadId)
    .single();

  if (upErr || !upload) {
    throw new Error(upErr?.message || 'Invoice upload batch not found.');
  }

  const { data: docs, error: docsErr } = await adminSupabase
    .from('invoice_documents')
    .select('*')
    .eq('upload_id', uploadId)
    .is('merged_into_document_id', null)
    .order('page_number', { ascending: true });

  if (docsErr || !docs) {
    throw new Error(docsErr?.message || 'Failed to load documents for upload.');
  }

  const docIds = docs.map((d: any) => d.id);
  const { data: items } =
    docIds.length > 0
      ? await adminSupabase
          .from('invoice_document_items')
          .select('*')
          .in('document_id', docIds)
          .order('line_number', { ascending: true })
      : { data: [] };

  const itemsByDoc = new Map<string, InvoiceDocumentItemRecord[]>();
  for (const item of (items || []) as InvoiceDocumentItemRecord[]) {
    const list = itemsByDoc.get(item.document_id) || [];
    list.push(item);
    itemsByDoc.set(item.document_id, list);
  }

  const enrichedDocs = await Promise.all(
    (docs as InvoiceDocumentRecord[]).map(async (doc) => ({
      document: doc,
      items: itemsByDoc.get(doc.id) || [],
      pagePreviews: await signDocumentPageImages(doc, adminSupabase),
    }))
  );

  return {
    upload: upload as InvoiceUploadSummary,
    documents: enrichedDocs,
  };
}

/**
 * Deletes expired page images from private Storage bucket `invoice-pages` while preserving
 * structured DB audit records (invoice_uploads, invoice_documents, invoice_document_items).
 */
export async function pruneExpiredInvoiceImages(now = new Date()): Promise<{
  scannedDocuments: number;
  removedFiles: number;
  updatedDocuments: number;
}> {
  const adminSupabase = createAdminClient();
  const { data: expiredDocs, error } = await adminSupabase
    .from('invoice_documents')
    .select('id, page_image_path, page_image_paths')
    .not('page_image_path', 'is', null)
    .lt('retain_images_until', now.toISOString())
    .limit(200);

  if (error) {
    throw new Error(error.message);
  }

  const docs = (expiredDocs || []) as Array<{
    id: string;
    page_image_path: string | null;
    page_image_paths: PageImageEntry[];
  }>;

  if (docs.length === 0) {
    return { scannedDocuments: 0, removedFiles: 0, updatedDocuments: 0 };
  }

  const pathsToRemove = new Set<string>();
  for (const doc of docs) {
    if (doc.page_image_path) pathsToRemove.add(doc.page_image_path);
    if (Array.isArray(doc.page_image_paths)) {
      for (const entry of doc.page_image_paths) {
        if (entry?.path) pathsToRemove.add(entry.path);
      }
    }
  }

  const pathArray = Array.from(pathsToRemove);
  let removedFiles = 0;

  if (pathArray.length > 0) {
    const { data: removed, error: remErr } = await adminSupabase.storage
      .from(INVOICE_PAGES_BUCKET)
      .remove(pathArray);
    if (remErr) {
      throw new Error(`Storage cleanup failed: ${remErr.message}`);
    }
    removedFiles = Array.isArray(removed) ? removed.length : pathArray.length;
  }

  const docIds = docs.map((d) => d.id);
  const { error: updErr } = await adminSupabase
    .from('invoice_documents')
    .update({
      page_image_path: null,
      page_image_paths: [],
      updated_at: now.toISOString(),
    })
    .in('id', docIds);

  if (updErr) {
    throw new Error(updErr.message);
  }

  return {
    scannedDocuments: docs.length,
    removedFiles,
    updatedDocuments: docIds.length,
  };
}
