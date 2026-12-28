'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CreditCard, Mail } from 'lucide-react';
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
    <div className="p-4 sm:p-6 md:p-8 space-y-5">
      <h1 className="text-2xl sm:text-3xl font-bold">Settings</h1>
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-5 max-w-lg shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <CreditCard className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-gray-900">Razorpay</h2>
              <p className="text-xs text-gray-500">Online checkout</p>
            </div>
          </div>
          <div>
            {loading ? (
              <span className="text-gray-900 text-xs">Loading…</span>
            ) : (
              <label className="inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Enable Razorpay online checkout"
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
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-5 max-w-2xl shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <span className="h-9 w-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Mail className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-gray-900">Email Delivery</h2>
            {emailStatus && (
              <p className="text-xs text-gray-500">
                {emailStatus.activeOrder.length > 0
                  ? emailStatus.activeOrder.map((p) => (p === 'gmail' ? 'Gmail' : 'Resend')).join(' → ')
                  : 'None configured'}{' '}
                ({emailStatus.preference})
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl border border-gray-200 p-3.5 bg-gray-50 flex items-center justify-between gap-2">
            <span className="font-semibold text-gray-900 text-sm">Gmail SMTP</span>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                emailStatus?.gmailConfigured
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-gray-200 text-gray-700'
              }`}
            >
              {emailStatus?.gmailConfigured ? 'Active' : 'Off'}
            </span>
          </div>

          <div className="rounded-xl border border-gray-200 p-3.5 bg-gray-50 flex items-center justify-between gap-2">
            <span className="font-semibold text-gray-900 text-sm">Resend</span>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                emailStatus?.resendConfigured
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-gray-200 text-gray-700'
              }`}
            >
              {emailStatus?.resendConfigured ? 'Active' : 'Off'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
