'use client';

import { Product } from '@/lib/types/database';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { ShoppingCart, Check, Minus, Plus } from 'lucide-react';
import { ReactNode, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ProductVariantSelection,
  formatVariantLabel,
  getMissingVariantDimensions,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';

type AddToCartButtonProps = {
  product: Product;
  wishlistControl?: ReactNode;
};

export function AddToCartButton({ product, wishlistControl }: AddToCartButtonProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, showToast } = useAppAuth();
  const addItem = useCartStore((state) => state.addItem);
  const inCartQty = useCartStore((state) =>
    state.items
      .filter((i) => i.id === product.id)
      .reduce((sum, i) => sum + i.quantity, 0)
  );

  const variantOptions = useMemo(
    () => sanitizeVariantOptions(product.variants),
    [product.variants]
  );

  // Never pre-select or add a variant by default; require explicit customer selection
  const [variant, setVariant] = useState<ProductVariantSelection>({});
  const [variantError, setVariantError] = useState<string>('');

  const remainingStock = Math.max(0, product.stock - inCartQty);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  const handleAddToCart = () => {
    if (!user) {
      showToast('Please sign in to add items to your cart', { type: 'info' });
      router.push(`/auth/login?redirect=${encodeURIComponent(pathname || `/product/${product.id}`)}`);
      return;
    }

    if (variantOptions) {
      const missing = getMissingVariantDimensions(variantOptions, variant);
      if (missing.length > 0) {
        const msg = `Please select ${missing.join(' & ')} before adding to cart`;
        setVariantError(msg);
        showToast(msg, { type: 'error' });
        return;
      }
    }
    setVariantError('');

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
        categoryName: product.category?.name,
        variant: variantOptions ? variant : undefined,
        variantOptions,
      },
      quantity
    );

    if (!res.ok) {
      showToast(res.reason || 'Unable to add item to cart', { type: 'error' });
      return;
    }

    setAdded(true);
    setQuantity(1);
    const variantLabel = formatVariantLabel(variant);
    showToast(
      `Added ${res.addedQuantity} × "${product.title}"${variantLabel ? ` (${variantLabel})` : ''} to cart`,
      {
        type: 'success',
        actionHref: '/cart',
        actionLabel: 'View Cart',
      }
    );
    router.refresh();
    setTimeout(() => setAdded(false), 1800);
  };

  const safeQty = Math.min(quantity, Math.max(1, remainingStock));
  const lineTotal = product.price * safeQty;
  const lineSavings =
    product.mrp && product.mrp > product.price ? (product.mrp - product.price) * safeQty : 0;
  const isDisabled = product.stock === 0 || remainingStock === 0;

  return (
    <>
      <div className="space-y-4">
        {/* Tactile Interactive Variant Pills (shown ONLY when product explicitly has variants configured) */}
        {variantOptions && (
          <div className="space-y-3">
            {variantOptions.colors && variantOptions.colors.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-gray-600 mb-2">
                  Color{variant.color ? `: ${variant.color}` : ''}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Select Color">
                  {variantOptions.colors.map((c) => {
                    const selected = variant.color === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setVariantError('');
                          setVariant((v) => ({ ...v, color: selected ? undefined : c }));
                        }}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container ${
                          selected
                            ? 'bg-indigo-50 border-primary-container text-primary-container ring-1 ring-primary-container'
                            : 'bg-white border-gray-300 text-gray-800 hover:border-indigo-300'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                        <span>{c}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {variantOptions.sizes && variantOptions.sizes.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-gray-600 mb-2">
                  Size / Pack{variant.size ? `: ${variant.size}` : ''}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Select Size">
                  {variantOptions.sizes.map((s) => {
                    const selected = variant.size === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setVariantError('');
                          setVariant((v) => ({ ...v, size: selected ? undefined : s }));
                        }}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container ${
                          selected
                            ? 'bg-indigo-50 border-primary-container text-primary-container ring-1 ring-primary-container'
                            : 'bg-white border-gray-300 text-gray-800 hover:border-indigo-300'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                        <span>{s}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {variantOptions.styles && variantOptions.styles.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-gray-600 mb-2">
                  Style{variant.style ? `: ${variant.style}` : ''}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Select Style">
                  {variantOptions.styles.map((st) => {
                    const selected = variant.style === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setVariantError('');
                          setVariant((v) => ({ ...v, style: selected ? undefined : st }));
                        }}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container ${
                          selected
                            ? 'bg-indigo-50 border-primary-container text-primary-container ring-1 ring-primary-container'
                            : 'bg-white border-gray-300 text-gray-800 hover:border-indigo-300'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                        <span>{st}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {variantError && (
              <p className="text-xs font-semibold text-red-600">{variantError}</p>
            )}
          </div>
        )}

        {/* Tactile Quantity Stepper + Live Savings */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-gray-600">Quantity</span>
            <div className="inline-flex items-center rounded-2xl border border-gray-200 bg-surface-warm p-1 gap-1">
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={isDisabled || safeQty <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="h-8 w-8 rounded-xl bg-white border border-gray-200 text-navy-ink flex items-center justify-center hover:border-indigo-300 disabled:opacity-40 active:scale-95 transition"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-9 text-center text-sm font-bold text-navy-ink tabular-nums">
                {safeQty}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={isDisabled || safeQty >= Math.max(1, remainingStock)}
                onClick={() =>
                  setQuantity((q) => Math.min(Math.max(1, remainingStock), q + 1))
                }
                className="h-8 w-8 rounded-xl bg-primary-container text-white flex items-center justify-center hover:bg-primary-deep disabled:opacity-40 active:scale-95 transition"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {lineSavings > 0 && !isDisabled && (
              <span className="text-xs font-semibold text-emerald-ink bg-emerald-tint px-2.5 py-1 rounded-full tabular-nums">
                Save ₹{lineSavings.toFixed(0)}
              </span>
            )}
            {inCartQty > 0 && (
              <span className="text-xs font-semibold text-primary-container bg-indigo-50 px-2.5 py-1 rounded-full tabular-nums">
                {inCartQty} in cart
              </span>
            )}
          </div>
        </div>

        {/* Elevated Primary CTA + Inline Wishlist Control */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={isDisabled}
            className={`flex-1 h-12 px-6 rounded-2xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-container ${
              added
                ? 'bg-emerald-600 text-white shadow-md'
                : isDisabled
                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  : 'bg-primary-container text-white hover:bg-primary-deep hover:shadow-lg shadow-md'
            }`}
          >
            {added ? (
              <>
                <Check className="h-5 w-5" />
                <span>Added to Cart!</span>
              </>
            ) : (
              <>
                <ShoppingCart className="h-4 w-4" />
                <span className="tabular-nums">
                  {product.stock === 0
                    ? 'Out of Stock'
                    : remainingStock === 0
                      ? 'Max Stock in Cart'
                      : `Add to Cart · ₹${lineTotal.toFixed(2)}`}
                </span>
              </>
            )}
          </button>
          {wishlistControl}
        </div>
      </div>

      {/* Sticky Mobile Bottom Buy Bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-amber-200/90 px-4 py-3 shadow-[0_-4px_18px_rgba(15,23,42,0.08)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-lg font-extrabold text-navy-ink tabular-nums leading-none">
            ₹{lineTotal.toFixed(2)}
          </p>
          {product.mrp && product.mrp > product.price && (
            <p className="text-[11px] text-emerald-ink font-semibold mt-0.5 tabular-nums">
              Save ₹{lineSavings.toFixed(0)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleAddToCart}
          disabled={isDisabled}
          className={`flex-1 max-w-[220px] h-11 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
            added
              ? 'bg-emerald-600 text-white'
              : isDisabled
                ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                : 'bg-primary-container text-white hover:bg-primary-deep shadow-sm'
          }`}
        >
          {added ? (
            <>
              <Check className="h-4 w-4" />
              <span>Added!</span>
            </>
          ) : (
            <>
              <ShoppingCart className="h-4 w-4" />
              <span>{isDisabled ? 'Unavailable' : 'Add to Cart'}</span>
            </>
          )}
        </button>
      </div>
    </>
  );
}
