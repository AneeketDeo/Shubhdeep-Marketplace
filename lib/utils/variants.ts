export type ProductVariantSelection = {
  color?: string;
  size?: string;
  style?: string;
};

export type ProductVariantOptions = {
  colors?: string[];
  sizes?: string[];
  styles?: string[];
};

function cleanOptionList(list?: unknown): string[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const cleaned = Array.from(
    new Set(
      list
        .map((item) => String(item ?? '').trim())
        .filter((item) => item.length > 0)
    )
  );
  return cleaned.length > 0 ? cleaned : undefined;
}

export function parseVariantListInput(raw: string): string[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

/**
 * Normalizes and validates explicitly configured product variants.
 * Returns null if the product has no variants configured.
 */
export function sanitizeVariantOptions(
  raw?: ProductVariantOptions | null
): ProductVariantOptions | null {
  if (!raw || typeof raw !== 'object') return null;

  const colors = cleanOptionList(raw.colors);
  const sizes = cleanOptionList(raw.sizes);
  const styles = cleanOptionList(raw.styles);

  if (!colors && !sizes && !styles) return null;

  return {
    ...(colors ? { colors } : {}),
    ...(sizes ? { sizes } : {}),
    ...(styles ? { styles } : {}),
  };
}

export function hasConfiguredVariants(
  options?: ProductVariantOptions | null
): boolean {
  return sanitizeVariantOptions(options) !== null;
}

/**
 * Returns configured variant options only when explicitly provided on the product.
 * Products do NOT receive variants by default from title or category keywords.
 */
export function getProductVariantOptions(
  _title: string,
  _categoryName?: string,
  explicitVariants?: ProductVariantOptions | null
): ProductVariantOptions | null {
  return sanitizeVariantOptions(explicitVariants);
}

/**
 * Variants are never assigned automatically by default. Users select applicable
 * options explicitly when adding a variant-enabled product to the cart.
 */
export function getDefaultVariantSelection(): ProductVariantSelection | undefined {
  return undefined;
}

export function normalizeVariantSelection(
  explicitVariants?: ProductVariantOptions | null,
  partial?: Partial<ProductVariantSelection> | null
): ProductVariantSelection | undefined {
  const options = sanitizeVariantOptions(explicitVariants);
  if (!partial) return undefined;

  const normalized: ProductVariantSelection = {};

  if (partial.color?.trim()) {
    if (!options?.colors || options.colors.includes(partial.color.trim())) {
      normalized.color = partial.color.trim();
    }
  }
  if (partial.size?.trim()) {
    if (!options?.sizes || options.sizes.includes(partial.size.trim())) {
      normalized.size = partial.size.trim();
    }
  }
  if (partial.style?.trim()) {
    if (!options?.styles || options.styles.includes(partial.style.trim())) {
      normalized.style = partial.style.trim();
    }
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

export function getMissingVariantDimensions(
  options?: ProductVariantOptions | null,
  selection?: Partial<ProductVariantSelection> | null
): string[] {
  const sanitized = sanitizeVariantOptions(options);
  if (!sanitized) return [];

  const missing: string[] = [];
  if (sanitized.colors?.length && !selection?.color?.trim()) missing.push('Color');
  if (sanitized.sizes?.length && !selection?.size?.trim()) missing.push('Size / Pack');
  if (sanitized.styles?.length && !selection?.style?.trim()) missing.push('Style / Type');
  return missing;
}

export function getVariantKey(
  productId: string,
  variant?: Partial<ProductVariantSelection> | null
): string {
  if (!variant || (!variant.color && !variant.size && !variant.style)) {
    return productId;
  }
  return `${productId}::${variant.color || ''}|${variant.size || ''}|${variant.style || ''}`;
}

export function formatVariantLabel(
  variant?: Partial<ProductVariantSelection> | null
): string {
  if (!variant) return '';
  return [variant.color, variant.size, variant.style].filter(Boolean).join(' / ');
}
