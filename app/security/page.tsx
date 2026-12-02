import Link from 'next/link';
import {
  ShieldCheck,
  Lock,
  Globe,
  UserCheck,
  Bug,
  History,
  FileSearch,
  CheckCircle2,
  Mail,
} from 'lucide-react';

export const metadata = {
  title: 'Trust & Security Policy | Shubhdeep Enterprises',
  description:
    'How Shubhdeep Enterprises protects your account, personal information, and online payments on Shubhdeep Marketplace.',
};

export default function SecurityPage() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-5xl space-y-10">
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-indigo-50 text-indigo-900 text-xs font-semibold uppercase tracking-wider">
          <ShieldCheck className="h-4 w-4" />
          Trust &amp; Security Policy
        </div>
        <h1 className="text-3xl md:text-4xl font-bold">
          How We Protect Your Data at Shubhdeep Enterprises
        </h1>
        <p className="text-slate-600 dark:text-slate-300 max-w-2xl mx-auto text-sm md:text-base">
          A clear declaration of the safeguards we use to keep your shopping account,
          delivery details, and payments safe.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Last updated: <strong>December 2, 2026</strong> | Version 1.1
        </p>
      </div>

      {/* 1. Standards & Compliance */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900">
              1. Security Standards &amp; Compliance
            </h2>
            <p className="text-xs text-gray-600">
              Partner-backed payment security and privacy practices built into our store
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border border-gray-200 rounded-xl p-4 bg-slate-50 space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Certified Payment Security
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              Online card and UPI payments are processed through Razorpay, a PCI-DSS Level 1
              certified payment gateway. Our store never sees or stores your card number, CVV,
              or UPI PIN.
            </p>
          </div>

          <div className="border border-gray-200 rounded-xl p-4 bg-slate-50 space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Trusted Cloud Infrastructure
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              Our website and order database run on reputable cloud providers that maintain
              industry-standard security controls, physical data center protection, and high
              availability.
            </p>
          </div>

          <div className="border border-gray-200 rounded-xl p-4 bg-slate-50 space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Customer Privacy First
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              We collect only the details needed to fulfill your stationery orders (your name,
              email, phone number, and delivery address) and never sell your information.
            </p>
          </div>
        </div>

        <p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-xl p-3">
          <strong>Declaration:</strong> Shubhdeep Enterprises is a retail stationery store and
          does not hold independent corporate audits such as SOC 2, ISO 27001, or HIPAA. Payment
          card compliance and platform-level certifications are maintained by our payment and
          hosting partners.
        </p>
      </section>

      {/* 2 & 3. Data Protection & Storage Location */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">2. Data Encryption</h2>
          </div>
          <ul className="space-y-3 text-sm text-gray-700">
            <li>
              <strong className="text-gray-900">While Travelling:</strong> Every page, sign-in,
              and checkout request is protected by secure HTTPS encryption so no one on your
              network can read your details.
            </li>
            <li>
              <strong className="text-gray-900">While Stored:</strong> Your account password is
              scrambled before saving, your saved addresses and orders are stored in encrypted
              databases, and every online payment is verified directly with our payment gateway
              before your order is confirmed.
            </li>
          </ul>
        </section>

        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
              <Globe className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">3. Where Your Data Is Stored</h2>
          </div>
          <ul className="space-y-3 text-sm text-gray-700">
            <li>
              <strong className="text-gray-900">Primary Region:</strong> Customer accounts,
              delivery addresses, and order records are stored securely in{' '}
              <strong>South Asia (Mumbai, India)</strong>.
            </li>
            <li>
              <strong className="text-gray-900">Payments:</strong> All INR payments are
              processed in India through Razorpay.
            </li>
            <li>
              <strong className="text-gray-900">Invoices:</strong> When you download an invoice
              PDF, it is created directly inside your browser on your device, and no extra copy is
              saved on our servers.
            </li>
          </ul>
        </section>
      </div>

      {/* 4. Access Controls */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
            <UserCheck className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-gray-900">4. Who Can Access Your Data</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-gray-700">
          <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
            <p className="font-semibold text-gray-900 mb-1">Your Own Account Access</p>
            <p>
              Only you can view your own cart, order history, invoices, and delivery addresses
              after signing in. Other customers can never see your orders or contact details.
            </p>
          </div>
          <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
            <p className="font-semibold text-gray-900 mb-1">Authorized Store Staff</p>
            <p>
              Only the authorized store administrator can view customer shipping details and
              order items, strictly for packing, dispatching, updating delivery status, and
              customer support.
            </p>
          </div>
          <div className="md:col-span-2 bg-gray-50 rounded-xl p-4 border border-gray-100">
            <p className="font-semibold text-gray-900 mb-1">Audit Logging &amp; 365-Day Retention</p>
            <p>
              Security events, payment verification records, and administrative changes are
              logged with automatic sensitive-field redaction and retained for 365 days in line
              with SOC 2 monitoring and audit trail standards.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Reporting Security Issues */}
      <section
        id="vulnerability-disclosure"
        className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-800">
            <Bug className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-gray-900">5. Reporting a Security Issue</h2>
        </div>
        <p className="text-sm text-gray-700 leading-relaxed">
          If you notice any security concern or bug on Shubhdeep Marketplace, please let us know
          privately before sharing it publicly. We promise to acknowledge reports within{' '}
          <strong>48 hours</strong> and work on resolving verified issues within{' '}
          <strong>7 business days</strong>.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="mailto:shubhdeepenterprise@gmail.com?subject=Security%20Issue%20Report"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 transition"
          >
            <Mail className="h-4 w-4" />
            Report an Issue (shubhdeepenterprise@gmail.com)
          </a>
        </div>
      </section>

      {/* 6 & 7. Incident History & Reviews */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
              <History className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">6. Incident History</h2>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900">
            <strong>Current Status:</strong> No security incidents or customer data breaches
            have occurred.
          </div>
          <p className="text-xs text-gray-600 leading-relaxed">
            If an incident ever affects customer information, we will publish the date, what
            happened, and how it was resolved right here.
          </p>
        </section>

        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
              <FileSearch className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">7. Security Reviews</h2>
          </div>
          <p className="text-sm text-gray-700 leading-relaxed">
            We run regular automated safety checks across our checkout, sign-in, and order pages
            before every update. While we have not hired an external firm for a formal
            penetration test yet, you may reach out anytime with security questions.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a
              href="mailto:shubhdeepenterprise@gmail.com?subject=Security%20Information%20Request"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-900 border border-indigo-200 text-xs font-semibold hover:bg-indigo-100 transition"
            >
              <Mail className="h-3.5 w-3.5" />
              Request Security Details
            </a>
            <Link
              href="/contact"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-300 text-gray-800 text-xs font-semibold hover:bg-gray-50 transition"
            >
              Contact Store Team
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
