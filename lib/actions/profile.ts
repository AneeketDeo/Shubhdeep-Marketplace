'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/actions/auth';
import {
  UserProfileData,
  createDefaultUserProfile,
  normalizeUserProfile,
  sanitizeAvatarUrl,
} from '@/lib/utils/profile';

function getProfileKey(userId: string): string {
  return `user_profile:${userId}`;
}

export async function readStoredUserProfile(
  userId: string,
  email?: string | null,
  metadata?: Record<string, unknown> | null
): Promise<UserProfileData> {
  try {
    const adminSupabase = createAdminClient();
    const { data: row } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', getProfileKey(userId))
      .maybeSingle();

    if (row?.value && typeof row.value === 'object') {
      return normalizeUserProfile(
        row.value as Partial<UserProfileData>,
        email,
        metadata
      );
    }
  } catch {
    // Fallback cleanly when admin env or table is unavailable
  }

  return createDefaultUserProfile(email, metadata);
}

export async function getUserProfile(): Promise<{
  profile: UserProfileData | null;
  email: string;
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      profile: null,
      email: '',
      error: 'Please sign in to view your profile.',
    };
  }

  const profile = await readStoredUserProfile(
    user.id,
    user.email,
    (user.user_metadata || {}) as Record<string, unknown>
  );
  return { profile, email: user.email || '' };
}

export async function updateUserProfile(
  input: Partial<UserProfileData>
): Promise<{
  success?: boolean;
  profile?: UserProfileData;
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return { error: 'Please sign in to update your profile.' };
  }

  if (
    typeof input.avatarUrl === 'string' &&
    input.avatarUrl.trim() !== '' &&
    !sanitizeAvatarUrl(input.avatarUrl)
  ) {
    return {
      error:
        'Invalid profile photo. Please upload a PNG, JPG, or WebP image (under 250 KB) or provide an HTTPS URL.',
    };
  }

  const existing = await readStoredUserProfile(
    user.id,
    user.email,
    (user.user_metadata || {}) as Record<string, unknown>
  );

  const merged: UserProfileData = normalizeUserProfile(
    {
      ...existing,
      ...input,
      updatedAt: new Date().toISOString(),
    },
    user.email,
    (user.user_metadata || {}) as Record<string, unknown>
  );

  try {
    const adminSupabase = createAdminClient();
    const { error: upsertError } = await adminSupabase.from('settings').upsert(
      {
        key: getProfileKey(user.id),
        value: merged,
        updated_at: merged.updatedAt,
      },
      { onConflict: 'key' }
    );

    if (upsertError) {
      return { error: upsertError.message || 'Failed to save profile settings.' };
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to save profile settings.';
    return { error: message };
  }

  // Keep lightweight name/phone/HTTPS URL fields synced to auth metadata when available
  try {
    const supabase = await createClient();
    const metaPayload: Record<string, string> = {
      full_name: merged.fullName,
      phone: merged.phone,
    };
    if (!merged.avatarUrl.startsWith('data:')) {
      metaPayload.avatar_url = merged.avatarUrl;
    }
    await supabase.auth.updateUser({ data: metaPayload });
  } catch {
    // Non-blocking sync
  }

  revalidatePath('/profile');
  revalidatePath('/settings');
  revalidatePath('/');

  return { success: true, profile: merged };
}
