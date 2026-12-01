'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUser } from '@/lib/actions/auth';
import { verifyRazorpaySignature } from '@/lib/utils/razorpay';
import {
  BillingPlanId,
  BillingProfile,
  PaymentMethodInput,
  SavedPaymentMethod,
  SeatMember,
  calculatePlanBillingTotal,
  canRemovePaymentMethod,
  createDefaultBillingProfile,
  getNextMonthIsoDate,
  getPlanById,
  validatePaymentMethodInput,
  validatePromoCode,
} from '@/lib/utils/billing';

function isMissingBillingTableError(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null;
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('billing_profiles') ||
    msg.includes('does not exist')
  );
}

function normalizeBillingProfile(
  raw: Partial<BillingProfile> | null | undefined,
  userId: string,
  email?: string | null
): BillingProfile {
  const fallback = createDefaultBillingProfile(userId, email);
  if (!raw) return fallback;

  return {
    userId,
    planId: (raw.planId as BillingPlanId) || fallback.planId,
    subscriptionStatus: raw.subscriptionStatus || fallback.subscriptionStatus,
    nextBillingDate: raw.nextBillingDate ?? null,
    promoCode: raw.promoCode ?? null,
    paymentMethods: Array.isArray(raw.paymentMethods) ? raw.paymentMethods : [],
    seats: Array.isArray(raw.seats) && raw.seats.length > 0 ? raw.seats : fallback.seats,
    billingEvents: Array.isArray(raw.billingEvents) ? raw.billingEvents : [],
    updatedAt: raw.updatedAt || fallback.updatedAt,
  };
}

async function readStoredBillingProfile(
  userId: string,
  email?: string | null
): Promise<BillingProfile> {
  const adminSupabase = createAdminClient();

  const { data: row, error } = await adminSupabase
    .from('billing_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (!error) {
    if (!row) {
      return createDefaultBillingProfile(userId, email);
    }
    return normalizeBillingProfile(
      {
        userId: row.user_id,
        planId: row.plan_id,
        subscriptionStatus: row.subscription_status,
        nextBillingDate: row.next_billing_date,
        promoCode: row.promo_code,
        paymentMethods: row.payment_methods,
        seats: row.seats,
        billingEvents: row.billing_events,
        updatedAt: row.updated_at,
      },
      userId,
      email
    );
  }

  if (!isMissingBillingTableError(error)) {
    return createDefaultBillingProfile(userId, email);
  }

  // Fallback to settings key/value table when migration hasn't created billing_profiles yet
  const settingsKey = `billing_profile:${userId}`;
  const { data: settingRow } = await adminSupabase
    .from('settings')
    .select('value')
    .eq('key', settingsKey)
    .maybeSingle();

  if (settingRow?.value && typeof settingRow.value === 'object') {
    return normalizeBillingProfile(settingRow.value as Partial<BillingProfile>, userId, email);
  }

  return createDefaultBillingProfile(userId, email);
}

async function persistBillingProfile(profile: BillingProfile): Promise<void> {
  const adminSupabase = createAdminClient();
  const updated: BillingProfile = {
    ...profile,
    updatedAt: new Date().toISOString(),
  };

  const { error } = await adminSupabase.from('billing_profiles').upsert(
    {
      user_id: updated.userId,
      plan_id: updated.planId,
      subscription_status: updated.subscriptionStatus,
      next_billing_date: updated.nextBillingDate,
      promo_code: updated.promoCode,
      payment_methods: updated.paymentMethods,
      seats: updated.seats,
      billing_events: updated.billingEvents,
      updated_at: updated.updatedAt,
    },
    { onConflict: 'user_id' }
  );

  if (!error) return;

  if (!isMissingBillingTableError(error)) {
    throw new Error(error.message || 'Failed to save billing profile');
  }

  const { error: settingsError } = await adminSupabase.from('settings').upsert(
    {
      key: `billing_profile:${updated.userId}`,
      value: updated,
      updated_at: updated.updatedAt,
    },
    { onConflict: 'key' }
  );

  if (settingsError) {
    throw new Error(settingsError.message || 'Failed to save billing settings');
  }
}

