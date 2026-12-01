import Link from 'next/link';
import Image from 'next/image';
import {
  Mail,
  Phone,
  MapPin,
  Clock,
  ShieldCheck,
  Lock,
  Globe,
  MessageCircle,
  ExternalLink,
} from 'lucide-react';
import { PaymentBadges } from '@/components/PaymentBadges';
import { BackToTopButton } from '@/components/BackToTopButton';

export const STORE_ADDRESS =
  'Shop No 1, Nirmitee Icon, Near Raykar Nagar Bus Stop, Besides Murli Veg, Dhayari, Pune - 411041';
export const STORE_MAP_URL = 'https://maps.app.goo.gl/Hr1ThMZVZ4TDazQz6';
export const WHATSAPP_URL = 'https://wa.me/919822438092';

export function Footer() {
  return (
    <footer className="w-full bg-slate-950 text-slate-200 mt-auto border-t-4 border-amber-500/80">
      <div className="container mx-auto px-4 py-12 space-y-10">
        {/* Top 4-Column Responsive Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* 1. Brand, Tagline & Social / Messaging Channels */}
          <div className="space-y-4">
            <Link
              href="/"
              className="inline-flex items-center gap-3 group focus:outline-none focus:ring-2 focus:ring-amber-400 rounded-xl p-1 -m-1"
            >
              <div className="relative h-12 w-12 rounded-xl overflow-hidden bg-black border border-slate-700 flex-shrink-0 group-hover:border-amber-400 transition">
                <Image
                  src="/logo.jpg"
                  alt="Shubhdeep Marketplace"
                  fill
                  className="object-contain p-0.5"
                />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white group-hover:text-amber-300 transition">
                  Shubhdeep Marketplace
                </h3>
                <p className="text-[11px] font-medium uppercase tracking-wider text-amber-400">
                  Educational Needs &amp; Book Store
                </p>
              </div>
            </Link>

            <p className="text-slate-400 text-sm leading-relaxed">
              Your trusted Indian destination by Shubhdeep Enterprises for quality notebooks,
              fine writing instruments, art supplies, and office essentials.
            </p>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Connect With Us
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Message Shubhdeep Marketplace on WhatsApp"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-emerald-400 text-xs font-medium text-emerald-300 hover:text-emerald-200 transition"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WhatsApp</span>
                </a>
                <a
                  href={STORE_MAP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View Shubhdeep store on Google Maps"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-amber-400 text-xs font-medium text-slate-200 hover:text-white transition"
                >
                  <MapPin className="h-3.5 w-3.5 text-amber-400" />
                  <span>Google Maps</span>
                </a>
                <a
                  href="mailto:shubhdeepenterprise@gmail.com"
                  aria-label="Email Shubhdeep Enterprises"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-sky-400 text-xs font-medium text-slate-200 hover:text-white transition"
                >
                  <Mail className="h-3.5 w-3.5 text-sky-400" />
                  <span>Email</span>
                </a>
              </div>
            </div>
          </div>

          {/* 2. Shop & Account Navigation */}
          <div>
            <h4 className="text-sm font-semibold uppercase tracking-wider text-amber-400 mb-3.5">
              Shop &amp; Account
            </h4>
            <ul className="space-y-2.5 text-sm text-slate-300">
              <li>
                <Link href="/category/all" className="hover:text-white hover:underline transition">
                  All Products
                </Link>
              </li>
              <li>
                <Link href="/cart" className="hover:text-white hover:underline transition">
                  Shopping Cart
                </Link>
              </li>
              <li>
                <Link href="/orders" className="hover:text-white hover:underline transition">
                  My Orders
                </Link>
              </li>
              <li>
                <Link href="/billing" className="hover:text-white hover:underline transition">
                  Billing &amp; Plans
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-white hover:underline transition">
                  Contact &amp; Support
                </Link>
              </li>
            </ul>
          </div>

          {/* 3. Legal & Trust Navigation */}
          <div>
            <h4 className="text-sm font-semibold uppercase tracking-wider text-amber-400 mb-3.5">
              Legal &amp; Compliance
            </h4>
            <ul className="space-y-2.5 text-sm text-slate-300">
              <li>
                <Link href="/privacy" className="hover:text-white hover:underline transition">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-white hover:underline transition">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/cookies" className="hover:text-white hover:underline transition">
                  Cookie Policy
                </Link>
              </li>
              <li>
                <Link href="/security" className="hover:text-white hover:underline transition">
                  Trust &amp; Security Policy
                </Link>
              </li>
              <li>
                <a
                  href="/.well-known/security.txt"
                  className="hover:text-white hover:underline transition"
                >
                  Security Disclosure (security.txt)
                </a>
              </li>
            </ul>
          </div>

          {/* 4. Contact Details & Hours */}
          <div>
            <h4 className="text-sm font-semibold uppercase tracking-wider text-amber-400 mb-3.5">
              Store &amp; Support
            </h4>
            <ul className="space-y-2.5 text-sm text-slate-300">
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <a
                  href="mailto:shubhdeepenterprise@gmail.com"
                  className="hover:text-white hover:underline transition truncate"
                >
                  shubhdeepenterprise@gmail.com
                </a>
              </li>
              <li className="flex items-start gap-2">
                <Phone className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="flex flex-col space-y-1">
                  <a href="tel:9922914315" className="hover:text-white hover:underline transition">
                    9922914315
                  </a>
                  <div className="flex items-center gap-2">
                    <a
                      href="tel:9822438092"
                      className="hover:text-white hover:underline transition"
                    >
                      9822438092
                    </a>
                    <a
                      href={WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-emerald-400 hover:text-emerald-300 hover:underline transition"
                    >
                      (WhatsApp)
                    </a>
                  </div>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <a
                  href={STORE_MAP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white hover:underline transition inline-flex items-start gap-1"
                >
                  <span>{STORE_ADDRESS}</span>
                  <ExternalLink className="h-3 w-3 mt-1 flex-shrink-0" />
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <span>Monday to Sunday: 10:00 AM - 10:00 PM</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Middle Trust Certifications, Partner Logos & Accepted Payment Methods */}
        <div className="border-t border-slate-800 pt-8 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Regulatory & Trust Certifications + Infrastructure Partners */}
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Security &amp; Trust Assurance
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/security"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 hover:border-emerald-400 text-[11px] font-semibold text-emerald-300 transition"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>PCI-DSS Level 1 Checkout (Razorpay)</span>
                </Link>
                <Link
                  href="/security"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 hover:border-sky-400 text-[11px] font-semibold text-sky-300 transition"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>HTTPS / TLS Encrypted</span>
                </Link>
                <Link
                  href="/security"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 hover:border-amber-400 text-[11px] font-semibold text-slate-200 transition"
                >
                  <Globe className="h-3.5 w-3.5 text-amber-400" />
                  <span>India Data Residency (Mumbai)</span>
                </Link>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Technology &amp; Payment Partners
              </p>
              <div className="flex flex-wrap items-center gap-2.5" aria-label="Partner logos">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900/90 text-[11px] font-semibold text-blue-300">
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
                    <path fill="#38BDF8" d="M13 3L5 14h6l-1 7 9-11h-6l0-7z" />
                  </svg>
                  Razorpay
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900/90 text-[11px] font-semibold text-emerald-300">
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
                    <path fill="#34D399" d="M13.5 3L5 14h7l-1.5 7L19 10h-7l1.5-7z" />
                  </svg>
                  Supabase
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900/90 text-[11px] font-semibold text-slate-100">
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
                    <path fill="#F8FAFC" d="M12 4L3 20h18L12 4z" />
                  </svg>
                  Vercel
                </span>
              </div>
            </div>
          </div>

          {/* Accepted Payment Methods */}
          <div className="lg:flex lg:justify-end">
            <PaymentBadges variant="dark" />
          </div>
        </div>

        {/* Bottom Copyright, Compact Legal Bar & Back to Top */}
        <div className="border-t border-slate-800 pt-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <p>&copy; {new Date().getFullYear()} Shubhdeep Enterprises. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/privacy" className="hover:text-white hover:underline transition">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-white hover:underline transition">
              Terms of Service
            </Link>
            <Link href="/cookies" className="hover:text-white hover:underline transition">
              Cookie Policy
            </Link>
            <Link href="/security" className="hover:text-white hover:underline transition">
              Trust &amp; Security
            </Link>
            <BackToTopButton />
          </div>
        </div>
      </div>
    </footer>
  );
}
