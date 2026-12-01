import { ShieldCheck } from 'lucide-react';

export function PaymentBadges() {
  return (
    <div className="space-y-2.5 pt-3 border-t border-gray-200">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
        <ShieldCheck className="h-4 w-4 text-emerald-600 flex-shrink-0" />
        <span>Accepted Payment Methods</span>
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="Accepted payment methods">
        {/* UPI Badge */}
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-bold text-gray-800">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
            <path fill="#097939" d="M6 4l8 8-8 8V4z" />
            <path fill="#ED752E" d="M11 4l8 8-8 8v-4l4-4-4-4V4z" />
          </svg>
          UPI
        </span>

        {/* Visa Badge */}
        <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-extrabold tracking-wider text-indigo-900">
          VISA
        </span>

        {/* Mastercard Badge */}
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-bold text-gray-800">
          <svg viewBox="0 0 28 18" className="h-3.5 w-5" aria-hidden="true">
            <circle cx="10" cy="9" r="7" fill="#EB001B" />
            <circle cx="18" cy="9" r="7" fill="#F79E1B" fillOpacity="0.88" />
          </svg>
          Mastercard
        </span>

        {/* RuPay Badge */}
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-bold text-slate-800">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
            <path fill="#1E3A8A" d="M4 5h10l-4 7H4z" />
            <path fill="#EA580C" d="M10 12h10l-4 7H6z" />
          </svg>
          RuPay
        </span>

        {/* Razorpay & NetBanking */}
        <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-semibold text-blue-900">
          Razorpay
        </span>

        {/* Cash on Delivery */}
        <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-semibold text-emerald-800">
          Cash on Delivery
        </span>
      </div>
    </div>
  );
}
