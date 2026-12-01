'use client';

import { useState } from 'react';
import {
  Mail,
  Phone,
  MapPin,
  Clock,
  CheckCircle2,
  Send,
  MessageCircle,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import { isStrictValidEmail } from '@/lib/utils/validation';

const STORE_EMAIL = 'shubhdeepenterprise@gmail.com';
const STORE_PHONE_PRIMARY = '9922914315';
const STORE_PHONE_SECONDARY = '9822438092';
const WHATSAPP_NUMBER = '919822438092';
const STORE_ADDRESS =
  'Shop No 1, Nirmitee Icon, Near Raykar Nagar Bus Stop, Besides Murli Veg, Dhayari, Pune - 411041';
const STORE_MAP_URL = 'https://maps.app.goo.gl/Hr1ThMZVZ4TDazQz6';

export default function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    deliveredViaEmail: boolean;
    mailtoUrl?: string;
    whatsappUrl: string;
  } | null>(null);

  const buildWhatsAppUrl = (customName = name, customEmail = email, customMsg = message) => {
    const parts = [
      'Hello Shubhdeep Marketplace,',
      customName.trim() ? `Name: ${customName.trim()}` : '',
      customEmail.trim() ? `Email: ${customEmail.trim()}` : '',
      customMsg.trim() ? `Message: ${customMsg.trim()}` : 'I have an inquiry about your stationery products.',
    ].filter(Boolean);
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(parts.join('\n'))}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }

    if (!isStrictValidEmail(trimmedEmail)) {
      setError('Please enter a valid email address (e.g. name@example.com).');
      return;
    }

    if (trimmedMessage.length < 5) {
      setError('Please enter a message (at least 5 characters).');
      return;
    }

    const whatsappUrl = buildWhatsAppUrl(trimmedName, trimmedEmail, trimmedMessage);
    setSubmitting(true);

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          message: trimmedMessage,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setError(data.error || 'Unable to submit message. Please try again.');
        return;
      }

      setResult({
        deliveredViaEmail: Boolean(data.deliveredViaEmail),
        mailtoUrl: data.mailtoUrl,
        whatsappUrl,
      });
      setName('');
      setEmail('');
      setMessage('');
    } catch {
      setError('Network error while sending message. You can message us directly on WhatsApp.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container mx-auto px-4 py-12 max-w-5xl space-y-10">
      <div className="text-center">
        <h1 className="text-3xl md:text-4xl font-bold mb-3">Contact Us</h1>
        <p className="text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
          Have a question about bulk stationery orders, delivery status, or product availability?
          Reach out to us via email, phone, WhatsApp, or visit our store in Dhayari, Pune.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-6">
          <h2 className="text-xl font-bold text-gray-900">Store &amp; Support Details</h2>

          <div className="space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Email Support</p>
                <a
                  href={`mailto:${STORE_EMAIL}`}
                  className="text-gray-700 hover:text-indigo-700 hover:underline"
                >
                  {STORE_EMAIL}
                </a>
                <p className="text-gray-500 text-xs">Direct inquiries &amp; bulk quotations</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700">
                <Phone className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Phone &amp; WhatsApp</p>
                <div className="flex flex-col gap-0.5">
                  <a
                    href={`tel:${STORE_PHONE_PRIMARY}`}
                    className="text-gray-700 hover:text-indigo-700 hover:underline font-medium"
                  >
                    {STORE_PHONE_PRIMARY} <span className="text-xs text-gray-500 font-normal">(Primary Call)</span>
                  </a>
                  <a
                    href={`tel:${STORE_PHONE_SECONDARY}`}
                    className="text-gray-700 hover:text-indigo-700 hover:underline font-medium"
                  >
                    {STORE_PHONE_SECONDARY}{' '}
                    <span className="text-xs text-emerald-700 font-normal">(Call &amp; WhatsApp)</span>
                  </a>
                </div>
                <p className="text-gray-500 text-xs mt-0.5">For order tracking and bulk inquiries</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Store Address</p>
                <a
                  href={STORE_MAP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-800 hover:underline inline-flex items-start gap-1"
                >
                  <span>{STORE_ADDRESS}</span>
                  <ExternalLink className="h-3.5 w-3.5 flex-shrink-0 mt-1" />
                </a>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Business Hours</p>
                <p className="text-gray-700">Monday to Sunday: 10:00 AM – 10:00 PM</p>
                <p className="text-gray-500 text-xs">Open all 7 days a week</p>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-gray-100">
            <a
              href={buildWhatsAppUrl('', '', '')}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 text-white py-3 px-4 rounded-xl font-semibold hover:bg-emerald-700 transition shadow-sm"
            >
              <MessageCircle className="h-5 w-5" />
              Send Message on WhatsApp
            </a>
          </div>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="text-xl font-bold text-gray-900 mb-4">Send a Message</h2>

          {result ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 text-center space-y-4">
              <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
              {result.deliveredViaEmail ? (
                <>
                  <p className="font-semibold text-emerald-900">
                    Email Sent to {STORE_EMAIL}!
                  </p>
                  <p className="text-sm text-emerald-800">
                    Thank you for contacting Shubhdeep Marketplace. We will reply shortly.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-emerald-900">Inquiry Prepared!</p>
                  <p className="text-sm text-emerald-800">
                    Direct email server delivery is not configured yet. Click below to send
                    directly via your Email app or WhatsApp to{' '}
                    <strong>{STORE_EMAIL}</strong> /{' '}
                    <strong>{STORE_PHONE_SECONDARY}</strong>.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                    {result.mailtoUrl && (
                      <a
                        href={result.mailtoUrl}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800"
                      >
                        <Mail className="h-4 w-4" />
                        Send via Email App
                      </a>
                    )}
                    <a
                      href={result.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Send on WhatsApp
                    </a>
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => setResult(null)}
                className="text-sm font-medium text-indigo-700 hover:underline block mx-auto"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-900 mb-1">
                  Your Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-900 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-900 mb-1">
                  Message
                </label>
                <textarea
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="How can we help you?"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 bg-indigo-900 text-white py-2.5 px-4 rounded-xl font-semibold hover:bg-indigo-800 disabled:bg-gray-400 transition inline-flex items-center justify-center gap-2"
                >
                  <Send className="h-4 w-4" />
                  {submitting ? 'Sending...' : 'Send Message'}
                </button>
                <a
                  href={buildWhatsAppUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-emerald-600 text-white py-2.5 px-4 rounded-xl font-semibold hover:bg-emerald-700 transition inline-flex items-center justify-center gap-2"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </a>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Embedded Google Map */}
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Find Us on Google Maps</h2>
            <p className="text-sm text-gray-600">{STORE_ADDRESS}</p>
          </div>
          <a
            href={STORE_MAP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline"
          >
            Open in Google Maps
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
        <div className="w-full overflow-hidden rounded-xl border border-gray-200">
          <iframe
            src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d562.5922174785861!2d73.81102841902386!3d18.454001926769962!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3bc29513e97885af%3A0xef8735e9c2a3e085!2sShubhdeep%20Stationery%20%26%20Varieties!5e0!3m2!1sen!2sin!4v1796018422002!5m2!1sen!2sin"
            className="w-full h-80 md:h-[450px] border-0"
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            title="Shubhdeep Stationery & Varieties Location Map"
          />
        </div>
      </div>
    </div>
  );
}
