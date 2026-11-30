export default function SuccessLoading() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-2xl animate-pulse space-y-6">
      <div className="h-20 w-20 rounded-full bg-slate-200 dark:bg-slate-800 mx-auto" />
      <div className="h-10 w-3/4 rounded-xl bg-slate-200 dark:bg-slate-800 mx-auto" />
      <div className="h-48 w-full rounded-2xl bg-slate-200 dark:bg-slate-800" />
      <div className="h-32 w-full rounded-2xl bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}
