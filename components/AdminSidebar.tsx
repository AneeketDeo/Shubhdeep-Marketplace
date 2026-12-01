'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Package,
  ShoppingBag,
  LogOut,
  Settings,
  FolderTree,
  ScrollText,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';

export function AdminSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { refreshUser, showToast } = useAppAuth();

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    await refreshUser();
    showToast('Signed out from Admin Panel', { type: 'info' });
    router.push('/admin/login');
    router.refresh();
  };

  const navItems = [
    { href: '/admin/products', label: 'Products', icon: Package },
    { href: '/admin/categories', label: 'Categories', icon: FolderTree },
    { href: '/admin/orders', label: 'Orders', icon: ShoppingBag },
    { href: '/admin/logs', label: 'Logs', icon: ScrollText },
    { href: '/admin/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <aside className="w-64 bg-slate-900 text-white min-h-screen p-6 border-r border-slate-800 flex-shrink-0">
      <h2 className="text-xl font-bold mb-1">Admin Panel</h2>
      <p className="text-xs text-slate-400 mb-8">Shubhdeep Marketplace</p>
      <nav className="space-y-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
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
      <button
        type="button"
        onClick={handleSignOut}
        className="mt-8 flex items-center gap-3 px-4 py-3 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white w-full text-sm font-medium transition"
      >
        <LogOut className="h-5 w-5" />
        Sign Out
      </button>
    </aside>
  );
}
