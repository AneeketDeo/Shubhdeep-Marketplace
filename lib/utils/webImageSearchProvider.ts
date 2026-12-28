import { AdminCatalogImageProduct } from '@/lib/actions/productImages';
import { isConfiguredApiKey } from '@/lib/utils/voiceProductAi';

export type CohortStratum = 'brand_and_sku' | 'brand_only' | 'sku_only' | 'title_only';

export type SearchAuthorityTier = 'manufacturer' | 'distributor' | 'marketplace' | 'web';

export type RawWebImageCandidate = {
  imageUrl: string;
  sourcePageUrl: string;
  domain: string;
  title: string;
  width: number | null;
  height: number | null;
  position: number;
  authorityTier: SearchAuthorityTier;
  authorityScore: number;
  isWatermarkedStockDomain: boolean;
};

export interface ImageSearchProvider {
  readonly name: string;
  readonly lastUsedProvider?: string | null;
  searchImages(query: string, numResults?: number): Promise<RawWebImageCandidate[]>;
}

export class NoWebImageSearchProviderError extends Error {
  constructor(
    message = 'No web image search provider is configured. Set SERPER_API_KEY, TAVILY_API_KEY, or BRAVE_SEARCH_API_KEY in server environment variables.'
  ) {
    super(message);
    this.name = 'NoWebImageSearchProviderError';
  }
}

export class SearchProviderRateLimitError extends Error {
  retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds = 20) {
    super(message);
    this.name = 'SearchProviderRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const WATERMARKED_STOCK_DOMAINS = [
  'shutterstock.com',
  'gettyimages.com',
  'istockphoto.com',
  'alamy.com',
  'dreamstime.com',
  '123rf.com',
  'depositphotos.com',
  'vecteezy.com',
  'stock.adobe.com',
  'pinterest.com',
  'in.pinterest.com',
];

const MANUFACTURER_AND_PUBLISHER_DOMAINS = [
  'kokuyocamlin.com',
  'camlin.com',
  'pidilite.com',
  'fevicryl.com',
  'classmateshop.com',
  'itcportal.com',
  'domsindia.com',
  'hindustanpencils.com',
  'uniball.in',
  'uni-ball.com',
  'reynolds-pens.com',
  'flairpens.com',
  'pentel.com',
  'pilotpen.in',
  'navneet.com',
  'oswaalbooks.com',
  'arihantbooks.com',
  'ncert.nic.in',
  'luxor.in',
  'kangaroworld.com',
  'faber-castell.co.in',
  'faber-castell.com',
  'staedtler.com',
  'kores.in',
  'cellowriting.com',
  'hauserpens.com',
  'evereadyindia.com',
  '3mindia.in',
  'chetanapublications.com',
  'targetpublications.org',
];

const DISTRIBUTOR_DOMAINS = [
  'scooboo.in',
  'itsybitsy.in',
  'indiamart.com',
  'tradeindia.com',
  'stationeryhut.in',
  'kalamkitab.com',
  'bookswagon.com',
  'sapnaonline.com',
  'crossword.in',
  'thestationerystore.in',
  'sitaramstationers.com',
];

const MARKETPLACE_DOMAINS = [
  'amazon.in',
  'm.media-amazon.com',
  'images-na.ssl-images-amazon.com',
  'flipkart.com',
  'rukminim2.flixcart.com',
  'jiomart.com',
  'bigbasket.com',
  'blinkit.com',
];

