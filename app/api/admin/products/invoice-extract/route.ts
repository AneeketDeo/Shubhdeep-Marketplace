import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { getCategories, getProducts } from '@/lib/actions/products';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { isConfiguredApiKey, SimpleCategory } from '@/lib/utils/voiceProductAi';
import {
  ExistingCatalogProductSummary,
  extractInvoiceWithGemini,
  extractInvoiceWithGroq,
  InvoiceSourceType,
  parseInvoiceTextLocally,
} from '@/lib/utils/invoiceParser';
import {
  getInvoiceUploadLimits,
  validateUploadedPageImage,
} from '@/lib/utils/invoiceUploadLimits';
import {
  assertDocumentMutableForModification,
  isInvoiceTrackingConfigured,
  loadStoredPageImageBuffer,
  normalizeInvoiceKey,
  recordPageParseResult,
  storeUploadedInvoicePageImage,
} from '@/lib/actions/invoiceTracking';

export const maxDuration = 60;

export type PastInvoiceRecord = {
  key: string;
  supplierName: string;
  invoiceNumber: string;
  source: 'marketplace' | 'ims_receipt';
  importedAt?: string;
};

async function fetchPastImportedInvoices(): Promise<PastInvoiceRecord[]> {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return [];
    }
    const adminSupabase = createAdminClient();
    const results: PastInvoiceRecord[] = [];
    const seenKeys = new Set<string>();

    const [docsSettled, settingsSettled, receiptsSettled] = await Promise.allSettled([
      Promise.resolve().then(() =>
        adminSupabase
          .from('invoice_documents')
          .select('supplier_name, invoice_number, last_imported_at')
          .in('status', ['imported', 'partially_imported'])
          .is('merged_into_document_id', null)
          .neq('invoice_number_key', '')
          .limit(400)
      ),
      // Keep reading legacy settings fingerprints until admin verifies migration
      Promise.resolve().then(() =>
        adminSupabase
          .from('settings')
          .select('value')
          .eq('key', 'imported_invoice_fingerprints')
          .maybeSingle()
      ),
      Promise.resolve().then(() =>
        adminSupabase
          .from('purchase_receipts')
          .select('supplier_doc_no, received_date, suppliers(name)')
          .not('supplier_doc_no', 'is', null)
          .limit(300)
      ),
    ]);
    const docsRes = docsSettled.status === 'fulfilled' ? docsSettled.value : null;
    const settingsRes = settingsSettled.status === 'fulfilled' ? settingsSettled.value : null;
    const receiptsRes = receiptsSettled.status === 'fulfilled' ? receiptsSettled.value : null;

    if (Array.isArray(docsRes?.data)) {
      for (const doc of docsRes.data as any[]) {
        const supplierName = String(doc?.supplier_name || '').trim();
        const invoiceNumber = String(doc?.invoice_number || '').trim();
        const key = normalizeInvoiceKey(supplierName, invoiceNumber);
        if (key && !seenKeys.has(key)) {
          seenKeys.add(key);
          results.push({
            key,
            supplierName,
            invoiceNumber,
            source: 'marketplace',
            importedAt: doc?.last_imported_at ? String(doc.last_imported_at) : undefined,
          });
        }
      }
    }

    const storedList = settingsRes?.data?.value;
    if (Array.isArray(storedList)) {
      for (const entry of storedList) {
        if (entry && typeof entry === 'object' && entry.invoiceNumber) {
          const supplierName = String(entry.supplierName || '').trim();
          const invoiceNumber = String(entry.invoiceNumber || '').trim();
          const key = normalizeInvoiceKey(supplierName, invoiceNumber);
          if (key && !seenKeys.has(key)) {
            seenKeys.add(key);
            results.push({
              key,
              supplierName,
              invoiceNumber,
              source: 'marketplace',
              importedAt: entry.importedAt ? String(entry.importedAt) : undefined,
            });
          }
        }
      }
    }

    if (Array.isArray(receiptsRes?.data)) {
      for (const rec of receiptsRes.data as any[]) {
        const invoiceNumber = String(rec?.supplier_doc_no || '').trim();
        const supplierObj = Array.isArray(rec?.suppliers) ? rec.suppliers[0] : rec?.suppliers;
        const supplierName = String(supplierObj?.name || '').trim();
        const key = normalizeInvoiceKey(supplierName, invoiceNumber);
        if (key && !seenKeys.has(key)) {
          seenKeys.add(key);
          results.push({
            key,
            supplierName,
            invoiceNumber,
            source: 'ims_receipt',
            importedAt: rec?.received_date ? String(rec.received_date) : undefined,
          });
        }
      }
    }

    return results;
  } catch {
    return [];
  }
}

