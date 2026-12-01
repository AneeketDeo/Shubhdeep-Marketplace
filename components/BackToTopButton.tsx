'use client';

import { ArrowUp } from 'lucide-react';

export function BackToTopButton() {
  const handleScrollTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <button
      type="button"
      onClick={handleScrollTop}
      aria-label="Back to top"
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 hover:border-amber-400/60 text-xs font-semibold text-slate-200 hover:text-white transition"
    >
      <ArrowUp className="h-3.5 w-3.5 text-amber-400" />
      <span>Back to Top</span>
    </button>
  );
}
