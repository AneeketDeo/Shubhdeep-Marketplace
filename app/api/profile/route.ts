import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/actions/auth';
import { readStoredUserProfile, updateUserProfile } from '@/lib/actions/profile';
import { UserProfileData, sanitizeAvatarUrl } from '@/lib/utils/profile';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const profile = await readStoredUserProfile(
    user.id,
    user.email,
    (user.user_metadata || {}) as Record<string, unknown>
  );

  return NextResponse.json({
    profile,
    email: user.email || '',
  });
}

export async function PATCH(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: Partial<UserProfileData> | null = null;
  try {
    body = (await request.json()) as Partial<UserProfileData>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid profile payload' }, { status: 400 });
  }

  if (
    typeof body.avatarUrl === 'string' &&
    body.avatarUrl.trim() !== '' &&
    !sanitizeAvatarUrl(body.avatarUrl)
  ) {
    return NextResponse.json(
      {
        error:
          'Invalid profile photo. Please upload a PNG, JPG, or WebP image under 250 KB or use an HTTPS image URL.',
      },
      { status: 400 }
    );
  }

  const result = await updateUserProfile(body);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({
    success: true,
    profile: result.profile,
  });
}
