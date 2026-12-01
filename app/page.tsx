import Link from 'next/link';
import Image from 'next/image';
import { getCategories, getFeaturedProducts } from '@/lib/actions/products';
import { ProductCard } from '@/components/ProductCard';
import { ArrowRight, ShieldCheck, Truck, Sparkles, Tag } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [categories, featuredProducts] = await Promise.all([
    getCategories(),
    getFeaturedProducts(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8 space-y-14">
      {/* Revamped Editorial Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-amber-100 bg-[#FAF6EE] text-slate-900 shadow-lg">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
          <div className="lg:col-span-6 p-8 md:p-12 z-10 space-y-5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold tracking-wide uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              Curated Stationery &amp; Office Essentials
            </span>
            <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-indigo-950 leading-tight">
              Elevate Your Desk with Shubhdeep Marketplace
            </h1>
            <p className="text-slate-700 text-base md:text-lg max-w-xl leading-relaxed">
              Discover fine notebooks, fountain pens, vibrant art supplies, and everyday
              office essentials crafted for students, creators, and professionals.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/category/all"
                className="inline-flex items-center gap-2 bg-indigo-900 text-white px-7 py-3.5 rounded-xl font-semibold hover:bg-indigo-800 transition shadow-sm"
              >
                Shop Collection
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 bg-white text-indigo-900 border border-indigo-200 px-6 py-3.5 rounded-xl font-semibold hover:bg-indigo-50 transition"
              >
                Bulk &amp; School Inquiries
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6 relative h-64 sm:h-80 lg:h-[420px] w-full">
            <Image
              src="/hero-stationery.jpg"
              alt="Curated stationery desk flat-lay"
              fill
              priority
              className="object-cover object-right"
            />
          </div>
        </div>
      </section>

      {/* Value Highlights */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-5 flex items-center gap-4 shadow-sm">
          <div className="p-3 rounded-xl bg-indigo-50 text-indigo-800">
            <Truck className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-gray-900">Free Shipping on First Order</h3>
            <p className="text-xs text-gray-600">Standard ₹49 shipping from your 2nd order onward</p>
          </div>
        </div>
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-5 flex items-center gap-4 shadow-sm">
          <div className="p-3 rounded-xl bg-amber-50 text-amber-700">
            <Tag className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-gray-900">Value MRP Discounts</h3>
            <p className="text-xs text-gray-600">Transparent savings on every pack</p>
          </div>
        </div>
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-5 flex items-center gap-4 shadow-sm">
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-gray-900">Flexible Payments</h3>
            <p className="text-xs text-gray-600">Pay via Razorpay or Cash on Delivery</p>
          </div>
        </div>
      </section>

      {/* Categories */}
      <section>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl md:text-3xl font-bold">Shop by Category</h2>
          <Link
            href="/category/all"
            className="text-sm font-semibold text-indigo-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1"
          >
            View All <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {categories.length === 0 ? (
          <div className="bg-white text-gray-700 border border-gray-200 rounded-2xl p-8 text-center">
            Categories will appear here once configured in your store.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`/category/${category.id}`}
                className="bg-white border border-gray-200 rounded-2xl p-5 text-center hover:border-indigo-500 transition hover:shadow-md group"
              >
                <h3 className="text-base font-semibold text-gray-900 group-hover:text-indigo-800">
                  {category.name}
                </h3>
                <p className="text-xs text-gray-500 mt-1">Explore &rarr;</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Featured Products */}
      <section>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl md:text-3xl font-bold">Best Sellers</h2>
          <Link
            href="/category/all"
            className="text-sm font-semibold text-indigo-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1"
          >
            Browse Catalog <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {featuredProducts.length === 0 ? (
          <div className="bg-white text-gray-700 border border-gray-200 rounded-2xl p-8 text-center">
            No products available right now. Check back soon!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
