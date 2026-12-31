import Link from 'next/link';
import Image from 'next/image';
import {
  getCategories,
  getDiscountPercentage,
  getCachedHomeCatalog,
} from '@/lib/actions/products';
import { ProductCard } from '@/components/ProductCard';
import { OfferCountdown } from '@/components/OfferCountdown';
import { BundleKitsSection } from '@/components/BundleKitsSection';
import { buildCuratedBundles } from '@/lib/utils/bundles';
import { getAllProductRatingSummaries } from '@/lib/actions/reviews';
import {
  ArrowRight,
  Sparkles,
  BookOpen,
  Truck,
  ShieldCheck,
  RotateCcw,
  Star,
} from 'lucide-react';

export const revalidate = 300;

export default async function Home() {
  const [categories, allProducts, ratingSummaries] = await Promise.all([
    getCategories(),
    getCachedHomeCatalog(),
    getAllProductRatingSummaries(),
  ]);
  const featuredProducts = allProducts.slice(0, 8);

  const ratedProductsList = Object.values(ratingSummaries);
  const totalRealReviews = ratedProductsList.reduce((sum, r) => sum + r.count, 0);
  const overallAvgRating =
    totalRealReviews > 0
      ? Math.round(
          (ratedProductsList.reduce((sum, r) => sum + r.average * r.count, 0) /
            totalRealReviews) *
            10
        ) / 10
      : 0;

  const discountedDeals = [...allProducts]
    .filter((p) => p.stock > 0 && getDiscountPercentage(p.price, p.mrp) > 0)
    .sort(
      (a, b) => getDiscountPercentage(b.price, b.mrp) - getDiscountPercentage(a.price, a.mrp)
    )
    .slice(0, 4);

  const flashDeals =
    discountedDeals.length > 0 ? discountedDeals : featuredProducts.slice(0, 4);

  const curatedBundles = buildCuratedBundles(allProducts);

  return (
    <div className="min-h-screen">
      {/* 1. Editorial Parchment Hero (Academic Parchment Stitch Revamp) */}
      <section className="bg-surface-warm text-gray-900 border-b border-amber-200/80">
        <div className="container mx-auto px-4 py-8 sm:py-12 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-7 space-y-5 sm:space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-tint border border-amber-300 px-3 py-1.5 text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-amber-ink">
              <Sparkles className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <span>Shubhdeep Enterprises | Trusted Academic &amp; Stationery Store</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold leading-tight tracking-[-0.025em] text-navy-ink">
              Quality Stationery for Every Study Desk.
            </h1>

            <p className="text-gray-700 text-sm sm:text-base md:text-lg max-w-2xl leading-relaxed">
              Shop genuine notebooks, archival papers, fine writing instruments, art supplies,
              and bundled school kits with transparent MRP discounts. Enjoy{' '}
              <strong className="text-navy-ink">Free Shipping on your first order</strong> and on
              all subsequent orders above <strong className="text-navy-ink">₹500</strong>.
            </p>

            {/* Quick Category Pills */}
            {categories.length > 0 && (
              <div className="flex items-center gap-2 pt-1 overflow-x-auto no-scrollbar whitespace-nowrap -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mr-1 shrink-0">
                  Popular:
                </span>
                {categories.slice(0, 5).map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/category/${cat.id}`}
                    className="px-3 py-1.5 rounded-full bg-white border border-gray-200 hover:border-indigo-300 text-xs font-semibold text-navy-ink hover:text-primary-container transition shadow-sm shrink-0"
                  >
                    {cat.name}
                  </Link>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 pt-1">
              <Link
                href="/category/all"
                className="inline-flex items-center justify-center gap-2 bg-primary-container text-white px-6 py-3.5 rounded-xl font-semibold hover:bg-primary-deep active:scale-[0.99] transition shadow-md"
              >
                <span>Explore Full Catalog</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#bundles"
                className="inline-flex items-center justify-center gap-2 bg-white text-primary-container border border-indigo-200 px-6 py-3.5 rounded-xl font-semibold hover:bg-indigo-50 transition"
              >
                <span>Browse Value Kits</span>
              </a>
            </div>

            {/* Trust Micro-Badges */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-4 border-t border-amber-200/80 max-w-lg text-[11px] sm:text-xs">
              <div>
                {totalRealReviews > 0 ? (
                  <>
                    <p className="font-extrabold text-sm sm:text-base text-navy-ink flex items-center gap-1">
                      <Star className="h-4 w-4 fill-amber-400 text-amber-500 shrink-0" />
                      {overallAvgRating.toFixed(1)} / 5
                    </p>
                    <p className="text-gray-600">{totalRealReviews} customer review{totalRealReviews === 1 ? '' : 's'}</p>
                  </>
                ) : (
                  <>
                    <p className="font-extrabold text-sm sm:text-base text-navy-ink flex items-center gap-1">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                      Genuine Stock
                    </p>
                    <p className="text-gray-600">Direct curated brands</p>
                  </>
                )}
              </div>
              <div>
                <p className="font-extrabold text-sm sm:text-base text-navy-ink">Free Delivery</p>
                <p className="text-gray-600">1st order &amp; ₹500+</p>
              </div>
              <div>
                <p className="font-extrabold text-sm sm:text-base text-navy-ink">7-Day Policy</p>
                <Link href="/refund-policy" className="text-primary-container hover:underline">
                  Easy Replacement
                </Link>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="relative h-72 sm:h-96 w-full rounded-2xl overflow-hidden shadow-xl border border-amber-200 bg-white">
              <Image
                src="/hero-stationery.jpg"
                alt="Curated notebooks, pens, and stationery essentials"
                fill
                sizes="(max-width: 1024px) 100vw, 42vw"
                className="object-cover"
                priority
              />
              <div className="absolute bottom-3 left-3 right-3 bg-white/95 backdrop-blur-sm border border-amber-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 shadow-sm">
                <div>
                  <p className="text-xs font-bold text-navy-ink">100% Genuine Stationery</p>
                  <p className="text-[11px] text-gray-600">Dhayari, Pune Store &amp; All-India Dispatch</p>
                </div>
                <span className="rounded-full bg-emerald-tint text-emerald-ink text-[11px] font-bold px-2.5 py-1">
                  Fresh Stock
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Flash Deals + Offer Closes In Countdown */}
      {flashDeals.length > 0 && (
        <section className="container mx-auto px-4 py-10 sm:py-14">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 sm:mb-8">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Limited Time Markdown
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mt-1">
                Today&apos;s Stationery &amp; Study Deals
              </h2>
            </div>
            <OfferCountdown />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {flashDeals.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                ratingSummary={ratingSummaries[product.id] || null}
              />
            ))}
          </div>
        </section>
      )}

      {/* 3. Categories Showcase */}
      {categories.length > 0 && (
        <section className="container mx-auto px-4 pb-10 sm:pb-14">
          <div className="flex flex-wrap items-end justify-between mb-6 sm:mb-7 gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-amber-400">
                Browse Departments
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold mt-1">Shop by Category</h2>
            </div>
            <Link
              href="/category/all"
              className="text-indigo-700 dark:text-amber-300 font-semibold text-sm hover:underline"
            >
              View All Categories &rarr;
            </Link>
          </div>
          <div className="flex overflow-x-auto no-scrollbar snap-x snap-mandatory gap-3 -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0 sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:gap-4 sm:overflow-visible">
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`/category/${category.id}`}
                className="shrink-0 w-36 sm:w-auto snap-start bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 hover:shadow-card-hover hover:border-indigo-300 transition-all text-center group shadow-card"
              >
                <div className="w-11 h-11 mx-auto mb-3 rounded-xl bg-indigo-50 text-primary-container flex items-center justify-center group-hover:bg-primary-container group-hover:text-white transition">
                  <BookOpen className="h-5 w-5" />
                </div>
                <h3 className="font-semibold text-sm text-navy-ink group-hover:text-primary-container transition">
                  {category.name}
                </h3>
                <p className="text-[11px] text-gray-500 mt-1">Explore items &rarr;</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 4. Curated Stationery Package Bundles / Kits */}
      <BundleKitsSection bundles={curatedBundles} />

      {/* 5. Featured Products Grid */}
      <section className="container mx-auto px-4 py-10 sm:py-12">
        <div className="flex flex-wrap items-end justify-between mb-6 sm:mb-8 gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-amber-400">
              Hand-Picked Collection
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold mt-1">Best Sellers &amp; Essentials</h2>
          </div>
          <Link
            href="/category/all"
            className="text-indigo-700 dark:text-amber-300 font-semibold text-sm hover:underline"
          >
            Browse All Products &rarr;
          </Link>
        </div>

        {featuredProducts.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
            {featuredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                ratingSummary={ratingSummaries[product.id] || null}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-12 bg-white text-gray-900 border border-gray-200 rounded-2xl shadow-card">
            <p className="text-gray-600 text-lg">No products available at the moment.</p>
          </div>
        )}
      </section>

      {/* 6. Institutional Trust & Replacement Guarantee Highlights */}
      <section className="container mx-auto px-4 pb-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-card flex items-start gap-4">
            <div className="p-3 rounded-xl bg-emerald-tint text-emerald-ink">
              <Truck className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-bold text-base text-navy-ink">
                Free Shipping on 1st Order &amp; ₹500+
              </h3>
              <p className="text-sm text-gray-600 mt-1">
                Enjoy ₹0 delivery on your very first order, and free shipping on every order
                above ₹500 afterward.
              </p>
            </div>
          </div>

          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-card flex items-start gap-4">
            <div className="p-3 rounded-xl bg-amber-tint text-amber-ink">
              <RotateCcw className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-bold text-base text-navy-ink">
                7-Day Replacement &amp; Refund Policy
              </h3>
              <p className="text-sm text-gray-600 mt-1">
                Damaged or wrong item delivered? Request an easy replacement or full refund
                within 7 days.{' '}
                <Link href="/refund-policy" className="text-primary-container font-semibold hover:underline">
                  Read Policy &rarr;
                </Link>
              </p>
            </div>
          </div>

          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-card flex items-start gap-4">
            <div className="p-3 rounded-xl bg-indigo-50 text-primary-container">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-bold text-base text-navy-ink">
                Transparent MRP &amp; Secure Payments
              </h3>
              <p className="text-sm text-gray-600 mt-1">
                Pay safely with UPI, Cards, Net Banking via Razorpay, or Cash on Delivery with
                verified product pricing.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
