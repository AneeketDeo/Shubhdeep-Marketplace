import { normalizeIdentifierKey, normalizeTitleKey } from '@/lib/utils/productMetadata';

export type CatalogImageMatchTarget = {
  id: string;
  title: string;
  sku?: string | null;
  isbn?: string | null;
  brand?: string | null;
  pack_size?: string | null;
  categoryName?: string | null;
  imagesCount: number;
};

export type DeterministicImageMatchResult = {
  productId: string;
  source: 'sku' | 'filename';
  confidence: 'high' | 'medium';
  score: number;
  reason: string;
};

export type ExtractedPhotoClues = {
  ocrText: string;
  brand: string;
  productName: string;
  packSize: string;
  skuOrCode: string;
  isbn: string;
  variant: string;
  summary?: string;
};

export type ShortlistedCatalogCandidate = CatalogImageMatchTarget & {
  shortlistScore: number;
  matchReasons: string[];
};

const FILENAME_NOISE_TOKENS = new Set([
  'img',
  'dsc',
  'pxl',
  'mvimg',
  'wa',
  'whatsapp',
  'image',
  'photo',
  'pic',
  'pics',
  'picture',
  'screenshot',
  'scan',
  'scanned',
  'cam',
  'camera',
  'front',
  'back',
  'side',
  'top',
  'bottom',
  'left',
  'right',
  'edited',
  'edit',
  'final',
  'copy',
  'new',
  'scaled',
  'cropped',
  'compressed',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'the',
  'and',
  'for',
  'with',
  'of',
]);

function tokenizeMeaningfulWords(input: string, dropFilenameNoise = false): string[] {
  const normalized = (input || '')
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!normalized) return [];

  return normalized
    .split(/\s+/)
    .filter((token) => {
      if (!token) return false;
      if (/^\d{8,}$/.test(token)) return false; // drop timestamps/dates like 20261217
      if (dropFilenameNoise && FILENAME_NOISE_TOKENS.has(token)) return false;
      if (token.length < 2 && !/^\d+$/.test(token)) return false;
      return true;
    });
}

function buildBigrams(text: string): Set<string> {
  const clean = normalizeTitleKey(text).replace(/\s+/g, ' ');
  const grams = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) {
    grams.add(clean.slice(i, i + 2));
  }
  return grams;
}

function diceSimilarity(a: string, b: string): number {
  const gramsA = buildBigrams(a);
  const gramsB = buildBigrams(b);
  if (gramsA.size === 0 || gramsB.size === 0) return 0;
  let overlap = 0;
  gramsA.forEach((g) => {
    if (gramsB.has(g)) overlap += 1;
  });
  return (2 * overlap) / (gramsA.size + gramsB.size);
}

/**
 * Tier 1 & 2 deterministic client/server matching by SKU/ISBN first, then meaningful filename.
 * Prefers products currently lacking images cleanly when scores tie.
 */
