import { detectImageMimeFromBytes } from '@/lib/utils/invoiceUploadLimits';

export const PRODUCT_IMAGES_BUCKET = 'product-images';
export const PRODUCT_IMAGE_MAX_BYTES = 4 * 1024 * 1024; // 4 MB (aligns with bucket cap & Vercel 4.5 MB limit)
export const PRODUCT_IMAGE_CANVAS_MAX_SIDE = 1200;
export const PRODUCT_IMAGE_LOW_RES_THRESHOLD = 500;

export const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_WEB_DOWNLOAD_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export type SquareWhiteFitLayout = {
  srcWidth: number;
  srcHeight: number;
  canvasSide: number;
  drawWidth: number;
  drawHeight: number;
  offsetX: number;
  offsetY: number;
  wasDownscaled: boolean;
  isLowResolution: boolean;
  lowResolutionWarning: string | null;
};

/**
 * Computes square white-canvas layout without ever upscaling small images.
 * Large images are proportionally downscaled to fit within `maxSide`, while
 * small images retain their exact longest side as the square canvas size.
 */
export function computeSquareWhiteFitDimensions(
  srcWidth: number,
  srcHeight: number,
  maxSide = PRODUCT_IMAGE_CANVAS_MAX_SIDE,
  lowResThreshold = PRODUCT_IMAGE_LOW_RES_THRESHOLD
): SquareWhiteFitLayout {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const longest = Math.max(safeW, safeH);

  // Never upscale small images; only downscale images exceeding maxSide.
  const scale = longest > maxSide ? maxSide / longest : 1;
  const canvasSide = longest > maxSide ? maxSide : longest;
  const drawWidth = Math.max(1, Math.round(safeW * scale));
  const drawHeight = Math.max(1, Math.round(safeH * scale));
  const offsetX = Math.floor((canvasSide - drawWidth) / 2);
  const offsetY = Math.floor((canvasSide - drawHeight) / 2);
  const isLowResolution = longest < lowResThreshold;

  return {
    srcWidth: safeW,
    srcHeight: safeH,
    canvasSide,
    drawWidth,
    drawHeight,
    offsetX,
    offsetY,
    wasDownscaled: longest > maxSide,
    isLowResolution,
    lowResolutionWarning: isLowResolution
      ? `Low resolution (${safeW}×${safeH} px). Photos under ${lowResThreshold} px may look blurry when shoppers zoom.`
      : null,
  };
}

