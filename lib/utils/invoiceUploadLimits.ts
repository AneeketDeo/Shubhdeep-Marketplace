export const DEFAULT_INVOICE_MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB
export const DEFAULT_INVOICE_MAX_PDF_PAGES = 20;
export const INVOICE_MAX_PAGE_IMAGE_BYTES = 4_400_000; // Safely below Vercel's 4.5 MB request cap

export const ALLOWED_INVOICE_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function getInvoiceUploadLimits(): {
  maxPdfBytes: number;
  maxPdfPages: number;
  maxPageImageBytes: number;
} {
  const envBytes = Number(
    process.env.INVOICE_MAX_PDF_BYTES || process.env.NEXT_PUBLIC_INVOICE_MAX_PDF_BYTES
  );
  const envPages = Number(
    process.env.INVOICE_MAX_PDF_PAGES || process.env.NEXT_PUBLIC_INVOICE_MAX_PDF_PAGES
  );
  const envImgBytes = Number(process.env.INVOICE_MAX_PAGE_IMAGE_BYTES);

  return {
    maxPdfBytes:
      Number.isFinite(envBytes) && envBytes > 0 ? Math.floor(envBytes) : DEFAULT_INVOICE_MAX_PDF_BYTES,
    maxPdfPages:
      Number.isFinite(envPages) && envPages > 0 ? Math.floor(envPages) : DEFAULT_INVOICE_MAX_PDF_PAGES,
    maxPageImageBytes:
      Number.isFinite(envImgBytes) && envImgBytes > 0
        ? Math.min(Math.floor(envImgBytes), INVOICE_MAX_PAGE_IMAGE_BYTES)
        : INVOICE_MAX_PAGE_IMAGE_BYTES,
  };
}

/**
 * Inspects real magic bytes of an uploaded image buffer to prevent spoofed MIME types
 * or corrupt non-image payloads on the server.
 */
export function detectImageMimeFromBytes(buffer: Buffer): string | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return 'image/gif';
  }

  // WebP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

export function validateUploadedPageImage(
  buffer: Buffer,
  declaredMime?: string,
  maxBytes = INVOICE_MAX_PAGE_IMAGE_BYTES
): { valid: true; normalizedMime: string } | { valid: false; error: string } {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Uploaded image file is empty.' };
  }

  if (buffer.length > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Rendered page image exceeds server limit (${limitMb} MB max). Please crop or lower resolution.`,
    };
  }

  const normalizedDeclared = (declaredMime || '').split(';')[0].trim().toLowerCase();
  if (normalizedDeclared === 'application/pdf') {
    return {
      valid: false,
      error:
        'Raw PDF uploads are not accepted directly by this endpoint. PDFs must be rendered into page images first.',
    };
  }

  // Reject PDF header magic bytes even if MIME was spoofed
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return {
      valid: false,
      error: 'Received a raw PDF stream instead of a rendered page image.',
    };
  }

  const detectedMime = detectImageMimeFromBytes(buffer);
  if (!detectedMime) {
    return {
      valid: false,
      error: 'Invalid or unsupported image file. Supported formats: JPG, PNG, WebP, GIF.',
    };
  }

  if (normalizedDeclared && !ALLOWED_INVOICE_IMAGE_MIME_TYPES.has(normalizedDeclared)) {
    return {
      valid: false,
      error: `Unsupported image MIME type "${normalizedDeclared}". Use JPG, PNG, WebP, or GIF.`,
    };
  }

  return { valid: true, normalizedMime: detectedMime };
}
