'use client';

import { useState, useMemo } from 'react';
import Script from 'next/script';
import Link from 'next/link';
import {
  CreditCard,
  FileDown,
  Sparkles,
  Tag,
  Users,
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Trash2,
  Edit3,
  ShieldCheck,
  XCircle,
  Loader2,
  Star,
} from 'lucide-react';
import { Order } from '@/lib/types/database';
import {
  BILLING_PLANS,
  BillingPlanId,
  BillingProfile,
  PaymentMethodType,
  SavedPaymentMethod,
  calculatePlanBillingTotal,
  canRemovePaymentMethod,
  computeBillingMetrics,
  getPlanById,
} from '@/lib/utils/billing';
import {
  downloadBillingEventInvoicePdf,
  downloadOrderInvoicePdf,
} from '@/lib/utils/invoice';
import {
  addOrUpdatePaymentMethod,
  addTeamSeatMember,
  applyBillingPromoCode,
  cancelSubscription,
  changeBillingPlan,
  removeBillingPromoCode,
  removePaymentMethod,
  removeTeamSeatMember,
  setDefaultPaymentMethod,
} from '@/lib/actions/billing';
import { runRazorpayCheckoutFlow } from '@/lib/utils/razorpayClient';
import { useAppAuth } from '@/components/Providers';
import { ProcessingModal } from '@/components/ProcessingModal';

type BillingClientProps = {
  initialProfile: BillingProfile;
  orders: Order[];
  userEmail: string;
  razorpayEnabled: boolean;
};

