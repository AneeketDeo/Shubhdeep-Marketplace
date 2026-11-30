'use client';

import { Product } from '@/lib/types/database';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { ShoppingCart, Check } from 'lucide-react';
import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

type AddToCartButtonProps = {
  product: Product;
};

export function AddToCartButton({ product }: AddToCartButtonProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, showToast } = useAppAuth();
  const addItem = useCartStore((state) => state.addItem);
  const inCartQty = useCartStore(
    (state) => state.items.find((i) => i.id === product.id)?.quantity || 0
  );

  const remainingStock = Math.max(0, product.stock - inCartQty);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  const handleAddToCart = () => {
    if (!user) {
      showToast('Please sign in to add items to your cart', { type: 'info' });
      router.push(`/auth/login?redirect=${encodeURIComponent(pathname || `/product/${product.id}`)}`);
      return;
    }

    if (remainingStock <= 0) {
      showToast(`Maximum available stock (${product.stock}) is already in your cart`, {
        type: 'error',
      });
      return;
    }

    const res = addItem(
      {
        id: product.id,
        title: product.title,
        price: product.price,
        mrp: product.mrp,
        image: product.images?.[0] || '/placeholder-product.svg',
        stock: product.stock,
      },
      quantity
    );

    if (!res.ok) {
      showToast(res.reason || 'Unable to add item to cart', { type: 'error' });
      return;
    }

    setAdded(true);
    setQuantity(1);
    showToast(`Added ${res.addedQuantity} × "${product.title}" to cart`, {
      type: 'success',
      actionHref: '/cart',
      actionLabel: 'View Cart',
    });
    router.refresh();
    setTimeout(() => setAdded(false), 1800);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <label className="text-sm font-medium">Quantity:</label>
        <input
          type="number"
          min="1"
          max={Math.max(1, remainingStock)}
          disabled={product.stock === 0 || remainingStock === 0}
          value={Math.min(quantity, Math.max(1, remainingStock))}
          onChange={(e) =>
            setQuantity(
              Math.max(
                1,
                Math.min(Math.max(1, remainingStock), parseInt(e.target.value, 10) || 1)
              )
            )
          }
          className="w-24 px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
        />
        {inCartQty > 0 && (
          <span className="text-xs font-medium text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
            {inCartQty} already in cart
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={handleAddToCart}
        disabled={product.stock === 0 || remainingStock === 0}
        className={`w-full px-6 py-3.5 rounded-xl font-semibold flex items-center justify-center gap-2 transition active:scale-[0.99] ${
          added
            ? 'bg-emerald-600 text-white'
            : product.stock === 0 || remainingStock === 0
            ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
            : 'bg-indigo-900 text-white hover:bg-indigo-800'
        }`}
      >
        {added ? (
          <>
            <Check className="h-5 w-5" />
            <span>Added to Cart!</span>
          </>
        ) : (
          <>
            <ShoppingCart className="h-5 w-5" />
            <span>
              {product.stock === 0
                ? 'Out of Stock'
                : remainingStock === 0
                ? 'Max Stock Already in Cart'
                : !user
                ? 'Sign In to Add to Cart'
                : 'Add to Cart'}
            </span>
          </>
        )}
      </button>
    </div>
  );
}
