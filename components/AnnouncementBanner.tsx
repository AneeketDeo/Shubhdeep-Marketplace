'use client';

import Link from 'next/link';
import { Truck, ShieldCheck, Sparkles } from 'lucide-react';
import { useAppAuth } from '@/components/Providers';

export function AnnouncementBanner() {
  const { user, priorOrderCount } = useAppAuth();

  return (
    <div className="w-full bg-gradient-to-r from-[#1a146b] via-[#312e81] to-[#1e1b4b] text-white border-b border-indigo-800/80 text-xs">
      <div className="container mx-auto px-4 py-2 flex flex-wrap items-center justify-center sm:justify-between gap-2">
        <div className="flex items-center gap-2 text-center sm:text-left font-medium">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-300/40 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-200">
            <Truck className="h-3 w-3" />
            Delivery Offer
          </span>
          <p className="text-indigo-50">
            {user && priorOrderCount === 0 ? (
              <>
                <strong className="text-amber-300">Welcome! Your first order ships FREE</strong>{' '}
                (and free shipping on orders above ₹500 afterward).
              </>
            ) : (
              <>
                <strong className="text-amber-300">FREE Shipping</strong> on your first order, and
                on all orders above <strong className="text-white">₹500</strong> afterward!
              </>
            )}
          </p>
        </div>

        <div className="hidden md:flex items-center gap-4 text-[11px] font-medium text-indigo-100">
          <Link
            href="/#bundles"
            className="inline-flex items-center gap-1 hover:text-amber-300 transition"
          >
            <Sparkles className="h-3 w-3 text-amber-300" />
            <span>Value Bundles</span>
          </Link>
          <span className="text-indigo-500">|</span>
          <Link
            href="/refund-policy"
            className="inline-flex items-center gap-1 hover:text-amber-300 transition"
          >
            <ShieldCheck className="h-3 w-3 text-emerald-300" />
            <span>7-Day Replacement Guarantee</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
