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
  const sampleImageByCategory = new Map<string, string>();
  for (const prod of allProducts) {
    if (prod.category_id) {
      productCountByCategory.set(
        prod.category_id,
        (productCountByCategory.get(prod.category_id) || 0) + 1
      );
      if (
        !sampleImageByCategory.has(prod.category_id) &&
        Array.isArray(prod.images) &&
        typeof prod.images[0] === 'string' &&
        prod.images[0].startsWith('http')
      ) {
        sampleImageByCategory.set(prod.category_id, prod.images[0]);
      }
    }
  }

  const featuredCat = categories[0] || null;
  const wideCat = categories[1] || null;
  const compactCats = categories.slice(2, 4);
  const extraCats = categories.slice(4);

  return (
    <div className="min-h-screen">
      {/* 1. Compact Header + Department-First Bento Grid (Subframe B + Modern Web Guidance) */}
      <section className="bg-surface-warm text-gray-900 border-b border-amber-200/70">
        <div className="container mx-auto px-4 py-6 sm:py-9 lg:py-11 space-y-6 sm:space-y-8">
          {/* Compact Top Hero Band */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-8 space-y-3.5">
              <h1 className="font-display text-[clamp(2rem,1.4rem+2.4vw,3.25rem)] font-extrabold leading-[1.06] tracking-[-0.03em] text-navy-ink text-balance">
                Stationery &amp; books, delivered.
              </h1>
              <p className="text-gray-700 text-sm sm:text-base max-w-lg text-pretty">
                Genuine Pune store stock. Free shipping on your 1st order &amp; ₹500+.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Link
                  href="/category/all"
                  className="inline-flex items-center justify-center gap-2 bg-primary-container text-white px-5 py-3 rounded-xl text-sm font-semibold hover:bg-primary-deep active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container transition shadow-sm"
                >
                  <span>Explore Catalog</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#bundles"
                  className="inline-flex items-center justify-center gap-2 bg-white text-navy-ink border border-gray-300 px-5 py-3 rounded-xl text-sm font-semibold hover:border-indigo-300 hover:bg-indigo-50/40 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container transition"
                >
                  <span>Value Kits</span>
                </a>
              </div>
            </div>

            {/* Compact Scannable Trust Card */}
            <div className="lg:col-span-4 bg-white/95 border border-amber-200/80 rounded-2xl p-4 shadow-card space-y-2.5 text-xs">
              <div className="flex items-center gap-3">
                <span className="h-8 w-8 rounded-xl bg-amber-tint text-amber-ink flex items-center justify-center shrink-0">
                  <Truck className="h-4 w-4" />
                </span>
                <div>
                  <p className="font-bold text-navy-ink">Free shipping</p>
                  <p className="text-gray-600">1st order &amp; ₹500+</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="h-8 w-8 rounded-xl bg-indigo-50 text-primary-container flex items-center justify-center shrink-0">
                  <RotateCcw className="h-4 w-4" />
                </span>
                <div>
                  <Link href="/refund-policy" className="font-bold text-navy-ink hover:text-primary-container hover:underline">
                    7-day replacement
                  </Link>
                  <p className="text-gray-600">Easy swaps on damage</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="h-8 w-8 rounded-xl bg-emerald-tint text-emerald-ink flex items-center justify-center shrink-0">
                  {totalRealReviews > 0 ? (
                    <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                </span>
                <div>
                  <p className="font-bold text-navy-ink">
                    {totalRealReviews > 0
                      ? `${overallAvgRating.toFixed(1)}/5 rated (${totalRealReviews})`
                      : '100% genuine stock'}
                  </p>
                  <p className="text-gray-600">Verified brands &amp; MRP</p>
                </div>
              </div>
            </div>
          </div>

          {/* Department-First Bento Grid */}
          {categories.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-navy-ink">
                  Shop by department
                </h2>
                <Link
                  href="/category/all"
                  className="text-primary-container font-semibold text-xs sm:text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container rounded"
                >
                  All departments &rarr;
                </Link>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-12 gap-3.5 sm:gap-4">
                {/* Featured Large Bento Tile (Slot 0) */}
                {featuredCat && (
                  <Link
                    href={`/category/${featuredCat.id}`}
                    className="col-span-2 lg:col-span-6 lg:row-span-2 group rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                  >
                    <article className="relative h-full min-h-[230px] sm:min-h-[300px] rounded-3xl overflow-hidden border border-amber-200/80 bg-navy-ink shadow-card hover:shadow-card-hover transition-all">
                      <Image
                        src={sampleImageByCategory.get(featuredCat.id) || '/hero-stationery.jpg'}
                        alt={featuredCat.name}
                        fill
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        className="object-cover group-hover:scale-[1.03] transition-transform duration-500"
                        priority
                        fetchPriority="high"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent" />
                      <div className="relative h-full p-5 sm:p-6 flex flex-col justify-end">
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                              {featuredCat.name}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-200 mt-1 tabular-nums">
                              {productCountByCategory.get(featuredCat.id) || 0} items
                            </p>
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-amber-gold text-navy-ink px-3.5 py-2 text-xs font-bold shadow-sm group-hover:bg-amber-400 transition">
                            Shop
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </div>
                    </article>
                  </Link>
                )}

                {/* Wide Split Bento Tile (Slot 1) */}
                {wideCat && (
                  <Link
                    href={`/category/${wideCat.id}`}
                    className="col-span-2 lg:col-span-6 group rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                  >
                    <article className="h-full min-h-[145px] bg-white border border-gray-200/90 rounded-3xl overflow-hidden shadow-card hover:shadow-card-hover hover:border-indigo-300 transition-all grid grid-cols-12">
                      <div className="col-span-7 p-5 flex flex-col justify-between gap-2">
                        <div>
                          <h3 className="font-display text-lg sm:text-xl font-bold text-navy-ink group-hover:text-primary-container transition">
                            {wideCat.name}
                          </h3>
                          <p className="text-xs text-gray-500 mt-1 tabular-nums">
                            {productCountByCategory.get(wideCat.id) || 0} items
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-primary-container inline-flex items-center gap-1">
                          Explore <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <div className="col-span-5 relative bg-slate-50 min-h-[130px]">
                        <Image
                          src={sampleImageByCategory.get(wideCat.id) || '/hero-stationery.jpg'}
                          alt={wideCat.name}
                          fill
                          sizes="(max-width: 1024px) 45vw, 22vw"
                          className="object-cover group-hover:scale-[1.04] transition-transform duration-500"
                        />
                      </div>
                    </article>
                  </Link>
                )}

                {/* Compact Visual Bento Tiles (Slots 2 & 3) */}
                {compactCats.map((cat, idx) => {
                  const visual = getCategoryVisualMeta(cat.name);
                  const Icon = visual.icon;
                  const imgUrl = sampleImageByCategory.get(cat.id);
                  const count = productCountByCategory.get(cat.id) || 0;
                  return (
                    <Link
                      key={cat.id}
                      href={`/category/${cat.id}`}
                      className="col-span-1 lg:col-span-3 group rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                    >
                      <article
                        className={`relative h-full min-h-[145px] rounded-3xl overflow-hidden border transition-all shadow-card hover:shadow-card-hover ${
                          imgUrl
                            ? 'border-slate-800/30 bg-slate-900 text-white'
                            : idx === 0
                              ? 'border-gray-200/90 bg-white text-navy-ink hover:border-indigo-300'
                              : 'border-amber-200/90 bg-amber-50/70 text-navy-ink hover:border-amber-300'
                        }`}
                      >
                        {imgUrl && (
                          <>
                            <Image
                              src={imgUrl}
                              alt={cat.name}
                              fill
                              sizes="(max-width: 1024px) 50vw, 25vw"
                              className="object-cover group-hover:scale-[1.04] transition-transform duration-500"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent" />
                          </>
                        )}
                        <div className="relative h-full p-4 flex flex-col justify-between gap-3">
                          {!imgUrl && (
                            <span
                              className={`h-9 w-9 rounded-xl ${visual.accentBg} flex items-center justify-center`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                          )}
                          <div className={imgUrl ? 'mt-auto' : ''}>
                            <h3 className="font-display text-base sm:text-lg font-bold leading-snug">
                              {cat.name}
                            </h3>
                            <p
                              className={`text-xs mt-0.5 tabular-nums ${
                                imgUrl ? 'text-slate-200' : 'text-gray-500'
                              }`}
                            >
                              {count} items
                            </p>
                          </div>
                        </div>
                      </article>
                    </Link>
                  );
                })}

                {/* Bottom Row: Value Kits Indigo Tile + Extra Categories + 1st Order Free Shipping Tile */}
                {curatedBundles.length > 0 && (
                  <a
                    href="#bundles"
                    className="col-span-2 lg:col-span-5 group rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                  >
                    <article className="h-full min-h-[128px] bg-primary-container text-white rounded-3xl p-5 flex items-center justify-between gap-4 shadow-card hover:bg-primary-deep transition">
                      <div className="space-y-1.5">
                        <h3 className="font-display text-lg sm:text-xl font-bold">
                          School &amp; Study Kits
                        </h3>
                        <p className="text-xs text-indigo-100">Ready-packed value bundles</p>
                      </div>
                      <span className="shrink-0 bg-white text-primary-container px-3.5 py-2 rounded-xl text-xs font-bold group-hover:bg-amber-tint transition">
                        Browse Kits
                      </span>
                    </article>
                  </a>
                )}

                {extraCats.map((cat) => {
                  const visual = getCategoryVisualMeta(cat.name);
                  const Icon = visual.icon;
                  const count = productCountByCategory.get(cat.id) || 0;
                  return (
                    <Link
                      key={cat.id}
                      href={`/category/${cat.id}`}
                      className="col-span-1 lg:col-span-4 group rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                    >
                      <article className="h-full min-h-[128px] bg-white border border-gray-200/90 rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-2 shadow-card hover:shadow-card-hover hover:border-indigo-300 transition">
                        <span
                          className={`h-9 w-9 rounded-xl ${visual.accentBg} flex items-center justify-center group-hover:bg-primary-container group-hover:text-white transition`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div>
                          <h3 className="font-display text-base sm:text-lg font-bold text-navy-ink group-hover:text-primary-container transition">
                            {cat.name}
                          </h3>
                          <p className="text-xs text-gray-500 tabular-nums">{count} items</p>
                        </div>
                      </article>
                    </Link>
                  );
                })}

                <Link
                  href="/category/all"
                  className="col-span-2 lg:col-span-3 group rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container"
                >
                  <article className="h-full min-h-[128px] bg-amber-gold text-navy-ink rounded-3xl p-5 flex flex-col justify-between shadow-card hover:brightness-95 transition">
                    <span className="text-xs font-bold opacity-80">New here?</span>
                    <div>
                      <h3 className="font-display text-lg font-extrabold leading-snug">
                        First order ships free
                      </h3>
                      <p className="text-xs font-semibold opacity-80 mt-0.5">Plus orders ₹500+</p>
                    </div>
                  </article>
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. Flash Deals + Offer Countdown */}
      {flashDeals.length > 0 && (
        <section className="container mx-auto px-4 py-9 sm:py-12">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Today&apos;s Deals
            </h2>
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

      {/* 3. Curated Stationery Package Bundles / Kits */}
      <BundleKitsSection bundles={curatedBundles} />

      {/* 4. Featured Products Grid */}
      <section className="container mx-auto px-4 py-9 sm:py-12 pb-14">
        <div className="flex flex-wrap items-end justify-between mb-6 gap-3">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            Best Sellers
          </h2>
          <Link
            href="/category/all"
            className="text-primary-container dark:text-amber-300 font-semibold text-sm hover:underline"
          >
            Browse All &rarr;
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
            <p className="text-gray-600 text-base">No products available right now.</p>
          </div>
        )}
      </section>
    </div>
  );
}
