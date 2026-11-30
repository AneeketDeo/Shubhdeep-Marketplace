'use client';

import { useEffect, useState } from 'react';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Trash2, Plus, Minus, Lock } from 'lucide-react';

export default function CartPage() {
  const router = useRouter();
  const { user, authLoading, showToast } = useAppAuth();
  const { items, removeItem, updateQuantity, getTotal, getMrpTotal, clearCart } =
    useCartStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || authLoading) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <p className="text-lg">Loading cart...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container mx-auto px-4 py-14 max-w-lg text-center">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-8 shadow-sm space-y-4">
          <Lock className="h-12 w-12 text-indigo-800 mx-auto" />
          <h1 className="text-2xl font-bold">Sign In Required</h1>
          <p className="text-gray-600 text-sm">
            Please sign in to your account to view your cart and add stationery items.
          </p>
          <Link
            href="/auth/login?redirect=/cart"
            className="inline-block bg-indigo-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-800 transition"
          >
            Sign In to Continue
          </Link>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="container mx-auto px-4 py-14 text-center">
        <h1 className="text-3xl font-bold mb-3">Your Cart is Empty</h1>
        <p className="text-slate-600 dark:text-slate-300 mb-6">
          Explore our curated stationery collection and add items to your cart.
        </p>
        <Link
          href="/category/all"
          className="inline-block bg-indigo-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-800 transition"
        >
          Continue Shopping
        </Link>
      </div>
    );
  }

  const total = getTotal();
  const mrpTotal = getMrpTotal();
  const totalSavings = Math.max(0, mrpTotal - total);

  return (
    <div className="container mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold mb-8">Shopping Cart</h1>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          {items.map((item) => {
            const hasDiscount = Boolean(item.mrp && item.mrp > item.price);
            return (
              <div
                key={item.id}
                className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 flex flex-wrap sm:flex-nowrap items-center gap-4 shadow-sm"
              >
                <div className="relative h-24 w-24 bg-slate-50 border border-gray-100 rounded-xl overflow-hidden flex-shrink-0">
                  <Image
                    src={item.image || '/placeholder-product.svg'}
                    alt={item.title}
                    fill
                    className="object-contain p-1.5"
                  />
                </div>
                <div className="flex-grow min-w-0">
                  <Link
                    href={`/product/${item.id}`}
                    className="font-semibold text-lg mb-1 text-gray-900 hover:text-indigo-800 block truncate"
                  >
                    {item.title}
                  </Link>
                  <div className="flex items-baseline gap-2">
                    <p className="text-indigo-900 font-bold">₹{item.price.toFixed(2)}</p>
                    {hasDiscount && (
                      <span className="text-xs text-gray-400 line-through">
                        ₹{item.mrp!.toFixed(2)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {item.stock} available in stock
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => {
                      updateQuantity(item.id, item.quantity - 1);
                      router.refresh();
                    }}
                    className="p-1.5 border border-gray-200 hover:bg-gray-100 rounded-lg text-gray-900"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-10 text-center font-medium text-gray-900">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => {
                      if (item.quantity >= item.stock) {
                        showToast(`Only ${item.stock} available in stock`, { type: 'error' });
                        return;
                      }
                      updateQuantity(item.id, item.quantity + 1);
                      router.refresh();
                    }}
                    disabled={item.quantity >= item.stock}
                    className="p-1.5 border border-gray-200 hover:bg-gray-100 rounded-lg disabled:opacity-50 text-gray-900"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <div className="text-right ml-auto">
                  <p className="font-bold mb-2 text-gray-900">
                    ₹{(item.price * item.quantity).toFixed(2)}
                  </p>
                  <button
                    type="button"
                    aria-label="Remove item"
                    onClick={() => {
                      removeItem(item.id);
                      showToast(`Removed "${item.title}"`, { type: 'info' });
                      router.refresh();
                    }}
                    className="text-red-600 hover:text-red-700"
                  >
                    <Trash2 className="h-5 w-5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-1">
          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 sticky top-24 shadow-sm">
            <h2 className="text-xl font-bold mb-4 text-gray-900">Order Summary</h2>
            <div className="space-y-2.5 mb-5 text-sm">
              {totalSavings > 0 && (
                <>
                  <div className="flex justify-between text-gray-600">
                    <span>Total MRP</span>
                    <span>₹{mrpTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Discount Savings</span>
                    <span>- ₹{totalSavings.toFixed(2)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-gray-900">
                <span>Subtotal</span>
                <span>₹{total.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-gray-900">
                <span>Shipping</span>
                <span className="text-emerald-700 font-medium">Free</span>
              </div>
              <div className="border-t pt-3 flex justify-between font-bold text-lg text-gray-900">
                <span>Total</span>
                <span>₹{total.toFixed(2)}</span>
              </div>
            </div>
            <Link
              href="/checkout"
              className="block w-full bg-indigo-900 text-white text-center py-3 rounded-xl font-semibold hover:bg-indigo-800 transition mb-3"
            >
              Proceed to Checkout
            </Link>
            <button
              type="button"
              onClick={() => {
                clearCart();
                showToast('Cart cleared', { type: 'info' });
                router.refresh();
              }}
              className="w-full text-gray-600 hover:text-gray-900 py-2 text-sm font-medium"
            >
              Clear Cart
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