function readAsciiRange(bytes: Uint8Array, start: number, end: number): string {
  const clampedEnd = Math.min(bytes.length, end);
  let out = '';
  for (let i = start; i < clampedEnd; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Detects HEIC/HEIF and other unsupported formats from extension, MIME, or file header bytes
 * so users receive an actionable explanation rather than a generic decode error.
 */
export function detectUnsupportedProductImageReason(
  fileName: string,
  declaredMime?: string | null,
  headerBytes?: Uint8Array | null
): string | null {
  const name = (fileName || 'image').trim() || 'image';
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const mime = (declaredMime || '').split(';')[0].trim().toLowerCase();

  let headerBrand = '';
  let asciiHead = '';
  if (headerBytes && headerBytes.length >= 12) {
    asciiHead = readAsciiRange(headerBytes, 0, 16);
    if (readAsciiRange(headerBytes, 4, 8) === 'ftyp') {
      headerBrand = readAsciiRange(headerBytes, 8, 12).toLowerCase();
    }
  }

  const isHeicBrand = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(
    headerBrand
  );
  if (
    ext === 'heic' ||
    ext === 'heif' ||
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    isHeicBrand
  ) {
    return `"${name}" is in HEIC/HEIF format, which is not supported. Please convert it to JPEG, PNG, or WebP (on iPhone, go to Settings -> Camera -> Formats -> Most Compatible).`;
  }

  const isAvifBrand = headerBrand === 'avif' || headerBrand === 'avis';
  if (ext === 'avif' || mime === 'image/avif' || isAvifBrand) {
    return `"${name}" is in AVIF format, which is not allowed in the product gallery. Please upload JPEG, PNG, or WebP.`;
  }

  if (
    ext === 'gif' ||
    mime === 'image/gif' ||
    asciiHead.startsWith('GIF87a') ||
    asciiHead.startsWith('GIF89a')
  ) {
    return `"${name}" is a GIF image. Product photos must be JPEG, PNG, or WebP.`;
  }

  if (ext === 'svg' || mime === 'image/svg+xml' || asciiHead.trimStart().startsWith('<svg')) {
    return `"${name}" is an SVG vector file. Please upload a raster JPEG, PNG, or WebP product photo.`;
  }

  if (ext === 'pdf' || mime === 'application/pdf' || asciiHead.startsWith('%PDF-')) {
    return `"${name}" is a PDF document, not a product photo. Please upload JPEG, PNG, or WebP.`;
  }

  if (
    ext &&
    !['jpg', 'jpeg', 'png', 'webp'].includes(ext) &&
    (!mime || !ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(mime))
  ) {
    return `"${name}" uses unsupported format (.${ext}). Please upload JPEG, PNG, or WebP.`;
  }

  if (
    mime &&
    mime !== 'image/jpg' &&
    !ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(mime)
  ) {
    return `"${name}" has unsupported MIME type "${mime}". Only JPEG, PNG, and WebP are allowed.`;
  }

  return null;
}

export function productMimeToExtension(mime: string): 'jpg' | 'png' | 'webp' {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

export type ServerProductImageValidationResult =
  | { valid: true; normalizedMime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' }
  | { valid: false; error: string; status: 400 | 413 | 415 };

/**
 * Validates an uploaded product image buffer on the server using magic bytes,
 * explicitly blocking HEIC, GIF, SVG, AVIF, spoofed MIME headers, and oversized payloads.
 */
export function validateProductImageBuffer(
  buffer: Buffer,
  fileName: string,
  declaredMime?: string | null,
  maxBytes = PRODUCT_IMAGE_MAX_BYTES
): ServerProductImageValidationResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, status: 400, error: 'Uploaded image file is empty.' };
  }

  if (buffer.length > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return {
      valid: false,
      status: 413,
      error: `Image exceeds the ${limitMb} MB size limit.`,
    };
  }

  const unsupportedReason = detectUnsupportedProductImageReason(
    fileName,
    declaredMime,
    buffer.subarray(0, 16)
  );
  if (unsupportedReason) {
    return { valid: false, status: 415, error: unsupportedReason };
  }

  const detectedMime = detectImageMimeFromBytes(buffer);
  if (!detectedMime || !ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(detectedMime)) {
    return {
      valid: false,
      status: 415,
      error: 'Invalid or unsupported image file. Only JPEG, PNG, and WebP photos are allowed.',
    };
  }

  const normalizedDeclared = (declaredMime || '').split(';')[0].trim().toLowerCase();
  const normalizedDeclAlias = normalizedDeclared === 'image/jpg' ? 'image/jpeg' : normalizedDeclared;
  if (!normalizedDeclAlias) {
    return {
      valid: true,
      normalizedMime: detectedMime as 'image/jpeg' | 'image/png' | 'image/webp',
      ext: productMimeToExtension(detectedMime),
    };
  }
  if (!ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(normalizedDeclAlias)) {
    return {
      valid: false,
      status: 415,
      error: `Unsupported image format "${normalizedDeclared}". Only JPEG, PNG, and WebP are allowed.`,
    };
  }

  return {
    valid: true,
    normalizedMime: detectedMime as 'image/jpeg' | 'image/png' | 'image/webp',
    ext: productMimeToExtension(detectedMime),
  };
}

export type WebDownloadedImageValidationResult =
  | {
      valid: true;
      normalizedMime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'image/avif';
      ext: 'jpg' | 'png' | 'webp' | 'gif' | 'avif';
    }
  | { valid: false; error: string; status: 400 | 413 | 415 };

function detectExtendedWebImageMimeFromBytes(buffer: Buffer): string | null {
  const baseMime = detectImageMimeFromBytes(buffer);
  if (baseMime) return baseMime;

  if (buffer.length >= 12) {
    const boxType = readAsciiRange(buffer, 4, 8);
    if (boxType === 'ftyp') {
      const brand = readAsciiRange(buffer, 8, 12).toLowerCase();
      if (brand === 'avif' || brand === 'avis') {
        return 'image/avif';
      }
    }
  }
  return null;
}

/**
 * Validates an external web image download on the server for Phase 2 conversion.
 * Unlike direct gallery uploads, accepts AVIF and GIF magic bytes cleanly so `sharp`
 * can convert them into square WebP/JPEG before storing in `product-images`.
 */
export function validateWebDownloadedImageBuffer(
  buffer: Buffer,
  fileName: string,
  declaredMime?: string | null,
  maxBytes = PRODUCT_IMAGE_MAX_BYTES
): WebDownloadedImageValidationResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, status: 400, error: 'Downloaded image response was empty.' };
  }

  if (buffer.length > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return {
      valid: false,
      status: 413,
      error: `Downloaded image exceeds the ${limitMb} MB size limit.`,
    };
  }

  const head = buffer.subarray(0, 32);
  const asciiStart = readAsciiRange(head, 0, 32).trimStart().toLowerCase();
  if (asciiStart.startsWith('<!doctype') || asciiStart.startsWith('<html') || asciiStart.startsWith('<?xml')) {
    return {
      valid: false,
      status: 415,
      error: 'Host returned an HTML/XML page instead of an image file.',
    };
  }
  if (asciiStart.startsWith('<svg')) {
    return { valid: false, status: 415, error: 'SVG vector files are not allowed.' };
  }
  if (asciiStart.startsWith('%pdf-')) {
    return { valid: false, status: 415, error: 'PDF documents are not product images.' };
  }

  const detectedMime = detectExtendedWebImageMimeFromBytes(buffer);
  if (!detectedMime || !ALLOWED_WEB_DOWNLOAD_IMAGE_MIME_TYPES.has(detectedMime)) {
    const heicReason = detectUnsupportedProductImageReason(fileName, declaredMime, head);
    return {
      valid: false,
      status: 415,
      error:
        heicReason ||
        `Unrecognized or unsupported image payload (${declaredMime || fileName}). Allowed web downloads: JPEG, PNG, WebP, AVIF, GIF.`,
    };
  }

  const normalizedDeclared = (declaredMime || '').split(';')[0].trim().toLowerCase();
  if (
    normalizedDeclared &&
    (normalizedDeclared.startsWith('text/') ||
      normalizedDeclared === 'application/json' ||
      normalizedDeclared === 'application/xml' ||
      normalizedDeclared === 'image/svg+xml')
  ) {
    return {
      valid: false,
      status: 415,
      error: `Host returned "${normalizedDeclared}" content-type instead of a raster image.`,
    };
  }

  const ext: 'jpg' | 'png' | 'webp' | 'gif' | 'avif' =
    detectedMime === 'image/png'
      ? 'png'
      : detectedMime === 'image/webp'
        ? 'webp'
        : detectedMime === 'image/gif'
          ? 'gif'
          : detectedMime === 'image/avif'
            ? 'avif'
            : 'jpg';

  return {
    valid: true,
    normalizedMime: detectedMime as
      | 'image/jpeg'
      | 'image/png'
      | 'image/webp'
      | 'image/gif'
      | 'image/avif',
    ext,
  };
}

