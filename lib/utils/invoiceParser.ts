import { Product } from '@/lib/types/database';
import {
  findDuplicateProductConflict,
  generateProductSku,
  getSuggestedSubcategories,
  normalizeIdentifierKey,
  normalizeTitleKey,
  ProductCatalogMetadata,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';
import {
  formatCleanAiError,
  generateGeminiJsonWithCascade,
  matchCategory,
  parseAiJsonObject,
  SimpleCategory,
} from '@/lib/utils/voiceProductAi';

export type ExistingCatalogProductSummary = Pick<
  Product,
  'id' | 'title' | 'price' | 'mrp' | 'stock' | 'category_id' | 'sku' | 'isbn'
>;

export type InvoiceImportAction = 'create' | 'restock' | 'skip';

export type InvoiceSourceType = 'image' | 'pdf_page' | 'text';

export type InvoiceHeaderMetadata = {
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceType: 'digital' | 'handwritten' | 'mixed' | 'text' | 'non_invoice';
  invoiceTotal: number | null;
  warnings: string[];
  isNonInvoice?: boolean;
  skipReason?: string;
  sourceFileName?: string;
  pageNumber?: number;
  sourceType?: InvoiceSourceType;
};

export type ParsedInvoiceItem = ProductCatalogMetadata & {
  tempId: string;
  lineNumber: number;
  rawLine: string;
  title: string;
  description: string;
  category_id: string;
  category_name: string;
  mrp: number | null;
  price: number;
  purchaseRate: number | null;
  lineAmount: number | null;
  quantity: number;
  freeQuantity: number;
  stock: number;
  hsn: string;
  gstPercent: number | null;
  mrpSource: 'column' | 'title' | 'missing';
  needsReview: boolean;
  reviewReason: string;
  notes: string;
  confidence: 'high' | 'medium' | 'low';
  matchedProductId: string | null;
  matchedProductTitle: string | null;
  matchedProductStock: number | null;
  matchReason: 'title' | 'sku' | 'isbn' | null;
  action: InvoiceImportAction;
  selected: boolean;
  sourceFileName?: string;
  pageNumber?: number;
  invoiceNumber?: string;
  invoiceGroupId?: string;
  dbItemId?: string;
  documentId?: string;
  uploadId?: string;
  imported?: boolean;
  importedProductId?: string | null;
  importError?: string;
};

export type ExtractedInvoiceResult = {
  invoice: InvoiceHeaderMetadata;
  items: ParsedInvoiceItem[];
  providerUsed: string;
  modelUsed?: string;
  rawTextSummary?: string;
};

const EMBEDDED_MRP_PATTERNS: RegExp[] = [
  /(?:@|\s|[-,(])*\bM\.?\s*R\.?\s*P\.?\s*(?:RS\.?|INR|₹|:|=|-)?\s*(\d+(?:\.\d{1,2})?)\s*(?:\/-|\.?-|\)|RS)?\b/i,
  /(?:\(|\[)\s*MRP\s*(?:RS\.?|₹|:|=)?\s*(\d+(?:\.\d{1,2})?)\s*(?:\/-)?\s*(?:\)|\])/i,
  /\bMRP\s*(\d+(?:\.\d{1,2})?)\s*\/-/i,
];

const PACK_SIZE_REGEX =
  /\b(\d+(?:\.\d+)?\s*(?:ml|l|ltr|g|gm|kg|pcs|pc|sheets|sheet|pages|pg|mm|cm|m)|pack of \d+|\d+'s|\(\d+\))\b/i;

const KNOWN_STATIONERY_BRANDS = [
  'Polo',
  'Camlin',
  'Kokuyo',
  'Classmate',
  'Faber-Castell',
  'Apsara',
  'Nataraj',
  'Doms',
  'Reynolds',
  'Pentel',
  'Flair',
  'Pilot',
  'Uniball',
  'Uni-ball',
  'Hauser',
  'Cello',
  'Parker',
  'Lamy',
  'Luxor',
  'Kangaro',
  'Pidilite',
  'Fevicol',
  'Fevicryl',
  '3M',
  'Scotch',
  'Staedtler',
  'Maped',
  'Kores',
  'Oddy',
  'Noir',
  'Navneet',
  'Sundaram',
  'Youva',
  'NCERT',
  'Oswaal',
  'Arihant',
  'Balbharti',
  'Target',
  'Chetana',
  'Eveready',
];

function toFinitePositiveOrZero(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value >= 0 ? Number(value.toFixed(2)) : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹$,\s]/g, '').replace(/\/-$/, '').trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    if (Number.isFinite(num) && num >= 0) {
      return Number(num.toFixed(2));
    }
  }
  return null;
}

function cleanProductTitleFormatting(raw: string): string {
  return raw
    .replace(/^[\d.\s)-]+(?=[A-Za-z])/, (prefix) => {
      // Keep intentional numbers if preceded by words, only strip leading serial like "01 " or "1) "
      return /^\s*\d{1,3}[.)\s]+$/.test(prefix) ? '' : prefix;
    })
    .replace(/\s+/g, ' ')
    .replace(/^[-:|,./\s]+|[-:|,/\s]+$/g, '')
    .trim();
}

/**
 * Extracts an embedded MRP token from an invoice product title (e.g.
 * "Polo Acrylic Met.Gold 10ml MRP 25/-" -> cleanTitle: "Polo Acrylic Met.Gold 10ml", embeddedMrp: 25).
 */
