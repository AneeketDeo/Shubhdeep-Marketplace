'use client';

import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';
import Link from 'next/link';
import { sanitizeRedirectPath } from '@/lib/utils/authRedirect';

const signupSchema = z
  .object({
    email: z.string().email('Invalid email address'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  });

type SignupFormData = z.infer<typeof signupSchema>;

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const safeRedirect = sanitizeRedirectPath(redirectParam);

  const { refreshUser, showToast } = useAppAuth();
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
  });

  const onSubmit = async (data: SignupFormData) => {
    setLoading(true);
    setError('');
    setInfo('');

    try {
      const supabase = createClient();
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: data.email,
        password: data.password,
      });

      if (signUpError) {
        setError(signUpError.message);
        return;
      }

      if (!signUpData.session) {
        setInfo(
          'Account created! Please check your email to verify your account, then sign in.'
        );
        return;
      }

      await refreshUser();
      showToast('Account created & signed in!', { type: 'success' });
      router.push(safeRedirect);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to sign up');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="bg-white text-gray-900 p-8 rounded-2xl border border-gray-200 shadow-lg w-full max-w-md">
        <h1 className="text-3xl font-bold mb-2 text-center text-gray-900">Create Account</h1>
        <p className="text-sm text-gray-600 text-center mb-6">
          Join Shubhdeep Marketplace to shop stationery and track deliveries.
        </p>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-300 text-red-700 px-4 py-3 rounded-xl text-sm">
              {error}
            </div>
          )}
          {info && (
            <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 px-4 py-3 rounded-xl text-sm">
              {info}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium mb-1 text-gray-900">Email</label>
            <input
              {...register('email')}
              type="email"
              placeholder="you@example.com"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
            />
            {errors.email && (
              <p className="text-red-500 text-sm mt-1">{errors.email.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1 text-gray-900">Password</label>
            <input
              {...register('password')}
              type="password"
              placeholder="At least 6 characters"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
            />
            {errors.password && (
              <p className="text-red-500 text-sm mt-1">{errors.password.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1 text-gray-900">
              Confirm Password
            </label>
            <input
              {...register('confirmPassword')}
              type="password"
              placeholder="Re-enter password"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
            />
            {errors.confirmPassword && (
              <p className="text-red-500 text-sm mt-1">{errors.confirmPassword.message}</p>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-900 text-white py-3 rounded-xl font-semibold hover:bg-indigo-800 disabled:bg-gray-400 disabled:cursor-not-allowed transition"
          >
            {loading ? 'Signing up...' : 'Sign Up'}
          </button>
          <p className="text-center text-xs text-gray-600">
            By signing up, you agree to our{' '}
            <Link href="/terms" className="text-indigo-700 hover:underline font-medium">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link href="/privacy" className="text-indigo-700 hover:underline font-medium">
              Privacy Policy
            </Link>
            .
          </p>
          <p className="text-center text-sm text-gray-700">
            Already have an account?{' '}
            <Link
              href={
                redirectParam
                  ? `/auth/login?redirect=${encodeURIComponent(safeRedirect)}`
                  : '/auth/login'
              }
              className="text-indigo-700 font-semibold hover:underline"
            >
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[80vh] flex items-center justify-center">
          <p>Loading...</p>
        </div>
      }
    >
      <SignupForm />
    </Suspense>
  );
}
