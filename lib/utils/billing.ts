import { Order } from '@/lib/types/database';

export type BillingPlanId = 'standard' | 'student_plus' | 'office_pro';
export type SubscriptionStatus = 'free' | 'active' | 'cancelled';
export type PaymentMethodType = 'upi' | 'card';

export interface BillingPlan {
  id: BillingPlanId;
  name: string;
  tagline: string;
  monthlyPrice: number;
  maxSeats: number;
  badge: string;
  comingSoon?: boolean;
  features: string[];
}

export interface PromoCodeDefinition {
  code: string;
  description: string;
  discountType: 'percent' | 'flat';
  value: number;
  minPlanPrice?: number;
}

export interface SavedPaymentMethod {
  id: string;
  type: PaymentMethodType;
  label: string;
  details: string;
  expiry?: string;
  isDefault: boolean;
  updatedAt: string;
}

export interface SeatMember {
  id: string;
  name: string;
  email: string;
  role: 'Owner' | 'Buyer' | 'Viewer';
  addedAt: string;
}

export interface BillingEvent {
  id: string;
  title: string;
  planId: BillingPlanId;
  amount: number;
  discountAmount: number;
  promoCode?: string | null;
  status: 'paid' | 'free';
  methodLabel: string;
  createdAt: string;
  razorpayPaymentId?: string | null;
}

export interface BillingProfile {
  userId: string;
  planId: BillingPlanId;
  subscriptionStatus: SubscriptionStatus;
  nextBillingDate: string | null;
  promoCode: string | null;
  paymentMethods: SavedPaymentMethod[];
  seats: SeatMember[];
  billingEvents: BillingEvent[];
  updatedAt: string;
}

export const BILLING_PLANS: BillingPlan[] = [
  {
    id: 'standard',
    name: 'Standard Pay-As-You-Go',
    tagline: 'Pay per stationery order with zero recurring fees',
    monthlyPrice: 0,
    maxSeats: 1,
    badge: 'Free Tier',
    features: [
      'Full access to notebooks, pens, art & office catalog',
      'Pay per order via Razorpay UPI / Cards or Cash on Delivery',
      'Instant client-side PDF invoices for every order',
    ],
  },
  {
    id: 'student_plus',
    name: 'Student & Home Plus',
    tagline: 'Built for students, parents, and frequent stationery buyers',
    monthlyPrice: 199,
    maxSeats: 2,
    badge: 'Coming Soon',
    comingSoon: true,
    features: [
      'Free priority local delivery across Pune on every order',
      'Up to 2 household/student buyer seats',
      'Automated monthly renewal visibility & downloadable PDF receipts',
      'Priority support on email & WhatsApp',
    ],
  },
  {
    id: 'office_pro',
    name: 'School & Office Pro',
    tagline: 'Designed for schools, coaching classes, and offices',
    monthlyPrice: 799,
    maxSeats: 5,
    badge: 'Coming Soon',
    comingSoon: true,
    features: [
      'Up to 5 team buyer seats with Owner / Buyer / Viewer roles',
      'Priority bulk quotation & GST-ready PDF invoices',
      'Dedicated WhatsApp procurement desk (9822438092)',
      'Centralized spend tracking & monthly PDF billing statements',
    ],
  },
];

export const PROMO_CODES: Record<string, PromoCodeDefinition> = {
  SHUBH10: {
    code: 'SHUBH10',
    description: '10% off monthly subscription billing',
    discountType: 'percent',
    value: 10,
  },
  STUDENT50: {
    code: 'STUDENT50',
    description: 'Flat ₹50 off paid monthly plans',
    discountType: 'flat',
    value: 50,
  },
  OFFICE15: {
    code: 'OFFICE15',
    description: '15% off School & Office Pro (₹500+ plans)',
    discountType: 'percent',
    value: 15,
    minPlanPrice: 500,
  },
};

export function getPlanById(planId: string): BillingPlan {
  return BILLING_PLANS.find((p) => p.id === planId) || BILLING_PLANS[0];
}

export function validatePromoCode(
  rawCode: string,
  planPrice: number
): { valid: boolean; promo?: PromoCodeDefinition; error?: string } {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) {
    return { valid: false, error: 'Please enter a promo code.' };
  }

  const promo = PROMO_CODES[normalized];
  if (!promo) {
    return {
      valid: false,
      error: `Invalid or expired promo code "${normalized}". Please check your code and try again.`,
    };
  }

  if (promo.minPlanPrice && planPrice > 0 && planPrice < promo.minPlanPrice) {
    return {
      valid: false,
      error: `${promo.code} applies to plans priced ₹${promo.minPlanPrice} or higher.`,
    };
  }

  return { valid: true, promo };
}

