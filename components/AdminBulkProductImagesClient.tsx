'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Images,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { AdminCatalogImageProduct } from '@/lib/actions/productImages';
import { processProductImageInBrowser } from '@/lib/utils/productImageProcessor';
import {
  CatalogImageMatchTarget,
  ExtractedPhotoClues,
  matchProductByFilenameOrSku,
} from '@/lib/utils/productImageMatching';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';

type MatchSource = 'sku' | 'filename' | 'ai' | 'manual' | 'unmatched';
type UploadState = 'idle' | 'uploading' | 'done' | 'failed';

type QueuedPhotoItem = {
  queueId: string;
  originalFileName: string;
  processedFile: File;
  previewUrl: string;
  mimeType: string;
  bytes: number;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  isLowResolution: boolean;
  lowResolutionWarning: string | null;
  matchThumbnailBase64: string;
  matchThumbnailMimeType: 'image/jpeg';
  selectedProductId: string;
  matchSource: MatchSource;
  matchConfidence: 'high' | 'medium' | 'low';
  matchReason: string;
  shortlistedIds: string[];
  ocrClues?: ExtractedPhotoClues | null;
  confirmed: boolean;
  mode: 'append' | 'replace';
  replaceConfirmed: boolean;
  productSearchQuery: string;
  aiMatching: boolean;
  aiError?: string;
  uploadState: UploadState;
  uploadError?: string;
  uploadedUrl?: string;
};

type Props = {
  initialProducts: AdminCatalogImageProduct[];
};