export function extractEmbeddedMrpFromTitle(rawTitle: string): {
  cleanTitle: string;
  embeddedMrp: number | null;
} {
  let working = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  let embeddedMrp: number | null = null;

  for (const pattern of EMBEDDED_MRP_PATTERNS) {
    const match = working.match(pattern);
    if (match && match[1]) {
      const candidate = Number(match[1]);
      if (Number.isFinite(candidate) && candidate > 0) {
        embeddedMrp = Number(candidate.toFixed(2));
        working = working.replace(match[0], ' ');
        break;
      }
    }
  }

  return {
    cleanTitle: cleanProductTitleFormatting(working),
    embeddedMrp,
  };
}

function inferBrandFromTitle(title: string): string | undefined {
  const lower = title.toLowerCase();
  for (const brand of KNOWN_STATIONERY_BRANDS) {
    const regex = new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(lower)) {
      return brand;
    }
  }
  return undefined;
}

function inferPackSizeFromTitle(title: string): string | undefined {
  const match = title.match(PACK_SIZE_REGEX);
  if (!match) return undefined;
  return match[1].replace(/[()]/g, '').trim();
}

function inferCategoryAndSubcategory(
  title: string,
  rawCategory: unknown,
  rawSubcategory: unknown,
  categories: SimpleCategory[]
): {
  category_id: string;
  category_name: string;
  subcategory: string;
} {
  const directMatch = matchCategory(rawCategory, categories);
  const lower = title.toLowerCase();

  let fallbackCat: SimpleCategory | undefined = directMatch;

  if (!fallbackCat) {
    const keywordRules: Array<{ test: RegExp; catHints: string[]; sub: string }> = [
      {
        test: /\b(acrylic|fab\s*acr|paint|brush|canvas|pastel|crayon|water\s*col|poster\s*col|sketch|colour|color)\b/i,
        catHints: ['art', 'craft', 'stationery', 'colour'],
        sub: 'Art & Craft Supplies',
      },
      {
        test: /\b(pen|gel|marker|highlighter|pencil|sharpener|eraser|ball\s*pen|ink|roller|v-?7|maxtron)\b/i,
        catHints: ['pen', 'writing', 'stationery', 'office'],
        sub: 'Pens & Writing',
      },
      {
        test: /\b(notebook|register|diary|pad|journal|long\s*book|spiral|paper|sheet|file|folder)\b/i,
        catHints: ['notebook', 'paper', 'stationery', 'register'],
        sub: 'Notebooks & Paper',
      },
      {
        test: /\b(ncert|textbook|guide|workbook|digest|novel|book|atlas|dictionary|mcq|exam)\b/i,
        catHints: ['book', 'textbook', 'education', 'academic'],
        sub: 'Textbooks',
      },
      {
        test: /\b(cell|battery|aa\+aaa|stapler|tape|glue|fevicol|scissor|calculator|clip|pin|stamp)\b/i,
        catHints: ['office', 'school', 'stationery', 'general'],
        sub: 'Office & Desk Supplies',
      },
    ];

    for (const rule of keywordRules) {
      if (rule.test.test(lower)) {
        for (const hint of rule.catHints) {
          const hit = categories.find((c) => c.name.toLowerCase().includes(hint));
          if (hit) {
            fallbackCat = hit;
            break;
          }
        }
        if (fallbackCat) {
          const explicitSub =
            typeof rawSubcategory === 'string' && rawSubcategory.trim()
              ? rawSubcategory.trim()
              : rule.sub;
          return {
            category_id: fallbackCat.id,
            category_name: fallbackCat.name,
            subcategory: explicitSub,
          };
        }
      }
    }
  }

  if (!fallbackCat && categories.length > 0) {
    fallbackCat = categories[0];
  }

  const categoryName = fallbackCat?.name || 'General Stationery';
  let subcategory =
    typeof rawSubcategory === 'string' && rawSubcategory.trim() ? rawSubcategory.trim() : '';

  if (!subcategory) {
    if (/\b(acr|acrylic|brush|paint|colou?r)\b/i.test(lower)) {
      subcategory = 'Art & Craft Supplies';
    } else if (/\b(marker|ink|pen|pencil)\b/i.test(lower)) {
      subcategory = 'Pens & Writing';
    } else if (/\b(book|guide|workbook|digest|ncert)\b/i.test(lower)) {
      subcategory = 'Textbooks';
    } else {
      const suggestions = getSuggestedSubcategories(categoryName);
      subcategory = suggestions[0] || '';
    }
  }

  return {
    category_id: fallbackCat?.id || '',
    category_name: categoryName,
    subcategory,
  };
}

function buildCustomerDescription(params: {
  title: string;
  rawDescription?: unknown;
  brand?: string;
  pack_size?: string;
  publication?: string;
  author?: string;
  categoryName?: string;
}): string {
  if (typeof params.rawDescription === 'string' && params.rawDescription.trim().length >= 8) {
    return params.rawDescription.trim();
  }

  const parts: string[] = [params.title];
  if (params.brand && !params.title.toLowerCase().includes(params.brand.toLowerCase())) {
    parts.push(`by ${params.brand}`);
  }
  if (params.publication) {
    parts.push(`published by ${params.publication}`);
  }
  if (params.author) {
    parts.push(`written by ${params.author}`);
  }
  if (params.pack_size && !params.title.toLowerCase().includes(params.pack_size.toLowerCase())) {
    parts.push(`(${params.pack_size})`);
  }

  const base = parts.join(' ');
  const catLabel = params.categoryName ? ` for ${params.categoryName}` : '';
  return `${base}. Genuine quality product available at Shubhdeep Book & Stationery Store${catLabel}.`;
}

