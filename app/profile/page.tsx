import { requireAuth } from '@/lib/actions/auth';
import { getUserProfile } from '@/lib/actions/profile';
import { createDefaultUserProfile } from '@/lib/utils/profile';
import { ProfileClient } from '@/components/ProfileClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'User Profile | Shubhdeep Marketplace',
  description:
    'Update your profile photo, contact details, and academic store profile.',
};

export default async function ProfilePage() {
  const user = await requireAuth();
  const { profile, email } = await getUserProfile();

  const initialProfile =
    profile ||
    createDefaultUserProfile(
      user.email,
      (user.user_metadata || {}) as Record<string, unknown>
    );

  return (
    <ProfileClient
      initialProfile={initialProfile}
      userEmail={email || user.email || ''}
    />
  );
}
