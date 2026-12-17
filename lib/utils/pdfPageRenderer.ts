'use client';

import {
  DEFAULT_INVOICE_MAX_PDF_BYTES,
  DEFAULT_INVOICE_MAX_PDF_PAGES,
  INVOICE_MAX_PAGE_IMAGE_BYTES,
} from '@/lib/utils/invoiceUploadLimits';

export type RenderedPdfPage = {
  pageNumber: number;
  totalPages: number;
  sourceFileName: string;
  imageBlob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  extractedTextLength: number;
  nonWhiteRatio: number;
  isBlank: boolean;
  skipReason?: string;
};

let pdfWorkerConfigured = false;

async function getPdfJs() {
  // Use legacy build so core-js polyfills support older mobile Safari / Android Chrome browsers
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!pdfWorkerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    pdfWorkerConfigured = true;
  }
  return pdfjs;
}

/**
 * Conservatively evaluates whether a rendered canvas page is genuinely blank
 * (e.g., blank separator sheet with almost zero dark ink pixels AND negligible text).
 * Never treats a continuation or totals page with readable text/lines as blank.
 */
export function assessCanvasBlankConservatively(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  extractedTextLength: number
): { isBlank: boolean; nonWhiteRatio: number } {
  // If PDF text layer already contains meaningful characters, never mark blank
  if (extractedTextLength >= 8) {
    return { isBlank: false, nonWhiteRatio: 1 };
  }

  try {
    const step = 4; // Fast deterministic sampling across full page
    const data = ctx.getImageData(0, 0, width, height).data;
    let sampled = 0;
    let inkPixels = 0;

    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        // Consider any pixel meaningfully darker than off-white paper as ink/content
        if (r < 238 || g < 238 || b < 238) {
          inkPixels += 1;
        }
        sampled += 1;
      }
    }

    const nonWhiteRatio = sampled > 0 ? inkPixels / sampled : 0;
    // Ultra-conservative threshold: < 0.25% non-white area AND < 8 chars text
    return {
      isBlank: nonWhiteRatio < 0.0025 && extractedTextLength < 8,
      nonWhiteRatio,
    };
  } catch {
    return { isBlank: false, nonWhiteRatio: 1 };
  }
}

async function encodeCanvasUnderLimit(
  canvas: HTMLCanvasElement,
  maxBytes: number
): Promise<Blob> {
  const qualities = [0.88, 0.78, 0.65, 0.5];
  for (const quality of qualities) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (blob && blob.size > 0 && blob.size <= maxBytes) {
      return blob;
    }
  }
  const fallback = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.45)
  );
  if (!fallback || fallback.size === 0) {
    throw new Error('Failed to encode rendered PDF page image.');
  }
  return fallback;
}

/**
 * Splits a multi-page PDF into ~220 DPI JPEG page images in the browser using Apache-2.0 pdfjs-dist.
 * Enforces configurable size and page limits, and maps password/corrupt/empty errors cleanly.
 */
