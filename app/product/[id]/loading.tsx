export default function ProductDetailLoading() {
  return (
    <div className="container mx-auto px-4 py-8 space-y-8 animate-pulse" aria-busy="true">
      <div className="h-4 w-64 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="h-80 md:h-96 rounded-2xl bg-slate-100 dark:bg-slate-800" />
        <div className="space-y-5">
          <div className="h-6 w-28 rounded-full bg-slate-200 dark:bg-slate-800" />
          <div className="h-9 w-4/5 rounded-xl bg-slate-200 dark:bg-slate-700" />
          <div className="h-5 w-40 rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-10 w-48 rounded-xl bg-slate-200 dark:bg-slate-700" />
          <div className="space-y-2 pt-2">
            <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800" />
          </div>
          <div className="h-12 w-full rounded-xl bg-slate-200 dark:bg-slate-700 mt-6" />
        </div>
      </div>
    </div>
  );
}
