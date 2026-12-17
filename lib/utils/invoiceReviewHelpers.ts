import {
  InvoiceHeaderMetadata,
  ParsedInvoiceItem,
} from '@/lib/utils/invoiceParser';
import {
  normalizeIdentifierKey,
  normalizeTitleKey,
} from '@/lib/utils/productMetadata';

export type PageProcessingStatus =
  | 'queued'
  | 'parsing'
  | 'ready'
  | 'skipped'
  | 'failed';

export type PastInvoiceSummary = {
  key: string;
  supplierName: string;
  invoiceNumber: string;
  source: 'marketplace' | 'ims_receipt';
  importedAt?: string;
};

export type InvoiceGroup = {
  groupId: string;
  uploadId?: string;
  documentId?: string;
  documentStatus?: string;
  hasImportedItems?: boolean;
  sourceFileName: string;
  pageNumber: number;
  totalPages: number;
  mergedPages: number[];
  status: PageProcessingStatus;
  skipReason?: string;
  errorMessage?: string;
  rotationDeg: number;
  imageBlob?: Blob;
  previewUrl?: string;
  providerUsed?: string;
  invoice: InvoiceHeaderMetadata;
  items: ParsedInvoiceItem[];
};

/**
 * Returns true if any line item in this invoice group has already been imported/restocked
 * (re-parsing, rotating, or merging is strictly blocked once any item is imported).
 */
export function groupHasImportedItems(group: InvoiceGroup): boolean {
  if (group.hasImportedItems) return true;
  if (group.documentStatus === 'imported' || group.documentStatus === 'partially_imported') {
    return group.items.some((it) => it.imported) || group.documentStatus === 'imported';
  }
  return group.items.some((it) => Boolean(it.imported));
}

export type RepeatedInvoiceWarning = {
  kind: 'within_upload' | 'past_import';
  message: string;
  matchingPageNumber?: number;
  importedAt?: string;
};

export type ContinuationCandidate = {
  targetGroupId: string;
  previousGroupId: string;
  reason: string;
};

export type CrossInvoiceDuplicateConflict = {
  key: string;
  primaryGroupId: string;
  primaryRowId: string;
  primaryPageNumber: number;
  primaryTitle: string;
  duplicateGroupId: string;
  duplicateRowId: string;
  duplicatePageNumber: number;
  duplicateTitle: string;
  duplicateStock: number;
};

