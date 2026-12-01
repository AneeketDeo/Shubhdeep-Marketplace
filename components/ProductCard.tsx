'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Product } from '@/lib/types/database';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { ShoppingCart, Check } from 'lucide-react';
import { getDefaultVariantSelection } from '@/lib/utils/variants';

type ProductCardProps = {
  product: Product;
};

export function ProductCard({ product }: ProductCardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, showToast } = useAppAuth();
  const addItem = useCartStore((state) => state.addItem);
  const inCartQty = useCartStore((state) =>
    state.items
      .filter((i) => i.id === product.id)
      .reduce((sum, i) => sum + i.quantity, 0)
  );
  const [added, setAdded] = useState(false);

  const imageUrl = product.images?.[0] || '/placeholder-product.svg';
  const hasDiscount = Boolean(product.mrp && product.mrp > product.price);
  const discountPct = hasDiscount
    ? Math.round(((product.mrp! - product.price) / product.mrp!) * 100)
    : 0;
  const remainingStock = Math.max(0, product.stock - inCartQty);

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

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
      variant: getDefaultVariantSelection(product.title, product.category?.name),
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
    setTimeout(() => setAdded(false), 1500);
  };

  return (
    <Link href={`/product/${product.id}`} className="group block h-full">
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden hover:shadow-xl hover:border-indigo-200 transition-all duration-200 flex flex-col h-full">
        <div className="relative h-52 w-full bg-white border-b border-gray-100 overflow-hidden p-3">
          <Image
            src={imageUrl}
            alt={product.title}
            fill
            loading="lazy"
            className="object-contain p-2 group-hover:scale-105 transition-transform duration-300"
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
          />
          {hasDiscount && (
            <span className="absolute top-3 left-3 bg-emerald-600 text-white text-xs font-bold px-2.5 py-1 rounded-full shadow-sm">
              {discountPct}% OFF
            </span>
          )}
          {product.stock <= 0 ? (
            <span className="absolute top-3 right-3 bg-red-100 text-red-800 border border-red-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
              Out of Stock
            </span>
          ) : (
            product.stock <= 5 && (
              <span className="absolute top-3 right-3 bg-amber-100 text-amber-900 text-[11px] font-semibold px-2 py-0.5 rounded-full">
                Only {product.stock} left
              </span>
            )
          )}
        </div>

        <div className="p-4 flex flex-col flex-1">
          {product.category?.name && (
            <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 mb-1">
              {product.category.name}
            </span>
          )}
          <h3 className="font-semibold text-base mb-1.5 line-clamp-2 text-gray-900 group-hover:text-indigo-800 transition">
            {product.title}
          </h3>
          <p className="text-gray-600 text-xs mb-4 line-clamp-2 flex-1">
            {product.description}
          </p>

          <div className="mt-auto space-y-2.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-xl font-bold text-indigo-900">
                ₹{product.price.toFixed(2)}
              </span>
              {hasDiscount && (
                <span className="text-sm text-gray-400 line-through">
                  ₹{product.mrp!.toFixed(2)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleAddToCart}
              disabled={product.stock === 0 || remainingStock === 0}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition ${
                added
                  ? 'bg-emerald-600 text-white'
                  : product.stock === 0 || remainingStock === 0
                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  : 'bg-indigo-900 text-white hover:bg-indigo-800 active:scale-[0.98]'
              }`}
            >
              {added ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>Added to Cart!</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4" />
                  <span>
                    {product.stock <= 0
                      ? 'Out of Stock'
                      : remainingStock === 0
                      ? 'Max Stock in Cart'
                      : 'Add to Cart'}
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
