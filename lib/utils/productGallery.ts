export type ZoomCoordinates = {
  cursorX: number;
  cursorY: number;
  lensLeftPct: number;
  lensTopPct: number;
};

export const LENS_BOX_SIZE_PCT = 36;

export function normalizeGalleryImages(images?: (string | null | undefined)[] | null): string[] {
  if (!Array.isArray(images)) {
    return ['/placeholder-product.svg'];
  }

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of images) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
  }

  return cleaned.length > 0 ? cleaned : ['/placeholder-product.svg'];
}

export function cycleGalleryIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  const normalized = ((current % total) + total) % total;
  return (((normalized + delta) % total) + total) % total;
}

export function clampZoomCoordinates(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number; width: number; height: number }
): ZoomCoordinates {
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);

  const rawXPct = ((clientX - bounds.left) / width) * 100;
  const rawYPct = ((clientY - bounds.top) / height) * 100;

  const cursorX = Math.min(100, Math.max(0, rawXPct));
  const cursorY = Math.min(100, Math.max(0, rawYPct));

  const halfLens = LENS_BOX_SIZE_PCT / 2;
  const maxLens = 100 - LENS_BOX_SIZE_PCT;

  const lensLeftPct = Math.min(maxLens, Math.max(0, cursorX - halfLens));
  const lensTopPct = Math.min(maxLens, Math.max(0, cursorY - halfLens));

  return {
    cursorX,
    cursorY,
    lensLeftPct,
    lensTopPct,
  };
}
