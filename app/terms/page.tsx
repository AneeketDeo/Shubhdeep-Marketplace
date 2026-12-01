import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';

export const metadata = {
  title: 'Terms of Service | Shubhdeep Enterprises',
  description:
    'Clear declaration of the terms governing use of Shubhdeep Marketplace, orders, online/COD payments, cancellations, and liability.',
};

export default function TermsOfServicePage() {
  return (
    <LegalDocumentLayout
      title="Terms of Service"
      subtitle="Simple, transparent terms for shopping on Shubhdeep Marketplace, operated by Shubhdeep Enterprises."
      lastUpdated="November 30, 2026"
      currentVersion="1.1"
      activePath="/terms"
      plainLanguageSummary={[
        'Please sign in with accurate contact and delivery details so we can process and deliver your orders smoothly.',
        'Product prices, MRP discounts, and available stock are confirmed when your order is placed.',
        'You can cancel any pending order directly from your Orders page before it is shipped, or pay online later for Cash on Delivery orders.',
        'Please use the website fairly and responsibly, and do not attempt unauthorized access or fraudulent orders.',
      ]}
      changelog={[
        {
          version: 'v1.1',
          date: 'Nov 30, 2026',
          summary:
            'Updated terms with post-order online payment support and clearer customer-friendly language.',
        },
        {
          version: 'v1.0',
          date: 'Nov 30, 2026',
          summary:
            'Initial Terms of Service covering account rules, orders, cancellations, and liability.',
        },
      ]}
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">1. Your Account &amp; Responsibilities</h2>
        <p className="text-gray-700">
          To add items to your cart and place orders on Shubhdeep Marketplace, you must sign in
          with a valid account and provide accurate phone and delivery details. You are
          responsible for keeping your sign-in credentials confidential.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">2. Acceptable Use</h2>
        <p className="text-gray-700">
          You agree to use this store only for lawful personal, school, or business stationery
          purchases. Attempting to tamper with product prices, submit fake payment
          confirmations, overload the website, or access restricted store administration areas
          is prohibited.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">3. Pricing, Payments &amp; Cancellations</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            All prices are shown in Indian Rupees (INR). Final prices and available stock are
            confirmed automatically at the time of checkout.
          </li>
          <li>
            You may pay online using Razorpay (when enabled) or choose Cash on Delivery. If you
            place a Cash on Delivery order, you may also complete payment online later from your
            Orders page before delivery.
          </li>
          <li>
            Orders in <strong>Pending</strong> status can be cancelled anytime from your Orders
            page. Once an order has been <strong>Shipped</strong> or{' '}
            <strong>Delivered</strong>, please contact our store support team for assistance.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">4. Limitation of Liability</h2>
        <p className="text-gray-700">
          To the extent permitted by law, Shubhdeep Enterprises provides this online store on an
          &ldquo;as available&rdquo; basis and is not liable for indirect losses caused by
          internet outages, payment network downtime, or courier delays beyond our control. Our
          total liability for any order is limited to the amount you actually paid for that
          order.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">5. Governing Law</h2>
        <p className="text-gray-700">
          These Terms of Service are governed by the laws of India, with disputes subject to the
          competent courts in Pune, Maharashtra.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
