'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Layers,
  Loader2,
  PackagePlus,
  ReceiptText,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { Category } from '@/lib/types/database';
import {
  importInvoiceProducts,
  InvoiceCreateItemInput,
  InvoiceFailedItem,
  InvoiceImportRecordInput,
  InvoiceRestockInput,
} from '@/lib/actions/admin';
import {
  ExtractedInvoiceResult,
  InvoiceImportAction,
  ParsedInvoiceItem,
} from '@/lib/utils/invoiceParser';
import {
  DEFAULT_INVOICE_MAX_PDF_BYTES,
  DEFAULT_INVOICE_MAX_PDF_PAGES,
  INVOICE_MAX_PAGE_IMAGE_BYTES,
} from '@/lib/utils/invoiceUploadLimits';
import {
  analyzeCrossInvoiceDuplicates,
  applyPartialImportOutcome,
  combineCrossInvoiceProductQuantity,
  detectContinuationPages,
  detectRepeatedInvoices,
  groupHasImportedItems,
  InvoiceGroup,
  mergeInvoiceGroupIntoPrevious,
  PastInvoiceSummary,
} from '@/lib/utils/invoiceReviewHelpers';
import type { DuplicateInvoiceConflict } from '@/lib/actions/invoiceTracking';
import {
  renderPdfFileToPageImages,
  rotateImageBlob90Clockwise,
} from '@/lib/utils/pdfPageRenderer';
import {
  generateProductSku,
  getSuggestedSubcategories,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';
import { ExtractedProductFields } from '@/lib/utils/voiceProductAi';
import { useAppAuth } from '@/components/Providers';

type InvoiceProductParserProps = {
  categories: Category[];
  mode?: 'inline' | 'modal';
  resumeUploadId?: string;
  resumeDocumentId?: string;
  onClose?: () => void;
  onImportComplete?: (summary: { created: number; restocked: number }) => void;
  onFillSingleProduct?: (fields: ExtractedProductFields) => void;
};

type ProviderPreference = 'auto' | 'gemini' | 'groq';

const PDF_PARSE_CONCURRENCY = 2;

async function compressInvoiceImageIfNeeded(
  file: Blob,
  maxBytes = INVOICE_MAX_PAGE_IMAGE_BYTES
): Promise<Blob> {
  if (file.type && !file.type.startsWith('image/')) {
    return file;
  }
  if (file.size <= 1.2 * 1024 * 1024 && file.size <= maxBytes) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxEdge = 1900;
        let { width, height } = img;
        if (width > maxEdge || height > maxEdge) {
          const ratio = Math.min(maxEdge / width, maxEdge / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(url);
            resolve(blob && blob.size > 0 ? blob : file);
          },
          'image/jpeg',
          0.86
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  );
}

function namespaceGroupItems(
  groupId: string,
  fileName: string,
  pageNumber: number,
  invoiceNumber: string,
  rawItems: ParsedInvoiceItem[],
  documentId?: string,
  uploadId?: string
): ParsedInvoiceItem[] {
  return rawItems.map((item, idx) => ({
    ...item,
    tempId: item.tempId?.startsWith(`${groupId}::`)
      ? item.tempId
      : `${groupId}::${item.tempId || `row-${idx + 1}`}`,
    sourceFileName: item.sourceFileName || fileName,
    pageNumber: item.pageNumber ?? pageNumber,
    invoiceNumber: item.invoiceNumber || invoiceNumber || undefined,
    invoiceGroupId: groupId,
    documentId: item.documentId || documentId,
    uploadId: item.uploadId || uploadId,
  }));
}

export function InvoiceProductParser({
  categories,
  mode = 'inline',
  resumeUploadId,
  resumeDocumentId,
  onClose,
  onImportComplete,
  onFillSingleProduct,
}: InvoiceProductParserProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlsRef = useRef<string[]>([]);

  const [providerPref, setProviderPref] = useState<ProviderPreference>('auto');
  const [aiStatus, setAiStatus] = useState<{
    configured: boolean;
    gemini: boolean;
    groq: boolean;
  } | null>(null);
  const [limits, setLimits] = useState({
    maxPdfBytes: DEFAULT_INVOICE_MAX_PDF_BYTES,
    maxPdfPages: DEFAULT_INVOICE_MAX_PDF_PAGES,
    maxPageImageBytes: INVOICE_MAX_PAGE_IMAGE_BYTES,
  });
  const [pastInvoices, setPastInvoices] = useState<PastInvoiceSummary[]>([]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [zoomImageUrl, setZoomImageUrl] = useState<string>('');
  const [showTextBox, setShowTextBox] = useState(false);
  const [rawText, setRawText] = useState('');

  const [renderingPdf, setRenderingPdf] = useState(false);
  const [renderStatusText, setRenderStatusText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const [groups, setGroups] = useState<InvoiceGroup[]>([]);
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [defaultCategoryId, setDefaultCategoryId] = useState('');
  const [loadingResume, setLoadingResume] = useState(false);
  const [confirmedDuplicateKeys, setConfirmedDuplicateKeys] = useState<string[]>([]);
  const [pendingDuplicateConflicts, setPendingDuplicateConflicts] = useState<
    DuplicateInvoiceConflict[]
  >([]);
  const [importFeedback, setImportFeedback] = useState<{
    created: number;
    restocked: number;
    failedItems: InvoiceFailedItem[];
    duplicateErrors: string[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/products/invoice-extract')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setAiStatus({
          configured: Boolean(data.configured),
          gemini: Boolean(data.providers?.gemini),
          groq: Boolean(data.providers?.groq),
        });
        if (data.limits) {
          setLimits({
            maxPdfBytes: Number(data.limits.maxPdfBytes) || DEFAULT_INVOICE_MAX_PDF_BYTES,
            maxPdfPages: Number(data.limits.maxPdfPages) || DEFAULT_INVOICE_MAX_PDF_PAGES,
            maxPageImageBytes:
              Number(data.limits.maxPageImageBytes) || INVOICE_MAX_PAGE_IMAGE_BYTES,
          });
        }
        if (Array.isArray(data.pastInvoices)) {
          setPastInvoices(data.pastInvoices);
        }
      })
      .catch(() => {
        // Ignore non-fatal status check errors
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!resumeUploadId && !resumeDocumentId) return;
    let active = true;
    setLoadingResume(true);
    setErrorMsg('');

    const qs = resumeUploadId
      ? `resumeUpload=${encodeURIComponent(resumeUploadId)}`
      : `resumeDocument=${encodeURIComponent(resumeDocumentId || '')}`;

    fetch(`/api/admin/invoices?${qs}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data?.ok || !Array.isArray(data.documents)) {
          setErrorMsg(data?.error || 'Could not reopen saved invoice session.');
          return;
        }
        const upload = data.upload;
        const hydratedGroups: InvoiceGroup[] = data.documents.map((entry: any) => {
          const doc = entry.document;
          const previews: Array<{ signedUrl?: string | null; pageNumber: number }> =
            entry.pagePreviews || [];
          const primaryPreview = previews[0]?.signedUrl || '';
          const mappedStatus: InvoiceGroup['status'] =
            doc.status === 'pending'
              ? 'queued'
              : doc.status === 'parse_failed'
                ? 'failed'
                : doc.status === 'skipped'
                  ? 'skipped'
                  : 'ready';

          const mappedItems: ParsedInvoiceItem[] = (entry.items || []).map((it: any) => {
            const snap = it.payload_snapshot || {};
            const isAlreadyImported =
              it.import_status === 'created' || it.import_status === 'restocked';
            return {
              tempId: it.client_row_id,
              dbItemId: it.id,
              documentId: doc.id,
              uploadId: doc.upload_id,
              lineNumber: it.line_number || 1,
              rawLine: it.raw_line || '',
              title: it.title || '',
              description: snap.description || '',
              category_id: it.category_id || '',
              category_name: it.category_name || '',
              subcategory: it.subcategory || '',
              brand: it.brand || '',
              publication: it.publication || '',
              author: it.author || '',
              isbn: it.isbn || '',
              sku: it.sku || '',
              hsn: it.hsn || '',
              gstPercent: it.gst_percent ?? null,
              edition: snap.edition || '',
              subject: snap.subject || '',
              language: snap.language || '',
              pack_size: snap.pack_size || '',
              material: snap.material || '',
              binding: snap.binding || '',
              grade_level: snap.grade_level || '',
              mrp: it.mrp ?? null,
              price: Number(it.selling_price ?? 0),
              purchaseRate: it.purchase_rate ?? null,
              lineAmount: it.line_amount ?? null,
              quantity: Number(it.quantity ?? 0),
              freeQuantity: Number(it.free_quantity ?? 0),
              stock: Number(it.stock ?? 0),
              mrpSource: it.mrp_source || 'missing',
              needsReview: Boolean(snap.needsReview),
              reviewReason: snap.reviewReason || '',
              notes: it.notes || '',
              confidence: it.confidence || 'medium',
              matchedProductId: it.product_id || snap.matchedProductId || null,
              matchedProductTitle: snap.matchedProductTitle || null,
              matchedProductStock: snap.matchedProductStock ?? null,
              matchReason: snap.matchReason || null,
              action: it.action || 'create',
              selected: isAlreadyImported ? false : Boolean(it.selected),
              imported: isAlreadyImported,
              importedProductId: isAlreadyImported ? it.product_id : null,
              importError: it.import_error || undefined,
              sourceFileName: upload?.file_name || 'Resumed Invoice',
              pageNumber: doc.page_number,
              invoiceNumber: doc.invoice_number || undefined,
              invoiceGroupId: doc.id,
            };
          });

          const anyImported = mappedItems.some((item) => item.imported);
          return {
            groupId: doc.id,
            uploadId: doc.upload_id,
            documentId: doc.id,
            documentStatus: doc.status,
            hasImportedItems: anyImported,
            sourceFileName: upload?.file_name || 'Resumed Invoice',
            pageNumber: doc.page_number,
            totalPages: upload?.page_count || data.documents.length,
            mergedPages:
              Array.isArray(doc.merged_pages) && doc.merged_pages.length > 0
                ? doc.merged_pages
                : [doc.page_number],
            status: mappedStatus,
            skipReason: doc.skip_reason || undefined,
            errorMessage: doc.error_message || undefined,
            rotationDeg: doc.rotation_deg || 0,
            previewUrl: primaryPreview || undefined,
            providerUsed: doc.model_used
              ? `${doc.provider_used || 'ai'} (${doc.model_used})`
              : doc.provider_used || undefined,
            invoice: {
              supplierName: doc.supplier_name || '',
              invoiceNumber: doc.invoice_number || '',
              invoiceDate: doc.invoice_date || '',
              invoiceType: doc.invoice_type || 'mixed',
              invoiceTotal:
                doc.invoice_total !== null && doc.invoice_total !== undefined
                  ? Number(doc.invoice_total)
                  : null,
              warnings: Array.isArray(doc.warnings) ? doc.warnings : [],
              sourceFileName: upload?.file_name || 'Resumed Invoice',
              pageNumber: doc.page_number,
              sourceType: upload?.file_type === 'pdf' ? 'pdf_page' : 'image',
            },
            items: mappedItems,
          };
        });

        setGroups(hydratedGroups);
        setNoticeMsg(
          `Reopened saved upload "${upload?.file_name || 'Invoice'}". Pending, failed, or partially imported items can be completed without restocking already-imported rows.`
        );
      })
      .catch(() => {
        if (active) setErrorMsg('Failed to load saved invoice upload.');
      })
      .finally(() => {
        if (active) setLoadingResume(false);
      });

    return () => {
      active = false;
    };
  }, [resumeUploadId, resumeDocumentId]);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [previewUrl]);

  const clearTrackedPreviews = () => {
    for (const u of previewUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    previewUrlsRef.current = [];
  };

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setNoticeMsg('');
    setImportFeedback(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearTrackedPreviews();
    setGroups([]);

    if (isPdfFile(file) && file.size > limits.maxPdfBytes) {
      const limitMb = (limits.maxPdfBytes / (1024 * 1024)).toFixed(1);
      const actualMb = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMsg(
        `PDF "${file.name}" is ${actualMb} MB, exceeding the ${limitMb} MB limit.`
      );
      setSelectedFile(null);
      setPreviewUrl('');
      return;
    }

    setSelectedFile(file);
    if (file.type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl('');
    }
  };

  const callExtractEndpointForImage = async (params: {
    imageBlob?: Blob;
    uploadId?: string;
    documentId?: string;
    rotationDeg?: number;
    sourceFileName: string;
    pageNumber: number;
    sourceType: 'image' | 'pdf_page';
    extraText?: string;
  }): Promise<
    ExtractedInvoiceResult & {
      documentId?: string;
      uploadId?: string;
      pageImagePath?: string;
    }
  > => {
    const formData = new FormData();
    if (params.imageBlob) {
      const compressed = await compressInvoiceImageIfNeeded(
        params.imageBlob,
        limits.maxPageImageBytes
      );
      formData.append(
        'invoiceFile',
        compressed,
        `${params.sourceFileName || 'invoice'}-p${params.pageNumber}.jpg`
      );
    }
    if (params.uploadId) formData.append('uploadId', params.uploadId);
    if (params.documentId) formData.append('documentId', params.documentId);
    if (params.rotationDeg !== undefined) {
      formData.append('rotationDeg', String(params.rotationDeg));
    }
    formData.append('sourceType', params.sourceType);
    formData.append('sourceFileName', params.sourceFileName);
    formData.append('pageNumber', String(params.pageNumber));
    if (params.extraText?.trim()) {
      formData.append('rawText', params.extraText.trim());
    }
    formData.append('provider', providerPref);
    formData.append(
      'categories',
      JSON.stringify(categories.map((c) => ({ id: c.id, name: c.name })))
    );

    const res = await fetch('/api/admin/products/invoice-extract', {
      method: 'POST',
      body: formData,
    });

    const data = (await res.json()) as ExtractedInvoiceResult & {
      ok?: boolean;
      error?: string;
      fallbackNotice?: string;
      documentId?: string;
      uploadId?: string;
      pageImagePath?: string;
    };

    if (!res.ok || !data.ok) {
      const msg = data.error || `Failed to parse page ${params.pageNumber}`;
      const err: Error & { status?: number } = new Error(msg);
      err.status = res.status;
      throw err;
    }

    return data;
  };

  /**
   * Initializes upload & document tracking rows and saves ALL page images upfront BEFORE AI parsing begins
   * so closing the tab mid-batch never loses unparsed pages or uploaded images.
   */
  const createUploadAndSaveAllPageImages = async (params: {
    fileName: string;
    fileType: 'pdf' | 'image' | 'text';
    fileSizeBytes?: number | null;
    groupsToInit: InvoiceGroup[];
  }): Promise<InvoiceGroup[]> => {
    try {
      const initRes = await fetch('/api/admin/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: params.fileName,
          fileType: params.fileType,
          fileSizeBytes: params.fileSizeBytes ?? null,
          pageCount: params.groupsToInit.length,
          initialPages: params.groupsToInit.map((g) => ({
            pageNumber: g.pageNumber,
            status: g.status === 'skipped' ? 'skipped' : 'pending',
            skipReason: g.skipReason,
            rotationDeg: g.rotationDeg || 0,
          })),
        }),
      });
      if (!initRes.ok) return params.groupsToInit;
      const initData = await initRes.json();
      const uploadId = String(initData?.upload?.id || '');
      const docsList: Array<{ id: string; page_number: number; status?: string }> =
        Array.isArray(initData?.documents) ? initData.documents : [];
      if (!uploadId || docsList.length === 0) return params.groupsToInit;

      const docByPage = new Map(docsList.map((d) => [Number(d.page_number), d]));
      const linked = params.groupsToInit.map((g) => {
        const matched = docByPage.get(g.pageNumber);
        return matched
          ? {
              ...g,
              uploadId,
              documentId: matched.id,
              documentStatus: matched.status || (g.status === 'skipped' ? 'skipped' : 'pending'),
            }
          : g;
      });

      // Persist EVERY rendered page image (even skipped/queued) before starting AI extraction
      const uploadTargets = linked.filter((g) => Boolean(g.imageBlob && g.documentId));
      if (uploadTargets.length > 0) {
        setRenderStatusText(`Saving ${uploadTargets.length} page image(s) securely...`);
        let imgCursor = 0;
        const uploadImgWorker = async () => {
          while (imgCursor < uploadTargets.length) {
            const idx = imgCursor++;
            const g = uploadTargets[idx];
            if (!g?.imageBlob || !g.documentId) continue;
            try {
              const compressed = await compressInvoiceImageIfNeeded(
                g.imageBlob,
                limits.maxPageImageBytes
              );
              const fd = new FormData();
              fd.append('pageImage', compressed, `page-${g.pageNumber}.jpg`);
              fd.append('uploadId', uploadId);
              fd.append('pageNumber', String(g.pageNumber));
              fd.append('rotationDeg', String(g.rotationDeg || 0));
              await fetch(`/api/admin/invoices/${encodeURIComponent(g.documentId)}/page-image`, {
                method: 'POST',
                body: fd,
              });
            } catch {
              // Non-fatal: parse endpoint also attempts store
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(3, uploadTargets.length) }, () => uploadImgWorker())
        );
      }

      return linked;
    } catch {
      return params.groupsToInit;
    }
  };

  const parseSingleGroup = async (
    targetGroup: InvoiceGroup,
    sourceTypeOverride?: 'image' | 'pdf_page',
    allowTransientRetry = false
  ) => {
    if (groupHasImportedItems(targetGroup)) {
      setErrorMsg(
        `Page ${targetGroup.pageNumber}: Blocked re-parse because this invoice already has imported items.`
      );
      return;
    }

    setGroups((prev) =>
      prev.map((g) =>
        g.groupId === targetGroup.groupId
          ? { ...g, status: 'parsing', errorMessage: undefined, skipReason: undefined }
          : g
      )
    );

    try {
      if (!targetGroup.imageBlob && !targetGroup.documentId) {
        throw new Error('No page image available to parse.');
      }

      const data = await callExtractEndpointForImage({
        imageBlob: targetGroup.imageBlob,
        uploadId: targetGroup.uploadId,
        documentId: targetGroup.documentId,
        rotationDeg: targetGroup.rotationDeg,
        sourceFileName: targetGroup.sourceFileName,
        pageNumber: targetGroup.pageNumber,
        sourceType:
          sourceTypeOverride ??
          (targetGroup.invoice.sourceType === 'pdf_page' ? 'pdf_page' : 'image'),
        extraText: targetGroup.totalPages === 1 ? rawText : undefined,
      });

      const isNonInvoice = Boolean(data.invoice.isNonInvoice && data.items.length === 0);
      const nsItems = namespaceGroupItems(
        targetGroup.groupId,
        targetGroup.sourceFileName,
        targetGroup.pageNumber,
        data.invoice.invoiceNumber,
        data.items || [],
        data.documentId || targetGroup.documentId,
        data.uploadId || targetGroup.uploadId
      );

      setGroups((prev) =>
        prev.map((g) =>
          g.groupId === targetGroup.groupId
            ? {
                ...g,
                documentId: data.documentId || g.documentId,
                uploadId: data.uploadId || g.uploadId,
                documentStatus: isNonInvoice ? 'skipped' : 'parsed',
                status: isNonInvoice ? 'skipped' : 'ready',
                skipReason: isNonInvoice
                  ? data.invoice.skipReason || 'Non-invoice or blank page'
                  : undefined,
                errorMessage: undefined,
                providerUsed: data.modelUsed
                  ? `${data.providerUsed} (${data.modelUsed})`
                  : data.providerUsed,
                invoice: data.invoice,
                items: nsItems,
              }
            : g
        )
      );
    } catch (err: any) {
      const msg = err?.message || `Failed to parse Page ${targetGroup.pageNumber}`;
      const isTransient =
        err?.status === 429 ||
        err?.status === 502 ||
        err?.status === 503 ||
        err?.status === 504 ||
        /high demand|timed out|timeout|429|503|rate limit|quota/i.test(msg);

      if (allowTransientRetry && isTransient) {
        const retryWaitMs = 1500 + Math.floor(Math.random() * 1000);
        await new Promise((r) => setTimeout(r, retryWaitMs));
        await parseSingleGroup(targetGroup, sourceTypeOverride, false);
        return;
      }

      setGroups((prev) =>
        prev.map((g) =>
          g.groupId === targetGroup.groupId
            ? {
                ...g,
                documentStatus: 'parse_failed',
                status: 'failed',
                errorMessage: msg,
              }
            : g
        )
      );
      if (err?.status === 429 || /rate limit|429|quota/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 900));
      }
    }
  };

  const handleParseAllPendingGroups = async () => {
    const queue = groups.filter(
      (g) => (g.status === 'queued' || g.status === 'failed') && !groupHasImportedItems(g)
    );
    if (queue.length === 0) return;

    setParsing(true);
    let idxCursor = 0;
    const worker = async (workerIdx: number) => {
      if (workerIdx > 0) await new Promise((r) => setTimeout(r, workerIdx * 700));
      while (idxCursor < queue.length) {
        const i = idxCursor++;
        const target = queue[i];
        if (!target) break;
        await parseSingleGroup(
          target,
          target.invoice.sourceType === 'pdf_page' ? 'pdf_page' : 'image',
          true
        );
      }
    };
    try {
      await Promise.all(
        Array.from({ length: Math.min(PDF_PARSE_CONCURRENCY, queue.length) }, (_, i) => worker(i))
      );
    } finally {
      setParsing(false);
    }
  };

  const handleParseInvoice = async () => {
    if (!selectedFile && rawText.trim().length < 4) {
      setErrorMsg('Please upload an invoice image/PDF or paste invoice text first.');
      return;
    }

    setErrorMsg('');
    setNoticeMsg('');
    setImportFeedback(null);
    setPendingDuplicateConflicts([]);
    setConfirmedDuplicateKeys([]);
    clearTrackedPreviews();

    // Case 1: Pasted raw text only
    if (!selectedFile) {
      setParsing(true);
      try {
        const initText = await createUploadAndSaveAllPageImages({
          fileName: 'Pasted Text',
          fileType: 'text',
          groupsToInit: [
            {
              groupId: `text-1-${Date.now()}`,
              sourceFileName: 'Pasted Text',
              pageNumber: 1,
              totalPages: 1,
              mergedPages: [1],
              status: 'queued',
              rotationDeg: 0,
              invoice: {
                supplierName: '',
                invoiceNumber: '',
                invoiceDate: '',
                invoiceType: 'text',
                invoiceTotal: null,
                warnings: [],
                sourceType: 'text',
                sourceFileName: 'Pasted Text',
                pageNumber: 1,
              },
              items: [],
            },
          ],
        });
        const trackedDoc = initText[0];
        const res = await fetch('/api/admin/products/invoice-extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawText: rawText.trim(),
            provider: providerPref,
            uploadId: trackedDoc?.uploadId,
            documentId: trackedDoc?.documentId,
            categories: categories.map((c) => ({ id: c.id, name: c.name })),
          }),
        });
        const data = (await res.json()) as ExtractedInvoiceResult & {
          ok?: boolean;
          error?: string;
          fallbackNotice?: string;
          documentId?: string;
          uploadId?: string;
        };
        if (!res.ok || !data.ok) {
          setErrorMsg(data.error || 'Could not parse pasted invoice text.');
          return;
        }
        const gid = trackedDoc?.documentId || `text-1-${Date.now()}`;
        const nsItems = namespaceGroupItems(
          gid,
          'Pasted Text',
          1,
          data.invoice.invoiceNumber,
          data.items || [],
          data.documentId || trackedDoc?.documentId,
          data.uploadId || trackedDoc?.uploadId
        );
        setGroups([
          {
            groupId: gid,
            uploadId: data.uploadId || trackedDoc?.uploadId,
            documentId: data.documentId || trackedDoc?.documentId,
            documentStatus: 'parsed',
            sourceFileName: 'Pasted Text',
            pageNumber: 1,
            totalPages: 1,
            mergedPages: [1],
            status: 'ready',
            rotationDeg: 0,
            providerUsed: data.modelUsed
              ? `${data.providerUsed} (${data.modelUsed})`
              : data.providerUsed,
            invoice: data.invoice,
            items: nsItems,
          },
        ]);
        if (data.fallbackNotice) setNoticeMsg(data.fallbackNotice);
        showToast(`Extracted ${nsItems.length} item(s) for review.`, { type: 'success' });
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unexpected error parsing pasted text.');
      } finally {
        setParsing(false);
      }
      return;
    }

    // Case 2: PDF file -> split & render pages in browser, save all images upfront, then parse with limited concurrency
    if (isPdfFile(selectedFile)) {
      setRenderingPdf(true);
      setParsing(true);
      setRenderStatusText('Opening PDF and validating pages...');

      try {
        const renderedPages = await renderPdfFileToPageImages(selectedFile, {
          maxBytes: limits.maxPdfBytes,
          maxPages: limits.maxPdfPages,
          maxPageImageBytes: limits.maxPageImageBytes,
          onPageRendered: (done, total) => {
            setRenderStatusText(`Rendered ${done} of ${total} PDF pages...`);
          },
        });

        for (const p of renderedPages) {
          previewUrlsRef.current.push(p.previewUrl);
        }

        const batchNonce = Date.now();
        const draftGroups: InvoiceGroup[] = renderedPages.map((p) => ({
          groupId: `pdf-${batchNonce}-p${p.pageNumber}`,
          sourceFileName: p.sourceFileName,
          pageNumber: p.pageNumber,
          totalPages: p.totalPages,
          mergedPages: [p.pageNumber],
          status: p.isBlank ? 'skipped' : 'queued',
          skipReason: p.skipReason,
          rotationDeg: 0,
          imageBlob: p.imageBlob,
          previewUrl: p.previewUrl,
          invoice: {
            supplierName: '',
            invoiceNumber: '',
            invoiceDate: '',
            invoiceType: p.isBlank ? 'non_invoice' : 'mixed',
            invoiceTotal: null,
            warnings: [],
            sourceType: 'pdf_page',
            sourceFileName: p.sourceFileName,
            pageNumber: p.pageNumber,
          },
          items: [],
        }));

        // Persist upload batch & ALL page images BEFORE AI parsing begins
        const trackedGroups = await createUploadAndSaveAllPageImages({
          fileName: selectedFile.name,
          fileType: 'pdf',
          fileSizeBytes: selectedFile.size,
          groupsToInit: draftGroups,
        });

        setRenderingPdf(false);
        setRenderStatusText('');
        setGroups(trackedGroups);

        // Concurrent worker pool for non-blank pages
        const queue = trackedGroups.filter((g) => g.status === 'queued');
        let nextIndex = 0;

        const worker = async (workerIdx: number) => {
          if (workerIdx > 0) {
            await new Promise((r) => setTimeout(r, workerIdx * 700));
          }
          while (nextIndex < queue.length) {
            const currentIdx = nextIndex++;
            const target = queue[currentIdx];
            if (!target) break;
            await parseSingleGroup(target, 'pdf_page', true);
          }
        };

        const workerCount = Math.min(PDF_PARSE_CONCURRENCY, Math.max(1, queue.length));
        await Promise.all(Array.from({ length: workerCount }, (_, idx) => worker(idx)));

        showToast(
          `Processed ${renderedPages.length} PDF page(s). Review grouped invoices below.`,
          { type: 'info' }
        );
      } catch (err: any) {
        setRenderingPdf(false);
        setRenderStatusText('');
        setErrorMsg(err?.message || 'Failed to read PDF file.');
      } finally {
        setParsing(false);
      }
      return;
    }

    // Case 3: Single image upload -> save image & upload record, then parse
    setParsing(true);
    try {
      const gid = `img-${Date.now()}-p1`;
      const imgUrl = previewUrl || URL.createObjectURL(selectedFile);
      if (!previewUrl) previewUrlsRef.current.push(imgUrl);

      const singleDraft: InvoiceGroup = {
        groupId: gid,
        sourceFileName: selectedFile.name,
        pageNumber: 1,
        totalPages: 1,
        mergedPages: [1],
        status: 'queued',
        rotationDeg: 0,
        imageBlob: selectedFile,
        previewUrl: imgUrl,
        invoice: {
          supplierName: '',
          invoiceNumber: '',
          invoiceDate: '',
          invoiceType: 'mixed',
          invoiceTotal: null,
          warnings: [],
          sourceType: 'image',
          sourceFileName: selectedFile.name,
          pageNumber: 1,
        },
        items: [],
      };
      const trackedSingle = await createUploadAndSaveAllPageImages({
        fileName: selectedFile.name,
        fileType: 'image',
        fileSizeBytes: selectedFile.size,
        groupsToInit: [singleDraft],
      });
      setGroups(trackedSingle);
      await parseSingleGroup(trackedSingle[0], 'image');
    } finally {
      setParsing(false);
    }
  };

  const handleRotateAndReparseGroup = async (group: InvoiceGroup) => {
    if (groupHasImportedItems(group)) {
      setErrorMsg('Cannot rotate or re-parse an invoice that already has imported items.');
      return;
    }

    let sourceBlob = group.imageBlob;
    if (!sourceBlob && group.previewUrl) {
      try {
        const res = await fetch(group.previewUrl);
        if (res.ok) sourceBlob = await res.blob();
      } catch {
        // Handled below
      }
    }
    if (!sourceBlob) {
      setErrorMsg('Page image unavailable to rotate.');
      return;
    }

    try {
      const { rotatedBlob, previewUrl: rotatedPreview } = await rotateImageBlob90Clockwise(
        sourceBlob,
        limits.maxPageImageBytes
      );
      previewUrlsRef.current.push(rotatedPreview);

      const updatedGroup: InvoiceGroup = {
        ...group,
        imageBlob: rotatedBlob,
        previewUrl: rotatedPreview,
        rotationDeg: (group.rotationDeg + 90) % 360,
        status: 'parsing',
        errorMessage: undefined,
        skipReason: undefined,
      };
      setGroups((prev) =>
        prev.map((g) => (g.groupId === group.groupId ? updatedGroup : g))
      );
      await parseSingleGroup(
        updatedGroup,
        group.invoice.sourceType === 'pdf_page' ? 'pdf_page' : 'image'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not rotate page image.');
    }
  };

  const handleForceParseSkippedGroup = async (group: InvoiceGroup) => {
    if (groupHasImportedItems(group)) {
      setErrorMsg('Cannot re-parse an invoice that already has imported items.');
      return;
    }
    // Pass sourceType 'image' when user explicitly clicks "Parse anyway" so AI extracts all visible rows conservatively
    await parseSingleGroup(group, 'image');
  };

  const updateRow = (
    groupId: string,
    tempId: string,
    patch: Partial<ParsedInvoiceItem>
  ) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.groupId !== groupId) return g;
        return {
          ...g,
          items: g.items.map((row) => {
            if (row.tempId !== tempId) return row;
            const next: ParsedInvoiceItem = { ...row, ...patch };
            if (patch.category_id !== undefined) {
              const cat = categories.find((c) => c.id === patch.category_id);
              next.category_name = cat?.name || next.category_name;
            }
            return next;
          }),
        };
      })
    );
  };

  const handleRemoveRow = (groupId: string, tempId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.groupId === groupId
          ? { ...g, items: g.items.filter((r) => r.tempId !== tempId) }
          : g
      )
    );
  };

  const handleSyncAllSellingPriceToMrp = () => {
    setGroups((prev) =>
      prev.map((g) => ({
        ...g,
        items: g.items.map((row) => {
          if (!row.imported && row.mrp !== null && row.mrp > 0) {
            return { ...row, price: row.mrp };
          }
          return row;
        }),
      }))
    );
    showToast('Synced selling price to MRP for all pending rows with MRP.', {
      type: 'info',
    });
  };

  const handleApplyCategoryToAll = (catId: string) => {
    setDefaultCategoryId(catId);
    if (!catId) return;
    const cat = categories.find((c) => c.id === catId);
    setGroups((prev) =>
      prev.map((g) => ({
        ...g,
        items: g.items.map((row) =>
          row.imported
            ? row
            : {
                ...row,
                category_id: catId,
                category_name: cat?.name || row.category_name,
              }
        ),
      }))
    );
  };

  const handleSelectAll = (checked: boolean) => {
    setGroups((prev) =>
      prev.map((g) => ({
        ...g,
        items: g.items.map((row) => ({
          ...row,
          selected: row.imported || row.action === 'skip' ? false : checked,
        })),
      }))
    );
  };

  const handleSkipGroupItems = (groupId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.groupId === groupId
          ? {
              ...g,
              items: g.items.map((row) =>
                row.imported ? row : { ...row, action: 'skip', selected: false }
              ),
            }
          : g
      )
    );
    showToast('Marked all items in this invoice as skipped.', { type: 'info' });
  };

  const handleAddBlankRowToGroup = (groupId: string) => {
    const firstCat = categories[0];
    const targetGroup = groups.find((g) => g.groupId === groupId);
    const id = `${groupId}::manual-${Date.now()}`;
    setGroups((prev) =>
      prev.map((g) => {
        if (g.groupId !== groupId) return g;
        return {
          ...g,
          status: 'ready',
          items: [
            ...g.items,
            {
              tempId: id,
              lineNumber: g.items.length + 1,
              rawLine: '',
              title: '',
              description: '',
              category_id: firstCat?.id || '',
              category_name: firstCat?.name || 'General Stationery',
              mrp: null,
              price: 0,
              purchaseRate: null,
              lineAmount: null,
              quantity: 1,
              freeQuantity: 0,
              stock: 1,
              hsn: '',
              gstPercent: null,
              mrpSource: 'missing',
              needsReview: true,
              reviewReason: 'Manually added row',
              notes: '',
              confidence: 'medium',
              matchedProductId: null,
              matchedProductTitle: null,
              matchedProductStock: null,
              matchReason: null,
              action: 'create',
              selected: true,
              sourceFileName: targetGroup?.sourceFileName,
              pageNumber: targetGroup?.pageNumber,
              invoiceNumber: targetGroup?.invoice.invoiceNumber || undefined,
              invoiceGroupId: groupId,
            },
          ],
        };
      })
    );
    setExpandedRowIds((prev) => ({ ...prev, [id]: true }));
  };

  const repeatedInvoiceWarnings = useMemo(
    () => detectRepeatedInvoices(groups, pastInvoices),
    [groups, pastInvoices]
  );

  const continuationCandidates = useMemo(
    () => detectContinuationPages(groups),
    [groups]
  );

  const crossInvoiceDuplicates = useMemo(
    () => analyzeCrossInvoiceDuplicates(groups),
    [groups]
  );

  const progressStats = useMemo(() => {
    const total = groups.length;
    const processed = groups.filter(
      (g) => g.status === 'ready' || g.status === 'skipped' || g.status === 'failed'
    ).length;
    const readyCount = groups.filter((g) => g.status === 'ready').length;
    const skippedCount = groups.filter((g) => g.status === 'skipped').length;
    const failedCount = groups.filter((g) => g.status === 'failed').length;
    return { total, processed, readyCount, skippedCount, failedCount };
  }, [groups]);

  const summary = useMemo(() => {
    const allItems = groups.flatMap((g) => g.items);
    const selectedCreate = allItems.filter(
      (r) => !r.imported && r.selected && r.action === 'create'
    );
    const selectedRestock = allItems.filter(
      (r) => !r.imported && r.selected && r.action === 'restock' && Boolean(r.matchedProductId)
    );
    const flagged = allItems.filter((r) => !r.imported && r.needsReview);
    const importedCount = allItems.filter((r) => r.imported).length;
    const totalUnits = allItems
      .filter((r) => !r.imported && r.selected && r.action !== 'skip')
      .reduce((acc, r) => acc + Math.max(0, Number(r.stock) || 0), 0);

    return {
      allItems,
      selectedCreate,
      selectedRestock,
      flagged,
      importedCount,
      totalUnits,
    };
  }, [groups]);

  const handleImportConfirmed = async (overrideConfirmedKeys?: string[]) => {
    const createTargets: Array<{ row: ParsedInvoiceItem; group: InvoiceGroup }> = [];
    const restockTargets: Array<{ row: ParsedInvoiceItem; group: InvoiceGroup }> = [];
    const activeGroupRecords = new Map<string, InvoiceImportRecordInput>();
    const docIdsToSync = new Map<string, InvoiceGroup>();

    for (const g of groups) {
      let groupSelectedCount = 0;
      for (const r of g.items) {
        if (r.imported || !r.selected) continue;
        if (r.action === 'create') {
          createTargets.push({ row: r, group: g });
          groupSelectedCount += 1;
        } else if (r.action === 'restock' && r.matchedProductId) {
          restockTargets.push({ row: r, group: g });
          groupSelectedCount += 1;
        }
      }
      if (groupSelectedCount > 0) {
        if (g.documentId) docIdsToSync.set(g.documentId, g);
        if (g.invoice.invoiceNumber) {
          activeGroupRecords.set(g.groupId, {
            documentId: g.documentId,
            supplierName: g.invoice.supplierName,
            invoiceNumber: g.invoice.invoiceNumber,
            pageNumber: g.pageNumber,
            itemCount: groupSelectedCount,
          });
        }
      }
    }

    if (createTargets.length === 0 && restockTargets.length === 0) {
      setErrorMsg('Please select at least one pending item to create or restock.');
      return;
    }

    if (crossInvoiceDuplicates.size > 0) {
      const unresolvedCount = Array.from(crossInvoiceDuplicates.values()).filter((c) => {
        const dupRow = summary.allItems.find((r) => r.tempId === c.duplicateRowId);
        return dupRow && dupRow.selected && dupRow.action !== 'skip' && !dupRow.imported;
      }).length;
      if (unresolvedCount > 0) {
        setErrorMsg(
          `Found ${unresolvedCount} product(s) duplicated across multiple invoices/pages. Click "Combine +Qty" or "Skip" on those flagged items before importing so no stock is lost or rejected.`
        );
        return;
      }
    }

    for (const { row } of createTargets) {
      const locPrefix = row.pageNumber ? `Page ${row.pageNumber}, Line #${row.lineNumber}` : `Line #${row.lineNumber}`;
      if (!row.title.trim()) {
        setErrorMsg(`${locPrefix}: Product title cannot be empty.`);
        return;
      }
      if (!row.category_id) {
        setErrorMsg(`${locPrefix} ("${row.title}"): Please choose a category.`);
        return;
      }
      if (!Number.isFinite(row.price) || row.price <= 0) {
        setErrorMsg(
          `${locPrefix} ("${row.title}"): Selling price must be greater than Rs 0.`
        );
        return;
      }
      if (row.mrp !== null && row.mrp > 0 && row.mrp < row.price) {
        setErrorMsg(
          `${locPrefix} ("${row.title}"): MRP (Rs ${row.mrp}) cannot be less than Selling Price (Rs ${row.price}).`
        );
        return;
      }
    }

    setImporting(true);
    setErrorMsg('');
    setPendingDuplicateConflicts([]);
    setImportFeedback(null);

    try {
      // Persist any edited pending fields cleanly before running atomic DB import
      await Promise.all(
        Array.from(docIdsToSync.entries()).map(([docId, grp]) =>
          fetch(`/api/admin/invoices/${encodeURIComponent(docId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: grp.items }),
          }).catch(() => null)
        )
      );

      const createInputs: InvoiceCreateItemInput[] = createTargets.map(({ row, group }) => {
        const meta = sanitizeCatalogMetadata(row);
        return {
          clientRowId: row.tempId,
          documentId: row.documentId || group.documentId,
          dbItemId: row.dbItemId,
          title: row.title.trim(),
          description:
            row.description.trim() ||
            `${row.title.trim()}. Available at Shubhdeep Book & Stationery Store.`,
          price: Number(row.price),
          mrp: row.mrp !== null && row.mrp > 0 ? Number(row.mrp) : null,
          stock: Math.max(0, Math.round(Number(row.stock) || 0)),
          category_id: row.category_id,
          images: [],
          ...(meta || {}),
        };
      });

      const restockInputs: InvoiceRestockInput[] = restockTargets.map(({ row, group }) => ({
        clientRowId: row.tempId,
        documentId: row.documentId || group.documentId,
        dbItemId: row.dbItemId,
        productId: row.matchedProductId!,
        title: row.title,
        addStock: Math.max(0, Math.round(Number(row.stock) || 0)),
        price: Number(row.price) > 0 ? Number(row.price) : undefined,
        mrp: row.mrp !== null && row.mrp > 0 ? Number(row.mrp) : undefined,
      }));

      const keysToSend = overrideConfirmedKeys ?? confirmedDuplicateKeys;

      const res = await importInvoiceProducts({
        createItems: createInputs,
        restockItems: restockInputs,
        invoiceRecords: Array.from(activeGroupRecords.values()),
        confirmedDuplicateKeys: keysToSend,
      });

      if (res.requiresDuplicateConfirmation && res.duplicateInvoiceConflicts?.length) {
        setPendingDuplicateConflicts(res.duplicateInvoiceConflicts);
        setErrorMsg(
          res.error ||
            'Duplicate invoice confirmation required: review previously imported invoice(s) below before proceeding.'
        );
        return;
      }

      setGroups((prev) => applyPartialImportOutcome(prev, res));

      if (res.failedItems.length > 0 || !res.success) {
        setImportFeedback({
          created: res.created,
          restocked: res.restocked,
          failedItems: res.failedItems,
          duplicateErrors: res.duplicateErrors,
        });
        if (res.created > 0 || res.restocked > 0) {
          showToast(
            `Partial import: ${res.created} created, ${res.restocked} restocked, ${res.failedItems.length} failed. Succeeded rows are locked so retrying will only submit failed items.`,
            { type: 'info' }
          );
          router.refresh();
        } else {
          setErrorMsg(res.error || 'Import failed.');
        }
        return;
      }

      const summaryParts: string[] = [];
      if (res.created > 0) summaryParts.push(`${res.created} new product(s) created`);
      if (res.restocked > 0) summaryParts.push(`${res.restocked} existing product(s) restocked`);

      showToast(summaryParts.join(', ') || 'Invoice imported!', { type: 'success' });
      router.refresh();
      onImportComplete?.({ created: res.created, restocked: res.restocked });
      if (mode === 'modal') {
        onClose?.();
      } else {
        clearTrackedPreviews();
        setGroups([]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unexpected error during invoice import.');
    } finally {
      setImporting(false);
    }
  };

  const maxPdfMbLabel = (limits.maxPdfBytes / (1024 * 1024)).toFixed(0);

  return (
    <div className="space-y-5 min-w-0">
      {/* Upload Header Panel */}
      <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-gradient-to-br from-indigo-50/90 via-white to-amber-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-900 text-white">
                <ReceiptText className="h-3.5 w-3.5" />
                Smart Invoice Parser (Images &amp; Multi-Page PDF)
              </span>
              {aiStatus && (
                <span
                  className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                    aiStatus.configured
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {aiStatus.gemini && aiStatus.groq
                    ? 'Vision AI Ready (Gemini + Groq)'
                    : aiStatus.gemini
                      ? 'Vision AI Ready (Gemini)'
                      : aiStatus.groq
                        ? 'Vision AI Ready (Groq)'
                        : 'Local Text Mode (Configure Vision AI Key for Photos/PDF)'}
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-2">
              Upload Handwritten Bills, Printed GST Images, or Multi-Page PDFs
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              Each PDF page is rendered and parsed independently (up to {maxPdfMbLabel} MB &amp;{' '}
              {limits.maxPdfPages} pages). Rate/Amount stays purchase cost; Selling Price matches
              MRP only when MRP is present.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Parser Engine
            </label>
            <select
              value={providerPref}
              onChange={(e) => setProviderPref(e.target.value as ProviderPreference)}
              className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="auto">Auto (Gemini Vision first)</option>
              <option value="gemini">Gemini Vision (Recommended)</option>
              <option value="groq">Groq Vision (Qwen 3.8)</option>
            </select>
          </div>
        </div>

        {/* File Picker + Preview */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                className="flex-1 min-w-[155px] flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-white/80 dark:bg-slate-800/80 hover:border-indigo-500 text-xs sm:text-sm font-semibold text-indigo-900 dark:text-indigo-200 transition"
              >
                <FileText className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {selectedFile && isPdfFile(selectedFile) ? selectedFile.name : 'Choose PDF (Files)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-w-[155px] flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 hover:border-indigo-500 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition"
              >
                <Upload className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {selectedFile && !isPdfFile(selectedFile) ? selectedFile.name : 'Choose Photo'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition"
              >
                <Camera className="h-4 w-4" />
                Snap Photo
              </button>
            </div>

            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => {
                handleFilePicked(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                handleFilePicked(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                handleFilePicked(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowTextBox((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
              >
                <FileText className="h-3.5 w-3.5" />
                {showTextBox ? 'Hide raw invoice text input' : 'Or paste raw invoice text / notes'}
              </button>

              {selectedFile && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl('');
                    clearTrackedPreviews();
                    setGroups([]);
                  }}
                  className="text-xs text-red-600 dark:text-red-400 hover:underline font-medium"
                >
                  Clear file
                </button>
              )}
            </div>

            {showTextBox && (
              <textarea
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={
                  'Paste bill lines or OCR text, e.g.:\nPolo Acrylic Met.Gold 10ml MRP 25/- | 12 pcs | 15.43\nV-7 pen | 6 | 45 | 270\nW B Marker Green | 30 | 10 | 17.80'
                }
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={parsing || (!selectedFile && rawText.trim().length < 4)}
                onClick={handleParseInvoice}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white font-semibold text-sm shadow-sm transition"
              >
                {parsing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {renderingPdf
                      ? renderStatusText || 'Rendering PDF...'
                      : progressStats.total > 1
                        ? `Processing ${progressStats.processed} of ${progressStats.total} pages...`
                        : 'Reading Invoice...'}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Extract Products from {selectedFile && isPdfFile(selectedFile) ? 'PDF' : 'Invoice'}
                  </>
                )}
              </button>

              {groups.length > 1 && (
                <span className="text-xs font-semibold text-indigo-800 dark:text-indigo-200">
                  {progressStats.processed} of {progressStats.total} pages processed (
                  {progressStats.readyCount} ready
                  {progressStats.skippedCount > 0 ? `, ${progressStats.skippedCount} skipped` : ''}
                  {progressStats.failedCount > 0 ? `, ${progressStats.failedCount} failed` : ''})
                </span>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            {previewUrl ? (
              <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden group">
                <img
                  src={previewUrl}
                  alt="Uploaded invoice preview"
                  className="w-full h-44 object-contain cursor-zoom-in"
                  onClick={() => setZoomImageUrl(previewUrl)}
                />
                <button
                  type="button"
                  onClick={() => setZoomImageUrl(previewUrl)}
                  className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-xs font-medium"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  Zoom Bill
                </button>
              </div>
            ) : selectedFile && isPdfFile(selectedFile) ? (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white/80 dark:bg-slate-800/60 p-4 text-xs text-slate-700 dark:text-slate-200 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5 text-indigo-900 dark:text-indigo-200">
                  <Layers className="h-4 w-4" />
                  Multi-Page PDF Selected
                </p>
                <p>
                  File: <strong>{selectedFile.name}</strong> (
                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB)
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Each page is rendered cleanly in your browser (~220 DPI) and extracted separately
                  so invoices stay isolated per page.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-800/40 p-4 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  Supported Bill Formats:
                </p>
                <p>1. Multi-page PDFs (up to {maxPdfMbLabel} MB, {limits.maxPdfPages} pages - digital or scanned)</p>
                <p>2. Printed GST images (MRP in column or title like &quot;MRP 25/-&quot;)</p>
                <p>3. Handwritten counter bills &amp; challans</p>
              </div>
            )}
          </div>
        </div>

        {loadingResume && (
          <div className="mt-3 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs sm:text-sm text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            <span>Loading saved invoice session &amp; page images...</span>
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {pendingDuplicateConflicts.length > 0 && (
          <div className="mt-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border-2 border-red-300 dark:border-red-800 text-xs sm:text-sm text-red-900 dark:text-red-100 space-y-2">
            <p className="font-bold flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              Explicit Confirmation Required: Previously Imported Invoice(s) Detected
            </p>
            <ul className="list-disc pl-5 text-xs space-y-1">
              {pendingDuplicateConflicts.map((c) => (
                <li key={c.key}>
                  <strong>{c.supplierName || 'Supplier'}</strong> - Invoice{' '}
                  <span className="font-mono font-semibold">#{c.invoiceNumber}</span> (
                  {c.source === 'ims_receipt'
                    ? 'IMS Receipt'
                    : c.source === 'legacy_settings'
                      ? 'Previously Imported'
                      : 'Invoice History'}
                  {c.importedAt ? `, ${c.importedAt.slice(0, 10)}` : ''})
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={importing}
                onClick={() => {
                  const nextKeys = Array.from(
                    new Set([
                      ...confirmedDuplicateKeys,
                      ...pendingDuplicateConflicts.map((c) => c.key),
                    ])
                  );
                  setConfirmedDuplicateKeys(nextKeys);
                  handleImportConfirmed(nextKeys);
                }}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm disabled:opacity-50"
              >
                Confirm Re-import of Already Imported Invoice(s)
              </button>
              <button
                type="button"
                onClick={() => setPendingDuplicateConflicts([])}
                className="px-3 py-2 rounded-lg border border-red-300 dark:border-red-700 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-900/40"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {noticeMsg && !errorMsg && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{noticeMsg}</span>
          </div>
        )}

        {importFeedback && (
          <div className="mt-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs sm:text-sm text-amber-950 dark:text-amber-100 space-y-2">
            <p className="font-bold">
              Import Result: {importFeedback.created} created, {importFeedback.restocked} restocked,{' '}
              {importFeedback.failedItems.length} failed.
            </p>
            <p className="text-xs">
              Successfully imported items are now locked as <strong>Imported ✓</strong> so retrying
              only submits the failed items below:
            </p>
            <ul className="list-disc pl-5 text-xs space-y-0.5 text-red-800 dark:text-red-300">
              {importFeedback.failedItems.map((fi) => (
                <li key={fi.rowId}>
                  <strong>{fi.title}</strong>: {fi.error}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Global Review Toolbar */}
      {groups.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectAll(true)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Select All Pending
            </button>
            <button
              type="button"
              onClick={() => handleSelectAll(false)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Unselect All
            </button>
            <button
              type="button"
              onClick={handleSyncAllSellingPriceToMrp}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900/60 inline-flex items-center gap-1"
            >
              <RefreshCw className="h-3 w-3" />
              Set Selling Price = MRP
            </button>
            {groups.some((g) => (g.status === 'queued' || g.status === 'failed') && !groupHasImportedItems(g)) && !parsing && (
              <button
                type="button"
                onClick={handleParseAllPendingGroups}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Sparkles className="h-3 w-3" />
                Parse All Pending / Failed Pages
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Set all category:
            </span>
            <select
              value={defaultCategoryId}
              onChange={(e) => handleApplyCategoryToAll(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
            >
              <option value="">Keep per-row category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Grouped Invoice Cards (one card per invoice/page) */}
      {groups.map((group) => {
        const repeatWarn = repeatedInvoiceWarnings.get(group.groupId);
        const contCandidate = continuationCandidates.get(group.groupId);

        return (
          <div
            key={group.groupId}
            className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 overflow-hidden shadow-sm"
          >
            {/* Group Header */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {group.previewUrl && (
                  <button
                    type="button"
                    onClick={() => setZoomImageUrl(group.previewUrl!)}
                    className="relative h-14 w-12 rounded-lg border border-slate-300 dark:border-slate-600 bg-white overflow-hidden shrink-0 hover:ring-2 hover:ring-indigo-500"
                    title="Zoom page image"
                  >
                    <img
                      src={group.previewUrl}
                      alt={`Page ${group.pageNumber}`}
                      className="h-full w-full object-contain"
                    />
                  </button>
                )}

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                    <span className="px-2 py-0.5 rounded-md font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-900 dark:text-indigo-200 text-[11px]">
                      {group.mergedPages.length > 1
                        ? `Pages ${group.mergedPages.join(' + ')}`
                        : `Page ${group.pageNumber} of ${group.totalPages}`}
                    </span>
                    <span className="px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px]">
                      {group.status === 'ready'
                        ? `${group.invoice.invoiceType} bill`
                        : group.status}
                    </span>
                    {group.invoice.supplierName && (
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {group.invoice.supplierName}
                      </span>
                    )}
                    {group.invoice.invoiceNumber && (
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                        Inv #{group.invoice.invoiceNumber}
                      </span>
                    )}
                    {group.invoice.invoiceDate && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        ({group.invoice.invoiceDate})
                      </span>
                    )}
                    {group.invoice.invoiceTotal !== null && (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 text-xs">
                        Total: Rs {group.invoice.invoiceTotal.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Source: {group.sourceFileName}</span>
                    {group.providerUsed && <span>- Parsed via {group.providerUsed}</span>}
                    {group.rotationDeg !== 0 && <span>- Rotated {group.rotationDeg}&deg;</span>}
                  </div>
                </div>
              </div>

              {/* Group-level actions: Rotate, Retry, Parse anyway, Add Row (disabled if any item imported) */}
              <div className="flex flex-wrap items-center gap-2">
                {!groupHasImportedItems(group) && (group.imageBlob || group.previewUrl) && (
                  <button
                    type="button"
                    disabled={group.status === 'parsing'}
                    onClick={() => handleRotateAndReparseGroup(group)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Rotate &amp; Re-parse
                  </button>
                )}

                {!groupHasImportedItems(group) && group.status === 'skipped' && (group.imageBlob || group.documentId) && (
                  <button
                    type="button"
                    onClick={() => handleForceParseSkippedGroup(group)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Parse anyway
                  </button>
                )}

                {!groupHasImportedItems(group) && (group.status === 'failed' || (group.status === 'queued' && !parsing)) && (group.imageBlob || group.documentId) && (
                  <button
                    type="button"
                    onClick={() =>
                      parseSingleGroup(
                        group,
                        group.invoice.sourceType === 'pdf_page' ? 'pdf_page' : 'image'
                      )
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-xs font-semibold ${
                      group.status === 'failed'
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-indigo-700 hover:bg-indigo-800'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {group.status === 'failed' ? 'Retry Page' : 'Parse Page'}
                  </button>
                )}

                {groupHasImportedItems(group) && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Has Imported Items (Re-parse / Merge Locked)
                  </span>
                )}

                {group.status === 'ready' && (
                  <button
                    type="button"
                    onClick={() => handleAddBlankRowToGroup(group.groupId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-dashed border-slate-400 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <PackagePlus className="h-3.5 w-3.5" />
                    Add Row
                  </button>
                )}
              </div>
            </div>

            {/* Status / Warnings inside group */}
            <div className="px-4 pt-3 space-y-2">
              {group.status === 'queued' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 pb-3">
                  {parsing
                    ? 'Queued for extraction...'
                    : 'Pending extraction (saved page image ready - click Parse Page to extract).'}
                </p>
              )}

              {group.status === 'parsing' && (
                <div className="flex items-center gap-2 text-xs text-indigo-700 dark:text-indigo-300 pb-3 font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Extracting invoice products from Page {group.pageNumber}...
                </div>
              )}

              {group.status === 'skipped' && (
                <div className="mb-3 p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Skipped:</strong> {group.skipReason || 'Blank or non-invoice page'}
                  </span>
                </div>
              )}

              {group.status === 'failed' && (
                <div className="mb-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  <strong>Page {group.pageNumber} failed:</strong> {group.errorMessage}
                </div>
              )}

              {repeatWarn && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {repeatWarn.message}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSkipGroupItems(group.groupId)}
                    className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold text-xs"
                  >
                    Skip Repeated Invoice
                  </button>
                </div>
              )}

              {contCandidate && (
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    <strong>Possible Continuation:</strong> {contCandidate.reason}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const gIdx = groups.findIndex((x) => x.groupId === group.groupId);
                      const prevGroup = gIdx > 0 ? groups[gIdx - 1] : undefined;
                      if (prevGroup?.documentId && group.documentId) {
                        try {
                          const mRes = await fetch('/api/admin/invoices/merge', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              primaryDocumentId: prevGroup.documentId,
                              targetDocumentId: group.documentId,
                            }),
                          });
                          if (!mRes.ok) {
                            const errBody = await mRes.json().catch(() => ({}));
                            setErrorMsg(errBody?.error || 'Could not merge invoice pages.');
                            return;
                          }
                        } catch {
                          // Fall back to local state merge if offline
                        }
                      }
                      setGroups((prev) => mergeInvoiceGroupIntoPrevious(prev, group.groupId));
                      showToast(`Merged Page ${group.pageNumber} into previous invoice.`, {
                        type: 'info',
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-semibold text-xs"
                  >
                    Merge with Previous Invoice
                  </button>
                </div>
              )}

              {group.invoice.warnings.length > 0 && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Invoice Warnings &amp; Handwritten Notes:
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {group.invoice.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Editable Table for Group Items */}
            {group.status === 'ready' && (
              <div className="overflow-x-auto mt-2">
                {group.items.length === 0 ? (
                  <p className="px-4 pb-4 text-xs text-slate-500 dark:text-slate-400">
                    No product lines extracted on this page. Use &quot;Rotate &amp; Re-parse&quot;
                    if sideways, or &quot;Add Row&quot; to enter manually.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse min-w-[820px] text-slate-900 dark:text-slate-100">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 border-y border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="p-3 w-10">Use</th>
                        <th className="p-3 min-w-[230px]">Product Title &amp; Details</th>
                        <th className="p-3 w-44">Category &amp; Subcat</th>
                        <th className="p-3 w-28">MRP (Rs)</th>
                        <th className="p-3 w-32">Selling Price (Rs)</th>
                        <th className="p-3 w-24">Stock Qty</th>
                        <th className="p-3 w-48">Action / Match</th>
                        <th className="p-3 w-12"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {group.items.map((row) => {
                        const isExpanded = Boolean(expandedRowIds[row.tempId]);
                        const suggestedSubs = getSuggestedSubcategories(row.category_name);
                        const crossDup = crossInvoiceDuplicates.get(row.tempId);

                        return (
                          <tr
                            key={row.tempId}
                            className={`align-top transition ${
                              row.imported
                                ? 'bg-emerald-50/50 dark:bg-emerald-950/20 opacity-75'
                                : !row.selected
                                  ? 'opacity-55 bg-slate-50/50 dark:bg-slate-900/40'
                                  : row.importError
                                    ? 'bg-red-50/60 dark:bg-red-950/20'
                                    : row.needsReview
                                      ? 'bg-amber-50/40 dark:bg-amber-950/15'
                                      : ''
                            }`}
                          >
                            <td className="p-3 pt-4">
                              <input
                                type="checkbox"
                                disabled={Boolean(row.imported)}
                                checked={row.selected}
                                onChange={(e) =>
                                  updateRow(group.groupId, row.tempId, {
                                    selected: e.target.checked,
                                    action:
                                      e.target.checked && row.action === 'skip'
                                        ? row.matchedProductId
                                          ? 'restock'
                                          : 'create'
                                        : row.action,
                                  })
                                }
                                className="h-4 w-4 rounded accent-indigo-900"
                              />
                              <div className="text-[10px] text-slate-400 mt-1">
                                #{row.lineNumber}
                              </div>
                            </td>

                            <td className="p-3 space-y-1.5">
                              <input
                                type="text"
                                disabled={Boolean(row.imported)}
                                value={row.title}
                                onChange={(e) =>
                                  updateRow(group.groupId, row.tempId, { title: e.target.value })
                                }
                                placeholder="Clean product title"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs sm:text-sm font-medium disabled:opacity-70"
                              />
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {row.imported && (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 font-bold">
                                    Imported ✓
                                  </span>
                                )}
                                {row.importError && (
                                  <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 font-semibold">
                                    Error: {row.importError}
                                  </span>
                                )}
                                {row.mrpSource === 'title' && (
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 font-medium">
                                    MRP extracted from title
                                  </span>
                                )}
                                {row.needsReview && !row.imported && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 font-medium">
                                    {row.reviewReason || 'Check values'}
                                  </span>
                                )}
                                {row.purchaseRate !== null && (
                                  <span className="text-slate-500 dark:text-slate-400">
                                    Bill Rate: Rs {row.purchaseRate}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedRowIds((prev) => ({
                                      ...prev,
                                      [row.tempId]: !isExpanded,
                                    }))
                                  }
                                  className="inline-flex items-center gap-0.5 text-indigo-700 dark:text-indigo-300 font-semibold hover:underline"
                                >
                                  {isExpanded ? (
                                    <>
                                      Less fields <ChevronUp className="h-3 w-3" />
                                    </>
                                  ) : (
                                    <>
                                      SKU / Book / Meta <ChevronDown className="h-3 w-3" />
                                    </>
                                  )}
                                </button>
                                {onFillSingleProduct && !row.imported && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onFillSingleProduct({
                                        title: row.title,
                                        description: row.description,
                                        price: row.price,
                                        mrp: row.mrp ?? undefined,
                                        stock: row.stock,
                                        category_id: row.category_id,
                                        category_name: row.category_name,
                                        subcategory: row.subcategory || undefined,
                                        brand: row.brand || undefined,
                                        publication: row.publication || undefined,
                                        author: row.author || undefined,
                                        isbn: row.isbn || undefined,
                                        sku: row.sku || undefined,
                                        pack_size: row.pack_size || undefined,
                                        subject: row.subject || undefined,
                                        language: row.language || undefined,
                                        assistantReply: `Loaded "${row.title}" from Page ${group.pageNumber}`,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                                  >
                                    Fill Form <ArrowRight className="h-3 w-3" />
                                  </button>
                                )}
                              </div>

                              {/* Cross-invoice duplicate resolution strip */}
                              {crossDup && !row.imported && (
                                <div className="p-2 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-300 dark:border-orange-800 text-[11px] text-orange-950 dark:text-orange-200 flex flex-wrap items-center gap-2">
                                  <span>
                                    Also on <strong>Page {crossDup.primaryPageNumber}</strong> (
                                    {crossDup.primaryTitle})
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGroups((prev) =>
                                        combineCrossInvoiceProductQuantity(
                                          prev,
                                          row.tempId,
                                          crossDup.primaryRowId
                                        )
                                      );
                                      showToast(
                                        `Combined +${row.stock} qty into Page ${crossDup.primaryPageNumber} row.`,
                                        { type: 'success' }
                                      );
                                    }}
                                    className="px-2 py-0.5 rounded bg-orange-600 hover:bg-orange-700 text-white font-semibold"
                                  >
                                    Combine +{row.stock} into Page {crossDup.primaryPageNumber}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRow(group.groupId, row.tempId, {
                                        action: 'skip',
                                        selected: false,
                                      })
                                    }
                                    className="px-2 py-0.5 rounded border border-orange-400 text-orange-900 dark:text-orange-100 font-semibold hover:bg-orange-100 dark:hover:bg-orange-900/40"
                                  >
                                    Skip This Copy
                                  </button>
                                </div>
                              )}

                              {isExpanded && (
                                <div className="mt-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-2 text-xs">
                                  <div className="col-span-2">
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      Description
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={row.description}
                                      onChange={(e) =>
                                        updateRow(group.groupId, row.tempId, {
                                          description: e.target.value,
                                        })
                                      }
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      SKU
                                    </label>
                                    <div className="flex gap-1">
                                      <input
                                        type="text"
                                        value={row.sku || ''}
                                        onChange={(e) =>
                                          updateRow(group.groupId, row.tempId, {
                                            sku: e.target.value,
                                          })
                                        }
                                        className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateRow(group.groupId, row.tempId, {
                                            sku: generateProductSku(row.title, row.category_name),
                                          })
                                        }
                                        className="px-1.5 py-1 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 text-[10px] font-semibold hover:bg-slate-300 dark:hover:bg-slate-600"
                                      >
                                        Auto
                                      </button>
                                    </div>
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      Brand
                                    </label>
                                    <input
                                      type="text"
                                      value={row.brand || ''}
                                      onChange={(e) =>
                                        updateRow(group.groupId, row.tempId, {
                                          brand: e.target.value,
                                        })
                                      }
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      Publication (Books)
                                    </label>
                                    <input
                                      type="text"
                                      value={row.publication || ''}
                                      onChange={(e) =>
                                        updateRow(group.groupId, row.tempId, {
                                          publication: e.target.value,
                                        })
                                      }
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      Author / ISBN
                                    </label>
                                    <input
                                      type="text"
                                      placeholder="Author or ISBN"
                                      value={row.author || row.isbn || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (/^[0-9-]{9,}$/.test(val.trim())) {
                                          updateRow(group.groupId, row.tempId, { isbn: val });
                                        } else {
                                          updateRow(group.groupId, row.tempId, { author: val });
                                        }
                                      }}
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      Pack Size / Volume
                                    </label>
                                    <input
                                      type="text"
                                      value={row.pack_size || ''}
                                      onChange={(e) =>
                                        updateRow(group.groupId, row.tempId, {
                                          pack_size: e.target.value,
                                        })
                                      }
                                      placeholder="e.g. 15ml, Pack of 10"
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      Source / Bill Note
                                    </label>
                                    <input
                                      type="text"
                                      value={row.notes || row.hsn || ''}
                                      onChange={(e) =>
                                        updateRow(group.groupId, row.tempId, {
                                          notes: e.target.value,
                                        })
                                      }
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                  </div>
                                </div>
                              )}
                            </td>

                            <td className="p-3 space-y-1.5">
                              <select
                                disabled={Boolean(row.imported)}
                                value={row.category_id}
                                onChange={(e) =>
                                  updateRow(group.groupId, row.tempId, {
                                    category_id: e.target.value,
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs disabled:opacity-70"
                              >
                                <option value="">Select Category</option>
                                {categories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                disabled={Boolean(row.imported)}
                                list={`inv-subcat-${row.tempId}`}
                                value={row.subcategory || ''}
                                onChange={(e) =>
                                  updateRow(group.groupId, row.tempId, {
                                    subcategory: e.target.value,
                                  })
                                }
                                placeholder="Subcategory"
                                className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs disabled:opacity-70"
                              />
                              <datalist id={`inv-subcat-${row.tempId}`}>
                                {suggestedSubs.map((sub) => (
                                  <option key={sub} value={sub} />
                                ))}
                              </datalist>
                            </td>

                            <td className="p-3">
                              <input
                                type="number"
                                disabled={Boolean(row.imported)}
                                step="0.01"
                                min="0"
                                value={row.mrp ?? ''}
                                placeholder="MRP"
                                onChange={(e) => {
                                  const val = e.target.value.trim();
                                  const nextMrp = val === '' ? null : Number(val);
                                  const patch: Partial<ParsedInvoiceItem> = { mrp: nextMrp };
                                  if (
                                    nextMrp !== null &&
                                    Number.isFinite(nextMrp) &&
                                    nextMrp > 0 &&
                                    (row.price === 0 ||
                                      row.price === row.mrp ||
                                      row.mrpSource === 'missing')
                                  ) {
                                    patch.price = nextMrp;
                                    patch.mrpSource = 'column';
                                    if (row.action !== 'skip') {
                                      patch.selected = true;
                                    }
                                  }
                                  updateRow(group.groupId, row.tempId, patch);
                                }}
                                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs sm:text-sm disabled:opacity-70 ${
                                  row.mrp === null
                                    ? 'border-amber-400 dark:border-amber-600 bg-amber-50/70 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100'
                                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                                }`}
                              />
                            </td>

                            <td className="p-3">
                              <input
                                type="number"
                                disabled={Boolean(row.imported)}
                                step="0.01"
                                min="0"
                                value={row.price > 0 ? row.price : ''}
                                placeholder={
                                  row.action === 'restock' ? 'Keep existing' : 'Enter price'
                                }
                                onChange={(e) => {
                                  const val = e.target.value.trim();
                                  const nextPrice = val === '' ? 0 : Number(val) || 0;
                                  const patch: Partial<ParsedInvoiceItem> = { price: nextPrice };
                                  if (nextPrice > 0 && row.action !== 'skip') {
                                    patch.selected = true;
                                  }
                                  updateRow(group.groupId, row.tempId, patch);
                                }}
                                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs sm:text-sm font-semibold disabled:opacity-70 ${
                                  row.price <= 0 && row.action === 'create'
                                    ? 'border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-100'
                                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                                }`}
                              />
                              {row.mrp !== null && row.mrp > 0 && row.price === row.mrp && (
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block mt-0.5">
                                  Same as MRP
                                </span>
                              )}
                            </td>

                            <td className="p-3">
                              <input
                                type="number"
                                disabled={Boolean(row.imported)}
                                min="0"
                                value={row.stock}
                                onChange={(e) =>
                                  updateRow(group.groupId, row.tempId, {
                                    stock: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs sm:text-sm font-semibold disabled:opacity-70"
                              />
                              {row.freeQuantity > 0 && (
                                <span className="text-[10px] text-indigo-600 dark:text-indigo-300 block mt-0.5">
                                  Incl. {row.freeQuantity} free
                                </span>
                              )}
                            </td>

                            <td className="p-3 space-y-1">
                              <select
                                disabled={Boolean(row.imported)}
                                value={row.action}
                                onChange={(e) => {
                                  const action = e.target.value as InvoiceImportAction;
                                  updateRow(group.groupId, row.tempId, {
                                    action,
                                    selected: action !== 'skip',
                                  });
                                }}
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-medium disabled:opacity-70"
                              >
                                {row.matchedProductId && (
                                  <option value="restock">
                                    Restock Existing (+{row.stock})
                                  </option>
                                )}
                                <option value="create">Create New Product</option>
                                <option value="skip">Skip Line</option>
                              </select>

                              {row.matchedProductId && (
                                <p className="text-[10px] text-emerald-700 dark:text-emerald-400 leading-tight">
                                  Matches &quot;{row.matchedProductTitle}&quot; (curr stock:{' '}
                                  {row.matchedProductStock ?? 0})
                                </p>
                              )}
                            </td>

                            <td className="p-3 pt-4 text-right">
                              {!row.imported && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRow(group.groupId, row.tempId)}
                                  title="Remove row"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Sticky Import Footer */}
      {groups.some((g) => g.items.length > 0) && (
        <div className="rounded-2xl p-4 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              {summary.selectedCreate.length} new to create
            </span>
            {summary.selectedRestock.length > 0 && (
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                + {summary.selectedRestock.length} existing to restock
              </span>
            )}
            <span className="text-slate-500 dark:text-slate-400">
              Total Stock Adding: {summary.totalUnits} pcs
            </span>
            {summary.importedCount > 0 && (
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                ({summary.importedCount} locked/imported)
              </span>
            )}
            {summary.flagged.length > 0 && (
              <span className="text-amber-700 dark:text-amber-300 font-medium">
                ({summary.flagged.length} pending row(s) flagged)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {mode === 'modal' && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-white dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={
                importing ||
                (summary.selectedCreate.length === 0 && summary.selectedRestock.length === 0)
              }
              onClick={() => handleImportConfirmed()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm shadow-sm transition"
            >
              {importing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Importing Products...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  {importFeedback?.failedItems?.length
                    ? `Retry ${summary.selectedCreate.length + summary.selectedRestock.length} Item(s)`
                    : `Import ${summary.selectedCreate.length + summary.selectedRestock.length} Selected Item(s)`}
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Zoom Modal for any bill page */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomImageUrl('')}
        >
          <div
            className="relative max-w-5xl max-h-[90vh] w-full flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomImageUrl('')}
              className="self-end mb-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-slate-900 font-semibold text-xs"
            >
              <X className="h-4 w-4" />
              Close Zoom
            </button>
            <img
              src={zoomImageUrl}
              alt="Zoomed invoice"
              className="max-h-[82vh] w-auto object-contain rounded-xl shadow-2xl bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
