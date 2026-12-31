export default function AdminProtectedLoading() {
  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 animate-pulse" aria-busy="true">
      <div className="flex items-center justify-between gap-4">
        <div className="h-9 w-52 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="flex gap-2">
          <div className="h-10 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-10 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          />
        ))}
      </div>
      <div className="h-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
    </div>
  );
}
