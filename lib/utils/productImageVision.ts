import {
  CatalogImageMatchTarget,
  ExtractedPhotoClues,
  shortlistCatalogProducts,
} from '@/lib/utils/productImageMatching';
import {
  formatCleanAiError,
  generateGeminiJsonWithCascade,
  isConfiguredApiKey,
  parseAiJsonObject,
} from '@/lib/utils/voiceProductAi';

export type TwoStageVisionMatchResult = {
  matchedProductId: string | null;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  clues: ExtractedPhotoClues;
  shortlisted: Array<{
    id: string;
    title: string;
    sku?: string | null;
    brand?: string | null;
    pack_size?: string | null;
    shortlistScore: number;
  }>;
  providerUsed: string;
  modelUsed: string;
  stageUsed: 'ocr_only_deterministic' | 'ocr_plus_shortlist_vision';
};

export class VisionRateLimitError extends Error {
  retryAfterSeconds: number;
  clues?: ExtractedPhotoClues;

  constructor(message: string, retryAfterSeconds = 25, clues?: ExtractedPhotoClues) {
    super(message);
    this.name = 'VisionRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
    this.clues = clues;
  }
}

export function extractRateLimitCooldown(rawError: string): {
  isRateLimited: boolean;
  retryAfterSeconds: number;
} {
  const msg = rawError || '';
  const isRateLimited =
    /\b429\b|rate[\s_-]*limit|quota[\s_-]*exceeded|resource[\s_-]*exhausted|too many requests|tokens per minute|requests per minute/i.test(
      msg
    );
  if (!isRateLimited) {
    return { isRateLimited: false, retryAfterSeconds: 0 };
  }

  const secMatch = msg.match(/retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*s/i);
  const parsedSec = secMatch ? Math.ceil(Number(secMatch[1])) : 25;
  return {
    isRateLimited: true,
    retryAfterSeconds: Math.min(90, Math.max(10, Number.isFinite(parsedSec) ? parsedSec : 25)),
  };
}

