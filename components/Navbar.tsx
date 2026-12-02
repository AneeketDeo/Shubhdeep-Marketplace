'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCartStore } from '@/lib/store/cart';
import { useWishlistStore } from '@/lib/store/wishlist';
import {
  ShoppingCart,
  Package,
  Search,
  LogOut,
  ShieldCheck,
  Phone,
  Loader2,
  CreditCard,
  Heart,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Product } from '@/lib/types/database';

const searchCache = new Map<string, Product[]>();

export function Navbar() {
  const itemCount = useCartStore((state) => state.getItemCount());
  const wishlistCount = useWishlistStore((state) => state.items.length);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchBoxRef = useRef<HTMLFormElement>(null);

  const router = useRouter();
  const { user, isAdmin, refreshUser, showToast } = useAppAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached) {
      setSuggestions(cached);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/products/search?q=${encodeURIComponent(trimmed)}&limit=6`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = await res.json();
        const items: Product[] = Array.isArray(data.results) ? data.results : [];
        searchCache.set(cacheKey, items);
        setSuggestions(items);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setSearching(false);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setShowDropdown(false);
    const q = searchQuery.trim();
    if (q) {
      router.push(`/category/all?search=${encodeURIComponent(q)}`);
    } else {
      router.push('/category/all');
    }
  };

  const handleSignOut = async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      await refreshUser();
      showToast('Signed out successfully', { type: 'info' });
      router.push('/');
      router.refresh();
    } catch {
      showToast('Failed to sign out', { type: 'error' });
    }
  };

  return (
    <header className="bg-white dark:bg-slate-900 text-gray-900 dark:text-slate-100 border-b border-gray-200 dark:border-slate-800 sticky top-0 z-50 shadow-sm transition-colors">
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 md:py-0 md:h-18">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="relative h-12 w-12 rounded-xl overflow-hidden border border-indigo-200 dark:border-slate-700 bg-black flex-shrink-0 shadow-sm">
              <Image
                src="/logo.jpg"
                alt="Shubhdeep Marketplace logo"
                fill
                className="object-contain p-0.5"
                priority
              />
            </div>
            <div className="leading-tight">
              <span className="text-lg md:text-xl font-bold tracking-tight text-indigo-900 dark:text-white group-hover:text-indigo-700 dark:group-hover:text-amber-300 transition">
                Shubhdeep
              </span>
              <span className="block text-[11px] font-medium uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Stationery Marketplace
              </span>
            </div>
          </Link>

          <form
            ref={searchBoxRef}
            onSubmit={handleSearch}
            className="order-3 w-full md:order-2 md:flex-1 md:max-w-lg md:mx-6 relative"
          >
            <div className="relative">
              <input
                type="text"
                placeholder="Search notebooks, pens, art supplies..."
                value={searchQuery}
                onFocus={() => searchQuery.trim() && setShowDropdown(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowDropdown(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setShowDropdown(false);
                }}
                className="w-full px-4 py-2 pl-10 pr-8 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-gray-900 bg-white text-sm"
              />
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
              {searching && (
                <Loader2 className="absolute right-3 top-2.5 h-4 w-4 text-indigo-600 animate-spin" />
              )}
            </div>

            {showDropdown && searchQuery.trim() && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white text-gray-900 border border-gray-200 rounded-2xl shadow-xl overflow-hidden z-50">
                {suggestions.length === 0 && !searching ? (
                  <div className="px-4 py-3 text-sm text-gray-600">
                    No instant matches for &ldquo;{searchQuery.trim()}&rdquo;
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
                    {suggestions.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={`/product/${item.id}`}
                          onClick={() => setShowDropdown(false)}
                          className="flex items-center gap-3 px-4 py-2.5 hover:bg-indigo-50 transition"
                        >
                          <div className="relative h-10 w-10 rounded-lg overflow-hidden bg-slate-50 border border-gray-100 flex-shrink-0">
                            <Image
                              src={item.images?.[0] || '/placeholder-product.svg'}
                              alt={item.title}
                              fill
                              unoptimized
                              className="object-contain p-0.5"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-900 truncate">
                              {item.title}
                            </p>
                            {item.category?.name && (
                              <p className="text-xs text-gray-500 truncate">
                                {item.category.name}
                              </p>
                            )}
                          </div>
                          <div className="text-right flex-shrink-0">
                            <span className="text-sm font-bold text-indigo-900 block">
                              ₹{Number(item.price).toFixed(2)}
                            </span>
                            {item.stock <= 0 && (
                              <span className="text-[10px] font-semibold text-red-600">
                                Out of stock
                              </span>
                            )}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="submit"
                  className="w-full px-4 py-2 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-indigo-700 text-left border-t border-gray-100"
                >
                  View all results for &ldquo;{searchQuery.trim()}&rdquo; &rarr;
                </button>
              </div>
            )}
          </form>

          <nav className="order-2 md:order-3 flex items-center gap-2.5 md:gap-3.5 text-sm font-medium">
            <Link
              href="/category/all"
              className="hidden sm:inline-block text-gray-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-amber-300 transition"
            >
              Shop
            </Link>
            <Link
              href="/contact"
              className="hidden lg:inline-flex items-center gap-1 text-gray-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-amber-300 transition"
            >
              <Phone className="h-4 w-4" />
              <span>Contact</span>
            </Link>

            {user ? (
              <>
                <Link
                  href="/orders"
                  className="inline-flex items-center gap-1.5 text-gray-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-amber-300 transition"
                >
                  <Package className="h-4 w-4" />
                  <span>Orders</span>
                </Link>
                <Link
                  href="/billing"
                  className="inline-flex items-center gap-1.5 text-gray-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-amber-300 transition"
                >
                  <CreditCard className="h-4 w-4" />
                  <span className="hidden md:inline">Billing</span>
                </Link>
                {isAdmin && (
                  <Link
                    href="/admin/products"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900 transition"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Admin</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1 text-gray-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 transition"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </>
            ) : (
              <Link
                href="/auth/login"
                className="px-3 py-1.5 rounded-lg bg-indigo-900 dark:bg-indigo-600 text-white hover:bg-indigo-800 dark:hover:bg-indigo-500 transition"
              >
                Sign In
              </Link>
            )}

            <Link
              href="/wishlist"
              aria-label="Wishlist"
              className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-800 dark:text-slate-100 hover:border-rose-300 dark:hover:border-slate-600 hover:text-rose-600 transition bg-white dark:bg-slate-800"
            >
              <Heart
                className={`h-4 w-4 ${
                  mounted && wishlistCount > 0 ? 'fill-rose-500 text-rose-500' : ''
                }`}
              />
              <span className="hidden lg:inline">Wishlist</span>
              {mounted && wishlistCount > 0 && (
                <span className="bg-rose-600 text-white text-xs font-bold rounded-full h-5 min-w-[20px] px-1 flex items-center justify-center">
                  {wishlistCount}
                </span>
              )}
            </Link>

            <Link
              href="/cart"
              aria-label={
                mounted && itemCount > 0
                  ? `Shopping cart with ${itemCount} item${itemCount === 1 ? '' : 's'}`
                  : 'Shopping cart'
              }
              className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-800 dark:text-slate-100 hover:border-indigo-300 dark:hover:border-slate-600 hover:text-indigo-700 transition bg-white dark:bg-slate-800"
            >
              <ShoppingCart className="h-4 w-4" />
              <span className="hidden sm:inline">Cart</span>
              {mounted && itemCount > 0 && (
                <span className="ml-0.5 bg-amber-600 text-white text-xs font-bold rounded-full h-5 min-w-[20px] px-1 flex items-center justify-center">
                  {itemCount}
                </span>
              )}
            </Link>

            <ThemeToggle />
          </nav>
        </div>
      </div>
    </header>
  );
}
