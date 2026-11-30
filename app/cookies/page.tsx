import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';

export const metadata = {
  title: 'Cookie Policy — Shubhdeep Enterprises',
  description:
    'Detailed list of essential authentication cookies and local browser storage keys used on Shubhdeep Marketplace, and how to control them.',
};

export default function CookiePolicyPage() {
  return (
    <LegalDocumentLayout
      title="Cookie Policy"
      subtitle="Clear breakdown of the essential cookies and local browser storage used on Shubhdeep Marketplace."
      lastUpdated="November 30, 2026"
      currentVersion="1.0"
      activePath="/cookies"
      plainLanguageSummary={[
        'We only use strictly necessary authentication cookies and functional browser storage—zero advertising, analytics, or cross-site tracking cookies.',
        'Supabase auth cookies keep you securely signed in across pages.',
        'Browser localStorage stores your shopping cart, theme preference (light/dark), and shipping address draft solely on your device.',
        'You can clear or block cookies and site storage anytime from your browser settings.',
      ]}
      changelog={[
        {
          version: 'v1.0',
          date: 'Nov 30, 2026',
          summary:
            'Initial standalone Cookie Policy documenting Supabase session cookies, localStorage keys (cart-storage, shippingAddress, theme), and browser controls.',
        },
      ]}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-gray-900">1. Cookies &amp; Browser Storage We Use</h2>
        <div className="overflow-x-auto border border-gray-200 rounded-xl">
          <table className="w-full text-left text-xs md:text-sm">
            <thead className="bg-gray-50 text-gray-700">
              <tr>
                <th className="px-4 py-3 font-semibold">Name / Key</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Purpose</th>
                <th className="px-4 py-3 font-semibold">Category</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-gray-700">
              <tr>
                <td className="px-4 py-3 font-mono text-xs">sb-*-auth-token</td>
                <td className="px-4 py-3">HTTP Cookie</td>
                <td className="px-4 py-3">
                  Maintains your authenticated customer or admin session via Supabase SSR.
                </td>
                <td className="px-4 py-3 font-semibold text-indigo-800">Strictly Necessary</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-mono text-xs">cart-storage</td>
                <td className="px-4 py-3">localStorage</td>
                <td className="px-4 py-3">
                  Persists items, quantities, and stock limits in your shopping cart across refreshes.
                </td>
                <td className="px-4 py-3 font-semibold text-indigo-800">Essential Functional</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-mono text-xs">shippingAddress</td>
                <td className="px-4 py-3">localStorage</td>
                <td className="px-4 py-3">
                  Prefills your delivery address on the Checkout page for convenience.
                </td>
                <td className="px-4 py-3 font-semibold text-emerald-800">Preference</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-mono text-xs">theme</td>
                <td className="px-4 py-3">localStorage</td>
                <td className="px-4 py-3">
                  Remembers your Light Mode or Dark Mode selection (defaults to Light Mode).
                </td>
                <td className="px-4 py-3 font-semibold text-emerald-800">Preference</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-mono text-xs">Razorpay Checkout</td>
                <td className="px-4 py-3">Third-Party Session</td>
                <td className="px-4 py-3">
                  Loaded only when you open Razorpay Checkout to process online payments securely.
                </td>
                <td className="px-4 py-3 font-semibold text-indigo-800">Payment Security</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">2. Advertising &amp; Analytics Cookies</h2>
        <p className="text-gray-700">
          Shubhdeep Marketplace does <strong>not</strong> use third-party advertising networks,
          behavioral profiling pixels, or cross-site tracking cookies.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">3. How You Can Control Cookies</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            <strong>Sign Out:</strong> Clicking Sign Out clears your active Supabase session
            cookies immediately.
          </li>
          <li>
            <strong>Clear Cart / Browser Data:</strong> You can clear your cart via the Cart page
            or clear cookies and `localStorage` from your browser settings (Chrome, Edge, Safari,
            Firefox → Site Settings / Privacy &amp; Security).
          </li>
          <li>
            Note that blocking strictly necessary session cookies will prevent signing in, adding
            items to cart, and viewing your orders.
          </li>
        </ul>
      </section>
    </LegalDocumentLayout>
  );
}
