import { getProductById, getRelatedProducts, getDiscountPercentage } from '@/lib/actions/products';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Truck, RotateCcw, Tag } from 'lucide-react';
import { ProductImageGallery } from '@/components/ProductImageGallery';
import { AddToCartButton } from '@/components/AddToCartButton';
import { WishlistToggleButton } from '@/components/WishlistToggleButton';
import { ProductDetailTabs } from '@/components/ProductDetailTabs';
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
    <div className="min-h-screen pb-20 md:pb-10">
      {/* Warm Parchment Bento Product Stage */}
      <section className="bg-surface-warm text-gray-900 border-b border-amber-200/70">
        <div className="container mx-auto px-4 py-5 sm:py-8">
          <nav
            aria-label="Breadcrumb"
            className="text-xs sm:text-sm mb-5 flex items-center gap-2 text-gray-600 overflow-x-auto no-scrollbar whitespace-nowrap pb-1"
          >
            <Link href="/" className="hover:text-primary-container hover:underline shrink-0">
              Home
            </Link>
            <span className="shrink-0 text-gray-400">/</span>
            {product.category ? (
              <>
                <Link
                  href={`/category/${product.category.id}`}
                  className="hover:text-primary-container hover:underline shrink-0"
                >
                  {product.category.name}
                </Link>
                <span className="shrink-0 text-gray-400">/</span>
              </>
            ) : null}
            <span className="font-semibold text-navy-ink truncate">{product.title}</span>
          </nav>

          {/* Sculpted 12-Column Rich Bento Product Showcase */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left: Elevated White Gallery Stage (sticky on desktop) */}
            <div className="lg:col-span-7 lg:sticky lg:top-24 bg-white border border-amber-200/80 rounded-3xl p-4 sm:p-6 shadow-card">
              <ProductImageGallery
                images={product.images}
                title={product.title}
                discountPct={discountPct}
                hasDiscount={Boolean(hasDiscount)}
              />
            </div>

            {/* Right: Rich Bento Buy Box Stack */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* Brand / Category & Title */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {product.category?.name && (
                    <Link
                      href={`/category/${product.category_id || 'all'}`}
                      className="font-bold text-primary-container hover:underline"
                    >
                      {product.category.name}
                    </Link>
                  )}
                  {product.brand && (
                    <>
                      <span className="text-gray-400">·</span>
                      <span className="font-semibold text-gray-700">{product.brand}</span>
                    </>
                  )}
                  {product.subcategory && (
                    <Link
                      href={`/category/${product.category_id || 'all'}?subcategory=${encodeURIComponent(
                        product.subcategory
                      )}`}
                      className="font-semibold text-amber-ink bg-amber-tint border border-amber-200 px-2.5 py-0.5 rounded-full hover:bg-amber-100 transition"
                    >
                      {product.subcategory}
                    </Link>
                  )}
                </div>

                <h1 className="font-display text-[clamp(1.65rem,1.25rem+1.5vw,2.35rem)] font-extrabold leading-[1.1] tracking-[-0.025em] text-navy-ink text-balance">
                  {product.title}
                </h1>

                <div className="flex items-center gap-2.5 flex-wrap pt-0.5">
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
                        Read reviews
                      </a>
                    </>
                  ) : (
                    <a
                      href="#reviews"
                      className="text-xs font-semibold text-primary-container hover:underline"
                    >
                      Be the first to review
                    </a>
                  )}
                </div>
              </div>

              {/* Signature Split Indigo + Amber Price & MRP Discount Bento Card */}
              <div className="rounded-3xl overflow-hidden shadow-md grid grid-cols-12">
                <div
                  className={`${
                    hasDiscount ? 'col-span-8' : 'col-span-12'
                  } bg-gradient-to-br from-primary-container to-primary-deep text-white p-5 flex flex-col justify-center`}
                >
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <p className="font-display text-[clamp(1.9rem,1.5rem+1.3vw,2.5rem)] font-extrabold tabular-nums leading-none">
                      ₹{product.price.toFixed(2)}
                    </p>
                    {hasDiscount && (
                      <span className="text-sm sm:text-base text-indigo-200 line-through tabular-nums">
                        ₹{product.mrp!.toFixed(2)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-indigo-200 mt-1.5">MRP inclusive of all taxes</p>
                </div>

                {hasDiscount && (
                  <div className="col-span-4 bg-amber-gold text-navy-ink p-4 flex flex-col items-center justify-center text-center">
                    <span className="font-display text-2xl sm:text-3xl font-extrabold leading-none tabular-nums">
                      {discountPct}%
                    </span>
                    <span className="text-[11px] font-extrabold tracking-wider uppercase mt-0.5">
                      OFF
                    </span>
                  </div>
                )}
              </div>

              {/* Emerald Savings + Live Stock Strip */}
              <div className="rounded-2xl bg-emerald-tint border border-emerald-200/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-emerald-ink inline-flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" />
                  {hasDiscount
                    ? `You save ₹${(product.mrp! - product.price).toFixed(2)}`
                    : 'Verified store MRP'}
                </span>
                <span
                  className={`font-bold px-2.5 py-0.5 rounded-full ${
                    product.stock > 0
                      ? 'bg-white/90 text-emerald-ink'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  {product.stock > 0 ? `In stock · ${product.stock} left` : 'Out of stock'}
                </span>
              </div>

              {/* Tactile Action Card: Variant Pills + Stepper + Add to Cart + Wishlist */}
              <div className="bg-white border border-gray-200/90 rounded-3xl p-5 shadow-card">
                <AddToCartButton
                  product={product}
                  wishlistControl={<WishlistToggleButton product={product} compact />}
                />
              </div>
            </div>
          </div>

          {/* 3 Color-Tinted Bento Trust Tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-6">
            <div className="rounded-2xl bg-amber-tint/70 border border-amber-200/80 p-4 flex items-center gap-3.5">
              <span className="h-10 w-10 rounded-xl bg-amber-gold text-navy-ink flex items-center justify-center shrink-0">
                <Truck className="h-5 w-5" />
              </span>
              <div>
                <p className="font-display font-bold text-sm text-navy-ink">Free shipping</p>
                <p className="text-xs text-gray-700">1st order &amp; orders ₹500+</p>
              </div>
            </div>

            <div className="rounded-2xl bg-indigo-50/90 border border-indigo-200/70 p-4 flex items-center gap-3.5">
              <span className="h-10 w-10 rounded-xl bg-primary-container text-white flex items-center justify-center shrink-0">
                <RotateCcw className="h-5 w-5" />
              </span>
              <div>
                <Link
                  href="/refund-policy"
                  className="font-display font-bold text-sm text-navy-ink hover:text-primary-container hover:underline"
                >
                  7-day replacement
                </Link>
                <p className="text-xs text-gray-700">Damaged or wrong item swapped</p>
              </div>
            </div>

            <div className="rounded-2xl bg-emerald-tint/90 border border-emerald-200/80 p-4 flex items-center gap-3.5">
              <span className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <p className="font-display font-bold text-sm text-navy-ink">100% genuine</p>
                <p className="text-xs text-gray-700">Direct curated brands</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Tabs (Specifications / Details / Delivery) + Reviews + Related */}
      <div className="container mx-auto px-4 pt-8">
        <ProductDetailTabs
          description={product.description}
          specificationRows={specificationRows}
          sku={product.sku}
          categoryId={product.category_id}
          categoryName={product.category?.name}
          brand={product.brand}
        />

        {/* Customer Ratings & Reviews */}
        <ProductReviews
          productId={product.id}
          productTitle={product.title}
          initialReviews={reviews}
        />

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="mt-10">
            <h2 className="font-display text-2xl font-bold mb-6">Related Products</h2>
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
    </div>
  );
}
