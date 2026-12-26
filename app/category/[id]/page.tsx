import Link from 'next/link';
import { getProductsPage, getCategories, ProductSortBy } from '@/lib/actions/products';
import { getAllProductRatingSummaries } from '@/lib/actions/reviews';
import { ProductCard } from '@/components/ProductCard';
import { ProductFilters } from '@/components/ProductFilters';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    search?: string;
    subcategory?: string;
    sort?: string;
    minPrice?: string;
    maxPrice?: string;
    discount?: string;
    page?: string;
  }>;
};

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { search, subcategory, sort, minPrice, maxPrice, discount, page } =
    await searchParams;

  const parsedMin = minPrice ? Number(minPrice) : undefined;
  const parsedMax = maxPrice ? Number(maxPrice) : undefined;
  const discountOnly = discount === 'true';
  const currentPage = Math.max(1, Math.floor(Number(page || '1') || 1));

  const [pagedResult, categories] = await Promise.all([
    getProductsPage({
      categoryId: id,
      subcategory,
      search,
      sortBy: (sort as ProductSortBy) || undefined,
      minPrice: parsedMin !== undefined && Number.isFinite(parsedMin) ? parsedMin : undefined,
      maxPrice: parsedMax !== undefined && Number.isFinite(parsedMax) ? parsedMax : undefined,
      discountOnly,
      page: currentPage,
      pageSize: 24,
    }),
    getCategories(),
  ]);

  const { products, totalCount, page: safePage, totalPages, subcategories } = pagedResult;
  const ratingSummaries =
    products.length > 0
      ? await getAllProductRatingSummaries(products.map((p) => p.id))
      : {};

  const buildPageHref = (targetPage: number) => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (subcategory) qs.set('subcategory', subcategory);
    if (sort) qs.set('sort', sort);
    if (minPrice) qs.set('minPrice', minPrice);
    if (maxPrice) qs.set('maxPrice', maxPrice);
    if (discount) qs.set('discount', discount);
    if (targetPage > 1) qs.set('page', String(targetPage));
    const qStr = qs.toString();
    return `/category/${id}${qStr ? `?${qStr}` : ''}`;
  };

  const categoryName =
    categories.find((c) => c.id === id)?.name || 'All Products';

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-3xl font-bold">{categoryName}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Showing {products.length} of {totalCount} product{totalCount === 1 ? '' : 's'}
          </p>
        </div>

        {/* Category quick pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar whitespace-nowrap w-full sm:w-auto sm:flex-wrap pb-1 sm:pb-0">
          <Link
            href="/category/all"
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition shrink-0 ${
              id === 'all'
                ? 'bg-indigo-900 text-white border-indigo-900'
                : 'bg-white text-gray-800 border-gray-200 hover:border-indigo-400'
            }`}
          >
            All
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`/category/${cat.id}`}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition shrink-0 ${
                id === cat.id
                  ? 'bg-indigo-900 text-white border-indigo-900'
                  : 'bg-white text-gray-800 border-gray-200 hover:border-indigo-400'
              }`}
            >
              {cat.name}
            </Link>
          ))}
        </div>
      </div>

      <ProductFilters
        categories={categories}
        subcategories={subcategories}
        currentCategory={id}
        currentSubcategory={subcategory || ''}
        currentSort={sort || ''}
        currentSearch={search || ''}
        currentMinPrice={minPrice || ''}
        currentMaxPrice={maxPrice || ''}
        currentDiscountOnly={discountOnly}
      />

      {products.length === 0 ? (
        <div className="bg-white text-gray-800 border border-gray-200 rounded-2xl text-center py-12 px-4">
          <p className="text-lg font-medium mb-2">No products found.</p>
          <p className="text-sm text-gray-600 mb-4">
            Try adjusting your filters or search keywords.
          </p>
          <Link
            href="/category/all"
            className="inline-block px-5 py-2.5 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800"
          >
            Reset Filters
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                ratingSummary={ratingSummaries[product.id] || null}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <nav
              aria-label="Catalog pagination"
              className="mt-8 flex items-center justify-center gap-3"
            >
              {safePage > 1 ? (
                <Link
                  href={buildPageHref(safePage - 1)}
                  className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50"
                >
                  &larr; Previous
                </Link>
              ) : (
                <span className="px-4 py-2 rounded-xl border border-gray-200 bg-gray-100 text-sm font-semibold text-gray-400">
                  &larr; Previous
                </span>
              )}
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              {safePage < totalPages ? (
                <Link
                  href={buildPageHref(safePage + 1)}
                  className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50"
                >
                  Next &rarr;
                </Link>
              ) : (
                <span className="px-4 py-2 rounded-xl border border-gray-200 bg-gray-100 text-sm font-semibold text-gray-400">
                  Next &rarr;
                </span>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
