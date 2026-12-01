import { LegalDocumentLayout } from '@/components/LegalDocumentLayout';
import { WHATSAPP_URL } from '@/components/Footer';

export const metadata = {
  title: 'Replacement & Refund Policy | Shubhdeep Enterprises',
  description:
    'Clear 7-day replacement guarantee, refund eligibility, return timelines, and cancellation rules for Shubhdeep Marketplace.',
};

export default function RefundPolicyPage() {
  return (
    <LegalDocumentLayout
      title="Replacement & Refund Policy"
      subtitle="Clear, hassle-free replacement and refund terms for stationery, notebooks, books, and kits ordered on Shubhdeep Marketplace."
      lastUpdated="December 2, 2026"
      currentVersion="1.0"
      activePath="/refund-policy"
      plainLanguageSummary={[
        'Every eligible stationery item, book, and kit is covered by our 7-Day Replacement Guarantee if it arrives damaged, defective, misprinted, or different from what you ordered.',
        'If a direct replacement is out of stock or you prefer a refund for an eligible claim, we process a full refund back to your original payment method within 5 to 7 business days.',
        'You can cancel any pending order directly from your My Orders page before it has been dispatched with zero cancellation fees.',
        'To start a quick replacement or refund, share your order number and a clear unboxing photo on WhatsApp (9822438092), phone (9922914315), or email within 7 days of delivery.',
      ]}
      changelog={[
        {
          version: 'v1.0',
          date: 'Dec 2, 2026',
          summary:
            'Published standalone Replacement & Refund Policy covering 7-day replacement guarantee, refund processing windows, and pre-dispatch cancellations.',
        },
      ]}
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">
          1. 7-Day Replacement Guarantee
        </h2>
        <p className="text-gray-700">
          We take strict care while packing notebooks, fine writing instruments, books, and
          art materials at our Dhayari, Pune store. You are eligible for a free replacement
          within <strong>7 days of delivery</strong> under any of the following conditions:
        </p>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>Physical transit damage (torn covers, bent binding, crushed boxes, or leaked ink).</li>
          <li>Manufacturing defect, missing pages, or misprinted editions.</li>
          <li>Incorrect item, pack size, or color variant delivered compared to your order summary.</li>
          <li>Short shipment where an item or kit component is missing from the sealed parcel.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">
          2. Refund Eligibility &amp; Processing Timeline
        </h2>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            <strong>Original Payment Method Refunds:</strong> For approved online payments
            (UPI, Debit/Credit Card, or Net Banking via Razorpay), refunds are initiated
            immediately upon verification and credited within <strong>5 to 7 business days</strong>.
          </li>
          <li>
            <strong>Cash on Delivery (COD) Orders:</strong> Refunds for verified COD returns are
            issued via direct bank transfer / UPI or as instant store balance toward a replacement,
            based on your preference.
          </li>
          <li>
            <strong>Pre-Dispatch Cancellation Refunds:</strong> Pending orders cancelled before
            shipping are refunded in full without deduction.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">
          3. Return Condition &amp; Non-Returnable Cases
        </h2>
        <p className="text-gray-700">
          To ensure fair quality standards for all students and offices, returned items must be
          unused, with original labels, barcodes, and inner packaging intact. Replacements or
          refunds cannot be accepted for:
        </p>
        <ul className="list-disc list-inside space-y-1.5 text-gray-700">
          <li>
            Consumables such as paints, glues, pens, or art sheets that have been unsealed and
            partially used (unless received defective or dried out on arrival).
          </li>
          <li>
            Damage caused by improper handling after delivery or missing original kit accessories.
          </li>
          <li>Requests raised more than 7 calendar days after delivery confirmation.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-gray-900">
          4. How to Request a Replacement or Refund
        </h2>
        <ol className="list-decimal list-inside space-y-1.5 text-gray-700">
          <li>Keep your Order ID from your Orders page or confirmation email ready.</li>
          <li>
            Take a clear photo showing the outer shipping label and the damaged, defective, or
            incorrect product.
          </li>
          <li>
            Message us directly on{' '}
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-800 font-semibold hover:underline"
            >
              WhatsApp (+91 9822438092)
            </a>
            , call{' '}
            <a href="tel:9922914315" className="text-indigo-800 font-semibold hover:underline">
              9922914315
            </a>
            , or email{' '}
            <a
              href="mailto:shubhdeepenterprise@gmail.com"
              className="text-indigo-800 font-semibold hover:underline"
            >
              shubhdeepenterprise@gmail.com
            </a>
            .
          </li>
          <li>
            Our team verifies claims within 24 hours and arranges pickup or direct replacement
            dispatch.
          </li>
        </ol>
      </section>
    </LegalDocumentLayout>
  );
}
