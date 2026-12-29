export type OfflinePaymentMode = 'cash' | 'upi' | 'card' | 'credit';

export type InvoiceCatalogProduct = {
  id: string;
  title: string;
  price: number;
  mrp?: number | null;
  stock: number;
  sku?: string | null;
  barcode?: string | null;
  brand?: string | null;
  is_active?: boolean;
  category_id?: string;
};

export type RequestedInvoiceItem = {
  productId?: string;
  query?: string;
  quantity: number;
  unitPrice?: number;
};

export type InvoiceStockIssue = {
  productId: string;
  title: string;
  requested: number;
  available: number;
  reason: 'out_of_stock' | 'insufficient_stock' | 'inactive';
};

export type ResolvedInvoiceItem = {
  productId: string;
  title: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
  availableStock: number;
  lineTotal: number;
};

export type InvoiceDraftValidationResult = {
  validItems: ResolvedInvoiceItem[];
  missingProducts: Array<{ query: string; quantity: number; unitPrice?: number }>;
  stockIssues: InvoiceStockIssue[];
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
};

export function formatOfflinePaymentLabel(mode: OfflinePaymentMode): string {
  switch (mode) {
    case 'upi':
      return 'UPI';
    case 'card':
      return 'Card';
    case 'credit':
      return 'Credit / Pay Later';
    case 'cash':
    default:
      return 'Cash';
  }
}

function normalizeTokenText(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a spoken/typed product reference (productId, SKU, barcode, or title)
 * against the live catalog for offline invoice creation.
 */
export function matchCatalogProductForInvoice<T extends InvoiceCatalogProduct>(
  catalog: T[],
  input: { productId?: string; query?: string }
): T | null {
  if (!Array.isArray(catalog) || catalog.length === 0) return null;

  const idCandidate = (input.productId || '').trim().toLowerCase();
  if (idCandidate) {
    const byId = catalog.find(
      (p) => p.id.toLowerCase() === idCandidate || p.id.toLowerCase().startsWith(idCandidate)
    );
    if (byId) return byId;
  }

  const rawQuery = (input.query || '').trim();
  if (!rawQuery) return null;
  const lowerQuery = rawQuery.toLowerCase();

  // Exact SKU or barcode match
  const exactCode = catalog.find(
    (p) =>
      (p.sku && p.sku.trim().toLowerCase() === lowerQuery) ||
      (p.barcode && p.barcode.trim().toLowerCase() === lowerQuery)
  );
  if (exactCode) return exactCode;

  const normQuery = normalizeTokenText(rawQuery);
  if (!normQuery) return null;

  // Exact normalized title match
  const exactTitle = catalog.find((p) => normalizeTokenText(p.title) === normQuery);
  if (exactTitle) return exactTitle;

  // Substring or token overlap scoring
  const queryTokens = normQuery.split(' ').filter((t) => t.length >= 2);
  let best: { product: T; score: number } | null = null;

  for (const product of catalog) {
    const hay = normalizeTokenText([product.title, product.brand, product.sku].filter(Boolean).join(' '));
    if (!hay) continue;

    let score = 0;
    if (hay.includes(normQuery)) {
      score += 6;
    } else if (normQuery.includes(normalizeTokenText(product.title)) && product.title.length >= 4) {
      score += 5;
    }

    const hayTokens = hay.split(' ');
    const haySet = new Set(hayTokens);
    let matchedTokens = 0;
    for (const qt of queryTokens) {
      if (haySet.has(qt)) {
        matchedTokens += 1;
      } else if (hayTokens.some((ht) => ht.startsWith(qt) || (qt.length >= 4 && ht.includes(qt)))) {
        matchedTokens += 0.65;
      }
    }

    if (queryTokens.length > 0 && matchedTokens > 0) {
      const coverage = matchedTokens / queryTokens.length;
      score += matchedTokens * 2 + coverage * 3;
    }

    if (score >= 3.2 && (!best || score > best.score)) {
      best = { product, score };
    }
  }

  return best?.product || null;
}

/**
 * Validates requested invoice items against the live catalog and stock counts.
 * Never allows missing products or quantities exceeding available stock.
 */
export function validateInvoiceDraftItems(
  catalog: InvoiceCatalogProduct[],
  requestedItems: RequestedInvoiceItem[],
  discountAmount = 0
): InvoiceDraftValidationResult {
  const validByProduct = new Map<string, ResolvedInvoiceItem>();
  const missingProducts: Array<{ query: string; quantity: number; unitPrice?: number }> = [];
  const stockIssues: InvoiceStockIssue[] = [];

  for (const raw of requestedItems) {
    const qty = Math.max(1, Math.floor(Number(raw.quantity) || 1));
    const matched = matchCatalogProductForInvoice(catalog, {
      productId: raw.productId,
      query: raw.query,
    });

    if (!matched) {
      missingProducts.push({
        query: (raw.query || raw.productId || 'Unknown product').trim(),
        quantity: qty,
        unitPrice: raw.unitPrice,
      });
      continue;
    }

    if (matched.is_active === false) {
      stockIssues.push({
        productId: matched.id,
        title: matched.title,
        requested: qty,
        available: Math.max(0, Number(matched.stock || 0)),
        reason: 'inactive',
      });
      continue;
    }

    const existing = validByProduct.get(matched.id);
    const totalRequested = (existing?.quantity || 0) + qty;
    const availableStock = Math.max(0, Number(matched.stock || 0));

    if (availableStock <= 0) {
      stockIssues.push({
        productId: matched.id,
        title: matched.title,
        requested: totalRequested,
        available: 0,
        reason: 'out_of_stock',
      });
      continue;
    }

    if (totalRequested > availableStock) {
      stockIssues.push({
        productId: matched.id,
        title: matched.title,
        requested: totalRequested,
        available: availableStock,
        reason: 'insufficient_stock',
      });
      continue;
    }

    const unitPrice =
      typeof raw.unitPrice === 'number' && Number.isFinite(raw.unitPrice) && raw.unitPrice > 0
        ? Math.round(raw.unitPrice * 100) / 100
        : Number(matched.price || 0);

    validByProduct.set(matched.id, {
      productId: matched.id,
      title: matched.title,
      sku: matched.sku,
      quantity: totalRequested,
      unitPrice,
      availableStock,
      lineTotal: Math.round(unitPrice * totalRequested * 100) / 100,
    });
  }

  const validItems = Array.from(validByProduct.values());
  const subtotal = Math.round(validItems.reduce((sum, i) => sum + i.lineTotal, 0) * 100) / 100;
  const safeDiscount = Math.min(
    Math.max(0, Math.round((Number(discountAmount) || 0) * 100) / 100),
    Math.max(0, subtotal)
  );
  const totalAmount = Math.max(0, Math.round((subtotal - safeDiscount) * 100) / 100);

  return {
    validItems,
    missingProducts,
    stockIssues,
    subtotal,
    discountAmount: safeDiscount,
    totalAmount,
  };
}
