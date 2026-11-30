'use client';

import { useState } from 'react';
import { Mail, Phone, MapPin, Clock, CheckCircle2, Send } from 'lucide-react';

export default function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;
    setSubmitted(true);
    setName('');
    setEmail('');
    setMessage('');
  };

  return (
    <div className="container mx-auto px-4 py-12 max-w-5xl">
      <div className="text-center mb-10">
        <h1 className="text-3xl md:text-4xl font-bold mb-3">Contact Us</h1>
        <p className="text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
          Have a question about bulk stationery orders, delivery status, or product availability?
          Reach out to our support team.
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
                  href="mailto:shubhdeepenterprise@gmail.com"
                  className="text-gray-700 hover:text-indigo-700 hover:underline"
                >
                  shubhdeepenterprise@gmail.com
                </a>
                <p className="text-gray-500 text-xs">We reply within 24 business hours</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700">
                <Phone className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Phone &amp; WhatsApp</p>
                <a
                  href="tel:8830864523"
                  className="text-gray-700 hover:text-indigo-700 hover:underline"
                >
                  8830864523
                </a>
                <p className="text-gray-500 text-xs">For order tracking and bulk inquiries</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Store Address</p>
                <p className="text-gray-700">
                  Shop No 1, Nirmitee Icon, Near Raykar nagar bus stop
                </p>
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
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="text-xl font-bold text-gray-900 mb-4">Send a Message</h2>

          {submitted ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 text-center space-y-3">
              <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
              <p className="font-semibold text-emerald-900">Message Received!</p>
              <p className="text-sm text-emerald-800">
                Thank you for contacting Shubhdeep Marketplace. Our team will get back to you soon.
              </p>
              <button
                type="button"
                onClick={() => setSubmitted(false)}
                className="text-sm font-medium text-indigo-700 hover:underline"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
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
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-indigo-900 text-white py-2.5 rounded-lg font-semibold hover:bg-indigo-800 transition inline-flex items-center justify-center gap-2"
              >
                <Send className="h-4 w-4" />
                Send Message
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
