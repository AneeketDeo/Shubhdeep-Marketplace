'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCartStore } from '@/lib/store/cart';
import { useWishlistStore } from '@/lib/store/wishlist';
import {
  ShoppingBag,
  Package,
  Search,
  LogOut,
  ShieldCheck,
  Loader2,
  CreditCard,
  Heart,
  Sparkles,
  RotateCcw,
  Phone,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Category, Product } from '@/lib/types/database';

const searchCache = new Map<string, Product[]>();

type NavbarProps = {
  categories?: Category[];
};

export function Navbar({ categories = [] }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const itemCount = useCartStore((state) => state.getItemCount());
  const cartTotal = useCartStore((state) => state.getFinalTotal());
  const wishlistCount = useWishlistStore((state) => state.items.length);

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchBoxRef = useRef<HTMLFormElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { user, isAdmin, refreshUser, showToast } = useAppAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Sync category dropdown when browsing a category page
  useEffect(() => {
    if (pathname?.startsWith('/category/')) {
      const catId = pathname.replace('/category/', '').split('/')[0] || 'all';
      if (catId === 'all' || categories.some((c) => c.id === catId)) {
        setSelectedCategory(catId);
      }
    } else if (pathname === '/') {
      setSelectedCategory('all');
    }
  }, [pathname, categories]);

  // Global Cmd/Ctrl + K focus shortcut matching Stitch Academic Marketplace bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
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
    const targetCategory = selectedCategory || 'all';
    if (q) {
      router.push(`/category/${targetCategory}?search=${encodeURIComponent(q)}`);
    } else {
      router.push(`/category/${targetCategory}`);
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

  const navCategories = categories.slice(0, 6);

  return (
    <header className="sticky top-0 z-50 w-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-gray-900 dark:text-slate-100 border-b border-gray-200 dark:border-slate-800 shadow-[0_1px_8px_rgba(0,0,0,0.04)] transition-colors">
      {/* Main Row: Brand + Stitch Omni-Search + Utility Cluster */}
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 md:py-3.5">
          {/* Brand Logo */}
          <Link href="/" className="flex items-center gap-2.5 group shrink-0">
            <div className="relative h-11 w-11 rounded-xl overflow-hidden border border-indigo-200 dark:border-slate-700 bg-black flex-shrink-0 shadow-sm">
              <Image
                src="/logo.jpg"
                alt="Shubhdeep Marketplace logo"
                fill
                className="object-contain p-0.5"
                priority
              />
            </div>
            <div className="leading-tight">
              <span className="text-lg md:text-xl font-extrabold tracking-tight text-primary-deep dark:text-white group-hover:text-primary-container dark:group-hover:text-amber-300 transition block">
                Shubhdeep
              </span>
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-amber-ink dark:text-amber-400">
                Academic &amp; Stationery
              </span>
            </div>
          </Link>

          {/* Stitch Integrated Omni-Search Bar */}
          <form
            ref={searchBoxRef}
            onSubmit={handleSearch}
            className="order-3 w-full md:order-2 md:flex-1 md:max-w-2xl md:mx-4 relative"
          >
            <div className="flex items-center bg-[#f2f3ff] dark:bg-slate-800 border border-indigo-100 dark:border-slate-700 rounded-xl p-1 shadow-inner focus-within:ring-2 focus-within:ring-indigo-500">
              <select
                aria-label="Search category scope"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="hidden lg:block bg-white/80 dark:bg-slate-900 text-xs font-medium text-gray-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg border-r border-indigo-200/70 dark:border-slate-700 focus:outline-none cursor-pointer max-w-[165px]"
              >
                <option value="all">All Stationery</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center flex-1 px-2.5 relative">
                <Search className="h-4 w-4 text-gray-400 mr-2 flex-shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search notebooks, pens, art supplies, kits..."
                  aria-label="Search products"
                  value={searchQuery}
                  onFocus={() => searchQuery.trim() && setShowDropdown(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setShowDropdown(false);
                  }}
                  className="w-full !bg-transparent text-sm text-gray-900 dark:text-slate-100 placeholder:text-gray-500 dark:placeholder:text-slate-400 focus:outline-none py-1.5"
                />
                {searching ? (
                  <Loader2 className="h-4 w-4 text-indigo-600 animate-spin ml-2 flex-shrink-0" />
                ) : (
                  <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-gray-500 bg-white dark:bg-slate-900 dark:text-slate-400 rounded border border-gray-200 dark:border-slate-700 ml-2">
                    ⌘K
                  </kbd>
                )}
              </div>

              <button
                type="submit"
                className="bg-primary-deep hover:bg-primary-container text-white text-xs sm:text-sm font-semibold px-3.5 py-1.5 rounded-lg transition shrink-0"
              >
                Search
              </button>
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

          {/* Right Action Cluster */}
          <div className="order-2 md:order-3 flex items-center gap-2 sm:gap-2.5 text-sm font-medium shrink-0">
            {user && (
              <>
                <Link
                  href="/orders"
                  aria-label="Track orders"
                  className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-gray-700 dark:text-slate-200 hover:text-primary-deep dark:hover:text-amber-300 transition"
                >
                  <Package className="h-4 w-4" />
                  <span className="hidden xl:inline text-xs font-semibold">Orders</span>
                </Link>
                <Link
                  href="/billing"
                  aria-label="Billing and plans"
                  className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-gray-700 dark:text-slate-200 hover:text-primary-deep dark:hover:text-amber-300 transition"
                >
                  <CreditCard className="h-4 w-4" />
                  <span className="hidden xl:inline text-xs font-semibold">Billing</span>
                </Link>
                {isAdmin && (
                  <Link
                    href="/admin/products"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900 text-xs font-semibold transition"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span className="hidden sm:inline">Admin</span>
                  </Link>
                )}
              </>
            )}

            {/* Wishlist Pill */}
            <Link
              href="/wishlist"
              aria-label="Wishlist"
              className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 text-gray-800 dark:text-slate-100 hover:border-rose-300 dark:hover:border-slate-600 hover:text-rose-600 transition bg-white dark:bg-slate-800"
            >
              <Heart
                className={`h-4 w-4 ${
                  mounted && wishlistCount > 0 ? 'fill-rose-500 text-rose-500' : ''
                }`}
              />
              <span className="hidden xl:inline text-xs font-semibold">Wishlist</span>
              {mounted && wishlistCount > 0 && (
                <span className="bg-amber-tint text-amber-ink border border-amber-300 text-[11px] font-bold rounded-full h-5 min-w-[20px] px-1.5 flex items-center justify-center tabular-nums">
                  {wishlistCount}
                </span>
              )}
            </Link>

            {/* Stitch Tinted Cart Summary Pill */}
            <Link
              href="/cart"
              aria-label={
                mounted && itemCount > 0
                  ? `Shopping cart with ${itemCount} item${itemCount === 1 ? '' : 's'}`
                  : 'Shopping cart'
              }
              className="relative inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#eaedff] dark:bg-slate-800 hover:bg-[#e2e7ff] dark:hover:bg-slate-700 text-primary-deep dark:text-white border border-indigo-200/70 dark:border-slate-700 transition"
            >
              <ShoppingBag className="h-4 w-4 flex-shrink-0" />
              <div className="hidden sm:flex flex-col text-left leading-tight">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-600 dark:text-slate-300">
                  Cart ({mounted ? itemCount : 0})
                </span>
                <span className="text-xs font-bold text-primary-deep dark:text-amber-300 tabular-nums">
                  ₹{mounted ? cartTotal.toFixed(0) : '0'}
                </span>
              </div>
              {mounted && itemCount > 0 && (
                <span className="sm:hidden bg-amber-600 text-white text-[11px] font-bold rounded-full h-5 min-w-[20px] px-1 flex items-center justify-center tabular-nums">
                  {itemCount}
                </span>
              )}
            </Link>

            {/* Auth Sign In / Out Divider */}
            <div className="pl-1.5 border-l border-gray-200 dark:border-slate-700 flex items-center gap-1.5">
              {user ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-gray-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50/60 dark:hover:bg-slate-800 transition"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              ) : (
                <Link
                  href="/auth/login"
                  className="px-3 py-1.5 rounded-xl bg-primary-deep dark:bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-primary-container dark:hover:bg-indigo-500 transition whitespace-nowrap"
                >
                  Sign In
                </Link>
              )}

              <ThemeToggle />
            </div>
          </div>
        </div>
      </div>

      {/* Stitch Secondary Category & Pathway Ribbon */}
      <nav
        aria-label="Primary categories"
        className="w-full bg-white/95 dark:bg-slate-900/95 border-t border-gray-100 dark:border-slate-800 overflow-x-auto"
      >
        <div className="container mx-auto px-4 py-2 flex items-center justify-between gap-2 text-nowrap text-xs sm:text-sm">
          <div className="flex items-center gap-1.5">
            <Link
              href="/category/all"
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                pathname === '/category/all'
                  ? 'bg-primary-deep text-white shadow-sm'
                  : 'text-gray-700 dark:text-slate-200 hover:bg-[#e2e7ff] dark:hover:bg-slate-800 hover:text-primary-deep'
              }`}
            >
              All Stationery
            </Link>

            {navCategories.map((cat) => {
              const isActive = pathname === `/category/${cat.id}`;
              return (
                <Link
                  key={cat.id}
                  href={`/category/${cat.id}`}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                    isActive
                      ? 'bg-primary-deep text-white font-semibold shadow-sm'
                      : 'text-gray-700 dark:text-slate-200 hover:bg-[#e2e7ff] dark:hover:bg-slate-800 hover:text-primary-deep'
                  }`}
                >
                  {cat.name}
                </Link>
              );
            })}
          </div>

          <div className="hidden md:flex items-center gap-1.5 pl-3 border-l border-gray-200 dark:border-slate-800">
            <Link
              href="/#bundles"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium text-amber-ink dark:text-amber-300 bg-amber-tint/70 dark:bg-amber-950/40 hover:bg-amber-tint transition"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Value Kits</span>
            </Link>
            <Link
              href="/refund-policy"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium text-gray-700 dark:text-slate-200 hover:bg-[#e2e7ff] dark:hover:bg-slate-800 hover:text-primary-deep transition"
            >
              <RotateCcw className="h-3.5 w-3.5 text-emerald-600" />
              <span>7-Day Policy</span>
            </Link>
            <Link
              href="/contact"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium text-gray-700 dark:text-slate-200 hover:bg-[#e2e7ff] dark:hover:bg-slate-800 hover:text-primary-deep transition"
            >
              <Phone className="h-3.5 w-3.5 text-primary-container dark:text-indigo-300" />
              <span>Contact</span>
            </Link>
          </div>
        </div>
      </nav>
    </header>
  );
}
