import { getProductById, getRelatedProducts, getDiscountPercentage } from '@/lib/actions/products';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Truck, RotateCcw } from 'lucide-react';
import { ProductImageGallery } from '@/components/ProductImageGallery';
import { AddToCartButton } from '@/components/AddToCartButton';
import { WishlistToggleButton } from '@/components/WishlistToggleButton';
import { ProductReviews } from '@/components/ProductReviews';
import { ProductCard } from '@/components/ProductCard';
import { StarRating } from '@/components/StarRating';
import { summarizeReviews } from '@/lib/utils/reviews';
import { getAllProductRatingSummaries, getReviewsForProduct } from '@/lib/actions/reviews';
import { buildProductSpecificationRows } from '@/lib/utils/productMetadata';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function ProductDetailPage({ params }: PageProps) {
  const { id } = await params;
  const product = await getProductById(id);

  if (!product) {
    notFound();
  }

  const [relatedProducts, reviews] = await Promise.all([
    getRelatedProducts(id, product.category_id),
    getReviewsForProduct(id),
  ]);
  const ratingSummaries =
    relatedProducts.length > 0
      ? await getAllProductRatingSummaries(relatedProducts.map((p) => p.id))
      : {};
  const discountPct = getDiscountPercentage(product.price, product.mrp);
  const hasDiscount = discountPct > 0 && product.mrp;
  const ratingSummary = summarizeReviews(reviews);
  const specificationRows = buildProductSpecificationRows({
    ...product,
    categoryName: product.category?.name,
  });

  return (
    <div className="container mx-auto px-4 py-6 sm:py-8">
      <nav
        aria-label="Breadcrumb"
        className="text-xs sm:text-sm mb-5 sm:mb-6 flex items-center gap-2 text-slate-600 dark:text-slate-300 overflow-x-auto no-scrollbar whitespace-nowrap pb-1"
      >
        <Link href="/" className="hover:underline shrink-0">
          Home
        </Link>
        <span className="shrink-0 text-slate-400">/</span>
        {product.category ? (
          <>
            <Link href={`/category/${product.category.id}`} className="hover:underline shrink-0">
              {product.category.name}
            </Link>
            <span className="shrink-0 text-slate-400">/</span>
          </>
        ) : null}
        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
          {product.title}
        </span>
      </nav>

      {/* Main 2-Column Editorial Product Section (Sticky Gallery + Buy Box) */}
      <div className="bg-white text-gray-900 border border-gray-200/90 rounded-2xl p-4 sm:p-6 lg:p-8 shadow-card grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 mb-8 sm:mb-10">
        {/* Left: Interactive Gallery & Zoom (sticky on desktop) */}
        <div className="lg:col-span-6 lg:sticky lg:top-24 self-start">
          <ProductImageGallery
            images={product.images}
            title={product.title}
            discountPct={discountPct}
            hasDiscount={Boolean(hasDiscount)}
          />
        </div>

        {/* Right: Editorial Buy Box — Title, Ratings, Highlighted Price/MRP Card, Primary CTA First */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          {/* Category / Brand Eyeline */}
          {(product.category?.name || product.brand || product.subcategory) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {product.category?.name && (
                <Link
                  href={`/category/${product.category_id || 'all'}`}
                  className="font-semibold text-primary-container hover:underline"
                >
                  {product.category.name}
                </Link>
              )}
              {product.brand && (
                <>
                  {product.category?.name && <span className="text-gray-300">·</span>}
                  <span className="font-semibold text-gray-600">{product.brand}</span>
                </>
              )}
              {product.subcategory && (
                <>
                  <span className="text-gray-300">·</span>
                  <Link
                    href={`/category/${product.category_id || 'all'}?subcategory=${encodeURIComponent(
                      product.subcategory
                    )}`}
                    className="font-semibold text-amber-ink bg-amber-tint border border-amber-200 px-2.5 py-0.5 rounded-full hover:bg-amber-100 transition"
                  >
                    {product.subcategory}
                  </Link>
                </>
              )}
            </div>
          )}

          {/* Product Title & Ratings */}
          <div className="space-y-2.5">
            <h1 className="text-[clamp(1.6rem,1.2rem+1.5vw,2.4rem)] font-extrabold leading-tight tracking-[-0.02em] text-navy-ink text-balance">
              {product.title}
            </h1>

            <div className="flex items-center gap-3 flex-wrap">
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
          </div>

          {/* Highlighted Price, MRP Discount & Stock Buy Box */}
          <div className="bg-surface-warm border border-amber-200/90 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-baseline gap-3 flex-wrap">
              <p className="text-[clamp(1.75rem,1.4rem+1.2vw,2.25rem)] font-extrabold text-navy-ink tabular-nums leading-none">
                ₹{product.price.toFixed(2)}
              </p>
              {hasDiscount && (
                <>
                  <span className="text-base sm:text-lg text-mrp-strikethrough line-through tabular-nums">
                    MRP ₹{product.mrp!.toFixed(2)}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-white bg-amber-600 px-2.5 py-0.5 rounded-lg tabular-nums">
                    {discountPct}% OFF
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-amber-200/80 text-xs">
              <div>
                {hasDiscount ? (
                  <p className="font-semibold text-emerald-ink">
                    You save ₹{(product.mrp! - product.price).toFixed(2)} on this order
                  </p>
                ) : (
                  <p className="font-medium text-gray-700">Transparent store pricing</p>
                )}
                <p className="text-[11px] text-gray-500">MRP inclusive of all taxes</p>
              </div>

              <span
                className={`inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full ${
                  product.stock > 0
                    ? 'bg-emerald-tint text-emerald-ink border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {product.stock > 0 ? `In stock · ${product.stock} left` : 'Out of stock'}
              </span>
            </div>
          </div>

          {/* Primary Actions: Add to Cart + Wishlist (above description so CTA stands out immediately) */}
          <div className="space-y-3">
            <AddToCartButton product={product} />
            <div className="flex flex-wrap items-center gap-3">
              <WishlistToggleButton product={product} />
            </div>
          </div>

          {/* Compact 3-Card Trust Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs text-gray-700">
            <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3 flex items-start gap-2.5">
              <Truck className="h-4 w-4 text-primary-container shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-navy-ink">Free shipping</p>
                <p className="text-[11px] text-gray-600">1st order &amp; ₹500+</p>
              </div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3 flex items-start gap-2.5">
              <RotateCcw className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-navy-ink">7-day replacement</p>
                <Link href="/refund-policy" className="text-[11px] text-primary-container hover:underline">
                  View policy
                </Link>
              </div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-slate-50/70 p-3 flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-navy-ink">100% genuine</p>
                <p className="text-[11px] text-gray-600">Verified stock</p>
              </div>
            </div>
          </div>

          {/* About This Product */}
          <div className="pt-3 border-t border-gray-200">
            <h2 className="text-sm font-bold text-navy-ink mb-1.5">About this product</h2>
            <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
              {product.description}
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated Full-Width Product Specifications Section */}
      {specificationRows.length > 0 && (
        <section className="bg-white text-gray-900 border border-gray-200/90 rounded-2xl overflow-hidden shadow-card mb-8 sm:mb-10">
          <div className="px-5 py-3.5 bg-surface-warm border-b border-amber-200/80 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-navy-ink">
              Product specifications
            </h2>
            {product.sku && (
              <span className="text-xs font-mono text-gray-600">SKU: {product.sku}</span>
            )}
          </div>
          <dl className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-x-8 p-5 text-xs sm:text-sm">
            {specificationRows.map((row) => (
              <div
                key={row.label}
                className="py-2.5 border-b border-gray-100 grid grid-cols-2 gap-3"
              >
                <dt className="font-semibold text-gray-600">{row.label}</dt>
                <dd className="text-gray-900 font-medium break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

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
