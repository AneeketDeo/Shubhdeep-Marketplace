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
  Loader2,
  PackagePlus,
  ReceiptText,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { Category } from '@/lib/types/database';
import { importInvoiceProducts, ProductInput } from '@/lib/actions/admin';
import {
  ExtractedInvoiceResult,
  InvoiceHeaderMetadata,
  InvoiceImportAction,
  ParsedInvoiceItem,
} from '@/lib/utils/invoiceParser';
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
  onClose?: () => void;
  onImportComplete?: (summary: { created: number; restocked: number }) => void;
  onFillSingleProduct?: (fields: ExtractedProductFields) => void;
};

type ProviderPreference = 'auto' | 'gemini' | 'groq';

async function compressInvoiceImageIfNeeded(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size <= 1.2 * 1024 * 1024) {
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

export function InvoiceProductParser({
  categories,
  mode = 'inline',
  onClose,
  onImportComplete,
  onFillSingleProduct,
}: InvoiceProductParserProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [providerPref, setProviderPref] = useState<ProviderPreference>('auto');
  const [aiStatus, setAiStatus] = useState<{
    configured: boolean;
    gemini: boolean;
    groq: boolean;
  } | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [showZoomModal, setShowZoomModal] = useState(false);
  const [showTextBox, setShowTextBox] = useState(false);
  const [rawText, setRawText] = useState('');

  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const [invoiceMeta, setInvoiceMeta] = useState<InvoiceHeaderMetadata | null>(null);
  const [providerUsed, setProviderUsed] = useState('');
  const [items, setItems] = useState<ParsedInvoiceItem[]>([]);
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [defaultCategoryId, setDefaultCategoryId] = useState('');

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
      })
      .catch(() => {
        // Ignore status indicator fetch errors
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setNoticeMsg('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    if (file.type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl('');
    }
  };

  const handleParseInvoice = async () => {
    if (!selectedFile && rawText.trim().length < 4) {
      setErrorMsg('Please upload an invoice photo/PDF or paste invoice text first.');
      return;
    }

    setParsing(true);
    setErrorMsg('');
    setNoticeMsg('');

    try {
      const formData = new FormData();
      if (selectedFile) {
        const processedBlob = await compressInvoiceImageIfNeeded(selectedFile);
        formData.append('invoiceFile', processedBlob, selectedFile.name);
      }
      if (rawText.trim()) {
        formData.append('rawText', rawText.trim());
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
      };

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Could not parse invoice. Please try again.');
        return;
      }

      setInvoiceMeta(data.invoice);
      setItems(data.items || []);
      setProviderUsed(
        data.modelUsed ? `${data.providerUsed} (${data.modelUsed})` : data.providerUsed
      );
      if (data.fallbackNotice) {
        setNoticeMsg(data.fallbackNotice);
      }
      if ((data.items || []).length === 0) {
        setNoticeMsg('No product line items were detected. Try a clearer crop or paste text rows.');
      } else {
        showToast(`Extracted ${data.items.length} invoice items for review.`, {
          type: 'success',
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unexpected error while parsing invoice.');
    } finally {
      setParsing(false);
    }
  };

  const updateRow = (tempId: string, patch: Partial<ParsedInvoiceItem>) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const next: ParsedInvoiceItem = { ...row, ...patch };
        if (patch.category_id !== undefined) {
          const cat = categories.find((c) => c.id === patch.category_id);
          next.category_name = cat?.name || next.category_name;
        }
        return next;
      })
    );
  };

  const handleSyncAllSellingPriceToMrp = () => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.mrp !== null && row.mrp > 0) {
          return { ...row, price: row.mrp };
        }
        return row;
      })
    );
    showToast('Synced selling price to MRP for all rows with MRP.', { type: 'info' });
  };

  const handleApplyCategoryToAll = (catId: string) => {
    setDefaultCategoryId(catId);
    if (!catId) return;
    const cat = categories.find((c) => c.id === catId);
    setItems((prev) =>
      prev.map((row) => ({
        ...row,
        category_id: catId,
        category_name: cat?.name || row.category_name,
      }))
    );
  };

  const handleSelectAll = (checked: boolean) => {
    setItems((prev) =>
      prev.map((row) => ({
        ...row,
        selected: row.action === 'skip' ? false : checked,
      }))
    );
  };

  const handleAddBlankRow = () => {
    const firstCat = categories[0];
    const id = `manual-row-${Date.now()}`;
    setItems((prev) => [
      ...prev,
      {
        tempId: id,
        lineNumber: prev.length + 1,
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
      },
    ]);
    setExpandedRowIds((prev) => ({ ...prev, [id]: true }));
  };

  const handleRemoveRow = (tempId: string) => {
    setItems((prev) => prev.filter((row) => row.tempId !== tempId));
  };

  const summary = useMemo(() => {
    const selectedCreate = items.filter((r) => r.selected && r.action === 'create');
    const selectedRestock = items.filter(
      (r) => r.selected && r.action === 'restock' && Boolean(r.matchedProductId)
    );
    const flagged = items.filter((r) => r.needsReview);
    const totalUnits = items
      .filter((r) => r.selected && r.action !== 'skip')
      .reduce((acc, r) => acc + Math.max(0, Number(r.stock) || 0), 0);
    return {
      selectedCreate,
      selectedRestock,
      flagged,
      totalUnits,
    };
  }, [items]);

  const handleImportConfirmed = async () => {
    const createTargets = items.filter((r) => r.selected && r.action === 'create');
    const restockTargets = items.filter(
      (r) => r.selected && r.action === 'restock' && Boolean(r.matchedProductId)
    );

    if (createTargets.length === 0 && restockTargets.length === 0) {
      setErrorMsg('Please check at least one valid item to create or restock.');
      return;
    }

    // Validate required fields for new products
    for (const row of createTargets) {
      if (!row.title.trim()) {
        setErrorMsg(`Line #${row.lineNumber}: Product title cannot be empty.`);
        return;
      }
      if (!row.category_id) {
        setErrorMsg(`Line #${row.lineNumber} ("${row.title}"): Please choose a category.`);
        return;
      }
      if (!Number.isFinite(row.price) || row.price <= 0) {
        setErrorMsg(
          `Line #${row.lineNumber} ("${row.title}"): Selling price must be greater than Rs 0.`
        );
        return;
      }
      if (row.mrp !== null && row.mrp > 0 && row.mrp < row.price) {
        setErrorMsg(
          `Line #${row.lineNumber} ("${row.title}"): MRP (Rs ${row.mrp}) cannot be less than Selling Price (Rs ${row.price}).`
        );
        return;
      }
    }

    setImporting(true);
    setErrorMsg('');

    try {
      const createInputs: ProductInput[] = createTargets.map((row) => {
        const meta = sanitizeCatalogMetadata(row);
        return {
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

      const restockInputs = restockTargets.map((row) => ({
        productId: row.matchedProductId!,
        addStock: Math.max(0, Math.round(Number(row.stock) || 0)),
        price: Number(row.price) > 0 ? Number(row.price) : undefined,
        mrp: row.mrp !== null && row.mrp > 0 ? Number(row.mrp) : undefined,
      }));

      const res = await importInvoiceProducts({
        createItems: createInputs,
        restockItems: restockInputs,
      });

      if (!res.success) {
        setErrorMsg(res.error || 'Import failed.');
        if (res.duplicateErrors.length > 0) {
          setNoticeMsg(res.duplicateErrors.slice(0, 4).join(' | '));
        }
        return;
      }

      const summaryParts: string[] = [];
      if (res.created > 0) summaryParts.push(`${res.created} new product(s) created`);
      if (res.restocked > 0) summaryParts.push(`${res.restocked} existing product(s) restocked`);
      if (res.duplicateErrors.length > 0) {
        summaryParts.push(`${res.duplicateErrors.length} duplicate(s) skipped`);
      }

      showToast(summaryParts.join(', ') || 'Invoice imported!', { type: 'success' });
      router.refresh();
      onImportComplete?.({ created: res.created, restocked: res.restocked });
      if (mode === 'modal') {
        onClose?.();
      } else {
        setItems([]);
        setInvoiceMeta(null);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unexpected error during invoice import.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Header Banner */}
      <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-gradient-to-br from-indigo-50/90 via-white to-amber-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-900 text-white">
                <ReceiptText className="h-3.5 w-3.5" />
                Smart Invoice Parser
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
                        : 'Local Text Mode (Configure Vision AI Key for Photos)'}
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-2">
              Upload Handwritten Bills or Digital GST Invoices
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              Extracts product names, quantities, MRP (from MRP column or title like &quot;MRP
              25/-&quot;), and catalog metadata. Invoice Rate/Amount is kept strictly as
              wholesale purchase cost; Selling Price is set equal to MRP only when MRP is present.
            </p>
          </div>

          {/* Provider selector */}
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
              <option value="gemini">Gemini Vision (Recommended for Handwriting + PDF)</option>
              <option value="groq">Groq Vision (Llama 4)</option>
            </select>
          </div>
        </div>

        {/* Input Zone: Photo/PDF Upload + Paste Text */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-w-[180px] flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-white/80 dark:bg-slate-800/80 hover:border-indigo-500 text-sm font-semibold text-indigo-900 dark:text-indigo-200 transition"
              >
                <Upload className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {selectedFile ? selectedFile.name : 'Choose Invoice Photo / PDF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 transition"
              >
                <Camera className="h-4 w-4" />
                Snap Photo
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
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
                  }}
                  className="text-xs text-red-600 hover:underline font-medium"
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
                    Reading Invoice...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Extract Products from Invoice
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Invoice Image Thumbnail Preview */}
          <div className="lg:col-span-5">
            {previewUrl ? (
              <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden group">
                <img
                  src={previewUrl}
                  alt="Uploaded invoice preview"
                  className="w-full h-44 object-contain cursor-zoom-in"
                  onClick={() => setShowZoomModal(true)}
                />
                <button
                  type="button"
                  onClick={() => setShowZoomModal(true)}
                  className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-xs font-medium"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  Zoom Bill
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-800/40 p-4 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  Supported Bill Formats:
                </p>
                <p>1. Computerized GST bills with MRP embedded in title (e.g. &quot;MRP 25/-&quot;)</p>
                <p>2. Tax invoices with explicit Mrp, Qty, Free &amp; Rate columns</p>
                <p>3. Handwritten counter bills &amp; challans (Particulars, Qty, Rate)</p>
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {noticeMsg && !errorMsg && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{noticeMsg}</span>
          </div>
        )}
      </div>

      {/* Extracted Invoice Metadata & Editable Review Section */}
      {invoiceMeta && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                <span className="px-2.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px]">
                  {invoiceMeta.invoiceType} bill
                </span>
                {invoiceMeta.supplierName && (
                  <span className="font-bold text-slate-900 dark:text-white">
                    {invoiceMeta.supplierName}
                  </span>
                )}
                {invoiceMeta.invoiceNumber && (
                  <span className="text-slate-500 dark:text-slate-400">
                    Inv #{invoiceMeta.invoiceNumber}
                  </span>
                )}
                {invoiceMeta.invoiceDate && (
                  <span className="text-slate-500 dark:text-slate-400">
                    Dated {invoiceMeta.invoiceDate}
                  </span>
                )}
                {invoiceMeta.invoiceTotal !== null && (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Bill Total: Rs {invoiceMeta.invoiceTotal.toLocaleString('en-IN')}
                  </span>
                )}
              </div>
              {providerUsed && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Parsed via {providerUsed}
                </span>
              )}
            </div>

            {invoiceMeta.warnings.length > 0 && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Invoice Warnings &amp; Handwritten Annotations Detected:
                </p>
                <ul className="list-disc pl-5 space-y-0.5">
                  {invoiceMeta.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Batch Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectAll(true)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Select All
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
                <button
                  type="button"
                  onClick={handleAddBlankRow}
                  className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-400 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                >
                  <PackagePlus className="h-3.5 w-3.5" />
                  Add Row
                </button>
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
          </div>

          {/* Review Items List */}
          {items.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px] text-slate-900 dark:text-slate-100">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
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
                    {items.map((row) => {
                      const isExpanded = Boolean(expandedRowIds[row.tempId]);
                      const suggestedSubs = getSuggestedSubcategories(row.category_name);

                      return (
                        <tr
                          key={row.tempId}
                          className={`align-top transition ${
                            !row.selected
                              ? 'opacity-55 bg-slate-50/50 dark:bg-slate-900/40'
                              : row.needsReview
                                ? 'bg-amber-50/40 dark:bg-amber-950/15'
                                : ''
                          }`}
                        >
                          <td className="p-3 pt-4">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                updateRow(row.tempId, {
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
                              value={row.title}
                              onChange={(e) => updateRow(row.tempId, { title: e.target.value })}
                              placeholder="Clean product title"
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs sm:text-sm font-medium"
                            />
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {row.mrpSource === 'title' && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 font-medium">
                                  MRP extracted from title
                                </span>
                              )}
                              {row.needsReview && (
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
                              {onFillSingleProduct && (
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
                                      assistantReply: `Loaded "${row.title}" from invoice line #${row.lineNumber}`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                                >
                                  Fill Form <ArrowRight className="h-3 w-3" />
                                </button>
                              )}
                            </div>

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
                                      updateRow(row.tempId, { description: e.target.value })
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
                                        updateRow(row.tempId, { sku: e.target.value })
                                      }
                                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRow(row.tempId, {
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
                                      updateRow(row.tempId, { brand: e.target.value })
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
                                      updateRow(row.tempId, { publication: e.target.value })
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
                                        updateRow(row.tempId, { isbn: val });
                                      } else {
                                        updateRow(row.tempId, { author: val });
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
                                      updateRow(row.tempId, { pack_size: e.target.value })
                                    }
                                    placeholder="e.g. 15ml, Pack of 10"
                                    className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                    HSN / Bill Note
                                  </label>
                                  <input
                                    type="text"
                                    value={row.notes || row.hsn || ''}
                                    onChange={(e) =>
                                      updateRow(row.tempId, { notes: e.target.value })
                                    }
                                    className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                                  />
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="p-3 space-y-1.5">
                            <select
                              value={row.category_id}
                              onChange={(e) =>
                                updateRow(row.tempId, { category_id: e.target.value })
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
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
                              list={`inv-subcat-${row.tempId}`}
                              value={row.subcategory || ''}
                              onChange={(e) =>
                                updateRow(row.tempId, { subcategory: e.target.value })
                              }
                              placeholder="Subcategory"
                              className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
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
                                  (row.price === 0 || row.price === row.mrp || row.mrpSource === 'missing')
                                ) {
                                  patch.price = nextMrp;
                                  patch.mrpSource = 'column';
                                  if (row.action !== 'skip') {
                                    patch.selected = true;
                                  }
                                }
                                updateRow(row.tempId, patch);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs sm:text-sm ${
                                row.mrp === null
                                  ? 'border-amber-400 dark:border-amber-600 bg-amber-50/70 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100'
                                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                              }`}
                            />
                          </td>

                          <td className="p-3">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.price > 0 ? row.price : ''}
                              placeholder={row.action === 'restock' ? 'Keep existing' : 'Enter price'}
                              onChange={(e) => {
                                const val = e.target.value.trim();
                                const nextPrice = val === '' ? 0 : Number(val) || 0;
                                const patch: Partial<ParsedInvoiceItem> = { price: nextPrice };
                                if (nextPrice > 0 && row.action !== 'skip') {
                                  patch.selected = true;
                                }
                                updateRow(row.tempId, patch);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs sm:text-sm font-semibold ${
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
                              min="0"
                              value={row.stock}
                              onChange={(e) =>
                                updateRow(row.tempId, {
                                  stock: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs sm:text-sm font-semibold"
                            />
                            {row.freeQuantity > 0 && (
                              <span className="text-[10px] text-indigo-600 dark:text-indigo-300 block mt-0.5">
                                Incl. {row.freeQuantity} free
                              </span>
                            )}
                          </td>

                          <td className="p-3 space-y-1">
                            <select
                              value={row.action}
                              onChange={(e) => {
                                const action = e.target.value as InvoiceImportAction;
                                updateRow(row.tempId, {
                                  action,
                                  selected: action !== 'skip',
                                });
                              }}
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-medium"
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
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.tempId)}
                              title="Remove row"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Sticky Import Footer */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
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
                  {summary.flagged.length > 0 && (
                    <span className="text-amber-700 dark:text-amber-300 font-medium">
                      ({summary.flagged.length} row(s) flagged for review)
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
                    onClick={handleImportConfirmed}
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
                        Import {summary.selectedCreate.length + summary.selectedRestock.length}{' '}
                        Selected Item(s)
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Zoom Modal for uploaded bill photo */}
      {showZoomModal && previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowZoomModal(false)}
        >
          <div
            className="relative max-w-5xl max-h-[90vh] w-full flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowZoomModal(false)}
              className="self-end mb-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-slate-900 font-semibold text-xs"
            >
              <X className="h-4 w-4" />
              Close Zoom
            </button>
            <img
              src={previewUrl}
              alt="Zoomed invoice"
              className="max-h-[82vh] w-auto object-contain rounded-xl shadow-2xl bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
