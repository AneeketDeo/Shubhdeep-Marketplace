import { getProductById, getRelatedProducts, getDiscountPercentage } from '@/lib/actions/products';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { ShieldCheck, Truck, RotateCcw } from 'lucide-react';
import { AddToCartButton } from '@/components/AddToCartButton';
import { WishlistToggleButton } from '@/components/WishlistToggleButton';
import { ProductReviews } from '@/components/ProductReviews';
import { ProductCard } from '@/components/ProductCard';
import { StarRating } from '@/components/StarRating';
import { summarizeReviews } from '@/lib/utils/reviews';
import { getAllProductRatingSummaries, getReviewsForProduct } from '@/lib/actions/reviews';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function ProductDetailPage({ params }: PageProps) {
  const { id } = await params;
  const product = await getProductById(id);

  if (!product) {
    notFound();
  }

  const [relatedProducts, reviews, ratingSummaries] = await Promise.all([
    getRelatedProducts(id, product.category_id),
    getReviewsForProduct(id),
    getAllProductRatingSummaries(),
  ]);
  const discountPct = getDiscountPercentage(product.price, product.mrp);
  const hasDiscount = discountPct > 0 && product.mrp;
  const ratingSummary = summarizeReviews(reviews);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="text-sm mb-6 flex items-center gap-2 text-slate-600 dark:text-slate-300">
        <Link href="/" className="hover:underline">
          Home
        </Link>
        <span>/</span>
        {product.category ? (
          <>
            <Link href={`/category/${product.category.id}`} className="hover:underline">
              {product.category.name}
            </Link>
            <span>/</span>
          </>
        ) : null}
        <span className="font-medium truncate">{product.title}</span>
      </div>

      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-card grid grid-cols-1 md:grid-cols-2 gap-8 mb-10">
        {/* Product Images */}
        <div className="space-y-4">
          <div className="relative h-96 w-full bg-slate-50 border border-gray-100 rounded-2xl overflow-hidden">
            <Image
              src={product.images?.[0] || '/placeholder-product.svg'}
              alt={product.title}
              fill
              className="object-contain p-4"
              priority
            />
            {hasDiscount && (
              <span className="absolute top-3 left-3 bg-emerald-600 text-white text-xs font-bold px-3 py-1 rounded-full">
                {discountPct}% OFF
              </span>
            )}
          </div>
          {product.images && product.images.length > 1 && (
            <div className="grid grid-cols-3 gap-4">
              {product.images.slice(1, 4).map((image, idx) => (
                <div
                  key={idx}
                  className="relative h-24 w-full bg-slate-50 rounded-xl overflow-hidden border border-gray-200"
                >
                  <Image
                    src={image}
                    alt={`${product.title} ${idx + 2}`}
                    fill
                    loading="lazy"
                    className="object-contain p-1.5"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Product Info */}
        <div className="flex flex-col justify-between space-y-6">
          <div>
            {product.category?.name && (
              <span className="inline-block text-xs font-semibold uppercase tracking-wider text-primary-container bg-indigo-50 px-2.5 py-1 rounded-full mb-3">
                {product.category.name}
              </span>
            )}
            <h1 className="text-3xl md:text-4xl font-bold mb-3 text-navy-ink">
              {product.title}
            </h1>

            <div className="mb-4 flex items-center gap-3 flex-wrap">
              {ratingSummary.count > 0 ? (
                <>
                  <StarRating
                    rating={ratingSummary.average}
                    count={ratingSummary.count}
                    size="md"
                  />
                  <a
                    href="#reviews"
                    className="text-xs font-semibold text-primary-container hover:underline"
                  >
                    Write a Review
                  </a>
                </>
              ) : (
                <a
                  href="#reviews"
                  className="text-xs font-semibold text-primary-container bg-indigo-50 px-3 py-1 rounded-full hover:bg-indigo-100 transition"
                >
                  No ratings yet · Be the first to rate &amp; review
                </a>
              )}
            </div>

            <div className="flex items-baseline gap-3 flex-wrap mb-6">
              <p className="text-3xl font-bold text-primary-container tabular-nums">
                ₹{product.price.toFixed(2)}
              </p>
              {hasDiscount && (
                <>
                  <span className="text-lg text-mrp-strikethrough line-through tabular-nums">
                    MRP ₹{product.mrp!.toFixed(2)}
                  </span>
                  <span className="text-sm font-semibold text-emerald-ink bg-emerald-tint px-2.5 py-0.5 rounded-full">
                    Save ₹{(product.mrp! - product.price).toFixed(2)} ({discountPct}% OFF)
                  </span>
                </>
              )}
            </div>

            <div className="mb-6 space-y-3">
              <p className="text-gray-700 leading-relaxed">{product.description}</p>
              <div>
                <span
                  className={`inline-block text-xs font-semibold px-3 py-1 rounded-full ${
                    product.stock > 0
                      ? 'bg-emerald-tint text-emerald-ink'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  {product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <AddToCartButton product={product} />

            <div className="flex flex-wrap items-center gap-3">
              <WishlistToggleButton product={product} />
            </div>

            {/* Replacement, Shipping & Authenticity Trust Box */}
            <div className="bg-surface-warm border border-amber-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-gray-700">
              <div className="flex items-start gap-2">
                <Truck className="h-4 w-4 text-primary-container flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-navy-ink">Free Shipping</p>
                  <p>1st order &amp; orders ₹500+</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <RotateCcw className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-navy-ink">7-Day Replacement</p>
                  <Link href="/refund-policy" className="text-primary-container hover:underline">
                    View Refund Policy
                  </Link>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-navy-ink">100% Genuine</p>
                  <p>Verified direct stock</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Ratings & Reviews */}
      <ProductReviews
        productId={product.id}
        productTitle={product.title}
        initialReviews={reviews}
      />

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold mb-6">Related Products</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6">
            {relatedProducts.map((relatedProduct) => (
              <ProductCard
                key={relatedProduct.id}
                product={relatedProduct}
                ratingSummary={ratingSummaries[relatedProduct.id] || null}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
