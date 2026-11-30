import Link from 'next/link';
import Image from 'next/image';
import { Mail, Phone, MapPin, Clock } from 'lucide-react';

export const STORE_ADDRESS =
  'Shop No 1, Nirmitee Icon, Near Raykar Nagar Bus Stop, Besides Murli Veg, Dhayari, Pune - 411041';
export const STORE_MAP_URL = 'https://maps.app.goo.gl/Hr1ThMZVZ4TDazQz6';

export function Footer() {
  return (
    <footer className="bg-slate-900 text-slate-200 mt-auto border-t border-slate-800">
      <div className="container mx-auto px-4 py-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <div className="relative h-9 w-9 rounded-lg overflow-hidden bg-white p-0.5 flex-shrink-0">
                <Image
                  src="/logo.jpg"
                  alt="Shubhdeep Marketplace"
                  fill
                  className="object-contain"
                />
              </div>
              <h3 className="text-lg font-bold text-white">Shubhdeep Marketplace</h3>
            </div>
            <p className="text-slate-400 text-sm leading-relaxed">
              Your trusted Indian destination for quality notebooks, fine writing instruments,
              art supplies, and office essentials.
            </p>
          </div>

          <div>
            <h4 className="text-sm font-semibold uppercase tracking-wider text-amber-400 mb-3">
              Quick Links
            </h4>
            <ul className="space-y-2 text-sm text-slate-300">
              <li>
                <Link href="/category/all" className="hover:text-white transition">
                  All Products
                </Link>
              </li>
              <li>
                <Link href="/orders" className="hover:text-white transition">
                  My Orders
                </Link>
              </li>
              <li>
                <Link href="/cart" className="hover:text-white transition">
                  Shopping Cart
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-white transition">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/security" className="hover:text-white transition">
                  Trust &amp; Security
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold uppercase tracking-wider text-amber-400 mb-3">
              Contact Details
            </h4>
            <ul className="space-y-2.5 text-sm text-slate-300">
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <a
                  href="mailto:shubhdeepenterprise@gmail.com"
                  className="hover:text-white transition"
                >
                  shubhdeepenterprise@gmail.com
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <a href="tel:8830864523" className="hover:text-white transition">
                  8830864523
                </a>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <a
                  href={STORE_MAP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white hover:underline transition"
                >
                  {STORE_ADDRESS}
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <span>Monday to Sunday: 10:00 AM – 10:00 PM</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-slate-800 mt-8 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <p>&copy; {new Date().getFullYear()} Shubhdeep Enterprises. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/privacy" className="hover:text-white transition">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-white transition">
              Terms of Service
            </Link>
            <Link href="/cookies" className="hover:text-white transition">
              Cookie Policy
            </Link>
            <Link href="/security" className="hover:text-white transition">
              Trust &amp; Security
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