function formatFileKb(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AdminBulkProductImagesClient({ initialProducts }: Props) {
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();
  const [catalog, setCatalog] = useState<AdminCatalogImageProduct[]>(initialProducts);
  const [catalogTab, setCatalogTab] = useState<'missing' | 'all'>('missing');
  const [catalogSearch, setCatalogSearch] = useState('');

  const [queue, setQueue] = useState<QueuedPhotoItem[]>([]);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [rejectedNotices, setRejectedNotices] = useState<string[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // AI pause/resume + rate limit countdown state
  const [aiRunning, setAiRunning] = useState(false);
  const [aiPaused, setAiPaused] = useState(false);
  const [aiStatusBanner, setAiStatusBanner] = useState<string | null>(null);
  const [aiCooldownSeconds, setAiCooldownSeconds] = useState(0);
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(null);

  // Sequential upload progress state
  const [uploadingQueue, setUploadingQueue] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  const aiCancelRequestedRef = useRef(false);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trackedUrls = previewUrlsRef.current;
    return () => {
      trackedUrls.forEach((url) => URL.revokeObjectURL(url));
      trackedUrls.clear();
    };
  }, []);

  useEffect(() => {
    if (aiCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setAiCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [aiCooldownSeconds]);

  const bulkImagesBridgeRef = useRef({
    catalog,
    catalogTab,
    catalogSearch,
    queue,
  });
  bulkImagesBridgeRef.current = { catalog, catalogTab, catalogSearch, queue };

  useEffect(() => {
    if (!harness) return;
    harness.registerAdminPageBridge({
      routeKey: 'products_images',
      pageTitle: 'Bulk Product Images',
      getSnapshot: () => {
        const s = bulkImagesBridgeRef.current;
        const missingCount = s.catalog.filter(
          (p) => !Array.isArray(p.images) || p.images.length === 0
        ).length;
        return {
          totalProducts: s.catalog.length,
          missingImagesCount: missingCount,
          catalogTab: s.catalogTab,
          catalogSearch: s.catalogSearch,
          queuedPhotosCount: s.queue.length,
          confirmedQueueCount: s.queue.filter((q) => q.confirmed).length,
        };
      },
      applyFilters: (params) => {
        const applied: string[] = [];
        if (params.reset) {
          setCatalogTab('missing');
          setCatalogSearch('');
          return { applied: ['reset'], summary: 'Reset bulk image catalog filters.' };
        }
        const tabRaw = String(params.tab || params.quickFilter || '').trim().toLowerCase();
        if (tabRaw === 'missing' || tabRaw === 'missing_image') {
          setCatalogTab('missing');
          applied.push('tab=missing');
        } else if (tabRaw === 'all') {
          setCatalogTab('all');
          applied.push('tab=all');
        }
        if (typeof params.query === 'string') {
          setCatalogSearch(params.query.trim());
          applied.push(`search="${params.query.trim()}"`);
        }
        return {
          applied,
          summary:
            applied.length > 0 ? `Applied ${applied.join(', ')}` : 'No matching filter applied.',
        };
      },
    });
    return () => harness.registerAdminPageBridge(null);
  }, [harness]);

  const productById = useMemo(() => {
    const map = new Map<string, AdminCatalogImageProduct>();
    for (const p of catalog) map.set(p.id, p);
    return map;
  }, [catalog]);

  const matchTargets = useMemo<CatalogImageMatchTarget[]>(
    () =>
      catalog.map((p) => ({
        id: p.id,
        title: p.title,
        sku: p.sku,
        isbn: p.isbn,
        brand: p.brand,
        pack_size: p.pack_size,
        categoryName: p.categoryName,
        imagesCount: p.images.length,
      })),
    [catalog]
  );

  const missingImageProducts = useMemo(
    () => catalog.filter((p) => p.images.length === 0),
    [catalog]
  );

  const filteredCatalogList = useMemo(() => {
    const base = catalogTab === 'missing' ? missingImageProducts : catalog;
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((p) => {
      const haystack = [p.title, p.sku, p.brand, p.pack_size, p.categoryName, p.isbn]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [catalogTab, catalog, missingImageProducts, catalogSearch]);

  const unmatchedQueueItems = useMemo(
    () => queue.filter((item) => !item.selectedProductId && item.uploadState !== 'done'),
    [queue]
  );

  const confirmedReadyItems = useMemo(
    () =>
      queue.filter(
        (item) =>
          item.confirmed &&
          Boolean(item.selectedProductId) &&
          item.uploadState !== 'done'
      ),
    [queue]
  );

  const handleFilesSelected = async (rawFiles: FileList | File[]) => {
    const fileArray = Array.from(rawFiles || []);
    if (fileArray.length === 0) return;

    setProcessingFiles(true);
    const errors: string[] = [];
    const addedItems: QueuedPhotoItem[] = [];

    for (const rawFile of fileArray) {
      try {
        const processed = await processProductImageInBrowser(rawFile);
        previewUrlsRef.current.add(processed.previewUrl);

        const deterministic = matchProductByFilenameOrSku(rawFile.name, matchTargets);
        const targetProductId = deterministic?.productId || '';

        addedItems.push({
          queueId: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          originalFileName: rawFile.name,
          processedFile: processed.file,
          previewUrl: processed.previewUrl,
          mimeType: processed.mimeType,
          bytes: processed.bytes,
          originalWidth: processed.originalWidth,
          originalHeight: processed.originalHeight,
          outputWidth: processed.outputWidth,
          outputHeight: processed.outputHeight,
          isLowResolution: processed.isLowResolution,
          lowResolutionWarning: processed.lowResolutionWarning,
          matchThumbnailBase64: processed.matchThumbnailBase64,
          matchThumbnailMimeType: processed.matchThumbnailMimeType,
          selectedProductId: targetProductId,
          matchSource: deterministic ? deterministic.source : 'unmatched',
          matchConfidence: deterministic ? deterministic.confidence : 'low',
          matchReason: deterministic
            ? deterministic.reason
            : 'No SKU or filename match — use AI Match or select manually.',
          shortlistedIds: [],
          ocrClues: null,
          confirmed: false, // Admin must explicitly confirm every match
          mode: 'append',
          replaceConfirmed: false,
          productSearchQuery: '',
          aiMatching: false,
          uploadState: 'idle',
        });
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : `"${rawFile.name}" could not be processed.`;
        errors.push(msg);
      }
    }

    if (errors.length > 0) {
      setRejectedNotices((prev) => Array.from(new Set([...prev, ...errors])));
    }

    if (addedItems.length > 0) {
      setQueue((prev) => [...prev, ...addedItems]);
      setActiveQueueId((prev) => prev || addedItems[0].queueId);
      const skuCount = addedItems.filter((i) => i.matchSource !== 'unmatched').length;
      showToast(
        `Prepared ${addedItems.length} photo(s) (${skuCount} auto-matched by SKU/filename).`,
        { type: 'success' }
      );
    }

    setProcessingFiles(false);
  };

  const updateQueueItem = (queueId: string, patch: Partial<QueuedPhotoItem>) => {
    setQueue((prev) =>
      prev.map((item) => (item.queueId === queueId ? { ...item, ...patch } : item))
    );
  };

  const removeQueueItem = (queueId: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.queueId === queueId);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((i) => i.queueId !== queueId);
    });
    if (activeQueueId === queueId) {
      setActiveQueueId(null);
    }
  };

  const runAiMatchSingleOrBatch = async (onlyQueueId?: string) => {
    const targets = onlyQueueId
      ? queue.filter((i) => i.queueId === onlyQueueId && i.uploadState !== 'done')
      : queue.filter((i) => !i.selectedProductId && i.uploadState !== 'done');

    if (targets.length === 0) {
      showToast('No unmatched photos pending AI matching.', { type: 'info' });
      return;
    }

    aiCancelRequestedRef.current = false;
    setAiRunning(true);
    setAiPaused(false);
    setAiStatusBanner(null);
    setAiCooldownSeconds(0);
    setAiProgress({ done: 0, total: targets.length });

    let completed = 0;

    for (const item of targets) {
      if (aiCancelRequestedRef.current) {
        setAiPaused(true);
        setAiStatusBanner(
          'AI matching paused. You can resume anytime or pick products manually below.'
        );
        break;
      }

      updateQueueItem(item.queueId, { aiMatching: true, aiError: undefined });

      try {
        const res = await fetch('/api/admin/products/match-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: item.matchThumbnailBase64,
            mimeType: item.matchThumbnailMimeType,
            fileName: item.originalFileName,
            onlyMissingImages: true,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          matchedProductId?: string | null;
          confidence?: 'high' | 'medium' | 'low';
          reason?: string;
          clues?: ExtractedPhotoClues | null;
          shortlisted?: Array<{ id: string }>;
          rateLimited?: boolean;
          retryAfterSeconds?: number;
          error?: string;
        };

        if (res.status === 429 || payload.rateLimited) {
          const waitSec = payload.retryAfterSeconds ?? 25;
          updateQueueItem(item.queueId, {
            aiMatching: false,
            ocrClues: payload.clues || item.ocrClues,
            aiError:
              payload.error ||
              `Rate limit reached. Paused for ~${waitSec}s — resume or select manually.`,
          });
          setAiPaused(true);
          setAiCooldownSeconds(waitSec);
          setAiStatusBanner(
            `AI rate limit reached. Paused automatically (suggested wait: ${waitSec}s). Manual matching remains active.`
          );
          break;
        }

        if (!res.ok) {
          throw new Error(payload.error || `AI match failed (${res.status})`);
        }

        const matchedId = payload.matchedProductId || '';
        const shortlistIds = Array.isArray(payload.shortlisted)
          ? payload.shortlisted.map((s) => s.id)
          : [];

        updateQueueItem(item.queueId, {
          aiMatching: false,
          selectedProductId: matchedId || item.selectedProductId,
          matchSource: matchedId ? 'ai' : item.matchSource,
          matchConfidence: payload.confidence || 'low',
          matchReason:
            payload.reason ||
            (matchedId
              ? 'Matched from photo text & shortlisted candidates.'
              : 'Could not confidently match — pick manually from shortlist or catalog.'),
          shortlistedIds: shortlistIds,
          ocrClues: payload.clues || null,
          aiError: undefined,
        });
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : 'Vision AI request failed.';
        updateQueueItem(item.queueId, {
          aiMatching: false,
          aiError: errMsg,
        });
      }

      completed += 1;
      setAiProgress({ done: completed, total: targets.length });

      if (completed < targets.length && !aiCancelRequestedRef.current) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }

    setAiRunning(false);
  };

  const handlePauseAi = () => {
    aiCancelRequestedRef.current = true;
  };

  const confirmAllMatched = () => {
    let newlyConfirmed = 0;
    setQueue((prev) =>
      prev.map((item) => {
        if (item.selectedProductId && !item.confirmed && item.uploadState !== 'done') {
          newlyConfirmed += 1;
          return { ...item, confirmed: true };
        }
        return item;
      })
    );
    showToast(
      newlyConfirmed > 0
        ? `Confirmed ${newlyConfirmed} matched photo(s) for upload.`
        : 'All matched photos are already confirmed.',
      { type: 'info' }
    );
  };

  const uploadSingleQueueItem = async (item: QueuedPhotoItem): Promise<boolean> => {
    if (!item.selectedProductId) return false;
    const targetProduct = productById.get(item.selectedProductId);
    const targetHasImages = (targetProduct?.images?.length || 0) > 0;

    if (item.mode === 'replace' && targetHasImages && !item.replaceConfirmed) {
      updateQueueItem(item.queueId, {
        uploadState: 'failed',
        uploadError: 'Tick confirmation before replacing existing product images.',
      });
      return false;
    }

    updateQueueItem(item.queueId, { uploadState: 'uploading', uploadError: undefined });

    try {
      const formData = new FormData();
      formData.append('file', item.processedFile);
      formData.append('productId', item.selectedProductId);
      formData.append('mode', item.mode);
      formData.append(
        'confirmReplace',
        item.mode === 'replace' && item.replaceConfirmed ? 'true' : 'false'
      );

      const res = await fetch('/api/admin/products/upload-image', {
        method: 'POST',
        body: formData,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        publicUrl?: string;
        images?: string[];
        error?: string;
      };

      if (!res.ok || !payload.success || !payload.publicUrl) {
        throw new Error(payload.error || `Upload failed (${res.status})`);
      }

      updateQueueItem(item.queueId, {
        uploadState: 'done',
        uploadError: undefined,
        uploadedUrl: payload.publicUrl,
      });

      setCatalog((prev) =>
        prev.map((prod) => {
          if (prod.id !== item.selectedProductId) return prod;
          const nextImages = Array.isArray(payload.images)
            ? payload.images
            : item.mode === 'replace'
              ? [payload.publicUrl!]
              : [...prod.images.filter((u) => u !== payload.publicUrl), payload.publicUrl!];
          return { ...prod, images: nextImages };
        })
      );

      return true;
    } catch (err: unknown) {
      updateQueueItem(item.queueId, {
        uploadState: 'failed',
        uploadError: err instanceof Error ? err.message : 'Upload failed.',
      });
      return false;
    }
  };

  const handleUploadConfirmed = async () => {
    const itemsToUpload = queue.filter(
      (item) =>
        item.confirmed &&
        Boolean(item.selectedProductId) &&
        item.uploadState !== 'done'
    );
    if (itemsToUpload.length === 0) {
      showToast('Confirm at least one matched photo first.', { type: 'error' });
      return;
    }

    const replaceItemsCount = itemsToUpload.filter((item) => {
      const target = productById.get(item.selectedProductId);
      return item.mode === 'replace' && (target?.images?.length || 0) > 0;
    }).length;

    if (
      replaceItemsCount > 0 &&
      !window.confirm(
        `${replaceItemsCount} item(s) are set to REPLACE existing images instead of appending. Continue?`
      )
    ) {
      return;
    }

    setUploadingQueue(true);
    setUploadProgress({ done: 0, total: itemsToUpload.length });

    let succeeded = 0;
    let processed = 0;

    for (const item of itemsToUpload) {
      const ok = await uploadSingleQueueItem(item);
      if (ok) succeeded += 1;
      processed += 1;
      setUploadProgress({ done: processed, total: itemsToUpload.length });
    }

    setUploadingQueue(false);
    const failed = processed - succeeded;
    if (failed === 0) {
      showToast(`Uploaded ${succeeded} product photo(s) cleanly!`, { type: 'success' });
    } else {
      showToast(
        `Uploaded ${succeeded} photo(s); ${failed} failed. Use Retry on failed cards.`,
        { type: 'error' }
      );
    }
  };

  const assignProductFromSidebar = (productId: string) => {
    const targetItem =
      queue.find((i) => i.queueId === activeQueueId && i.uploadState !== 'done') ||
      queue.find((i) => !i.selectedProductId && i.uploadState !== 'done');
    if (!targetItem) {
      showToast('Drop photos into the queue first, then click a product to assign.', {
        type: 'info',
      });
      return;
    }
    const targetProd = productById.get(productId);
    updateQueueItem(targetItem.queueId, {
      selectedProductId: productId,
      matchSource: 'manual',
      matchConfidence: 'high',
      matchReason: `Assigned manually to "${targetProd?.title || 'Product'}"`,
      confirmed: true,
    });
    showToast(`Assigned "${targetItem.originalFileName}" -> ${targetProd?.title || 'Product'}`, {
      type: 'success',
    });
  };

  const buildSelectOptionsForItem = (item: QueuedPhotoItem) => {
    const q = item.productSearchQuery.trim().toLowerCase();
    const shortlistSet = new Set(item.shortlistedIds);
    const matching = catalog.filter((p) => {
      if (!q) return true;
      const text = [p.title, p.sku, p.brand, p.pack_size, p.isbn]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });

    const shortlisted = matching.filter((p) => shortlistSet.has(p.id));
    const missing = matching.filter((p) => !shortlistSet.has(p.id) && p.images.length === 0);
    const withImages = matching.filter((p) => !shortlistSet.has(p.id) && p.images.length > 0);

    return { shortlisted, missing, withImages };
  };

  const uploadedCount = queue.filter((i) => i.uploadState === 'done').length;

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/products"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-200 mb-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Products
          </Link>
          <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
            <Images className="h-7 w-7 text-indigo-700 dark:text-indigo-400" />
            Bulk Product Photos
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            Drop your own photos — auto-matched by SKU/filename first, then two-stage Vision AI,
            fitted to a square white canvas without upscaling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href="/admin/products/images/web-search"
            className="px-3 py-1.5 rounded-xl bg-indigo-900 text-white font-semibold hover:bg-indigo-800 transition"
          >
            Web Image Search (30 Trial)
          </Link>
          <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
            {missingImageProducts.length} / {catalog.length} Missing Images
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold">
            {queue.length} Queued
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
            {uploadedCount} Uploaded
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column: Products lacking images */}
        <section className="lg:col-span-5 bg-white text-slate-900 border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Catalog Queue ({filteredCatalogList.length})
            </h2>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
              <button
                type="button"
                onClick={() => setCatalogTab('missing')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                  catalogTab === 'missing'
                    ? 'bg-white text-indigo-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Missing ({missingImageProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setCatalogTab('all')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                  catalogTab === 'all'
                    ? 'bg-white text-indigo-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({catalog.length})
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search title, SKU, brand, pack size..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <p className="text-[11px] text-slate-500">
            Tip: Click a photo card on the right, then click any product below to assign it manually.
          </p>

          <div className="max-h-[340px] lg:max-h-[600px] overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
            {filteredCatalogList.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No products match your filter.
              </div>
            ) : (
              filteredCatalogList.map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => assignProductFromSidebar(prod.id)}
                  className="w-full text-left px-3 py-2.5 hover:bg-indigo-50/70 transition flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                      {prod.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                      {prod.sku && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                          {prod.sku}
                        </span>
                      )}
                      {prod.brand && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-medium">
                          {prod.brand}
                        </span>
                      )}
                      {prod.pack_size && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-medium">
                          {prod.pack_size}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      prod.images.length === 0
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {prod.images.length === 0 ? 'No image' : `${prod.images.length} img`}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Right column: Dropzone + Queue */}
        <section className="lg:col-span-7 space-y-4">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                void handleFilesSelected(e.dataTransfer.files);
              }
            }}
            className={`bg-white text-slate-900 border-2 border-dashed rounded-2xl p-5 sm:p-6 text-center transition ${
              isDragging
                ? 'border-indigo-600 bg-indigo-50/70'
                : 'border-slate-300 hover:border-indigo-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.heic,.heif"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesSelected(e.target.files);
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <UploadCloud className="h-9 w-9 text-indigo-700 mx-auto mb-2" />
            <p className="text-sm sm:text-base font-bold text-slate-900">
              Drop many product photos here
            </p>
            <p className="text-xs text-slate-600 mt-1">
              Supports JPEG, PNG, and WebP (max 4 MB). Auto-handles phone orientation, fills
              transparency with white, and never upscales small photos.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={processingFiles}
                className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-800 disabled:bg-slate-400 transition inline-flex items-center gap-2"
              >
                {processingFiles && <Loader2 className="h-4 w-4 animate-spin" />}
                {processingFiles ? 'Preparing Photos...' : 'Choose Photos'}
              </button>
            </div>
          </div>

          {/* Unsupported format / HEIC notices */}
          {rejectedNotices.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 text-xs text-red-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold flex items-center gap-1.5">
                  <XCircle className="h-4 w-4 shrink-0" />
                  Unsupported or Rejected Files ({rejectedNotices.length})
                </span>
                <button
                  type="button"
                  onClick={() => setRejectedNotices([])}
                  className="text-red-700 underline font-semibold"
                >
                  Dismiss
                </button>
              </div>
              <ul className="list-disc pl-5 space-y-1">
                {rejectedNotices.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Action toolbar */}
          {queue.length > 0 && (
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {!aiRunning ? (
                    <button
                      type="button"
                      onClick={() => void runAiMatchSingleOrBatch()}
                      disabled={unmatchedQueueItems.length === 0 || uploadingQueue}
                      className="px-3.5 py-2 rounded-xl bg-purple-700 text-white text-xs font-semibold hover:bg-purple-800 disabled:bg-slate-300 disabled:text-slate-600 transition inline-flex items-center gap-1.5"
                    >
                      {aiPaused ? (
                        <Play className="h-3.5 w-3.5" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {aiPaused
                        ? `Resume AI Match (${unmatchedQueueItems.length}${
                            aiCooldownSeconds > 0 ? ` • ${aiCooldownSeconds}s` : ''
                          })`
                        : `AI Match Unmatched (${unmatchedQueueItems.length})`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePauseAi}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition inline-flex items-center gap-1.5"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Pause AI Matching
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={confirmAllMatched}
                    disabled={uploadingQueue}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 transition inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    Confirm All Matched
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleUploadConfirmed()}
                  disabled={uploadingQueue || confirmedReadyItems.length === 0}
                  className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 transition inline-flex items-center gap-2"
                >
                  {uploadingQueue && <Loader2 className="h-4 w-4 animate-spin" />}
                  Upload Confirmed ({confirmedReadyItems.length})
                </button>
              </div>

              {aiProgress && (aiRunning || aiPaused) && (
                <div className="text-xs text-slate-700 flex items-center justify-between gap-2">
                  <span>
                    AI Matching progress: {aiProgress.done} of {aiProgress.total} photo(s)
                  </span>
                  {aiCooldownSeconds > 0 && (
                    <span className="font-semibold text-amber-700">
                      Cooldown: {aiCooldownSeconds}s
                    </span>
                  )}
                </div>
              )}

              {aiStatusBanner && (
                <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>{aiStatusBanner}</span>
                </div>
              )}

              {uploadProgress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-medium text-slate-700">
                    <span>
                      {uploadingQueue ? 'Uploading 1-by-1...' : 'Upload batch finished'}
                    </span>
                    <span>
                      {uploadProgress.done} / {uploadProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (uploadProgress.done / Math.max(1, uploadProgress.total)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Review Queue Cards */}
          <div className="space-y-3">
            {queue.length === 0 ? (
              <div className="bg-white text-slate-500 border border-slate-200 rounded-2xl p-8 text-center text-xs sm:text-sm">
                No photos queued yet. Drop photos above to begin matching and square-canvas formatting.
              </div>
            ) : (
              queue.map((item) => {
                const selectedProduct = item.selectedProductId
                  ? productById.get(item.selectedProductId)
                  : undefined;
                const targetHasImages = (selectedProduct?.images?.length || 0) > 0;
                const { shortlisted, missing, withImages } = buildSelectOptionsForItem(item);
                const isActive = activeQueueId === item.queueId;

                return (
                  <div
                    key={item.queueId}
                    onClick={() => setActiveQueueId(item.queueId)}
                    className={`bg-white text-slate-900 border rounded-2xl p-3.5 sm:p-4 shadow-sm transition space-y-3 ${
                      isActive ? 'border-indigo-500 ring-1 ring-indigo-200' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row gap-3.5">
                      {/* Square white preview */}
                      <div className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center mx-auto sm:mx-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.previewUrl}
                          alt={item.originalFileName}
                          className="w-full h-full object-contain"
                        />
                      </div>

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                              {item.originalFileName}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {item.originalWidth}×{item.originalHeight} px &rarr; Square{' '}
                              {item.outputWidth}×{item.outputHeight} px ({formatFileKb(item.bytes)})
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                item.matchSource === 'sku'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : item.matchSource === 'filename'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : item.matchSource === 'ai'
                                      ? 'bg-purple-100 text-purple-800'
                                      : item.matchSource === 'manual'
                                        ? 'bg-blue-100 text-blue-800'
                                        : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {item.matchSource === 'sku'
                                ? 'SKU Match'
                                : item.matchSource === 'filename'
                                  ? 'Filename Match'
                                  : item.matchSource === 'ai'
                                    ? `AI (${item.matchConfidence})`
                                    : item.matchSource === 'manual'
                                      ? 'Manual'
                                      : 'Unmatched'}
                            </span>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeQueueItem(item.queueId);
                              }}
                              disabled={item.uploadState === 'uploading'}
                              aria-label={`Remove ${item.originalFileName}`}
                              className="p-1 text-slate-400 hover:text-red-600 transition"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {item.isLowResolution && item.lowResolutionWarning && (
                          <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-700" />
                            <span>{item.lowResolutionWarning}</span>
                          </div>
                        )}

                        <p className="text-[11px] text-slate-600">{item.matchReason}</p>

                        {item.ocrClues && (item.ocrClues.brand || item.ocrClues.productName) && (
                          <p className="text-[11px] text-purple-800 bg-purple-50 border border-purple-100 rounded-lg px-2.5 py-1">
                            OCR read: {[item.ocrClues.brand, item.ocrClues.productName, item.ocrClues.packSize]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}

                        {item.aiError && (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                            {item.aiError}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Product Assignment Controls (Always available for manual matching) */}
                    {item.uploadState !== 'done' ? (
                      <div className="pt-2 border-t border-slate-100 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <input
                            type="search"
                            value={item.productSearchQuery}
                            onChange={(e) =>
                              updateQueueItem(item.queueId, {
                                productSearchQuery: e.target.value,
                              })
                            }
                            placeholder="Filter dropdown..."
                            className="sm:col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400"
                          />
                          <select
                            value={item.selectedProductId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const nextProd = productById.get(nextId);
                              updateQueueItem(item.queueId, {
                                selectedProductId: nextId,
                                matchSource: nextId ? 'manual' : 'unmatched',
                                matchReason: nextId
                                  ? `Selected "${nextProd?.title || 'Product'}"`
                                  : 'Unassigned',
                                confirmed: Boolean(nextId),
                              });
                            }}
                            className="sm:col-span-8 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                          >
                            <option value="">-- Select target product --</option>
                            {shortlisted.length > 0 && (
                              <optgroup label="AI Shortlist Candidates">
                                {shortlisted.map((p) => (
                                  <option key={`sl-${p.id}`} value={p.id}>
                                    {p.title}
                                    {p.sku ? ` [${p.sku}]` : ''}
                                    {p.images.length === 0 ? ' (No image)' : ` (${p.images.length} img)`}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {missing.length > 0 && (
                              <optgroup label="Products Lacking Images">
                                {missing.map((p) => (
                                  <option key={`miss-${p.id}`} value={p.id}>
                                    {p.title}
                                    {p.sku ? ` [${p.sku}]` : ''}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {withImages.length > 0 && (
                              <optgroup label="Products Already With Images">
                                {withImages.map((p) => (
                                  <option key={`has-${p.id}`} value={p.id}>
                                    {p.title}
                                    {p.sku ? ` [${p.sku}]` : ''} ({p.images.length} img)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={item.confirmed}
                                disabled={!item.selectedProductId}
                                onChange={(e) =>
                                  updateQueueItem(item.queueId, { confirmed: e.target.checked })
                                }
                                className="h-4 w-4 rounded border-slate-300 text-indigo-900 focus:ring-indigo-500"
                              />
                              Confirm match for upload
                            </label>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void runAiMatchSingleOrBatch(item.queueId);
                              }}
                              disabled={aiRunning || item.aiMatching}
                              className="text-purple-700 hover:text-purple-900 font-semibold inline-flex items-center gap-1 disabled:text-slate-400"
                            >
                              {item.aiMatching ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="h-3.5 w-3.5" />
                              )}
                              {item.aiMatching ? 'Matching...' : 'AI Suggest'}
                            </button>
                          </div>

                          {item.uploadState === 'failed' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void uploadSingleQueueItem(item);
                              }}
                              disabled={uploadingQueue}
                              className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700 inline-flex items-center gap-1"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Retry Upload
                            </button>
                          )}
                        </div>

                        {targetHasImages && (
                          <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] space-y-1.5">
                            <p className="font-semibold text-slate-800">
                              &ldquo;{selectedProduct?.title}&rdquo; already has{' '}
                              {selectedProduct?.images.length} image(s):
                            </p>
                            <div className="flex flex-wrap gap-3">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="radio"
                                  name={`mode-${item.queueId}`}
                                  checked={item.mode === 'append'}
                                  onChange={() =>
                                    updateQueueItem(item.queueId, {
                                      mode: 'append',
                                      replaceConfirmed: false,
                                    })
                                  }
                                />
                                Append (keep existing)
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-amber-800 font-medium">
                                <input
                                  type="radio"
                                  name={`mode-${item.queueId}`}
                                  checked={item.mode === 'replace'}
                                  onChange={() =>
                                    updateQueueItem(item.queueId, {
                                      mode: 'replace',
                                      replaceConfirmed: false,
                                    })
                                  }
                                />
                                Replace existing images
                              </label>
                            </div>
                            {item.mode === 'replace' && (
                              <label className="inline-flex items-center gap-1.5 text-red-700 font-semibold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={item.replaceConfirmed}
                                  onChange={(e) =>
                                    updateQueueItem(item.queueId, {
                                      replaceConfirmed: e.target.checked,
                                    })
                                  }
                                />
                                Confirm overwriting existing image(s) (old unused file will be cleaned up)
                              </label>
                            )}
                          </div>
                        )}

                        {item.uploadError && (
                          <p className="text-xs text-red-700 font-medium">{item.uploadError}</p>
                        )}
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-emerald-100 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          Saved to &ldquo;{selectedProduct?.title || 'Product'}&rdquo;
                        </span>
                        {item.uploadedUrl && (
                          <a
                            href={item.uploadedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-medium"
                          >
                            View Public URL
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
