'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  X,
  Maximize2,
} from 'lucide-react';
import { SafeProductImage } from '@/components/SafeProductImage';
import {
  LENS_BOX_SIZE_PCT,
  ZoomCoordinates,
  clampZoomCoordinates,
  cycleGalleryIndex,
  normalizeGalleryImages,
} from '@/lib/utils/productGallery';

type ProductImageGalleryProps = {
  images?: (string | null | undefined)[] | null;
  title: string;
  discountPct?: number;
  hasDiscount?: boolean;
};

const DEFAULT_ZOOM_COORDS: ZoomCoordinates = {
  cursorX: 50,
  cursorY: 50,
  lensLeftPct: (100 - LENS_BOX_SIZE_PCT) / 2,
  lensTopPct: (100 - LENS_BOX_SIZE_PCT) / 2,
};

export function ProductImageGallery({
  images,
  title,
  discountPct = 0,
  hasDiscount = false,
}: ProductImageGalleryProps) {
  const galleryImages = normalizeGalleryImages(images);
  const hasMultiple = galleryImages.length > 1;

  const [activeIndex, setActiveIndex] = useState(0);
  const [isHoverZooming, setIsHoverZooming] = useState(false);
  const [zoomCoords, setZoomCoords] = useState<ZoomCoordinates>(DEFAULT_ZOOM_COORDS);
  const [flyoutBroken, setFlyoutBroken] = useState(false);

  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const [lightboxCoords, setLightboxCoords] = useState<ZoomCoordinates>(DEFAULT_ZOOM_COORDS);

  const stageRef = useRef<HTMLDivElement>(null);
  const lightboxStageRef = useRef<HTMLDivElement>(null);

  const safeIndex = activeIndex < galleryImages.length ? activeIndex : 0;
  const activeSrc = galleryImages[safeIndex] || '/placeholder-product.svg';

  useEffect(() => {
    setFlyoutBroken(false);
  }, [activeSrc]);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => cycleGalleryIndex(prev, -1, galleryImages.length));
    setLightboxZoomed(false);
  }, [galleryImages.length]);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => cycleGalleryIndex(prev, 1, galleryImages.length));
    setLightboxZoomed(false);
  }, [galleryImages.length]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
        setLightboxZoomed(false);
      } else if (e.key === 'ArrowLeft' && hasMultiple) {
        goPrev();
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        goNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [lightboxOpen, hasMultiple, goPrev, goNext]);

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    setZoomCoords(clampZoomCoordinates(e.clientX, e.clientY, rect));
    if (!isHoverZooming) setIsHoverZooming(true);
  };

  const handleStagePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    setZoomCoords(clampZoomCoordinates(e.clientX, e.clientY, rect));
    setIsHoverZooming(true);
  };

  const handleStagePointerLeave = () => {
    setIsHoverZooming(false);
  };

  const handleLightboxMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!lightboxZoomed || !lightboxStageRef.current) return;
    const rect = lightboxStageRef.current.getBoundingClientRect();
    setLightboxCoords(clampZoomCoordinates(e.clientX, e.clientY, rect));
  };

  const toggleLightboxZoom = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!lightboxStageRef.current) return;
    const rect = lightboxStageRef.current.getBoundingClientRect();
    setLightboxCoords(clampZoomCoordinates(e.clientX, e.clientY, rect));
    setLightboxZoomed((prev) => !prev);
  };

  return (
    <div className="relative">
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-stretch">
        {/* Clickable Thumbnail Strip (vertical left rail on desktop, horizontal strip on mobile) */}
        {hasMultiple && (
          <div
            role="list"
            aria-label="Product photo thumbnails"
            className="order-2 sm:order-1 flex sm:flex-col gap-2.5 overflow-x-auto sm:overflow-y-auto sm:w-20 sm:max-h-[420px] pb-1 sm:pb-0 sm:pr-0.5 shrink-0"
          >
            {galleryImages.map((imgUrl, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setLightboxZoomed(false);
                  }}
                  onMouseEnter={() => {
                    setActiveIndex(idx);
                    setLightboxZoomed(false);
                  }}
                  aria-label={`View photo ${idx + 1} of ${galleryImages.length}`}
                  aria-pressed={isSelected}
                  className={`relative h-16 w-16 sm:h-[72px] sm:w-full rounded-xl overflow-hidden border bg-slate-50 shrink-0 transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                    isSelected
                      ? 'border-indigo-600 ring-2 ring-indigo-600 shadow-sm'
                      : 'border-gray-200 hover:border-indigo-400'
                  }`}
                >
                  <SafeProductImage
                    src={imgUrl}
                    alt={`${title} thumbnail ${idx + 1}`}
                    className="object-contain p-1"
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Main Interactive Stage + Hover Lens */}
        <div className="order-1 sm:order-2 flex-1 min-w-0 relative">
          <div
            ref={stageRef}
            onPointerEnter={handleStagePointerEnter}
            onPointerMove={handleStagePointerMove}
            onPointerLeave={handleStagePointerLeave}
            onClick={() => {
              setLightboxZoomed(false);
              setLightboxCoords(zoomCoords);
              setLightboxOpen(true);
            }}
            role="button"
            tabIndex={0}
            aria-label={`Inspect and zoom ${title} photo ${safeIndex + 1} of ${galleryImages.length}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setLightboxZoomed(false);
                setLightboxOpen(true);
              }
            }}
            className="relative h-80 sm:h-[420px] w-full bg-slate-50 border border-gray-200 rounded-2xl overflow-hidden cursor-zoom-in group select-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <SafeProductImage
              key={activeSrc}
              src={activeSrc}
              alt={`${title} - photo ${safeIndex + 1}`}
              className="object-contain p-4"
              priority
            />

            {/* Amazon Hover Lens Box */}
            {isHoverZooming && (
              <div
                aria-hidden="true"
                style={{
                  width: `${LENS_BOX_SIZE_PCT}%`,
                  height: `${LENS_BOX_SIZE_PCT}%`,
                  left: `${zoomCoords.lensLeftPct}%`,
                  top: `${zoomCoords.lensTopPct}%`,
                }}
                className="hidden lg:block absolute pointer-events-none rounded-lg border-2 border-indigo-600/80 bg-indigo-500/15 shadow-sm backdrop-blur-[0.5px]"
              />
            )}

            {/* Discount Badge */}
            {hasDiscount && (
              <span className="absolute top-3 left-3 z-10 pointer-events-none bg-emerald-600 text-white text-xs font-bold px-3 py-1 rounded-full shadow-sm">
                {discountPct}% OFF
              </span>
            )}

            {/* Photo Counter + Expand Trigger */}
            <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
              {hasMultiple && (
                <span className="px-2.5 py-1 rounded-full bg-white/90 text-gray-800 border border-gray-200 text-[11px] font-semibold tabular-nums shadow-sm">
                  {safeIndex + 1} / {galleryImages.length}
                </span>
              )}
              <button
                type="button"
                aria-label="Open expanded image viewer"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxZoomed(false);
                  setLightboxOpen(true);
                }}
                className="h-8 w-8 rounded-full bg-white/90 hover:bg-white text-gray-800 border border-gray-200 flex items-center justify-center shadow-sm transition"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>

            {/* Previous / Next Navigation Arrows */}
            {hasMultiple && (
              <>
                <button
                  type="button"
                  aria-label="Previous product photo"
                  onClick={(e) => {
                    e.stopPropagation();
                    goPrev();
                  }}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full bg-white/90 hover:bg-white text-gray-800 border border-gray-200 shadow-md flex items-center justify-center transition sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label="Next product photo"
                  onClick={(e) => {
                    e.stopPropagation();
                    goNext();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full bg-white/90 hover:bg-white text-gray-800 border border-gray-200 shadow-md flex items-center justify-center transition sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>

          {/* Amazon-style Helper Caption */}
          <div className="mt-2 flex items-center justify-center gap-1.5 text-xs text-gray-500">
            <ZoomIn className="h-3.5 w-3.5 text-primary-container" />
            <span className="hidden lg:inline">
              {isHoverZooming
                ? 'Click image to open full-screen zoom view'
                : 'Roll over image to zoom in, or click for full view'}
            </span>
            <span className="lg:hidden">Tap image to open zoomable gallery view</span>
          </div>
        </div>
      </div>

      {/* Amazon-Style Side Zoom Flyout Window (Desktop lg+) */}
      {isHoverZooming && (
        <div
          aria-hidden="true"
          className="hidden lg:block absolute top-0 left-[calc(100%+1.5rem)] w-[min(520px,42vw)] h-[460px] z-40 rounded-2xl border border-indigo-200 bg-white shadow-2xl overflow-hidden pointer-events-none"
        >
          <div className="relative w-full h-full bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={flyoutBroken ? '/placeholder-product.svg' : activeSrc}
              alt={`${title} magnified preview`}
              onError={() => setFlyoutBroken(true)}
              style={{
                transformOrigin: `${zoomCoords.cursorX}% ${zoomCoords.cursorY}%`,
                transform: 'scale(2.5)',
              }}
              className="w-full h-full object-contain p-4 transition-transform duration-75 ease-out"
            />
            <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[11px] font-medium">
              2.5x Magnified
            </span>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox Modal with Click-to-Zoom & Pan */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} expanded image gallery`}
          onClick={() => {
            setLightboxOpen(false);
            setLightboxZoomed(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-gray-900 rounded-2xl border border-gray-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-gray-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-gray-900 truncate">
                  {title}
                </h2>
                <p className="text-xs text-gray-500">
                  Photo {safeIndex + 1} of {galleryImages.length} &middot;{' '}
                  {lightboxZoomed
                    ? 'Move cursor to inspect details (click image to reset)'
                    : 'Click image to zoom in'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setLightboxZoomed((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-indigo-50 text-xs font-semibold text-gray-800 transition"
                >
                  {lightboxZoomed ? (
                    <>
                      <ZoomOut className="h-3.5 w-3.5 text-indigo-700" />
                      <span>Reset (1x)</span>
                    </>
                  ) : (
                    <>
                      <ZoomIn className="h-3.5 w-3.5 text-indigo-700" />
                      <span>Zoom (2.4x)</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Close expanded image viewer"
                  onClick={() => {
                    setLightboxOpen(false);
                    setLightboxZoomed(false);
                  }}
                  className="p-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Main Viewport */}
            <div className="relative flex-1 min-h-[300px] sm:min-h-[420px] bg-slate-50 flex items-center justify-center overflow-hidden">
              <div
                ref={lightboxStageRef}
                onClick={toggleLightboxZoom}
                onPointerMove={handleLightboxMove}
                className={`relative w-full h-[55vh] sm:h-[62vh] overflow-hidden select-none ${
                  lightboxZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={flyoutBroken ? '/placeholder-product.svg' : activeSrc}
                  alt={`${title} expanded view ${safeIndex + 1}`}
                  onError={() => setFlyoutBroken(true)}
                  style={
                    lightboxZoomed
                      ? {
                          transformOrigin: `${lightboxCoords.cursorX}% ${lightboxCoords.cursorY}%`,
                          transform: 'scale(2.4)',
                        }
                      : undefined
                  }
                  className="w-full h-full object-contain p-4 sm:p-8 transition-transform duration-150 ease-out"
                />
              </div>

              {hasMultiple && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo in modal"
                    onClick={goPrev}
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-white/95 hover:bg-white text-gray-900 border border-gray-200 shadow-lg flex items-center justify-center transition"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo in modal"
                    onClick={goNext}
                    className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-white/95 hover:bg-white text-gray-900 border border-gray-200 shadow-lg flex items-center justify-center transition"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {/* Modal Thumbnail Strip */}
            {hasMultiple && (
              <div className="px-4 py-3 bg-white border-t border-gray-100 flex items-center justify-center gap-2.5 overflow-x-auto">
                {galleryImages.map((imgUrl, idx) => {
                  const isSelected = idx === safeIndex;
                  return (
                    <button
                      key={`modal-${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => {
                        setActiveIndex(idx);
                        setLightboxZoomed(false);
                      }}
                      aria-label={`Select photo ${idx + 1} in expanded viewer`}
                      aria-pressed={isSelected}
                      className={`relative h-14 w-14 rounded-xl overflow-hidden border bg-slate-50 shrink-0 transition ${
                        isSelected
                          ? 'border-indigo-600 ring-2 ring-indigo-600 shadow-sm'
                          : 'border-gray-200 hover:border-indigo-400'
                      }`}
                    >
                      <SafeProductImage
                        src={imgUrl}
                        alt={`${title} modal thumbnail ${idx + 1}`}
                        className="object-contain p-1"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
