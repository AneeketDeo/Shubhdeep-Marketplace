export const DEFAULT_USER_AVATAR = '/default-avatar.svg';

export type AcademicRole =
  | 'Student'
  | 'Educator'
  | 'Parent'
  | 'School / Institution'
  | 'Office Buyer'
  | 'General Customer';

export const ACADEMIC_ROLES: AcademicRole[] = [
  'Student',
  'Educator',
  'Parent',
  'School / Institution',
  'Office Buyer',
  'General Customer',
];

export type UserProfileData = {
  fullName: string;
  phone: string;
  avatarUrl: string;
  academicRole: string;
  institution: string;
  orderUpdatesEmail: boolean;
  promoEmails: boolean;
  updatedAt: string;
};

const MAX_DATA_AVATAR_LENGTH = 350_000;
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeAvatarUrl(value?: string | null): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  if (trimmed === DEFAULT_USER_AVATAR) {
    return DEFAULT_USER_AVATAR;
  }

  if (trimmed.startsWith('data:')) {
    if (trimmed.length > MAX_DATA_AVATAR_LENGTH) return '';
    return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : '';
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }

  return '';
}

export function getUserAvatarSrc(
  profileAvatar?: string | null,
  metadataAvatar?: string | null
): string {
  const fromProfile = sanitizeAvatarUrl(profileAvatar);
  if (fromProfile) return fromProfile;

  const fromMetadata = sanitizeAvatarUrl(metadataAvatar);
  if (fromMetadata) return fromMetadata;

  return DEFAULT_USER_AVATAR;
}

export function deriveDisplayName(
  profileName?: string | null,
  metadataName?: string | null,
  email?: string | null
): string {
  const cleanedProfile = (profileName || '').trim();
  if (cleanedProfile) return cleanedProfile;

  const cleanedMeta = (metadataName || '').trim();
  if (cleanedMeta) return cleanedMeta;

  if (email && email.includes('@')) {
    return email.split('@')[0];
  }

  return 'Guest User';
}

export function createDefaultUserProfile(
  email?: string | null,
  metadata?: Record<string, unknown> | null
): UserProfileData {
  const metaName =
    typeof metadata?.full_name === 'string'
      ? metadata.full_name
      : typeof metadata?.name === 'string'
        ? metadata.name
        : '';
  const metaPhone = typeof metadata?.phone === 'string' ? metadata.phone : '';
  const metaAvatar =
    typeof metadata?.avatar_url === 'string' ? metadata.avatar_url : '';

  return {
    fullName: deriveDisplayName(metaName, null, email) === 'Guest User'
      ? ''
      : deriveDisplayName(metaName, null, email),
    phone: metaPhone.trim().slice(0, 20),
    avatarUrl: sanitizeAvatarUrl(metaAvatar),
    academicRole: 'General Customer',
    institution: '',
    orderUpdatesEmail: true,
    promoEmails: false,
    updatedAt: new Date(0).toISOString(),
  };
}

export function normalizeUserProfile(
  raw: Partial<UserProfileData> | null | undefined,
  email?: string | null,
  metadata?: Record<string, unknown> | null
): UserProfileData {
  const fallback = createDefaultUserProfile(email, metadata);
  if (!raw || typeof raw !== 'object') return fallback;

  const fullName =
    typeof raw.fullName === 'string'
      ? raw.fullName.trim().slice(0, 80)
      : fallback.fullName;
  const phone =
    typeof raw.phone === 'string'
      ? raw.phone.trim().slice(0, 20)
      : fallback.phone;
  const avatarUrl =
    typeof raw.avatarUrl === 'string'
      ? sanitizeAvatarUrl(raw.avatarUrl)
      : fallback.avatarUrl;
  const academicRole =
    typeof raw.academicRole === 'string' && raw.academicRole.trim()
      ? raw.academicRole.trim().slice(0, 60)
      : fallback.academicRole;
  const institution =
    typeof raw.institution === 'string'
      ? raw.institution.trim().slice(0, 100)
      : fallback.institution;

  return {
    fullName,
    phone,
    avatarUrl,
    academicRole,
    institution,
    orderUpdatesEmail:
      typeof raw.orderUpdatesEmail === 'boolean'
        ? raw.orderUpdatesEmail
        : fallback.orderUpdatesEmail,
    promoEmails:
      typeof raw.promoEmails === 'boolean'
        ? raw.promoEmails
        : fallback.promoEmails,
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt
        ? raw.updatedAt
        : fallback.updatedAt,
  };
}
