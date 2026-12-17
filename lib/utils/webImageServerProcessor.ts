import sharp from 'sharp';
import {
  computeSquareWhiteFitDimensions,
  PRODUCT_IMAGE_CANVAS_MAX_SIDE,
  PRODUCT_IMAGE_MAX_BYTES,
} from '@/lib/utils/productImageUpload';

export type ServerNormalizedProductImage = {
  buffer: Buffer;
  mimeType: 'image/webp' | 'image/jpeg';
  ext: 'webp' | 'jpg';
  fileName: string;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  wasDownscaled: boolean;
  isLowResolution: boolean;
  lowResolutionWarning: string | null;
};

/**
 * Resizes, EXIF-orients, pads onto a square white #FFFFFF canvas (filling transparency
 * without upscaling small images), and compresses under the 4 MB bucket limit cleanly
 * on the server so raw multi-megabyte web downloads never cross Vercel response limits.
 */
export async function normalizeProductImageOnServer(
  rawBuffer: Buffer,
  fileBaseName = 'web-product',
  maxOutputBytes = PRODUCT_IMAGE_MAX_BYTES
): Promise<ServerNormalizedProductImage> {
  // Apply EXIF orientation first (single page/frame so animated GIFs convert cleanly to static images)
  const oriented = await sharp(rawBuffer, { pages: 1 })
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const srcW = oriented.info.width || 1;
  const srcH = oriented.info.height || 1;
  const layout = computeSquareWhiteFitDimensions(
    srcW,
    srcH,
    PRODUCT_IMAGE_CANVAS_MAX_SIDE
  );

  // Fill any alpha channel cleanly with white and center onto square canvas without stretching or upscaling
  const composedPipeline = () =>
    sharp(oriented.data)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .resize({
        width: layout.canvasSide,
        height: layout.canvasSide,
        fit: 'contain',
        background: { r: 255, g: 255, b: 255, alpha: 1 },
        withoutEnlargement: true,
      });

  const cleanBase = fileBaseName.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'web-product';

  for (const quality of [86, 78, 70, 58]) {
    const out = await composedPipeline().webp({ quality }).toBuffer();
    if (out.length <= maxOutputBytes) {
      return {
        buffer: out,
        mimeType: 'image/webp',
        ext: 'webp',
        fileName: `${cleanBase}.webp`,
        originalWidth: layout.srcWidth,
        originalHeight: layout.srcHeight,
        outputWidth: layout.canvasSide,
        outputHeight: layout.canvasSide,
        wasDownscaled: layout.wasDownscaled,
        isLowResolution: layout.isLowResolution,
        lowResolutionWarning: layout.lowResolutionWarning,
      };
    }
  }

  for (const quality of [82, 72, 60]) {
    const out = await composedPipeline().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= maxOutputBytes) {
      return {
        buffer: out,
        mimeType: 'image/jpeg',
        ext: 'jpg',
        fileName: `${cleanBase}.jpg`,
        originalWidth: layout.srcWidth,
        originalHeight: layout.srcHeight,
        outputWidth: layout.canvasSide,
        outputHeight: layout.canvasSide,
        wasDownscaled: layout.wasDownscaled,
        isLowResolution: layout.isLowResolution,
        lowResolutionWarning: layout.lowResolutionWarning,
      };
    }
  }

  throw new Error(
    `Normalized image still exceeds the ${(maxOutputBytes / (1024 * 1024)).toFixed(0)} MB bucket limit.`
  );
}

/**
 * Generates a compact thumbnail (<= 320px WebP, typically 8-25 KB) for UI candidate review
 * and Vision vetting so huge raw external images are never sent to the browser.
 */
export async function createCompactWebCandidateThumbnail(
  rawBuffer: Buffer,
  maxSide = 320
): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/webp';
  width: number;
  height: number;
}> {
  const oriented = await sharp(rawBuffer, { pages: 1 })
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const width = oriented.info.width || 0;
  const height = oriented.info.height || 0;
  const thumbSide = Math.min(maxSide, Math.max(1, width, height));

  const thumbBuf = await sharp(oriented.data)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize({
      width: thumbSide,
      height: thumbSide,
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 },
      withoutEnlargement: true,
    })
    .webp({ quality: 74 })
    .toBuffer();

  const base64 = thumbBuf.toString('base64');
  return {
    dataUrl: `data:image/webp;base64,${base64}`,
    base64,
    mimeType: 'image/webp',
    width,
    height,
  };
}
