'use client';

import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { Product } from '@/lib/types/database';
import { useWishlistStore } from '@/lib/store/wishlist';
import { useAppAuth } from '@/components/Providers';

export function WishlistToggleButton({ product }: { product: Product }) {
  const { showToast } = useAppAuth();
  const items = useWishlistStore((state) => state.items);
  const toggleItem = useWishlistStore((state) => state.toggleItem);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isWishlisted = mounted && items.some((i) => i.id === product.id);

  const handleToggle = () => {
    const { added } = toggleItem({
      id: product.id,
      title: product.title,
      price: product.price,
      mrp: product.mrp,
      image: product.images?.[0] || '/placeholder-product.svg',
      stock: product.stock,
      categoryName: product.category?.name,
    });
    showToast(
      added ? `Saved "${product.title}" to Wishlist` : `Removed "${product.title}" from Wishlist`,
      added
        ? { type: 'success', actionHref: '/wishlist', actionLabel: 'View Wishlist' }
        : { type: 'info' }
    );
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition ${
        isWishlisted
          ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
          : 'bg-white border-indigo-200 text-primary-container hover:bg-indigo-50'
      }`}
    >
      <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-rose-500 text-rose-500' : ''}`} />
      <span>{isWishlisted ? 'Saved in Wishlist' : 'Add to Wishlist'}</span>
    </button>
  );
}
