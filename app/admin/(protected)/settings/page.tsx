'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppAuth } from '@/components/Providers';

export default function AdminSettingsPage() {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch('/api/admin/settings')
      .then((r) => r.json())
      .then((data) => {
        if (!mounted) return;
        setEnabled(typeof data.enabled === 'boolean' ? data.enabled : true);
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
    </div>
  );
}
