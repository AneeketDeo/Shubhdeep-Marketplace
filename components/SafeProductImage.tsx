'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';

type SafeProductImageProps = {
  src?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
};

export function resolveProductImageSrc(src?: string | null): string {
  const cleaned = typeof src === 'string' ? src.trim() : '';
  return cleaned || '/placeholder-product.svg';
}

/**
 * Renders product imagery cleanly with direct remote loading (`unoptimized`)
 * so external storage URLs avoid /_next/image optimizer 500 errors, and swaps
 * cleanly to the local placeholder if an asset URL fails to load.
 */
export function SafeProductImage({
  src,
  alt,
  className = 'object-contain p-2',
  sizes,
  priority = false,
}: SafeProductImageProps) {
  const initialSrc = resolveProductImageSrc(src);
  const [imgSrc, setImgSrc] = useState(initialSrc);

  useEffect(() => {
    setImgSrc(resolveProductImageSrc(src));
  }, [src]);

  return (
    <Image
      src={imgSrc}
      alt={alt}
      fill
      unoptimized
      priority={priority}
      loading={priority ? undefined : 'lazy'}
      sizes={sizes}
      className={className}
      onError={() => {
        if (imgSrc !== '/placeholder-product.svg') {
          setImgSrc('/placeholder-product.svg');
        }
      }}
    />
  );
}
