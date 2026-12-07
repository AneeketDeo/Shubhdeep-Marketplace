'use client';

import { useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Camera,
  Trash2,
  Save,
  Package,
  CreditCard,
  Settings,
  User as UserIcon,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import { useAppAuth } from '@/components/Providers';
import {
  ACADEMIC_ROLES,
  DEFAULT_USER_AVATAR,
  UserProfileData,
  getUserAvatarSrc,
  sanitizeAvatarUrl,
} from '@/lib/utils/profile';

type ProfileClientProps = {
  initialProfile: UserProfileData;
  userEmail: string;
};

async function resizeImageToAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }

        // Center-crop square from source image
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        const webp = canvas.toDataURL('image/webp', 0.85);
        if (webp.startsWith('data:image/webp') && webp.length < 280_000) {
          resolve(webp);
          return;
        }

        const jpeg = canvas.toDataURL('image/jpeg', 0.85);
        resolve(jpeg);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function ProfileClient({ initialProfile, userEmail }: ProfileClientProps) {
  const router = useRouter();
  const { refreshProfile, refreshUser, showToast } = useAppAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState(initialProfile.fullName);
  const [phone, setPhone] = useState(initialProfile.phone);
  const [avatarUrl, setAvatarUrl] = useState(initialProfile.avatarUrl);
  const [academicRole, setAcademicRole] = useState(initialProfile.academicRole);
  const [institution, setInstitution] = useState(initialProfile.institution);
  const [saving, setSaving] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [previewError, setPreviewError] = useState(false);

  const previewAvatar = previewError
    ? DEFAULT_USER_AVATAR
    : getUserAvatarSrc(avatarUrl, null);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file (PNG, JPG, WebP, or GIF).');
      return;
    }

    setError('');
    setProcessingPhoto(true);
    try {
      const dataUrl = await resizeImageToAvatarDataUrl(file);
      const safe = sanitizeAvatarUrl(dataUrl);
      if (!safe) {
        setError('Selected image is too large even after compression. Try a smaller photo.');
        return;
      }
      setPreviewError(false);
      setAvatarUrl(safe);
      setSavedNotice(false);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to process selected photo.'
      );
    } finally {
      setProcessingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleResetPhoto = () => {
    setAvatarUrl('');
    setPreviewError(false);
    setError('');
    setSavedNotice(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedNotice(false);

    if (avatarUrl.trim() && !sanitizeAvatarUrl(avatarUrl)) {
      setError(
        'Please upload a valid image or enter an HTTPS image URL (starting with https://).'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone,
          avatarUrl: avatarUrl.trim(),
          academicRole,
          institution,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Failed to update profile.');
        return;
      }

      await Promise.all([refreshProfile(), refreshUser()]);
      setSavedNotice(true);
      showToast('User profile updated successfully', { type: 'success' });
      router.refresh();
    } catch {
      setError('Network error while saving profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <UserIcon className="h-7 w-7 text-primary-deep dark:text-indigo-300" />
            User Profile
          </h1>
          <p className="text-sm text-gray-600 dark:text-slate-300 mt-1">
            Manage your profile photo, display name, and academic store details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:border-indigo-300 transition"
          >
            <Package className="h-3.5 w-3.5" />
            Orders
          </Link>
          <Link
            href="/billing"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:border-indigo-300 transition"
          >
            <CreditCard className="h-3.5 w-3.5" />
            Billing
          </Link>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:border-indigo-300 transition"
          >
            <Settings className="h-3.5 w-3.5" />
            Settings
          </Link>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden"
      >
        {/* Profile Photo Card */}
        <div className="p-6 sm:p-8 bg-[#f2f3ff]/70 dark:bg-slate-800/60 border-b border-gray-200 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-6">
          <div className="relative shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewAvatar}
              alt={fullName || userEmail || 'Profile photo'}
              onError={() => setPreviewError(true)}
              className="h-24 w-24 rounded-full object-cover border-4 border-white dark:border-slate-700 shadow-md bg-indigo-50"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload profile photo"
              className="absolute bottom-0 right-0 h-8 w-8 rounded-full bg-primary-deep text-white flex items-center justify-center shadow hover:bg-primary-container transition border-2 border-white dark:border-slate-800"
            >
              <Camera className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 text-center sm:text-left">
            <h2 className="text-base font-bold text-gray-900 dark:text-white">
              Profile Photo
            </h2>
            <p className="text-xs text-gray-600 dark:text-slate-300 mt-0.5">
              Appears on the top navigation bar. Uses the default user photo if none is set.
            </p>

            <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handlePhotoSelect}
                className="hidden"
                aria-label="Choose profile photo file"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={processingPhoto}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-deep hover:bg-primary-container text-white text-xs font-semibold transition disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                {processingPhoto ? 'Processing photo...' : 'Upload Photo'}
              </button>

              {avatarUrl && (
                <button
                  type="button"
                  onClick={handleResetPhoto}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-700 transition"
                >
                  <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  Use Default Photo
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Form Fields */}
        <div className="p-6 sm:p-8 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Your profile changes are saved and live in the top bar.</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-full-name"
                className="block text-sm font-semibold text-gray-800 dark:text-slate-200 mb-1"
              >
                Full Name
              </label>
              <input
                id="profile-full-name"
                type="text"
                maxLength={80}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="block text-sm font-semibold text-gray-800 dark:text-slate-200 mb-1"
              >
                Email Address
              </label>
              <input
                id="profile-email"
                type="email"
                value={userEmail}
                readOnly
                disabled
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/50 text-gray-600 dark:text-slate-400 text-sm opacity-75 cursor-not-allowed"
              />
            </div>

            <div>
              <label
                htmlFor="profile-phone"
                className="block text-sm font-semibold text-gray-800 dark:text-slate-200 mb-1"
              >
                Phone Number
              </label>
              <input
                id="profile-phone"
                type="tel"
                maxLength={20}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +91 98765 43210"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="profile-role"
                className="block text-sm font-semibold text-gray-800 dark:text-slate-200 mb-1"
              >
                Buyer Category
              </label>
              <select
                id="profile-role"
                value={academicRole}
                onChange={(e) => setAcademicRole(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {ACADEMIC_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-institution"
              className="block text-sm font-semibold text-gray-800 dark:text-slate-200 mb-1"
            >
              School / College / Organization (Optional)
            </label>
            <input
              id="profile-institution"
              type="text"
              maxLength={100}
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="e.g. Delhi Public School / Shubhdeep Academy"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="profile-avatar-url"
              className="block text-sm font-semibold text-gray-800 dark:text-slate-200 mb-1"
            >
              Photo Image URL (Optional alternative to upload)
            </label>
            <input
              id="profile-avatar-url"
              type="text"
              value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
              onChange={(e) => {
                setPreviewError(false);
                setAvatarUrl(e.target.value);
              }}
              placeholder="https://example.com/my-photo.jpg"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {avatarUrl.startsWith('data:') && (
              <p className="text-xs text-indigo-600 dark:text-indigo-300 mt-1">
                Custom uploaded photo ready. Click Save Profile to publish.
              </p>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={saving || processingPhoto}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-deep hover:bg-primary-container text-white text-sm font-semibold transition disabled:opacity-60 shadow-sm"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