/**
 * Normalizes a single AI-parsed or regex-parsed invoice row into a structured product
 * candidate aligned with the Shubhdeep Marketplace data model, including:
 * - Embedded MRP extraction from product title
 * - Selling price defaulting equal to MRP (or invoice Rate fallback flagged for review)
 * - Existing catalog duplicate/restock detection
 * - Suggested SKU, category, subcategory, brand, pack_size, and customer description
 */
export function normalizeParsedInvoiceItem(
  raw: Record<string, unknown>,
  index: number,
  categories: SimpleCategory[],
  existingCatalog: ExistingCatalogProductSummary[] = [],
  existingBatchTitleKeys?: Set<string>
): ParsedInvoiceItem | null {
  const rawTitleInput = String(raw.title || raw.name || raw.particulars || raw.rawLine || '').trim();
  if (!rawTitleInput) return null;

  const { cleanTitle, embeddedMrp } = extractEmbeddedMrpFromTitle(rawTitleInput);
  const title = cleanTitle || rawTitleInput;
  if (!title) return null;

  const explicitMrp = toFinitePositiveOrZero(raw.mrp);
  const purchaseRate =
    toFinitePositiveOrZero(raw.purchaseRate ?? raw.rate ?? raw.wholesaleRate ?? raw.unitRate);
  const lineAmount = toFinitePositiveOrZero(raw.lineAmount ?? raw.amount ?? raw.total);

  const mrpSource: 'column' | 'title' | 'missing' =
    explicitMrp && explicitMrp > 0
      ? 'column'
      : embeddedMrp && embeddedMrp > 0
        ? 'title'
        : 'missing';

  const resolvedMrp =
    mrpSource === 'column'
      ? explicitMrp
      : mrpSource === 'title'
        ? embeddedMrp
        : null;

  // Supplier invoice Rate/Amount is ALWAYS wholesale purchase cost, NEVER selling price.
  // Only set storefront selling price equal to MRP when MRP exists in an MRP column or title.
  const resolvedPrice =
    resolvedMrp !== null && resolvedMrp > 0 ? resolvedMrp : 0;

  const parsedQty = Math.max(
    0,
    Math.round(toFinitePositiveOrZero(raw.quantity ?? raw.qty) ?? 1)
  );
  const parsedFreeQty = Math.max(
    0,
    Math.round(toFinitePositiveOrZero(raw.freeQuantity ?? raw.free ?? raw.freeQty) ?? 0)
  );
  const totalStock = Math.max(
    0,
    Math.round(toFinitePositiveOrZero(raw.stock) ?? parsedQty + parsedFreeQty)
  );

  const catInfo = inferCategoryAndSubcategory(
    title,
    raw.category_id ?? raw.category ?? raw.category_name,
    raw.subcategory,
    categories
  );

  const brand =
    (typeof raw.brand === 'string' && raw.brand.trim()) ||
    inferBrandFromTitle(title);
  const pack_size =
    (typeof raw.pack_size === 'string' && raw.pack_size.trim()) ||
    inferPackSizeFromTitle(title);

  const cleanMeta: ProductCatalogMetadata =
    sanitizeCatalogMetadata({
      subcategory: catInfo.subcategory,
      sku: typeof raw.sku === 'string' ? raw.sku : undefined,
      brand,
      publication: typeof raw.publication === 'string' ? raw.publication : undefined,
      author: typeof raw.author === 'string' ? raw.author : undefined,
      isbn: typeof raw.isbn === 'string' ? raw.isbn : undefined,
      edition: typeof raw.edition === 'string' ? raw.edition : undefined,
      subject: typeof raw.subject === 'string' ? raw.subject : undefined,
      language: typeof raw.language === 'string' ? raw.language : undefined,
      pack_size,
      material: typeof raw.material === 'string' ? raw.material : undefined,
      binding: typeof raw.binding === 'string' ? raw.binding : undefined,
      grade_level: typeof raw.grade_level === 'string' ? raw.grade_level : undefined,
    }) || {};

  if (!cleanMeta.sku) {
    cleanMeta.sku = generateProductSku(title, catInfo.category_name);
  }

  const description = buildCustomerDescription({
    title,
    rawDescription: raw.description,
    brand: cleanMeta.brand || undefined,
    pack_size: cleanMeta.pack_size || undefined,
    publication: cleanMeta.publication || undefined,
    author: cleanMeta.author || undefined,
    categoryName: catInfo.category_name,
  });

  // Match against existing catalog to prevent duplicate errors and support Restock Existing
  const conflict = findDuplicateProductConflict(
    { title, sku: cleanMeta.sku || undefined, isbn: cleanMeta.isbn || undefined },
    existingCatalog
  );

  let matchedProduct: ExistingCatalogProductSummary | undefined;
  let matchReason: 'title' | 'sku' | 'isbn' | null = null;

  if (conflict) {
    const tKey = normalizeTitleKey(title);
    const sKey = normalizeIdentifierKey(cleanMeta.sku);
    const iKey = normalizeIdentifierKey(cleanMeta.isbn);
    matchedProduct = existingCatalog.find((item) => {
      if (item.id === conflict.conflictingId) return true;
      if (conflict.field === 'title') return normalizeTitleKey(item.title) === tKey;
      if (conflict.field === 'sku') return normalizeIdentifierKey(item.sku) === sKey;
      if (conflict.field === 'isbn') return normalizeIdentifierKey(item.isbn) === iKey;
      return false;
    });
    matchReason = conflict.field;
  }

  const reviewReasons: string[] = [];
  if (mrpSource === 'missing') {
    reviewReasons.push(
      purchaseRate
        ? `No MRP on invoice (purchase rate Rs ${purchaseRate} kept separate); enter MRP / selling price`
        : 'No MRP on invoice; enter MRP / selling price before importing'
    );
  }
  if (
    purchaseRate !== null &&
    purchaseRate > 0 &&
    lineAmount !== null &&
    lineAmount > 0 &&
    parsedQty > 0
  ) {
    const expected = parsedQty * purchaseRate;
    const diffRatio = Math.abs(expected - lineAmount) / Math.max(lineAmount, 1);
    if (diffRatio > 0.35 && Math.abs(expected - lineAmount) > 5) {
      reviewReasons.push(
        `Qty (${parsedQty}) x Rate (${purchaseRate}) = ${expected.toFixed(0)} vs Amount ${lineAmount.toFixed(0)} (check pack/box qty)`
      );
    }
  }

  const notes = typeof raw.notes === 'string' ? raw.notes.trim() : '';
  if (notes && /not\s*receiv|pending|short|cancel|damage|return/i.test(notes)) {
    reviewReasons.push(`Invoice annotation: ${notes}`);
  }

  const rawTitleKey = normalizeTitleKey(title);
  const isDuplicateWithinBatch = Boolean(
    existingBatchTitleKeys && rawTitleKey && existingBatchTitleKeys.has(rawTitleKey)
  );
  if (isDuplicateWithinBatch) {
    reviewReasons.push('Similar product title already appears earlier in this invoice');
  }
  if (existingBatchTitleKeys && rawTitleKey) {
    existingBatchTitleKeys.add(rawTitleKey);
  }

  const confidenceRaw = String(raw.confidence || '').toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    confidenceRaw === 'high' || confidenceRaw === 'medium' || confidenceRaw === 'low'
      ? confidenceRaw
      : mrpSource === 'missing' || reviewReasons.length > 0
        ? 'medium'
        : 'high';

  const notReceivedFlag = Boolean(
    notes && /not\s*receiv/i.test(notes) && !/received\s*on/i.test(notes)
  );

  const action: InvoiceImportAction = matchedProduct
    ? 'restock'
    : isDuplicateWithinBatch
      ? 'skip'
      : 'create';

  return {
    tempId: `inv-row-${index + 1}`,
    lineNumber: Number(raw.lineNumber) > 0 ? Number(raw.lineNumber) : index + 1,
    rawLine: String(raw.rawLine || rawTitleInput).trim(),
    title,
    description,
    category_id: catInfo.category_id,
    category_name: catInfo.category_name,
    mrp: resolvedMrp,
    price: Number(resolvedPrice.toFixed(2)),
    purchaseRate,
    lineAmount,
    quantity: parsedQty,
    freeQuantity: parsedFreeQty,
    stock: totalStock,
    hsn: typeof raw.hsn === 'string' ? raw.hsn.trim() : '',
    gstPercent: toFinitePositiveOrZero(raw.gstPercent ?? raw.gst),
    ...cleanMeta,
    mrpSource,
    needsReview: reviewReasons.length > 0 || resolvedPrice <= 0,
    reviewReason: reviewReasons.join(' | '),
    notes,
    confidence,
    matchedProductId: matchedProduct?.id || null,
    matchedProductTitle: matchedProduct?.title || null,
    matchedProductStock:
      typeof matchedProduct?.stock === 'number' ? matchedProduct.stock : null,
    matchReason,
    action,
    selected: !notReceivedFlag && !isDuplicateWithinBatch && (resolvedPrice > 0 || action === 'restock'),
  };
}

