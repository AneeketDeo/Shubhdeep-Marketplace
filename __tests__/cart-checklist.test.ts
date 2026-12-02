import { describe, it, expect, beforeEach } from 'vitest';
import { useCartStore } from '@/lib/store/cart';
import {
  formatVariantLabel,
  getDefaultVariantSelection,
  getMissingVariantDimensions,
  getProductVariantOptions,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';

describe('User Side: Cart Checklist (Explicit Variants, Promo Feedback & Totals)', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  it('does not add variants by default and applies variants only when configured on the product', () => {
    // Plain products or products without configured variants must return null / undefined
    expect(getProductVariantOptions('Handmade Paper Sheet', 'Craft Supplies')).toBeNull();
    expect(getProductVariantOptions('Gel Ink Pen', 'Pens')).toBeNull();
    expect(getDefaultVariantSelection()).toBeUndefined();

    // Explicitly configured variants (e.g. via Admin Product Form / API) are honored
    const handmadeOpts = getProductVariantOptions('Handmade Paper Sheet', 'Craft Supplies', {
      colors: ['Ivory White', 'Crimson Red', 'Royal Blue'],
    });
    expect(handmadeOpts?.colors).toContain('Crimson Red');
    expect(handmadeOpts?.sizes).toBeUndefined();
    expect(handmadeOpts?.styles).toBeUndefined();

    expect(
      getMissingVariantDimensions(handmadeOpts, undefined)
    ).toEqual(['Color']);

    useCartStore.getState().addItem({
      id: 'calc-1',
      title: 'Casio Scientific Calculator',
      price: 499,
      image: '/placeholder-product.svg',
      stock: 5,
    });
    expect(useCartStore.getState().items[0].variant).toBeUndefined();
    expect(useCartStore.getState().items[0].variantOptions).toBeNull();
  });

  it('handles separate color rows for variant-enabled items, enforces combined stock, and merges changed variants', () => {
    const handmadeOptions = sanitizeVariantOptions({
      colors: ['Ivory White', 'Crimson Red', 'Royal Blue'],
    });
    expect(formatVariantLabel({ color: 'Ivory White' })).toBe('Ivory White');

    useCartStore.getState().addItem(
      {
        id: 'paper-1',
        title: 'Handmade Paper A4',
        price: 60,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Crimson Red' },
        variantOptions: handmadeOptions,
      },
      2
    );

    useCartStore.getState().addItem(
      {
        id: 'paper-1',
        title: 'Handmade Paper A4',
        price: 60,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Royal Blue' },
        variantOptions: handmadeOptions,
      },
      2
    );

    expect(useCartStore.getState().items).toHaveLength(2);
    expect(useCartStore.getState().getProductQuantity('paper-1')).toBe(4);

    // Combined stock cap across all color variants of paper-1
    const extra = useCartStore.getState().addItem(
      {
        id: 'paper-1',
        title: 'Handmade Paper A4',
        price: 60,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Ivory White' },
        variantOptions: handmadeOptions,
      },
      3
    );
    expect(extra).toEqual({ ok: true, addedQuantity: 1 });

    // Changing color of row 2 into row 1 merges cleanly
    const secondKey = useCartStore.getState().items[1].cartKey!;
    const merged = useCartStore.getState().updateVariant(secondKey, {
      color: 'Crimson Red',
    });
    expect(merged.ok).toBe(true);
    expect(useCartStore.getState().items).toHaveLength(2);
    expect(useCartStore.getState().getProductQuantity('paper-1')).toBe(5);
  });

  it('applies valid promo codes and clears transient rejected feedback cleanly', () => {
    expect(useCartStore.getState().promoFeedback).toBeNull();

    useCartStore.getState().addItem(
      {
        id: 'pack-1',
        title: 'Office Stationery Bundle',
        price: 600,
        image: '/placeholder-product.svg',
        stock: 10,
      },
      1
    );

    const rejected = useCartStore.getState().applyPromoCode('NOTREAL');
    expect(rejected.accepted).toBe(false);
    expect(rejected.message).not.toContain('SHUBH10');
    expect(useCartStore.getState().promoFeedback?.status).toBe('rejected');

    useCartStore.getState().clearPromoFeedback();
    expect(useCartStore.getState().promoFeedback).toBeNull();
    expect(useCartStore.getState().getFinalTotal()).toBe(600);

    const accepted = useCartStore.getState().applyPromoCode('OFFICE15');
    expect(accepted.accepted).toBe(true);
    expect(useCartStore.getState().promoFeedback?.status).toBe('accepted');
    expect(useCartStore.getState().getDiscountAmount()).toBe(90);
    expect(useCartStore.getState().getFinalTotal()).toBe(510);

    useCartStore.getState().removePromoCode();
    expect(useCartStore.getState().promoCode).toBeNull();
    expect(useCartStore.getState().promoFeedback).toBeNull();
  });
});
