'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, ArrowRight } from 'lucide-react';

export function NotFoundSearch() {
  const router = useRouter();
  const [query, setQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/category/all?search=${encodeURIComponent(trimmed)}`);
    } else {
      router.push('/category/all');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-lg mx-auto" role="search" aria-label="Search store catalog">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notebooks, pens, handmade paper, kits..."
            aria-label="Search stationery catalog"
            className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-300 bg-white text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-3 rounded-xl bg-primary-container text-white text-sm font-semibold hover:bg-primary-deep active:scale-[0.99] transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm"
        >
          <span>Search Catalog</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </form>
  );
}