/**
 * Deterministic fallback parser for pasted invoice lines / plain OCR text when cloud
 * vision APIs are unavailable or during automated unit tests.
 */
export function parseInvoiceTextLocally(
  rawText: string,
  categories: SimpleCategory[],
  existingCatalog: ExistingCatalogProductSummary[] = []
): ExtractedInvoiceResult {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsedRawRows: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];

  for (const line of lines) {
    // Skip obvious header/summary lines
    if (
      /^(sr\.?\s*no|sl\.?\s*no|description|particulars|product detail|total|cgst|sgst|igst|grand total|invoice\s*no|gstin)/i.test(
        line
      )
    ) {
      continue;
    }

    if (/not\s*received/i.test(line)) {
      warnings.push(line);
      continue;
    }

    // 1. Pipe / Tab / Semicolon separated structured text lines
    const delimiter = line.includes('|')
      ? '|'
      : line.includes('\t')
        ? '\t'
        : line.includes(';')
          ? ';'
          : null;

    if (delimiter) {
      const cells = line.split(delimiter).map((c) => c.trim()).filter(Boolean);
      if (cells.length >= 2) {
        let startIdx = 0;
        let lineNumber = parsedRawRows.length + 1;
        if (/^\d{1,3}$/.test(cells[0])) {
          lineNumber = Number(cells[0]);
          startIdx = 1;
        }
        const rawTitle = cells[startIdx] || '';
        const remaining = cells.slice(startIdx + 1);
        const numericCells = remaining
          .map((c) => {
            const qtyMatch = c.match(/^(\d+)\s*(?:pcs?|pk|box|nos?|units?)$/i);
            if (qtyMatch) return { kind: 'qty' as const, val: Number(qtyMatch[1]) };
            const mrpMatch = c.match(/^mrp\s*:?\s*(\d+(?:\.\d{1,2})?)$/i);
            if (mrpMatch) return { kind: 'mrp' as const, val: Number(mrpMatch[1]) };
            const num = toFinitePositiveOrZero(c);
            return num !== null ? { kind: 'num' as const, val: num } : null;
          })
          .filter(Boolean) as Array<{ kind: 'qty' | 'mrp' | 'num'; val: number }>;

        let mrp: number | undefined;
        let qty = 1;
        let rate: number | undefined;
        let amount: number | undefined;

        const mrpExplicit = numericCells.find((x) => x.kind === 'mrp');
        if (mrpExplicit) mrp = mrpExplicit.val;

        const qtyExplicit = numericCells.find((x) => x.kind === 'qty');
        const plainNums = numericCells.filter((x) => x.kind === 'num').map((x) => x.val);

        if (qtyExplicit) {
          qty = qtyExplicit.val;
          if (plainNums.length >= 1) rate = plainNums[0];
          if (plainNums.length >= 2) amount = plainNums[1];
        } else if (plainNums.length >= 4) {
          // Common GST invoice style: [HSN?, MRP, Qty, Rate, Amount] -> filter HSN if > 10000
          const filtered = plainNums.filter((n) => n < 100000);
          if (filtered.length >= 3) {
            mrp = mrp ?? filtered[0];
            qty = Math.round(filtered[1]);
            rate = filtered[2];
            amount = filtered[3];
          }
        } else if (plainNums.length === 3) {
          // Qty, Rate, Amount (e.g. "V-7 pen | 6 | 45 | 270")
          qty = Math.round(plainNums[0]);
          rate = plainNums[1];
          amount = plainNums[2];
        } else if (plainNums.length === 2) {
          qty = Math.round(plainNums[0]);
          rate = plainNums[1];
        } else if (plainNums.length === 1) {
          rate = plainNums[0];
        }

        parsedRawRows.push({
          lineNumber,
          rawLine: line,
          title: rawTitle,
          mrp,
          qty,
          rate,
          amount,
          confidence: 'medium',
        });
        continue;
      }
    }

    // 2. Unstructured handwritten / freeform line: e.g.
    // "Polo Acrylic Met.Gold 10ml MRP 25/- 12 pcs 15.43" or "V-7 pen 6 pc 45 270"
    let working = line;
    let lineNumber = parsedRawRows.length + 1;
    const serialMatch = working.match(/^(\d{1,3})[.)\s]+(.+)$/);
    if (serialMatch) {
      lineNumber = Number(serialMatch[1]);
      working = serialMatch[2].trim();
    }

    const { cleanTitle, embeddedMrp } = extractEmbeddedMrpFromTitle(working);

    const qtyMatch = cleanTitle.match(/\b(\d+)\s*(?:pcs?|pk|pkt|box|nos?|units?)\b/i);
    let qty = qtyMatch ? Number(qtyMatch[1]) : 1;

    let strippedTitle = cleanTitle;
    if (qtyMatch) {
      strippedTitle = strippedTitle.replace(qtyMatch[0], ' ');
    }

    // Check trailing numbers like "45 270" or "45"
    const trailingNumsMatch = strippedTitle.match(/(?:\s+(\d+(?:\.\d{1,2})?)){1,3}\s*$/);
    let rate: number | undefined;
    let amount: number | undefined;

    if (trailingNumsMatch) {
      const nums = trailingNumsMatch[0]
        .trim()
        .split(/\s+/)
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n));

      if (!qtyMatch && nums.length >= 3) {
        qty = Math.round(nums[0]);
        rate = nums[1];
        amount = nums[2];
      } else if (nums.length >= 2) {
        rate = nums[0];
        amount = nums[1];
      } else if (nums.length === 1) {
        rate = nums[0];
      }

      strippedTitle = strippedTitle.slice(0, strippedTitle.length - trailingNumsMatch[0].length).trim();
    }

    const finalTitle = cleanProductTitleFormatting(strippedTitle);
    if (!finalTitle) continue;

    parsedRawRows.push({
      lineNumber,
      rawLine: line,
      title: finalTitle,
      mrp: embeddedMrp ?? undefined,
      qty,
      rate,
      amount,
      confidence: embeddedMrp ? 'medium' : 'low',
    });
  }

  const batchKeys = new Set<string>();
  const items = parsedRawRows
    .map((row, idx) =>
      normalizeParsedInvoiceItem(row, idx, categories, existingCatalog, batchKeys)
    )
    .filter((item): item is ParsedInvoiceItem => item !== null);

  return {
    invoice: {
      supplierName: '',
      invoiceNumber: '',
      invoiceDate: '',
      invoiceType: 'text',
      invoiceTotal: null,
      warnings,
    },
    items,
    providerUsed: 'local-text-parser',
  };
}

