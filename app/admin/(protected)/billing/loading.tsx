import { Receipt } from 'lucide-react';

export function AdminBillingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="h-10 w-10 rounded-xl bg-indigo-900 text-white flex items-center justify-center shrink-0">
            <Receipt className="h-5 w-5" />
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold">Counter Billing</h1>
        </div>
        <div className="flex gap-2 animate-pulse">
          <div className="h-9 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-9 w-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 animate-pulse" aria-busy="true">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="h-10 w-full rounded-xl bg-slate-100 dark:bg-slate-800" />
          <div className="space-y-2.5 pt-1">
            {Array.from({ length: 7 }).map((_, i) => (
              <div
                key={i}
                className="h-12 rounded-xl bg-slate-100/90 dark:bg-slate-800/80"
              />
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800" />
            <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800" />
          </div>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 rounded-xl bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
          <div className="h-44 rounded-xl bg-slate-100/80 dark:bg-slate-800/70" />
          <div className="h-20 rounded-xl bg-slate-100/70 dark:bg-slate-800/60" />
          <div className="h-12 rounded-xl bg-indigo-900/20 dark:bg-indigo-500/20" />
        </div>
      </div>
    </div>
  );
}

export default function AdminBillingLoading() {
  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto">
      <AdminBillingSkeleton />
    </div>
  );
}
