import Link from 'next/link';
import Image from 'next/image';
import type { Metadata } from 'next';
import {
  Home,
  PhoneCall,
  ShoppingBag,
  Heart,
  Package,
  Compass,
} from 'lucide-react';
import { NotFoundSearch } from '@/components/NotFoundSearch';

export const metadata: Metadata = {
  title: '404: Page Not Found | Shubhdeep Marketplace',
  description:
    'The page you are looking for could not be found. Search Shubhdeep Marketplace or return to our homepage and stationery categories.',
};

export default function NotFoundPage() {
  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12 bg-surface-canvas dark:bg-slate-950">
      <div
        className="w-full max-w-4xl bg-surface-warm border border-amber-200 rounded-3xl p-6 sm:p-10 md:p-12 shadow-card relative overflow-hidden"
        style={{
          backgroundImage:
            'radial-gradient(rgba(49, 46, 129, 0.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(254, 243, 199, 0.28) 1px, transparent 1px)',
          backgroundSize: '24px 24px, 100% 32px',
        }}
      >
        {/* Decorative Stationery Corner Accent */}
        <div
          aria-hidden="true"
          className="absolute -top-12 -right-12 h-40 w-40 rounded-full bg-indigo-100/70 blur-2xl pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-12 -left-12 h-40 w-40 rounded-full bg-amber-200/50 blur-2xl pointer-events-none"
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Content Column */}
          <div className="lg:col-span-7 space-y-6 text-center lg:text-left">
            {/* Brand Logo */}
            <Link
              href="/"
              className="inline-flex items-center gap-3 group focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded-2xl p-1 -m-1"
            >
              <div className="relative h-12 w-12 rounded-xl overflow-hidden bg-black border border-indigo-200 shadow-sm flex-shrink-0">
                <Image
                  src="/logo.jpg"
                  alt="Shubhdeep Marketplace Logo"
                  fill
                  className="object-contain p-0.5"
                />
              </div>
              <div className="text-left leading-tight">
                <span className="text-lg font-extrabold text-navy-ink group-hover:text-primary-container transition block">
                  Shubhdeep Marketplace
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-ink">
                  Stationery &amp; Academic Store
                </span>
              </div>
            </Link>

            {/* Clear 404 Title & Friendly Explanation */}
            <div className="space-y-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-tint border border-amber-300 text-xs font-bold uppercase tracking-wider text-amber-ink">
                <Compass className="h-3.5 w-3.5 text-amber-700" />
                Error 404 | Missing Page
              </span>
              <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-[-0.025em] text-navy-ink">
                404: Page Not Found
              </h1>
              <p className="text-gray-700 text-sm sm:text-base leading-relaxed max-w-xl mx-auto lg:mx-0">
                This page seems to have slipped out of our binder. The URL may have a typo, or
                the stationery item or page you requested has been moved or removed.
              </p>
            </div>

            {/* Interactive Search Bar */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-600">
                Looking for something specific?
              </p>
              <NotFoundSearch />
            </div>

            {/* Primary Navigation Links */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
              <Link
                href="/"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-primary-container text-white text-sm font-semibold hover:bg-primary-deep transition shadow-sm"
              >
                <Home className="h-4 w-4" />
                <span>Return to Homepage</span>
              </Link>
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white text-primary-container border border-indigo-200 text-sm font-semibold hover:bg-indigo-50 transition"
              >
                <PhoneCall className="h-4 w-4" />
                <span>Contact Support</span>
              </Link>
            </div>

            {/* Helpful Pathway Pills */}
            <div className="pt-4 border-t border-amber-200/80 flex flex-wrap items-center justify-center lg:justify-start gap-2 text-xs font-semibold">
              <span className="text-gray-500 mr-1">Popular pages:</span>
              <Link
                href="/category/all"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-gray-200 text-navy-ink hover:border-indigo-300 hover:text-primary-container transition"
              >
                <ShoppingBag className="h-3.5 w-3.5 text-indigo-700" />
                All Products
              </Link>
              <Link
                href="/wishlist"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-gray-200 text-navy-ink hover:border-rose-300 hover:text-rose-600 transition"
              >
                <Heart className="h-3.5 w-3.5 text-rose-500" />
                Wishlist
              </Link>
              <Link
                href="/orders"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-gray-200 text-navy-ink hover:border-indigo-300 hover:text-primary-container transition"
              >
                <Package className="h-3.5 w-3.5 text-amber-600" />
                My Orders
              </Link>
            </div>
          </div>

          {/* Right Bespoke Stationery SVG Illustration */}
          <div className="lg:col-span-5 flex items-center justify-center">
            <div className="w-full max-w-xs sm:max-w-sm bg-white border border-amber-200 rounded-2xl p-6 shadow-sm">
              <svg
                viewBox="0 0 320 280"
                className="w-full h-auto"
                role="img"
                aria-label="Illustration of an open ruled stationery notebook showing 404 with a fountain pen and ruler"
              >
                {/* Soft Desk Backdrop */}
                <circle cx="160" cy="140" r="115" fill="#f2f3ff" />
                <circle cx="245" cy="70" r="24" fill="#fef3c7" />
                <circle cx="72" cy="215" r="18" fill="#ecfdf5" />

                {/* Ruler Accent */}
                <g transform="rotate(-14 95 190)">
                  <rect
                    x="42"
                    y="175"
                    width="155"
                    height="28"
                    rx="6"
                    fill="#fe932c"
                    stroke="#78350f"
                    strokeWidth="2.5"
                  />
                  <line x1="60" y1="175" x2="60" y2="185" stroke="#78350f" strokeWidth="2" />
                  <line x1="80" y1="175" x2="80" y2="188" stroke="#78350f" strokeWidth="2" />
                  <line x1="100" y1="175" x2="100" y2="185" stroke="#78350f" strokeWidth="2" />
                  <line x1="120" y1="175" x2="120" y2="188" stroke="#78350f" strokeWidth="2" />
                  <line x1="140" y1="175" x2="140" y2="185" stroke="#78350f" strokeWidth="2" />
                  <line x1="160" y1="175" x2="160" y2="188" stroke="#78350f" strokeWidth="2" />
                  <line x1="180" y1="175" x2="180" y2="185" stroke="#78350f" strokeWidth="2" />
                </g>

                {/* Open Spiral Notebook */}
                <rect
                  x="76"
                  y="48"
                  width="168"
                  height="182"
                  rx="14"
                  fill="#ffffff"
                  stroke="#1a146b"
                  strokeWidth="3.5"
                />
                {/* Dog-ear folded corner */}
                <path
                  d="M216 48 L244 76 L216 76 Z"
                  fill="#fef3c7"
                  stroke="#1a146b"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />

                {/* Spiral rings on left */}
                {[72, 96, 120, 144, 168, 192].map((y) => (
                  <g key={y}>
                    <circle cx="88" cy={y} r="4" fill="#e2e7ff" stroke="#312e81" strokeWidth="2" />
                    <path
                      d={`M64 ${y} Q76 ${y - 7} 88 ${y}`}
                      fill="none"
                      stroke="#312e81"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </g>
                ))}

                {/* Ruled Paper Lines */}
                <line x1="104" y1="92" x2="224" y2="92" stroke="#e2e7ff" strokeWidth="2" />
                <line x1="104" y1="164" x2="224" y2="164" stroke="#e2e7ff" strokeWidth="2" />
                <line x1="104" y1="186" x2="205" y2="186" stroke="#e2e7ff" strokeWidth="2" />
                <line x1="104" y1="208" x2="180" y2="208" stroke="#e2e7ff" strokeWidth="2" />

                {/* Vertical margin line */}
                <line x1="112" y1="62" x2="112" y2="218" stroke="#fda4af" strokeWidth="2" />

                {/* Bold 404 Mark inside notebook */}
                <text
                  x="166"
                  y="145"
                  textAnchor="middle"
                  fill="#1a146b"
                  fontSize="44"
                  fontWeight="800"
                  fontFamily="Inter, sans-serif"
                  letterSpacing="-1"
                >
                  404
                </text>

                {/* Fountain Pen resting diagonally */}
                <g transform="rotate(28 232 175)">
                  <rect
                    x="220"
                    y="120"
                    width="16"
                    height="88"
                    rx="5"
                    fill="#312e81"
                    stroke="#131b2e"
                    strokeWidth="2.5"
                  />
                  <rect x="220" y="136" width="16" height="6" fill="#fe932c" />
                  <polygon
                    points="220,208 236,208 228,228"
                    fill="#fef3c7"
                    stroke="#131b2e"
                    strokeWidth="2"
                  />
                  <circle cx="228" cy="218" r="2" fill="#1a146b" />
                </g>

                {/* Small Sparkle Marks */}
                <path
                  d="M262 108 L266 116 L274 120 L266 124 L262 132 L258 124 L250 120 L258 116 Z"
                  fill="#059669"
                />
                <circle cx="54" cy="96" r="5" fill="#fe932c" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