export function buildInvoiceExtractionPrompt(
  categories: SimpleCategory[],
  sourceType: InvoiceSourceType = 'image'
): string {
  const categoryList =
    categories.length > 0
      ? categories.map((c) => `- ${c.name} (id: "${c.id}")`).join('\n')
      : '- Stationery\n- Books\n- Art & Craft';

  const basePrompt = `You are an expert retail inventory clerk & OCR parser for Shubhdeep Book & Stationery Store (India).
Read the attached wholesale supplier invoice (which may be a computer-generated GST tax invoice, a handwritten paper bill, or a mixed invoice with handwritten margin notes/checkmarks).

Extract EVERY product line item cleanly and accurately into a single JSON object.

Important retail & invoice rules:
1. MRP detection:
   - Sometimes MRP is in a dedicated "Mrp" column (e.g. 30, 210, 10, 6).
   - Often MRP is embedded inside the product description/title, such as "Polo Acrylic Met.Gold 10ml MRP 25/-" or "Polo Fab Metalic Col 6'S MRP 140/-".
   - When MRP is embedded in the title, set "mrp" to that numeric value AND remove the "MRP 25/-" token from the cleaned "title".
   - If the invoice is a handwritten bill with only Qty, Rate, Amount and NO MRP column/text, set "mrp": null.
2. Selling price & wholesale cost rule:
   - Invoice "Rate", "Gross", "Taxable", and "Amount / Total" columns ALWAYS contain wholesale purchase price / cost, NEVER the customer selling price.
   - NEVER copy purchase Rate or Amount into "mrp" or "sellingPrice"!
   - ONLY when MRP is explicitly written (in an MRP column or inside the product title), set "mrp" to that MRP AND set "sellingPrice" equal to "mrp".
   - If NO MRP appears for an item (e.g. handwritten bills listing only Qty, Rate, Amount), set BOTH "mrp": null AND "sellingPrice": null, and store the bill's unit Rate in "purchaseRate".
3. Quantity & Free units:
   - Extract "quantity" (billed pcs/packs/units), plus "freeQuantity" if there is a Free/Scheme column.
   - Ignore HSN codes when reading MRP/Qty/Rate.
4. Handwritten notes & annotations:
   - If there is a handwritten note like "Sr. 23 & 24 not received" or crossed-out items, mention it in "invoice.warnings" AND add a clear note in the affected item's "notes" field!
5. Catalog fields:
   - Map each product to the closest category from this store list:
${categoryList}
   - Also extract when inferable: subcategory, brand (e.g. Polo, Camlin, Uniball, Pilot, Flair, Noir), publication (for books), author (for books), isbn, edition, subject, language, pack_size (e.g. "10ml", "15ml", "100ml", "6's", "Pack of 10"), material, binding, grade_level, hsn, gstPercent, and a crisp 1-sentence customer-ready description.

Return ONLY valid JSON matching this exact structure (no markdown fences):
{
  "invoice": {
    "supplierName": "string or empty",
    "invoiceNumber": "string or empty",
    "invoiceDate": "string or empty",
    "invoiceType": "digital | handwritten | mixed",
    "invoiceTotal": number or null,
    "warnings": ["string"]
  },
  "items": [
    {
      "lineNumber": 1,
      "rawLine": "exact text on bill line",
      "title": "Clean product title without MRP token",
      "description": "1-sentence customer product description",
      "category_id": "matched category id",
      "category_name": "matched category name",
      "subcategory": "string",
      "brand": "string",
      "publication": "string",
      "author": "string",
      "isbn": "string",
      "pack_size": "string",
      "mrp": number or null,
      "sellingPrice": number or null,
      "purchaseRate": number or null,
      "lineAmount": number or null,
      "quantity": number,
      "freeQuantity": number,
      "hsn": "string",
      "gstPercent": number or null,
      "notes": "string (e.g. handwritten note if any)",
      "confidence": "high | medium | low"
    }
  ]
}`;

  if (sourceType !== 'pdf_page') {
    return basePrompt;
  }

  return `${basePrompt}

Additional rule for multi-page PDF page parsing:
- Only if this page is clearly blank, a decorative cover page, or pure terms/advertising with ZERO product lines AND ZERO invoice totals/continuation rows, set "invoice.invoiceType": "non_invoice", include "invoice.skipReason": "short reason", and return "items": [].
- Be conservative: NEVER mark a page as "non_invoice" just because supplier name or invoice number header is absent (it may be a continuation page or totals summary page with items).`;
}

