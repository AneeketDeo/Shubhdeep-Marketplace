'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCartStore } from '@/lib/store/cart';
import { ShoppingCart, Package, Search, LogOut, ShieldCheck, Phone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';

export function Navbar() {
  const itemCount = useCartStore((state) => state.getItemCount());
  const [searchQuery, setSearchQuery] = useState('');
  const router = useRouter();
  const { user, isAdmin, refreshUser, showToast } = useAppAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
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
    <header className="bg-white text-gray-900 border-b border-gray-200 sticky top-0 z-50 shadow-sm">
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 md:py-0 md:h-18">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="relative h-10 w-10 rounded-lg overflow-hidden border border-indigo-100 bg-white flex-shrink-0">
              <Image
                src="/logo.jpg"
                alt="Shubhdeep Marketplace logo"
                fill
                className="object-contain p-0.5"
                priority
              />
            </div>
            <div className="leading-tight">
              <span className="text-lg md:text-xl font-bold tracking-tight text-indigo-900 group-hover:text-indigo-700 transition">
                Shubhdeep
              </span>
              <span className="block text-[11px] font-medium uppercase tracking-wider text-amber-600">
                Stationery Marketplace
              </span>
            </div>
          </Link>

          <form
            onSubmit={handleSearch}
            className="order-3 w-full md:order-2 md:flex-1 md:max-w-lg md:mx-6"
          >
            <div className="relative">
              <input
                type="text"
                placeholder="Search notebooks, pens, art supplies..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2 pl-10 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-gray-900 bg-white text-sm"
              />
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            </div>
          </form>

          <nav className="order-2 md:order-3 flex items-center gap-3 md:gap-4 text-sm font-medium">
            <Link
              href="/category/all"
              className="hidden sm:inline-block text-gray-700 hover:text-indigo-700 transition"
            >
              Shop
            </Link>
            <Link
              href="/contact"
              className="hidden lg:inline-flex items-center gap-1 text-gray-700 hover:text-indigo-700 transition"
            >
              <Phone className="h-4 w-4" />
              <span>Contact</span>
            </Link>

            {user ? (
              <>
                <Link
                  href="/orders"
                  className="inline-flex items-center gap-1.5 text-gray-700 hover:text-indigo-700 transition"
                >
                  <Package className="h-4 w-4" />
                  <span>Orders</span>
                </Link>
                {isAdmin && (
                  <Link
                    href="/admin/products"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 hover:bg-indigo-100 transition"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Admin</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1 text-gray-700 hover:text-red-600 transition"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </>
            ) : (
              <Link
                href="/auth/login"
                className="px-3 py-1.5 rounded-lg bg-indigo-900 text-white hover:bg-indigo-800 transition"
              >
                Sign In
              </Link>
            )}

            <Link
              href="/cart"
              className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-gray-800 hover:border-indigo-300 hover:text-indigo-700 transition bg-white"
            >
              <ShoppingCart className="h-4 w-4" />
              <span className="hidden sm:inline">Cart</span>
              {mounted && itemCount > 0 && (
                <span className="ml-0.5 bg-amber-600 text-white text-xs font-bold rounded-full h-5 min-w-[20px] px-1 flex items-center justify-center">
                  {itemCount}
                </span>
              )}
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}
