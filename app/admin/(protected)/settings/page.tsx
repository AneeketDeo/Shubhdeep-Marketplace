'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppAuth } from '@/components/Providers';

type EmailTransportStatus = {
  preference: string;
  gmailConfigured: boolean;
  resendConfigured: boolean;
  activeOrder: string[];
};

export default function AdminSettingsPage() {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [emailStatus, setEmailStatus] = useState<EmailTransportStatus | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetch('/api/admin/settings').then((r) => r.json()),
      fetch('/api/admin/email-status')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([paymentData, mailData]) => {
        if (!mounted) return;
        setEnabled(typeof paymentData?.enabled === 'boolean' ? paymentData.enabled : true);
        if (mailData) setEmailStatus(mailData);
      })
      .finally(() => mounted && setLoading(false));

    return () => {
      mounted = false;
    };
  }, []);

  const toggle = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const data = await res.json();
      if (data.ok) {
        setEnabled(!!data.enabled);
        showToast(`Razorpay ${data.enabled ? 'enabled' : 'disabled'}`, {
          type: 'success',
        });
        router.refresh();
      } else {
        showToast(data.error || 'Failed to update settings', { type: 'error' });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <h1 className="text-2xl sm:text-3xl font-bold mb-6">Settings</h1>
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 max-w-lg shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              Razorpay (Online Payment)
            </h2>
            <p className="text-sm text-gray-600 mt-1">
              Enable or disable Razorpay checkout option for customers.
            </p>
          </div>
          <div>
            {loading ? (
              <span className="text-gray-900 text-sm">Loading…</span>
            ) : (
              <label className="inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={toggle}
                  disabled={saving}
                  className="h-5 w-5 text-indigo-700 rounded"
                />
              </label>
            )}
          </div>
        </div>
      </div>

      {/* Email Delivery Providers Status */}
      <div className="mt-6 bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 max-w-2xl shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">
            Email Delivery (Gmail App Password &amp; Resend)
          </h2>
          <p className="text-sm text-gray-600 mt-1">
            Order confirmations, shipping updates, cancellations, and contact inquiries support
            both Google Gmail App Password SMTP (no custom domain needed) and Resend.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-semibold text-gray-900">Google Gmail SMTP</span>
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                  emailStatus?.gmailConfigured
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-gray-200 text-gray-700'
                }`}
              >
                {emailStatus?.gmailConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
            <p className="text-xs text-gray-600">
              Works directly with any @gmail.com account using a 16-character Google App Password.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-semibold text-gray-900">Resend</span>
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                  emailStatus?.resendConfigured
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-gray-200 text-gray-700'
                }`}
              >
                {emailStatus?.resendConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
            <p className="text-xs text-gray-600">
              Recommended once your custom domain DNS records are verified.
            </p>
          </div>
        </div>

        {emailStatus && (
          <p className="text-xs text-gray-700">
            <strong>Active fallback priority:</strong>{' '}
            {emailStatus.activeOrder.length > 0
              ? emailStatus.activeOrder.map((p) => (p === 'gmail' ? 'Gmail SMTP' : 'Resend')).join(' -> ')
              : 'None configured (emails are logged in Audit Logs)'}{' '}
            (mode: {emailStatus.preference})
          </p>
        )}
      </div>
    </div>
  );
}
