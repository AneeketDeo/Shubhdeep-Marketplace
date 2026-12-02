'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type ThemeToggleProps = {
  variant?: 'icon' | 'menu-row' | 'card';
  className?: string;
};

export function applyThemePreference(nextDark: boolean) {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', nextDark);
  }
  try {
    localStorage.setItem('theme', nextDark ? 'dark' : 'light');
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sd-theme-change', { detail: nextDark }));
  }
}

export function ThemeToggle({ variant = 'icon', className = '' }: ThemeToggleProps) {
  const [mounted, setMounted] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setMounted(true);
    setIsDark(document.documentElement.classList.contains('dark'));

    const handleThemeEvent = (e: Event) => {
      const customEvent = e as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setIsDark(customEvent.detail);
      } else {
        setIsDark(document.documentElement.classList.contains('dark'));
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'theme') {
        const next = e.newValue === 'dark';
        document.documentElement.classList.toggle('dark', next);
        setIsDark(next);
      }
    };

    window.addEventListener('sd-theme-change', handleThemeEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('sd-theme-change', handleThemeEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    applyThemePreference(nextDark);
  };

  if (variant === 'menu-row') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={mounted ? isDark : false}
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-gray-700 dark:text-slate-200 hover:bg-indigo-50/80 dark:hover:bg-slate-800 transition ${className}`}
      >
        <span className="inline-flex items-center gap-2">
          {mounted && isDark ? (
            <Moon className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Sun className="h-3.5 w-3.5 text-amber-500" />
          )}
          <span>Dark Mode</span>
        </span>
        <span
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
            mounted && isDark
              ? 'bg-indigo-600'
              : 'bg-gray-300 dark:bg-slate-600'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
              mounted && isDark ? 'translate-x-4' : 'translate-x-1'
            }`}
          />
        </span>
      </button>
    );
  }

  if (variant === 'card') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={mounted ? isDark : false}
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className={`w-full flex items-center justify-between gap-4 p-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50/70 dark:bg-slate-800/70 hover:border-indigo-300 dark:hover:border-slate-600 transition text-left ${className}`}
      >
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-100 dark:bg-slate-700 text-indigo-900 dark:text-amber-300 flex items-center justify-center shrink-0">
            {mounted && isDark ? (
              <Moon className="h-5 w-5" />
            ) : (
              <Sun className="h-5 w-5" />
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">
              Dark Mode
            </p>
            <p className="text-xs text-gray-600 dark:text-slate-300">
              {mounted && isDark
                ? 'Dark slate theme active for low-light reading'
                : 'Crisp bright storefront theme active'}
            </p>
          </div>
        </div>
        <span
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
            mounted && isDark
              ? 'bg-indigo-600'
              : 'bg-gray-300 dark:bg-slate-600'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              mounted && isDark ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </span>
      </button>
    );
  }

  if (!mounted) {
    return (
      <button
        type="button"
        aria-label="Toggle theme"
        className="p-2 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 bg-white dark:bg-slate-800"
      >
        <Sun className="h-4 w-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="p-2 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-amber-300 bg-white dark:bg-slate-800 hover:border-indigo-300 dark:hover:border-slate-600 transition"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