async function callGroqVisionJson(params: {
  apiKey: string;
  imageBase64: string;
  imageMimeType: string;
  prompt: string;
  deadlineMs: number;
}): Promise<{ parsed: Record<string, unknown>; modelUsed: string }> {
  let visionModels = ['qwen/qwen3.8-27b', 'meta-models/muse-spark-open'];
  try {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 2500);
    const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
      signal: abort.signal,
      headers: { Authorization: `Bearer ${params.apiKey}` },
    }).finally(() => clearTimeout(timer));
    if (modelsRes.ok) {
      const mData = (await modelsRes.json()) as {
        data?: Array<{ id?: string; active?: boolean }>;
      };
      const discovered = (mData.data || [])
        .filter((m) => m.active !== false && Boolean(m.id))
        .map((m) => m.id!)
        .filter(
          (id) =>
            !/whisper|guard|tts|playai|orpheus|safeguard|embed/i.test(id) &&
            /qwen.*(?:3\.8|vl)|muse-spark|llama-4|vision|llava|pixtral|multimodal/i.test(id)
        );
      if (discovered.length > 0) visionModels = discovered;
    }
  } catch {
    // Keep default vision models
  }

  const errors: string[] = [];
  for (const model of visionModels.slice(0, 4)) {
    const remaining = params.deadlineMs - Date.now();
    if (remaining <= 1500) break;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(10_000, remaining - 300));
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: params.prompt },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:${params.imageMimeType};base64,${params.imageBase64}`,
                  },
                },
              ],
            },
          ],
        }),
      });

      if (res.ok) {
        const payload = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = payload.choices?.[0]?.message?.content || '{}';
        return { parsed: parseAiJsonObject(content), modelUsed: model };
      }

      const errText = await res.text();
      errors.push(`Groq (${model}) (${res.status}): ${formatCleanAiError(errText)}`);
      if (res.status === 401 || res.status === 403) break;
    } catch (err) {
      errors.push(
        `Groq (${model}): ${err instanceof Error ? err.message : 'Network error'}`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(errors.join(' | ') || 'Groq Vision failed');
}

async function runVisionJsonPrompt(params: {
  imageBase64: string;
  imageMimeType: string;
  prompt: string;
  deadlineMs: number;
  cluesForRateError?: ExtractedPhotoClues;
}): Promise<{ parsed: Record<string, unknown>; providerUsed: string; modelUsed: string }> {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const errors: string[] = [];

  if (isConfiguredApiKey(geminiKey)) {
    try {
      const { parsed, modelUsed } = await generateGeminiJsonWithCascade({
        apiKey: geminiKey,
        temperature: 0.1,
        hasBinaryAttachment: true,
        deadlineMs: Math.min(params.deadlineMs, Date.now() + 22_000),
        parts: [
          {
            inlineData: {
              mimeType: params.imageMimeType,
              data: params.imageBase64,
            },
          },
          { text: params.prompt },
        ],
      });
      return { parsed, providerUsed: 'gemini', modelUsed };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Gemini Vision failed');
    }
  }

  if (isConfiguredApiKey(groqKey) && params.deadlineMs - Date.now() > 2000) {
    try {
      const { parsed, modelUsed } = await callGroqVisionJson({
        apiKey: groqKey,
        imageBase64: params.imageBase64,
        imageMimeType: params.imageMimeType,
        prompt: params.prompt,
        deadlineMs: params.deadlineMs,
      });
      return { parsed, providerUsed: 'groq', modelUsed };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Groq Vision failed');
    }
  }

  const combinedErr = errors.join(' | ') || 'No Vision AI API key configured.';
  const rateInfo = extractRateLimitCooldown(combinedErr);
  if (rateInfo.isRateLimited) {
    throw new VisionRateLimitError(
      `AI rate limit reached. Paused matching — retry in ~${rateInfo.retryAfterSeconds}s or match manually.`,
      rateInfo.retryAfterSeconds,
      params.cluesForRateError
    );
  }

  throw new Error(combinedErr);
}

/**
 * Two-stage vision matcher:
 * 1) Read label/packaging text from the photo alone (never sends all 151+ catalog items).
 * 2) Deterministically shortlist up to 15 likely products.
 * 3) Unless OCR SKU/ISBN match is already decisive, pick from ONLY that shortlist.
 */
export async function matchProductPhotoTwoStage(params: {
  imageBase64: string;
  imageMimeType: string;
  catalog: CatalogImageMatchTarget[];
  maxShortlist?: number;
  deadlineMs?: number;
}): Promise<TwoStageVisionMatchResult> {
  const deadlineMs = params.deadlineMs ?? Date.now() + 48_000;
  const maxShortlist = Math.min(20, Math.max(5, params.maxShortlist ?? 15));

  const stage1Prompt = `You are inspecting a product photograph for an Indian bookstore and stationery store.
