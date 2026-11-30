export default function ProductLoading() {
  return (
    <div className="container mx-auto px-4 py-8 animate-pulse">
      <div className="h-5 w-48 rounded bg-slate-200 dark:bg-slate-800 mb-6" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 rounded-2xl p-6 bg-slate-100 dark:bg-slate-800/60">
        <div className="h-96 rounded-xl bg-slate-200 dark:bg-slate-700" />
        <div className="space-y-4">
          <div className="h-6 w-28 rounded-full bg-slate-200 dark:bg-slate-700" />
          <div className="h-10 w-3/4 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-8 w-40 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-24 w-full rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-12 w-full rounded-xl bg-slate-200 dark:bg-slate-700" />
        </div>
      </div>
    </div>
  );
}
