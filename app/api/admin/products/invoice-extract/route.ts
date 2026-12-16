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

export const maxDuration = 60;

export type PastInvoiceRecord = {
  key: string;
  supplierName: string;
  invoiceNumber: string;
  source: 'marketplace' | 'ims_receipt';
  importedAt?: string;
};

function normalizeInvoiceLookupKey(supplier: string, invoiceNo: string): string {
  const s = supplier.toLowerCase().replace(/[^a-z0-9]/g, '');
  const n = invoiceNo.toLowerCase().replace(/[^a-z0-9]/g, '');
  return n ? `${s}::${n}` : '';
}

async function fetchPastImportedInvoices(): Promise<PastInvoiceRecord[]> {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return [];
    }
    const adminSupabase = createAdminClient();
    const results: PastInvoiceRecord[] = [];

    const [settingsRes, receiptsRes] = await Promise.all([
      adminSupabase
        .from('settings')
        .select('value')
        .eq('key', 'imported_invoice_fingerprints')
        .maybeSingle(),
      adminSupabase
        .from('purchase_receipts')
        .select('supplier_doc_no, received_date, suppliers(name)')
        .not('supplier_doc_no', 'is', null)
        .limit(300),
    ]);

    const storedList = settingsRes?.data?.value;
    if (Array.isArray(storedList)) {
      for (const entry of storedList) {
        if (entry && typeof entry === 'object' && entry.invoiceNumber) {
          const supplierName = String(entry.supplierName || '').trim();
          const invoiceNumber = String(entry.invoiceNumber || '').trim();
          const key = normalizeInvoiceLookupKey(supplierName, invoiceNumber);
          if (key) {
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
        const key = normalizeInvoiceLookupKey(supplierName, invoiceNumber);
        if (key) {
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
    let categories: SimpleCategory[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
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
      } else if (!fileBuffer && rawText) {
        sourceType = 'text';
      }
      const rawSourceName = String(formData.get('sourceFileName') || '').trim();
      if (rawSourceName) sourceFileName = rawSourceName;
      const rawPage = Number(formData.get('pageNumber'));
      if (Number.isFinite(rawPage) && rawPage >= 1) {
        pageNumber = Math.floor(rawPage);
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

    // If only text is pasted and no AI provider is configured, parse deterministically locally
    if (!geminiConfigured && !groqConfigured) {
      if (!fileBuffer && rawText.length >= 4) {
        const localResult = parseInvoiceTextLocally(rawText, resolvedCategories, existingCatalog);
        return NextResponse.json({
          ok: true,
          ...localResult,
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
      // Reserve at least 18s for Groq Vision fallback if both keys are configured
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
          },
        });
        return NextResponse.json({ ok: true, ...result });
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
          },
        });
        return NextResponse.json({ ok: true, ...result });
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
        return NextResponse.json({ ok: true, ...result });
      } catch (err: any) {
        providerErrors.push(err?.message || 'Gemini invoice extraction failed');
      }
    }

    // Last resort for raw text input
    if (!fileBuffer && rawText.length >= 4) {
      const localResult = parseInvoiceTextLocally(rawText, resolvedCategories, existingCatalog);
      return NextResponse.json({
        ok: true,
        ...localResult,
        fallbackNotice:
          'Cloud Vision request failed, so pasted invoice lines were extracted using local parser.',
      });
    }

    await logAppEvent({
      level: 'error',
      category: 'admin',
      event: 'invoice_extract.failed',
      message: providerErrors.join(' | ') || 'Invoice extraction failed',
      requestId,
      userId: user.id,
      actorEmail: user.email,
      durationMs: Date.now() - startedAt,
    });

    return NextResponse.json(
      {
        ok: false,
        error: providerErrors.join(' | ') || 'Could not extract line items from this invoice.',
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
