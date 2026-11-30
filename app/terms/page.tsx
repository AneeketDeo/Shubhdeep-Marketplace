import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';

export const metadata = {
  title: 'Terms of Service — Shubhdeep Enterprises',
  description:
    'Terms and conditions governing use of Shubhdeep Marketplace, orders, payments, cancellations, and liability.',
};

export default function TermsOfServicePage() {
  return (
    <LegalDocumentLayout
      title="Terms of Service"
      subtitle="The agreement governing your use of Shubhdeep Marketplace operated by Shubhdeep Enterprises."
      lastUpdated="November 30, 2026"
      currentVersion="1.0"
      activePath="/terms"
      plainLanguageSummary={[
        'You must be signed in with accurate account and shipping details to add products to your cart and place orders.',
        'Product prices, MRP discounts, and stock availability are verified on our servers at checkout.',
        'Pending orders can be cancelled directly from your Orders page before shipment, automatically restoring stock.',
        'Do not misuse admin endpoints, attempt automated scraping/abuse, or submit fraudulent payment details.',
      ]}
      changelog={[
        {
          version: 'v1.0',
          date: 'Nov 30, 2026',
          summary:
            'Initial published Terms of Service covering account rules, order verification, cancellations, acceptable use, and limitation of liability.',
        },
      ]}
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">1. Eligibility &amp; User Responsibilities</h2>
        <p className="text-gray-700">
          By accessing or placing orders on Shubhdeep Marketplace, you agree to provide accurate
          registration, contact, and delivery information and to keep your login credentials
          confidential. You are responsible for all activity occurring under your signed-in
          account.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">2. Acceptable Use</h2>
        <p className="text-gray-700">
          You agree not to bypass authentication or access controls, tamper with prices or
          payment signatures, upload malicious files, or disrupt the availability of the
          storefront for other customers. Unauthorized access attempts to `/admin` routes or
          admin APIs are strictly prohibited.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">3. Pricing, Orders &amp; Cancellations</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            All prices are listed in Indian Rupees (INR). Authoritative selling prices and stock
            quantities are verified server-side when an order is placed.
          </li>
          <li>
            Payments may be completed via Razorpay (when enabled) or Cash on Delivery. Online
            orders require valid Razorpay signature verification before confirmation.
          </li>
          <li>
            Customers may cancel orders while in <strong>Pending</strong> status from the
            Orders page. Once an order is <strong>Shipped</strong> or <strong>Delivered</strong>,
            self-service cancellation is no longer available—please contact store support.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">4. Limitation of Liability</h2>
        <p className="text-gray-700">
          To the maximum extent permitted by applicable law, Shubhdeep Enterprises provides
          this storefront on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis and shall
          not be liable for indirect, incidental, or consequential damages arising from
          temporary service interruptions, third-party payment gateway outages, or carrier
          delivery delays. Our aggregate liability for any order shall not exceed the amount
          actually paid by you for that specific order.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">5. Governing Law</h2>
        <p className="text-gray-700">
          These Terms of Service are governed by the laws of India, with exclusive jurisdiction
          in the competent courts of Pune, Maharashtra.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
