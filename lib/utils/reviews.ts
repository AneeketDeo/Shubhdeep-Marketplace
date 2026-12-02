export type ProductReview = {
  id: string;
  productId: string;
  authorName: string;
  rating: number; // 1 to 5
  comment: string;
  createdAt: string;
  verified?: boolean;
};

export type ProductRatingSummary = {
  average: number;
  count: number;
};

/**
 * Computes rating summary strictly from real customer-submitted reviews.
 * Returns count: 0, average: 0 when no real reviews exist yet.
 */
export function summarizeReviews(reviews: ProductReview[]): ProductRatingSummary {
  if (!reviews || reviews.length === 0) {
    return { average: 0, count: 0 };
  }

  const total = reviews.reduce(
    (sum, r) => sum + Math.min(5, Math.max(1, Number(r.rating || 0))),
    0
  );
  const average = Math.round((total / reviews.length) * 10) / 10;

  return {
    average: Math.min(5, Math.max(0, average)),
    count: reviews.length,
  };
}
