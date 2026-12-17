export type SimpleCategory = {
  id: string;
  name: string;
};

export type ExtractedProductFields = {
  title?: string;
  description?: string;
  price?: number;
  mrp?: number;
  stock?: number;
  category_id?: string;
  category_name?: string;
  subcategory?: string;
  publication?: string;
  author?: string;
  isbn?: string;
  brand?: string;
  sku?: string;
  subject?: string;
  language?: string;
  pack_size?: string;
  assistantReply: string;
};

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
const groqModelCache = new Map<
  string,
  { expiresAt: number; chatModels: string[]; whisperModels: string[] }
>();
const geminiModelCache = new Map<
  string,
  { expiresAt: number; models: string[] }
>();

export function isConfiguredApiKey(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (/^your_/i.test(trimmed) || trimmed.includes('your_groq') || trimmed.includes('your_gemini')) {
    return false;
  }
  return trimmed.length >= 10;
}

export function parseAiJsonObject(text: string): Record<string, unknown> {
  const withoutThink = text
    .trim()
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*?(?=\{)/gi, '')
    .trim();

  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : withoutThink)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const jsonSlice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;

  try {
    return JSON.parse(jsonSlice) as Record<string, unknown>;
  } catch {
    // Recover from harmless trailing commas before } or ] emitted by some models
    const repaired = jsonSlice.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(repaired) as Record<string, unknown>;
  }
}

function parseNumericField(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹$,\s]/g, '').trim();
    if (!cleaned) return undefined;
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return undefined;
}

export function matchCategory(
  rawIdOrName: unknown,
  categories: SimpleCategory[]
): SimpleCategory | undefined {
  if (!rawIdOrName || categories.length === 0) return undefined;
  const query = String(rawIdOrName).trim().toLowerCase();
  if (!query) return undefined;

  const exactId = categories.find((c) => c.id.toLowerCase() === query);
  if (exactId) return exactId;

  const exactName = categories.find((c) => c.name.toLowerCase() === query);
  if (exactName) return exactName;

  const partial = categories.find(
    (c) =>
      c.name.toLowerCase().includes(query) || query.includes(c.name.toLowerCase())
  );
  return partial;
}

export function normalizeExtractedProduct(
  raw: Record<string, unknown>,
  categories: SimpleCategory[]
): ExtractedProductFields {
  const title =
    typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined;
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim()
      : undefined;

  const parsedPrice = parseNumericField(raw.price);
  const price =
    parsedPrice !== undefined && parsedPrice > 0
      ? Math.round(parsedPrice * 100) / 100
      : undefined;

  const parsedMrp = parseNumericField(raw.mrp);
  let mrp =
    parsedMrp !== undefined && parsedMrp > 0
      ? Math.round(parsedMrp * 100) / 100
      : undefined;
  if (mrp !== undefined && price !== undefined && mrp < price) {
    mrp = undefined;
  }

  const parsedStock = parseNumericField(raw.stock);
  const stock =
    parsedStock !== undefined && parsedStock >= 0
      ? Math.floor(parsedStock)
      : undefined;

  const matchedCat =
    matchCategory(raw.category_id, categories) ||
    matchCategory(raw.category_name, categories) ||
    matchCategory(raw.category, categories);

  const missing: string[] = [];
  if (!title) missing.push('title');
  if (!description) missing.push('description');
  if (price === undefined) missing.push('price');
  if (stock === undefined) missing.push('stock');
  if (!matchedCat) missing.push('category');

  const fallbackReply =
    missing.length === 0
      ? `Filled all fields for "${title}". Please upload product image(s) manually and click Create Product.`
      : `Filled detected fields${title ? ` for "${title}"` : ''}. Still needed: ${missing.join(', ')}, plus product image upload.`;

  const assistantReply =
    typeof raw.assistantReply === 'string' && raw.assistantReply.trim()
      ? raw.assistantReply.trim()
      : fallbackReply;

  const cleanStr = (v: unknown, max = 80) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

  return {
    title,
    description,
    price,
    mrp,
    stock,
    category_id: matchedCat?.id,
    category_name: matchedCat?.name,
    subcategory: cleanStr(raw.subcategory, 64),
    publication: cleanStr(raw.publication ?? raw.publisher, 96),
    author: cleanStr(raw.author, 96),
    isbn: cleanStr(raw.isbn, 32),
    brand: cleanStr(raw.brand, 64),
    sku: cleanStr(raw.sku, 48),
    subject: cleanStr(raw.subject, 64),
    language: cleanStr(raw.language, 40),
    pack_size: cleanStr(raw.pack_size, 48),
    assistantReply,
  };
}

