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
  ExternalLink,
} from 'lucide-react';

export const metadata = {
  title: 'Trust & Security — Shubhdeep Enterprises',
  description:
    'Security architecture, encryption, data residency, access controls, vulnerability disclosure, incident history, and audit transparency for Shubhdeep Marketplace.',
};

export default function SecurityPage() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-5xl space-y-10">
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-indigo-50 text-indigo-900 text-xs font-semibold uppercase tracking-wider">
          <ShieldCheck className="h-4 w-4" />
          Trust &amp; Security Center
        </div>
        <h1 className="text-3xl md:text-4xl font-bold">
          Security &amp; Data Protection at Shubhdeep Enterprises
        </h1>
        <p className="text-slate-600 dark:text-slate-300 max-w-2xl mx-auto text-sm md:text-base">
          Transparent overview of how customer accounts, orders, payments, and store
          infrastructure are protected across Shubhdeep Marketplace.
        </p>
      </div>

      {/* 1. Certifications and Compliance */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900">
              1. Certifications &amp; Compliance
            </h2>
            <p className="text-xs text-gray-600">
              Verified compliance inherited from our payment &amp; cloud partners plus store privacy controls
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border border-gray-200 rounded-xl p-4 bg-slate-50 space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              PCI-DSS Level 1 (via Razorpay)
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              Covers card and UPI payment processing. Shubhdeep Enterprises never stores card
              numbers, CVVs, or UPI PINs on our application servers or database.
            </p>
          </div>

          <div className="border border-gray-200 rounded-xl p-4 bg-slate-50 space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              SOC 2 Type II / ISO 27001 Infra
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              Covers underlying cloud hosting (Vercel) and managed database/auth infrastructure
              (Supabase), including physical data center and platform controls.
            </p>
          </div>

          <div className="border border-gray-200 rounded-xl p-4 bg-slate-50 space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              DPDP Act &amp; Privacy Alignment
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              Covers minimal customer data collection (name, delivery address, phone, order
              history) and mandatory authentication for cart &amp; order management.
            </p>
          </div>
        </div>

        <p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-xl p-3">
          <strong>Transparency Note:</strong> Shubhdeep Enterprises does not independently hold
          entity-level SOC 2, ISO 27001, or HIPAA certifications (HIPAA is not applicable as no
          medical/health records are processed). Compliance badges above reflect controls provided
          by Razorpay, Supabase, and Vercel alongside our application safeguards.
        </p>
      </section>

      {/* 2 & 3. Data Encryption & Data Residency */}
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
              <strong className="text-gray-900">In Transit:</strong> All traffic between your
              browser, Vercel edge servers, Supabase, and Razorpay APIs is encrypted over HTTPS
              using TLS 1.2+, reinforced with HSTS (`Strict-Transport-Security`),
              `X-Content-Type-Options: nosniff`, and `X-Frame-Options: SAMEORIGIN`.
            </li>
            <li>
              <strong className="text-gray-900">At Rest:</strong> Customer profiles, delivery
              addresses, and order records in Supabase PostgreSQL are encrypted at rest (AES-256
              managed storage encryption). Passwords are salted and hashed via Supabase Auth
              (`bcrypt`), and payment signatures are verified server-side with `HMAC-SHA256`.
            </li>
          </ul>
        </section>

        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
              <Globe className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">3. Data Residency</h2>
          </div>
          <ul className="space-y-3 text-sm text-gray-700">
            <li>
              <strong className="text-gray-900">Primary Region:</strong> Customer accounts,
              addresses, and order records are stored and processed in{' '}
              <strong>South Asia (Mumbai)</strong> via managed PostgreSQL infrastructure.
            </li>
            <li>
              <strong className="text-gray-900">Payment Processing:</strong> Handled in India
              via Razorpay for INR transactions (UPI, cards, netbanking).
            </li>
            <li>
              <strong className="text-gray-900">Invoices:</strong> Generated 100% client-side in
              your browser when you click Download Invoice—PDF files are never retained on our
              servers.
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
          <h2 className="text-xl font-bold text-gray-900">4. Access Controls</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-gray-700">
          <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
            <p className="font-semibold text-gray-900 mb-1">Who Can Access Customer Data</p>
            <p>
              Only the authenticated customer (for their own orders/addresses) and the
              designated store administrator (`ADMIN_EMAIL`) for order fulfillment, shipping
              status updates, and support.
            </p>
          </div>
          <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
            <p className="font-semibold text-gray-900 mb-1">Technical Controls Enforced</p>
            <p>
              Supabase Row Level Security (RLS), server-side `assertAdmin()` &amp;
              `requireAdmin()` checks on every admin route/API, strict server-only secret keys
              (`SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`), and server-computed order
              totals from authoritative product prices.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Vulnerability Disclosure */}
      <section
        id="vulnerability-disclosure"
        className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-800">
            <Bug className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-gray-900">5. Vulnerability Disclosure</h2>
        </div>
        <p className="text-sm text-gray-700 leading-relaxed">
          If you discover a potential security issue or vulnerability in Shubhdeep Marketplace,
          please report it responsibly before public disclosure. We currently operate a
          responsible disclosure policy (without a paid bug bounty program) and commit to
          acknowledging valid reports within <strong>48 hours</strong> and triaging within{' '}
          <strong>7 business days</strong>.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="mailto:shubhdeepenterprise@gmail.com?subject=Security%20Vulnerability%20Report"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 transition"
          >
            <Mail className="h-4 w-4" />
            Report via Email (shubhdeepenterprise@gmail.com)
          </a>
          <Link
            href="/.well-known/security.txt"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-300 text-gray-800 text-sm font-semibold hover:bg-gray-50 transition"
          >
            View security.txt
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>

      {/* 6 & 7. Incident History & Penetration Testing */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
              <History className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">6. Incident History</h2>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900">
            <strong>Status:</strong> No disclosed customer data breaches or security incidents
            to date.
          </div>
          <p className="text-xs text-gray-600 leading-relaxed">
            Any confirmed security incident affecting customer data will be logged here with
            incident date, affected scope, root cause summary, and remediation steps.
          </p>
        </section>

        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-800">
              <FileSearch className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">7. Penetration Testing &amp; Audits</h2>
          </div>
          <p className="text-sm text-gray-700 leading-relaxed">
            Automated authorization, input validation, payment signature, and dependency audits
            are executed continuously (`npm audit` &amp; automated security unit/integration tests).
            No independent third-party penetration test (VAPT) has been formally completed yet.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a
              href="mailto:shubhdeepenterprise@gmail.com?subject=Security%20Audit%20Report%20Request"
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
