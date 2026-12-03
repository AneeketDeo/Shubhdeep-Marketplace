'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Category } from '@/lib/types/database';
import { useEffect, useRef, useState } from 'react';
import { Filter, RotateCcw } from 'lucide-react';

type ProductFiltersProps = {
  categories: Category[];
  subcategories?: string[];
  currentCategory: string;
  currentSubcategory?: string;
  currentSort?: string;
  currentSearch?: string;
  currentMinPrice?: string;
  currentMaxPrice?: string;
  currentDiscountOnly?: boolean;
};

export function ProductFilters({
  categories,
  subcategories = [],
  currentCategory,
  currentSubcategory = '',
  currentSort = '',
  currentSearch = '',
  currentMinPrice = '',
  currentMaxPrice = '',
  currentDiscountOnly = false,
}: ProductFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState(currentSearch);
  const [subcategory, setSubcategory] = useState(currentSubcategory);
  const [minPrice, setMinPrice] = useState(currentMinPrice);
  const [maxPrice, setMaxPrice] = useState(currentMaxPrice);
  const [sort, setSort] = useState(currentSort);
  const [discountOnly, setDiscountOnly] = useState(currentDiscountOnly);

  const latestRef = useRef({
    search: currentSearch,
    subcategory: currentSubcategory,
    minPrice: currentMinPrice,
    maxPrice: currentMaxPrice,
    sort: currentSort,
    discountOnly: currentDiscountOnly,
  });

  useEffect(() => {
    setSearch(currentSearch);
    setSubcategory(currentSubcategory);
    setMinPrice(currentMinPrice);
    setMaxPrice(currentMaxPrice);
    setSort(currentSort);
    setDiscountOnly(currentDiscountOnly);
    latestRef.current = {
      search: currentSearch,
      subcategory: currentSubcategory,
      minPrice: currentMinPrice,
      maxPrice: currentMaxPrice,
      sort: currentSort,
      discountOnly: currentDiscountOnly,
    };
  }, [currentSearch, currentSubcategory, currentMinPrice, currentMaxPrice, currentSort, currentDiscountOnly]);

  const navigateWithParams = (
    targetCategory: string,
    overrides: Partial<{
      search: string;
      subcategory: string;
      sort: string;
      minPrice: string;
      maxPrice: string;
      discountOnly: boolean;
    }> = {}
  ) => {
    const params = new URLSearchParams(searchParams.toString());

    const merged = { ...latestRef.current, ...overrides };
    latestRef.current = merged;

    const nextSearch = merged.search;
    const nextSubcategory = merged.subcategory;
    const nextSort = merged.sort;
    const nextMin = merged.minPrice;
    const nextMax = merged.maxPrice;
    const nextDiscount = merged.discountOnly;

    if (nextSearch.trim()) params.set('search', nextSearch.trim());
    else params.delete('search');

    if (nextSubcategory.trim()) params.set('subcategory', nextSubcategory.trim());
    else params.delete('subcategory');

    if (nextSort) params.set('sort', nextSort);
    else params.delete('sort');

    if (nextMin.trim()) params.set('minPrice', nextMin.trim());
    else params.delete('minPrice');

    if (nextMax.trim()) params.set('maxPrice', nextMax.trim());
    else params.delete('maxPrice');

    if (nextDiscount) params.set('discount', 'true');
    else params.delete('discount');

    const query = params.toString();
    router.push(`/category/${targetCategory}${query ? `?${query}` : ''}`);
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    navigateWithParams(currentCategory);
  };

  const handleReset = () => {
    setSearch('');
    setSubcategory('');
    setMinPrice('');
    setMaxPrice('');
    setSort('');
    setDiscountOnly(false);
    latestRef.current = {
      search: '',
      subcategory: '',
      minPrice: '',
      maxPrice: '',
      sort: '',
      discountOnly: false,
    };
    router.push('/category/all');
  };

  const hasActiveFilters = Boolean(
    currentCategory !== 'all' ||
      currentSubcategory ||
      currentSearch ||
      currentMinPrice ||
      currentMaxPrice ||
      currentSort ||
      currentDiscountOnly
  );

  return (
    <form
      onSubmit={handleApply}
      className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-3.5 sm:p-4 shadow-sm mb-6 space-y-3"
    >
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3">
        <div className="col-span-2 flex items-center gap-1.5 text-sm font-semibold text-indigo-900 sm:mr-1">
          <Filter className="h-4 w-4" />
          <span>Filters</span>
        </div>

        <select
          aria-label="Filter by category"
          value={currentCategory}
          onChange={(e) => navigateWithParams(e.target.value, { subcategory: '' })}
          className="col-span-2 sm:col-span-1 w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">All Categories</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>

        {subcategories.length > 0 && (
          <select
            aria-label="Filter by subcategory"
            value={subcategory}
            onChange={(e) => {
              setSubcategory(e.target.value);
              navigateWithParams(currentCategory, { subcategory: e.target.value });
            }}
            className="col-span-2 sm:col-span-1 w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">All Subcategories</option>
            {subcategories.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        )}

        <input
          type="text"
          aria-label="Filter by keyword"
          placeholder="Keyword..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            latestRef.current.search = e.target.value;
          }}
          className="col-span-2 sm:col-span-1 w-full sm:w-44 px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />

        <input
          type="number"
          min="0"
          aria-label="Minimum price"
          placeholder="Min ₹"
          value={minPrice}
          onChange={(e) => {
            setMinPrice(e.target.value);
            latestRef.current.minPrice = e.target.value;
          }}
          className="col-span-1 w-full sm:w-24 px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />

        <input
          type="number"
          min="0"
          aria-label="Maximum price"
          placeholder="Max ₹"
          value={maxPrice}
          onChange={(e) => {
            setMaxPrice(e.target.value);
            latestRef.current.maxPrice = e.target.value;
          }}
          className="col-span-1 w-full sm:w-24 px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />

        <select
          aria-label="Sort products"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            navigateWithParams(currentCategory, { sort: e.target.value });
          }}
          className="col-span-2 sm:col-span-1 w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">Sort: Newest</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="discount_desc">Highest Discount</option>
        </select>

        <label className="col-span-2 sm:col-span-1 inline-flex items-center gap-2 text-sm text-gray-800 cursor-pointer select-none px-1 sm:px-2 py-1">
          <input
            type="checkbox"
            checked={discountOnly}
            onChange={(e) => {
              setDiscountOnly(e.target.checked);
              navigateWithParams(currentCategory, { discountOnly: e.target.checked });
            }}
            className="h-4 w-4 rounded border-gray-300 text-indigo-700"
          />
          <span>On Discount</span>
        </label>

        <button
          type="submit"
          className={`${
            hasActiveFilters ? 'col-span-1' : 'col-span-2'
          } sm:col-span-1 w-full sm:w-auto px-4 py-2 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 transition`}
        >
          Apply
        </button>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleReset}
            className="col-span-1 sm:col-span-1 w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-gray-300 text-gray-700 text-sm hover:bg-gray-100 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        )}
      </div>
    </form>
  );
}
