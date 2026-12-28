'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Trash2,
  Edit,
  Package,
  TrendingUp,
  AlertTriangle,
  IndianRupee,
  Star,
  Search,
  CheckSquare,
  Layers,
  BookOpen,
  Images,
} from 'lucide-react';
import { Category, Product } from '@/lib/types/database';
import { ProductRatingSummary } from '@/lib/utils/reviews';
import { computeProductDashboardKpis } from '@/lib/utils/productDashboard';
import { LazyBulkUpload } from '@/components/LazyBulkUpload';
import { LazyInvoiceUpload } from '@/components/LazyInvoiceUpload';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';
import { matchCategoryOption } from '@/lib/utils/geminiLiveHarness';

type QuickKpiFilter =
  | 'all'
  | 'added_7d'
  | 'low_stock'
  | 'out_of_stock'
  | 'discounted'
  | 'missing_image'
  | 'book_pub';

type AdminProductsClientProps = {
  initialProducts: Product[];
  categories: Category[];
  ratingSummaries: Record<string, ProductRatingSummary>;
};

export function AdminProductsClient({
  initialProducts,
  categories,
  ratingSummaries,
}: AdminProductsClientProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();

  const [products, setProducts] = useState<Product[]>(initialProducts);
  useEffect(() => {
    setProducts(initialProducts);
  }, [initialProducts]);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [subcategoryFilter, setSubcategoryFilter] = useState('all');
  const [quickFilter, setQuickFilter] = useState<QuickKpiFilter>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deletingSingleId, setDeletingSingleId] = useState<string | null>(null);

  const kpis = useMemo(
    () => computeProductDashboardKpis(products, categories, ratingSummaries),
    [products, categories, ratingSummaries]
  );

  const productsBridgeRef = useRef({
    products,
    categories,
    kpis,
    searchTerm,
    categoryFilter,
    subcategoryFilter,
    quickFilter,
  });
  productsBridgeRef.current = {
    products,
    categories,
    kpis,
    searchTerm,
    categoryFilter,
    subcategoryFilter,
    quickFilter,
  };

  useEffect(() => {
    if (!harness) return;
    harness.registerAdminPageBridge({
      routeKey: 'products',
      pageTitle: 'Products Catalog',
      getSnapshot: () => {
        const s = productsBridgeRef.current;
        return {
          totalProducts: s.products.length,
          activeFilters: {
            searchTerm: s.searchTerm,
            categoryFilter: s.categoryFilter,
            subcategoryFilter: s.subcategoryFilter,
            quickFilter: s.quickFilter,
          },
          kpis: {
            lowStockCount: s.kpis.lowStockCount,
            outOfStockCount: s.kpis.outOfStockCount,
            missingImagesCount: s.kpis.missingImagesCount,
            totalInventoryValue: s.kpis.totalInventoryValue,
          },
          sampleProducts: s.products.slice(0, 8).map((p) => ({
            id: p.id,
            title: p.title,
            price: p.price,
            stock: p.stock,
            sku: p.sku || null,
            imagesCount: Array.isArray(p.images) ? p.images.length : 0,
          })),
        };
      },
      applyFilters: (params) => {
        const applied: string[] = [];
        if (params.reset) {
          setSearchTerm('');
          setCategoryFilter('all');
          setSubcategoryFilter('all');
          setQuickFilter('all');
          return { applied: ['reset'], summary: 'Reset all product catalog filters.' };
        }
        if (typeof params.query === 'string') {
          setSearchTerm(params.query.trim());
          applied.push(`search="${params.query.trim()}"`);
        }
        if (typeof params.quickFilter === 'string') {
          const valid: QuickKpiFilter[] = [
            'all',
            'added_7d',
            'low_stock',
            'out_of_stock',
            'discounted',
            'missing_image',
            'book_pub',
          ];
          if (valid.includes(params.quickFilter as QuickKpiFilter)) {
            setQuickFilter(params.quickFilter as QuickKpiFilter);
            applied.push(`quickFilter=${params.quickFilter}`);
          }
        }
        if (typeof params.category === 'string' && params.category.trim()) {
          if (params.category.trim().toLowerCase() === 'all') {
            setCategoryFilter('all');
            applied.push('category=all');
          } else {
            const matched = matchCategoryOption(
              productsBridgeRef.current.categories,
              params.category,
              params.category
            );
            if (matched) {
              setCategoryFilter(matched.id);
              applied.push(`category="${matched.name}"`);
            }
          }
        }
        return {
          applied,
          summary:
            applied.length > 0
              ? `Applied ${applied.join(', ')}`
              : 'No matching product filter parameters provided.',
        };
      },
      runAction: (action, params = {}) => {
        if (action === 'refresh') {
          router.refresh();
          return { ok: true, summary: 'Refreshed products catalog.' };
        }
        if (action === 'open_product_edit') {
          const targetId = typeof params.targetId === 'string' ? params.targetId.trim().toLowerCase() : '';
          const q = typeof params.query === 'string' ? params.query.trim().toLowerCase() : '';
          const hit = productsBridgeRef.current.products.find(
            (p) =>
              (targetId && p.id.toLowerCase() === targetId) ||
              (q &&
                (p.title.toLowerCase().includes(q) ||
                  (p.sku || '').toLowerCase() === q))
          );
          if (!hit) {
            return { ok: false, summary: 'Could not find a matching product to edit.' };
          }
          router.push(`/admin/products/${encodeURIComponent(hit.id)}/edit`);
          return { ok: true, summary: `Opened edit form for "${hit.title}".`, data: { productId: hit.id } };
        }
        return { ok: false, summary: `Unsupported products action: ${action}` };
      },
    });
    return () => harness.registerAdminPageBridge(null);
  }, [harness, router]);

  const availableSubcategories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (
        (categoryFilter === 'all' || p.category_id === categoryFilter) &&
        p.subcategory?.trim()
      ) {
        set.add(p.subcategory.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products, categoryFilter]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category_id !== categoryFilter) {
        return false;
      }
      if (
        subcategoryFilter !== 'all' &&
        (p.subcategory || '').trim().toLowerCase() !== subcategoryFilter.toLowerCase()
      ) {
        return false;
      }

      if (quickFilter === 'added_7d') {
        const createdMs = Date.parse(p.created_at || '');
        if (!Number.isFinite(createdMs) || nowMs - createdMs > sevenDaysMs) return false;
      } else if (quickFilter === 'low_stock') {
        if (p.stock <= 0 || p.stock > 5) return false;
      } else if (quickFilter === 'out_of_stock') {
        if (p.stock > 0) return false;
      } else if (quickFilter === 'discounted') {
        if (!p.mrp || p.mrp <= p.price) return false;
      } else if (quickFilter === 'missing_image') {
        if (Array.isArray(p.images) && p.images.length > 0) return false;
      } else if (quickFilter === 'book_pub') {
        if (!p.publication?.trim() && !p.author?.trim() && !p.isbn?.trim()) {
          return false;
        }
      }

      if (!q) return true;
      const haystack = [
        p.title,
        p.description,
        p.sku,
        p.subcategory,
        p.publication,
        p.author,
        p.isbn,
        p.brand,
        p.subject,
        p.category?.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [products, searchTerm, categoryFilter, subcategoryFilter, quickFilter]);

  const allVisibleSelected =
    filteredProducts.length > 0 &&
    filteredProducts.every((p) => selectedIds.has(p.id));

  const toggleSelectAllVisible = () => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const p of filteredProducts) next.delete(p.id);
      } else {
        for (const p of filteredProducts) next.add(p.id);
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0) return;

    setBulkDeleting(true);
    try {
      const res = await fetch('/api/admin/products/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: idsToDelete }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data?.error || 'Bulk delete failed', { type: 'error' });
        return;
      }

      const deletedSet = new Set(idsToDelete);
      setProducts((prev) => prev.filter((p) => !deletedSet.has(p.id)));
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      showToast(`Deleted ${data.deleted || idsToDelete.length} product(s) in one batch`, {
        type: 'success',
      });
      router.refresh();
    } catch {
      showToast('Network error during bulk delete', { type: 'error' });
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleSingleDelete = async (id: string, title: string) => {
    setDeletingSingleId(id);
    try {
      const res = await fetch('/api/admin/products/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [id] }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data?.error || 'Failed to delete product', { type: 'error' });
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      showToast(`Deleted "${title}"`, { type: 'info' });
      router.refresh();
    } catch {
      showToast('Failed to delete product', { type: 'error' });
    } finally {
      setDeletingSingleId(null);
    }
  };

  const imsUrl = (process.env.NEXT_PUBLIC_IMS_URL || '').trim();

  return (
    <div className="space-y-6">
      {imsUrl && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-indigo-950 font-medium">
            Standalone <strong>Shubhdeep IMS</strong> is active for fast barcode scanning, challan receiving, and GST inventory management.
          </p>
          <a
            href={imsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 transition"
          >
            Open Shubhdeep IMS &rarr;
          </a>
        </div>
      )}
      {/* Header + Actions */}
      <div className="flex flex-wrap justify-between items-center gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">
            Product Dashboard &amp; Catalog
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            Monitor added inventory, book/stationery metadata coverage, stock health, and fast
            bulk management.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 sm:gap-3">
          <LazyInvoiceUpload categories={categories} />
          <LazyBulkUpload />
          <Link
            href="/admin/products/images"
            className="bg-amber-600 text-white px-4 py-2 rounded-xl font-semibold hover:bg-amber-700 flex items-center gap-2 transition text-sm"
          >
            <Images className="h-4 w-4" />
            Bulk Photos
          </Link>
          <Link
            href="/admin/products/new"
            className="bg-indigo-900 text-white px-4 py-2 rounded-xl font-semibold hover:bg-indigo-800 flex items-center gap-2 transition text-sm"
          >
            <Plus className="h-5 w-5" />
            Add Product
          </Link>
        </div>
      </div>

      {/* Product KPIs Grid */}
      <section aria-label="Product dashboard KPIs" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Products Added
            </span>
            <Package className="h-5 w-5 text-indigo-700" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-indigo-950 tabular-nums">
            {kpis.totalProducts}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
              +{kpis.addedToday} today
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold">
              +{kpis.addedLast7Days} in 7d
            </span>
            <span className="text-gray-500">({kpis.addedLast30Days} in 30d)</span>
          </div>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Stock Health &amp; Units
            </span>
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-gray-900 tabular-nums">
            {kpis.totalUnits.toLocaleString('en-IN')}{' '}
            <span className="text-sm font-semibold text-gray-500">units</span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold">
              {kpis.inStockCount} active
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold">
              {kpis.lowStockCount} low (&le;5)
            </span>
            <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 font-semibold">
              {kpis.outOfStockCount} out
            </span>
          </div>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Inventory Value &amp; Offers
            </span>
            <IndianRupee className="h-5 w-5 text-emerald-700" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-gray-900 tabular-nums">
            ₹{Math.round(kpis.totalInventoryValue).toLocaleString('en-IN')}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold">
              {kpis.discountedCount} discounted ({kpis.avgDiscountPct}% avg)
            </span>
            <span className="text-gray-500">Avg ₹{kpis.avgSellingPrice.toFixed(0)}</span>
          </div>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Metadata &amp; Quality
            </span>
            <TrendingUp className="h-5 w-5 text-indigo-700" />
          </div>
          <div className="flex items-baseline gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold text-gray-900 tabular-nums">
              {kpis.withSubcategoryCount}
            </p>
            <span className="text-xs text-gray-500">w/ subcategory</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
              {kpis.withBookOrBrandMetaCount} w/ Pub/Brand
            </span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
              {kpis.withSkuCount} SKUs
            </span>
            {kpis.totalReviewsCount > 0 && (
              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold">
                <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                {kpis.avgCatalogRating} ({kpis.totalReviewsCount})
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Category Distribution Breakdown */}
      {kpis.categoryBreakdown.length > 0 && (
        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-700" />
              Category Mix ({kpis.categoryBreakdown.length} active departments)
            </h2>
            {kpis.missingImagesCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  setQuickFilter((prev) =>
                    prev === 'missing_image' ? 'all' : 'missing_image'
                  )
                }
                className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full hover:bg-amber-100 transition"
              >
                {kpis.missingImagesCount} product(s) missing photo
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {kpis.categoryBreakdown.map((cat) => {
              const isSelected = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() =>
                    setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                  }
                  className={`shrink-0 px-3 py-2 rounded-xl border text-left transition ${
                    isSelected
                      ? 'bg-indigo-900 text-white border-indigo-900 shadow-sm'
                      : 'bg-gray-50 hover:bg-indigo-50/70 text-gray-900 border-gray-200'
                  }`}
                >
                  <div className="text-xs font-bold">{cat.name}</div>
                  <div
                    className={`text-[11px] tabular-nums ${
                      isSelected ? 'text-indigo-200' : 'text-gray-600'
                    }`}
                  >
                    {cat.count} items ({cat.sharePct}%) &middot; {cat.units} units
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search, Filters & Fast Bulk Delete Bar */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <div className="sm:col-span-2 relative">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search title, SKU, ISBN, publication, brand, subcategory..."
              aria-label="Search admin products"
              className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            aria-label="Filter admin products by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSubcategoryFilter('all');
            }}
            className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter admin products by subcategory"
            value={subcategoryFilter}
            onChange={(e) => setSubcategoryFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900"
          >
            <option value="all">All Subcategories</option>
            {availableSubcategories.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        </div>

        {/* Quick KPI Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 text-xs">
          {(
            [
              { id: 'all', label: `All (${products.length})` },
              { id: 'added_7d', label: `Added Last 7d (${kpis.addedLast7Days})` },
              { id: 'low_stock', label: `Low Stock (${kpis.lowStockCount})` },
              { id: 'out_of_stock', label: `Out of Stock (${kpis.outOfStockCount})` },
              { id: 'discounted', label: `On Discount (${kpis.discountedCount})` },
              { id: 'missing_image', label: `Missing Photo (${kpis.missingImagesCount})` },
              { id: 'book_pub', label: 'Books / Publication' },
            ] as Array<{ id: QuickKpiFilter; label: string }>
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setQuickFilter(chip.id)}
              className={`shrink-0 px-3 py-1.5 rounded-full font-semibold border transition ${
                quickFilter === chip.id
                  ? 'bg-indigo-900 text-white border-indigo-900'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-indigo-300'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Fast Batch Action Bar */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-50 border border-red-200">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
              <CheckSquare className="h-4 w-4 text-red-700" />
              <span>{selectedIds.size} product(s) selected</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {confirmBulkDelete ? (
                <>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={handleBulkDelete}
                    className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition disabled:opacity-60"
                  >
                    {bulkDeleting
                      ? 'Deleting batch...'
                      : `Confirm Delete ${selectedIds.size}`}
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setConfirmBulkDelete(false)}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-800 text-xs font-semibold hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Selected ({selectedIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50"
                  >
                    Clear Selection
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Catalog Table */}
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead className="bg-gray-50">
              <tr>
                <th className="pl-4 pr-2 py-3 text-left w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible products"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="h-4 w-4 rounded border-gray-300 text-indigo-900 focus:ring-indigo-500 cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Image
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Product / Metadata
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Category / Subcategory
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Price / MRP
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Stock
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-gray-600">
                    No matching products found. Adjust your filters or add a new item.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((product) => {
                  const hasDiscount = Boolean(product.mrp && product.mrp > product.price);
                  const discountPct = hasDiscount
                    ? Math.round(((product.mrp! - product.price) / product.mrp!) * 100)
                    : 0;
                  const isSelected = selectedIds.has(product.id);
                  const isDeletingOne = deletingSingleId === product.id;

                  return (
                    <tr
                      key={product.id}
                      className={isSelected ? 'bg-indigo-50/40' : undefined}
                    >
                      <td className="pl-4 pr-2 py-4">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.title}`}
                          checked={isSelected}
                          onChange={() => toggleSelectOne(product.id)}
                          className="h-4 w-4 rounded border-gray-300 text-indigo-900 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="relative h-14 w-14 bg-slate-50 border border-gray-100 rounded-lg overflow-hidden">
                          <Image
                            src={product.images?.[0] || '/placeholder-product.svg'}
                            alt={product.title}
                            fill
                            unoptimized
                            className="object-contain p-1"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="text-sm font-semibold text-gray-900">
                          {product.title}
                        </div>
                        <div className="text-xs text-gray-600 line-clamp-1">
                          {product.description}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          {product.sku && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                              SKU: {product.sku}
                            </span>
                          )}
                          {product.publication && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-medium">
                              <BookOpen className="h-3 w-3" />
                              {product.publication}
                            </span>
                          )}
                          {product.brand && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-medium">
                              {product.brand}
                            </span>
                          )}
                          {product.isbn && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              ISBN: {product.isbn}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-xs text-gray-700">
                        <span className="font-semibold text-gray-900 block">
                          {product.category?.name || 'Uncategorized'}
                        </span>
                        {product.subcategory && (
                          <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-medium">
                            {product.subcategory}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900">
                        <span className="font-semibold tabular-nums">
                          ₹{product.price.toFixed(2)}
                        </span>
                        {discountPct > 0 && product.mrp && (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-xs text-gray-400 line-through tabular-nums">
                              ₹{product.mrp.toFixed(2)}
                            </span>
                            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                              {discountPct}% OFF
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-900">
                        {product.stock === 0 ? (
                          <span className="px-2 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800">
                            Out of stock
                          </span>
                        ) : product.stock <= 5 ? (
                          <span className="px-2 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                            Low ({product.stock})
                          </span>
                        ) : (
                          product.stock
                        )}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-sm font-medium">
                        <div className="flex items-center gap-3">
                          <Link
                            href={`/admin/products/${product.id}/edit`}
                            className="text-indigo-700 hover:text-indigo-900"
                            title="Edit product"
                          >
                            <Edit className="h-4 w-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleSingleDelete(product.id, product.title)}
                            disabled={isDeletingOne || bulkDeleting}
                            className="text-red-600 hover:text-red-700 disabled:opacity-50"
                            title="Delete product"
                            aria-label={`Delete ${product.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
