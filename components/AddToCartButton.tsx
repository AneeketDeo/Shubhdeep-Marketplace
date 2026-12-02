'use client';

import { Product } from '@/lib/types/database';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { ShoppingCart, Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ProductVariantSelection,
  formatVariantLabel,
  getMissingVariantDimensions,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';

type AddToCartButtonProps = {
  product: Product;
};

export function AddToCartButton({ product }: AddToCartButtonProps) {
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

  return (
    <div className="space-y-4">
      {/* Variant Selectors (shown ONLY when product explicitly has variants configured) */}
      {variantOptions && (
        <div className="space-y-2 bg-slate-50 border border-gray-200 rounded-xl p-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {variantOptions.colors && variantOptions.colors.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-600 mb-1">
                  Color
                </label>
                <select
                  aria-label="Select Color"
                  value={variant.color || ''}
                  onChange={(e) => {
                    setVariantError('');
                    setVariant((v) => ({ ...v, color: e.target.value || undefined }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg bg-white text-gray-900"
                >
                  <option value="">Choose color...</option>
                  {variantOptions.colors.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {variantOptions.sizes && variantOptions.sizes.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-600 mb-1">
                  Size / Pack
                </label>
                <select
                  aria-label="Select Size"
                  value={variant.size || ''}
                  onChange={(e) => {
                    setVariantError('');
                    setVariant((v) => ({ ...v, size: e.target.value || undefined }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg bg-white text-gray-900"
                >
                  <option value="">Choose size / pack...</option>
                  {variantOptions.sizes.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {variantOptions.styles && variantOptions.styles.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-600 mb-1">
                  Style / Type
                </label>
                <select
                  aria-label="Select Style"
                  value={variant.style || ''}
                  onChange={(e) => {
                    setVariantError('');
                    setVariant((v) => ({ ...v, style: e.target.value || undefined }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg bg-white text-gray-900"
                >
                  <option value="">Choose style...</option>
                  {variantOptions.styles.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {variantError && (
            <p className="text-xs font-semibold text-red-600">{variantError}</p>
          )}
        </div>
      )}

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
                : 'Add to Cart'}
            </span>
          </>
        )}
      </button>
    </div>
  );
}
