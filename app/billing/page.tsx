import { requireAuth } from '@/lib/actions/auth';
import { getUserOrders } from '@/lib/actions/orders';
import { getBillingProfile } from '@/lib/actions/billing';
import { createAdminClient } from '@/lib/supabase/admin';
import { createDefaultBillingProfile } from '@/lib/utils/billing';
import { BillingClient } from '@/components/BillingClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Billing & Subscriptions — Shubhdeep Marketplace',
  description:
    'Manage saved payment methods, subscription plans, promo codes, buyer seats, and PDF invoices.',
};

async function isRazorpayEnabled(): Promise<boolean> {
  try {
    const adminSupabase = createAdminClient();
    const { data: settingRow } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', 'razorpay_enabled')
      .maybeSingle();

    if (settingRow?.value !== undefined) {
      if (typeof settingRow.value === 'string') {
        try {
          return !!JSON.parse(settingRow.value).enabled;
        } catch {
          return String(settingRow.value) === 'true';
        }
      }
      if (typeof settingRow.value === 'object' && settingRow.value !== null) {
        return !!(settingRow.value as { enabled?: boolean }).enabled;
      }
    }
  } catch {
    // Default enabled
  }
  return true;
}

export default async function BillingPage() {
  const user = await requireAuth();
  const [orders, billingResult, razorpayEnabled] = await Promise.all([
    getUserOrders(user.id),
    getBillingProfile(),
    isRazorpayEnabled(),
  ]);

  const initialProfile =
    billingResult.profile || createDefaultBillingProfile(user.id, user.email);

  return (
    <BillingClient
      initialProfile={initialProfile}
      orders={orders}
      userEmail={user.email || ''}
      razorpayEnabled={razorpayEnabled}
    />
  );
}