export function calculatePlanBillingTotal(
  basePrice: number,
  promoCode?: string | null
): {
  basePrice: number;
  discountAmount: number;
  finalAmount: number;
  appliedPromo: PromoCodeDefinition | null;
} {
  const safeBase = Math.max(0, Number(basePrice || 0));
  if (safeBase === 0 || !promoCode) {
    return {
      basePrice: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      appliedPromo: null,
    };
  }

  const check = validatePromoCode(promoCode, safeBase);
  if (!check.valid || !check.promo) {
    return {
      basePrice: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      appliedPromo: null,
    };
  }

  const rawDiscount =
    check.promo.discountType === 'percent'
      ? Math.round(((safeBase * check.promo.value) / 100) * 100) / 100
      : check.promo.value;

  const discountAmount = Math.min(safeBase, Math.max(0, rawDiscount));
  const finalAmount = Math.max(0, Math.round((safeBase - discountAmount) * 100) / 100);

  return {
    basePrice: safeBase,
    discountAmount,
    finalAmount,
    appliedPromo: check.promo,
  };
}

export function canRemovePaymentMethod(
  profile: Pick<BillingProfile, 'subscriptionStatus' | 'planId' | 'paymentMethods'>,
  methodId: string
): { allowed: boolean; reason?: string } {
  const exists = profile.paymentMethods.some((m) => m.id === methodId);
  if (!exists) {
    return { allowed: false, reason: 'Payment method not found.' };
  }

  const isPaidActive =
    profile.subscriptionStatus === 'active' && profile.planId !== 'standard';

  if (isPaidActive && profile.paymentMethods.length <= 1) {
    return {
      allowed: false,
      reason:
        'You cannot remove your only payment method while an active subscription is running. Add another payment method or cancel your subscription first.',
    };
  }

  return { allowed: true };
}

export type PaymentMethodInput = {
  type: PaymentMethodType;
  upiId?: string;
  cardBrand?: string;
  cardLast4?: string;
  expiry?: string;
  makeDefault?: boolean;
};

export function validatePaymentMethodInput(input: PaymentMethodInput): {
  valid: boolean;
  label?: string;
  details?: string;
  expiry?: string;
  error?: string;
} {
  if (input.type === 'upi') {
    const upi = (input.upiId || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,}@[a-z0-9]{2,}$/i.test(upi)) {
      return {
        valid: false,
        error: 'Enter a valid UPI ID (for example, name@okicici or mobile@ybl).',
      };
    }
    return {
      valid: true,
      label: 'UPI Autopay / Razorpay',
      details: upi,
    };
  }

  const brand = (input.cardBrand || 'Card').trim();
  const last4 = (input.cardLast4 || '').trim();
  const expiry = (input.expiry || '').trim();

  if (!/^\d{4}$/.test(last4)) {
    return {
      valid: false,
      error: 'For your security, enter only the last 4 digits of your card.',
    };
  }

  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
    return {
      valid: false,
      error: 'Enter card expiry in MM/YY format (for example, 08/29).',
    };
  }

  return {
    valid: true,
    label: `${brand} ending in ${last4}`,
    details: `•••• •••• •••• ${last4}`,
    expiry,
  };
}

export function getNextMonthIsoDate(from = new Date()): string {
  const next = new Date(from.getTime());
  next.setDate(next.getDate() + 30);
  return next.toISOString();
}

export function createDefaultBillingProfile(userId: string, email?: string | null): BillingProfile {
  const now = new Date().toISOString();
  return {
    userId,
    planId: 'standard',
    subscriptionStatus: 'free',
    nextBillingDate: null,
    promoCode: null,
    paymentMethods: [],
    seats: [
      {
        id: 'owner-seat',
        name: email ? email.split('@')[0] : 'Account Owner',
        email: email || 'customer@shubhdeep.local',
        role: 'Owner',
        addedAt: now,
      },
    ],
    billingEvents: [],
    updatedAt: now,
  };
}

export function computeBillingMetrics(orders: Order[], profile: BillingProfile) {
  const nonCancelled = orders.filter((o) => o.status !== 'cancelled');
  const totalSpent = nonCancelled.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const paidOrdersCount = nonCancelled.filter((o) => o.payment_status === 'paid').length;
  const codOrdersCount = nonCancelled.filter((o) => o.payment_status === 'cod').length;
  const currentPlan = getPlanById(profile.planId);

  return {
    totalOrders: orders.length,
    activeOrders: nonCancelled.length,
    totalSpent: Math.round(totalSpent * 100) / 100,
    paidOrdersCount,
    codOrdersCount,
    invoiceCount: orders.length + profile.billingEvents.length,
    seatsUsed: profile.seats.length,
    maxSeats: currentPlan.maxSeats,
  };
}