Read all printed or embossed text visible on the item, cover, box, label, or barcode.
Return ONLY a strict JSON object with these keys:
- "ocrText": string (key readable words on the product package/cover)
- "brand": string (manufacturer or publisher name, or "")
- "productName": string (item name / book title inferred from visible text, or "")
- "packSize": string (e.g. "15ml", "100g", "12 pcs", "200 pages", or "")
- "skuOrCode": string (product code / item number if printed, or "")
- "isbn": string (ISBN digits if visible on a book, or "")
- "variant": string (color, tip size, nib, style, shade if visible, or "")
- "summary": string (brief 1-line description of what is in the photo)`;

  const stage1 = await runVisionJsonPrompt({
    imageBase64: params.imageBase64,
    imageMimeType: params.imageMimeType,
    prompt: stage1Prompt,
    deadlineMs: Math.min(deadlineMs, Date.now() + 25_000),
  });

  const cleanField = (val: unknown) => (typeof val === 'string' ? val.trim() : '');
  const clues: ExtractedPhotoClues = {
    ocrText: cleanField(stage1.parsed.ocrText),
    brand: cleanField(stage1.parsed.brand),
    productName: cleanField(stage1.parsed.productName),
    packSize: cleanField(stage1.parsed.packSize),
    skuOrCode: cleanField(stage1.parsed.skuOrCode),
    isbn: cleanField(stage1.parsed.isbn),
    variant: cleanField(stage1.parsed.variant),
    summary: cleanField(stage1.parsed.summary),
  };

  const shortlist = shortlistCatalogProducts(clues, params.catalog, maxShortlist);
  const shortlistedMeta = shortlist.map((s) => ({
    id: s.id,
    title: s.title,
    sku: s.sku ?? null,
    brand: s.brand ?? null,
    pack_size: s.pack_size ?? null,
    shortlistScore: s.shortlistScore,
  }));

  if (shortlist.length === 0) {
    return {
      matchedProductId: null,
      confidence: 'low',
      reason: 'No catalog products available to match.',
      clues,
      shortlisted: [],
      providerUsed: stage1.providerUsed,
      modelUsed: stage1.modelUsed,
      stageUsed: 'ocr_only_deterministic',
    };
  }

  // If OCR read an exact SKU/ISBN with a decisive lead, avoid a 2nd AI round-trip
  const top = shortlist[0];
  const second = shortlist[1];
  if (
    top.shortlistScore >= 120 &&
    (!second || top.shortlistScore - second.shortlistScore >= 30)
  ) {
    return {
      matchedProductId: top.id,
      confidence: 'high',
      reason: `Read ${top.matchReasons.join(', ')} from photo and matched directly.`,
      clues,
      shortlisted: shortlistedMeta,
      providerUsed: stage1.providerUsed,
      modelUsed: stage1.modelUsed,
      stageUsed: 'ocr_only_deterministic',
    };
  }

  // Stage 3: Vision picks from ONLY the bounded shortlist (<= 15 products)
  const shortlistJson = shortlist.map((item, idx) => ({
    index: idx + 1,
    id: item.id,
    title: item.title,
    brand: item.brand || '',
    sku: item.sku || '',
    pack_size: item.pack_size || '',
    missing_image: item.imagesCount === 0,
  }));

  const stage2Prompt = `Look carefully at the product photo and its packaging details (brand, title, colour/shade, pack size).
Pick the single best matching product from this SHORTLIST of ${shortlistJson.length} candidates (NEVER invent an ID outside this list; return null if none clearly matches).

Extracted text clues:
- Product: "${clues.productName || clues.ocrText}"
- Brand: "${clues.brand}"
- Pack/Size: "${clues.packSize}"
- Variant/Color: "${clues.variant}"

Shortlisted candidates:
${JSON.stringify(shortlistJson, null, 2)}

Return ONLY a strict JSON object:
{
  "matchedProductId": string | null,
  "confidence": "high" | "medium" | "low",
  "reason": string
}`;

  const stage2 = await runVisionJsonPrompt({
    imageBase64: params.imageBase64,
    imageMimeType: params.imageMimeType,
    prompt: stage2Prompt,
    deadlineMs,
    cluesForRateError: clues,
  });

  const rawPickedId =
    typeof stage2.parsed.matchedProductId === 'string'
      ? stage2.parsed.matchedProductId.trim()
      : '';
  const validIds = new Set(shortlist.map((s) => s.id));
  const matchedProductId = rawPickedId && validIds.has(rawPickedId) ? rawPickedId : null;

  const rawConf = String(stage2.parsed.confidence || '').toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    rawConf === 'high' ? 'high' : rawConf === 'medium' ? 'medium' : 'low';

  return {
    matchedProductId,
    confidence: matchedProductId ? confidence : 'low',
    reason:
      (typeof stage2.parsed.reason === 'string' && stage2.parsed.reason.trim()) ||
      (matchedProductId
        ? 'Matched against shortlisted catalog candidates.'
        : 'No candidate in the shortlist matched the photo confidently.'),
    clues,
    shortlisted: shortlistedMeta,
    providerUsed: `${stage1.providerUsed}->${stage2.providerUsed}`,
    modelUsed: `${stage1.modelUsed} | ${stage2.modelUsed}`,
    stageUsed: 'ocr_plus_shortlist_vision',
  };
}
