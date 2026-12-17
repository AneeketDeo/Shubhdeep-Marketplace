import {
  computeSquareWhiteFitDimensions,
  detectUnsupportedProductImageReason,
  PRODUCT_IMAGE_CANVAS_MAX_SIDE,
  PRODUCT_IMAGE_MAX_BYTES,
} from '@/lib/utils/productImageUpload';

export type ProcessedProductImageResult = {
  file: File;
  mimeType: 'image/webp' | 'image/jpeg';
  bytes: number;
  previewUrl: string;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  wasDownscaled: boolean;
  isLowResolution: boolean;
  lowResolutionWarning: string | null;
  matchThumbnailBase64: string;
  matchThumbnailMimeType: 'image/jpeg';
};

type DecodedSource = {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
};

async function decodeImageRespectingOrientation(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement decoding below (also respects EXIF orientation in modern browsers)
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to decode "${file.name}". Please ensure it is a valid JPEG, PNG, or WebP photo.`));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

async function encodeCompressedBlob(
  canvas: HTMLCanvasElement,
  maxBytes: number
): Promise<{ blob: Blob; mimeType: 'image/webp' | 'image/jpeg' }> {
  const attempts: Array<{ mime: 'image/webp' | 'image/jpeg'; qualities: number[] }> = [
    { mime: 'image/webp', qualities: [0.88, 0.8, 0.72, 0.62] },
    { mime: 'image/jpeg', qualities: [0.88, 0.8, 0.72, 0.6] },
  ];

  let smallestFallback: { blob: Blob; mimeType: 'image/webp' | 'image/jpeg' } | null = null;

  for (const attempt of attempts) {
    for (const q of attempt.qualities) {
      const blob = await canvasToBlob(canvas, attempt.mime, q);
      if (!blob || blob.type !== attempt.mime) {
        // Browser does not support encoding this mime (e.g. older Safari WebP) -> try next mime
        break;
      }
      if (!smallestFallback || blob.size < smallestFallback.blob.size) {
        smallestFallback = { blob, mimeType: attempt.mime };
      }
      if (blob.size <= Math.min(maxBytes, 1_500_000)) {
        return { blob, mimeType: attempt.mime };
      }
      if (blob.size <= maxBytes && q <= 0.72) {
        return { blob, mimeType: attempt.mime };
      }
    }
  }

  if (smallestFallback && smallestFallback.blob.size <= maxBytes) {
    return smallestFallback;
  }

  throw new Error(
    `Compressed image is still larger than ${(maxBytes / (1024 * 1024)).toFixed(0)} MB. Please choose a smaller photo.`
  );
}

/**
 * Validates format (blocking HEIC/GIF/SVG/AVIF clearly), respects EXIF orientation,
 * fits onto a square white canvas without upscaling small images, fills transparency
 * with white, compresses under the server cap, and generates a compact AI match thumbnail.
 */
export async function processProductImageInBrowser(
  file: File
): Promise<ProcessedProductImageResult> {
  const headSlice = await file.slice(0, 16).arrayBuffer();
  const unsupported = detectUnsupportedProductImageReason(
    file.name,
    file.type,
    new Uint8Array(headSlice)
  );
  if (unsupported) {
    throw new Error(unsupported);
  }

  const decoded = await decodeImageRespectingOrientation(file);

  try {
    const layout = computeSquareWhiteFitDimensions(
      decoded.width,
      decoded.height,
      PRODUCT_IMAGE_CANVAS_MAX_SIDE
    );

    const canvas = document.createElement('canvas');
    canvas.width = layout.canvasSide;
    canvas.height = layout.canvasSide;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas context is unavailable.');
    }

    // Fill transparency cleanly with white before drawing the photo
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, layout.canvasSide, layout.canvasSide);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      decoded.source,
      layout.offsetX,
      layout.offsetY,
      layout.drawWidth,
      layout.drawHeight
    );

    const { blob, mimeType } = await encodeCompressedBlob(canvas, PRODUCT_IMAGE_MAX_BYTES);
    const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'product-photo';
    const processedFile = new File([blob], `${baseName}.${ext}`, {
      type: mimeType,
      lastModified: Date.now(),
    });
    const previewUrl = URL.createObjectURL(blob);

    // Compact <= 768px JPEG thumbnail for fast two-stage vision matching
    const thumbSide = Math.min(768, layout.canvasSide);
    let matchThumbnailBase64 = '';
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbSide;
    thumbCanvas.height = thumbSide;
    const thumbCtx = thumbCanvas.getContext('2d');
    if (thumbCtx) {
      thumbCtx.fillStyle = '#FFFFFF';
      thumbCtx.fillRect(0, 0, thumbSide, thumbSide);
      thumbCtx.imageSmoothingEnabled = true;
      thumbCtx.imageSmoothingQuality = 'high';
      thumbCtx.drawImage(canvas, 0, 0, thumbSide, thumbSide);
      const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.8);
      matchThumbnailBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
    }

    return {
      file: processedFile,
      mimeType,
      bytes: blob.size,
      previewUrl,
      originalWidth: layout.srcWidth,
      originalHeight: layout.srcHeight,
      outputWidth: layout.canvasSide,
      outputHeight: layout.canvasSide,
      wasDownscaled: layout.wasDownscaled,
      isLowResolution: layout.isLowResolution,
      lowResolutionWarning: layout.lowResolutionWarning,
      matchThumbnailBase64,
      matchThumbnailMimeType: 'image/jpeg',
    };
  } finally {
    decoded.cleanup();
  }
}
