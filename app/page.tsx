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
  BookOpen,
  Briefcase,
  Layers,
  NotebookPen,
  Palette,
  PenTool,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
} from 'lucide-react';

function getCategoryVisualMeta(categoryName: string): {
  icon: typeof BookOpen;
  accentBg: string;
  subtitle: string;
} {
  const lower = categoryName.toLowerCase();
  if (lower.includes('notebook') || lower.includes('diary') || lower.includes('register')) {
    return {
      icon: NotebookPen,
      accentBg: 'bg-indigo-50 text-primary-container',
      subtitle: 'Ruled, long books & journals',
    };
  }
  if (lower.includes('book') || lower.includes('novel') || lower.includes('academic') || lower.includes('exam')) {
    return {
      icon: BookOpen,
      accentBg: 'bg-indigo-50 text-primary-container',
      subtitle: 'Textbooks, exam prep & reading',
    };
  }
  if (lower.includes('pen') || lower.includes('pencil') || lower.includes('writing') || lower.includes('marker')) {
    return {
      icon: PenTool,
      accentBg: 'bg-slate-100 text-navy-ink',
      subtitle: 'Gel, ball, markers & refills',
    };
  }
  if (lower.includes('art') || lower.includes('craft') || lower.includes('paint') || lower.includes('colour')) {
    return {
      icon: Palette,
      accentBg: 'bg-amber-tint text-amber-ink',
      subtitle: 'Colours, brushes & sketchbooks',
    };
  }
  if (lower.includes('office') || lower.includes('file') || lower.includes('desk')) {
    return {
      icon: Briefcase,
      accentBg: 'bg-indigo-50 text-primary-container',
      subtitle: 'Files, staplers & desk essentials',
    };
  }
  return {
    icon: Layers,
    accentBg: 'bg-amber-tint text-amber-ink',
    subtitle: 'Curated genuine stationery',
  };
}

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
  const productCountByCategory = new Map<string, number>();
  for (const prod of allProducts) {
    if (prod.category_id) {
      productCountByCategory.set(
        prod.category_id,
        (productCountByCategory.get(prod.category_id) || 0) + 1
      );
    }
  }

  return (
    <div className="min-h-screen">
      {/* 1. Editorial Desk Split Hero (Direction A — Subframe + Modern Web Guidance) */}
      <section className="bg-surface-warm text-gray-900 border-b border-amber-200/70">
        <div className="container mx-auto px-4 py-8 sm:py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-5 sm:space-y-6">
            <p className="text-xs sm:text-sm font-semibold text-primary-container tracking-wide">
              Shubhdeep Enterprises · Books &amp; Stationery, Pune
            </p>

            <h1 className="text-[clamp(2rem,1.4rem+2.5vw,3.35rem)] font-extrabold leading-[1.08] tracking-[-0.025em] text-navy-ink text-balance">
              Quality stationery and books for every desk and school bag.
            </h1>

            <p className="text-gray-700 text-sm sm:text-base md:text-lg max-w-xl leading-relaxed">
              From ruled notebooks and fine pens to textbooks and art supplies, we stock genuine
              brands with transparent MRP discounts and deliver across India.
            </p>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-1">
              <Link
                href="/category/all"
                className="inline-flex items-center justify-center gap-2 bg-primary-container text-white px-6 py-3.5 rounded-xl font-semibold hover:bg-primary-deep active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container transition shadow-sm"
              >
                <span>Explore Full Catalog</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#bundles"
                className="inline-flex items-center justify-center gap-2 bg-white text-navy-ink border border-gray-300 px-6 py-3.5 rounded-xl font-semibold hover:bg-amber-50/70 hover:border-amber-300 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container transition"
              >
                <span>Browse Value Kits</span>
              </a>
            </div>

            {/* Clean Hairline Trust Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-5 pt-5 border-t border-amber-200/80 max-w-2xl text-xs text-gray-700">
              <div className="flex items-center gap-2.5">
                <Truck className="h-4 w-4 text-primary-container shrink-0" />
                <span>Free shipping on 1st order &amp; ₹500+</span>
              </div>
              <div className="flex items-center gap-2.5">
                <RotateCcw className="h-4 w-4 text-primary-container shrink-0" />
                <Link href="/refund-policy" className="hover:text-primary-container hover:underline">
                  7-day easy replacement
                </Link>
              </div>
              <div className="flex items-center gap-2.5">
                {totalRealReviews > 0 ? (
                  <>
                    <Star className="h-4 w-4 fill-amber-400 text-amber-500 shrink-0" />
                    <span>
                      {overallAvgRating.toFixed(1)}/5 ({totalRealReviews}{' '}
                      {totalRealReviews === 1 ? 'review' : 'reviews'})
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                    <span>100% genuine stock</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="relative aspect-[4/3] lg:aspect-[5/4] w-full rounded-2xl overflow-hidden shadow-lg border border-amber-200/90 bg-white">
              <Image
                src="/hero-stationery.jpg"
                alt="Curated notebooks, pens, and stationery essentials"
                fill
                sizes="(max-width: 1024px) 100vw, 42vw"
                className="object-cover"
                priority
                fetchPriority="high"
              />
              <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-xs bg-white/95 backdrop-blur-sm border border-amber-200/90 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 shadow-sm">
                <span className="h-7 w-7 rounded-lg bg-amber-tint text-amber-ink flex items-center justify-center shrink-0">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-navy-ink truncate">Fresh term stock is in</p>
                  <p className="text-[11px] text-gray-600 truncate">
                    Dhayari, Pune · All-India dispatch
                  </p>
                </div>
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

      {/* 3. Categories Showcase (Direction A — Editorial Aisle Grid + School Kits Strip) */}
      {categories.length > 0 && (
        <section className="container mx-auto px-4 pb-10 sm:pb-14">
          <div className="flex flex-wrap items-end justify-between mb-5 sm:mb-7 gap-3">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Shop by category</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                Find what you need, aisle by aisle.
              </p>
            </div>
            <Link
              href="/category/all"
              className="text-primary-container dark:text-amber-300 font-semibold text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container rounded"
            >
              View all categories &rarr;
            </Link>
          </div>

          <div className="flex overflow-x-auto no-scrollbar snap-x snap-mandatory gap-3.5 -mx-4 px-4 pb-2 sm:mx-0 sm:px-0 sm:pb-0 sm:grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 sm:gap-4 sm:overflow-visible">
            {categories.map((category) => {
              const visual = getCategoryVisualMeta(category.name);
              const Icon = visual.icon;
              const itemCount = productCountByCategory.get(category.id) || 0;
              return (
                <Link
                  key={category.id}
                  href={`/category/${category.id}`}
                  className="shrink-0 w-48 sm:w-auto snap-start group rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                >
                  <article className="h-full bg-white text-gray-900 border border-gray-200/90 rounded-2xl p-4 sm:p-5 hover:shadow-card-hover hover:border-indigo-300 active:scale-[0.99] transition-all shadow-card flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className={`w-10 h-10 rounded-xl ${visual.accentBg} flex items-center justify-center group-hover:bg-primary-container group-hover:text-white transition-colors`}
                        >
                          <Icon className="h-5 w-5" />
                        </div>
                        {itemCount > 0 && (
                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            {itemCount} {itemCount === 1 ? 'item' : 'items'}
                          </span>
                        )}
                      </div>
                      <div>
                        <h3 className="font-bold text-sm sm:text-base text-navy-ink group-hover:text-primary-container transition-colors">
                          {category.name}
                        </h3>
                        <p className="text-xs text-gray-600 mt-1 leading-snug">
                          {visual.subtitle}
                        </p>
                      </div>
                    </div>
                  </article>
                </Link>
              );
            })}
          </div>

          {/* Direction A Horizontal Value Kits Spotlight Strip */}
          {curatedBundles.length > 0 && (
            <div className="mt-4 bg-white text-gray-900 border border-amber-200/90 rounded-2xl p-4 sm:px-5 sm:py-4 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-tint text-amber-ink flex items-center justify-center shrink-0">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm sm:text-base text-navy-ink">
                    School &amp; Study Value Kits
                  </h3>
                  <p className="text-xs text-gray-600">
                    Ready-packed stationery sets combining notebooks, pens, and desk essentials in one order.
                  </p>
                </div>
              </div>
              <a
                href="#bundles"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-gray-300 bg-surface-warm text-xs font-semibold text-navy-ink hover:border-indigo-300 hover:text-primary-container transition shrink-0"
              >
                <span>See kits</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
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
