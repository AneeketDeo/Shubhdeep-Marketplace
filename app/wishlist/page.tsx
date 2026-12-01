'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Heart, ShoppingCart, Trash2, ArrowRight } from 'lucide-react';
import { useWishlistStore, WishlistItem } from '@/lib/store/wishlist';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { getDefaultVariantSelection } from '@/lib/utils/variants';
import { getBaselineRatingSummary } from '@/lib/utils/reviews';
import { StarRating } from '@/components/StarRating';

export default function WishlistPage() {
  const router = useRouter();
  const { user, showToast } = useAppAuth();
  const { items, removeItem, clearWishlist } = useWishlistStore();
  const addItem = useCartStore((state) => state.addItem);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleMoveToCart = (item: WishlistItem) => {
    if (!user) {
      showToast('Please sign in to move items to your cart', { type: 'info' });
      router.push('/auth/login?redirect=/wishlist');
      return;
    }

    const res = addItem({
      id: item.id,
      title: item.title,
      price: item.price,
      mrp: item.mrp,
      image: item.image || '/placeholder-product.svg',
      stock: item.stock,
      categoryName: item.categoryName,
      variant: getDefaultVariantSelection(item.title, item.categoryName),
    });

    if (!res.ok) {
      showToast(res.reason || 'Item is currently out of stock', { type: 'error' });
      return;
    }

    removeItem(item.id);
    showToast(`Moved "${item.title}" to cart`, {
      type: 'success',
      actionHref: '/cart',
      actionLabel: 'View Cart',
    });
    router.refresh();
  };

  if (!mounted) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <p className="text-lg">Loading wishlist...</p>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-10 max-w-6xl space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-primary-container">
            Saved Stationery
          </span>
          <h1 className="text-3xl font-bold text-navy-ink dark:text-white mt-1 flex items-center gap-2.5">
            <Heart className="h-7 w-7 text-rose-500 fill-rose-500" />
            <span>My Wishlist ({items.length})</span>
          </h1>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              clearWishlist();
              showToast('Wishlist cleared', { type: 'info' });
            }}
            className="text-sm font-medium text-red-600 hover:text-red-700 hover:underline self-start sm:self-auto"
          >
            Clear Wishlist
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="bg-surface-warm border border-amber-200 rounded-3xl p-10 text-center max-w-xl mx-auto space-y-4">
          <Heart className="h-12 w-12 text-rose-400 mx-auto" />
          <h2 className="text-2xl font-bold text-navy-ink">Your Wishlist is Empty</h2>
          <p className="text-sm text-gray-700">
            Tap the heart icon on any notebook, pen, or stationery kit to save it here for
            quick ordering later.
          </p>
          <Link
            href="/category/all"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-primary-container text-white font-semibold text-sm hover:bg-primary-deep transition"
          >
            <span>Explore Stationery Catalog</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((item) => {
            const hasDiscount = Boolean(item.mrp && item.mrp > item.price);
            const discountPct = hasDiscount
              ? Math.round(((item.mrp! - item.price) / item.mrp!) * 100)
              : 0;
            const rating = getBaselineRatingSummary(item.id, item.title);

            return (
              <div
                key={item.id}
                className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-card flex flex-col"
              >
                <Link
                  href={`/product/${item.id}`}
                  className="relative h-48 w-full bg-white border-b border-gray-100 block p-3"
                >
                  <Image
                    src={item.image || '/placeholder-product.svg'}
                    alt={item.title}
                    fill
                    className="object-contain p-2"
                  />
                  {hasDiscount && (
                    <span className="absolute top-3 left-3 bg-emerald-600 text-white text-xs font-bold px-2.5 py-1 rounded-full">
                      {discountPct}% OFF
                    </span>
                  )}
                </Link>

                <div className="p-4 flex flex-col flex-1 gap-3">
                  <div>
                    {item.categoryName && (
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-primary-container">
                        {item.categoryName}
                      </span>
                    )}
                    <Link
                      href={`/product/${item.id}`}
                      className="block font-semibold text-base text-navy-ink hover:text-primary-container line-clamp-2 mt-0.5"
                    >
                      {item.title}
                    </Link>
                    <div className="mt-1.5">
                      <StarRating rating={rating.average} count={rating.count} />
                    </div>
                  </div>

                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-xl font-bold text-primary-container tabular-nums">
                      ₹{Number(item.price).toFixed(2)}
                    </span>
                    {hasDiscount && (
                      <span className="text-sm text-mrp-strikethrough line-through tabular-nums">
                        MRP ₹{Number(item.mrp).toFixed(2)}
                      </span>
                    )}
                  </div>

                  <div className="mt-auto flex items-center gap-2 pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      disabled={item.stock <= 0}
                      onClick={() => handleMoveToCart(item)}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-primary-container text-white text-xs font-semibold hover:bg-primary-deep disabled:bg-gray-200 disabled:text-gray-500 transition inline-flex items-center justify-center gap-1.5"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" />
                      <span>{item.stock <= 0 ? 'Out of Stock' : 'Move to Cart'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        removeItem(item.id);
                        showToast(`Removed "${item.title}" from Wishlist`, { type: 'info' });
                      }}
                      aria-label={`Remove ${item.title} from wishlist`}
                      className="p-2.5 rounded-xl border border-gray-200 text-red-600 hover:bg-red-50 transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