export function BillingClient({
  initialProfile,
  orders,
  userEmail,
  razorpayEnabled,
}: BillingClientProps) {
  const { showToast } = useAppAuth();
  const [profile, setProfile] = useState<BillingProfile>(initialProfile);

  // Plan switching UI
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planBusyId, setPlanBusyId] = useState<BillingPlanId | null>(null);

  // Payment method form
  const [showMethodForm, setShowMethodForm] = useState(false);
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [methodType, setMethodType] = useState<PaymentMethodType>('upi');
  const [upiId, setUpiId] = useState('');
  const [cardBrand, setCardBrand] = useState('Visa');
  const [cardLast4, setCardLast4] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [makeDefault, setMakeDefault] = useState(true);
  const [methodBusy, setMethodBusy] = useState(false);

  // Promo code
  const [promoInput, setPromoInput] = useState(initialProfile.promoCode || '');
  const [promoBusy, setPromoBusy] = useState(false);

  // Team seats
  const [showSeatForm, setShowSeatForm] = useState(false);
  const [seatName, setSeatName] = useState('');
  const [seatEmail, setSeatEmail] = useState('');
  const [seatRole, setSeatRole] = useState<'Buyer' | 'Viewer'>('Buyer');
  const [seatBusy, setSeatBusy] = useState(false);

  // Cancel confirmation
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);

  // PDF generation & processing modal
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [processingPopup, setProcessingPopup] = useState({
    open: false,
    title: '',
    message: '',
  });

  const currentPlan = useMemo(() => getPlanById(profile.planId), [profile.planId]);
  const currentPricing = useMemo(
    () => calculatePlanBillingTotal(currentPlan.monthlyPrice, profile.promoCode),
    [currentPlan.monthlyPrice, profile.promoCode]
  );
  const defaultMethod = useMemo(
    () => profile.paymentMethods.find((m) => m.isDefault) || profile.paymentMethods[0] || null,
    [profile.paymentMethods]
  );
  const metrics = useMemo(() => computeBillingMetrics(orders, profile), [orders, profile]);

  const isPaidActive =
    profile.subscriptionStatus === 'active' && profile.planId !== 'standard';

  const formatDate = (iso?: string | null) => {
    if (!iso) return '-';
    return new Date(iso).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const resetMethodForm = () => {
    setEditingMethodId(null);
    setMethodType('upi');
    setUpiId('');
    setCardBrand('Visa');
    setCardLast4('');
    setCardExpiry('');
    setMakeDefault(profile.paymentMethods.length === 0);
    setShowMethodForm(false);
  };

  const openEditMethod = (method: SavedPaymentMethod) => {
    setEditingMethodId(method.id);
    setMethodType(method.type);
    if (method.type === 'upi') {
      setUpiId(method.details);
    } else {
      const brand = method.label.split(' ending in ')[0] || 'Visa';
      setCardBrand(brand);
      setCardLast4(method.details.slice(-4));
      setCardExpiry(method.expiry || '');
    }
    setMakeDefault(method.isDefault);
    setShowMethodForm(true);
  };

  const handleSavePaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setMethodBusy(true);
    try {
      const res = await addOrUpdatePaymentMethod({
        editId: editingMethodId || undefined,
        type: methodType,
        upiId,
        cardBrand,
        cardLast4,
        expiry: cardExpiry,
        makeDefault,
      });
      if (res.error || !res.profile) {
        showToast(res.error || 'Could not save payment method', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      showToast(editingMethodId ? 'Payment method updated' : 'Payment method added', {
        type: 'success',
      });
      resetMethodForm();
    } catch {
      showToast('Unable to save payment method right now', { type: 'error' });
    } finally {
      setMethodBusy(false);
    }
  };

  const handleRemoveMethod = async (methodId: string) => {
    const check = canRemovePaymentMethod(profile, methodId);
    if (!check.allowed) {
      showToast(check.reason || 'Cannot remove payment method', { type: 'error' });
      return;
    }

    setMethodBusy(true);
    try {
      const res = await removePaymentMethod(methodId);
      if (res.error || !res.profile) {
        showToast(res.error || 'Unable to remove payment method', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      showToast('Payment method removed', { type: 'info' });
    } finally {
      setMethodBusy(false);
    }
  };

  const handleSetDefault = async (methodId: string) => {
    setMethodBusy(true);
    try {
      const res = await setDefaultPaymentMethod(methodId);
      if (res.error || !res.profile) {
        showToast(res.error || 'Could not update default payment method', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      showToast('Default payment method updated', { type: 'success' });
    } finally {
      setMethodBusy(false);
    }
  };

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoBusy(true);
    try {
      const res = await applyBillingPromoCode(promoInput);
      if (res.error || !res.profile) {
        showToast(res.error || 'Invalid promo code', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      setPromoInput(res.profile.promoCode || '');
      showToast(res.message || 'Promo code applied', { type: 'success' });
    } finally {
      setPromoBusy(false);
    }
  };

  const handleRemovePromo = async () => {
    setPromoBusy(true);
    try {
      const res = await removeBillingPromoCode();
      if (res.error || !res.profile) {
        showToast(res.error || 'Could not remove promo code', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      setPromoInput('');
      showToast('Promo code removed', { type: 'info' });
    } finally {
      setPromoBusy(false);
    }
  };

  const handleSelectPlan = async (targetPlanId: BillingPlanId) => {
    const plan = getPlanById(targetPlanId);
    if (plan.comingSoon) {
      showToast(`${plan.name} is coming soon!`, { type: 'info' });
      return;
    }
    const pricing = calculatePlanBillingTotal(plan.monthlyPrice, profile.promoCode);
    setPlanBusyId(targetPlanId);

    try {
      if (targetPlanId !== 'standard' && pricing.finalAmount > 0 && razorpayEnabled) {
        const paymentResult = await runRazorpayCheckoutFlow({
          amount: pricing.finalAmount,
          customerName: profile.seats[0]?.name || 'Customer',
          customerEmail: userEmail,
          customerPhone: '9922914315',
          description: `${plan.name} Subscription`,
          onStageChange: (stage) => {
            if (stage === 'creating_order') {
              setProcessingPopup({
                open: true,
                title: 'Preparing Plan Checkout',
                message: `Setting up secure Razorpay payment for ${plan.name}...`,
              });
            } else if (stage === 'awaiting_payment') {
              setProcessingPopup({ open: false, title: '', message: '' });
            } else if (stage === 'verifying_payment') {
              setProcessingPopup({
                open: true,
                title: 'Activating Subscription',
                message: 'Verifying payment signature and activating your plan...',
              });
            }
          },
        });

        const res = await changeBillingPlan({
          planId: targetPlanId,
          razorpayOrderId: paymentResult.razorpay_order_id,
          razorpayPaymentId: paymentResult.razorpay_payment_id,
          razorpaySignature: paymentResult.razorpay_signature,
        });

        setProcessingPopup({ open: false, title: '', message: '' });
        if (res.error || !res.profile) {
          showToast(res.error || 'Failed to activate plan', { type: 'error' });
          return;
        }
        setProfile(res.profile);
        setShowPlanModal(false);
        showToast(`Switched to ${plan.name}!`, { type: 'success' });
        return;
      }

      setProcessingPopup({
        open: true,
        title: 'Updating Your Plan',
        message: `Applying ${plan.name} settings to your account...`,
      });
      const res = await changeBillingPlan({ planId: targetPlanId });
      setProcessingPopup({ open: false, title: '', message: '' });

      if (res.error || !res.profile) {
        showToast(res.error || 'Could not update plan', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      setShowPlanModal(false);
      showToast(`Plan updated to ${plan.name}`, { type: 'success' });
    } catch (err: unknown) {
      setProcessingPopup({ open: false, title: '', message: '' });
      const msg = err instanceof Error ? err.message : 'Unable to switch plan';
      showToast(msg, { type: msg.toLowerCase().includes('cancel') ? 'info' : 'error' });
    } finally {
      setPlanBusyId(null);
    }
  };

  const handleCancelSubscription = async () => {
    setCancelBusy(true);
    try {
      const res = await cancelSubscription();
      if (res.error || !res.profile) {
        showToast(res.error || 'Unable to cancel subscription', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      setConfirmCancel(false);
      showToast('Subscription cancelled. Future automatic charges are stopped.', {
        type: 'info',
      });
    } finally {
      setCancelBusy(false);
    }
  };

  const handleAddSeat = async (e: React.FormEvent) => {
    e.preventDefault();
    setSeatBusy(true);
    try {
      const res = await addTeamSeatMember({
        name: seatName,
        email: seatEmail,
        role: seatRole,
      });
      if (res.error || !res.profile) {
        showToast(res.error || 'Unable to add seat', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      setSeatName('');
      setSeatEmail('');
      setShowSeatForm(false);
      showToast('Team buyer seat added', { type: 'success' });
    } finally {
      setSeatBusy(false);
    }
  };

  const handleRemoveSeat = async (seatId: string) => {
    setSeatBusy(true);
    try {
      const res = await removeTeamSeatMember(seatId);
      if (res.error || !res.profile) {
        showToast(res.error || 'Unable to remove seat', { type: 'error' });
        return;
      }
      setProfile(res.profile);
      showToast('Seat removed', { type: 'info' });
    } finally {
      setSeatBusy(false);
    }
  };

  const handleDownloadOrderPdf = async (order: Order) => {
    setDownloadingId(order.id);
    try {
      await downloadOrderInvoicePdf(order);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadEventPdf = async (eventId: string) => {
    const evt = profile.billingEvents.find((e) => e.id === eventId);
    if (!evt) return;
    setDownloadingId(eventId);
    try {
      await downloadBillingEventInvoicePdf(evt, userEmail);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-6xl space-y-8">
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />
      <ProcessingModal
        open={processingPopup.open}
        title={processingPopup.title}
        message={processingPopup.message}
      />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Billing &amp; Subscriptions</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Manage your plan, saved payment methods, promo codes, team seats, and PDF invoices for{' '}
            <span className="font-semibold">{userEmail}</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/orders"
            className="px-4 py-2 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-100 text-sm font-semibold hover:bg-gray-50 dark:hover:bg-slate-700 transition"
          >
            View My Orders
          </Link>
          <button
            type="button"
            onClick={() => setShowPlanModal((v) => !v)}
            className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 transition inline-flex items-center gap-1.5"
          >
            <Sparkles className="h-4 w-4" />
            {showPlanModal ? 'Close Plans' : 'Upgrade / Change Plan'}
          </button>
        </div>
      </div>

      {/* 1. Plan Details & 2. Next Upcoming Payment */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
                  Current Plan
                </span>
                <span
                  className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
                    profile.subscriptionStatus === 'active'
                      ? 'bg-emerald-100 text-emerald-800'
                      : profile.subscriptionStatus === 'cancelled'
                        ? 'bg-red-100 text-red-800'
                        : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  {profile.subscriptionStatus === 'active'
                    ? 'Active Subscription'
                    : profile.subscriptionStatus === 'cancelled'
                      ? 'Cancelled'
                      : 'Pay-As-You-Go'}
                </span>
              </div>
              <h2 className="text-2xl font-bold text-gray-900 mt-2">{currentPlan.name}</h2>
              <p className="text-sm text-gray-600">{currentPlan.tagline}</p>
            </div>

            <div className="text-left sm:text-right">
              <p className="text-3xl font-extrabold text-indigo-900">
                {currentPlan.monthlyPrice === 0
                  ? 'Free'
                  : `₹${currentPricing.finalAmount.toFixed(2)}`}
                {currentPlan.monthlyPrice > 0 && (
                  <span className="text-sm font-normal text-gray-500"> / month</span>
                )}
              </p>
              {currentPricing.discountAmount > 0 && (
                <p className="text-xs text-emerald-700 font-semibold">
                  Includes {currentPricing.appliedPromo?.code} (-₹
                  {currentPricing.discountAmount.toFixed(2)})
                </p>
              )}
              <p className="text-xs text-gray-500 mt-1">
                Next billing date:{' '}
                <strong className="text-gray-800">
                  {isPaidActive ? formatDate(profile.nextBillingDate) : 'No recurring charge'}
                </strong>
              </p>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2.5">
              Included Plan Features
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-gray-700">
              {currentPlan.features.map((feat) => (
                <li key={feat} className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
            <p className="text-xs text-gray-500">
              Seat Allowance: <strong>{metrics.seatsUsed}</strong> of{' '}
              <strong>{metrics.maxSeats}</strong> buyer seat(s) used
            </p>
            <button
              type="button"
              onClick={() => setShowPlanModal((v) => !v)}
              className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 transition inline-flex items-center gap-1.5"
            >
              <Sparkles className="h-4 w-4" />
              Upgrade or Change Plan
            </button>
          </div>
        </section>

        {/* Next Payment Card */}
        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-gray-900">Next Payment</h2>
                <p className="text-xs text-gray-500">Upcoming scheduled charge</p>
              </div>
            </div>

            {isPaidActive ? (
              <div className="space-y-3 pt-2 text-sm">
                <div className="bg-slate-50 border border-gray-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Amount Due</span>
                    <span className="font-bold text-indigo-900 text-base">
                      ₹{currentPricing.finalAmount.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Scheduled Date</span>
                    <span className="font-semibold text-gray-900">
                      {formatDate(profile.nextBillingDate)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-600">Payment Method</span>
                    <span className="font-semibold text-gray-900 text-right truncate">
                      {defaultMethod ? `${defaultMethod.label}` : 'Razorpay Online'}
                    </span>
                  </div>
                  {defaultMethod && (
                    <p className="text-xs text-gray-500 text-right">{defaultMethod.details}</p>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  Promo discounts stay reflected on your upcoming cycle total automatically.
                </p>
              </div>
            ) : profile.subscriptionStatus === 'cancelled' ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-900 space-y-1.5">
                <p className="font-semibold">Automatic Payments Stopped</p>
                <p className="text-xs text-red-800">
                  Your {currentPlan.name} renewal is cancelled. No upcoming automatic charge will
                  be made.
                </p>
              </div>
            ) : (
              <div className="bg-slate-50 border border-gray-200 rounded-xl p-4 text-sm text-gray-700 space-y-1.5">
                <p className="font-semibold text-gray-900">No Upcoming Recurring Charge</p>
                <p className="text-xs text-gray-600">
                  You are on the free Pay-As-You-Go plan. You are only charged when you place a
                  stationery order.
                </p>
              </div>
            )}
          </div>

          <Link
            href="/security"
            className="text-xs text-indigo-700 hover:underline inline-flex items-center gap-1"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Protected by Razorpay PCI-DSS Level 1 security
          </Link>
        </section>
      </div>

      {/* Expandable Plan Switcher */}
      {showPlanModal && (
        <section className="bg-white text-gray-900 border-2 border-indigo-200 rounded-2xl p-6 shadow-md space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Choose Your Billing Plan</h2>
              <p className="text-sm text-gray-600">
                Compare available plans. Paid tier upgrades are marked Coming Soon.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPlanModal(false)}
              className="text-sm font-semibold text-gray-500 hover:text-gray-800"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {BILLING_PLANS.map((plan) => {
              const isCurrent =
                profile.planId === plan.id && profile.subscriptionStatus !== 'cancelled';
              const pricing = calculatePlanBillingTotal(plan.monthlyPrice, profile.promoCode);
              const busy = planBusyId === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl border p-5 flex flex-col justify-between space-y-4 ${
                    isCurrent
                      ? 'border-indigo-700 bg-indigo-50/40'
                      : 'border-gray-200 bg-white'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
                          plan.comingSoon
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-indigo-100 text-indigo-900'
                        }`}
                      >
                        {plan.comingSoon ? 'Coming Soon' : plan.badge}
                      </span>
                      {isCurrent && (
                        <span className="text-xs font-bold text-emerald-700">Current</span>
                      )}
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-gray-900">{plan.name}</h3>
                      <p className="text-xs text-gray-600 mt-0.5">{plan.tagline}</p>
                    </div>
                    <div>
                      <p className="text-2xl font-extrabold text-indigo-900">
                        {plan.monthlyPrice === 0 ? '₹0' : `₹${pricing.finalAmount.toFixed(0)}`}
                        <span className="text-xs font-normal text-gray-500"> / month</span>
                      </p>
                      {pricing.discountAmount > 0 && (
                        <p className="text-xs text-emerald-700 font-medium">
                          Original ₹{plan.monthlyPrice} (saving ₹{pricing.discountAmount.toFixed(0)})
                        </p>
                      )}
                    </div>
                    <ul className="space-y-1.5 text-xs text-gray-700">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5 flex-shrink-0" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent || Boolean(plan.comingSoon) || planBusyId !== null}
                    onClick={() => handleSelectPlan(plan.id)}
                    className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-1.5 ${
                      isCurrent || plan.comingSoon
                        ? 'bg-gray-200 text-gray-600 cursor-not-allowed'
                        : 'bg-indigo-900 text-white hover:bg-indigo-800 disabled:bg-gray-400'
                    }`}
                  >
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isCurrent
                      ? 'Active Plan'
                      : plan.comingSoon
                        ? 'Coming Soon'
                        : plan.monthlyPrice === 0
                          ? 'Switch to Free Plan'
                          : `Select ${plan.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Payment Methods & 4. Promo Code */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-indigo-50 text-indigo-800">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900">Payment Methods Used</h2>
                <p className="text-xs text-gray-500">
                  Manage UPI IDs or masked cards. Full card numbers &amp; CVVs are never stored.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (showMethodForm) resetMethodForm();
                else setShowMethodForm(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              {showMethodForm ? 'Cancel' : 'Add Payment Method'}
            </button>
          </div>

          {isPaidActive && profile.paymentMethods.length <= 1 && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5 text-xs flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-amber-700" />
              <span>
                Your active subscription requires at least one saved payment method. To remove your
                only method, add a backup method or cancel your subscription first.
              </span>
            </div>
          )}

          {showMethodForm && (
            <form
              onSubmit={handleSavePaymentMethod}
              className="bg-slate-50 border border-gray-200 rounded-xl p-4 space-y-4"
            >
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setMethodType('upi')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border ${
                    methodType === 'upi'
                      ? 'bg-indigo-900 text-white border-indigo-900'
                      : 'bg-white text-gray-700 border-gray-300'
                  }`}
                >
                  UPI ID
                </button>
                <button
                  type="button"
                  onClick={() => setMethodType('card')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border ${
                    methodType === 'card'
                      ? 'bg-indigo-900 text-white border-indigo-900'
                      : 'bg-white text-gray-700 border-gray-300'
                  }`}
                >
                  Card (Last 4 Digits)
                </button>
              </div>

              {methodType === 'upi' ? (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    UPI ID
                  </label>
                  <input
                    type="text"
                    required
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="yourname@okicici"
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Network
                    </label>
                    <select
                      value={cardBrand}
                      onChange={(e) => setCardBrand(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
                    >
                      <option value="Visa">Visa</option>
                      <option value="Mastercard">Mastercard</option>
                      <option value="RuPay">RuPay</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Last 4 Digits Only
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={4}
                      pattern="\d{4}"
                      value={cardLast4}
                      onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="4242"
                      className="w-full px-3.5 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Expiry (MM/YY)
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={5}
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      placeholder="08/29"
                      className="w-full px-3.5 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
                    />
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-gray-700">
                <input
                  type="checkbox"
                  checked={makeDefault}
                  onChange={(e) => setMakeDefault(e.target.checked)}
                />
                <span>Set as default payment method</span>
              </label>

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={methodBusy}
                  className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 disabled:bg-gray-400"
                >
                  {methodBusy
                    ? 'Saving...'
                    : editingMethodId
                      ? 'Update Method'
                      : 'Save Payment Method'}
                </button>
                <button
                  type="button"
                  onClick={resetMethodForm}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {profile.paymentMethods.length === 0 ? (
            <div className="border border-dashed border-gray-300 rounded-xl p-6 text-center text-sm text-gray-600">
              No saved payment methods yet. Add a UPI ID or card reference above, or pay directly
              at checkout with Razorpay or Cash on Delivery.
            </div>
          ) : (
            <div className="space-y-3">
              {profile.paymentMethods.map((method) => {
                const removalCheck = canRemovePaymentMethod(profile, method.id);
                return (
                  <div
                    key={method.id}
                    className="flex flex-wrap items-center justify-between gap-3 border border-gray-200 rounded-xl p-4 bg-white"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-gray-900 text-sm">
                          {method.label}
                        </span>
                        {method.isDefault && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                            <Star className="h-3 w-3" /> Default
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-600">
                        {method.details}
                        {method.expiry ? ` • Expires ${method.expiry}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!method.isDefault && (
                        <button
                          type="button"
                          disabled={methodBusy}
                          onClick={() => handleSetDefault(method.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-gray-700 hover:bg-gray-50"
                        >
                          Set Default
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={methodBusy}
                        onClick={() => openEditMethod(method)}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-gray-700 hover:bg-gray-50 inline-flex items-center gap-1"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Update
                      </button>
                      <button
                        type="button"
                        disabled={methodBusy || !removalCheck.allowed}
                        title={removalCheck.reason || 'Remove payment method'}
                        onClick={() => handleRemoveMethod(method.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Promo / Discount Code */}
        <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
              <Tag className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">Promo / Discount Code</h2>
              <p className="text-xs text-gray-500">Activate a discount on plan billing</p>
            </div>
          </div>

          <form onSubmit={handleApplyPromo} className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                placeholder="Enter promo code"
                className="flex-1 px-3.5 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900 uppercase"
              />
              <button
                type="submit"
                disabled={promoBusy}
                className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 disabled:bg-gray-400"
              >
                {promoBusy ? '...' : 'Apply'}
              </button>
            </div>
          </form>

          {profile.promoCode ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-emerald-900">Active Code: {profile.promoCode}</p>
                <p className="text-emerald-800">
                  {currentPricing.appliedPromo?.description || 'Applied to paid plan upgrades'}
                </p>
              </div>
              <button
                type="button"
                disabled={promoBusy}
                onClick={handleRemovePromo}
                className="text-red-700 font-semibold hover:underline flex-shrink-0"
              >
                Remove
              </button>
            </div>
          ) : (
            <p className="text-xs text-gray-500">
              Have a promo or discount code? Enter it above and click Apply.
            </p>
          )}
        </section>
      </div>

      {/* 5. Additional Details: Seats, Roles & Usage Metrics */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-800">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900">
                Additional Billing Details: Seats, Roles &amp; Usage
              </h2>
              <p className="text-xs text-gray-500">
                Real-time account spend metrics and authorized buyers for your plan
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={metrics.seatsUsed >= metrics.maxSeats}
            onClick={() => setShowSeatForm((v) => !v)}
            className="px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-900 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" />
            {metrics.seatsUsed >= metrics.maxSeats
              ? `Seat Limit Reached (${metrics.seatsUsed}/${metrics.maxSeats})`
              : 'Add Buyer Seat'}
          </button>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-slate-50 border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">Seats Used</p>
            <p className="text-2xl font-bold text-indigo-900 mt-1">
              {metrics.seatsUsed} / {metrics.maxSeats}
            </p>
          </div>
          <div className="bg-slate-50 border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">Total Orders</p>
            <p className="text-2xl font-bold text-gray-900 mt-1">{metrics.totalOrders}</p>
            <p className="text-[11px] text-gray-500">
              {metrics.paidOrdersCount} online • {metrics.codOrdersCount} COD
            </p>
          </div>
          <div className="bg-slate-50 border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">Total Order Spend</p>
            <p className="text-2xl font-bold text-gray-900 mt-1">
              ₹{metrics.totalSpent.toFixed(0)}
            </p>
          </div>
          <div className="bg-slate-50 border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">PDF Invoices Ready</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1">{metrics.invoiceCount}</p>
          </div>
        </div>

        {showSeatForm && (
          <form
            onSubmit={handleAddSeat}
            className="bg-slate-50 border border-gray-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={seatName}
                onChange={(e) => setSeatName(e.target.value)}
                placeholder="Buyer name"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={seatEmail}
                onChange={(e) => setSeatEmail(e.target.value)}
                placeholder="colleague@school.edu"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Role</label>
              <select
                value={seatRole}
                onChange={(e) => setSeatRole(e.target.value as 'Buyer' | 'Viewer')}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-sm text-gray-900"
              >
                <option value="Buyer">Buyer (Place Orders)</option>
                <option value="Viewer">Viewer (Download Invoices)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={seatBusy}
              className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 disabled:bg-gray-400"
            >
              {seatBusy ? 'Adding...' : 'Save Seat'}
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="py-2 pr-4">Member</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {profile.seats.map((seat) => (
                <tr key={seat.id}>
                  <td className="py-2.5 pr-4 font-semibold text-gray-900">{seat.name}</td>
                  <td className="py-2.5 pr-4 text-gray-600">{seat.email}</td>
                  <td className="py-2.5 pr-4">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800">
                      {seat.role}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    {seat.role === 'Owner' ? (
                      <span className="text-xs text-gray-400">Primary</span>
                    ) : (
                      <button
                        type="button"
                        disabled={seatBusy}
                        onClick={() => handleRemoveSeat(seat.id)}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6. Billing History & PDF Invoices */}
      <section className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Billing History &amp; PDF Invoices</h2>
            <p className="text-xs text-gray-500">
              Download PDF receipts for past orders and subscription charges for expense or GST
              reporting.
            </p>
          </div>
          <span className="text-xs font-semibold text-indigo-800 bg-indigo-50 px-3 py-1 rounded-full">
            Format: PDF
          </span>
        </div>

        {profile.billingEvents.length === 0 && orders.length === 0 ? (
          <div className="border border-dashed border-gray-300 rounded-xl p-8 text-center text-sm text-gray-600">
            No charges recorded yet. Once you place an order or activate a plan, PDF invoices will
            appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Description</th>
                  <th className="py-2.5 pr-4">Payment / Status</th>
                  <th className="py-2.5 pr-4 text-right">Amount</th>
                  <th className="py-2.5 text-right">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {profile.billingEvents.map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-3 pr-4 text-gray-600 whitespace-nowrap">
                      {formatDate(evt.createdAt)}
                    </td>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-gray-900">{evt.title}</p>
                      <p className="text-xs text-gray-500">
                        {evt.methodLabel}
                        {evt.promoCode ? ` • Code: ${evt.promoCode}` : ''}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                        {evt.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-right font-bold text-gray-900 whitespace-nowrap">
                      ₹{Number(evt.amount).toFixed(2)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        disabled={downloadingId === evt.id}
                        onClick={() => handleDownloadEventPdf(evt.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-900 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        {downloadingId === evt.id ? 'Generating...' : 'PDF'}
                      </button>
                    </td>
                  </tr>
                ))}

                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="py-3 pr-4 text-gray-600 whitespace-nowrap">
                      {formatDate(order.created_at)}
                    </td>
                    <td className="py-3 pr-4">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-semibold text-indigo-900 hover:underline"
                      >
                        Order #{order.id.slice(0, 8)}
                      </Link>
                      <p className="text-xs text-gray-500">
                        {order.order_items?.length || 0} item(s) • Order Status:{' '}
                        {order.status.toUpperCase()}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          order.payment_status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {order.payment_status === 'paid' ? 'PAID (ONLINE)' : 'COD'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-right font-bold text-gray-900 whitespace-nowrap">
                      ₹{Number(order.total_amount).toFixed(2)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        disabled={downloadingId === order.id}
                        onClick={() => handleDownloadOrderPdf(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-900 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        {downloadingId === order.id ? 'Generating...' : 'PDF'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 7. Cancel Subscription */}
      <section className="bg-white text-gray-900 border border-red-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-red-50 text-red-700 mt-0.5">
              <XCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">Cancel Subscription</h2>
              <p className="text-sm text-gray-600">
                {isPaidActive
                  ? 'Stop upcoming automatic subscription renewals immediately while keeping access to your past order invoices.'
                  : profile.subscriptionStatus === 'cancelled'
                    ? 'Your subscription has already been cancelled and no future recurring charges will occur.'
                    : 'You are currently on the free Pay-As-You-Go plan with no recurring subscription to cancel.'}
              </p>
            </div>
          </div>

          {isPaidActive && !confirmCancel && (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition"
            >
              Cancel Subscription
            </button>
          )}
        </div>

        {isPaidActive && confirmCancel && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-red-900 font-medium">
              Are you sure you want to cancel <strong>{currentPlan.name}</strong> and stop future
              payments?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={cancelBusy}
                onClick={handleCancelSubscription}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:bg-gray-400"
              >
                {cancelBusy ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
              <button
                type="button"
                disabled={cancelBusy}
                onClick={() => setConfirmCancel(false)}
                className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50"
              >
                Keep Subscription
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
