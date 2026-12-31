export default function CategoryLoading() {
  return (
    <div className="container mx-auto px-4 py-8 space-y-6 animate-pulse" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-8 w-52 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-36 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-8 w-20 rounded-full bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      </div>

      <div className="h-16 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800" />
            <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-6 w-24 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-10 rounded-xl bg-slate-200 dark:bg-slate-700" />
          </div>
        ))}
      </div>
    </div>
  );
}
