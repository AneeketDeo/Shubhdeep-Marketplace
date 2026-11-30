import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type CartItem = {
  id: string;
  title: string;
  price: number;
  mrp?: number | null;
  image: string;
  quantity: number;
  stock: number;
};

type AddResult = {
  ok: boolean;
  addedQuantity: number;
  reason?: string;
};

type CartStore = {
  items: CartItem[];
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => AddResult;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  getTotal: () => number;
  getMrpTotal: () => number;
  getItemCount: () => number;
};

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      addItem: (item, quantity = 1) => {
        if (item.stock <= 0) {
          return { ok: false, addedQuantity: 0, reason: 'This item is out of stock' };
        }
        const requested = Math.max(1, Math.floor(quantity));
        const existingItem = get().items.find((i) => i.id === item.id);
        const currentQty = existingItem?.quantity || 0;
        const remaining = item.stock - currentQty;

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
              i.id === item.id
                ? {
                    ...i,
                    price: item.price,
                    mrp: item.mrp,
                    stock: item.stock,
                    quantity: i.quantity + toAdd,
                  }
                : i
            ),
          }));
        } else {
          set((state) => ({
            items: [...state.items, { ...item, quantity: toAdd }],
          }));
        }

        return { ok: true, addedQuantity: toAdd };
      },
      removeItem: (id) => {
        set((state) => ({
          items: state.items.filter((i) => i.id !== id),
        }));
      },
      updateQuantity: (id, quantity) => {
        if (quantity <= 0) {
          get().removeItem(id);
          return;
        }
        set((state) => ({
          items: state.items.map((i) =>
            i.id === id ? { ...i, quantity: Math.min(i.stock, Math.floor(quantity)) } : i
          ),
        }));
      },
      clearCart: () => {
        set({ items: [] });
      },
      getTotal: () => {
        return get().items.reduce(
          (total, item) => total + item.price * item.quantity,
          0
        );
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
    }
  )
);
