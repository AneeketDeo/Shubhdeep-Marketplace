import { Category, Product } from '@/lib/types/database';
import { ProductRatingSummary } from '@/lib/utils/reviews';

export type CategoryKpiRow = {
  id: string;
  name: string;
  count: number;
  units: number;
  value: number;
  sharePct: number;
};

export type ProductDashboardKpis = {
  totalProducts: number;
  addedToday: number;
  addedLast7Days: number;
  addedLast30Days: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalUnits: number;
  totalInventoryValue: number;
  discountedCount: number;
  avgDiscountPct: number;
  avgSellingPrice: number;
  missingImagesCount: number;
  withSubcategoryCount: number;
  withSkuCount: number;
  withBookOrBrandMetaCount: number;
  reviewedProductsCount: number;
  totalReviewsCount: number;
  avgCatalogRating: number;
  categoryBreakdown: CategoryKpiRow[];
  subcategoryBreakdown: Array<{ name: string; count: number }>;
};

export function computeProductDashboardKpis(
  products: Product[],
  categories: Category[],
  ratingSummaries: Record<string, ProductRatingSummary> = {},
  now: Date = new Date()
): ProductDashboardKpis {
  const totalProducts = products.length;
  const nowMs = now.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  let addedToday = 0;
  let addedLast7Days = 0;
  let addedLast30Days = 0;
  let inStockCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalUnits = 0;
  let totalInventoryValue = 0;
  let discountedCount = 0;
  let discountPctSum = 0;
  let priceSum = 0;
  let missingImagesCount = 0;
  let withSubcategoryCount = 0;
  let withSkuCount = 0;
  let withBookOrBrandMetaCount = 0;
  let reviewedProductsCount = 0;
  let totalReviewsCount = 0;
  let weightedRatingSum = 0;

  const catNameById = new Map(categories.map((c) => [c.id, c.name]));
  const catAgg = new Map<string, { id: string; name: string; count: number; units: number; value: number }>();
  const subcatCounts = new Map<string, number>();

  for (const product of products) {
    const createdMs = Date.parse(product.created_at || '');
    if (Number.isFinite(createdMs)) {
      const ageMs = nowMs - createdMs;
      if (ageMs <= dayMs && ageMs >= -dayMs) addedToday++;
      if (ageMs <= 7 * dayMs && ageMs >= -dayMs) addedLast7Days++;
      if (ageMs <= 30 * dayMs && ageMs >= -dayMs) addedLast30Days++;
    }

    const stock = Math.max(0, Number(product.stock || 0));
    const price = Math.max(0, Number(product.price || 0));
    priceSum += price;
    totalUnits += stock;
    totalInventoryValue += price * stock;

    if (stock <= 0) {
      outOfStockCount++;
    } else {
      inStockCount++;
      if (stock <= 5) {
        lowStockCount++;
      }
    }

    if (product.mrp && product.mrp > price) {
      discountedCount++;
      discountPctSum += Math.round(((product.mrp - price) / product.mrp) * 100);
    }

    if (!Array.isArray(product.images) || product.images.length === 0) {
      missingImagesCount++;
    }

    if (product.subcategory && product.subcategory.trim()) {
      withSubcategoryCount++;
      const subKey = product.subcategory.trim();
      subcatCounts.set(subKey, (subcatCounts.get(subKey) || 0) + 1);
    }

    if (product.sku && product.sku.trim()) {
      withSkuCount++;
    }

    if (
      product.publication?.trim() ||
      product.brand?.trim() ||
      product.author?.trim() ||
      product.isbn?.trim()
    ) {
      withBookOrBrandMetaCount++;
    }

    const ratingSummary = ratingSummaries[product.id];
    if (ratingSummary && ratingSummary.count > 0) {
      reviewedProductsCount++;
      totalReviewsCount += ratingSummary.count;
      weightedRatingSum += ratingSummary.average * ratingSummary.count;
    }

    const catId = product.category_id || 'uncategorized';
    const catName =
      product.category?.name || catNameById.get(catId) || 'Uncategorized';
    const existing = catAgg.get(catId) || {
      id: catId,
      name: catName,
      count: 0,
      units: 0,
      value: 0,
    };
    existing.count += 1;
    existing.units += stock;
    existing.value += price * stock;
    catAgg.set(catId, existing);
  }

  const categoryBreakdown: CategoryKpiRow[] = Array.from(catAgg.values())
    .map((entry) => ({
      ...entry,
      value: Math.round(entry.value * 100) / 100,
      sharePct:
        totalProducts > 0 ? Math.round((entry.count / totalProducts) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const subcategoryBreakdown = Array.from(subcatCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return {
    totalProducts,
    addedToday,
    addedLast7Days,
    addedLast30Days,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    totalUnits,
    totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
    discountedCount,
    avgDiscountPct:
      discountedCount > 0 ? Math.round(discountPctSum / discountedCount) : 0,
    avgSellingPrice:
      totalProducts > 0 ? Math.round((priceSum / totalProducts) * 100) / 100 : 0,
    missingImagesCount,
    withSubcategoryCount,
    withSkuCount,
    withBookOrBrandMetaCount,
    reviewedProductsCount,
    totalReviewsCount,
    avgCatalogRating:
      totalReviewsCount > 0
        ? Math.round((weightedRatingSum / totalReviewsCount) * 10) / 10
        : 0,
    categoryBreakdown,
    subcategoryBreakdown,
  };
}