export async function renderPdfFileToPageImages(
  file: File,
  options?: {
    maxBytes?: number;
    maxPages?: number;
    maxPageImageBytes?: number;
    targetDpi?: number;
    onPageRendered?: (done: number, total: number) => void;
  }
): Promise<RenderedPdfPage[]> {
  const maxBytes = options?.maxBytes ?? DEFAULT_INVOICE_MAX_PDF_BYTES;
  const maxPages = options?.maxPages ?? DEFAULT_INVOICE_MAX_PDF_PAGES;
  const maxPageImageBytes = options?.maxPageImageBytes ?? INVOICE_MAX_PAGE_IMAGE_BYTES;
  const targetDpi = options?.targetDpi ?? 220;

  if (file.size <= 0) {
    throw new Error('Selected PDF file is empty (0 bytes).');
  }

  if (file.size > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
    const actualMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `PDF "${file.name}" is ${actualMb} MB, exceeding the ${limitMb} MB upload limit.`
    );
  }

  const buffer = await file.arrayBuffer();
  const header = new TextDecoder('ascii').decode(new Uint8Array(buffer.slice(0, 8)));
  if (!header.includes('%PDF-')) {
    throw new Error(
      `File "${file.name}" does not have a valid PDF header. Please select a valid PDF or image.`
    );
  }

  const pdfjs = await getPdfJs();
  let pdfDoc: any;

  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    const name = String(err?.name || '');
    const msg = String(err?.message || '');
    if (name === 'PasswordException' || /password/i.test(msg)) {
      throw new Error(
        `PDF "${file.name}" is password-protected. Please unlock or remove the password before uploading.`
      );
    }
    throw new Error(
      `Could not open PDF "${file.name}" (file may be corrupted or unsupported): ${msg || 'Invalid PDF'}`
    );
  }

  const totalPages = Number(pdfDoc?.numPages || 0);
  if (totalPages <= 0) {
    await pdfDoc?.destroy?.();
    throw new Error(`PDF "${file.name}" contains 0 pages.`);
  }

  if (totalPages > maxPages) {
    await pdfDoc?.destroy?.();
    throw new Error(
      `PDF "${file.name}" has ${totalPages} pages, exceeding the ${maxPages}-page limit per upload.`
    );
  }

  const rendered: RenderedPdfPage[] = [];

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const rawScale = targetDpi / 72;
      // Cap rendered canvas dimensions cleanly to protect browser RAM on oversize plotter pages
      const maxEdgePx = 2400;
      const clampedScale = Math.min(
        rawScale,
        maxEdgePx / Math.max(baseViewport.width || 1, baseViewport.height || 1)
      );
      const viewport = page.getViewport({ scale: Math.max(1.2, clampedScale) });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        throw new Error('Browser canvas 2D context is unavailable.');
      }

      // Paint opaque white paper backdrop so transparent PDF backgrounds render cleanly in JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;

      let extractedTextLength = 0;
      try {
        const textContent = await page.getTextContent();
        const combined = (textContent?.items || [])
          .map((item: any) => String(item?.str || ''))
          .join('')
          .replace(/\s+/g, '');
        extractedTextLength = combined.length;
      } catch {
        extractedTextLength = 0;
      }

      const blankCheck = assessCanvasBlankConservatively(
        ctx,
        canvas.width,
        canvas.height,
        extractedTextLength
      );

      const imageBlob = await encodeCanvasUnderLimit(canvas, maxPageImageBytes);
      const previewUrl = URL.createObjectURL(imageBlob);

      // Release per-page canvas bitmap & pdf.js resources immediately so large (up to 20 MB) PDFs stay low-memory
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup?.();

      rendered.push({
        pageNumber: pageNum,
        totalPages,
        sourceFileName: file.name,
        imageBlob,
        previewUrl,
        width: canvas.width,
        height: canvas.height,
        extractedTextLength,
        nonWhiteRatio: blankCheck.nonWhiteRatio,
        isBlank: blankCheck.isBlank,
        ...(blankCheck.isBlank ? { skipReason: 'Blank page detected' } : {}),
      });

      options?.onPageRendered?.(pageNum, totalPages);
    }
  } finally {
    await pdfDoc?.destroy?.();
  }

  return rendered;
}

/**
 * Physically rotates an image Blob 90 degrees clockwise on canvas (used for sideways scans).
 */
export async function rotateImageBlob90Clockwise(
  blob: Blob,
  maxPageImageBytes = INVOICE_MAX_PAGE_IMAGE_BYTES
): Promise<{ rotatedBlob: Blob; previewUrl: string }> {
  const sourceUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode page image for rotation.'));
      el.src = sourceUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.height;
    canvas.height = img.width;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas context unavailable.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);

    const rotatedBlob = await encodeCanvasUnderLimit(canvas, maxPageImageBytes);
    const previewUrl = URL.createObjectURL(rotatedBlob);
    return { rotatedBlob, previewUrl };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
