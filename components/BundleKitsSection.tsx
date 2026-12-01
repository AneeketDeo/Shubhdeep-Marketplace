'use client';

import Image from 'next/image';
import Link from 'next/link';
import { PackageCheck, ShoppingCart, CheckCircle2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CuratedBundle } from '@/lib/utils/bundles';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { getDefaultVariantSelection } from '@/lib/utils/variants';

export function BundleKitsSection({ bundles }: { bundles: CuratedBundle[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, showToast } = useAppAuth();
  const addItem = useCartStore((state) => state.addItem);
  const [addedBundleId, setAddedBundleId] = useState<string | null>(null);

  if (!bundles || bundles.length === 0) return null;

  const handleAddBundle = (bundle: CuratedBundle) => {
    if (!user) {
      showToast('Please sign in to add bundles to your cart', { type: 'info' });
      router.push(`/auth/login?redirect=${encodeURIComponent(pathname || '/')}`);
      return;
    }

    let addedCount = 0;
    for (const item of bundle.items) {
      const res = addItem({
        id: item.id,
        title: item.title,
        price: item.price,
        mrp: item.mrp,
        image: item.images?.[0] || '/placeholder-product.svg',
        stock: item.stock,
        categoryName: item.category?.name,
        variant: getDefaultVariantSelection(item.title, item.category?.name),
      });
      if (res.ok) addedCount++;
    }

    if (addedCount === 0) {
      showToast('Bundle items are already at maximum stock in your cart', { type: 'info' });
      return;
    }

    setAddedBundleId(bundle.id);
    showToast(`Added "${bundle.title}" (${addedCount} items) to cart`, {
      type: 'success',
      actionHref: '/cart',
      actionLabel: 'View Cart',
    });
    router.refresh();
    setTimeout(() => setAddedBundleId(null), 1800);
  };

  return (
    <section id="bundles" className="container mx-auto px-4 py-14">
      <div className="bg-surface-warm border border-amber-200 rounded-3xl p-6 md:p-10 shadow-card space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-tint border border-amber-300 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-ink">
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              Curated Value Bundles
            </span>
            <h2 className="text-3xl font-bold tracking-tight text-navy-ink">
              Stationery Package Bundles &amp; Study Kits
            </h2>
            <p className="text-sm text-gray-700 max-w-2xl">
              Save time and unlock MRP savings with hand-picked stationery combos prepared for
              exams, creative projects, and everyday desk organization.
            </p>
          </div>
          <Link
            href="/category/all"
            className="text-sm font-semibold text-primary-container hover:text-primary-deep hover:underline whitespace-nowrap"
          >
            Browse Full Catalog &rarr;
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {bundles.map((bundle) => {
            const isAdded = addedBundleId === bundle.id;
            return (
              <div
                key={bundle.id}
                className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-card hover:shadow-card-hover hover:border-indigo-200 transition flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-primary-container bg-indigo-50 px-2.5 py-1 rounded-full">
                      {bundle.badge}
                    </span>
                    {bundle.savingsPercent > 0 && (
                      <span className="text-[11px] font-bold text-emerald-ink bg-emerald-tint border border-emerald-200 px-2.5 py-1 rounded-full">
                        Save {bundle.savingsPercent}%
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xl font-bold text-navy-ink">{bundle.title}</h3>
                    <p className="text-xs text-gray-600 mt-1">{bundle.subtitle}</p>
                  </div>

                  {/* Included Items Preview */}
                  <div className="space-y-2 pt-2 border-t border-gray-100">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                      Includes {bundle.items.length} Genuine Items
                    </p>
                    <ul className="space-y-2">
                      {bundle.items.map((item) => (
                        <li key={item.id}>
                          <Link
                            href={`/product/${item.id}`}
                            className="flex items-center gap-2.5 group rounded-xl p-1.5 -mx-1.5 hover:bg-indigo-50/60 transition"
                          >
                            <div className="relative h-10 w-10 rounded-lg bg-slate-50 border border-gray-100 overflow-hidden flex-shrink-0">
                              <Image
                                src={item.images?.[0] || '/placeholder-product.svg'}
                                alt={item.title}
                                fill
                                unoptimized
                                className="object-contain p-1"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-gray-900 group-hover:text-primary-container truncate">
                                {item.title}
                              </p>
                              <p className="text-[11px] text-gray-500 tabular-nums">
                                ₹{Number(item.price).toFixed(2)}
                              </p>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <ul className="space-y-1 text-xs text-gray-700">
                    {bundle.highlights.map((h, i) => (
                      <li key={i} className="flex items-center gap-1.5">
                        <PackageCheck className="h-3.5 w-3.5 text-emerald-600 flex-shrink-0" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-4 border-t border-gray-100 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-2xl font-bold text-primary-container tabular-nums">
                        ₹{bundle.sellingTotal.toFixed(0)}
                      </span>
                      {bundle.savingsAmount > 0 && (
                        <span className="ml-2 text-sm text-mrp-strikethrough line-through tabular-nums">
                          ₹{bundle.mrpTotal.toFixed(0)}
                        </span>
                      )}
                    </div>
                    {bundle.savingsAmount > 0 && (
                      <span className="text-xs font-semibold text-emerald-ink">
                        Save ₹{bundle.savingsAmount.toFixed(0)}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleAddBundle(bundle)}
                    className={`w-full py-2.5 px-4 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition active:scale-[0.99] ${
                      isAdded
                        ? 'bg-emerald-600 text-white'
                        : 'bg-primary-container text-white hover:bg-primary-deep'
                    }`}
                  >
                    {isAdded ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Kit Added to Cart</span>
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="h-4 w-4" />
                        <span>Add Complete Kit</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
