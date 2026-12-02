'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Settings as SettingsIcon,
  Palette,
  Bell,
  User,
  Package,
  CreditCard,
  LogOut,
  LogIn,
  Save,
  CheckCircle2,
} from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useAppAuth } from '@/components/Providers';
import { createClient } from '@/lib/supabase/client';
import { UserProfileData } from '@/lib/utils/profile';

type SettingsClientProps = {
  isSignedIn: boolean;
  userEmail: string;
  initialProfile: UserProfileData | null;
};

export function SettingsClient({
  isSignedIn,
  userEmail,
  initialProfile,
}: SettingsClientProps) {
  const router = useRouter();
  const { refreshUser, refreshProfile, showToast } = useAppAuth();

  const [orderUpdatesEmail, setOrderUpdatesEmail] = useState(
    initialProfile?.orderUpdatesEmail ?? true
  );
  const [promoEmails, setPromoEmails] = useState(
    initialProfile?.promoEmails ?? false
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSavePreferences = async () => {
    if (!isSignedIn) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderUpdatesEmail,
          promoEmails,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data?.error || 'Failed to save preferences', { type: 'error' });
        return;
      }
      await refreshProfile();
      setSavedNotice(true);
      showToast('Settings saved successfully', { type: 'success' });
      router.refresh();
    } catch {
      showToast('Failed to save settings', { type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      await refreshUser();
      showToast('Signed out successfully', { type: 'info' });
      router.push('/');
      router.refresh();
    } catch {
      showToast('Failed to sign out', { type: 'error' });
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight flex items-center gap-2.5">
          <SettingsIcon className="h-7 w-7 text-primary-deep dark:text-indigo-300" />
          Account &amp; Display Settings
        </h1>
        <p className="text-sm text-gray-600 dark:text-slate-300 mt-1">
          Configure Dark Mode appearance, communication preferences, and account shortcuts.
        </p>
      </div>

      <div className="space-y-6">
        {/* Appearance / Dark Mode Section */}
        <section className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
          <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-1">
            <Palette className="h-5 w-5 text-primary-deep dark:text-amber-400" />
            Appearance
          </h2>
          <p className="text-xs text-gray-600 dark:text-slate-300 mb-4">
            Switch between bright daytime reading mode and dark slate theme across the storefront.
          </p>
          <ThemeToggle variant="card" />
        </section>

        {/* Notifications & Communication */}
        <section className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
          <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-1">
            <Bell className="h-5 w-5 text-primary-deep dark:text-indigo-300" />
            Notifications &amp; Account Preferences
          </h2>
          <p className="text-xs text-gray-600 dark:text-slate-300 mb-4">
            {isSignedIn
              ? `Signed in as ${userEmail}. Choose which updates you receive.`
              : 'Sign in to sync your order alert and promotional email preferences.'}
          </p>

          {isSignedIn ? (
            <div className="space-y-3">
              {savedNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Preferences updated cleanly.</span>
                </div>
              )}

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800/60 transition">
                <input
                  type="checkbox"
                  checked={orderUpdatesEmail}
                  onChange={(e) => setOrderUpdatesEmail(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-700 focus:ring-indigo-500"
                />
                <div>
                  <span className="block text-sm font-semibold text-gray-900 dark:text-white">
                    Order &amp; Dispatch Updates
                  </span>
                  <span className="block text-xs text-gray-600 dark:text-slate-400">
                    Receive confirmation invoices, dispatch notices, and delivery updates.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800/60 transition">
                <input
                  type="checkbox"
                  checked={promoEmails}
                  onChange={(e) => setPromoEmails(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-700 focus:ring-indigo-500"
                />
                <div>
                  <span className="block text-sm font-semibold text-gray-900 dark:text-white">
                    Seasonal Value Kits &amp; Promo Codes
                  </span>
                  <span className="block text-xs text-gray-600 dark:text-slate-400">
                    Get notified about back-to-school bundles and stationery promo drops.
                  </span>
                </div>
              </label>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={handleSavePreferences}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-deep hover:bg-primary-container text-white text-xs sm:text-sm font-semibold transition disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </div>
          ) : (
            <Link
              href="/auth/login?redirect=/settings"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary-deep hover:bg-primary-container text-white text-sm font-semibold transition"
            >
              <LogIn className="h-4 w-4" />
              Sign In to Manage Preferences
            </Link>
          )}
        </section>

        {/* Quick Account Destinations & Session */}
        <section className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
          <h2 className="text-base font-bold text-gray-900 dark:text-white mb-4">
            Account Destinations
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <Link
              href="/profile"
              className="flex items-center gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-slate-600 transition"
            >
              <User className="h-5 w-5 text-primary-deep dark:text-indigo-300" />
              <div>
                <span className="block text-sm font-semibold text-gray-900 dark:text-white">
                  User Profile
                </span>
                <span className="block text-xs text-gray-500 dark:text-slate-400">
                  Photo &amp; details
                </span>
              </div>
            </Link>

            <Link
              href="/orders"
              className="flex items-center gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-slate-600 transition"
            >
              <Package className="h-5 w-5 text-primary-deep dark:text-indigo-300" />
              <div>
                <span className="block text-sm font-semibold text-gray-900 dark:text-white">
                  Orders
                </span>
                <span className="block text-xs text-gray-500 dark:text-slate-400">
                  Track deliveries
                </span>
              </div>
            </Link>

            <Link
              href="/billing"
              className="flex items-center gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-slate-600 transition"
            >
              <CreditCard className="h-5 w-5 text-primary-deep dark:text-indigo-300" />
              <div>
                <span className="block text-sm font-semibold text-gray-900 dark:text-white">
                  Billing
                </span>
                <span className="block text-xs text-gray-500 dark:text-slate-400">
                  Cards &amp; plans
                </span>
              </div>
            </Link>
          </div>

          {isSignedIn && (
            <div className="pt-3 border-t border-gray-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-semibold transition"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