export function normalizeInvoiceFingerprint(
  supplierName?: string,
  invoiceNumber?: string
): string {
  const s = String(supplierName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const n = String(invoiceNumber || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!n) return '';
  return `${s}::${n}`;
}

/**
 * Flags repeated invoices (same supplier + invoice number) both within the current upload
 * and against historical imported invoices/receipts.
 */
export function detectRepeatedInvoices(
  groups: InvoiceGroup[],
  pastInvoices: PastInvoiceSummary[] = []
): Map<string, RepeatedInvoiceWarning> {
  const warnings = new Map<string, RepeatedInvoiceWarning>();
  const pastMap = new Map<string, PastInvoiceSummary>();
  const pastDocNoOnlyMap = new Map<string, PastInvoiceSummary>();

  for (const past of pastInvoices) {
    const fullKey = normalizeInvoiceFingerprint(past.supplierName, past.invoiceNumber);
    if (fullKey) pastMap.set(fullKey, past);
    const docKey = String(past.invoiceNumber || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (docKey) pastDocNoOnlyMap.set(docKey, past);
  }

  const seenInUpload = new Map<string, InvoiceGroup>();

  for (const group of groups) {
    if (group.status !== 'ready') continue;
    const invNo = String(group.invoice?.invoiceNumber || '').trim();
    if (!invNo) continue;
    const sup = String(group.invoice?.supplierName || '').trim();
    const key = normalizeInvoiceFingerprint(sup, invNo);
    if (!key) continue;

    const priorGroup = seenInUpload.get(key);
    if (priorGroup) {
      warnings.set(group.groupId, {
        kind: 'within_upload',
        matchingPageNumber: priorGroup.pageNumber,
        message: `Repeated invoice in this upload: ${sup || 'Supplier'} Inv #${invNo} already parsed on Page ${priorGroup.pageNumber}. Review to avoid double-adding stock.`,
      });
      continue;
    }

    seenInUpload.set(key, group);

    const pastHit =
      pastMap.get(key) ||
      (!sup ? pastDocNoOnlyMap.get(invNo.toLowerCase().replace(/[^a-z0-9]/g, '')) : undefined);

    if (pastHit) {
      warnings.set(group.groupId, {
        kind: 'past_import',
        importedAt: pastHit.importedAt,
        message: `Invoice #${invNo}${sup ? ` (${sup})` : ''} matches a previously ${
          pastHit.source === 'ims_receipt' ? 'recorded receipt' : 'imported invoice'
        }${pastHit.importedAt ? ` (${pastHit.importedAt.slice(0, 10)})` : ''}. Verify before re-importing stock.`,
      });
    }
  }

  return warnings;
}

/**
 * Flags consecutive pages that appear to belong to the same multi-page invoice:
 * - Both share the same non-empty normalized invoiceNumber, OR
 * - Page N+1 has extracted items but lacks both supplierName and invoiceNumber right after an invoice page.
 */
export function detectContinuationPages(
  groups: InvoiceGroup[]
): Map<string, ContinuationCandidate> {
  const candidates = new Map<string, ContinuationCandidate>();

  for (let i = 1; i < groups.length; i++) {
    const prev = groups[i - 1];
    const curr = groups[i];
    if (prev.status !== 'ready' || curr.status !== 'ready') continue;
    if (groupHasImportedItems(prev) || groupHasImportedItems(curr)) continue;
    if (curr.items.length === 0) continue;

    const prevInv = String(prev.invoice?.invoiceNumber || '').trim().toLowerCase();
    const currInv = String(curr.invoice?.invoiceNumber || '').trim().toLowerCase();
    const currSup = String(curr.invoice?.supplierName || '').trim();

    if (prevInv && currInv && prevInv === currInv) {
      candidates.set(curr.groupId, {
        targetGroupId: curr.groupId,
        previousGroupId: prev.groupId,
        reason: `Page ${curr.pageNumber} shares Invoice #${curr.invoice.invoiceNumber} with Page ${prev.pageNumber}.`,
      });
    } else if (!currInv && !currSup && prev.items.length > 0) {
      candidates.set(curr.groupId, {
        targetGroupId: curr.groupId,
        previousGroupId: prev.groupId,
        reason: `Page ${curr.pageNumber} has product rows without a supplier header and may continue Page ${prev.pageNumber}.`,
      });
    }
  }

  return candidates;
}

/**
 * Merges a continuation page's items and warnings into the preceding invoice group.
 */
export function mergeInvoiceGroupIntoPrevious(
  groups: InvoiceGroup[],
  targetGroupId: string
): InvoiceGroup[] {
  const idx = groups.findIndex((g) => g.groupId === targetGroupId);
  if (idx <= 0) return groups;

  const prev = groups[idx - 1];
  const curr = groups[idx];
  if (groupHasImportedItems(prev) || groupHasImportedItems(curr)) {
    return groups;
  }

  const mergedItems = [
    ...prev.items,
    ...curr.items.map((item) => ({
      ...item,
      documentId: prev.documentId || item.documentId,
      uploadId: prev.uploadId || item.uploadId,
      invoiceGroupId: prev.groupId,
      invoiceNumber: prev.invoice.invoiceNumber || item.invoiceNumber,
    })),
  ];

  const mergedWarnings = Array.from(
    new Set([...(prev.invoice.warnings || []), ...(curr.invoice.warnings || [])])
  );

  const updatedPrev: InvoiceGroup = {
    ...prev,
    mergedPages: Array.from(new Set([...(prev.mergedPages || [prev.pageNumber]), ...(curr.mergedPages || [curr.pageNumber])])),
    invoice: {
      ...prev.invoice,
      invoiceTotal: curr.invoice.invoiceTotal ?? prev.invoice.invoiceTotal,
      warnings: mergedWarnings,
    },
    items: mergedItems,
  };

  return [...groups.slice(0, idx - 1), updatedPrev, ...groups.slice(idx + 1)];
}

/**
 * Detects identical products appearing across multiple invoices/pages in the same upload
 * so quantities are never silently lost or rejected as duplicate creates.
 */
export function analyzeCrossInvoiceDuplicates(
  groups: InvoiceGroup[]
): Map<string, CrossInvoiceDuplicateConflict> {
  const conflicts = new Map<string, CrossInvoiceDuplicateConflict>();

  const firstByTitle = new Map<
    string,
    { groupId: string; rowId: string; pageNumber: number; title: string }
  >();
  const firstBySku = new Map<
    string,
    { groupId: string; rowId: string; pageNumber: number; title: string }
  >();

  for (const group of groups) {
    if (group.status !== 'ready') continue;
    for (const item of group.items) {
      if (item.action === 'skip' || item.imported) continue;

      const tKey = normalizeTitleKey(item.title || '');
      const sKey = normalizeIdentifierKey(item.sku);

      let primary = tKey ? firstByTitle.get(tKey) : undefined;
      if (!primary && sKey) {
        primary = firstBySku.get(sKey);
      }

      if (primary && primary.rowId !== item.tempId) {
        // Record only cross-invoice or multiple active occurrences
        conflicts.set(item.tempId, {
          key: tKey || sKey,
          primaryGroupId: primary.groupId,
          primaryRowId: primary.rowId,
          primaryPageNumber: primary.pageNumber,
          primaryTitle: primary.title,
          duplicateGroupId: group.groupId,
          duplicateRowId: item.tempId,
          duplicatePageNumber: group.pageNumber,
          duplicateTitle: item.title,
          duplicateStock: Math.max(0, Number(item.stock) || 0),
        });
      } else {
        const entry = {
          groupId: group.groupId,
          rowId: item.tempId,
          pageNumber: group.pageNumber,
          title: item.title,
        };
        if (tKey && !firstByTitle.has(tKey)) firstByTitle.set(tKey, entry);
        if (sKey && !firstBySku.has(sKey)) firstBySku.set(sKey, entry);
      }
    }
  }

  return conflicts;
}

/**
 * Combines a cross-invoice duplicate row's quantity into the primary row and skips the duplicate
 * so total stock is preserved cleanly without triggering a duplicate create error.
 */
export function combineCrossInvoiceProductQuantity(
  groups: InvoiceGroup[],
  duplicateRowId: string,
  primaryRowId: string
): InvoiceGroup[] {
  let qtyToAdd = 0;
  for (const g of groups) {
    const found = g.items.find((r) => r.tempId === duplicateRowId);
    if (found) {
      qtyToAdd = Math.max(0, Number(found.stock) || 0);
      break;
    }
  }

  return groups.map((g) => ({
    ...g,
    items: g.items.map((item) => {
      if (item.tempId === primaryRowId) {
        return {
          ...item,
          stock: Math.max(0, Number(item.stock) || 0) + qtyToAdd,
          quantity: Math.max(0, Number(item.quantity) || 0) + qtyToAdd,
          selected: true,
          notes: item.notes
            ? `${item.notes}; Combined +${qtyToAdd} from duplicate invoice row`
            : `Combined +${qtyToAdd} from duplicate invoice row`,
        };
      }
      if (item.tempId === duplicateRowId) {
        return {
          ...item,
          action: 'skip',
          selected: false,
          notes: `Combined +${qtyToAdd} into primary row`,
        };
      }
      return item;
    }),
  }));
}

/**
 * Updates review groups after a partial or full import so already-succeeded rows are locked
 * (imported=true, selected=false) and retrying only targets failed items cleanly.
 */
export function applyPartialImportOutcome(
  groups: InvoiceGroup[],
  outcome: {
    succeededRowIds: string[];
    failedItems: Array<{ rowId: string; title: string; error: string }>;
    createdProductIds?: Record<string, string>;
  }
): InvoiceGroup[] {
  const succeededSet = new Set(outcome.succeededRowIds || []);
  const failedMap = new Map(
    (outcome.failedItems || []).map((f) => [f.rowId, f.error])
  );
  const prodMap = outcome.createdProductIds || {};

  return groups.map((g) => {
    const nextItems = g.items.map((item) => {
      if (succeededSet.has(item.tempId)) {
        return {
          ...item,
          imported: true,
          selected: false,
          importedProductId: prodMap[item.tempId] || item.importedProductId || item.matchedProductId || null,
          importError: undefined,
        };
      }
      if (failedMap.has(item.tempId)) {
        return {
          ...item,
          imported: false,
          selected: true,
          importError: failedMap.get(item.tempId),
        };
      }
      return item;
    });

    const anyImported = nextItems.some((it) => it.imported);
    return {
      ...g,
      hasImportedItems: g.hasImportedItems || anyImported,
      items: nextItems,
    };
  });
}
