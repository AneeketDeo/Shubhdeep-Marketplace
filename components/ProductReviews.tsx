'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Star, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { useAppAuth } from '@/components/Providers';
import { ProductReview, summarizeReviews } from '@/lib/utils/reviews';
import { StarRating } from '@/components/StarRating';

export function ProductReviews({
  productId,
  productTitle,
  initialReviews = [],
}: {
  productId: string;
  productTitle: string;
  initialReviews?: ProductReview[];
}) {
  const router = useRouter();
  const { user, showToast } = useAppAuth();
  const [reviews, setReviews] = useState<ProductReview[]>(initialReviews);
  const [selectedRating, setSelectedRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/products/${encodeURIComponent(productId)}/reviews`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.reviews)) return;
        setReviews(data.reviews);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [productId]);

  const summary = useMemo(() => summarizeReviews(reviews), [reviews]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      showToast('Please sign in to submit a review', { type: 'info' });
      router.push(`/auth/login?redirect=/product/${productId}#reviews`);
      return;
    }

    const trimmed = comment.trim();
    if (trimmed.length < 3) {
      showToast('Please write at least 3 characters for your review', { type: 'error' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(productId)}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: selectedRating, comment: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save review');
      }

      const newReview: ProductReview = data.review;
      setReviews((prev) => [newReview, ...prev]);
      setComment('');
      setSelectedRating(5);
      showToast('Thank you! Your rating and review have been published.', { type: 'success' });
      router.refresh();
    } catch (err: any) {
      showToast(err?.message || 'Unable to submit review', { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const activeStars = hoverRating ?? selectedRating;

  return (
    <section
      id="reviews"
      className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-card mb-12 space-y-6"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-5">
        <div>
          <h2 className="text-2xl font-bold text-navy-ink">Customer Ratings &amp; Reviews</h2>
          <p className="text-sm text-gray-600 mt-1">
            Real feedback from verified buyers for {productTitle}
          </p>
        </div>

        {summary.count > 0 ? (
          <div className="flex items-center gap-3 bg-surface-warm border border-amber-200 rounded-2xl px-4 py-3">
            <div className="text-3xl font-extrabold text-navy-ink tabular-nums">
              {summary.average.toFixed(1)}
            </div>
            <div>
              <StarRating rating={summary.average} count={summary.count} size="md" />
              <p className="text-xs text-gray-600 mt-0.5">
                Based on {summary.count} {summary.count === 1 ? 'review' : 'reviews'}
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-slate-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-medium text-gray-600">
            No customer ratings yet
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Write a Review Form */}
        <div className="lg:col-span-1 bg-slate-50 border border-gray-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="h-5 w-5 text-primary-container" />
            <h3 className="font-bold text-base text-navy-ink">Rate &amp; Review Product</h3>
          </div>

          {user ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 mb-2">
                  Select Star Rating
                </label>
                <div
                  className="flex items-center gap-1.5"
                  onMouseLeave={() => setHoverRating(null)}
                >
                  {[1, 2, 3, 4, 5].map((starValue) => (
                    <button
                      key={starValue}
                      type="button"
                      onMouseEnter={() => setHoverRating(starValue)}
                      onClick={() => setSelectedRating(starValue)}
                      aria-label={`Rate ${starValue} star${starValue > 1 ? 's' : ''}`}
                      className="p-1 rounded-lg hover:bg-amber-100 transition"
                    >
                      <Star
                        className={`h-6 w-6 ${
                          starValue <= activeStars
                            ? 'fill-amber-400 text-amber-500'
                            : 'fill-white text-gray-300'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-2 text-xs font-semibold text-gray-700">
                    {activeStars} / 5
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="product-review-comment"
                  className="block text-xs font-semibold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Your Review
                </label>
                <textarea
                  id="product-review-comment"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share paper quality, binding, ink smoothness, or packaging feedback..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-gray-900 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-primary-container text-white text-sm font-semibold hover:bg-primary-deep disabled:opacity-50 transition"
              >
                {submitting ? 'Submitting...' : 'Submit Rating & Review'}
              </button>
            </form>
          ) : (
            <div className="space-y-3 text-sm text-gray-600">
              <p>Sign in with your account to add a star rating and review for this product.</p>
              <Link
                href={`/auth/login?redirect=${encodeURIComponent(`/product/${productId}#reviews`)}`}
                className="inline-block px-4 py-2 rounded-xl bg-primary-container text-white font-semibold text-xs hover:bg-primary-deep transition"
              >
                Sign In to Review
              </Link>
            </div>
          )}
        </div>

        {/* Review List */}
        <div className="lg:col-span-2 space-y-3">
          {reviews.length === 0 ? (
            <div className="border border-dashed border-gray-200 rounded-2xl p-6 text-center text-sm text-gray-600">
              No reviews submitted for this product yet. Share your honest experience to help
              fellow students and shoppers!
            </div>
          ) : (
            reviews.map((rev) => (
              <div
                key={rev.id}
                className="border border-gray-200 rounded-2xl p-4 space-y-2 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-gray-900">
                      {rev.authorName}
                    </span>
                    {rev.verified && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-ink bg-emerald-tint px-2 py-0.5 rounded-full">
                        <ShieldCheck className="h-3 w-3" />
                        Verified Reviewer
                      </span>
                    )}
                  </div>
                  <StarRating rating={rev.rating} showCount={false} />
                </div>
                <p className="text-sm text-gray-700 leading-relaxed">{rev.comment}</p>
                <p className="text-[11px] text-gray-400">
                  {new Date(rev.createdAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
