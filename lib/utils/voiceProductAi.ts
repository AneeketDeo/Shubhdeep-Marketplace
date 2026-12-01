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
  assistantReply: string;
};

export function isConfiguredApiKey(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (/^your_/i.test(trimmed) || trimmed.includes('your_groq') || trimmed.includes('your_gemini')) {
    return false;
  }
  return trimmed.length >= 10;
}

export function parseAiJsonObject(text: string): Record<string, unknown> {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonSlice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;

  return JSON.parse(jsonSlice) as Record<string, unknown>;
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

  return {
    title,
    description,
    price,
    mrp,
    stock,
    category_id: matchedCat?.id,
    category_name: matchedCat?.name,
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
        return parsed.error.message.split('\n')[0].slice(0, 220);
      }
    }
  } catch {
    // Ignore JSON parse fallback
  }

  return trimmed.slice(0, 220);
}

export function extractProductLocallyFromTranscript(
  transcript: string,
  categories: SimpleCategory[]
): ExtractedProductFields {
  const clean = transcript.replace(/\s+/g, ' ').trim();

  // Extract MRP
  const mrpMatch = clean.match(/\b(?:m\.?r\.?p\.?|maximum retail price)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i);
  let mrp = mrpMatch ? Number(mrpMatch[1]) : undefined;

  // Extract selling price
  const priceMatch =
    clean.match(/\b(?:selling\s+price|price|rate|cost)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i) ||
    clean.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ||
    clean.match(/(\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.?|inr)\b/i);
  const price = priceMatch ? Number(priceMatch[1]) : undefined;

  if (mrp !== undefined && price !== undefined && mrp < price) {
    mrp = undefined;
  }

  // Extract stock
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

  // Extract category
  const catExplicitMatch = clean.match(/\bcategory\s*(?:is|:|=)?\s*([a-zA-Z0-9 &/-]{2,40})/i);
  let matchedCat = catExplicitMatch
    ? matchCategory(catExplicitMatch[1], categories)
    : undefined;
  if (!matchedCat) {
    matchedCat = categories.find((c) =>
      clean.toLowerCase().includes(c.name.toLowerCase())
    );
  }

  // Strip numeric/category commands cleanly to form title & description
  const stripped = clean
    .replace(/\b(?:selling\s+price|price|rate|cost)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d{1,2})?\s*(?:rupees|rs\.?|inr)?/gi, '')
    .replace(/\b(?:m\.?r\.?p\.?|maximum retail price)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d{1,2})?\s*(?:rupees|rs\.?|inr)?/gi, '')
    .replace(/\b(?:stock|qty|quantity|inventory)\s*(?:is|of|:|=)?\s*\d+\s*(?:pieces|pcs|units|items|packs|packets|boxes)?/gi, '')
    .replace(/\b\d+\s*(?:pieces|pcs|units|items|packs|packets|boxes)\b/gi, '')
    .replace(/\bcategory\s*(?:is|:|=)?\s*[a-zA-Z0-9 &/-]{2,40}/gi, '')
    .replace(/\bout of stock\b/gi, '')
    .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const rawTitle = stripped.split(/[,.]/)[0]?.trim() || clean.slice(0, 60).trim();
  const title = rawTitle ? rawTitle.slice(0, 90) : undefined;
  const description = clean || title;

  return normalizeExtractedProduct(
    {
      title,
      description,
      price,
      mrp,
      stock,
      category_id: matchedCat?.id,
      category_name: matchedCat?.name,
    },
    categories
  );
}

export async function transcribeWithGroqWhisper(
  apiKey: string,
  audioBlob: Blob,
  fileName = 'dictation.webm'
): Promise<string> {
  const models = ['whisper-large-v3-turbo', 'whisper-large-v3'];
  let lastError = 'Groq Whisper transcription failed';

  for (const model of models) {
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
    } else {
      const errText = await res.text();
      lastError = `Groq Whisper (${model}) failed (${res.status}): ${formatCleanAiError(errText)}`;
      if (res.status === 401 || res.status === 403) break;
    }
  }

  throw new Error(lastError);
}

