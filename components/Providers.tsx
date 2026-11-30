'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { User } from '@supabase/supabase-js';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

type ToastState = {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
  actionHref?: string;
  actionLabel?: string;
} | null;

type AppContextValue = {
  user: User | null;
  isAdmin: boolean;
  authLoading: boolean;
  refreshUser: () => Promise<User | null>;
  showToast: (
    message: string,
    options?: {
      type?: 'success' | 'error' | 'info';
      actionHref?: string;
      actionLabel?: string;
    }
  ) => void;
};

const AppContext = createContext<AppContextValue>({
  user: null,
  isAdmin: false,
  authLoading: true,
  refreshUser: async () => null,
  showToast: () => {},
});

function checkIsAdminEmail(email?: string | null): boolean {
  const adminEmail = (process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [toast, setToast] = useState<ToastState>(null);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      setUser(null);
      setAuthLoading(false);
      return null;
    }

    try {
      const supabase = createClient();
      const {
        data: { user: fetchedUser },
      } = await supabase.auth.getUser();
      setUser(fetchedUser ?? null);
      return fetchedUser ?? null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser, pathname]);

  useEffect(() => {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      return;
    }

    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAuthLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const showToast = useCallback(
    (
      message: string,
      options?: {
        type?: 'success' | 'error' | 'info';
        actionHref?: string;
        actionLabel?: string;
      }
    ) => {
      const id = Date.now();
      setToast({
        id,
        message,
        type: options?.type || 'success',
        actionHref: options?.actionHref,
        actionLabel: options?.actionLabel,
      });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 3500);
    },
    []
  );

  const isAdmin = checkIsAdminEmail(user?.email);

  return (
    <AppContext.Provider
      value={{ user, isAdmin, authLoading, refreshUser, showToast }}
    >
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-gray-200 bg-white px-4 py-3 text-gray-900 shadow-xl flex items-center gap-3"
        >
          {toast.type === 'error' ? (
            <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-emerald-600 flex-shrink-0" />
          )}
          <div className="flex-1 text-sm font-medium">{toast.message}</div>
          {toast.actionHref && toast.actionLabel && (
            <Link
              href={toast.actionHref}
              onClick={() => setToast(null)}
              className="text-sm font-semibold text-indigo-700 hover:text-indigo-900 whitespace-nowrap"
            >
              {toast.actionLabel}
            </Link>
          )}
          <button
            type="button"
            aria-label="Close notification"
            onClick={() => setToast(null)}
            className="text-gray-400 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useAppAuth() {
  return useContext(AppContext);
}
