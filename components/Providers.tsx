'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { User } from '@supabase/supabase-js';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import type { UserProfileData } from '@/lib/utils/profile';

type ToastState = {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
  actionHref?: string;
  actionLabel?: string;
} | null;

type AppContextValue = {
  user: User | null;
  userProfile: UserProfileData | null;
  isAdmin: boolean;
  authLoading: boolean;
  priorOrderCount: number | null;
  shippingStatusLoading: boolean;
  refreshUser: () => Promise<User | null>;
  refreshProfile: (forceUserId?: string) => Promise<UserProfileData | null>;
  refreshShippingStatus: (forceUserId?: string) => Promise<number | null>;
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
  userProfile: null,
  isAdmin: false,
  authLoading: true,
  priorOrderCount: null,
  shippingStatusLoading: false,
  refreshUser: async () => null,
  refreshProfile: async () => null,
  refreshShippingStatus: async () => null,
  showToast: () => {},
});

const SHIPPING_CACHE_PREFIX = 'sd_prior_orders_v1_';
const PROFILE_CACHE_PREFIX = 'sd_user_profile_v1_';

function checkIsAdminEmail(email?: string | null): boolean {
  const adminEmail = (process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [priorOrderCount, setPriorOrderCount] = useState<number | null>(null);
  const [shippingStatusLoading, setShippingStatusLoading] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);

  const refreshProfile = useCallback(
    async (forceUserId?: string): Promise<UserProfileData | null> => {
      const targetUserId = forceUserId || user?.id;
      if (!targetUserId) {
        setUserProfile(null);
        return null;
      }

      try {
        const cached = sessionStorage.getItem(`${PROFILE_CACHE_PREFIX}${targetUserId}`);
        if (cached) {
          const parsed = JSON.parse(cached) as UserProfileData;
          if (parsed && typeof parsed === 'object') {
            setUserProfile(parsed);
          }
        }
      } catch {
        // ignore storage access issues
      }

      try {
        const res = await fetch('/api/profile', { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        const nextProfile = (data?.profile ?? null) as UserProfileData | null;
        setUserProfile(nextProfile);
        try {
          if (nextProfile) {
            sessionStorage.setItem(
              `${PROFILE_CACHE_PREFIX}${targetUserId}`,
              JSON.stringify(nextProfile)
            );
          }
        } catch {
          // ignore storage quota errors
        }
        return nextProfile;
      } catch {
        return null;
      }
    },
    [user?.id]
  );

  const refreshShippingStatus = useCallback(
    async (forceUserId?: string): Promise<number | null> => {
      const targetUserId = forceUserId || user?.id;
      if (!targetUserId) {
        setPriorOrderCount(null);
        setShippingStatusLoading(false);
        return null;
      }

      // Apply cached count immediately to prevent UI flicker while verifying in background
      try {
        const cached = sessionStorage.getItem(`${SHIPPING_CACHE_PREFIX}${targetUserId}`);
        if (cached !== null) {
          const parsed = Number(cached);
          if (Number.isFinite(parsed) && parsed >= 0) {
            setPriorOrderCount(parsed);
          }
        }
      } catch {
        // ignore storage access issues
      }

      setShippingStatusLoading(true);
      try {
        const res = await fetch('/api/orders/shipping-status', { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        const count = Math.max(0, Number(data?.priorOrderCount ?? 0));
        setPriorOrderCount(count);
        try {
          sessionStorage.setItem(`${SHIPPING_CACHE_PREFIX}${targetUserId}`, String(count));
        } catch {
          // ignore storage errors
        }
        return count;
      } catch {
        return null;
      } finally {
        setShippingStatusLoading(false);
      }
    },
    [user?.id]
  );

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      setUser(null);
      setPriorOrderCount(null);
      setAuthLoading(false);
      return null;
    }

    try {
      const supabase = createClient();
      const {
        data: { user: fetchedUser },
      } = await supabase.auth.getUser();
      setUser(fetchedUser ?? null);
      if (!fetchedUser) {
        setUserProfile(null);
        setPriorOrderCount(null);
      }
      return fetchedUser ?? null;
    } catch {
      setUser(null);
      setUserProfile(null);
      setPriorOrderCount(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser, pathname]);

  useEffect(() => {
    if (!user?.id) {
      setUserProfile(null);
      setPriorOrderCount(null);
      setShippingStatusLoading(false);
      return;
    }
    refreshShippingStatus(user.id);
    refreshProfile(user.id);
  }, [user?.id, refreshShippingStatus, refreshProfile]);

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
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      if (!nextUser) {
        setUserProfile(null);
        setPriorOrderCount(null);
      }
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
      value={{
        user,
        userProfile,
        isAdmin,
        authLoading,
        priorOrderCount,
        shippingStatusLoading,
        refreshUser,
        refreshProfile,
        refreshShippingStatus,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:bottom-5 z-50 sm:w-full sm:max-w-sm rounded-xl border border-gray-200 bg-white px-4 py-3 text-gray-900 shadow-xl flex items-center gap-3"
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