export function matchProductByFilenameOrSku(
  fileName: string,
  catalog: CatalogImageMatchTarget[]
): DeterministicImageMatchResult | null {
  const cleanFileName = (fileName || '').trim();
  if (!cleanFileName || catalog.length === 0) return null;

  const baseNoExt = cleanFileName.replace(/\.[^.]+$/, '');
  const fullNormalizedId = normalizeIdentifierKey(baseNoExt);
  const rawTokens = baseNoExt
    .split(/[\s_.,()[\]{}]+/)
    .map((t) => normalizeIdentifierKey(t))
    .filter(Boolean);

  // 1. Exact or token-contained SKU / ISBN match (requires >= 3 chars to avoid false positives on "1", "a")
  const skuMatches: Array<{ item: CatalogImageMatchTarget; score: number; label: string }> = [];
  for (const item of catalog) {
    const skuKey = normalizeIdentifierKey(item.sku);
    const isbnKey = normalizeIdentifierKey(item.isbn);

    if (skuKey.length >= 3) {
      if (fullNormalizedId === skuKey || rawTokens.includes(skuKey)) {
        skuMatches.push({ item, score: 100, label: `SKU "${item.sku}"` });
        continue;
      }
      if (skuKey.length >= 5 && fullNormalizedId.includes(skuKey)) {
        skuMatches.push({ item, score: 92, label: `SKU "${item.sku}"` });
        continue;
      }
    }

    if (isbnKey.length >= 10 && fullNormalizedId.includes(isbnKey)) {
      skuMatches.push({ item, score: 98, label: `ISBN "${item.isbn}"` });
    }
  }

  if (skuMatches.length > 0) {
    skuMatches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.item.imagesCount === 0 && b.item.imagesCount > 0) return -1;
      if (b.item.imagesCount === 0 && a.item.imagesCount > 0) return 1;
      return 0;
    });
    const best = skuMatches[0];
    return {
      productId: best.item.id,
      source: 'sku',
      confidence: 'high',
      score: best.score,
      reason: `Exact filename match on ${best.label}`,
    };
  }

  // 2. Filename word-overlap match against product title + brand + pack size
  const fileTokens = Array.from(new Set(tokenizeMeaningfulWords(baseNoExt, true)));
  if (fileTokens.length < 2 && !(fileTokens.length === 1 && fileTokens[0].length >= 6)) {
    return null;
  }

  const scored: Array<{ item: CatalogImageMatchTarget; score: number; matchedWords: number }> = [];
  const filePhrase = fileTokens.join(' ');

  for (const item of catalog) {
    const productSearchText = [item.title, item.brand, item.pack_size].filter(Boolean).join(' ');
    const productTokens = Array.from(new Set(tokenizeMeaningfulWords(productSearchText, false)));
    if (productTokens.length === 0) continue;

    let matchedWords = 0;
    for (const ft of fileTokens) {
      if (
        productTokens.some(
          (pt) => pt === ft || (ft.length >= 4 && pt.startsWith(ft)) || (pt.length >= 4 && ft.startsWith(pt))
        )
      ) {
        matchedWords += 1;
      }
    }
    if (matchedWords === 0) continue;

    const recall = matchedWords / fileTokens.length;
    const precision = matchedWords / productTokens.length;
    const similarity = diceSimilarity(filePhrase, item.title);
    const missingBoost = item.imagesCount === 0 ? 0.04 : 0;
    const score = recall * 0.52 + precision * 0.28 + similarity * 0.2 + missingBoost;

    if (score >= 0.54 && (matchedWords >= 2 || (fileTokens.length === 1 && recall === 1 && precision >= 0.5))) {
      scored.push({ item, score, matchedWords });
    }
  }

  if (scored.length === 0) return null;

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const second = scored[1];
  const clearLead = !second || top.score - second.score >= 0.1;

  if (!clearLead && top.score < 0.72) {
    return null;
  }

  return {
    productId: top.item.id,
    source: 'filename',
    confidence: top.score >= 0.72 ? 'high' : 'medium',
    score: Math.round(top.score * 100),
    reason: `Filename matches "${top.item.title}" (${top.matchedWords} token match)`,
  };
}

function extractPackMeasurements(text: string): string[] {
  const matches = (text || '').toLowerCase().match(
    /\b\d+(?:\.\d+)?\s*(?:ml|l|ltr|g|gm|kg|pcs|pc|sheets|sheet|pages|pg|mm|cm|m|nos|pack)\b|\b\d+'?s\b/g
  );
  return matches ? Array.from(new Set(matches.map((m) => m.replace(/\s+/g, '')))) : [];
}

/**
 * Deterministic shortlisting step after Vision OCR extraction so only top likely
 * products (default <= 15) are ever sent to the second AI disambiguation step.
 */
