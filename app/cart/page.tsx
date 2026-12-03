'use client';

import { useEffect, useMemo, useState } from 'react';
import { useCartStore } from '@/lib/store/cart';
import { useAppAuth } from '@/components/Providers';
import { Product } from '@/lib/types/database';
import { PaymentBadges } from '@/components/PaymentBadges';
import { SafeProductImage } from '@/components/SafeProductImage';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Trash2,
  Plus,
  Minus,
  Lock,
  Tag,
  CheckCircle2,
  AlertCircle,
  Edit3,
  LifeBuoy,
  MessageCircle,
  Sparkles,
  ShoppingCart,
  ArrowRight,
} from 'lucide-react';
import {
  ProductVariantSelection,
  hasConfiguredVariants,
  normalizeVariantSelection,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';
import { calculateShippingCost } from '@/lib/utils/shipping';

export default function CartPage() {
  const router = useRouter();
  const { user, authLoading, priorOrderCount, shippingStatusLoading, showToast } = useAppAuth();
  const {
    items,
    promoCode,
    promoFeedback,
    removeItem,
    updateQuantity,
    updateVariant,
    applyPromoCode,
    removePromoCode,
    clearPromoFeedback,
    addItem,
    clearCart,
    getTotal,
    getDiscountAmount,
    getFinalTotal,
    getMrpTotal,
    getProductQuantity,
  } = useCartStore();

  const [mounted, setMounted] = useState(false);
  const [promoInput, setPromoInput] = useState(promoCode || '');
  const [editingVariantKey, setEditingVariantKey] = useState<string | null>(null);
  const [addons, setAddons] = useState<Product[]>([]);
  const [loadingAddons, setLoadingAddons] = useState(false);

  useEffect(() => {
    setMounted(true);
    clearPromoFeedback();
  }, [clearPromoFeedback]);

  const cartIdsKey = useMemo(
    () => Array.from(new Set(items.map((i) => i.id))).join(','),
    [items]
  );
  const cartTitlesKey = useMemo(
    () => items.map((i) => i.title).join('|'),
    [items]
  );

  useEffect(() => {
    if (!mounted || items.length === 0) {
      setAddons([]);
      return;
    }

    let cancelled = false;
    setLoadingAddons(true);
    const params = new URLSearchParams({
      exclude: cartIdsKey,
      titles: cartTitlesKey,
      limit: '4',
    });

    fetch(`/api/products/addons?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) {
          setAddons(Array.isArray(data.addons) ? data.addons : []);
        }
      })
      .catch(() => {
        if (!cancelled) setAddons([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingAddons(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mounted, items.length, cartIdsKey, cartTitlesKey]);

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
      <div className="container mx-auto px-4 py-14 text-center space-y-6">
        <div>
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

        <div className="max-w-md mx-auto bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-left">
            <LifeBuoy className="h-4 w-4 text-indigo-700 flex-shrink-0" />
            <span>Need help with bulk or custom stationery items?</span>
          </div>
          <Link
            href="/contact"
            className="text-indigo-800 font-semibold hover:underline whitespace-nowrap"
          >
            Contact Support
          </Link>
        </div>
      </div>
    );
  }

  const subtotal = getTotal();
  const mrpTotal = getMrpTotal();
  const mrpSavings = Math.max(0, mrpTotal - subtotal);
  const promoDiscount = getDiscountAmount();
  const discountedSubtotal = getFinalTotal();
  const shippingResolved = priorOrderCount !== null || !shippingStatusLoading;
  const shippingCalc = calculateShippingCost(priorOrderCount ?? 0, discountedSubtotal);
  const shippingFee = shippingCalc.shippingFee;
  const finalTotal = Math.round((discountedSubtotal + shippingFee) * 100) / 100;

  const handlePromoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promoInput.trim();
    if (!cleaned) {
      clearPromoFeedback();
      showToast('Enter a promo code to apply a discount', { type: 'info' });
      return;
    }
    const res = applyPromoCode(cleaned);
    if (res.accepted) {
      showToast(res.message, { type: 'success' });
    } else {
      showToast(res.message, { type: 'error' });
    }
  };

  const handleAddAddon = (addon: Product) => {
    if (hasConfiguredVariants(addon.variants)) {
      router.push(`/product/${addon.id}`);
      return;
    }

    const res = addItem({
      id: addon.id,
      title: addon.title,
      price: addon.price,
      mrp: addon.mrp,
      image: addon.images?.[0] || '/placeholder-product.svg',
      stock: addon.stock,
      categoryName: addon.category?.name,
    });

    if (!res.ok) {
      showToast(res.reason || 'Unable to add item', { type: 'error' });
      return;
    }

    showToast(`Added "${addon.title}" to cart`, { type: 'success' });
    router.refresh();
  };

  return (
    <div className="container mx-auto px-4 py-8 space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Shopping Cart</h1>
        <Link
          href="/category/all"
          className="text-sm font-semibold text-indigo-700 dark:text-amber-300 hover:underline"
        >
          Continue Shopping &rarr;
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Cart Items + Support Strip */}
        <div className="lg:col-span-2 space-y-4">
          {items.map((item) => {
            const rowKey = item.cartKey || item.id;
            const hasDiscount = Boolean(item.mrp && item.mrp > item.price);
            const variantOptions = sanitizeVariantOptions(item.variantOptions);
            const resolvedVariant = item.variant
              ? normalizeVariantSelection(variantOptions, item.variant)
              : undefined;
            const isEditingVariant = editingVariantKey === rowKey;
            const totalForProduct = getProductQuantity(item.id);
            const remainingForProduct = Math.max(0, item.stock - totalForProduct);

            const handleVariantChange = (
              field: keyof ProductVariantSelection,
              value: string
            ) => {
              const updated: ProductVariantSelection = {
                ...resolvedVariant,
                [field]: value,
              };
              const result = updateVariant(rowKey, updated);
              if (result.ok) {
                showToast(`Updated variant for "${item.title}"`, { type: 'info' });
              }
            };

            return (
              <div
                key={rowKey}
                className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                  <div className="flex items-start gap-3 sm:gap-4 flex-1 min-w-0">
                    <Link
                      href={`/product/${item.id}`}
                      className="relative h-20 w-20 sm:h-24 sm:w-24 bg-slate-50 border border-gray-100 rounded-xl overflow-hidden flex-shrink-0 block"
                    >
                      <SafeProductImage
                        src={item.image}
                        alt={item.title}
                        className="object-contain p-1.5"
                      />
                    </Link>

                    <div className="flex-grow min-w-0 space-y-1.5">
                      <Link
                        href={`/product/${item.id}`}
                        className="font-semibold text-base sm:text-lg text-gray-900 hover:text-indigo-800 block truncate"
                      >
                        {item.title}
                      </Link>

                      {/* Show item variations ONLY when applicable to this product */}
                      {variantOptions && resolvedVariant && (
                        <div
                          className="flex flex-wrap items-center gap-1.5 text-xs"
                          aria-label="Selected item variations"
                        >
                          {variantOptions.colors && resolvedVariant.color && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-gray-800 font-medium">
                              Color: <strong>{resolvedVariant.color}</strong>
                            </span>
                          )}
                          {variantOptions.sizes && resolvedVariant.size && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-gray-800 font-medium">
                              Size: <strong>{resolvedVariant.size}</strong>
                            </span>
                          )}
                          {variantOptions.styles && resolvedVariant.style && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-gray-800 font-medium">
                              Style: <strong>{resolvedVariant.style}</strong>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditingVariantKey(isEditingVariant ? null : rowKey)
                            }
                            className="inline-flex items-center gap-1 text-indigo-700 hover:underline font-semibold ml-1"
                          >
                            <Edit3 className="h-3 w-3" />
                            {isEditingVariant ? 'Done' : 'Change Variant'}
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-baseline gap-2">
                        <p className="text-indigo-900 font-bold">₹{item.price.toFixed(2)}</p>
                        {hasDiscount && (
                          <span className="text-xs text-gray-400 line-through">
                            ₹{item.mrp!.toFixed(2)}
                          </span>
                        )}
                        <span className="text-xs text-gray-500">
                          ({item.stock} available in stock)
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-100 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => {
                          updateQuantity(rowKey, item.quantity - 1);
                          router.refresh();
                        }}
                        className="h-9 w-9 flex items-center justify-center border border-gray-200 hover:bg-gray-100 rounded-lg text-gray-900"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-8 text-center font-medium text-gray-900 tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => {
                          if (remainingForProduct <= 0) {
                            showToast(`Only ${item.stock} available in stock`, { type: 'error' });
                            return;
                          }
                          updateQuantity(rowKey, item.quantity + 1);
                          router.refresh();
                        }}
                        disabled={remainingForProduct <= 0}
                        className="h-9 w-9 flex items-center justify-center border border-gray-200 hover:bg-gray-100 rounded-lg disabled:opacity-50 text-gray-900"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="font-bold mb-1 text-gray-900 tabular-nums">
                        ₹{(item.price * item.quantity).toFixed(2)}
                      </p>
                      <button
                        type="button"
                        aria-label="Remove item"
                        onClick={() => {
                          removeItem(rowKey);
                          showToast(`Removed "${item.title}"`, { type: 'info' });
                          router.refresh();
                        }}
                        className="text-red-600 hover:text-red-700 inline-flex items-center gap-1 text-xs font-medium py-1"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline Variant Selector directly inside cart (only applicable dimensions) */}
                {isEditingVariant && variantOptions && resolvedVariant && (
                  <div className="pt-3 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3">
                    {variantOptions.colors && variantOptions.colors.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-600 mb-1">
                          Color
                        </label>
                        <select
                          value={resolvedVariant.color || variantOptions.colors[0]}
                          onChange={(e) => handleVariantChange('color', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg bg-white text-gray-900"
                        >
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
                          value={resolvedVariant.size || variantOptions.sizes[0]}
                          onChange={(e) => handleVariantChange('size', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg bg-white text-gray-900"
                        >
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
                          value={resolvedVariant.style || variantOptions.styles[0]}
                          onChange={(e) => handleVariantChange('style', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg bg-white text-gray-900"
                        >
                          {variantOptions.styles.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Support Link Strip */}
          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-indigo-50 text-indigo-800 flex-shrink-0">
                <LifeBuoy className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-sm text-gray-900">
                  Need help with items in your cart or custom bulk quantities?
                </p>
                <p className="text-xs text-gray-600">
                  Talk to our stationery team on Call (9922914315 / 9822438092) or message us for
                  variant clarification before ordering.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/contact"
                className="px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-900 text-xs font-semibold hover:bg-indigo-100 transition"
              >
                Contact Support
              </Link>
              <a
                href="https://wa.me/919822438092"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition inline-flex items-center gap-1.5"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp Help
              </a>
            </div>
          </div>
        </div>

        {/* Order Summary + Promo Code + Checkout + Accepted Payment Methods */}
        <div className="lg:col-span-1">
          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-6 lg:sticky lg:top-24 shadow-sm space-y-5">
            <h2 className="text-xl font-bold text-gray-900">Order Summary</h2>

            {/* Promo / Discount Code */}
            <div className="space-y-2 pb-4 border-b border-gray-200">
              <label
                htmlFor="cart-promo-code"
                className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-700"
              >
                <Tag className="h-3.5 w-3.5 text-indigo-700" />
                Promo or Discount Code
              </label>
              <form onSubmit={handlePromoSubmit} className="flex gap-2">
                <input
                  id="cart-promo-code"
                  type="text"
                  value={promoInput}
                  onChange={(e) => {
                    setPromoInput(e.target.value.toUpperCase());
                    if (promoFeedback?.status === 'rejected') {
                      clearPromoFeedback();
                    }
                  }}
                  placeholder="Enter promo code"
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900 uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 transition"
                >
                  Apply
                </button>
              </form>

              {promoFeedback && (
                <div
                  role="status"
                  className={`rounded-xl px-3 py-2 text-xs flex items-start justify-between gap-2 ${
                    promoFeedback.status === 'accepted'
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border border-red-200 text-red-800'
                  }`}
                >
                  <span className="flex items-start gap-1.5">
                    {promoFeedback.status === 'accepted' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5" />
                    )}
                    <span>{promoFeedback.message}</span>
                  </span>
                  {promoFeedback.status === 'accepted' && promoCode && (
                    <button
                      type="button"
                      onClick={() => {
                        removePromoCode();
                        setPromoInput('');
                      }}
                      className="text-red-700 font-semibold hover:underline flex-shrink-0"
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2.5 text-sm">
              {mrpSavings > 0 && (
                <>
                  <div className="flex justify-between text-gray-600">
                    <span>Total MRP</span>
                    <span>₹{mrpTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>MRP Discount Savings</span>
                    <span>- ₹{mrpSavings.toFixed(2)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-gray-900">
                <span>Subtotal</span>
                <span>₹{subtotal.toFixed(2)}</span>
              </div>
              {promoDiscount > 0 && promoCode && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Promo ({promoCode})</span>
                  <span>- ₹{promoDiscount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-900">
                <span>Shipping</span>
                {!shippingResolved ? (
                  <span className="text-gray-500 text-xs font-medium">Calculating...</span>
                ) : shippingFee === 0 ? (
                  <span className="text-emerald-700 font-medium">
                    {shippingCalc.isFirstOrderFree ? 'Free (First Order)' : 'Free (Order ₹500+)'}
                  </span>
                ) : (
                  <span className="font-semibold text-gray-900">
                    ₹{shippingFee.toFixed(2)}
                  </span>
                )}
              </div>
              {shippingResolved &&
                !shippingCalc.isFreeShipping &&
                shippingCalc.amountRemainingForFreeShipping > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                    Add <strong>₹{shippingCalc.amountRemainingForFreeShipping.toFixed(0)}</strong>{' '}
                    more to unlock <strong>FREE shipping</strong> (orders ₹500+).
                  </div>
                )}
              <div className="border-t pt-3 flex justify-between font-bold text-lg text-gray-900">
                <span>Total</span>
                <span className="text-indigo-900">₹{finalTotal.toFixed(2)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Link
                href="/checkout"
                className="w-full bg-indigo-900 text-white text-center py-3.5 px-4 rounded-xl font-semibold hover:bg-indigo-800 transition flex items-center justify-center gap-2 shadow-sm"
              >
                <Lock className="h-4 w-4" />
                <span>Proceed to Checkout (₹{finalTotal.toFixed(2)})</span>
                <ArrowRight className="h-4 w-4" />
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

            <PaymentBadges />
          </div>
        </div>
      </div>

      {/* Suggested Add-Ons */}
      {(loadingAddons || addons.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-600" />
            <h2 className="text-2xl font-bold">Suggested Add-Ons for Your Cart</h2>
          </div>

          {loadingAddons ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Finding complementary stationery items...
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {addons.map((addon) => {
                const requiresOptions = hasConfiguredVariants(addon.variants);
                return (
                  <div
                    key={addon.id}
                    className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3"
                  >
                    <Link href={`/product/${addon.id}`} className="block space-y-2.5">
                      <div className="relative h-36 w-full bg-slate-50 rounded-xl overflow-hidden border border-gray-100">
                        <SafeProductImage
                          src={addon.images?.[0]}
                          alt={addon.title}
                          className="object-contain p-2"
                        />
                      </div>
                      <div>
                        <p className="font-semibold text-sm text-gray-900 line-clamp-2 hover:text-indigo-800">
                          {addon.title}
                        </p>
                        {requiresOptions && (
                          <p className="text-[11px] text-indigo-700 font-medium mt-0.5">
                            Multiple variants available
                          </p>
                        )}
                      </div>
                    </Link>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-bold text-indigo-900">
                          ₹{Number(addon.price).toFixed(2)}
                        </span>
                        {addon.mrp && addon.mrp > addon.price && (
                          <span className="text-xs text-gray-400 line-through">
                            ₹{Number(addon.mrp).toFixed(2)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddAddon(addon)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 transition inline-flex items-center gap-1"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" />
                        {requiresOptions ? 'Options' : 'Add'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
