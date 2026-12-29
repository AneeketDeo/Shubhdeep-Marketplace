'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Package,
  ShoppingBag,
  LogOut,
  Settings,
  FolderTree,
  ScrollText,
  ReceiptText,
  FilePlus2,
  Menu,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';

export function AdminSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { refreshUser, showToast } = useAppAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSignOut = async () => {
    setMobileOpen(false);
    const supabase = createClient();
    await supabase.auth.signOut();
    await refreshUser();
    showToast('Signed out from Admin Panel', { type: 'info' });
    router.push('/admin/login');
    router.refresh();
  };

  const navItems = [
    { href: '/admin/products', label: 'Products', icon: Package },
    { href: '/admin/billing', label: 'Billing', icon: FilePlus2 },
    { href: '/admin/categories', label: 'Categories', icon: FolderTree },
    { href: '/admin/invoice/history', label: 'Invoice History', icon: ReceiptText },
    { href: '/admin/orders', label: 'Orders', icon: ShoppingBag },
    { href: '/admin/logs', label: 'Logs', icon: ScrollText },
    { href: '/admin/settings', label: 'Settings', icon: Settings },
  ];

  const renderLinks = (closeOnClick: boolean) => (
    <nav className="space-y-2">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => {
              if (closeOnClick) setMobileOpen(false);
            }}
            className={`flex items-center gap-3 px-4 py-3 rounded-xl transition text-sm font-medium ${
              isActive
                ? 'bg-indigo-700 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Icon className="h-5 w-5" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Mobile Top Admin Bar (< md) */}
      <div className="md:hidden bg-slate-900 text-white border-b border-slate-800">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold leading-tight">Admin Panel</h2>
            <p className="text-[11px] text-slate-400">Shubhdeep Marketplace</p>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle admin navigation"
            aria-expanded={mobileOpen}
            className="p-2 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 transition"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {mobileOpen && (
          <div className="px-4 pb-4 pt-1 border-t border-slate-800 space-y-2">
            {renderLinks(true)}
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-3 px-4 py-3 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white w-full text-sm font-medium transition"
            >
              <LogOut className="h-5 w-5" />
              Sign Out
            </button>
          </div>
        )}
      </div>

      {/* Desktop Sidebar (md+) */}
      <aside className="hidden md:flex md:flex-col w-64 bg-slate-900 text-white min-h-screen p-6 border-r border-slate-800 flex-shrink-0">
        <h2 className="text-xl font-bold mb-1">Admin Panel</h2>
        <p className="text-xs text-slate-400 mb-8">Shubhdeep Marketplace</p>
        {renderLinks(false)}
        <button
          type="button"
          onClick={handleSignOut}
          className="mt-8 flex items-center gap-3 px-4 py-3 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white w-full text-sm font-medium transition"
        >
          <LogOut className="h-5 w-5" />
          Sign Out
        </button>
      </aside>
    </>
  );
}
