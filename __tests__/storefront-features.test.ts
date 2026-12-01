import { describe, it, expect, beforeEach } from 'vitest';
import { useWishlistStore } from '@/lib/store/wishlist';
import {
  getBaselineRatingSummary,
  combineRatingSummary,
} from '@/lib/utils/reviews';
import { buildCuratedBundles } from '@/lib/utils/bundles';
import { Product } from '@/lib/types/database';

describe('Storefront Features — Wishlist, Product Ratings & Package Bundles', () => {
  beforeEach(() => {
    useWishlistStore.getState().clearWishlist();
  });

  it('toggles, lists, and removes wishlist items', () => {
    const store = useWishlistStore.getState();
    const res1 = store.toggleItem({
      id: 'prod-1',
      title: 'A4 Handmade Paper',
      price: 120,
      mrp: 150,
      image: '/placeholder-product.svg',
      stock: 10,
      categoryName: 'Papers',
    });
    expect(res1.added).toBe(true);
    expect(useWishlistStore.getState().hasItem('prod-1')).toBe(true);

    const res2 = useWishlistStore.getState().toggleItem({
      id: 'prod-1',
      title: 'A4 Handmade Paper',
      price: 120,
      mrp: 150,
      image: '/placeholder-product.svg',
      stock: 10,
    });
    expect(res2.added).toBe(false);
    expect(useWishlistStore.getState().items).toHaveLength(0);
  });

  it('computes deterministic baseline ratings and merges live customer reviews', () => {
    const baseA = getBaselineRatingSummary('p-101', 'Classmate Notebook');
    const baseB = getBaselineRatingSummary('p-101', 'Classmate Notebook');
    expect(baseA).toEqual(baseB);
    expect(baseA.average).toBeGreaterThanOrEqual(4.4);
    expect(baseA.average).toBeLessThanOrEqual(4.9);

    const combined = combineRatingSummary(
      { average: 4.5, count: 10 },
      [
        {
          id: 'r1',
          productId: 'p-101',
          authorName: 'Aditi',
          rating: 5,
          comment: 'Crisp pages',
          createdAt: new Date().toISOString(),
        },
      ]
    );
    expect(combined.count).toBe(11);
    expect(combined.average).toBe(4.5);
  });

  it('builds stationery package bundles cleanly from in-stock catalog products', () => {
    const mockCatalog: Product[] = [
      {
        id: '1',
        title: 'Classmate Spiral Notebook 300 Pages',
        description: 'Ruled spiral register',
        price: 160,
        mrp: 200,
        stock: 15,
        category_id: 'c1',
        images: [],
        created_at: '2026-12-01',
        category: { id: 'c1', name: 'Notebooks', created_at: '2026-12-01' },
      },
      {
        id: '2',
        title: 'Gel Pen Pack of 5 Blue',
        description: 'Smooth waterproof ink',
        price: 55,
        mrp: 75,
        stock: 25,
        category_id: 'c2',
        images: [],
        created_at: '2026-12-01',
        category: { id: 'c2', name: 'Pens', created_at: '2026-12-01' },
      },
      {
        id: '3',
        title: 'A4 Handmade Craft Paper Pack',
        description: 'Textured paper sheets',
        price: 140,
        mrp: 180,
        stock: 12,
        category_id: 'c3',
        images: [],
        created_at: '2026-12-01',
        category: { id: 'c3', name: 'Art & Craft', created_at: '2026-12-01' },
      },
      {
        id: '4',
        title: 'Waterproof Document Folder File',
        description: 'Office zip folder',
        price: 110,
        mrp: 140,
        stock: 8,
        category_id: 'c4',
        images: [],
        created_at: '2026-12-01',
        category: { id: 'c4', name: 'Office', created_at: '2026-12-01' },
      },
    ];

    const bundles = buildCuratedBundles(mockCatalog);
    expect(bundles.length).toBeGreaterThanOrEqual(1);
    for (const bundle of bundles) {
      expect(bundle.items.length).toBeGreaterThanOrEqual(2);
      expect(bundle.sellingTotal).toBeLessThanOrEqual(bundle.mrpTotal);
      expect(bundle.savingsAmount).toBeGreaterThanOrEqual(0);
    }
  });
});
