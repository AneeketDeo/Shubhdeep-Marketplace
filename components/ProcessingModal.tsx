'use client';

import { Loader2, ShieldCheck } from 'lucide-react';

type ProcessingModalProps = {
  open: boolean;
  title?: string;
  message?: string;
};

export function ProcessingModal({
  open,
  title = 'Processing Your Order',
  message = 'Please wait while we confirm your order details...',
}: ProcessingModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="processing-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
    >
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center space-y-4">
        <div className="mx-auto h-14 w-14 rounded-full bg-indigo-50 flex items-center justify-center">
          <Loader2 className="h-8 w-8 text-indigo-800 animate-spin" />
        </div>
        <div className="space-y-1.5">
          <h3 id="processing-modal-title" className="text-lg font-bold text-gray-900">
            {title}
          </h3>
          <p className="text-sm text-gray-600">{message}</p>
        </div>
        <div className="flex items-center justify-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl py-2 px-3">
          <ShieldCheck className="h-4 w-4 flex-shrink-0" />
          <span>Please do not refresh or close this window</span>
        </div>
      </div>
    </div>
  );
}