export function normalizeAiInvoiceResponse(
  rawJson: Record<string, unknown>,
  categories: SimpleCategory[],
  existingCatalog: ExistingCatalogProductSummary[],
  providerUsed: string,
  modelUsed?: string,
  sourceMeta?: {
    sourceFileName?: string;
    pageNumber?: number;
    sourceType?: InvoiceSourceType;
  }
): ExtractedInvoiceResult {
  const rawInvoice =
    rawJson.invoice && typeof rawJson.invoice === 'object'
      ? (rawJson.invoice as Record<string, unknown>)
      : {};
  const rawItems = Array.isArray(rawJson.items) ? rawJson.items : [];

  const invoiceTypeRaw = String(rawInvoice.invoiceType || 'mixed').toLowerCase();
  const invoiceType: InvoiceHeaderMetadata['invoiceType'] =
    invoiceTypeRaw === 'digital' ||
    invoiceTypeRaw === 'handwritten' ||
    invoiceTypeRaw === 'mixed' ||
    invoiceTypeRaw === 'non_invoice'
      ? invoiceTypeRaw
      : 'mixed';

  const warnings = Array.isArray(rawInvoice.warnings)
    ? rawInvoice.warnings.map((w) => String(w || '').trim()).filter(Boolean)
    : [];

  const invoiceNumber = String(rawInvoice.invoiceNumber || '').trim();
  const skipReason = String(rawInvoice.skipReason || '').trim();
  const batchKeys = new Set<string>();
  const items = rawItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, idx) =>
      normalizeParsedInvoiceItem(entry, idx, categories, existingCatalog, batchKeys)
    )
    .filter((item): item is ParsedInvoiceItem => item !== null)
    .map((item) => ({
      ...item,
      ...(sourceMeta?.sourceFileName ? { sourceFileName: sourceMeta.sourceFileName } : {}),
      ...(sourceMeta?.pageNumber !== undefined ? { pageNumber: sourceMeta.pageNumber } : {}),
      ...(invoiceNumber ? { invoiceNumber } : {}),
    }));

  // Never treat a page with extracted items as non_invoice
  const isNonInvoice = invoiceType === 'non_invoice' && items.length === 0;

  return {
    invoice: {
      supplierName: String(rawInvoice.supplierName || '').trim(),
      invoiceNumber,
      invoiceDate: String(rawInvoice.invoiceDate || '').trim(),
      invoiceType: isNonInvoice ? 'non_invoice' : invoiceType === 'non_invoice' ? 'mixed' : invoiceType,
      invoiceTotal: toFinitePositiveOrZero(rawInvoice.invoiceTotal),
      warnings,
      ...(isNonInvoice
        ? {
            isNonInvoice: true,
            skipReason: skipReason || 'No invoice line items detected on this page',
          }
        : {}),
      ...(sourceMeta?.sourceFileName ? { sourceFileName: sourceMeta.sourceFileName } : {}),
      ...(sourceMeta?.pageNumber !== undefined ? { pageNumber: sourceMeta.pageNumber } : {}),
      ...(sourceMeta?.sourceType ? { sourceType: sourceMeta.sourceType } : {}),
    },
    items,
    providerUsed,
    modelUsed,
  };
}