export async function getBillingProfile(): Promise<{
  profile: BillingProfile | null;
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return { profile: null, error: 'Please sign in to view billing details.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  return { profile };
}

export async function addOrUpdatePaymentMethod(
  input: PaymentMethodInput & { editId?: string }
): Promise<{ profile?: BillingProfile; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to manage payment methods.' };
  }

  const validated = validatePaymentMethodInput(input);
  if (!validated.valid || !validated.label || !validated.details) {
    return { error: validated.error || 'Invalid payment method details.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const now = new Date().toISOString();

  let nextMethods = [...profile.paymentMethods];
  const shouldBeDefault = Boolean(input.makeDefault) || nextMethods.length === 0;

  if (shouldBeDefault) {
    nextMethods = nextMethods.map((m) => ({ ...m, isDefault: false }));
  }

  if (input.editId) {
    const idx = nextMethods.findIndex((m) => m.id === input.editId);
    if (idx === -1) {
      return { error: 'Payment method to update was not found.' };
    }
    const wasDefault = nextMethods[idx].isDefault;
    nextMethods[idx] = {
      ...nextMethods[idx],
      type: input.type,
      label: validated.label,
      details: validated.details,
      expiry: validated.expiry,
      isDefault: shouldBeDefault || wasDefault,
      updatedAt: now,
    };
  } else {
    const newMethod: SavedPaymentMethod = {
      id: `pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: input.type,
      label: validated.label,
      details: validated.details,
      expiry: validated.expiry,
      isDefault: shouldBeDefault,
      updatedAt: now,
    };
    nextMethods.push(newMethod);
  }

  if (!nextMethods.some((m) => m.isDefault) && nextMethods.length > 0) {
    nextMethods[0] = { ...nextMethods[0], isDefault: true };
  }

  const nextProfile: BillingProfile = {
    ...profile,
    paymentMethods: nextMethods,
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function setDefaultPaymentMethod(
  methodId: string
): Promise<{ profile?: BillingProfile; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to manage payment methods.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  if (!profile.paymentMethods.some((m) => m.id === methodId)) {
    return { error: 'Selected payment method not found.' };
  }

  const nextProfile: BillingProfile = {
    ...profile,
    paymentMethods: profile.paymentMethods.map((m) => ({
      ...m,
      isDefault: m.id === methodId,
    })),
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function removePaymentMethod(
  methodId: string
): Promise<{ profile?: BillingProfile; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to manage payment methods.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const guard = canRemovePaymentMethod(profile, methodId);
  if (!guard.allowed) {
    return { error: guard.reason || 'Cannot remove this payment method.' };
  }

  const remaining = profile.paymentMethods.filter((m) => m.id !== methodId);
  if (remaining.length > 0 && !remaining.some((m) => m.isDefault)) {
    remaining[0] = { ...remaining[0], isDefault: true };
  }

  const nextProfile: BillingProfile = {
    ...profile,
    paymentMethods: remaining,
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function applyBillingPromoCode(
  rawCode: string
): Promise<{ profile?: BillingProfile; message?: string; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to apply a promo code.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const currentPlan = getPlanById(profile.planId);
  const check = validatePromoCode(rawCode, currentPlan.monthlyPrice);
  if (!check.valid || !check.promo) {
    return { error: check.error || 'Invalid promo code.' };
  }

  const nextProfile: BillingProfile = {
    ...profile,
    promoCode: check.promo.code,
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return {
    profile: nextProfile,
    message: `Promo code ${check.promo.code} applied (${check.promo.description}).`,
  };
}

export async function removeBillingPromoCode(): Promise<{
  profile?: BillingProfile;
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to update promo settings.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const nextProfile: BillingProfile = {
    ...profile,
    promoCode: null,
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function changeBillingPlan(params: {
  planId: BillingPlanId;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
}): Promise<{ profile?: BillingProfile; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to change your plan.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const targetPlan = getPlanById(params.planId);
  if (targetPlan.id !== params.planId) {
    return { error: 'Invalid plan selected.' };
  }

  if (targetPlan.comingSoon) {
    return { error: `${targetPlan.name} is coming soon and not available yet.` };
  }

  if (targetPlan.id === 'standard') {
    const nextProfile: BillingProfile = {
      ...profile,
      planId: 'standard',
      subscriptionStatus: 'free',
      nextBillingDate: null,
    };
    await persistBillingProfile(nextProfile);
    revalidatePath('/billing');
    return { profile: nextProfile };
  }

  const pricing = calculatePlanBillingTotal(targetPlan.monthlyPrice, profile.promoCode);
  let methodLabel = 'Online / Razorpay';

  if (
    params.razorpayOrderId &&
    params.razorpayPaymentId &&
    params.razorpaySignature
  ) {
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keySecret) {
      return { error: 'Razorpay verification secret is not configured.' };
    }
    const valid = verifyRazorpaySignature(
      params.razorpayOrderId,
      params.razorpayPaymentId,
      params.razorpaySignature,
      keySecret
    );
    if (!valid) {
      return { error: 'Invalid Razorpay payment signature.' };
    }
    methodLabel = `Razorpay (${params.razorpayPaymentId.slice(-8)})`;

    // Automatically record Razorpay Checkout as an active default payment method if user had none
    if (profile.paymentMethods.length === 0) {
      profile.paymentMethods = [
        {
          id: `pm_rzp_${Date.now()}`,
          type: 'upi',
          label: 'Razorpay Verified Online Method',
          details: user.email || 'Razorpay Checkout',
          isDefault: true,
          updatedAt: new Date().toISOString(),
        },
      ];
    }
  } else {
    const defaultMethod =
      profile.paymentMethods.find((m) => m.isDefault) || profile.paymentMethods[0];
    if (!defaultMethod) {
      return {
        error:
          'Please add a payment method or complete Razorpay checkout before activating a paid plan.',
      };
    }
    methodLabel = `${defaultMethod.label} (${defaultMethod.details})`;
  }

  const now = new Date().toISOString();
  const billingEvent = {
    id: `sub_${Date.now()}`,
    title: `${targetPlan.name} (Monthly Plan)`,
    planId: targetPlan.id,
    amount: pricing.finalAmount,
    discountAmount: pricing.discountAmount,
    promoCode: pricing.appliedPromo?.code || null,
    status: pricing.finalAmount > 0 ? ('paid' as const) : ('free' as const),
    methodLabel,
    createdAt: now,
    razorpayPaymentId: params.razorpayPaymentId || null,
  };

  const nextProfile: BillingProfile = {
    ...profile,
    planId: targetPlan.id,
    subscriptionStatus: 'active',
    nextBillingDate: getNextMonthIsoDate(),
    billingEvents: [billingEvent, ...profile.billingEvents],
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function cancelSubscription(): Promise<{
  profile?: BillingProfile;
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to cancel your subscription.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  if (profile.planId === 'standard' || profile.subscriptionStatus !== 'active') {
    return { error: 'There is no active recurring subscription to cancel.' };
  }

  const nextProfile: BillingProfile = {
    ...profile,
    subscriptionStatus: 'cancelled',
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function addTeamSeatMember(input: {
  name: string;
  email: string;
  role: 'Buyer' | 'Viewer';
}): Promise<{ profile?: BillingProfile; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to manage team seats.' };
  }

  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (name.length < 2) {
    return { error: 'Please enter a valid member name.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { error: 'Please enter a valid member email address.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const plan = getPlanById(profile.planId);

  if (profile.seats.length >= plan.maxSeats) {
    return {
      error: `Your current plan allows up to ${plan.maxSeats} seat(s). Upgrade your plan to add more buyers.`,
    };
  }

  if (profile.seats.some((s) => s.email.toLowerCase() === email)) {
    return { error: 'That email address already has a seat on this account.' };
  }

  const newSeat: SeatMember = {
    id: `seat_${Date.now()}`,
    name,
    email,
    role: input.role === 'Viewer' ? 'Viewer' : 'Buyer',
    addedAt: new Date().toISOString(),
  };

  const nextProfile: BillingProfile = {
    ...profile,
    seats: [...profile.seats, newSeat],
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}

export async function removeTeamSeatMember(
  seatId: string
): Promise<{ profile?: BillingProfile; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to manage team seats.' };
  }

  const profile = await readStoredBillingProfile(user.id, user.email);
  const target = profile.seats.find((s) => s.id === seatId);
  if (!target) {
    return { error: 'Seat member not found.' };
  }
  if (target.role === 'Owner') {
    return { error: 'The primary account owner seat cannot be removed.' };
  }

  const nextProfile: BillingProfile = {
    ...profile,
    seats: profile.seats.filter((s) => s.id !== seatId),
  };

  await persistBillingProfile(nextProfile);
  revalidatePath('/billing');
  return { profile: nextProfile };
}