function buildExtractionSystemPrompt(categories: SimpleCategory[]): string {
  const catList =
    categories.length > 0
      ? categories.map((c) => `- "${c.name}" (id: "${c.id}")`).join('\n')
      : '- No categories provided';

  return `You are a voice-to-product assistant for Shubhdeep Marketplace, an Indian stationery and educational book store.
Extract structured e-commerce product fields from the store admin's dictated transcript or audio.
Return ONLY a strict JSON object with these keys:
- "title": string | null (concise, clean product title in Title Case)
- "description": string | null (clear, well-written 1 to 3 sentence customer description based on the dictation)
- "price": number | null (selling price in Indian Rupees, numeric only)
- "mrp": number | null (maximum retail price in INR if mentioned; null if not mentioned; must be >= price if present)
- "stock": integer | null (available inventory units; if admin says "out of stock", use 0; null if omitted)
- "category_id": string | null (pick the single best matching category ID from the list below, or null if unclear)
- "category_name": string | null (matched category name from the list below)
- "subcategory": string | null (e.g. Gel Pens, Spiral Bound, Textbooks, Exam & Competitive Prep)
- "publication": string | null (for books: publisher/publication name if mentioned)
- "author": string | null (book author if mentioned)
- "isbn": string | null (ISBN if mentioned)
- "brand": string | null (stationery brand if mentioned)
- "subject": string | null (academic subject if mentioned)
- "language": string | null (book language if mentioned)
- "pack_size": string | null (pack count or page count if mentioned)
- "assistantReply": string (brief 1-sentence confirmation summarizing what was extracted and reminding the admin to upload images manually)

Available store categories:
${catList}

Never invent prices or stock counts that were not dictated. Use null for missing numeric fields. Do not include markdown or em dashes.`;
}

export function formatCleanAiError(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'AI extraction encountered an unexpected error.';

  try {
    const jsonStart = trimmed.indexOf('{');
    if (jsonStart !== -1) {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: { message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        return parsed.error.message.split('\n')[0].slice(0, 240);
      }
    }
  } catch {
    // Ignore JSON parse fallback
  }

  return trimmed.slice(0, 240);
}

