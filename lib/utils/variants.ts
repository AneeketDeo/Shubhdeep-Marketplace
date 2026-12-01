export type ProductVariantSelection = {
  color: string;
  size: string;
  style: string;
};

export type ProductVariantOptions = {
  colors: string[];
  sizes: string[];
  styles: string[];
};

const VARIANT_RULES: Array<{
  pattern: RegExp;
  options: ProductVariantOptions;
}> = [
  {
    pattern: /pen|marker|pencil|highlighter|liner|ink/i,
    options: {
      colors: ['Blue', 'Black', 'Red', 'Assorted'],
      sizes: ['Single Unit', 'Pack of 5', 'Pack of 10'],
      styles: ['0.5mm Fine', '0.7mm Smooth', 'Bold / Chisel'],
    },
  },
  {
    pattern: /notebook|diary|register|journal|book|pad|sketch/i,
    options: {
      colors: ['Classic Cover', 'Navy Blue', 'Charcoal Black', 'Kraft'],
      sizes: ['A4', 'A5', 'Pocket'],
      styles: ['Single Line Ruled', 'Unruled / Plain', 'Grid / Squared'],
    },
  },
  {
    pattern: /art|paint|brush|colour|color|crayon|pastel|craft|canvas/i,
    options: {
      colors: ['Multicolor', 'Primary Shades', 'Pastel Tones'],
      sizes: ['Starter Pack', '12-Shade Set', '24-Shade Set'],
      styles: ['Classic Matte', 'Gloss / Metallic'],
    },
  },
  {
    pattern: /file|folder|binder|office|desk|stapler|tape|calculator/i,
    options: {
      colors: ['Classic Black', 'Cobalt Blue', 'Transparent'],
      sizes: ['A4 Standard', 'Foolscap / Large'],
      styles: ['Regular', 'Heavy Duty'],
    },
  },
];

const DEFAULT_VARIANT_OPTIONS: ProductVariantOptions = {
  colors: ['Standard', 'Assorted'],
  sizes: ['Standard'],
  styles: ['Classic'],
};

export function getProductVariantOptions(
  title: string,
  categoryName?: string
): ProductVariantOptions {
  const combined = `${title || ''} ${categoryName || ''}`.trim();
  const matched = VARIANT_RULES.find((rule) => rule.pattern.test(combined));
  return matched ? matched.options : DEFAULT_VARIANT_OPTIONS;
}

export function getDefaultVariantSelection(
  title: string,
  categoryName?: string
): ProductVariantSelection {
  const options = getProductVariantOptions(title, categoryName);
  return {
    color: options.colors[0],
    size: options.sizes[0],
    style: options.styles[0],
  };
}

export function normalizeVariantSelection(
  title: string,
  categoryName?: string,
  partial?: Partial<ProductVariantSelection> | null
): ProductVariantSelection {
  const defaults = getDefaultVariantSelection(title, categoryName);
  return {
    color: partial?.color?.trim() || defaults.color,
    size: partial?.size?.trim() || defaults.size,
    style: partial?.style?.trim() || defaults.style,
  };
}

export function getVariantKey(
  productId: string,
  variant?: Partial<ProductVariantSelection> | null
): string {
  if (!variant || (!variant.color && !variant.size && !variant.style)) {
    return productId;
  }
  const color = (variant.color || 'Standard').trim();
  const size = (variant.size || 'Standard').trim();
  const style = (variant.style || 'Classic').trim();
  return `${productId}::${color}|${size}|${style}`;
}

export function formatVariantLabel(
  variant?: Partial<ProductVariantSelection> | null
): string {
  if (!variant) return 'Standard';
  return [variant.color, variant.size, variant.style].filter(Boolean).join(' / ') || 'Standard';
}