function getAiKeyStatus() {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  return {
    groqKey,
    geminiKey,
    groqConfigured: isConfiguredApiKey(groqKey),
    geminiConfigured: isConfiguredApiKey(geminiKey),
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [status, pastInvoices] = await Promise.all([
    Promise.resolve(getAiKeyStatus()),
    fetchPastImportedInvoices(),
  ]);

  return NextResponse.json({
    configured: status.groqConfigured || status.geminiConfigured,
    providers: {
      gemini: status.geminiConfigured,
      groq: status.groqConfigured,
    },
    limits: getInvoiceUploadLimits(),
    pastInvoices,
  });
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const requestId = createRequestId();

  try {
    const user = await getCurrentUser();
    if (!user || !(await isAdminEmail(user.email))) {
      await logAppEvent({
        level: 'warn',
        category: 'admin',
        event: 'invoice_extract.unauthorized',
        message: 'Unauthorized access attempt on invoice-extract endpoint',
        requestId,
      });
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { groqKey, geminiKey, groqConfigured, geminiConfigured } = getAiKeyStatus();
    const limits = getInvoiceUploadLimits();
    const requestDeadlineMs = startedAt + 52_000;
    const contentType = req.headers.get('content-type') || '';

    let fileBuffer: Buffer | undefined;
    let fileMimeType = '';
    let rawText = '';
    let preferredProvider = 'auto';
    let sourceType: InvoiceSourceType = 'image';
    let sourceFileName = '';
    let pageNumber: number | undefined;
    let uploadId = '';
    let documentId = '';
    let rotationDeg: number | undefined;
    let storedImagePath: string | undefined;
    let categories: SimpleCategory[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      uploadId = String(formData.get('uploadId') || '').trim();
      documentId = String(formData.get('documentId') || '').trim();
      const rawRot = formData.get('rotationDeg');
      if (rawRot !== null && rawRot !== '') {
        const parsedRot = Number(rawRot);
        if (Number.isFinite(parsedRot)) {
          rotationDeg = ((Math.round(parsedRot) % 360) + 360) % 360;
        }
      }

      if (documentId && isInvoiceTrackingConfigured()) {
        const guard = await assertDocumentMutableForModification(documentId);
        if (!guard.mutable) {
          return NextResponse.json(
            { ok: false, error: guard.error || 'Blocked: document already has imported items.' },
            { status: 409 }
          );
        }
      }

      const rawFile = formData.get('invoiceFile') ?? formData.get('file');
      if (rawFile instanceof Blob && rawFile.size > 0) {
        const arrBuf = await rawFile.arrayBuffer();
        const candidateBuf = Buffer.from(arrBuf);
        const declaredMime = (rawFile.type || '').split(';')[0].trim();
        const validation = validateUploadedPageImage(
          candidateBuf,
          declaredMime,
          limits.maxPageImageBytes
        );
        if (!validation.valid) {
          return NextResponse.json(
            {
              ok: false,
              error: validation.error,
            },
            { status: 400 }
          );
        }
        fileBuffer = candidateBuf;
        fileMimeType = validation.normalizedMime;
        if (rawFile instanceof File && rawFile.name) {
          sourceFileName = rawFile.name;
        }
      }

      rawText = String(formData.get('rawText') || formData.get('text') || '').trim();
      preferredProvider = String(formData.get('provider') || 'auto').toLowerCase();
      const rawSourceType = String(formData.get('sourceType') || '').trim().toLowerCase();
      if (rawSourceType === 'pdf_page' || rawSourceType === 'image' || rawSourceType === 'text') {
        sourceType = rawSourceType;
      } else if (!fileBuffer && rawText && !documentId) {
        sourceType = 'text';
      }
      const rawSourceName = String(formData.get('sourceFileName') || '').trim();
      if (rawSourceName) sourceFileName = rawSourceName;
      const rawPage = Number(formData.get('pageNumber'));
      if (Number.isFinite(rawPage) && rawPage >= 1) {
        pageNumber = Math.floor(rawPage);
      }

      // If no file bytes were sent (e.g. retrying an interrupted pending/failed page from History),
      // load the persisted page image directly from private storage bucket.
      if (!fileBuffer && documentId && isInvoiceTrackingConfigured()) {
        try {
          const loaded = await loadStoredPageImageBuffer(documentId);
          const validation = validateUploadedPageImage(
            loaded.buffer,
            loaded.mimeType,
            limits.maxPageImageBytes
          );
          if (validation.valid) {
            fileBuffer = loaded.buffer;
            fileMimeType = validation.normalizedMime;
            pageNumber = pageNumber ?? loaded.pageNumber;
            uploadId = uploadId || loaded.uploadId;
            storedImagePath = loaded.path;
            sourceType = rawSourceType === 'image' ? 'image' : 'pdf_page';
          }
        } catch {
          // Handled below if rawText is also empty
        }
      } else if (
        fileBuffer &&
        uploadId &&
        pageNumber !== undefined &&
        isInvoiceTrackingConfigured()
      ) {
        // Persist/overwrite page image before AI call so it survives parse_failed or tab closure
        try {
          const savedImg = await storeUploadedInvoicePageImage({
            uploadId,
            documentId: documentId || undefined,
            pageNumber,
            imageBuffer: fileBuffer,
            mimeType: fileMimeType,
            rotationDeg,
          });
          storedImagePath = savedImg.path;
        } catch {
          // Keep parsing resilient if migration not yet applied
        }
      }

      const rawCategories = String(formData.get('categories') || '').trim();
      if (rawCategories) {
        try {
          const parsed = JSON.parse(rawCategories);
          if (Array.isArray(parsed)) {
            categories = parsed;
          }
        } catch {
          // Load DB categories below
        }
      }
    } else {
      const body = await req.json();
      rawText = String(body?.rawText || body?.text || '').trim();
      preferredProvider = String(body?.provider || 'auto').toLowerCase();
      documentId = String(body?.documentId || '').trim();
      uploadId = String(body?.uploadId || '').trim();
      sourceType = 'text';
      if (Array.isArray(body?.categories)) {
        categories = body.categories;
      }
    }

    if (!fileBuffer && rawText.length < 4) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Please upload an invoice photo/PDF or paste invoice line items before parsing.',
        },
        { status: 400 }
      );
    }

    const [dbCategories, dbProducts] = await Promise.all([
      categories.length === 0 ? getCategories() : Promise.resolve(categories),
      getProducts({ includeOutOfStock: true }),
    ]);

    const resolvedCategories: SimpleCategory[] = dbCategories.map((c) => ({
      id: c.id,
      name: c.name,
    }));

    const existingCatalog: ExistingCatalogProductSummary[] = dbProducts.map((p) => ({
      id: p.id,
      title: p.title,
      price: p.price,
      mrp: p.mrp,
      stock: p.stock,
      category_id: p.category_id,
      sku: p.sku,
      isbn: p.isbn,
    }));

    const persistSuccess = async (result: any) => {
      if (!documentId || !isInvoiceTrackingConfigured()) return result;
      try {
        const isSkipped = Boolean(result.invoice?.isNonInvoice && (!result.items || result.items.length === 0));
        const persisted = await recordPageParseResult({
          documentId,
          status: isSkipped ? 'skipped' : 'parsed',
          invoice: result.invoice,
          items: result.items || [],
          providerUsed: result.providerUsed,
          modelUsed: result.modelUsed,
          rotationDeg,
          pageImagePath: storedImagePath,
        });
        return {
          ...result,
          items: persisted.itemsWithDbIds,
          documentId,
          uploadId: uploadId || undefined,
          pageImagePath: storedImagePath,
        };
      } catch {
        return result;
      }
    };

    // If only text is pasted and no AI provider is configured, parse deterministically locally
    if (!geminiConfigured && !groqConfigured) {
      if (!fileBuffer && rawText.length >= 4) {
        const localResult = parseInvoiceTextLocally(rawText, resolvedCategories, existingCatalog);
        const enriched = await persistSuccess(localResult);
        return NextResponse.json({
          ok: true,
          ...enriched,
          fallbackNotice:
            'Cloud Vision AI keys are not configured, so pasted text was parsed using local smart rules.',
        });
      }

      return NextResponse.json(
        {
          ok: false,
          error:
            'Invoice image/PDF parsing requires GEMINI_API_KEY (recommended for handwritten & GST invoices) or GROQ_API_KEY in your environment.',
        },
        { status: 503 }
      );
    }

    const providerErrors: string[] = [];
    const preferGeminiFirst =
      preferredProvider === 'gemini' ||
      (preferredProvider === 'auto' && geminiConfigured);

    if (preferGeminiFirst && geminiConfigured && Date.now() < requestDeadlineMs - 1500) {
      const geminiDeadlineMs = groqConfigured
        ? Math.min(requestDeadlineMs, startedAt + 34_000)
        : requestDeadlineMs;
      try {
        const result = await extractInvoiceWithGemini({
          apiKey: geminiKey,
          fileBuffer,
          fileMimeType,
          rawText,
          categories: resolvedCategories,
          existingCatalog,
          sourceType,
          sourceFileName,
          pageNumber,
          deadlineMs: geminiDeadlineMs,
        });
        const enriched = await persistSuccess(result);
        await logAppEvent({
          level: 'info',
          category: 'admin',
          event: 'invoice_extract.success',
          message: `Parsed ${result.items.length} invoice items using Gemini (${result.modelUsed || 'gemini'})`,
          requestId,
          userId: user.id,
          actorEmail: user.email,
          durationMs: Date.now() - startedAt,
          metadata: {
            provider: 'gemini',
            model: result.modelUsed,
            itemCount: result.items.length,
            invoiceType: result.invoice.invoiceType,
            sourceType,
            pageNumber,
            documentId: documentId || undefined,
          },
        });
        return NextResponse.json({ ok: true, ...enriched });
      } catch (err: any) {
        providerErrors.push(err?.message || 'Gemini invoice extraction failed');
      }
    }

    if (groqConfigured && Date.now() < requestDeadlineMs - 1500) {
      try {
        const result = await extractInvoiceWithGroq({
          apiKey: groqKey,
          fileBuffer,
          fileMimeType,
          rawText,
          categories: resolvedCategories,
          existingCatalog,
          sourceType,
          sourceFileName,
          pageNumber,
          deadlineMs: requestDeadlineMs,
        });
        const enriched = await persistSuccess(result);
        await logAppEvent({
          level: 'info',
          category: 'admin',
          event: 'invoice_extract.success',
          message: `Parsed ${result.items.length} invoice items using Groq (${result.modelUsed || 'groq'})`,
          requestId,
          userId: user.id,
          actorEmail: user.email,
          durationMs: Date.now() - startedAt,
          metadata: {
            provider: result.providerUsed,
            model: result.modelUsed,
            itemCount: result.items.length,
            sourceType,
            pageNumber,
            documentId: documentId || undefined,
          },
        });
        return NextResponse.json({ ok: true, ...enriched });
      } catch (err: any) {
        providerErrors.push(err?.message || 'Groq invoice extraction failed');
      }
    }

    if (!preferGeminiFirst && geminiConfigured && Date.now() < requestDeadlineMs - 1500) {
      try {
        const result = await extractInvoiceWithGemini({
          apiKey: geminiKey,
          fileBuffer,
          fileMimeType,
          rawText,
          categories: resolvedCategories,
          existingCatalog,
          sourceType,
          sourceFileName,
          pageNumber,
          deadlineMs: requestDeadlineMs,
        });
        const enriched = await persistSuccess(result);
        return NextResponse.json({ ok: true, ...enriched });
      } catch (err: any) {
        providerErrors.push(err?.message || 'Gemini invoice extraction failed');
      }
    }

    // Last resort for raw text input
    if (!fileBuffer && rawText.length >= 4) {
      const localResult = parseInvoiceTextLocally(rawText, resolvedCategories, existingCatalog);
      const enriched = await persistSuccess(localResult);
      return NextResponse.json({
        ok: true,
        ...enriched,
        fallbackNotice:
          'Cloud Vision request failed, so pasted invoice lines were extracted using local parser.',
      });
    }

    const combinedErr = providerErrors.join(' | ') || 'Could not extract line items from this invoice.';
    if (documentId && isInvoiceTrackingConfigured()) {
      try {
        await recordPageParseResult({
          documentId,
          status: 'parse_failed',
          errorMessage: combinedErr,
          rotationDeg,
          pageImagePath: storedImagePath,
        });
      } catch {
        // Non-fatal logging fallback
      }
    }

    await logAppEvent({
      level: 'error',
      category: 'admin',
      event: 'invoice_extract.failed',
      message: combinedErr,
      requestId,
      userId: user.id,
      actorEmail: user.email,
      durationMs: Date.now() - startedAt,
      metadata: {
        documentId: documentId || undefined,
        pageNumber,
        sourceType,
      },
    });

    return NextResponse.json(
      {
        ok: false,
        error: combinedErr,
      },
      { status: 502 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Unexpected error parsing invoice' },
      { status: 500 }
    );
  }
}
