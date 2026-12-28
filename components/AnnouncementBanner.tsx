'use client';

import Link from 'next/link';
import { Truck, ShieldCheck, Sparkles } from 'lucide-react';
import { useAppAuth } from '@/components/Providers';

export function AnnouncementBanner() {
  const { user, priorOrderCount } = useAppAuth();

  return (
    <div className="w-full bg-gradient-to-r from-[#1a146b] via-[#312e81] to-[#1e1b4b] text-white border-b border-indigo-800/80 text-xs">
      <div className="container mx-auto px-4 py-1.5 flex items-center justify-center sm:justify-between gap-3">
        <div className="flex items-center gap-2 font-medium">
          <Truck className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span className="text-indigo-50">
            {user && priorOrderCount === 0 ? (
              <>
                <strong className="text-amber-300">1st order ships FREE</strong> &middot; Free over ₹500
              </>
            ) : (
              <>
                <strong className="text-amber-300">Free shipping</strong> on 1st order &amp; ₹500+
              </>
            )}
          </span>
        </div>

        <div className="hidden md:flex items-center gap-4 text-[11px] font-medium text-indigo-100">
          <Link
            href="/#bundles"
            title="Study Kits & Value Bundles"
            className="inline-flex items-center gap-1 hover:text-amber-300 transition"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span>Kits</span>
          </Link>
          <Link
            href="/refund-policy"
            title="7-Day Replacement Guarantee"
            className="inline-flex items-center gap-1 hover:text-amber-300 transition"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
            <span>7-Day Swap</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
