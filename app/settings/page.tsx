import { getCurrentUser } from '@/lib/actions/auth';
import { readStoredUserProfile } from '@/lib/actions/profile';
import { SettingsClient } from '@/components/SettingsClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Settings | Shubhdeep Marketplace',
  description:
    'Manage dark mode theme appearance and notification settings for your account.',
};

export default async function SettingsPage() {
  const user = await getCurrentUser();
  const profile = user
    ? await readStoredUserProfile(
        user.id,
        user.email,
        (user.user_metadata || {}) as Record<string, unknown>
      )
    : null;

  return (
    <SettingsClient
      isSignedIn={Boolean(user)}
      userEmail={user?.email || ''}
      initialProfile={profile}
    />
  );
}
