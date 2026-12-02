import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  DEFAULT_USER_AVATAR,
  deriveDisplayName,
  getUserAvatarSrc,
  normalizeUserProfile,
  sanitizeAvatarUrl,
} from '@/lib/utils/profile';

const mockGetCurrentUser = vi.fn();
const mockReadStoredUserProfile = vi.fn();
const mockUpdateUserProfile = vi.fn();

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

vi.mock('@/lib/actions/profile', () => ({
  readStoredUserProfile: (...args: unknown[]) => mockReadStoredUserProfile(...args),
  updateUserProfile: (...args: unknown[]) => mockUpdateUserProfile(...args),
}));

import { GET as profileGet, PATCH as profilePatch } from '@/app/api/profile/route';

describe('User Profile Photo, Fallback Avatar & Rightmost Navbar Menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('falls back to /default-avatar.svg when user has no photo and blocks unsafe XSS avatar URLs', () => {
    expect(DEFAULT_USER_AVATAR).toBe('/default-avatar.svg');
    expect(getUserAvatarSrc(null, null)).toBe('/default-avatar.svg');
    expect(getUserAvatarSrc('', '   ')).toBe('/default-avatar.svg');
    expect(sanitizeAvatarUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe('');

    const uploadedWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4';
    expect(getUserAvatarSrc(uploadedWebp, null)).toBe(uploadedWebp);
    expect(getUserAvatarSrc('https://cdn.example.com/avatar.jpg', null)).toBe(
      'https://cdn.example.com/avatar.jpg'
    );
  });

  it('normalizes user profile fields and derives clean display names', () => {
    const profile = normalizeUserProfile(
      {
        fullName: '  Aarav Sharma ',
        phone: ' +91 9876543210 ',
        academicRole: 'Student',
        institution: 'Delhi Public School',
        orderUpdatesEmail: true,
        promoEmails: true,
      },
      'aarav@example.com',
      null
    );

    expect(profile.fullName).toBe('Aarav Sharma');
    expect(profile.phone).toBe('+91 9876543210');
    expect(profile.orderUpdatesEmail).toBe(true);
    expect(profile.promoEmails).toBe(true);
    expect(deriveDisplayName('', null, 'student@example.com')).toBe('student');
    expect(deriveDisplayName(null, null, null)).toBe('Guest User');
  });

  it('enforces authentication and safe avatar URL validation on /api/profile', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null);
    const unauthGet = await profileGet();
    expect(unauthGet.status).toBe(401);

    mockGetCurrentUser.mockResolvedValueOnce(null);
    const unauthPatch = await profilePatch(
      new NextRequest('http://localhost/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: 'Test' }),
      })
    );
    expect(unauthPatch.status).toBe(401);

    mockGetCurrentUser.mockResolvedValueOnce({
      id: 'user-1',
      email: 'user@example.com',
      user_metadata: {},
    });
    const badAvatarPatch = await profilePatch(
      new NextRequest('http://localhost/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarUrl: 'javascript:alert(1)' }),
      })
    );
    expect(badAvatarPatch.status).toBe(400);
  });

  it('renders rightmost user profile button and nested User Profile, Settings (with Dark Mode), Billing, Orders, and Sign Out links in Navbar', () => {
    const navbarSrc = fs.readFileSync(
      path.join(process.cwd(), 'components/Navbar.tsx'),
      'utf8'
    );
    const defaultAvatarExists = fs.existsSync(
      path.join(process.cwd(), 'public/default-avatar.svg')
    );

    expect(defaultAvatarExists).toBe(true);
    expect(navbarSrc).toContain('aria-label="User profile menu"');
    expect(navbarSrc).toContain('DEFAULT_USER_AVATAR');
    expect(navbarSrc).toContain('href="/profile"');
    expect(navbarSrc).toContain('href="/orders"');
    expect(navbarSrc).toContain('href="/billing"');
    expect(navbarSrc).toContain('href="/settings"');
    expect(navbarSrc).toContain('<ThemeToggle variant="menu-row" />');
    expect(navbarSrc).toContain('aria-label="Sign out"');
  });
});