export function extractProductLocallyFromTranscript(
  transcript: string,
  categories: SimpleCategory[]
): ExtractedProductFields {
  const clean = transcript.replace(/\s+/g, ' ').trim();

  const mrpMatch = clean.match(
    /\b(?:m\.?r\.?p\.?|maximum retail price)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i
  );
  let mrp = mrpMatch ? Number(mrpMatch[1]) : undefined;

  const priceMatch =
    clean.match(
      /\b(?:selling\s+price|price|rate|cost)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i
    ) ||
    clean.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ||
    clean.match(/(\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.?|inr)\b/i);
  const price = priceMatch ? Number(priceMatch[1]) : undefined;

  if (mrp !== undefined && price !== undefined && mrp < price) {
    mrp = undefined;
  }

  let stock: number | undefined;
  if (/\bout of stock\b/i.test(clean)) {
    stock = 0;
  } else {
    const stockMatch =
      clean.match(/\b(?:stock|qty|quantity|inventory)\s*(?:is|of|:|=)?\s*(\d+)\b/i) ||
      clean.match(/\b(\d+)\s*(?:pieces|pcs|units|items|packs|packets|boxes)\b/i);
    if (stockMatch) {
      stock = Math.max(0, Math.floor(Number(stockMatch[1])));
    }
  }

  const catExplicitMatch = clean.match(/\bcategory\s*(?:is|:|=)?\s*([a-zA-Z0-9 &/-]{2,40})/i);
  let matchedCat = catExplicitMatch
    ? matchCategory(catExplicitMatch[1], categories)
    : undefined;
  if (!matchedCat) {
    matchedCat = categories.find((c) =>
      clean.toLowerCase().includes(c.name.toLowerCase())
    );
  }

  const stripped = clean
    .replace(
      /\b(?:selling\s+price|price|rate|cost)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d{1,2})?\s*(?:rupees|rs\.?|inr)?/gi,
      ''
    )
    .replace(
      /\b(?:m\.?r\.?p\.?|maximum retail price)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d{1,2})?\s*(?:rupees|rs\.?|inr)?/gi,
      ''
    )
    .replace(
      /\b(?:stock|qty|quantity|inventory)\s*(?:is|of|:|=)?\s*\d+\s*(?:pieces|pcs|units|items|packs|packets|boxes)?/gi,
      ''
    )
    .replace(/\b\d+\s*(?:pieces|pcs|units|items|packs|packets|boxes)\b/gi, '')
    .replace(/\bcategory\s*(?:is|:|=)?\s*[a-zA-Z0-9 &/-]{2,40}/gi, '')
    .replace(/\bout of stock\b/gi, '')
    .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const rawTitle = stripped.split(/[,.]/)[0]?.trim() || clean.slice(0, 60).trim();
  const title = rawTitle ? rawTitle.slice(0, 90) : undefined;
  const description = clean || title;

  const pubMatch = clean.match(
    /\b(?:publication|publisher|published by)\s*(?:is|:|=)?\s*([a-zA-Z0-9 &.'-]{2,60}?)(?=[,.]|\bauthor\b|\bisbn\b|\bprice\b|\bmrp\b|\bstock\b|$)/i
  );
  const authorMatch = clean.match(
    /\b(?:author|by)\s*(?:is|:|=)?\s*([a-zA-Z0-9 &.'-]{2,60}?)(?=[,.]|\bpublication\b|\bisbn\b|\bprice\b|\bmrp\b|\bstock\b|$)/i
  );
  const isbnMatch = clean.match(/\bisbn\s*(?:is|:|=)?\s*([0-9Xx-]{10,17})\b/i);
  const brandMatch = clean.match(
    /\b(?:brand)\s*(?:is|:|=)?\s*([a-zA-Z0-9 &.'-]{2,40}?)(?=[,.]|\bprice\b|\bmrp\b|\bstock\b|$)/i
  );
  const subcatMatch = clean.match(
    /\b(?:subcategory|sub-category)\s*(?:is|:|=)?\s*([a-zA-Z0-9 &/-]{2,45}?)(?=[,.]|\bprice\b|\bmrp\b|\bstock\b|$)/i
  );

  return normalizeExtractedProduct(
    {
      title,
      description,
      price,
      mrp,
      stock,
      category_id: matchedCat?.id,
      category_name: matchedCat?.name,
      publication: pubMatch?.[1]?.trim(),
      author: authorMatch?.[1]?.trim(),
      isbn: isbnMatch?.[1]?.trim(),
      brand: brandMatch?.[1]?.trim(),
      subcategory: subcatMatch?.[1]?.trim(),
    },
    categories
  );
}

/**
 * Discovers the exact Whisper and Chat models enabled for this Groq API key via
 * Groq's OpenAI-compatible GET /openai/v1/models endpoint.
 */
export async function discoverGroqModels(apiKey: string): Promise<{
  chatModels: string[];
  whisperModels: string[];
}> {
  const cacheKey = apiKey.slice(-8);
  const cached = groqModelCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { chatModels: cached.chatModels, whisperModels: cached.whisperModels };
  }

  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      return { chatModels: [], whisperModels: [] };
    }
    const data = (await res.json()) as {
      data?: Array<{ id?: string; active?: boolean }>;
    };

    const allIds = (data.data || [])
      .filter((m) => m.active !== false && Boolean(m.id))
      .map((m) => m.id!);

    const whisperPriority = ['whisper-large-v3-turbo', 'whisper-large-v3'];
    const whisperModels = [
      ...whisperPriority.filter((id) => allIds.includes(id)),
      ...allIds.filter((id) => /whisper/i.test(id) && !whisperPriority.includes(id)),
    ];

    const chatPriority = [
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
    ];
    const excludedChat = /whisper|guard|tts|playai|orpheus|safeguard/i;
    const availableChat = allIds.filter((id) => !excludedChat.test(id));
    const chatModels = [
      ...chatPriority.filter((id) => availableChat.includes(id)),
      ...availableChat.filter((id) => !chatPriority.includes(id)),
    ];

    groqModelCache.set(cacheKey, {
      expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
      chatModels,
      whisperModels,
    });

    return { chatModels, whisperModels };
  } catch {
    return { chatModels: [], whisperModels: [] };
  }
}

export async function transcribeWithGroqWhisper(
  apiKey: string,
  audioBlob: Blob,
  fileName = 'dictation.webm'
): Promise<string> {
  const discovered = await discoverGroqModels(apiKey);
  const models =
    discovered.whisperModels.length > 0
      ? discovered.whisperModels
      : ['whisper-large-v3-turbo', 'whisper-large-v3'];

  const errors: string[] = [];

  for (const model of models.slice(0, 3)) {
    const form = new FormData();
    form.append('file', audioBlob, fileName);
    form.append('model', model);
    form.append('language', 'en');
    form.append(
      'prompt',
      'Shubhdeep stationery product dictation: notebook, pen, gel, spiral, MRP, rupees, stock quantity.'
    );

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });

    if (res.ok) {
      const data = (await res.json()) as { text?: string };
      const text = (data.text || '').trim();
      if (text) return text;
      errors.push(`Groq Whisper (${model}): empty transcript`);
    } else {
      const errText = await res.text();
      errors.push(`Groq Whisper (${model}) (${res.status}): ${formatCleanAiError(errText)}`);
      if (res.status === 401 || res.status === 403) break;
    }
  }

  throw new Error(errors.join(' | ') || 'Groq Whisper transcription failed');
}

