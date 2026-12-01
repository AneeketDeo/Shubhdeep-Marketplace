import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';

export const metadata = {
  title: 'Cookie Policy | Shubhdeep Enterprises',
  description:
    'Plain-language explanation of the essential cookies and device preferences used on Shubhdeep Marketplace, and how to control them.',
};

export default function CookiePolicyPage() {
  return (
    <LegalDocumentLayout
      title="Cookie Policy"
      subtitle="A simple breakdown of the essential cookies and device preferences used on Shubhdeep Marketplace."
      lastUpdated="November 30, 2026"
      currentVersion="1.1"
      activePath="/cookies"
      plainLanguageSummary={[
        'We only use strictly necessary sign-in cookies and basic device preferences, with zero advertising or tracking cookies.',
        'Essential session cookies keep you signed in while browsing, adding to cart, and checking out.',
        'Your device remembers your shopping cart, light or dark display mode, and saved delivery address for faster checkout.',
        'You can clear or block cookies and browser storage anytime from your browser settings.',
      ]}
      changelog={[
        {
          version: 'v1.1',
          date: 'Nov 30, 2026',
          summary:
            'Rewritten in plain customer-readable language without internal storage key names.',
        },
        {
          version: 'v1.0',
          date: 'Nov 30, 2026',
          summary: 'Initial standalone Cookie Policy and browser control instructions.',
        },
      ]}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-gray-900">1. What Cookies &amp; Storage We Use</h2>
        <div className="overflow-x-auto border border-gray-200 rounded-xl">
          <table className="w-full text-left text-xs md:text-sm">
            <thead className="bg-gray-50 text-gray-700">
              <tr>
                <th className="px-4 py-3 font-semibold">Feature</th>
                <th className="px-4 py-3 font-semibold">How It Is Stored</th>
                <th className="px-4 py-3 font-semibold">What It Does</th>
                <th className="px-4 py-3 font-semibold">Category</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-gray-700">
              <tr>
                <td className="px-4 py-3 font-semibold text-gray-900">Account Sign-In Session</td>
                <td className="px-4 py-3">Essential Cookie</td>
                <td className="px-4 py-3">
                  Keeps you safely signed in as you move between pages and place orders.
                </td>
                <td className="px-4 py-3 font-semibold text-indigo-800">Strictly Necessary</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-gray-900">Shopping Cart Items</td>
                <td className="px-4 py-3">Device Browser Storage</td>
                <td className="px-4 py-3">
                  Remembers the stationery products and quantities in your cart if you refresh
                  the page.
                </td>
                <td className="px-4 py-3 font-semibold text-indigo-800">Essential Functional</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-gray-900">Delivery Address Draft</td>
                <td className="px-4 py-3">Device Browser Storage</td>
                <td className="px-4 py-3">
                  Prefills your delivery address at checkout so you do not have to retype it
                  every time.
                </td>
                <td className="px-4 py-3 font-semibold text-emerald-800">Preference</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-gray-900">Display Theme</td>
                <td className="px-4 py-3">Device Browser Storage</td>
                <td className="px-4 py-3">
                  Remembers whether you chose Light Mode or Dark Mode (defaults to Light Mode).
                </td>
                <td className="px-4 py-3 font-semibold text-emerald-800">Preference</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-gray-900">Online Payment Modal</td>
                <td className="px-4 py-3">Payment Gateway Session</td>
                <td className="px-4 py-3">
                  Used only when you open Razorpay Checkout to securely complete an online
                  payment.
                </td>
                <td className="px-4 py-3 font-semibold text-indigo-800">Payment Security</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">2. No Advertising or Tracking Cookies</h2>
        <p className="text-gray-700">
          Shubhdeep Marketplace does <strong>not</strong> place third-party advertising
          cookies, social media tracking pixels, or cross-website behavioral trackers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">3. Managing &amp; Clearing Cookies</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            <strong>Sign Out Anytime:</strong> Clicking Sign Out immediately removes your
            active sign-in session cookie.
          </li>
          <li>
            <strong>Browser Controls:</strong> You can delete or block cookies and site data in
            your browser settings (Chrome, Edge, Safari, or Firefox → Privacy &amp; Site
            Settings).
          </li>
          <li>
            Please note that blocking essential sign-in cookies will prevent signing in, adding
            items to your cart, and viewing your orders.
          </li>
        </ul>
      </section>
    </LegalDocumentLayout>
  );
}