/**
 * Invokes full LLM cascading across all discovered & latest documented Gemini models
 * on the uploaded invoice image or raw text.
 */
export async function extractInvoiceWithGemini(params: {
  apiKey: string;
  fileBuffer?: Buffer;
  fileMimeType?: string;
  rawText?: string;
  categories: SimpleCategory[];
  existingCatalog: ExistingCatalogProductSummary[];
  sourceType?: InvoiceSourceType;
  sourceFileName?: string;
  pageNumber?: number;
  deadlineMs?: number;
}): Promise<ExtractedInvoiceResult> {
  const prompt = buildInvoiceExtractionPrompt(params.categories, params.sourceType || 'image');
  const parts: Array<Record<string, unknown>> = [];

  if (params.fileBuffer && params.fileBuffer.length > 0) {
    parts.push({
      inlineData: {
        mimeType: params.fileMimeType || 'image/jpeg',
        data: params.fileBuffer.toString('base64'),
      },
    });
  }

  parts.push({
    text: params.rawText
      ? `${prompt}\n\nAdditional invoice text or admin notes:\n${params.rawText}`
      : prompt,
  });

  const { parsed, modelUsed } = await generateGeminiJsonWithCascade({
    apiKey: params.apiKey,
    parts,
    temperature: 0.1,
    hasBinaryAttachment: Boolean(params.fileBuffer && params.fileBuffer.length > 0),
    deadlineMs: params.deadlineMs,
  });

  return normalizeAiInvoiceResponse(
    parsed,
    params.categories,
    params.existingCatalog,
    'gemini',
    modelUsed,
    {
      sourceFileName: params.sourceFileName,
      pageNumber: params.pageNumber,
      sourceType: params.sourceType,
    }
  );
}

/**
 * Fallback multimodal / text extractor using Groq Vision (Llama 4 Scout / Maverick) for images
 * or Groq text models when raw invoice text is supplied.
 */
