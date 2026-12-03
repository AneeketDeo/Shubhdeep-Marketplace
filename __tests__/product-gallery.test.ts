import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  LENS_BOX_SIZE_PCT,
  clampZoomCoordinates,
  cycleGalleryIndex,
  normalizeGalleryImages,
} from '@/lib/utils/productGallery';

describe('Product Detail Gallery — Multi-Photo Switching & Amazon-Style Zoom', () => {
  it('deduplicates product images, strips empty entries, and falls back to placeholder', () => {
    expect(normalizeGalleryImages(null)).toEqual(['/placeholder-product.svg']);
    expect(normalizeGalleryImages(['', '   '])).toEqual(['/placeholder-product.svg']);
    expect(
      normalizeGalleryImages([
        ' https://example.com/1.jpg ',
        'https://example.com/2.jpg',
        'https://example.com/1.jpg',
        '',
        'https://example.com/3.jpg',
        'https://example.com/4.jpg',
        'https://example.com/5.jpg',
      ])
    ).toEqual([
      'https://example.com/1.jpg',
      'https://example.com/2.jpg',
      'https://example.com/3.jpg',
      'https://example.com/4.jpg',
      'https://example.com/5.jpg',
    ]);
  });

  it('cycles product photo indices smoothly forward and backward', () => {
    expect(cycleGalleryIndex(0, -1, 4)).toBe(3);
    expect(cycleGalleryIndex(3, 1, 4)).toBe(0);
    expect(cycleGalleryIndex(1, 1, 4)).toBe(2);
    expect(cycleGalleryIndex(0, 1, 1)).toBe(0);
    expect(cycleGalleryIndex(0, 1, 0)).toBe(0);
  });

  it('clamps hover cursor coordinates and lens box offsets cleanly inside bounds', () => {
    const center = clampZoomCoordinates(250, 250, {
      left: 50,
      top: 50,
      width: 400,
      height: 400,
    });
    expect(center.cursorX).toBe(50);
    expect(center.cursorY).toBe(50);
    expect(center.lensLeftPct).toBeCloseTo(50 - LENS_BOX_SIZE_PCT / 2);
    expect(center.lensTopPct).toBeCloseTo(50 - LENS_BOX_SIZE_PCT / 2);

    const clampedEdge = clampZoomCoordinates(999, -20, {
      left: 50,
      top: 50,
      width: 400,
      height: 400,
    });
    expect(clampedEdge.cursorX).toBe(100);
    expect(clampedEdge.cursorY).toBe(0);
    expect(clampedEdge.lensLeftPct).toBe(100 - LENS_BOX_SIZE_PCT);
    expect(clampedEdge.lensTopPct).toBe(0);
  });

  it('wires clickable multi-photo thumbnails, hover lens flyout, and lightbox zoom into ProductDetailPage', () => {
    const detailSrc = fs.readFileSync(
      path.join(process.cwd(), 'app/product/[id]/page.tsx'),
      'utf8'
    );
    const gallerySrc = fs.readFileSync(
      path.join(process.cwd(), 'components/ProductImageGallery.tsx'),
      'utf8'
    );
    const safeImgSrc = fs.readFileSync(
      path.join(process.cwd(), 'components/SafeProductImage.tsx'),
      'utf8'
    );

    expect(detailSrc).toContain('<ProductImageGallery');
    expect(gallerySrc).toContain('aria-label="Product photo thumbnails"');
    expect(gallerySrc).toContain('onMouseEnter={() =>');
    expect(gallerySrc).toContain('2.5x Magnified');
    expect(gallerySrc).toContain('scale(2.5)');
    expect(gallerySrc).toContain('scale(2.4)');
    expect(gallerySrc).toContain('aria-label="Close expanded image viewer"');
    expect(safeImgSrc).toContain('useEffect(');
  });
});
