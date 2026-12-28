'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, FileText, Layers, Truck } from 'lucide-react';

export type ProductSpecRow = {
  label: string;
  value: string;
};

type ProductDetailTabsProps = {
  description: string;
  specificationRows: ProductSpecRow[];
  sku?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  brand?: string | null;
};

type TabKey = 'specs' | 'details' | 'delivery';

export function ProductDetailTabs({
  description,
  specificationRows,
  sku,
  categoryId,
  categoryName,
  brand,
}: ProductDetailTabsProps) {
  const baseId = useId();
  const hasSpecs = specificationRows.length > 0;
  const [activeTab, setActiveTab] = useState<TabKey>(hasSpecs ? 'specs' : 'details');

  const tabs: Array<{ key: TabKey; label: string; icon: typeof Layers }> = [
    ...(hasSpecs ? [{ key: 'specs' as const, label: 'Specifications', icon: Layers }] : []),
    { key: 'details', label: 'Details', icon: FileText },
    { key: 'delivery', label: 'Delivery & Returns', icon: Truck },
  ];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.key === activeTab);
    if (idx < 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(tabs[(idx + 1) % tabs.length].key);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(tabs[(idx - 1 + tabs.length) % tabs.length].key);
    }
  };

  return (
    <section className="bg-white text-gray-900 border border-gray-200/90 rounded-3xl p-4 sm:p-6 lg:p-7 shadow-card mb-8 sm:mb-10">
      {/* Tablist Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
        <div
          role="tablist"
          aria-label="Product information"
          onKeyDown={handleKeyDown}
          className="inline-flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`${baseId}-tab-${tab.key}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.key)}
                className={`relative shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container ${
                  selected
                    ? 'bg-primary-container text-white shadow-sm'
                    : 'bg-surface-warm text-navy-ink hover:bg-amber-tint/80'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {sku && (
          <span className="text-xs font-mono text-gray-500 bg-slate-50 border border-gray-200 px-2.5 py-1 rounded-lg">
            SKU: {sku}
          </span>
        )}
      </div>

      {/* Tab Panels */}
      <div className="pt-5">
        {hasSpecs && (
          <div
            role="tabpanel"
            id={`${baseId}-panel-specs`}
            aria-labelledby={`${baseId}-tab-specs`}
            hidden={activeTab !== 'specs'}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <dl className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {specificationRows.map((row) => (
                  <div
                    key={row.label}
                    className="rounded-2xl bg-surface-warm/90 border border-amber-200/70 px-4 py-3 flex flex-col justify-center"
                  >
                    <dt className="text-[11px] font-semibold text-gray-500">{row.label}</dt>
                    <dd className="text-sm font-bold text-navy-ink mt-0.5 break-words">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>

              {/* Dark Navy Editorial Highlight Tile (matches Rich Bento Showcase) */}
              <div className="lg:col-span-4 rounded-2xl bg-navy-ink text-white p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-amber-gold">
                    {brand || categoryName || 'Shubhdeep Select'}
                  </p>
                  <h3 className="font-display text-lg font-bold leading-snug">
                    Genuine quality for daily study &amp; desk work
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed line-clamp-4">
                    {description}
                  </p>
                </div>
                <Link
                  href={categoryId ? `/category/${categoryId}` : '/category/all'}
                  className="inline-flex items-center justify-center gap-1.5 self-start rounded-xl bg-amber-gold text-navy-ink px-4 py-2 text-xs font-bold hover:bg-amber-400 active:scale-[0.98] transition"
                >
                  <span>{categoryName ? `More in ${categoryName}` : 'Explore catalog'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        )}

        <div
          role="tabpanel"
          id={`${baseId}-panel-details`}
          aria-labelledby={`${baseId}-tab-details`}
          hidden={activeTab !== 'details'}
        >
          <p className="text-sm sm:text-base text-gray-700 leading-relaxed max-w-[65ch] text-pretty whitespace-pre-line">
            {description}
          </p>
        </div>

        <div
          role="tabpanel"
          id={`${baseId}-panel-delivery`}
          aria-labelledby={`${baseId}-tab-delivery`}
          hidden={activeTab !== 'delivery'}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs sm:text-sm">
            <div className="rounded-2xl bg-amber-tint/50 border border-amber-200/80 p-4 space-y-1">
              <p className="font-bold text-navy-ink flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-amber-700" />
                Fast Dispatch
              </p>
              <p className="text-gray-700">Packed at our Pune store with all-India delivery.</p>
            </div>
            <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200/70 p-4 space-y-1">
              <p className="font-bold text-navy-ink flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-primary-container" />
                Free Shipping
              </p>
              <p className="text-gray-700">₹0 delivery on your 1st order and all orders ₹500+.</p>
            </div>
            <div className="rounded-2xl bg-emerald-tint/80 border border-emerald-200/80 p-4 space-y-1">
              <p className="font-bold text-navy-ink flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                7-Day Replacement
              </p>
              <p className="text-gray-700">
                Damaged or wrong item?{' '}
                <Link href="/refund-policy" className="text-primary-container font-semibold hover:underline">
                  View policy
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
