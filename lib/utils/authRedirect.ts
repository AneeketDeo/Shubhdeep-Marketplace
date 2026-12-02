/**
 * Validates post-auth redirect query paths to permit only strict internal app paths
 * and block open-redirect vectors such as //evil.com, /\evil.com, or https:// URLs.
 */
export function sanitizeRedirectPath(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '/';
  if (trimmed.includes('://')) return '/';
  return trimmed;
}
