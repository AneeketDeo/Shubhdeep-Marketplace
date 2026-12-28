'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SafeProductImage } from '@/components/SafeProductImage';
import { usePathname, useRouter } from 'next/navigation';
import { Product } from '@/lib/types/database';
import { useCartStore } from '@/lib/store/cart';
import { useWishlistStore } from '@/lib/store/wishlist';
import { useAppAuth } from '@/components/Providers';
import { ShoppingCart, Check, Heart } from 'lucide-react';
import { hasConfiguredVariants } from '@/lib/utils/variants';
import { ProductRatingSummary } from '@/lib/utils/reviews';
import { StarRating } from '@/components/StarRating';

type ProductCardProps = {
  product: Product;
  ratingSummary?: ProductRatingSummary | null;
};

export function ProductCard({ product, ratingSummary }: ProductCardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, showToast } = useAppAuth();
  const addItem = useCartStore((state) => state.addItem);
  const inCartQty = useCartStore((state) =>
    state.items
      .filter((i) => i.id === product.id)
      .reduce((sum, i) => sum + i.quantity, 0)
  );
  const isInWishlistStore = useWishlistStore((state) =>
    state.items.some((item) => item.id === product.id)
  );
  const toggleWishlist = useWishlistStore((state) => state.toggleItem);
  const [mounted, setMounted] = useState(false);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isWishlisted = mounted && isInWishlistStore;
  const imageUrl = product.images?.[0] || '/placeholder-product.svg';
  const hasDiscount = Boolean(product.mrp && product.mrp > product.price);
  const discountPct = hasDiscount
    ? Math.round(((product.mrp! - product.price) / product.mrp!) * 100)
    : 0;
  const remainingStock = Math.max(0, product.stock - inCartQty);
  const requiresVariantSelection = hasConfiguredVariants(product.variants);

  const handleToggleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const { added: addedToWishlist } = toggleWishlist({
      id: product.id,
      title: product.title,
      price: product.price,
      mrp: product.mrp,
      image: imageUrl,
      stock: product.stock,
      categoryName: product.category?.name,
    });

    showToast(
      addedToWishlist
        ? `Saved "${product.title}" to Wishlist`
        : `Removed "${product.title}" from Wishlist`,
      addedToWishlist
        ? { type: 'success', actionHref: '/wishlist', actionLabel: 'View Wishlist' }
        : { type: 'info' }
    );
  };

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (requiresVariantSelection) {
      router.push(`/product/${product.id}`);
      return;
    }

    if (!user) {
      showToast('Please sign in to add items to your cart', { type: 'info' });
      router.push(`/auth/login?redirect=${encodeURIComponent(pathname || '/')}`);
      return;
    }

    const res = addItem({
      id: product.id,
      title: product.title,
      price: product.price,
      mrp: product.mrp,
      image: imageUrl,
      stock: product.stock,
      categoryName: product.category?.name,
    });

    if (!res.ok) {
      showToast(res.reason || 'Cannot add more of this item', { type: 'error' });
      return;
    }

    setAdded(true);
    showToast(`Added "${product.title}" to cart`, {
      type: 'success',
      actionHref: '/cart',
      actionLabel: 'View Cart',
    });
    router.refresh();
    setTimeout(() => setAdded(false), 1800);
  };

  return (
    <Link href={`/product/${product.id}`} className="group block h-full">
      <div className="bg-surface-card border border-gray-200 rounded-2xl overflow-hidden shadow-card hover:shadow-card-hover hover:border-indigo-200 transition-all duration-200 flex flex-col h-full">
        <div className="relative h-52 w-full bg-white border-b border-gray-100 overflow-hidden p-3">
          <SafeProductImage
            src={imageUrl}
            alt={product.title}
            className="object-contain p-2 group-hover:scale-105 transition-transform duration-300"
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
          />

          {hasDiscount && (
            <span className="absolute top-3 left-3 bg-emerald-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-full shadow-sm">
              -{discountPct}%
            </span>
          )}

          <button
            type="button"
            onClick={handleToggleWishlist}
            aria-label={isWishlisted ? `Remove ${product.title} from wishlist` : `Save ${product.title} to wishlist`}
            className={`absolute top-3 right-3 z-10 p-2 rounded-full border shadow-sm transition ${
              isWishlisted
                ? 'bg-rose-50 border-rose-200 text-rose-600'
                : 'bg-white/95 border-gray-200 text-gray-500 hover:text-rose-600 hover:border-rose-200'
            }`}
          >
            <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-rose-500 text-rose-500' : ''}`} />
          </button>

          {product.stock <= 0 ? (
            <span className="absolute bottom-2.5 left-3 bg-red-100 text-red-800 border border-red-200 text-[11px] font-bold px-2 py-0.5 rounded-full">
              Sold Out
            </span>
          ) : (
            product.stock <= 5 && (
              <span className="absolute bottom-2.5 left-3 bg-amber-tint text-amber-ink border border-amber-200 text-[11px] font-semibold px-2 py-0.5 rounded-full">
                {product.stock} left
              </span>
            )
          )}
        </div>

        <div className="p-4 flex flex-col flex-1">
          {(product.category?.name || product.subcategory) && (
            <span className="text-[11px] font-semibold uppercase tracking-wider text-primary-container mb-1 truncate">
              {product.category?.name}
              {product.category?.name && product.subcategory ? ' / ' : ''}
              {product.subcategory}
            </span>
          )}
          <h3 className="font-semibold text-base mb-1 line-clamp-2 text-navy-ink group-hover:text-primary-container transition">
            {product.title}
          </h3>
          {(product.publication || product.brand) && (
            <p className="text-[11px] font-medium text-indigo-700 mb-1.5 truncate">
              {product.publication ? `Pub: ${product.publication}` : product.brand}
            </p>
          )}

          {ratingSummary && ratingSummary.count > 0 && (
            <div className="mb-2">
              <StarRating rating={ratingSummary.average} count={ratingSummary.count} />
            </div>
          )}

          <div className="mt-auto pt-3 space-y-2.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-lg font-bold text-primary-container tabular-nums">
                ₹{product.price.toFixed(0)}
              </span>
              {hasDiscount && (
                <span className="text-xs text-mrp-strikethrough line-through tabular-nums">
                  ₹{product.mrp!.toFixed(0)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleAddToCart}
              aria-label={
                product.stock <= 0
                  ? `${product.title} out of stock`
                  : requiresVariantSelection
                  ? `Select options for ${product.title}`
                  : `Add ${product.title} to cart`
              }
              disabled={product.stock === 0 || (!requiresVariantSelection && remainingStock === 0)}
              className={`w-full px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition ${
                added
                  ? 'bg-emerald-600 text-white'
                  : product.stock === 0 || (!requiresVariantSelection && remainingStock === 0)
                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  : 'bg-primary-container text-white hover:bg-primary-deep active:scale-[0.99]'
              }`}
            >
              {added ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>Added</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4" />
                  <span>
                    {product.stock <= 0
                      ? 'Sold Out'
                      : requiresVariantSelection
                      ? 'Options'
                      : remainingStock === 0
                      ? 'Max in Cart'
                      : 'Add'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </Link>
  );
}