function extractDomainSafe(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function scoreDomainAuthority(
  sourcePageUrl: string,
  imageUrl: string,
  productBrand?: string | null
): {
  domain: string;
  authorityTier: SearchAuthorityTier;
  authorityScore: number;
  isWatermarkedStockDomain: boolean;
} {
  const pageDomain = extractDomainSafe(sourcePageUrl);
  const imgDomain = extractDomainSafe(imageUrl);
  const domain = pageDomain || imgDomain;
  const checkDomains = [pageDomain, imgDomain].filter(Boolean);

  const isWatermarkedStockDomain = checkDomains.some((d) =>
    WATERMARKED_STOCK_DOMAINS.some((blocked) => d === blocked || d.endsWith(`.${blocked}`))
  );
  if (isWatermarkedStockDomain) {
    return { domain, authorityTier: 'web', authorityScore: -100, isWatermarkedStockDomain: true };
  }

  const brandSlug = (productBrand || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  const isBrandOwnedDomain =
    brandSlug.length >= 4 &&
    checkDomains.some((d) => d.replace(/[^a-z0-9]/g, '').includes(brandSlug));

  const isKnownManufacturer = checkDomains.some((d) =>
    MANUFACTURER_AND_PUBLISHER_DOMAINS.some((m) => d === m || d.endsWith(`.${m}`))
  );

  if (isBrandOwnedDomain || isKnownManufacturer) {
    return {
      domain,
      authorityTier: 'manufacturer',
      authorityScore: isBrandOwnedDomain ? 60 : 50,
      isWatermarkedStockDomain: false,
    };
  }

  if (
    checkDomains.some((d) =>
      DISTRIBUTOR_DOMAINS.some((dist) => d === dist || d.endsWith(`.${dist}`))
    )
  ) {
    return {
      domain,
      authorityTier: 'distributor',
      authorityScore: 35,
      isWatermarkedStockDomain: false,
    };
  }

  if (
    checkDomains.some((d) =>
      MARKETPLACE_DOMAINS.some((mkt) => d === mkt || d.endsWith(`.${mkt}`))
    )
  ) {
    return {
      domain,
      authorityTier: 'marketplace',
      authorityScore: 20,
      isWatermarkedStockDomain: false,
    };
  }

  return {
    domain,
    authorityTier: 'web',
    authorityScore: 5,
    isWatermarkedStockDomain: false,
  };
}

// Matches Shubhdeep auto-generated internal SKUs from generateProductSku() (e.g. PEN-NOX-BP-9459)
const INTERNAL_GENERATED_SKU_RE = /^[A-Z]{2,4}(?:-[A-Z0-9]{1,4}){1,2}-\d{4}$/;

export function isInternalGeneratedSku(sku?: string | null): boolean {
  const clean = (sku || '').trim().toUpperCase();
  if (!clean) return false;
  return INTERNAL_GENERATED_SKU_RE.test(clean);
}

/**
 * Deterministic query builder using brand, title, real manufacturer model/SKU and pack size,
 * excluding auto-generated internal store SKUs that pollute web image search results.
 */
export function buildProductImageSearchQuery(product: {
  title: string;
  brand?: string | null;
  sku?: string | null;
  pack_size?: string | null;
}): string {
  const cleanTitle = (product.title || '').replace(/\s+/g, ' ').trim();
  const titleLower = cleanTitle.toLowerCase();
  const parts: string[] = [];

  const cleanBrand = (product.brand || '').trim();
  if (cleanBrand && !titleLower.includes(cleanBrand.toLowerCase())) {
    parts.push(cleanBrand);
  }

  if (cleanTitle) {
    parts.push(cleanTitle);
  }

  const cleanPack = (product.pack_size || '').trim();
  if (cleanPack && !titleLower.includes(cleanPack.toLowerCase())) {
    parts.push(cleanPack);
  }

  const cleanSku = (product.sku || '').trim();
  // Keep manufacturer model numbers / non-generated SKUs; exclude internal generated store SKUs
  if (cleanSku && !isInternalGeneratedSku(cleanSku) && !titleLower.includes(cleanSku.toLowerCase())) {
    parts.push(cleanSku);
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

export function classifyProductStratum(product: {
  brand?: string | null;
  sku?: string | null;
}): CohortStratum {
  const hasBrand = Boolean((product.brand || '').trim());
  const hasSku = Boolean((product.sku || '').trim());
  if (hasBrand && hasSku) return 'brand_and_sku';
  if (hasBrand) return 'brand_only';
  if (hasSku) return 'sku_only';
  return 'title_only';
}

/**
 * Picks up to `cohortSize` (default 30) products lacking images with a balanced
 * mix across Brand+SKU, Brand-only, SKU-only, and Title-only strata.
 */
export function selectStratifiedTrialProducts(
  missingImageProducts: AdminCatalogImageProduct[],
  cohortSize = 30
): Array<{ product: AdminCatalogImageProduct; stratum: CohortStratum }> {
  const target = Math.max(1, Math.min(200, Math.floor(cohortSize)));
  const buckets: Record<CohortStratum, AdminCatalogImageProduct[]> = {
    brand_and_sku: [],
    brand_only: [],
    sku_only: [],
    title_only: [],
  };

  for (const prod of missingImageProducts) {
    if (Array.isArray(prod.images) && prod.images.length > 0) continue;
    buckets[classifyProductStratum(prod)].push(prod);
  }

  const quotas: Record<CohortStratum, number> = {
    brand_and_sku: Math.round(target * 0.4), // 12 of 30
    brand_only: Math.round(target * 0.1), // fills in when present
    sku_only: Math.round(target * 0.27), // ~8 of 30
    title_only: Math.round(target * 0.33), // ~10 of 30
  };

  const selectedIds = new Set<string>();
  const picked: Array<{ product: AdminCatalogImageProduct; stratum: CohortStratum }> = [];

  // Take balanced slice from each stratum first
  const order: CohortStratum[] = ['brand_only', 'sku_only', 'title_only', 'brand_and_sku'];
  for (const stratum of order) {
    const quota = quotas[stratum];
    for (const prod of buckets[stratum].slice(0, quota)) {
      if (picked.length >= target) break;
      if (selectedIds.has(prod.id)) continue;
      selectedIds.add(prod.id);
      picked.push({ product: prod, stratum });
    }
  }

  // Round-robin fill remaining slots up to `target` from any strata with leftover products
  let progress = true;
  while (picked.length < target && progress) {
    progress = false;
    for (const stratum of ['brand_and_sku', 'title_only', 'sku_only', 'brand_only'] as CohortStratum[]) {
      if (picked.length >= target) break;
      const next = buckets[stratum].find((p) => !selectedIds.has(p.id));
      if (next) {
        selectedIds.add(next.id);
        picked.push({ product: next, stratum });
        progress = true;
      }
    }
  }

  return picked;
}

export class SerperImageSearchProvider implements ImageSearchProvider {
  readonly name = 'serper';
  private readonly apiKey: string;

  constructor(apiKey = process.env.SERPER_API_KEY || '') {
    this.apiKey = apiKey.trim();
  }

  async searchImages(query: string, numResults = 10): Promise<RawWebImageCandidate[]> {
    if (!this.apiKey) {
      throw new Error('SERPER_API_KEY is not configured on the server.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);

    try {
      const res = await fetch('https://google.serper.dev/images', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'X-API-KEY': this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: query,
          gl: 'in',
          hl: 'en',
          num: Math.min(20, Math.max(4, numResults)),
        }),
      });

      if (res.status === 429) {
        const retryHeader = Number(res.headers.get('retry-after') || '20');
        throw new SearchProviderRateLimitError(
          'Serper.dev rate limit reached. Paused trial cleanly.',
          Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 20
        );
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Serper.dev returned HTTP ${res.status}: ${errBody.slice(0, 180)}`);
      }

      const data = (await res.json()) as {
        images?: Array<{
          title?: string;
          imageUrl?: string;
          imageWidth?: number;
          imageHeight?: number;
          link?: string;
          source?: string;
          domain?: string;
          position?: number;
        }>;
      };

      const rawList = Array.isArray(data.images) ? data.images : [];
      const seenImageUrls = new Set<string>();
      const normalized: RawWebImageCandidate[] = [];

      for (let i = 0; i < rawList.length; i++) {
        const entry = rawList[i];
        const imageUrl = typeof entry.imageUrl === 'string' ? entry.imageUrl.trim() : '';
        if (!imageUrl.startsWith('https://')) continue;
        if (seenImageUrls.has(imageUrl)) continue;
        seenImageUrls.add(imageUrl);

        const sourcePageUrl =
          typeof entry.link === 'string' && entry.link.trim().startsWith('http')
            ? entry.link.trim()
            : imageUrl;

        const width =
          typeof entry.imageWidth === 'number' && Number.isFinite(entry.imageWidth)
            ? Math.round(entry.imageWidth)
            : null;
        const height =
          typeof entry.imageHeight === 'number' && Number.isFinite(entry.imageHeight)
            ? Math.round(entry.imageHeight)
            : null;

        // Skip obvious tiny icons/thumbnails when search metadata reports dimensions cleanly
        if (width !== null && height !== null && Math.max(width, height) < 250) {
          continue;
        }

        const scored = scoreDomainAuthority(sourcePageUrl, imageUrl);
        normalized.push({
          imageUrl,
          sourcePageUrl,
          domain: scored.domain || (entry.domain || '').toLowerCase(),
          title: typeof entry.title === 'string' ? entry.title.trim() : '',
          width,
          height,
          position: typeof entry.position === 'number' ? entry.position : i + 1,
          authorityTier: scored.authorityTier,
          authorityScore: scored.authorityScore,
          isWatermarkedStockDomain: scored.isWatermarkedStockDomain,
        });
      }

      return normalized;
    } catch (err: unknown) {
      if (err instanceof SearchProviderRateLimitError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Serper.dev image search request timed out.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

export class TavilyImageSearchProvider implements ImageSearchProvider {
  readonly name = 'tavily';
  private readonly apiKey: string;

  constructor(apiKey = process.env.TAVILY_API_KEY || '') {
    this.apiKey = apiKey.trim();
  }

  async searchImages(query: string, numResults = 10): Promise<RawWebImageCandidate[]> {
    if (!isConfiguredApiKey(this.apiKey)) {
      throw new Error('TAVILY_API_KEY is not configured on the server.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);

    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query,
          search_depth: 'basic',
          include_images: true,
          include_image_descriptions: true,
          max_results: Math.min(10, Math.max(5, numResults)),
        }),
      });

      if (res.status === 429) {
        const retryHeader = Number(res.headers.get('retry-after') || '20');
        throw new SearchProviderRateLimitError(
          'Tavily rate limit reached.',
          Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 20
        );
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Tavily returned HTTP ${res.status}: ${errBody.slice(0, 180)}`);
      }

      const data = (await res.json()) as {
        images?: Array<string | { url?: string; description?: string }>;
        results?: Array<{
          url?: string;
          title?: string;
          images?: string[];
        }>;
      };

      const seen = new Set<string>();
      const normalized: RawWebImageCandidate[] = [];
      let pos = 0;

      const pushImage = (rawUrl: string, sourcePageUrl: string, title: string) => {
        const imageUrl = (rawUrl || '').trim();
        if (!imageUrl.startsWith('https://')) return;
        if (seen.has(imageUrl)) return;
        seen.add(imageUrl);
        pos += 1;
        const pageUrl = sourcePageUrl.startsWith('http') ? sourcePageUrl : imageUrl;
        const scored = scoreDomainAuthority(pageUrl, imageUrl);
        normalized.push({
          imageUrl,
          sourcePageUrl: pageUrl,
          domain: scored.domain,
          title: (title || '').trim(),
          width: null,
          height: null,
          position: pos,
          authorityTier: scored.authorityTier,
          authorityScore: scored.authorityScore,
          isWatermarkedStockDomain: scored.isWatermarkedStockDomain,
        });
      };

      // Top-level query-ranked images (with optional descriptions)
      const topImages = Array.isArray(data.images) ? data.images : [];
      for (const item of topImages) {
        if (typeof item === 'string') {
          pushImage(item, item, query);
        } else if (item && typeof item === 'object' && typeof item.url === 'string') {
          pushImage(item.url, item.url, item.description || query);
        }
      }

      // Per-result source-linked images
      const results = Array.isArray(data.results) ? data.results : [];
      for (const result of results) {
        const pageUrl = typeof result.url === 'string' ? result.url.trim() : '';
        const title = typeof result.title === 'string' ? result.title.trim() : query;
        if (Array.isArray(result.images)) {
          for (const imgUrl of result.images) {
            if (typeof imgUrl === 'string') {
              pushImage(imgUrl, pageUrl || imgUrl, title);
            }
          }
        }
      }

      return normalized.slice(0, Math.max(4, numResults));
    } catch (err: unknown) {
      if (err instanceof SearchProviderRateLimitError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Tavily image search request timed out.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

export class BraveImageSearchProvider implements ImageSearchProvider {
  readonly name = 'brave';
  private readonly apiKey: string;

  constructor(apiKey = process.env.BRAVE_SEARCH_API_KEY || '') {
    this.apiKey = apiKey.trim();
  }

  async searchImages(query: string, numResults = 10): Promise<RawWebImageCandidate[]> {
    if (!isConfiguredApiKey(this.apiKey)) {
      throw new Error('BRAVE_SEARCH_API_KEY is not configured on the server.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);

    try {
      const count = Math.min(20, Math.max(4, numResults));
      const url = `https://api.search.brave.com/res/v1/images/search?q=${encodeURIComponent(
        query
      )}&count=${count}&safesearch=strict&country=in`;

      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': this.apiKey,
        },
      });

      if (res.status === 429) {
        const retryHeader = Number(res.headers.get('retry-after') || '20');
        throw new SearchProviderRateLimitError(
          'Brave Search rate limit reached.',
          Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 20
        );
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Brave Search returned HTTP ${res.status}: ${errBody.slice(0, 180)}`);
      }

      const data = (await res.json()) as {
        results?: Array<{
          title?: string;
          url?: string;
          source?: string;
          properties?: {
            url?: string;
            width?: number;
            height?: number;
          };
          thumbnail?: {
            src?: string;
          };
        }>;
      };

      const rawList = Array.isArray(data.results) ? data.results : [];
      const seen = new Set<string>();
      const normalized: RawWebImageCandidate[] = [];

      for (let i = 0; i < rawList.length; i++) {
        const entry = rawList[i];
        const imageUrl = (
          entry.properties?.url ||
          entry.thumbnail?.src ||
          ''
        ).trim();
        if (!imageUrl.startsWith('https://')) continue;
        if (seen.has(imageUrl)) continue;
        seen.add(imageUrl);

        const sourcePageUrl =
          typeof entry.url === 'string' && entry.url.trim().startsWith('http')
            ? entry.url.trim()
            : imageUrl;
        const width =
          typeof entry.properties?.width === 'number' && Number.isFinite(entry.properties.width)
            ? Math.round(entry.properties.width)
            : null;
        const height =
          typeof entry.properties?.height === 'number' && Number.isFinite(entry.properties.height)
            ? Math.round(entry.properties.height)
            : null;

        if (width !== null && height !== null && Math.max(width, height) < 250) {
          continue;
        }

        const scored = scoreDomainAuthority(sourcePageUrl, imageUrl);
        normalized.push({
          imageUrl,
          sourcePageUrl,
          domain: scored.domain || (entry.source || '').toLowerCase(),
          title: typeof entry.title === 'string' ? entry.title.trim() : '',
          width,
          height,
          position: i + 1,
          authorityTier: scored.authorityTier,
          authorityScore: scored.authorityScore,
          isWatermarkedStockDomain: scored.isWatermarkedStockDomain,
        });
      }

      return normalized;
    } catch (err: unknown) {
      if (err instanceof SearchProviderRateLimitError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Brave Search image request timed out.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

export class CascadingImageSearchProvider implements ImageSearchProvider {
  readonly name = 'cascade';
  private readonly providers: ImageSearchProvider[];
  private _lastUsedProvider: string | null = null;

  constructor(providers: ImageSearchProvider[]) {
    this.providers = providers;
  }

  get lastUsedProvider(): string | null {
    return this._lastUsedProvider;
  }

  get configuredProviderNames(): string[] {
    return this.providers.map((p) => p.name);
  }

  async searchImages(query: string, numResults = 10): Promise<RawWebImageCandidate[]> {
    if (this.providers.length === 0) {
      throw new NoWebImageSearchProviderError();
    }

    const errors: string[] = [];
    let rateLimitErr: SearchProviderRateLimitError | null = null;
    let hadNonRateLimitSuccessEmpty = false;

    for (const provider of this.providers) {
      try {
        const results = await provider.searchImages(query, numResults);
        if (results.length > 0) {
          this._lastUsedProvider = provider.name;
          return results;
        }
        hadNonRateLimitSuccessEmpty = true;
        errors.push(`${provider.name}: returned 0 usable images`);
      } catch (err: unknown) {
        if (err instanceof SearchProviderRateLimitError) {
          rateLimitErr = err;
          errors.push(`${provider.name}: ${err.message}`);
          continue;
        }
        const msg = err instanceof Error ? err.message : String(err || 'unknown error');
        errors.push(`${provider.name}: ${msg}`);
      }
    }

    if (hadNonRateLimitSuccessEmpty && !rateLimitErr) {
      return [];
    }
    if (rateLimitErr && errors.length === this.providers.length && !hadNonRateLimitSuccessEmpty) {
      throw new SearchProviderRateLimitError(
        `All configured image search providers hit rate limits (${errors.join(' | ')}).`,
        rateLimitErr.retryAfterSeconds
      );
    }
    throw new Error(`All configured web image search providers failed: ${errors.join(' | ')}`);
  }
}

export type SupportedImageSearchProviderKey = 'serper' | 'tavily' | 'brave';

export function getConfiguredImageSearchProviders(): ImageSearchProvider[] {
  const rawOrder = (process.env.WEB_IMAGE_SEARCH_PROVIDERS || 'serper,tavily,brave')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const seen = new Set<string>();
  const order: SupportedImageSearchProviderKey[] = [];
  for (const key of rawOrder) {
    if ((key === 'serper' || key === 'tavily' || key === 'brave') && !seen.has(key)) {
      seen.add(key);
      order.push(key);
    }
  }
  if (order.length === 0) {
    order.push('serper', 'tavily', 'brave');
  }

  const providers: ImageSearchProvider[] = [];
  for (const key of order) {
    if (key === 'serper' && isConfiguredApiKey(process.env.SERPER_API_KEY)) {
      providers.push(new SerperImageSearchProvider(process.env.SERPER_API_KEY));
    } else if (key === 'tavily' && isConfiguredApiKey(process.env.TAVILY_API_KEY)) {
      providers.push(new TavilyImageSearchProvider(process.env.TAVILY_API_KEY));
    } else if (key === 'brave' && isConfiguredApiKey(process.env.BRAVE_SEARCH_API_KEY)) {
      providers.push(new BraveImageSearchProvider(process.env.BRAVE_SEARCH_API_KEY));
    }
  }
  return providers;
}

export function createCascadingImageSearchProvider(): CascadingImageSearchProvider {
  return new CascadingImageSearchProvider(getConfiguredImageSearchProviders());
}

export function rankRawWebCandidates(
  candidates: RawWebImageCandidate[],
  productBrand?: string | null
): RawWebImageCandidate[] {
  return candidates
    .map((cand) => {
      const scored = scoreDomainAuthority(cand.sourcePageUrl, cand.imageUrl, productBrand);
      return {
        ...cand,
        domain: scored.domain || cand.domain,
        authorityTier: scored.authorityTier,
        authorityScore: scored.authorityScore,
        isWatermarkedStockDomain: scored.isWatermarkedStockDomain,
      };
    })
    .filter((c) => !c.isWatermarkedStockDomain)
    .sort((a, b) => {
      if (b.authorityScore !== a.authorityScore) return b.authorityScore - a.authorityScore;
      const aPixels = (a.width || 0) * (a.height || 0);
      const bPixels = (b.width || 0) * (b.height || 0);
      if (bPixels !== aPixels) return bPixels - aPixels;
      return a.position - b.position;
    });
}