export function shortlistCatalogProducts(
  clues: ExtractedPhotoClues,
  catalog: CatalogImageMatchTarget[],
  limit = 15
): ShortlistedCatalogCandidate[] {
  const clueText = [
    clues.brand,
    clues.productName,
    clues.packSize,
    clues.variant,
    clues.ocrText,
  ]
    .filter(Boolean)
    .join(' ');

  const clueTokens = Array.from(new Set(tokenizeMeaningfulWords(clueText, false)));
  const ocrId = normalizeIdentifierKey([clues.skuOrCode, clues.isbn, clues.ocrText].join(' '));
  const clueBrand = normalizeTitleKey(clues.brand || '');
  const cluePacks = extractPackMeasurements([clues.packSize, clues.productName, clues.ocrText].join(' '));
  const clueVariantTokens = tokenizeMeaningfulWords(clues.variant || '', false);

  const scored: ShortlistedCatalogCandidate[] = [];

  for (const item of catalog) {
    let score = 0;
    const matchReasons: string[] = [];

    const skuKey = normalizeIdentifierKey(item.sku);
    const isbnKey = normalizeIdentifierKey(item.isbn);
    if (skuKey.length >= 4 && ocrId.includes(skuKey)) {
      score += 120;
      matchReasons.push(`SKU ${item.sku}`);
    }
    if (isbnKey.length >= 10 && ocrId.includes(isbnKey)) {
      score += 120;
      matchReasons.push(`ISBN ${item.isbn}`);
    }

    const itemTitleNorm = normalizeTitleKey(item.title);
    const itemBrandNorm = normalizeTitleKey(item.brand || '');
    if (clueBrand && (itemBrandNorm === clueBrand || itemTitleNorm.includes(clueBrand))) {
      score += 30;
      matchReasons.push(`Brand ${clues.brand}`);
    }

    const itemPackSource = [item.pack_size, item.title].filter(Boolean).join(' ');
    const itemPacks = extractPackMeasurements(itemPackSource);
    const packHit = cluePacks.find((cp) => itemPacks.includes(cp));
    if (packHit) {
      score += 26;
      matchReasons.push(`Pack ${packHit}`);
    }

    const itemSearchString = [item.title, item.brand, item.pack_size, item.categoryName]
      .filter(Boolean)
      .join(' ');
    const itemTokens = Array.from(new Set(tokenizeMeaningfulWords(itemSearchString, false)));

    if (clueTokens.length > 0 && itemTokens.length > 0) {
      let tokenHits = 0;
      for (const it of itemTokens) {
        if (clueTokens.some((ct) => ct === it || (ct.length >= 4 && it.includes(ct)) || (it.length >= 4 && ct.includes(it)))) {
          tokenHits += 1;
        }
      }
      if (tokenHits > 0) {
        const recallOnItem = tokenHits / itemTokens.length;
        const sim = diceSimilarity(clues.productName || clueText, item.title);
        score += Math.round(recallOnItem * 45 + sim * 25);
        matchReasons.push(`${tokenHits} text token(s)`);
      }
    }

    if (clueVariantTokens.length > 0) {
      const variantHits = clueVariantTokens.filter((vt) => itemTitleNorm.includes(vt)).length;
      if (variantHits > 0) {
        score += Math.min(20, variantHits * 10);
        matchReasons.push('Variant match');
      }
    }

    if (item.imagesCount === 0 && score > 0) {
      score += 4;
    }

    if (score > 0) {
      scored.push({
        ...item,
        shortlistScore: score,
        matchReasons,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.shortlistScore !== a.shortlistScore) return b.shortlistScore - a.shortlistScore;
    if (a.imagesCount === 0 && b.imagesCount > 0) return -1;
    if (b.imagesCount === 0 && a.imagesCount > 0) return 1;
    return 0;
  });

  if (scored.length > 0) {
    return scored.slice(0, limit);
  }

  // Fallback bounded shortlist when photo has minimal legible text: missing-image items first
  return catalog
    .slice()
    .sort((a, b) => a.imagesCount - b.imagesCount)
    .slice(0, limit)
    .map((item) => ({
      ...item,
      shortlistScore: 1,
      matchReasons: ['Catalog fallback'],
    }));
}
