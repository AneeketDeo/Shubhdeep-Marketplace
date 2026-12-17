import { downloadExternalImageSafely } from '@/lib/utils/safeImageDownloader';
import { createCompactWebCandidateThumbnail } from '@/lib/utils/webImageServerProcessor';
import {
  rankRawWebCandidates,
  RawWebImageCandidate,
  SearchAuthorityTier,
} from '@/lib/utils/webImageSearchProvider';
import {
  formatCleanAiError,
  generateGeminiJsonWithCascade,
  isConfiguredApiKey,
  parseAiJsonObject,
} from '@/lib/utils/voiceProductAi';
import { extractRateLimitCooldown } from '@/lib/utils/productImageVision';

export type VettedWebImageCandidate = {
  imageUrl: string;
  sourcePageUrl: string;
  domain: string;
  title: string;
  width: number;
  height: number;
  authorityTier: SearchAuthorityTier;
  verificationStatus: 'verified' | 'not_verified';
  visionNote: string;
  previewDataUrl: string;
};

export type DownloadedCandidateFrame = {
  raw: RawWebImageCandidate;
  width: number;
  height: number;
  previewDataUrl: string;
  thumbBase64: string;
  thumbMimeType: 'image/webp';
};

export type WebImageVettingResult = {
  candidates: VettedWebImageCandidate[];
  visionStatus: 'verified' | 'not_verified';
  aiAttemptsMade: number;
  visionRateLimited: boolean;
  retryAfterSeconds: number;
  visionSummary: string;
};