export async function extractWithGroqLlm(
  apiKey: string,
  transcript: string,
  categories: SimpleCategory[]
): Promise<{ product: ExtractedProductFields; transcript: string }> {
  const systemPrompt = buildExtractionSystemPrompt(categories);
  const candidateModels = Array.from(
    new Set(
      [
        (process.env.GROQ_MODEL || '').trim(),
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
      ].filter(Boolean)
    )
  );

  let lastError = 'Groq extraction failed';

  for (const model of candidateModels) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Admin dictation transcript:\n"${transcript}"`,
          },
        ],
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content || '{}';
      const parsed = parseAiJsonObject(content);

      return {
        transcript,
        product: normalizeExtractedProduct(parsed, categories),
      };
    }

    const errText = await res.text();
    lastError = `Groq (${model}) failed (${res.status}): ${formatCleanAiError(errText)}`;
    if (res.status === 401 || res.status === 403) break;
  }

  throw new Error(lastError);
}

async function discoverGeminiFlashModel(apiKey: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const candidates = (data.models || []).filter((m) =>
      m.supportedGenerationMethods?.includes('generateContent')
    );
    const preferred =
      candidates.find((m) => /flash/i.test(m.name || '')) || candidates[0];
    return preferred?.name ? preferred.name.replace(/^models\//, '') : null;
  } catch {
    return null;
  }
}

async function callGeminiModel(params: {
  apiKey: string;
  model: string;
  parts: Array<Record<string, unknown>>;
}): Promise<{ ok: true; data: any } | { ok: false; status: number; message: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: params.parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (res.ok) {
    return { ok: true, data: await res.json() };
  }

  const errText = await res.text();
  return {
    ok: false,
    status: res.status,
    message: `Gemini (${params.model}) failed (${res.status}): ${formatCleanAiError(errText)}`,
  };
}

export async function extractWithGemini(params: {
  apiKey: string;
  transcript?: string;
  audioBuffer?: Buffer;
  audioMimeType?: string;
  categories: SimpleCategory[];
}): Promise<{ product: ExtractedProductFields; transcript: string }> {
  const systemPrompt = buildExtractionSystemPrompt(params.categories);
  const parts: Array<Record<string, unknown>> = [];

  if (params.audioBuffer && params.audioBuffer.length > 0) {
    parts.push({
      inlineData: {
        mimeType: params.audioMimeType || 'audio/webm',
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

  const candidateModels = Array.from(
    new Set(
      [
        (process.env.GEMINI_MODEL || '').trim(),
        'gemini-3.8-flash',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
      ].filter(Boolean)
    )
  );

  let lastError = 'Gemini extraction failed';
  let sawOnly404 = true;

  for (const model of candidateModels) {
    const attempt = await callGeminiModel({
      apiKey: params.apiKey,
      model,
      parts,
    });

    if (attempt.ok) {
      const content =
        attempt.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const parsed = parseAiJsonObject(content);
      const resolvedTranscript =
        (typeof parsed.transcript === 'string' && parsed.transcript.trim()) ||
        params.transcript ||
        '';

      return {
        transcript: resolvedTranscript,
        product: normalizeExtractedProduct(parsed, params.categories),
      };
    }

    lastError = attempt.message;
    if (attempt.status !== 404) {
      sawOnly404 = false;
    }
    if (attempt.status === 401 || attempt.status === 403) {
      break;
    }
  }

  // If all hardcoded models returned 404, query Gemini models endpoint to discover any available model
  if (sawOnly404) {
    const discovered = await discoverGeminiFlashModel(params.apiKey);
    if (discovered && !candidateModels.includes(discovered)) {
      const retry = await callGeminiModel({
        apiKey: params.apiKey,
        model: discovered,
        parts,
      });
      if (retry.ok) {
        const content =
          retry.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        const parsed = parseAiJsonObject(content);
        const resolvedTranscript =
          (typeof parsed.transcript === 'string' && parsed.transcript.trim()) ||
          params.transcript ||
          '';
        return {
          transcript: resolvedTranscript,
          product: normalizeExtractedProduct(parsed, params.categories),
        };
      }
      lastError = retry.message;
    }
  }

  throw new Error(lastError);
}
