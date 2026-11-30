import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';

export const metadata = {
  title: 'Privacy Policy — Shubhdeep Enterprises',
  description:
    'Clear declaration of what personal information Shubhdeep Enterprises collects, how it is used, how long it is kept, and how to request deletion.',
};

export default function PrivacyPolicyPage() {
  return (
    <LegalDocumentLayout
      title="Privacy Policy"
      subtitle="Our commitment to protecting your personal information at Shubhdeep Marketplace, operated by Shubhdeep Enterprises."
      lastUpdated="November 30, 2026"
      currentVersion="1.1"
      activePath="/privacy"
      plainLanguageSummary={[
        'We only ask for the information needed to run your account and deliver your stationery orders (your email, name, phone number, and delivery address).',
        'We never sell your personal details, show third-party ads, or store your card numbers or UPI PIN.',
        'Your account and order details are stored securely in India (Mumbai) and protected over encrypted connections.',
        'You can ask to view, update, or delete your account and personal details anytime by emailing shubhdeepenterprise@gmail.com.',
      ]}
      changelog={[
        {
          version: 'v1.1',
          date: 'Nov 30, 2026',
          summary:
            'Simplified wording into clear, customer-friendly declarations without technical jargon.',
        },
        {
          version: 'v1.0',
          date: 'Nov 30, 2026',
          summary:
            'Initial Privacy Policy covering data collection, retention, and deletion requests.',
        },
      ]}
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">1. Information We Collect</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            <strong>Account Details:</strong> Your email address and password (stored securely in
            scrambled form) when you create an account or sign in.
          </li>
          <li>
            <strong>Delivery &amp; Order Details:</strong> Your full name, phone number,
            shipping address, ordered products, and order status.
          </li>
          <li>
            <strong>Payment Information:</strong> Your chosen payment method (Online Payment or
            Cash on Delivery) and payment confirmation status. Your card details, netbanking
            credentials, and UPI PIN are handled directly by our payment partner and are never
            stored by us.
          </li>
          <li>
            <strong>Customer Enquiries:</strong> Your name, email address, and message when you
            contact us for support or bulk orders.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">2. How We Use Your Information</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>To keep your shopping cart and account signed in securely.</li>
          <li>To verify payments, pack and ship your orders, and prepare your order invoices.</li>
          <li>To process order cancellations and keep product stock accurate.</li>
          <li>To reply to your questions, delivery requests, and bulk stationery enquiries.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">3. How Long We Keep Your Data</h2>
        <p className="text-gray-700">
          We keep your account details for as long as your account stays active. Order and
          invoice records are kept for customer service and as required under Indian tax and
          accounting laws. Items saved in your browser (like your shopping cart, light/dark
          theme preference, and typed address draft) remain only on your device until you clear
          them.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">
          4. Your Rights &amp; Requesting Deletion
        </h2>
        <p className="text-gray-700">
          You have the right to access, correct, or request deletion of your personal account
          and saved delivery information. Simply email{' '}
          <a
            href="mailto:shubhdeepenterprise@gmail.com?subject=Data%20Deletion%20Request"
            className="text-indigo-700 font-semibold hover:underline"
          >
            shubhdeepenterprise@gmail.com
          </a>{' '}
          from your registered email address. We acknowledge requests within 48 hours and
          complete verified deletions within 7 business days (except invoice records required by
          law).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">5. Sharing with Trusted Partners</h2>
        <p className="text-gray-700">
          We only share necessary details with trusted service providers who help us host our
          storefront, store order records securely in India, and process online payments. We
          never sell, rent, or trade your personal information to advertisers or data brokers.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
