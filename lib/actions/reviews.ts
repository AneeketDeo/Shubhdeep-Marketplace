import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ProductReview, ProductRatingSummary, summarizeReviews } from '@/lib/utils/reviews';

const REVIEWS_SETTINGS_KEY = 'product_reviews_store';

function hasSupabaseEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

function hasAdminEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

async function readSettingsReviewsStore(): Promise<Record<string, ProductReview[]>> {
  if (!hasAdminEnv()) return {};
  try {
    const adminSupabase = createAdminClient();
    const { data, error } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', REVIEWS_SETTINGS_KEY)
      .single();

    if (error || !data || !data.value || typeof data.value !== 'object') {
      return {};
    }
    return data.value as Record<string, ProductReview[]>;
  } catch {
    return {};
  }
}

export async function saveReviewToSettingsStore(review: ProductReview): Promise<boolean> {
  if (!hasAdminEnv()) return false;
  try {
    const adminSupabase = createAdminClient();
    const store = await readSettingsReviewsStore();
    const existing = Array.isArray(store[review.productId]) ? store[review.productId] : [];
    const updatedStore: Record<string, ProductReview[]> = {
      ...store,
      [review.productId]: [review, ...existing].slice(0, 50),
    };

    const { error } = await adminSupabase
      .from('settings')
      .upsert({ key: REVIEWS_SETTINGS_KEY, value: updatedStore }, { onConflict: 'key' });
    return !error;
  } catch {
    return false;
  }
}

export async function getReviewsForProduct(productId: string): Promise<ProductReview[]> {
  if (!hasSupabaseEnv()) return [];

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('product_reviews')
      .select('id, product_id, author_name, rating, comment, created_at')
      .eq('product_id', productId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (!error && Array.isArray(data)) {
      const dbReviews: ProductReview[] = data.map((row) => ({
        id: row.id,
        productId: row.product_id,
        authorName: row.author_name || 'Verified Buyer',
        rating: Number(row.rating),
        comment: row.comment,
        createdAt: row.created_at,
        verified: true,
      }));
      const store = await readSettingsReviewsStore();
      const settingsReviews = Array.isArray(store[productId]) ? store[productId] : [];
      const seen = new Set(dbReviews.map((r) => r.id));
      return [...dbReviews, ...settingsReviews.filter((r) => !seen.has(r.id))];
    }
  } catch {
    // fallback cleanly to settings store
  }

  const store = await readSettingsReviewsStore();
  return Array.isArray(store[productId]) ? store[productId] : [];
}

export async function getAllProductRatingSummaries(): Promise<
  Record<string, ProductRatingSummary>
> {
  const grouped = new Map<string, ProductReview[]>();

  if (hasSupabaseEnv()) {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase
        .from('product_reviews')
        .select('id, product_id, author_name, rating, comment, created_at')
        .limit(500);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const list = grouped.get(row.product_id) || [];
          list.push({
            id: row.id,
            productId: row.product_id,
            authorName: row.author_name || 'Verified Buyer',
            rating: Number(row.rating),
            comment: row.comment,
            createdAt: row.created_at,
            verified: true,
          });
          grouped.set(row.product_id, list);
        }
      }
    } catch {
      // fallback to settings store
    }
  }

  const settingsStore = await readSettingsReviewsStore();
  for (const [productId, reviews] of Object.entries(settingsStore)) {
    if (!Array.isArray(reviews)) continue;
    const existing = grouped.get(productId) || [];
    const seen = new Set(existing.map((r) => r.id));
    grouped.set(productId, [...existing, ...reviews.filter((r) => !seen.has(r.id))]);
  }

  const summaries: Record<string, ProductRatingSummary> = {};
  for (const [productId, reviews] of grouped.entries()) {
    const summary = summarizeReviews(reviews);
    if (summary.count > 0) {
      summaries[productId] = summary;
    }
  }
  return summaries;
}