export async function extractWithGroqLlm(
  apiKey: string,
  transcript: string,
  categories: SimpleCategory[]
): Promise<{ product: ExtractedProductFields; transcript: string; modelUsed: string }> {
  const systemPrompt = buildExtractionSystemPrompt(categories);
  const discovered = await discoverGroqModels(apiKey);

  const configuredOverride = (process.env.GROQ_MODEL || '').trim();
  const fallbackDefaults = [
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'llama-3.1-8b-instant',
  ];
  const baseCandidates =
    discovered.chatModels.length > 0 ? discovered.chatModels : fallbackDefaults;

  const candidateModels = Array.from(
    new Set([configuredOverride, ...baseCandidates].filter(Boolean))
  ).slice(0, 5);

  const errors: string[] = [];

  for (const model of candidateModels) {
    // Try with JSON response_format first; if model rejects 400 response_format, retry without it
    for (const useJsonMode of [true, false]) {
      const bodyPayload: Record<string, unknown> = {
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Admin dictation transcript:\n"${transcript}"`,
          },
        ],
      };
      if (useJsonMode) {
        bodyPayload.response_format = { type: 'json_object' };
      }

      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content || '{}';
        const parsed = parseAiJsonObject(content);

        return {
          transcript,
          modelUsed: model,
          product: normalizeExtractedProduct(parsed, categories),
        };
      }

      const errText = await res.text();
      const cleanErr = formatCleanAiError(errText);
      if (useJsonMode && res.status === 400 && /response_format|json/i.test(cleanErr)) {
        continue;
      }

      errors.push(`Groq (${model}) (${res.status}): ${cleanErr}`);
      break;
    }
  }

  throw new Error(errors.join(' | ') || 'Groq extraction failed');
}

export const LATEST_GEMINI_CASCADE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-3-flash',
  'gemini-3-flash-preview',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-pro-latest',
  'gemini-3.5-pro',
  'gemini-3-pro',
  'gemini-3-pro-preview',
  'gemma-3-27b-it',
  'gemma-3-12b-it',
  'gemma-3-4b-it',
];

const EXCLUDED_GEMINI_MODEL_RE =
  /(?:^|-)(?:tts|imagen|veo|lyria|embedding|aqa|robotics|computer-use|native-audio|live|deep-research|bisheng|image-generation|image-preview)(?:-|$)|-image$/i;

const LEGACY_GEMINI_MODEL_RE = /^gemini-(?:1\.|2\.0|2\.5)/i;

/**
 * Discovers active Gemini & Gemma models supporting generateContent for this API key via
 * Google's GET /v1beta/models endpoint, prioritizing latest 3.5/3.8/4 models per docs
 * and placing deprecated 2.x models strictly at the tail.
 */
export async function discoverGeminiModels(apiKey: string): Promise<string[]> {
  const cacheKey = apiKey.slice(-8);
  const cached = geminiModelCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.models;
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    const rawNames = (data.models || [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => (m.name || '').replace(/^models\//, ''))
      .filter((id) => Boolean(id) && !EXCLUDED_GEMINI_MODEL_RE.test(id));

    const priorityMatches = LATEST_GEMINI_CASCADE_MODELS.filter((id) => rawNames.includes(id));
    const otherModernGemini = rawNames.filter(
      (id) =>
        /^gemini-/i.test(id) &&
        !LEGACY_GEMINI_MODEL_RE.test(id) &&
        !LATEST_GEMINI_CASCADE_MODELS.includes(id)
    );
    const otherGemma = rawNames.filter(
      (id) => /^gemma-/i.test(id) && !LATEST_GEMINI_CASCADE_MODELS.includes(id)
    );
    const legacyGemini = rawNames.filter(
      (id) => LEGACY_GEMINI_MODEL_RE.test(id) && !LATEST_GEMINI_CASCADE_MODELS.includes(id)
    );

    const ordered = [
      ...priorityMatches,
      ...otherModernGemini,
      ...otherGemma,
      ...legacyGemini,
    ];

    geminiModelCache.set(cacheKey, {
      expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
      models: ordered,
    });
    return ordered;
  } catch {
    return [];
  }
}

async function callGeminiModel(params: {
  apiKey: string;
  model: string;
  parts: Array<Record<string, unknown>>;
  useJsonMime: boolean;
  temperature: number;
  timeoutMs: number;
}): Promise<
  | { ok: true; data: any }
  | { ok: false; status: number; message: string; retryAfterMs?: number }
> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const generationConfig: Record<string, unknown> = { temperature: params.temperature };
  if (params.useJsonMime) {
    generationConfig.responseMimeType = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: params.parts }],
        generationConfig,
      }),
    });

    if (res.ok) {
      return { ok: true, data: await res.json() };
    }

    const errText = await res.text();
    const retryAfterRaw = res.headers?.get?.('retry-after');
    const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
    const retryAfterMs =
      Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(Math.round(retryAfterSec * 1000), 3000)
        : undefined;
    return {
      ok: false,
      status: res.status,
      retryAfterMs,
      message: `Gemini (${params.model}) (${res.status}): ${formatCleanAiError(errText)}`,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 504,
      message: `Gemini (${params.model}): ${
        isAbort
          ? 'Request timed out'
          : err instanceof Error
            ? err.message
            : 'Network failure'
      }`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Full LLM cascading caller across all discovered and latest documented Gemini models.
 * Automatically handles deprecated 404s, temporary 503/429 spikes, gated-tier 403s,
 * JSON-mode 400 incompatibilities, and malformed non-JSON outputs.
 */
export async function generateGeminiJsonWithCascade(params: {
  apiKey: string;
  parts: Array<Record<string, unknown>>;
  temperature?: number;
  hasBinaryAttachment?: boolean;
  perAttemptTimeoutMs?: number;
  maxTotalMs?: number;
  deadlineMs?: number;
  onBeforeAttempt?: () => Promise<boolean> | boolean;
}): Promise<{ parsed: Record<string, unknown>; modelUsed: string }> {
  const cascadeStart = Date.now();
  const baseAttemptTimeoutMs = params.perAttemptTimeoutMs ?? (params.hasBinaryAttachment ? 8_500 : 8_000);
  const maxTotalMs = params.maxTotalMs ?? 45_000;
  const effectiveDeadline =
    params.deadlineMs !== undefined
      ? Math.min(params.deadlineMs, cascadeStart + maxTotalMs)
      : cascadeStart + maxTotalMs;
  const temperature = params.temperature ?? 0.2;

  const discovered = await discoverGeminiModels(params.apiKey);
  const configuredOverride = (process.env.GEMINI_MODEL || '').trim();

  // Combine discovered active models with current documented defaults so deprecated
  // models never crowd out modern Gemini 3.5/3.6/3.8/4 tiers.
  const orderedPool =
    discovered.length > 0
      ? [
          ...discovered.filter((id) => !LEGACY_GEMINI_MODEL_RE.test(id)),
          ...LATEST_GEMINI_CASCADE_MODELS.filter((id) => !discovered.includes(id)),
          ...discovered.filter((id) => LEGACY_GEMINI_MODEL_RE.test(id)),
        ]
      : LATEST_GEMINI_CASCADE_MODELS;

  const candidateModels = Array.from(
    new Set([configuredOverride, ...orderedPool].filter(Boolean))
  ).slice(0, 20);

  const errors: string[] = [];
  const transientCandidates: string[] = [];
  let rateLimitHits = 0;
  let consecutiveTimeouts = 0;
  let totalTimeouts = 0;

  let budgetExhausted = false;

  const attemptModel = async (
    model: string
  ): Promise<{ parsed: Record<string, unknown>; modelUsed: string } | null> => {
    const isGemma = /^gemma-/i.test(model);
    const mimeModes = isGemma ? [false] : [true, false];

    for (const useJsonMime of mimeModes) {
      const remainingMs = effectiveDeadline - Date.now();
      if (remainingMs <= 1200) {
        return null;
      }

      if (params.onBeforeAttempt) {
        const allowed = await params.onBeforeAttempt();
        if (!allowed) {
          budgetExhausted = true;
          errors.push('AI call budget cap reached.');
          return null;
        }
      }

      const dynamicTimeout =
        consecutiveTimeouts >= 2 ? Math.min(baseAttemptTimeoutMs, 6_000) : baseAttemptTimeoutMs;

      const attempt = await callGeminiModel({
        apiKey: params.apiKey,
        model,
        parts: params.parts,
        useJsonMime,
        temperature,
        timeoutMs: Math.min(dynamicTimeout, Math.max(1500, remainingMs - 400)),
      });

      if (attempt.ok) {
        consecutiveTimeouts = 0;
        const content =
          attempt.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!content.trim()) {
          errors.push(`Gemini (${model}): empty response`);
          return null;
        }
        try {
          const parsed = parseAiJsonObject(content);
          return { parsed, modelUsed: model };
        } catch {
          errors.push(`Gemini (${model}): returned malformed JSON`);
          return null;
        }
      }

      if (
        useJsonMime &&
        attempt.status === 400 &&
        /response_mime_type|json|developer instruction/i.test(attempt.message)
      ) {
        continue;
      }

      errors.push(attempt.message);
      if (attempt.status === 504 || /timed out/i.test(attempt.message)) {
        consecutiveTimeouts += 1;
        totalTimeouts += 1;
      } else {
        consecutiveTimeouts = 0;
      }

      if (
        attempt.status === 401 ||
        (attempt.status === 403 &&
          /api_key_invalid|api key not valid|api key expired/i.test(attempt.message))
      ) {
        throw new Error(errors.join(' | '));
      }

      if (attempt.status === 429) {
        rateLimitHits += 1;
        transientCandidates.push(model);
        const backoff = Math.min(
          attempt.retryAfterMs ?? 500 * Math.pow(2, Math.min(rateLimitHits - 1, 2)),
          2200
        );
        if (effectiveDeadline - Date.now() > backoff + 2000) {
          await new Promise((resolve) => setTimeout(resolve, backoff));
        }
      } else if (attempt.status === 503 || attempt.status === 504) {
        transientCandidates.push(model);
      }

      return null;
    }

    return null;
  };

  for (const model of candidateModels) {
    if (budgetExhausted) break;
    if (effectiveDeadline - Date.now() <= 1500) {
      errors.push('Cascade timeout budget reached before remaining models could run.');
      break;
    }
    const success = await attemptModel(model);
    if (success) return success;
    if (budgetExhausted) break;
    if (consecutiveTimeouts >= 3 || totalTimeouts >= 3) {
      errors.push('Stopped Gemini cascade after 3 model timeouts to preserve fallback budget.');
      break;
    }
  }

  // Brief retry once on top transient candidate if overload (503/429) hit without systemic timeouts
  if (
    !budgetExhausted &&
    consecutiveTimeouts < 3 &&
    totalTimeouts < 3 &&
    transientCandidates.length > 0 &&
    effectiveDeadline - Date.now() > 3500
  ) {
    await new Promise((resolve) => setTimeout(resolve, 650));
    const retryTarget = transientCandidates[0];
    const retrySuccess = await attemptModel(retryTarget);
    if (retrySuccess) return retrySuccess;
  }

  throw new Error(errors.join(' | ') || 'All Gemini models in cascade failed');
}

export async function extractWithGemini(params: {
  apiKey: string;
  transcript?: string;
  audioBuffer?: Buffer;
  audioMimeType?: string;
  categories: SimpleCategory[];
}): Promise<{ product: ExtractedProductFields; transcript: string; modelUsed: string }> {
  const systemPrompt = buildExtractionSystemPrompt(params.categories);
  const parts: Array<Record<string, unknown>> = [];

  if (params.audioBuffer && params.audioBuffer.length > 0) {
    parts.push({
      inlineData: {
        mimeType: params.audioMimeType || 'audio/mp3',
        data: params.audioBuffer.toString('base64'),
      },
    });
    parts.push({
      text: `${systemPrompt}\n\nAlso include a "transcript" string field in the JSON containing the exact words spoken in the audio.${
        params.transcript ? ` Browser live caption hint: "${params.transcript}".` : ''
      }`,
    });
  } else {
    parts.push({
      text: `${systemPrompt}\n\nAdmin dictation transcript:\n"${params.transcript || ''}"`,
    });
  }

  const { parsed, modelUsed } = await generateGeminiJsonWithCascade({
    apiKey: params.apiKey,
    parts,
    temperature: 0.2,
    hasBinaryAttachment: Boolean(params.audioBuffer && params.audioBuffer.length > 0),
  });

  const resolvedTranscript =
    (typeof parsed.transcript === 'string' && parsed.transcript.trim()) ||
    params.transcript ||
    '';

  return {
    transcript: resolvedTranscript,
    modelUsed,
    product: normalizeExtractedProduct(parsed, params.categories),
  };
}