export async function extractInvoiceWithGroq(params: {
  apiKey: string;
  fileBuffer?: Buffer;
  fileMimeType?: string;
  rawText?: string;
  categories: SimpleCategory[];
  existingCatalog: ExistingCatalogProductSummary[];
  sourceType?: InvoiceSourceType;
  sourceFileName?: string;
  pageNumber?: number;
  deadlineMs?: number;
}): Promise<ExtractedInvoiceResult> {
  const prompt = buildInvoiceExtractionPrompt(params.categories, params.sourceType || 'image');
  const effectiveDeadline = params.deadlineMs ?? Date.now() + 25_000;
  const hasImage = Boolean(
    params.fileBuffer &&
      params.fileBuffer.length > 0 &&
      (params.fileMimeType || '').startsWith('image/')
  );

  // Discover active Groq models dynamically; fall back to current Groq Vision docs models
  let visionModels: string[] = [
    'qwen/qwen3.8-27b',
    'meta-models/muse-spark-open',
  ];
  let textModels: string[] = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'];

  const modelAbort = new AbortController();
  const modelTimer = setTimeout(() => modelAbort.abort(), 3_000);
  try {
    const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
      signal: modelAbort.signal,
      headers: { Authorization: `Bearer ${params.apiKey}` },
    });
    if (modelsRes.ok) {
      const mData = (await modelsRes.json()) as {
        data?: Array<{ id?: string; active?: boolean }>;
      };
      const ids = (mData.data || [])
        .filter((m) => m.active !== false && Boolean(m.id))
        .map((m) => m.id!);
      const discoveredVision = ids.filter(
        (id) =>
          !/whisper|guard|tts|playai|orpheus|safeguard|embed/i.test(id) &&
          /qwen.*(?:3\.8|vl)|muse-spark|llama-4|vision|llava|pixtral|multimodal/i.test(id)
      );
      if (discoveredVision.length > 0) {
        visionModels = discoveredVision;
      }
      const discoveredText = ids.filter(
        (id) => !/whisper|guard|tts|playai|orpheus|safeguard|embed/i.test(id)
      );
      if (discoveredText.length > 0) textModels = discoveredText.slice(0, 4);
    }
  } catch {
    // Use current documented default lists
  } finally {
    clearTimeout(modelTimer);
  }

  if (params.fileBuffer && !hasImage && !params.rawText) {
    throw new Error('Groq Vision supports image files (JPG/PNG/WebP/GIF).');
  }

  const modelsToTry = hasImage ? visionModels.slice(0, 6) : textModels.slice(0, 8);
  const errors: string[] = [];
  let rateLimitHits = 0;

  for (const model of modelsToTry) {
    const isQwen = /qwen/i.test(model);
    const attemptModes = [
      {
        useJsonMode: true,
        reasoningEffort: isQwen ? ('none' as const) : undefined,
        useMaxTokens: true,
      },
      {
        useJsonMode: true,
        reasoningEffort: undefined,
        useMaxTokens: false,
      },
      {
        useJsonMode: false,
        reasoningEffort: undefined,
        useMaxTokens: false,
      },
    ];

    for (const mode of attemptModes) {
      const remainingMs = effectiveDeadline - Date.now();
      if (remainingMs <= 1200) {
        errors.push('Groq fallback timeout budget reached.');
        break;
      }

      const userContent: unknown = hasImage
        ? [
            {
              type: 'text',
              text: params.rawText
                ? `${prompt}\n\nAdditional notes:\n${params.rawText}`
                : prompt,
            },
            {
              type: 'image_url',
              image_url: {
                url: `data:${params.fileMimeType || 'image/jpeg'};base64,${params.fileBuffer!.toString(
                  'base64'
                )}`,
              },
            },
          ]
        : `${prompt}\n\nRaw invoice text:\n${params.rawText || ''}`;

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.min(14_000, Math.max(1500, remainingMs - 300))
      );

      try {
        const payload: Record<string, unknown> = {
          model,
          temperature: 0.1,
          messages: [{ role: 'user', content: userContent }],
        };
        if (mode.useJsonMode) {
          payload.response_format = { type: 'json_object' };
        }
        if (mode.reasoningEffort) {
          payload.reasoning_effort = mode.reasoningEffort;
        }
        if (mode.useMaxTokens) {
          payload.max_completion_tokens = 4096;
        }

        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${params.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = data.choices?.[0]?.message?.content || '{}';
          try {
            const parsed = parseAiJsonObject(content);
            return normalizeAiInvoiceResponse(
              parsed,
              params.categories,
              params.existingCatalog,
              hasImage ? 'groq-vision' : 'groq-text',
              model,
              {
                sourceFileName: params.sourceFileName,
                pageNumber: params.pageNumber,
                sourceType: params.sourceType,
              }
            );
          } catch {
            errors.push(`Groq (${model}): returned malformed JSON`);
            continue;
          }
        }

        const errText = await res.text();
        const cleanErr = formatCleanAiError(errText);
        if (
          res.status === 400 &&
          /response_format|reasoning_effort|max_completion_tokens|json/i.test(cleanErr)
        ) {
          continue;
        }

        errors.push(`Groq (${model}) (${res.status}): ${cleanErr}`);
        if (res.status === 401) break;

        if (res.status === 429) {
          rateLimitHits += 1;
          const retryAfterRaw = res.headers?.get?.('retry-after');
          const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
          const backoff = Math.min(
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.round(retryAfterSec * 1000)
              : 500 * Math.pow(2, Math.min(rateLimitHits - 1, 2)),
            2000
          );
          if (effectiveDeadline - Date.now() > backoff + 1500) {
            await new Promise((resolve) => setTimeout(resolve, backoff));
          }
        }
        break;
      } catch (err: unknown) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        errors.push(
          `Groq (${model}): ${
            isAbort ? 'Request timed out' : err instanceof Error ? err.message : 'Network failure'
          }`
        );
        break;
      } finally {
        clearTimeout(timer);
      }
    }

    if (effectiveDeadline - Date.now() <= 1200) {
      break;
    }
  }

  throw new Error(errors.join(' | ') || 'Groq invoice extraction failed');
}
