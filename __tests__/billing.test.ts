import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BILLING_PLANS,
  BillingProfile,
  calculatePlanBillingTotal,
  canRemovePaymentMethod,
  computeBillingMetrics,
  createDefaultBillingProfile,
  validatePaymentMethodInput,
  validatePromoCode,
} from '@/lib/utils/billing';
import { Order } from '@/lib/types/database';

const mocks = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  adminFromMock: vi.fn(),
  revalidatePathMock: vi.fn(),
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: mocks.getCurrentUserMock,
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: mocks.adminFromMock,
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mocks.revalidatePathMock,
}));

import {
  applyBillingPromoCode,
  cancelSubscription,
  changeBillingPlan,
  removePaymentMethod,
} from '@/lib/actions/billing';

describe('Billing Checklist: Plans, Promos, Guardrails & Metrics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates promo codes and calculates plan discounts accurately', () => {
    expect(validatePromoCode('shubh10', 199).valid).toBe(true);
    expect(validatePromoCode('INVALID', 199).valid).toBe(false);
    expect(validatePromoCode('OFFICE15', 199).valid).toBe(false);
    expect(validatePromoCode('OFFICE15', 799).valid).toBe(true);

    const plusWithShubh10 = calculatePlanBillingTotal(199, 'SHUBH10');
    expect(plusWithShubh10.discountAmount).toBe(19.9);
    expect(plusWithShubh10.finalAmount).toBe(179.1);

    const plusWithFlat = calculatePlanBillingTotal(199, 'STUDENT50');
    expect(plusWithFlat.discountAmount).toBe(50);
    expect(plusWithFlat.finalAmount).toBe(149);

    const proWithOffice15 = calculatePlanBillingTotal(799, 'OFFICE15');
    expect(proWithOffice15.discountAmount).toBe(119.85);
    expect(proWithOffice15.finalAmount).toBe(679.15);
  });

  it('validates UPI and masked last-4 card inputs without raw card numbers', () => {
    expect(
      validatePaymentMethodInput({ type: 'upi', upiId: 'Buyer.Shop@okicici' })
    ).toMatchObject({
      valid: true,
      label: 'UPI Autopay / Razorpay',
      details: 'buyer.shop@okicici',
    });

    expect(validatePaymentMethodInput({ type: 'upi', upiId: 'not-a-upi' }).valid).toBe(false);

    expect(
      validatePaymentMethodInput({
        type: 'card',
        cardBrand: 'Visa',
        cardLast4: '4242',
        expiry: '08/29',
      })
    ).toMatchObject({
      valid: true,
      label: 'Visa ending in 4242',
      details: '•••• •••• •••• 4242',
      expiry: '08/29',
    });

    expect(
      validatePaymentMethodInput({
        type: 'card',
        cardBrand: 'Visa',
        cardLast4: '4111111111111111',
        expiry: '08/29',
      }).valid
    ).toBe(false);
  });

  it('prevents removing the last payment method when a paid subscription is active', () => {
    const activeProfile: BillingProfile = {
      ...createDefaultBillingProfile('user-1', 'buyer@example.com'),
      planId: 'student_plus',
      subscriptionStatus: 'active',
      paymentMethods: [
        {
          id: 'pm-1',
          type: 'upi',
          label: 'UPI Autopay / Razorpay',
          details: 'buyer@okicici',
          isDefault: true,
          updatedAt: new Date().toISOString(),
        },
      ],
    };

    const singleGuard = canRemovePaymentMethod(activeProfile, 'pm-1');
    expect(singleGuard.allowed).toBe(false);
    expect(singleGuard.reason).toContain('cannot remove your only payment method');

    const twoMethodsProfile: BillingProfile = {
      ...activeProfile,
      paymentMethods: [
        ...activeProfile.paymentMethods,
        {
          id: 'pm-2',
          type: 'card',
          label: 'Visa ending in 4242',
          details: '•••• •••• •••• 4242',
          expiry: '09/28',
          isDefault: false,
          updatedAt: new Date().toISOString(),
        },
      ],
    };
    expect(canRemovePaymentMethod(twoMethodsProfile, 'pm-1').allowed).toBe(true);

    const freeProfile: BillingProfile = {
      ...activeProfile,
      planId: 'standard',
      subscriptionStatus: 'free',
    };
    expect(canRemovePaymentMethod(freeProfile, 'pm-1').allowed).toBe(true);
  });

  it('computes seats, order totals, and available invoice metrics', () => {
    const profile: BillingProfile = {
      ...createDefaultBillingProfile('user-1', 'admin@school.in'),
      planId: 'office_pro',
      subscriptionStatus: 'active',
      billingEvents: [
        {
          id: 'sub_1',
          title: 'School & Office Pro',
          planId: 'office_pro',
          amount: 799,
          discountAmount: 0,
          status: 'paid',
          methodLabel: 'Razorpay',
          createdAt: new Date().toISOString(),
        },
      ],
    };

    const orders: Order[] = [
      {
        id: 'ord-1',
        user_id: 'user-1',
        status: 'delivered',
        payment_status: 'paid',
        total_amount: 450,
        created_at: new Date().toISOString(),
        address_id: 'addr-1',
      },
      {
        id: 'ord-2',
        user_id: 'user-1',
        status: 'cancelled',
        payment_status: 'cod',
        total_amount: 300,
        created_at: new Date().toISOString(),
        address_id: 'addr-1',
      },
    ];

    const metrics = computeBillingMetrics(orders, profile);
    expect(BILLING_PLANS.find((p) => p.id === 'office_pro')?.maxSeats).toBe(5);
    expect(metrics.totalOrders).toBe(2);
    expect(metrics.totalSpent).toBe(450);
    expect(metrics.paidOrdersCount).toBe(1);
    expect(metrics.invoiceCount).toBe(3);
    expect(metrics.seatsUsed).toBe(1);
    expect(metrics.maxSeats).toBe(5);
  });

  it('enforces authentication and server-side guardrails on billing mutations', async () => {
    mocks.getCurrentUserMock.mockResolvedValueOnce(null);
    const unauthPromo = await applyBillingPromoCode('SHUBH10');
    expect(unauthPromo.error).toContain('sign in');

    mocks.getCurrentUserMock.mockResolvedValue({
      id: 'user-1',
      email: 'buyer@example.com',
    });

    const activeRow = {
      user_id: 'user-1',
      plan_id: 'student_plus',
      subscription_status: 'active',
      next_billing_date: new Date().toISOString(),
      promo_code: null,
      payment_methods: [
        {
          id: 'pm-only',
          type: 'upi',
          label: 'UPI Autopay / Razorpay',
          details: 'buyer@okicici',
          isDefault: true,
          updatedAt: new Date().toISOString(),
        },
      ],
      seats: [
        {
          id: 'owner-seat',
          name: 'buyer',
          email: 'buyer@example.com',
          role: 'Owner',
          addedAt: new Date().toISOString(),
        },
      ],
      billing_events: [],
      updated_at: new Date().toISOString(),
    };

    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    mocks.adminFromMock.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: activeRow, error: null }),
        }),
      }),
      upsert: upsertMock,
    });

    const removeBlocked = await removePaymentMethod('pm-only');
    expect(removeBlocked.error).toContain('only payment method');
    expect(upsertMock).not.toHaveBeenCalled();

    const cancelled = await cancelSubscription();
    expect(cancelled.error).toBeUndefined();
    expect(cancelled.profile?.subscriptionStatus).toBe('cancelled');
    expect(upsertMock).toHaveBeenCalledTimes(1);
  });

  it('marks paid tier plans as Coming Soon and blocks activating them while free tier is available', async () => {
    const standard = BILLING_PLANS.find((p) => p.id === 'standard');
    const studentPlus = BILLING_PLANS.find((p) => p.id === 'student_plus');
    const officePro = BILLING_PLANS.find((p) => p.id === 'office_pro');

    expect(standard?.comingSoon).toBeFalsy();
    expect(studentPlus?.comingSoon).toBe(true);
    expect(studentPlus?.badge).toBe('Coming Soon');
    expect(officePro?.comingSoon).toBe(true);
    expect(officePro?.badge).toBe('Coming Soon');

    const badPromo = validatePromoCode('FAKECODE', 199);
    expect(badPromo.valid).toBe(false);
    expect(badPromo.error).not.toContain('SHUBH10');

    mocks.getCurrentUserMock.mockResolvedValue({
      id: 'user-1',
      email: 'buyer@example.com',
    });
    mocks.adminFromMock.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });

    const upgradeBlocked = await changeBillingPlan({ planId: 'student_plus' });
    expect(upgradeBlocked.error).toContain('coming soon');
  });
});
