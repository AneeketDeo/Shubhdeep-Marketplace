import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';

export const metadata = {
  title: 'Privacy Policy — Shubhdeep Enterprises',
  description:
    'How Shubhdeep Enterprises collects, uses, retains, and protects your personal data, and how to request deletion.',
};

export default function PrivacyPolicyPage() {
  return (
    <LegalDocumentLayout
      title="Privacy Policy"
      subtitle="How Shubhdeep Enterprises collects, uses, stores, and protects your personal information on Shubhdeep Marketplace."
      lastUpdated="November 30, 2026"
      currentVersion="1.0"
      activePath="/privacy"
      plainLanguageSummary={[
        'We only collect what is needed to run your account and deliver your stationery orders (email, shipping address, phone number, and order items).',
        'We never sell your personal data, run ad trackers, or store card numbers or UPI PINs.',
        'Your data is stored in South Asia (Mumbai) via encrypted managed databases and encrypted in transit over HTTPS.',
        'You can request a copy, correction, or deletion of your account and personal data anytime by emailing shubhdeepenterprise@gmail.com.',
      ]}
      changelog={[
        {
          version: 'v1.0',
          date: 'Nov 30, 2026',
          summary:
            'Initial published Privacy Policy covering data collection, retention periods, Mumbai data residency, and data deletion request process.',
        },
      ]}
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">1. What Data We Collect</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            <strong>Account Information:</strong> Your email address and a securely hashed
            password managed by Supabase Auth when you sign up or sign in.
          </li>
          <li>
            <strong>Order &amp; Delivery Details:</strong> Full name, phone number, delivery
            address, city, state, pincode, purchased items, and order status.
          </li>
          <li>
            <strong>Payment Metadata:</strong> Payment method (`Razorpay` or `Cash on Delivery`)
            and payment verification status. Card details and UPI credentials are processed
            exclusively by Razorpay and are never stored by us.
          </li>
          <li>
            <strong>Contact Enquiries:</strong> Your name, email address, and message submitted
            through the Contact Us form.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">2. How We Use Your Data</h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>To authenticate your account and enforce mandatory sign-in cart protection.</li>
          <li>To process payments, verify Razorpay signatures, fulfill deliveries, and generate client-side PDF invoices.</li>
          <li>To process pending order cancellations and restore product inventory.</li>
          <li>To respond to customer support and bulk order enquiries.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">3. Data Retention</h2>
        <p className="text-gray-700">
          We retain your account profile for as long as your account remains active. Order and
          invoice records are retained as required for order support, warranty/returns, and
          applicable Indian tax and accounting obligations. Browser-local preferences (cart
          items, saved shipping form draft, and theme mode) remain only on your device until
          cleared by you.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">
          4. Your Rights &amp; How to Request Deletion
        </h2>
        <p className="text-gray-700">
          You may request access to, correction of, or deletion of your personal account and
          associated profile/address data at any time by emailing{' '}
          <a
            href="mailto:shubhdeepenterprise@gmail.com?subject=Data%20Deletion%20Request"
            className="text-indigo-700 font-semibold hover:underline"
          >
            shubhdeepenterprise@gmail.com
          </a>{' '}
          from your registered email address. Verified requests are acknowledged within 48 hours
          and completed within 7 business days (excluding records we are legally required to
          retain for statutory tax compliance).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">5. Third-Party Service Providers</h2>
        <p className="text-gray-700">
          We share data strictly as necessary with our infrastructure and payment partners:
          Supabase (authentication and Mumbai-hosted PostgreSQL database), Vercel (application
          hosting), and Razorpay (online payment processing). We do not sell or rent customer
          data to third-party advertisers.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
