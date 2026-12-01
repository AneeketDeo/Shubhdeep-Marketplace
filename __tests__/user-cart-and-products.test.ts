import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockFrom = vi.fn();

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    cache: (fn: unknown) => fn,
  };
});

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: mockFrom,
  })),
}));

import { useCartStore } from '@/lib/store/cart';
import { getDiscountPercentage, getProducts } from '@/lib/actions/products';

describe('User Side — Cart Store & Stock Checks', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  it('adds items, tracks quantity, and calculates price & MRP savings', () => {
    const res = useCartStore.getState().addItem(
      {
        id: 'p1',
        title: 'A5 Notebook',
        price: 150,
        mrp: 200,
        image: '/placeholder-product.svg',
        stock: 5,
      },
      2
    );

    expect(res).toEqual({ ok: true, addedQuantity: 2 });
    expect(useCartStore.getState().getItemCount()).toBe(2);
    expect(useCartStore.getState().getTotal()).toBe(300);
    expect(useCartStore.getState().getMrpTotal()).toBe(400);
  });

  it('clamps quantity to remaining stock and rejects when max stock is in cart', () => {
    const first = useCartStore.getState().addItem(
      {
        id: 'p2',
        title: 'Gel Pen',
        price: 50,
        image: '/placeholder-product.svg',
        stock: 3,
      },
      10
    );
    expect(first).toEqual({ ok: true, addedQuantity: 3 });

    const second = useCartStore.getState().addItem(
      {
        id: 'p2',
        title: 'Gel Pen',
        price: 50,
        image: '/placeholder-product.svg',
        stock: 3,
      },
      1
    );
    expect(second.ok).toBe(false);
    expect(second.addedQuantity).toBe(0);
    expect(second.reason).toContain('Maximum available stock');
  });

  it('rejects out-of-stock products', () => {
    const res = useCartStore.getState().addItem({
      id: 'p3',
      title: 'Sketchbook',
      price: 120,
      image: '/placeholder-product.svg',
      stock: 0,
    });

    expect(res.ok).toBe(false);
    expect(res.reason).toContain('out of stock');
  });

  it('clamps updateQuantity to stock and removes item when <= 0', () => {
    useCartStore.getState().addItem({
      id: 'p4',
      title: 'Marker Set',
      price: 100,
      image: '/placeholder-product.svg',
      stock: 4,
    });

    useCartStore.getState().updateQuantity('p4', 99);
    expect(useCartStore.getState().items[0].quantity).toBe(4);

    useCartStore.getState().updateQuantity('p4', 0);
    expect(useCartStore.getState().items).toHaveLength(0);
  });
});

describe('User Side — MRP Discount & Product Filters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
  });

  it('calculates discount percentage accurately', () => {
    expect(getDiscountPercentage(150, 200)).toBe(25);
    expect(getDiscountPercentage(100, 100)).toBe(0);
    expect(getDiscountPercentage(100, 80)).toBe(0);
    expect(getDiscountPercentage(100, null)).toBe(0);
  });

  it('filters discounted products and sorts by highest discount', async () => {
    const sampleProducts = [
      { id: '1', title: 'No Discount', price: 100, mrp: null, stock: 5 },
      { id: '2', title: 'Small Discount', price: 90, mrp: 100, stock: 5 },
      { id: '3', title: 'Big Discount', price: 50, mrp: 100, stock: 5 },
    ];

    const chain: Record<string, any> = {
      select: vi.fn(() => chain),
      gt: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      or: vi.fn(() => chain),
      gte: vi.fn(() => chain),
      lte: vi.fn(() => chain),
      order: vi.fn(() => chain),
      then: (resolve: (val: unknown) => void) =>
        resolve({ data: sampleProducts, error: null }),
    };
    mockFrom.mockReturnValue(chain);

    const results = await getProducts({
      discountOnly: true,
      sortBy: 'discount_desc',
      minPrice: 10,
      maxPrice: 500,
      search: 'Discount',
    });

    expect(results.map((r) => r.id)).toEqual(['3', '2']);
    expect(chain.gte).toHaveBeenCalledWith('price', 10);
    expect(chain.lte).toHaveBeenCalledWith('price', 500);
    expect(chain.gt).not.toHaveBeenCalledWith('stock', 0);
  });

  it('includes out-of-stock products by default and only filters stock when inStockOnly is true', async () => {
    const sampleProducts = [
      { id: '1', title: 'Available Pen', price: 20, stock: 5 },
      { id: '2', title: 'Empty Pen', price: 20, stock: 0 },
    ];

    const chain: Record<string, any> = {
      select: vi.fn(() => chain),
      gt: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      gte: vi.fn(() => chain),
      lte: vi.fn(() => chain),
      order: vi.fn(() => chain),
      then: (resolve: (val: unknown) => void) =>
        resolve({ data: sampleProducts, error: null }),
    };
    mockFrom.mockReturnValue(chain);

    const all = await getProducts();
    expect(all).toHaveLength(2);
    expect(chain.gt).not.toHaveBeenCalledWith('stock', 0);

    await getProducts({ inStockOnly: true });
    expect(chain.gt).toHaveBeenCalledWith('stock', 0);
  });
});