async function callGroqVisionMultiCandidate(params: {
  apiKey: string;
  frames: DownloadedCandidateFrame[];
  prompt: string;
  deadlineMs: number;
  onBeforeAttempt: () => Promise<boolean>;
}): Promise<{ parsed: Record<string, unknown>; modelUsed: string; budgetExhausted: boolean }> {
  const visionModels = ['qwen/qwen3.8-27b', 'meta-models/muse-spark-open'];
  const errors: string[] = [];

  for (const model of visionModels) {
    const remaining = params.deadlineMs - Date.now();
    if (remaining <= 1500) break;

    const allowed = await params.onBeforeAttempt();
    if (!allowed) {
      return { parsed: {}, modelUsed: model, budgetExhausted: true };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(10_000, remaining - 300));

    try {
      const contentParts: Array<Record<string, unknown>> = [
        { type: 'text', text: params.prompt },
        ...params.frames.map((frame) => ({
          type: 'image_url',
          image_url: {
            url: `data:${frame.thumbMimeType};base64,${frame.thumbBase64}`,
          },
        })),
      ];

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
          messages: [{ role: 'user', content: contentParts }],
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content || '{}';
        return { parsed: parseAiJsonObject(content), modelUsed: model, budgetExhausted: false };
      }

      const errText = await res.text().catch(() => '');
      errors.push(`Groq (${model}) (${res.status}): ${formatCleanAiError(errText)}`);
      if (res.status === 401 || res.status === 403) break;
    } catch (err) {
      errors.push(`Groq (${model}): ${err instanceof Error ? err.message : 'Network error'}`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(errors.join(' | ') || 'Groq Vision vetting failed.');
}

/**
 * Ranks Serper results (preferring manufacturer & distributor sites), safely pre-fetches
 * compact thumbnails via SSRF protection, runs Vision AI quality checks (counting every
 * actual HTTP request including retries and fallbacks), and keeps up to 4 candidates.
 *
 * When Vision AI is unavailable, capped, or rate-limited, returns up to 4 candidates labeled
 * `verificationStatus: 'not_verified'` rather than discarding paid search results.
 */
export async function vetWebImageCandidates(params: {
  product: {
    title: string;
    brand?: string | null;
    sku?: string | null;
    pack_size?: string | null;
  };
  rawCandidates: RawWebImageCandidate[];
  reserveAiAttempt: () => Promise<boolean>;
  maxCandidatesToReturn?: number;
  downloadCandidateFn?: typeof downloadExternalImageSafely;
}): Promise<WebImageVettingResult> {
  const maxReturn = Math.min(4, Math.max(1, params.maxCandidatesToReturn ?? 4));
  const downloadFn = params.downloadCandidateFn ?? downloadExternalImageSafely;
  const ranked = rankRawWebCandidates(params.rawCandidates, params.product.brand).slice(0, 8);

  if (ranked.length === 0) {
    return {
      candidates: [],
      visionStatus: 'not_verified',
      aiAttemptsMade: 0,
      visionRateLimited: false,
      retryAfterSeconds: 0,
      visionSummary: 'No suitable HTTPS non-stock candidates found in search results.',
    };
  }

  // Safely pre-download & resize candidates into tiny <=320px WebP thumbnails on server
  const downloadedFrames: DownloadedCandidateFrame[] = [];
  for (let i = 0; i < ranked.length && downloadedFrames.length < 6; i += 3) {
    const slice = ranked.slice(i, i + 3);
    const settled = await Promise.allSettled(
      slice.map(async (cand) => {
        const img = await downloadFn(cand.imageUrl, { timeoutMs: 5_000 });
        const thumb = await createCompactWebCandidateThumbnail(img.buffer, 320);
        if (Math.max(thumb.width, thumb.height) < 250) {
          throw new Error('Low resolution candidate skipped');
        }
        return {
          raw: {
            ...cand,
            // Preserve exact original URL from search results while noting real dimensions
            width: thumb.width,
            height: thumb.height,
          },
          width: thumb.width,
          height: thumb.height,
          previewDataUrl: thumb.dataUrl,
          thumbBase64: thumb.base64,
          thumbMimeType: thumb.mimeType,
        } as DownloadedCandidateFrame;
      })
    );

    for (const item of settled) {
      if (item.status === 'fulfilled' && downloadedFrames.length < 6) {
        downloadedFrames.push(item.value);
      }
    }
  }

  if (downloadedFrames.length === 0) {
    return {
      candidates: [],
      visionStatus: 'not_verified',
      aiAttemptsMade: 0,
      visionRateLimited: false,
      retryAfterSeconds: 0,
      visionSummary: 'Search candidate URLs failed safe download or real-image verification.',
    };
  }

  const fallbackNotVerified = (summary: string, aiAttemptsMade: number, rateLimited = false, retrySec = 0): WebImageVettingResult => ({
    candidates: downloadedFrames.slice(0, maxReturn).map((frame) => ({
      imageUrl: frame.raw.imageUrl,
      sourcePageUrl: frame.raw.sourcePageUrl,
      domain: frame.raw.domain,
      title: frame.raw.title,
      width: frame.width,
      height: frame.height,
      authorityTier: frame.raw.authorityTier,
      verificationStatus: 'not_verified',
      visionNote: summary,
      previewDataUrl: frame.previewDataUrl,
    })),
    visionStatus: 'not_verified',
    aiAttemptsMade,
    visionRateLimited: rateLimited,
    retryAfterSeconds: retrySec,
    visionSummary: summary,
  });

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();

  if (!isConfiguredApiKey(geminiKey) && !isConfiguredApiKey(groqKey)) {
    return fallbackNotVerified(
      'Not verified — Vision AI API key is unavailable. Review source, brand, colour & pack size manually.',
      0
    );
  }

  let actualAiAttempts = 0;
  let budgetExhausted = false;

  const trackedAttemptReserve = async (): Promise<boolean> => {
    const ok = await params.reserveAiAttempt();
    if (!ok) {
      budgetExhausted = true;
      return false;
    }
    actualAiAttempts += 1;
    return true;
  };

  const prompt = `You are inspecting ${downloadedFrames.length} candidate product images (numbered 1 to ${downloadedFrames.length} in attachment order) for an Indian book & stationery store.

Target Product:
- Title: "${params.product.title}"
- Brand: "${params.product.brand || 'Not specified'}"
- Pack Size / Spec: "${params.product.pack_size || 'Not specified'}"
- SKU: "${params.product.sku || 'Not specified'}"

Candidate domains (numbered 1 to ${downloadedFrames.length}):
${downloadedFrames
  .map(
    (f, idx) =>
      `${idx + 1}. domain=${f.raw.domain} (${f.raw.authorityTier}, ${f.width}x${f.height}px) title="${f.raw.title.slice(0, 80)}"`
  )
  .join('\n')}

Strict rejection rules — set "accepted": false if an image shows ANY of:
1. Wrong brand or completely different product
2. Wrong colour, shade, nib size, or variant compared to Target Title
3. Wrong pack size or quantity (e.g. single item vs pack of 10, 100ml vs 15ml)
4. Watermarks, stock stamps, promotional text banners/collages, or severe blurriness/poor quality

Return ONLY a strict JSON object:
{
  "verdicts": [
    {
      "index": 1,
      "accepted": true,
      "note": "Brief reason (max 15 words)"
    }
  ]
}`;

  const deadlineMs = Date.now() + 30_000;
  let parsedResponse: Record<string, unknown> | null = null;
  const errors: string[] = [];

  if (isConfiguredApiKey(geminiKey)) {
    try {
      const parts: Array<Record<string, unknown>> = [
        { text: prompt },
        ...downloadedFrames.map((f) => ({
          inlineData: {
            mimeType: f.thumbMimeType,
            data: f.thumbBase64,
          },
        })),
      ];
      const geminiRes = await generateGeminiJsonWithCascade({
        apiKey: geminiKey,
        parts,
        temperature: 0.1,
        hasBinaryAttachment: true,
        deadlineMs: Math.min(deadlineMs, Date.now() + 18_000),
        onBeforeAttempt: trackedAttemptReserve,
      });
      parsedResponse = geminiRes.parsed;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Gemini Vision vetting failed');
    }
  }

  if (!parsedResponse && !budgetExhausted && isConfiguredApiKey(groqKey) && deadlineMs - Date.now() > 2000) {
    try {
      const groqRes = await callGroqVisionMultiCandidate({
        apiKey: groqKey,
        frames: downloadedFrames,
        prompt,
        deadlineMs,
        onBeforeAttempt: trackedAttemptReserve,
      });
      if (!groqRes.budgetExhausted) {
        parsedResponse = groqRes.parsed;
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Groq Vision vetting failed');
    }
  }

  if (!parsedResponse) {
    const joinedErr = errors.join(' | ');
    const rateInfo = extractRateLimitCooldown(joinedErr);
    const summary = budgetExhausted
      ? 'Not verified — AI call cap reached. Showing top search candidates for manual review.'
      : rateInfo.isRateLimited
        ? 'Not verified — Vision AI rate limit reached. Showing unverified search candidates.'
        : 'Not verified — Vision AI temporarily unavailable. Please verify product details manually.';

    return fallbackNotVerified(
      summary,
      actualAiAttempts,
      rateInfo.isRateLimited,
      rateInfo.retryAfterSeconds
    );
  }

  const rawVerdicts = Array.isArray(parsedResponse.verdicts) ? parsedResponse.verdicts : [];
  const verdictByIdx = new Map<number, { accepted: boolean; note: string }>();

  for (const v of rawVerdicts as Array<Record<string, unknown>>) {
    const idx = Number(v.index);
    if (!Number.isFinite(idx) || idx < 1 || idx > downloadedFrames.length) continue;
    verdictByIdx.set(idx, {
      accepted: Boolean(v.accepted),
      note: typeof v.note === 'string' && v.note.trim() ? v.note.trim().slice(0, 120) : '',
    });
  }

  const acceptedCandidates: VettedWebImageCandidate[] = [];
  for (let i = 0; i < downloadedFrames.length; i++) {
    const frame = downloadedFrames[i];
    const verdict = verdictByIdx.get(i + 1);
    if (verdict?.accepted) {
      acceptedCandidates.push({
        imageUrl: frame.raw.imageUrl,
        sourcePageUrl: frame.raw.sourcePageUrl,
        domain: frame.raw.domain,
        title: frame.raw.title,
        width: frame.width,
        height: frame.height,
        authorityTier: frame.raw.authorityTier,
        verificationStatus: 'verified',
        visionNote: verdict.note || 'Verified matching brand, colour, pack size & quality.',
        previewDataUrl: frame.previewDataUrl,
      });
    }
    if (acceptedCandidates.length >= maxReturn) break;
  }

  return {
    candidates: acceptedCandidates,
    visionStatus: 'verified',
    aiAttemptsMade: actualAiAttempts,
    visionRateLimited: false,
    retryAfterSeconds: 0,
    visionSummary:
      acceptedCandidates.length > 0
        ? `Vision verified ${acceptedCandidates.length} clean candidate(s) from ${downloadedFrames.length} inspected.`
        : `Vision rejected all ${downloadedFrames.length} candidate(s) due to mismatch, watermark, or quality issues.`,
  };
}
