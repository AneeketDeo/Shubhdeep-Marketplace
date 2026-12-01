import { ShieldCheck } from 'lucide-react';

type PaymentBadgesProps = {
  variant?: 'light' | 'dark';
  showHeader?: boolean;
};

export function PaymentBadges({
  variant = 'light',
  showHeader = true,
}: PaymentBadgesProps) {
  const isDark = variant === 'dark';
  const pillClass = isDark
    ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-100'
    : 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-slate-50 text-[11px] font-bold text-gray-800';

  return (
    <div
      className={
        showHeader
          ? `space-y-2.5 ${isDark ? '' : 'pt-3 border-t border-gray-200'}`
          : ''
      }
    >
      {showHeader && (
        <div
          className={`flex items-center gap-1.5 text-xs font-semibold ${
            isDark ? 'text-slate-300' : 'text-gray-700'
          }`}
        >
          <ShieldCheck
            className={`h-4 w-4 flex-shrink-0 ${
              isDark ? 'text-emerald-400' : 'text-emerald-600'
            }`}
          />
          <span>Accepted Payment Methods</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2" aria-label="Accepted payment methods">
        {/* UPI Badge */}
        <span className={pillClass}>
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
            <path fill="#097939" d="M6 4l8 8-8 8V4z" />
            <path fill="#ED752E" d="M11 4l8 8-8 8v-4l4-4-4-4V4z" />
          </svg>
          UPI
        </span>

        {/* Visa Badge */}
        <span
          className={`${pillClass} tracking-wider ${
            isDark ? 'text-sky-300' : 'text-indigo-900'
          }`}
        >
          VISA
        </span>

        {/* Mastercard Badge */}
        <span className={pillClass}>
          <svg viewBox="0 0 28 18" className="h-3.5 w-5" aria-hidden="true">
            <circle cx="10" cy="9" r="7" fill="#EB001B" />
            <circle cx="18" cy="9" r="7" fill="#F79E1B" fillOpacity="0.88" />
          </svg>
          Mastercard
        </span>

        {/* RuPay Badge */}
        <span className={pillClass}>
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
            <path fill="#1E3A8A" d="M4 5h10l-4 7H4z" />
            <path fill="#EA580C" d="M10 12h10l-4 7H6z" />
          </svg>
          RuPay
        </span>

        {/* Razorpay */}
        <span
          className={`${pillClass} ${isDark ? 'text-blue-300' : 'text-blue-900'}`}
        >
          Razorpay
        </span>

        {/* Cash on Delivery */}
        <span
          className={`${pillClass} ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}
        >
          Cash on Delivery
        </span>
      </div>
    </div>
  );
}
