import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { calculatePlanBillingTotal, validatePromoCode } from '@/lib/utils/billing';
import {
  ProductVariantOptions,
  ProductVariantSelection,
  getVariantKey,
  normalizeVariantSelection,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';

export type CartItem = {
  id: string;
  cartKey?: string;
  title: string;
  price: number;
  mrp?: number | null;
  image: string;
  quantity: number;
  stock: number;
  categoryName?: string;
  variant?: ProductVariantSelection;
  variantOptions?: ProductVariantOptions | null;
};

type AddResult = {
  ok: boolean;
  addedQuantity: number;
  reason?: string;
};

type PromoFeedback = {
  status: 'accepted' | 'rejected';
  message: string;
} | null;

type CartStore = {
  items: CartItem[];
  promoCode: string | null;
  promoFeedback: PromoFeedback;
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => AddResult;
  removeItem: (idOrCartKey: string) => void;
  updateQuantity: (idOrCartKey: string, quantity: number) => void;
  updateVariant: (
    idOrCartKey: string,
    variant: ProductVariantSelection
  ) => { ok: boolean; reason?: string };
  applyPromoCode: (rawCode: string) => { accepted: boolean; message: string };
  removePromoCode: () => void;
  clearPromoFeedback: () => void;
  clearCart: () => void;
  getProductQuantity: (productId: string) => number;
  getTotal: () => number;
  getDiscountAmount: () => number;
  getFinalTotal: () => number;
  getMrpTotal: () => number;
  getItemCount: () => number;
};

function matchesItem(item: CartItem, idOrCartKey: string): boolean {
  return (item.cartKey || item.id) === idOrCartKey || item.id === idOrCartKey;
}

export function partializeCartState(state: CartStore) {
  return {
    items: state.items,
    promoCode: state.promoCode,
  };
}

export function mergePersistedCartState(
  persistedState: unknown,
  currentState: CartStore
): CartStore {
  const persisted = (persistedState as Partial<CartStore>) || {};
  return {
    ...currentState,
    items: Array.isArray(persisted.items) ? persisted.items : currentState.items,
    promoCode: persisted.promoCode ?? null,
    promoFeedback: null,
  };
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      promoCode: null,
      promoFeedback: null,
      getProductQuantity: (productId) => {
        return get()
          .items.filter((i) => i.id === productId)
          .reduce((sum, i) => sum + i.quantity, 0);
      },
      addItem: (item, quantity = 1) => {
        if (item.stock <= 0) {
          return { ok: false, addedQuantity: 0, reason: 'This item is out of stock' };
        }
        const requested = Math.max(1, Math.floor(quantity));
        const sanitizedOptions = sanitizeVariantOptions(item.variantOptions);
        const normalizedVariant = item.variant
          ? normalizeVariantSelection(sanitizedOptions, item.variant)
          : undefined;
        const targetCartKey = item.cartKey || getVariantKey(item.id, normalizedVariant);

        const existingItem = get().items.find(
          (i) => (i.cartKey || i.id) === targetCartKey
        );
        const totalForProduct = get().getProductQuantity(item.id);
        const remaining = item.stock - totalForProduct;

        if (remaining <= 0) {
          return {
            ok: false,
            addedQuantity: 0,
            reason: `Maximum available stock (${item.stock}) is already in your cart`,
          };
        }

        const toAdd = Math.min(remaining, requested);

        if (existingItem) {
          set((state) => ({
            items: state.items.map((i) =>
              (i.cartKey || i.id) === targetCartKey
                ? {
                    ...i,
                    price: item.price,
                    mrp: item.mrp,
                    stock: item.stock,
                    variant: normalizedVariant || i.variant,
                    variantOptions: sanitizedOptions || i.variantOptions,
                    quantity: i.quantity + toAdd,
                  }
                : i
            ),
          }));
        } else {
          set((state) => ({
            items: [
              ...state.items,
              {
                ...item,
                cartKey: targetCartKey,
                variant: normalizedVariant,
                variantOptions: sanitizedOptions,
                quantity: toAdd,
              },
            ],
          }));
        }

        return { ok: true, addedQuantity: toAdd };
      },
      removeItem: (idOrCartKey) => {
        const current = get().items;
        const exact = current.some((i) => (i.cartKey || i.id) === idOrCartKey);
        set({
          items: current.filter((i) =>
            exact ? (i.cartKey || i.id) !== idOrCartKey : i.id !== idOrCartKey
          ),
        });
      },
      updateQuantity: (idOrCartKey, quantity) => {
        if (quantity <= 0) {
          get().removeItem(idOrCartKey);
          return;
        }
        const current = get().items;
        const target =
          current.find((i) => (i.cartKey || i.id) === idOrCartKey) ||
          current.find((i) => i.id === idOrCartKey);
        if (!target) return;

        const targetKey = target.cartKey || target.id;
        const siblingQty = current
          .filter((i) => i.id === target.id && (i.cartKey || i.id) !== targetKey)
          .reduce((sum, i) => sum + i.quantity, 0);
        const maxForRow = Math.max(0, target.stock - siblingQty);
        const nextQty = Math.min(maxForRow, Math.floor(quantity));

        if (nextQty <= 0) {
          get().removeItem(targetKey);
          return;
        }

        set((state) => ({
          items: state.items.map((i) =>
            (i.cartKey || i.id) === targetKey ? { ...i, quantity: nextQty } : i
          ),
        }));
      },
      updateVariant: (idOrCartKey, variant) => {
        const current = get().items;
        const target = current.find((i) => matchesItem(i, idOrCartKey));
        if (!target) {
          return { ok: false, reason: 'Cart item not found' };
        }

        const oldKey = target.cartKey || target.id;
        const normalized = normalizeVariantSelection(target.variantOptions, variant);
        const newKey = getVariantKey(target.id, normalized);

        if (newKey === oldKey) {
          return { ok: true };
        }

        const duplicate = current.find(
          (i) => (i.cartKey || i.id) === newKey && (i.cartKey || i.id) !== oldKey
        );

        if (duplicate) {
          const otherQty = current
            .filter(
              (i) =>
                i.id === target.id &&
                (i.cartKey || i.id) !== oldKey &&
                (i.cartKey || i.id) !== newKey
            )
            .reduce((sum, i) => sum + i.quantity, 0);
          const mergedQty = Math.min(
            Math.max(1, target.stock - otherQty),
            duplicate.quantity + target.quantity
          );

          set({
            items: current
              .filter((i) => (i.cartKey || i.id) !== oldKey)
              .map((i) =>
                (i.cartKey || i.id) === newKey
                  ? { ...i, variant: normalized, quantity: mergedQty }
                  : i
              ),
          });
          return { ok: true };
        }

        set({
          items: current.map((i) =>
            (i.cartKey || i.id) === oldKey
              ? { ...i, cartKey: newKey, variant: normalized }
              : i
          ),
        });
        return { ok: true };
      },
      applyPromoCode: (rawCode) => {
        const subtotal = get().getTotal();
        const check = validatePromoCode(rawCode, subtotal);
        if (!check.valid || !check.promo) {
          const message = check.error || 'Invalid or rejected promo code.';
          set({
            promoCode: null,
            promoFeedback: { status: 'rejected', message },
          });
          return { accepted: false, message };
        }

        const pricing = calculatePlanBillingTotal(subtotal, check.promo.code);
        const message = `Promo code ${check.promo.code} accepted! Saving ₹${pricing.discountAmount.toFixed(2)}.`;
        set({
          promoCode: check.promo.code,
          promoFeedback: { status: 'accepted', message },
        });
        return { accepted: true, message };
      },
      removePromoCode: () => {
        set({ promoCode: null, promoFeedback: null });
      },
      clearPromoFeedback: () => {
        set({ promoFeedback: null });
      },
      clearCart: () => {
        set({ items: [], promoCode: null, promoFeedback: null });
      },
      getTotal: () => {
        return get().items.reduce(
          (total, item) => total + item.price * item.quantity,
          0
        );
      },
      getDiscountAmount: () => {
        const subtotal = get().getTotal();
        const code = get().promoCode;
        if (!code || subtotal <= 0) return 0;
        const calc = calculatePlanBillingTotal(subtotal, code);
        return Math.min(Math.max(0, subtotal - 1), calc.discountAmount);
      },
      getFinalTotal: () => {
        const subtotal = get().getTotal();
        if (subtotal <= 0) return 0;
        const discount = get().getDiscountAmount();
        return Math.max(1, Math.round((subtotal - discount) * 100) / 100);
      },
      getMrpTotal: () => {
        return get().items.reduce((total, item) => {
          const unitMrp = item.mrp && item.mrp > item.price ? item.mrp : item.price;
          return total + unitMrp * item.quantity;
        }, 0);
      },
      getItemCount: () => {
        return get().items.reduce((count, item) => count + item.quantity, 0);
      },
    }),
    {
      name: 'cart-storage',
      // Never persist transient error feedback across page reloads
      partialize: partializeCartState,
      merge: mergePersistedCartState,
    }
  )
);
