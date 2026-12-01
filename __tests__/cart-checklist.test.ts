import { describe, it, expect, beforeEach } from 'vitest';
import { useCartStore } from '@/lib/store/cart';
import {
  formatVariantLabel,
  getDefaultVariantSelection,
  getProductVariantOptions,
} from '@/lib/utils/variants';

describe('User Side: Cart Checklist (Variants, Promo Feedback & Totals)', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  it('provides category-appropriate variants and updates/merges variants in cart cleanly', () => {
    const penOpts = getProductVariantOptions('Gel Ink Pen', 'Pens');
    expect(penOpts.colors).toContain('Blue');
    expect(penOpts.styles.some((s) => s.includes('0.5mm'))).toBe(true);

    const defaultNotebook = getDefaultVariantSelection('Spiral A4 Notebook', 'Notebooks');
    expect(formatVariantLabel(defaultNotebook)).toContain('A4');

    // Add notebook in variant 1
    useCartStore.getState().addItem(
      {
        id: 'nb-1',
        title: 'Spiral A4 Notebook',
        price: 120,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Navy Blue', size: 'A4', style: 'Single Line Ruled' },
      },
      2
    );

    // Add same notebook in variant 2
    useCartStore.getState().addItem(
      {
        id: 'nb-1',
        title: 'Spiral A4 Notebook',
        price: 120,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Kraft', size: 'A5', style: 'Unruled / Plain' },
      },
      2
    );

    expect(useCartStore.getState().items).toHaveLength(2);
    expect(useCartStore.getState().getProductQuantity('nb-1')).toBe(4);

    // Stock cap applies across both variants of nb-1 (5 total - 4 in cart = 1 left)
    const extra = useCartStore.getState().addItem(
      {
        id: 'nb-1',
        title: 'Spiral A4 Notebook',
        price: 120,
        image: '/placeholder-product.svg',
        stock: 5,
        variant: { color: 'Classic Cover', size: 'Pocket', style: 'Grid / Squared' },
      },
      3
    );
    expect(extra).toEqual({ ok: true, addedQuantity: 1 });

    // Updating variant of row 2 into row 1 merges quantities safely up to stock limit
    const secondKey = useCartStore.getState().items[1].cartKey!;
    const merged = useCartStore.getState().updateVariant(secondKey, {
      color: 'Navy Blue',
      size: 'A4',
      style: 'Single Line Ruled',
    });
    expect(merged.ok).toBe(true);
    expect(useCartStore.getState().items).toHaveLength(2);
    expect(useCartStore.getState().getProductQuantity('nb-1')).toBe(5);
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
