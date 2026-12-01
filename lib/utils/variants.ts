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

const VARIANT_RULES: Array<{
  match: (text: string) => boolean;
  options: ProductVariantOptions;
}> = [
  {
    // Handmade paper, craft paper, chart paper, origami & colored sheets
    match: (text) =>
      /\b(handmade\s*paper|craft\s*paper|chart\s*paper|origami|colou?red\s*paper|tint(?:ed)?\s*paper|paper\s*sheets?)\b/i.test(
        text
      ),
    options: {
      colors: [
        'Ivory White',
        'Crimson Red',
        'Royal Blue',
        'Emerald Green',
        'Golden Yellow',
        'Pastel Pink',
        'Midnight Black',
      ],
    },
  },
  {
    // Pens, markers, highlighters (excluding boxes/stands/pouches/cases)
    match: (text) =>
      /\b(pen|pens|marker|markers|highlighter|highlighters|fineliner)\b/i.test(text) &&
      !/\b(stand|box|pouch|case|holder)\b/i.test(text),
    options: {
      colors: ['Blue Ink', 'Black Ink', 'Red Ink', 'Assorted'],
    },
  },
  {
    // Notebooks, registers, diaries & sketchbooks
    match: (text) => /\b(notebook|notebooks|diary|diaries|register|journal|sketchbook)\b/i.test(text),
    options: {
      styles: ['Single Line Ruled', 'Unruled (Plain)', 'Grid / Squared'],
    },
  },
  {
    // Paints & colour sets (excluding brushes/palettes)
    match: (text) =>
      /\b(acrylic|watercolou?r|poster\s*colou?r|paint)\b/i.test(text) &&
      !/\b(brush|brushes|palette)\b/i.test(text),
    options: {
      sizes: ['12-Shade Set', '24-Shade Set'],
    },
  },
];

export function getProductVariantOptions(
  title: string,
  categoryName?: string
): ProductVariantOptions | null {
  const combined = `${title || ''} ${categoryName || ''}`.trim();
  if (!combined) return null;
  const matched = VARIANT_RULES.find((rule) => rule.match(combined));
  return matched ? matched.options : null;
}

export function getDefaultVariantSelection(
  title: string,
  categoryName?: string
): ProductVariantSelection | undefined {
  const options = getProductVariantOptions(title, categoryName);
  if (!options) return undefined;

  const selection: ProductVariantSelection = {};
  if (options.colors?.length) selection.color = options.colors[0];
  if (options.sizes?.length) selection.size = options.sizes[0];
  if (options.styles?.length) selection.style = options.styles[0];

  return Object.keys(selection).length > 0 ? selection : undefined;
}

export function normalizeVariantSelection(
  title: string,
  categoryName?: string,
  partial?: Partial<ProductVariantSelection> | null
): ProductVariantSelection | undefined {
  const options = getProductVariantOptions(title, categoryName);
  if (!options) return undefined;

  const normalized: ProductVariantSelection = {};
  if (options.colors?.length) {
    normalized.color =
      partial?.color && options.colors.includes(partial.color)
        ? partial.color
        : options.colors[0];
  }
  if (options.sizes?.length) {
    normalized.size =
      partial?.size && options.sizes.includes(partial.size)
        ? partial.size
        : options.sizes[0];
  }
  if (options.styles?.length) {
    normalized.style =
      partial?.style && options.styles.includes(partial.style)
        ? partial.style
        : options.styles[0];
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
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
