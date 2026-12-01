import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type WishlistItem = {
  id: string;
  title: string;
  price: number;
  mrp?: number | null;
  image: string;
  stock: number;
  categoryName?: string;
  addedAt: string;
};

type WishlistStore = {
  items: WishlistItem[];
  toggleItem: (item: Omit<WishlistItem, 'addedAt'>) => { added: boolean };
  removeItem: (id: string) => void;
  clearWishlist: () => void;
  hasItem: (id: string) => boolean;
};

export const useWishlistStore = create<WishlistStore>()(
  persist(
    (set, get) => ({
      items: [],
      hasItem: (id) => get().items.some((item) => item.id === id),
      toggleItem: (item) => {
        const exists = get().items.some((i) => i.id === item.id);
        if (exists) {
          set((state) => ({
            items: state.items.filter((i) => i.id !== item.id),
          }));
          return { added: false };
        }
        set((state) => ({
          items: [
            {
              ...item,
              addedAt: new Date().toISOString(),
            },
            ...state.items,
          ],
        }));
        return { added: true };
      },
      removeItem: (id) => {
        set((state) => ({
          items: state.items.filter((i) => i.id !== id),
        }));
      },
      clearWishlist: () => set({ items: [] }),
    }),
    {
      name: 'sd-wishlist-storage',
    }
  )
);
