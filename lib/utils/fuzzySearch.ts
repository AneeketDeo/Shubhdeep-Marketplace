export type SearchableProduct = {
  id: string;
  title: string;
  description?: string;
  category?: { name?: string } | null;
  subcategory?: string | null;
  brand?: string | null;
  publication?: string | null;
  author?: string | null;
  isbn?: string | null;
  sku?: string | null;
  subject?: string | null;
};

function normalize(str: string): string {
  return str.toLowerCase().replace(/\s+/g, ' ').trim();
}

function tokenize(str: string): string[] {
  return normalize(str)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Bounded Damerau-Levenshtein distance for fast typo matching.
 * Returns Infinity if edit distance exceeds maxDist.
 */
export function editDistance(a: string, b: string, maxDist = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return Infinity;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array(lenB + 1).fill(0)
  );

  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return Infinity;
  }

  return dp[lenA][lenB] <= maxDist ? dp[lenA][lenB] : Infinity;
}

function scoreTokenAgainstWords(token: string, words: string[]): number {
  const maxDist = token.length <= 2 ? 0 : token.length <= 5 ? 1 : 2;
  let best = 0;

  for (const word of words) {
    if (word === token) return 30;
    if (word.startsWith(token)) {
      best = Math.max(best, 24);
      continue;
    }
    if (word.includes(token)) {
      best = Math.max(best, 18);
      continue;
    }
    if (maxDist > 0) {
      const dist = editDistance(token, word, maxDist);
      if (dist !== Infinity) {
        best = Math.max(best, dist === 1 ? 14 : 9);
      }
    }
  }

  return best;
}

export function scoreProductMatch(item: SearchableProduct, rawQuery: string): number {
  const query = normalize(rawQuery);
  if (!query) return 1;

  const titleNorm = normalize(item.title || '');
  const descNorm = normalize(item.description || '');
  const catNorm = normalize(item.category?.name || '');
  const metaNorm = normalize(
    [
      item.subcategory,
      item.publication,
      item.brand,
      item.author,
      item.subject,
      item.isbn,
      item.sku,
    ]
      .filter(Boolean)
      .join(' ')
  );

  let score = 0;

  if (titleNorm === query) score += 120;
  else if (titleNorm.startsWith(query)) score += 90;
  else if (titleNorm.includes(query)) score += 65;

  if (catNorm.includes(query)) score += 35;
  if (metaNorm && metaNorm.includes(query)) score += 45;
  if (descNorm.includes(query)) score += 20;

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return score;

  const titleWords = tokenize(titleNorm);
  const catWords = tokenize(catNorm);
  const metaWords = tokenize(metaNorm);
  const descWords = tokenize(descNorm);

  let matchedTokens = 0;
  for (const token of queryTokens) {
    const titleScore = scoreTokenAgainstWords(token, titleWords);
    const metaScore = Math.round(scoreTokenAgainstWords(token, metaWords) * 0.85);
    const catScore = Math.round(scoreTokenAgainstWords(token, catWords) * 0.65);
    const descScore = Math.round(scoreTokenAgainstWords(token, descWords) * 0.45);
    const tokenBest = Math.max(titleScore, metaScore, catScore, descScore);

    if (tokenBest > 0) {
      matchedTokens++;
      score += tokenBest + titleScore;
    }
  }

  // Require all tokens to match when user enters 2+ words so results stay relevant
  if (queryTokens.length > 1 && matchedTokens < queryTokens.length) {
    return 0;
  }

  if (matchedTokens === 0 && score === 0) {
    return 0;
  }

  return score;
}

export function fuzzySearchProducts<T extends SearchableProduct>(
  items: T[],
  rawQuery: string,
  limit?: number
): T[] {
  const query = normalize(rawQuery);
  if (!query) {
    return typeof limit === 'number' ? items.slice(0, limit) : items;
  }

  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    const score = scoreProductMatch(item, query);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const ranked = scored.map((entry) => entry.item);
  return typeof limit === 'number' ? ranked.slice(0, limit) : ranked;
}
