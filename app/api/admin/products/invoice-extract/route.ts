import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { getCategories, getProducts } from '@/lib/actions/products';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { isConfiguredApiKey, SimpleCategory } from '@/lib/utils/voiceProductAi';
import {
  ExistingCatalogProductSummary,
  extractInvoiceWithGemini,
  extractInvoiceWithGroq,
  parseInvoiceTextLocally,
} from '@/lib/utils/invoiceParser';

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

  const status = getAiKeyStatus();
  return NextResponse.json({
    configured: status.groqConfigured || status.geminiConfigured,
    providers: {
      gemini: status.geminiConfigured,
      groq: status.groqConfigured,
    },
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
    const contentType = req.headers.get('content-type') || '';

    let fileBuffer: Buffer | undefined;
    let fileMimeType = '';
    let rawText = '';
    let preferredProvider = 'auto';
    let categories: SimpleCategory[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const rawFile = formData.get('invoiceFile') ?? formData.get('file');
      if (rawFile instanceof Blob && rawFile.size > 0) {
        if (rawFile.size > 10 * 1024 * 1024) {
          return NextResponse.json(
            {
              ok: false,
              error: 'Invoice file is too large (max 10 MB). Please crop or compress the photo.',
            },
            { status: 400 }
          );
        }
        const arrBuf = await rawFile.arrayBuffer();
        fileBuffer = Buffer.from(arrBuf);
        fileMimeType = (rawFile.type || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
      }
      rawText = String(formData.get('rawText') || formData.get('text') || '').trim();
      preferredProvider = String(formData.get('provider') || 'auto').toLowerCase();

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
      if (Array.isArray(body?.categories)) {
        categories = body.categories;
      }
    }

    if (!fileBuffer && rawText.length < 4) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Please upload an invoice image/PDF or paste invoice line items before parsing.',
        },
        { status: 400 }
      );
    }

    const [dbCategories, dbProducts] = await Promise.all([
      categories.length === 0 ? getCategories() : Promise.resolve(categories),
      getProducts({ includeOutOfStock: true, includeInactive: true }),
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

    if (preferGeminiFirst && geminiConfigured) {
      try {
        const result = await extractInvoiceWithGemini({
          apiKey: geminiKey,
          fileBuffer,
          fileMimeType,
          rawText,
          categories: resolvedCategories,
          existingCatalog,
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
          },
        });
        return NextResponse.json({ ok: true, ...result });
      } catch (err: any) {
        providerErrors.push(err?.message || 'Gemini invoice extraction failed');
      }
    }

    if (groqConfigured) {
      try {
        const result = await extractInvoiceWithGroq({
          apiKey: groqKey,
          fileBuffer,
          fileMimeType,
          rawText,
          categories: resolvedCategories,
          existingCatalog,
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
          },
        });
        return NextResponse.json({ ok: true, ...result });
      } catch (err: any) {
        providerErrors.push(err?.message || 'Groq invoice extraction failed');
      }
    }

    if (!preferGeminiFirst && geminiConfigured) {
      try {
        const result = await extractInvoiceWithGemini({
          apiKey: geminiKey,
          fileBuffer,
          fileMimeType,
          rawText,
          categories: resolvedCategories,
          existingCatalog,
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
        error: providerErrors[0] || 'Could not extract line items from this invoice.',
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