/**
 * Extracts the storage object path inside the `product-images` bucket from a Supabase public URL.
 * Returns null for external URLs or placeholder paths.
 */
export function extractProductImageStoragePath(url: string): string | null {
  const trimmed = (url || '').trim();
  if (!trimmed) return null;

  const marker = `/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/`;
  const idx = trimmed.indexOf(marker);
  if (idx === -1) return null;

  const afterMarker = trimmed.slice(idx + marker.length).split('?')[0].split('#')[0];
  try {
    const decoded = decodeURIComponent(afterMarker).replace(/^\/+/, '');
    if (!decoded || decoded.includes('..')) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Checks whether deleting `targetUrl` from `product-images` storage is safe, ensuring no other
 * product still references the same URL or storage path.
 */
export function isProductImageReferencedByOthers(
  targetUrl: string,
  otherProducts: Array<{ id: string; images?: string[] | null }>,
  excludeProductId?: string
): boolean {
  const cleanTarget = (targetUrl || '').trim();
  if (!cleanTarget) return false;
  const targetStoragePath = extractProductImageStoragePath(cleanTarget);

  for (const prod of otherProducts) {
    if (excludeProductId && prod.id === excludeProductId) continue;
    const imgs = Array.isArray(prod.images) ? prod.images : [];
    for (const img of imgs) {
      const candidate = (img || '').trim();
      if (!candidate) continue;
      if (candidate === cleanTarget) return true;
      if (targetStoragePath) {
        const candidatePath = extractProductImageStoragePath(candidate);
        if (candidatePath && candidatePath === targetStoragePath) {
          return true;
        }
      }
    }
  }

  return false;
}
