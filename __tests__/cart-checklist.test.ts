import { describe, it, expect, beforeEach } from 'vitest';
import { useCartStore } from '@/lib/store/cart';
import {
  formatVariantLabel,
  getDefaultVariantSelection,
  getProductVariantOptions,
} from '@/lib/utils/variants';

describe('User Side: Cart Checklist (Conditional Variants, Promo Feedback & Totals)', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  it('shows color variants for Handmade Paper / Pens and omits variants when not applicable', () => {
    const handmadeOpts = getProductVariantOptions('Handmade Paper Sheet', 'Craft Supplies');
    expect(handmadeOpts?.colors).toContain('Crimson Red');
    expect(handmadeOpts?.sizes).toBeUndefined();
    expect(handmadeOpts?.styles).toBeUndefined();

    const penOpts = getProductVariantOptions('Gel Ink Pen', 'Pens');
    expect(penOpts?.colors).toContain('Blue Ink');

    const notebookOpts = getProductVariantOptions('Spiral A4 Notebook', 'Notebooks');
    expect(notebookOpts?.styles).toContain('Single Line Ruled');

    // Non-variant items must return null / undefined so cart hides variant controls
    expect(getProductVariantOptions('Casio Scientific Calculator', 'Office')).toBeNull();
    expect(getDefaultVariantSelection('Stainless Steel Stapler', 'Office')).toBeUndefined();

    useCartStore.getState().addItem({
      id: 'calc-1',
      title: 'Casio Scientific Calculator',
      price: 499,
      image: '/placeholder-product.svg',
      stock: 5,
    });
    expect(useCartStore.getState().items[0].variant).toBeUndefined();
  });

  it('handles separate color rows for Handmade Paper, enforces combined stock, and merges changed variants', () => {
    const defaultVar = getDefaultVariantSelection('Handmade Paper A4', 'Art Paper');
    expect(formatVariantLabel(defaultVar)).toBe('Ivory White');

    useCartStore.getState().addItem(
      {
        id: 'paper-1',
        title: 'Handmade Paper A4',
        price: 60,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Crimson Red' },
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

  it('applies valid promo codes and gives immediate accepted/rejected feedback without leaking sample codes', () => {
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
    expect(useCartStore.getState().getFinalTotal()).toBe(600);

    const accepted = useCartStore.getState().applyPromoCode('OFFICE15');
    expect(accepted.accepted).toBe(true);
    expect(useCartStore.getState().promoFeedback?.status).toBe('accepted');
    expect(useCartStore.getState().getDiscountAmount()).toBe(90);
    expect(useCartStore.getState().getFinalTotal()).toBe(510);

    useCartStore.getState().removePromoCode();
    expect(useCartStore.getState().promoCode).toBeNull();
    expect(useCartStore.getState().getFinalTotal()).toBe(600);
  });
});
