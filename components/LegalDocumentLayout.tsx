import Link from 'next/link';
import { Calendar, History, Mail, MapPin, Phone, Scale } from 'lucide-react';

type ChangelogEntry = {
  version: string;
  date: string;
  summary: string;
};

type LegalDocumentLayoutProps = {
  title: string;
  subtitle: string;
  lastUpdated: string;
  currentVersion: string;
  plainLanguageSummary: string[];
  changelog: ChangelogEntry[];
  activePath: '/privacy' | '/terms' | '/cookies' | '/refund-policy';
  children: React.ReactNode;
};

export function LegalDocumentLayout({
  title,
  subtitle,
  lastUpdated,
  currentVersion,
  plainLanguageSummary,
  changelog,
  activePath,
  children,
}: LegalDocumentLayoutProps) {
  const navLinks = [
    { href: '/privacy', label: 'Privacy Policy' },
    { href: '/terms', label: 'Terms of Service' },
    { href: '/refund-policy', label: 'Replacement & Refund Policy' },
    { href: '/cookies', label: 'Cookie Policy' },
    { href: '/security', label: 'Trust & Security' },
  ];

  return (
    <div className="container mx-auto px-4 py-10 max-w-4xl space-y-8">
      {/* Legal Navigation Pills */}
      <nav aria-label="Legal documents" className="flex flex-wrap gap-2">
        {navLinks.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              activePath === item.href
                ? 'bg-indigo-900 text-white border-indigo-900'
                : 'bg-white text-gray-800 border-gray-200 hover:border-indigo-400'
            }`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {/* Header */}
      <header className="space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-900 text-xs font-semibold">
          <Scale className="h-3.5 w-3.5" />
          <span>Shubhdeep Enterprises | Legal &amp; Compliance</span>
        </div>
        <h1 className="text-3xl md:text-4xl font-bold">{title}</h1>
        <p className="text-slate-600 dark:text-slate-300 text-sm md:text-base">
          {subtitle}
        </p>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 pt-1">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Calendar className="h-3.5 w-3.5 text-indigo-600 dark:text-amber-400" />
            Last updated: <strong>{lastUpdated}</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-semibold">
            Version {currentVersion}
          </span>
        </div>
      </header>

      {/* Plain-Language Summary */}
      <section className="bg-amber-50 text-amber-950 border border-amber-200 rounded-2xl p-6 space-y-3">
        <h2 className="text-base font-bold uppercase tracking-wide text-amber-900">
          Plain-Language Summary (TL;DR)
        </h2>
        <ul className="space-y-1.5 text-sm list-disc list-inside">
          {plainLanguageSummary.map((point, idx) => (
            <li key={idx}>{point}</li>
          ))}
        </ul>
      </section>

      {/* Main Policy Body */}
      <article className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm space-y-6 text-sm leading-relaxed">
        {children}
      </article>

      {/* Version History / Changelog */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2.5">
          <History className="h-5 w-5 text-indigo-800" />
          <h2 className="text-lg font-bold text-gray-900">Version History &amp; Changelog</h2>
        </div>
        <div className="divide-y divide-gray-100 text-sm">
          {changelog.map((entry) => (
            <div key={entry.version} className="py-3 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-6">
              <div className="flex items-center gap-2 min-w-[170px]">
                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 text-xs font-bold">
                  {entry.version}
                </span>
                <span className="text-xs text-gray-500">{entry.date}</span>
              </div>
              <p className="text-gray-700">{entry.summary}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Dedicated Contact for Legal & Privacy Queries */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-3">
        <h2 className="text-lg font-bold text-gray-900">
          Contact for Privacy, Data &amp; Legal Enquiries
        </h2>
        <p className="text-sm text-gray-700">
          To request access, correction, or deletion of your personal data, or for any legal
          questions regarding Shubhdeep Marketplace, contact our Grievance &amp; Privacy Officer:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
          <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 flex items-center gap-2">
            <Mail className="h-4 w-4 text-indigo-700 flex-shrink-0" />
            <a
              href="mailto:shubhdeepenterprise@gmail.com?subject=Privacy%20%2F%20Legal%20Enquiry"
              className="font-semibold text-indigo-800 hover:underline truncate"
            >
              shubhdeepenterprise@gmail.com
            </a>
          </div>
          <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 flex items-center gap-2">
            <Phone className="h-4 w-4 text-indigo-700 flex-shrink-0" />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-gray-900">
              <a href="tel:9922914315" className="hover:underline">
                9922914315
              </a>
              <span className="text-gray-400">/</span>
              <a href="tel:9822438092" className="hover:underline">
                9822438092
              </a>
            </div>
          </div>
          <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 flex items-start gap-2">
            <MapPin className="h-4 w-4 text-indigo-700 flex-shrink-0 mt-0.5" />
            <span className="text-gray-700">
              Shop No 1, Nirmitee Icon, Near Raykar Nagar Bus Stop, Besides Murli Veg, Dhayari, Pune - 411041
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
