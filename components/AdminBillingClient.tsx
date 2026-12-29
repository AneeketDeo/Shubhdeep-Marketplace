'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FilePlus2,
  Loader2,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  Receipt,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { Category, Order, Product } from '@/lib/types/database';
import { createProduct } from '@/lib/actions/admin';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';
import { downloadOrderInvoicePdf, downloadSalesInvoicePdf } from '@/lib/utils/invoice';
import {
  formatOfflinePaymentLabel,
  matchCatalogProductForInvoice,
  OfflinePaymentMode,
  validateInvoiceDraftItems,
} from '@/lib/utils/offlineInvoice';

type DraftLineItem = {
  productId: string;
  title: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
  availableStock: number;
};

type CreatedInvoiceSummary = {
  invoiceNumber: string;
  orderId: string;
  createdAt: string;
  paymentLabel: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: Array<{
    index: number;
    productId: string;
    title: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
};

type Props = {
  initialProducts: Product[];
  initialCategories: Category[];
  initialRecentOrders: Order[];
};

const PAYMENT_OPTIONS: Array<{
  id: OfflinePaymentMode;
  label: string;
  icon: typeof Banknote;
}> = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'credit', label: 'Credit', icon: Clock },
];

export function AdminBillingClient({
  initialProducts,
  initialCategories,
  initialRecentOrders,
}: Props) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();

  const [catalog, setCatalog] = useState<Product[]>(initialProducts);
  const [categories] = useState<Category[]>(initialCategories);
  const [recentOrders, setRecentOrders] = useState<Order[]>(initialRecentOrders);

  const [searchQuery, setSearchQuery] = useState('');
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([]);
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [paymentMode, setPaymentMode] = useState<OfflinePaymentMode>('cash');
  const [discountAmount, setDiscountAmount] = useState<string>('0');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [createdInvoice, setCreatedInvoice] = useState<CreatedInvoiceSummary | null>(null);
  const [missingNotices, setMissingNotices] = useState<string[]>([]);
  const [stockNotices, setStockNotices] = useState<string[]>([]);

  // Quick Add Product Modal (when product is missing from catalog)
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddSaving, setQuickAddSaving] = useState(false);
  const [qaTitle, setQaTitle] = useState('');
  const [qaPrice, setQaPrice] = useState('');
  const [qaMrp, setQaMrp] = useState('');
  const [qaStock, setQaStock] = useState('10');
  const [qaCategoryId, setQaCategoryId] = useState(initialCategories[0]?.id || '');
  const [qaBrand, setQaBrand] = useState('');
  const [qaSku, setQaSku] = useState('');
  const [qaAddToInvoiceQty, setQaAddToInvoiceQty] = useState('1');

  const catalogById = useMemo(
    () => new Map(catalog.map((p) => [p.id, p])),
    [catalog]
  );

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? catalog.filter((p) => {
          const hay = [p.title, p.sku, p.barcode, p.brand, p.publication, p.isbn]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        })
      : catalog;
    return list.slice(0, 40);
  }, [catalog, searchQuery]);

  const subtotal = useMemo(
    () =>
      Math.round(
        draftItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) * 100
      ) / 100,
    [draftItems]
  );

  const numericDiscount = useMemo(() => {
    const parsed = Number(discountAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(Math.round(parsed * 100) / 100, Math.max(0, subtotal));
  }, [discountAmount, subtotal]);

  const grandTotal = useMemo(
    () => Math.max(0, Math.round((subtotal - numericDiscount) * 100) / 100),
    [subtotal, numericDiscount]
  );

  const addProductToDraft = (product: Product, qty = 1, unitPriceOverride?: number) => {
    const available = Math.max(0, Number(product.stock || 0));
    if (available <= 0) {
      showToast(`"${product.title}" is out of stock. Restock first.`, { type: 'error' });
      return false;
    }

    let ok = true;
    setDraftItems((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      const nextQty = (existing?.quantity || 0) + qty;
      if (nextQty > available) {
        ok = false;
        showToast(
          `Only ${available} unit(s) available for "${product.title}".`,
          { type: 'error' }
        );
        return prev;
      }
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id
            ? {
                ...i,
                quantity: nextQty,
                availableStock: available,
                unitPrice:
                  unitPriceOverride && unitPriceOverride > 0
                    ? unitPriceOverride
                    : i.unitPrice,
              }
            : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          title: product.title,
          sku: product.sku,
          quantity: qty,
          unitPrice:
            unitPriceOverride && unitPriceOverride > 0
              ? unitPriceOverride
              : Number(product.price || 0),
          availableStock: available,
        },
      ];
    });

    if (ok) {
      setCreatedInvoice(null);
    }
    return ok;
  };

  const updateLineQty = (productId: string, nextQty: number) => {
    const prod = catalogById.get(productId);
    const maxStock = Math.max(0, Number(prod?.stock ?? 0));
    if (nextQty <= 0) {
      setDraftItems((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    if (nextQty > maxStock) {
      showToast(`Max available stock is ${maxStock}.`, { type: 'error' });
      return;
    }
    setDraftItems((prev) =>
      prev.map((i) =>
        i.productId === productId
          ? { ...i, quantity: nextQty, availableStock: maxStock }
          : i
      )
    );
  };

  const updateLinePrice = (productId: string, rawPrice: string) => {
    const parsed = Number(rawPrice);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setDraftItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, unitPrice: parsed } : i))
    );
  };

  const removeLineItem = (productId: string) => {
    setDraftItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const openQuickAdd = (prefill?: {
    title?: string;
    price?: number;
    mrp?: number;
    stock?: number;
    quantity?: number;
  }) => {
    setQaTitle(prefill?.title ?? searchQuery.trim());
    setQaPrice(prefill?.price ? String(prefill.price) : '');
    setQaMrp(prefill?.mrp ? String(prefill.mrp) : '');
    setQaStock(prefill?.stock !== undefined ? String(prefill.stock) : '10');
    setQaAddToInvoiceQty(prefill?.quantity ? String(prefill.quantity) : '1');
    setQaBrand('');
    setQaSku('');
    if (!qaCategoryId && categories[0]?.id) {
      setQaCategoryId(categories[0].id);
    }
    setQuickAddOpen(true);
  };

  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = qaTitle.trim();
    const price = Number(qaPrice);
    const mrp = qaMrp.trim() ? Number(qaMrp) : price;
    const stock = Math.max(0, Math.floor(Number(qaStock)));
    const addQty = Math.max(1, Math.floor(Number(qaAddToInvoiceQty) || 1));

    if (!title) {
      showToast('Enter product title', { type: 'error' });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      showToast('Enter a valid selling price', { type: 'error' });
      return;
    }
    if (!qaCategoryId) {
      showToast('Select a category first', { type: 'error' });
      return;
    }

    setQuickAddSaving(true);
    try {
      const res = await createProduct({
        title,
        description: `${title} — added from counter billing`,
        price,
        mrp: Number.isFinite(mrp) && mrp >= price ? mrp : price,
        stock,
        category_id: qaCategoryId,
        images: [],
        brand: qaBrand.trim() || null,
        sku: qaSku.trim() || null,
      });

      if (!res.success || !res.productId) {
        showToast(res.error || 'Failed to add product', { type: 'error' });
        return;
      }

      const newProduct: Product = {
        id: res.productId,
        title,
        description: `${title} — added from counter billing`,
        price,
        mrp: Number.isFinite(mrp) && mrp >= price ? mrp : price,
        stock,
        category_id: qaCategoryId,
        images: [],
        brand: qaBrand.trim() || null,
        sku: qaSku.trim() || null,
        created_at: new Date().toISOString(),
        is_active: true,
      };

      setCatalog((prev) => [newProduct, ...prev]);
      setQuickAddOpen(false);
      setMissingNotices((prev) =>
        prev.filter((m) => !m.toLowerCase().includes(title.toLowerCase()))
      );

      if (stock >= addQty) {
        addProductToDraft(newProduct, addQty);
        showToast(`Added "${title}" to catalog & invoice`, { type: 'success' });
      } else {
        showToast(`Added "${title}" to catalog (stock: ${stock})`, { type: 'info' });
      }
      router.refresh();
    } catch {
      showToast('Network error while adding product', { type: 'error' });
    } finally {
      setQuickAddSaving(false);
    }
  };

  const handleCreateInvoice = async () => {
    if (draftItems.length === 0) {
      showToast('Add at least one in-stock product first', { type: 'error' });
      return;
    }

    // Re-verify against latest catalog stock before calling API
    const validation = validateInvoiceDraftItems(
      catalog,
      draftItems.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
      numericDiscount
    );

    if (validation.missingProducts.length > 0) {
      showToast('One or more items are not in the catalog. Add them first.', {
        type: 'error',
      });
      return;
    }

    if (validation.stockIssues.length > 0) {
      const first = validation.stockIssues[0];
      showToast(
        `Insufficient stock for "${first.title}" (available: ${first.available})`,
        { type: 'error' }
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/billing/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim() || 'Walk-in Customer',
          customerPhone: customerPhone.trim() || 'In-Store',
          customerEmail: customerEmail.trim() || null,
          paymentMode,
          discountAmount: numericDiscount,
          notes: notes.trim(),
          items: draftItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Failed to create invoice', { type: 'error' });
        return;
      }

      const updatedStocks: Record<string, number> = data.updatedStocks || {};
      setCatalog((prev) =>
        prev.map((p) =>
          p.id in updatedStocks ? { ...p, stock: updatedStocks[p.id] } : p
        )
      );

      const inv = data.invoice as CreatedInvoiceSummary;
      setCreatedInvoice(inv);
      setDraftItems([]);
      setDiscountAmount('0');
      setNotes('');
      setMissingNotices([]);
      setStockNotices([]);

      // Optimistically prepend to recent POS orders list
      setRecentOrders((prev) => [
        {
          id: inv.orderId,
          user_id: 'admin',
          status: 'delivered',
          payment_status: paymentMode === 'credit' ? 'cod' : 'paid',
          total_amount: inv.totalAmount,
          created_at: inv.createdAt,
          address_id: 'pos',
          admin_notes: `In-Store POS Invoice • Payment: ${inv.paymentLabel}`,
          address: {
            id: 'pos',
            user_id: 'admin',
            full_name: inv.customerName,
            phone: inv.customerPhone,
            address_line: inv.customerAddress,
            city: 'Pune',
            state: 'Maharashtra',
            pincode: '411041',
          },
          order_items: inv.items.map((it) => ({
            id: `${inv.orderId}-${it.index}`,
            order_id: inv.orderId,
            product_id: it.productId,
            quantity: it.quantity,
            price: it.unitPrice,
            product: catalogById.get(it.productId),
          })),
        },
        ...prev.slice(0, 11),
      ]);

      showToast(`Invoice ${inv.invoiceNumber} created & stock updated`, {
        type: 'success',
      });
      router.refresh();
    } catch {
      showToast('Network error while creating invoice', { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  // Keep latest state in ref for AI Harness Page Bridge
  const billingBridgeRef = useRef({
    catalog,
    draftItems,
    customerName,
    customerPhone,
    customerEmail,
    paymentMode,
    subtotal,
    numericDiscount,
    grandTotal,
    missingNotices,
    stockNotices,
    openQuickAdd,
  });
  billingBridgeRef.current = {
    catalog,
    draftItems,
    customerName,
    customerPhone,
    customerEmail,
    paymentMode,
    subtotal,
    numericDiscount,
    grandTotal,
    missingNotices,
    stockNotices,
    openQuickAdd,
  };

  useEffect(() => {
    if (!harness) return;
    harness.registerAdminPageBridge({
      routeKey: 'billing',
      pageTitle: 'Create Invoice',
      getSnapshot: () => {
        const s = billingBridgeRef.current;
        return {
          catalogCount: s.catalog.length,
          customer: {
            name: s.customerName,
            phone: s.customerPhone,
            email: s.customerEmail,
            paymentMode: s.paymentMode,
          },
          draftItemsCount: s.draftItems.length,
          draftItems: s.draftItems.map((i) => ({
            productId: i.productId,
            title: i.title,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            availableStock: i.availableStock,
            lineTotal: Math.round(i.unitPrice * i.quantity * 100) / 100,
          })),
          subtotal: s.subtotal,
          discountAmount: s.numericDiscount,
          grandTotal: s.grandTotal,
          missingNotices: s.missingNotices,
          stockNotices: s.stockNotices,
        };
      },
      applyFilters: (params) => {
        if (params.reset) {
          setSearchQuery('');
          return { applied: ['reset'], summary: 'Cleared catalog search.' };
        }
        if (typeof params.query === 'string') {
          setSearchQuery(params.query.trim());
          return {
            applied: [`search="${params.query.trim()}"`],
            summary: `Searched catalog for "${params.query.trim()}".`,
          };
        }
        return { applied: [], summary: 'No matching filter applied.' };
      },
      runAction: async (action, params = {}) => {
        const s = billingBridgeRef.current;

        if (action === 'clear_invoice_draft') {
          setDraftItems([]);
          setMissingNotices([]);
          setStockNotices([]);
          setDiscountAmount('0');
          setNotes('');
          return { ok: true, summary: 'Cleared invoice draft.' };
        }

        if (action === 'remove_invoice_item') {
          const q = String(params.query || params.targetId || '').trim().toLowerCase();
          if (!q) return { ok: false, summary: 'Specify item title or ID to remove.' };
          const hit = s.draftItems.find(
            (i) =>
              i.productId.toLowerCase() === q ||
              i.title.toLowerCase().includes(q)
          );
          if (!hit) return { ok: false, summary: `Item "${q}" not found in draft.` };
          setDraftItems((prev) => prev.filter((i) => i.productId !== hit.productId));
          return { ok: true, summary: `Removed "${hit.title}" from invoice draft.` };
        }

        if (action === 'open_quick_add_product') {
          s.openQuickAdd({
            title: typeof params.title === 'string' ? params.title : undefined,
            price: typeof params.price === 'number' ? params.price : undefined,
            mrp: typeof params.mrp === 'number' ? params.mrp : undefined,
            stock: typeof params.stock === 'number' ? params.stock : undefined,
            quantity: typeof params.quantity === 'number' ? params.quantity : undefined,
          });
          return { ok: true, summary: 'Opened Add Product dialog on Billing screen.' };
        }

        if (action === 'sync_new_product') {
          const prod = params.product as Partial<Product> | undefined;
          if (!prod?.id || !prod?.title) {
            return { ok: false, summary: 'Missing product payload to sync.' };
          }
          const newProd: Product = {
            id: prod.id,
            title: prod.title,
            description: prod.description || prod.title,
            price: Number(prod.price || 0),
            mrp: prod.mrp ?? prod.price ?? null,
            stock: Math.max(0, Number(prod.stock || 0)),
            category_id: prod.category_id || '',
            images: [],
            sku: prod.sku || null,
            brand: prod.brand || null,
            created_at: new Date().toISOString(),
            is_active: true,
          };
          setCatalog((prev) => [newProd, ...prev.filter((p) => p.id !== newProd.id)]);
          setMissingNotices((prev) =>
            prev.filter((m) => !m.toLowerCase().includes(newProd.title.toLowerCase()))
          );
          const autoAddQty = Number(params.addQuantity || 0);
          if (autoAddQty > 0 && newProd.stock >= autoAddQty) {
            setDraftItems((prev) => [
              ...prev.filter((i) => i.productId !== newProd.id),
              {
                productId: newProd.id,
                title: newProd.title,
                sku: newProd.sku,
                quantity: autoAddQty,
                unitPrice: newProd.price,
                availableStock: newProd.stock,
              },
            ]);
          }
          return { ok: true, summary: `Synced "${newProd.title}" into billing catalog.` };
        }

        if (action === 'draft_invoice_items') {
          if (typeof params.customerName === 'string' && params.customerName.trim()) {
            setCustomerName(params.customerName.trim());
          }
          if (typeof params.customerPhone === 'string') {
            setCustomerPhone(params.customerPhone.trim());
          }
          if (typeof params.customerEmail === 'string') {
            setCustomerEmail(params.customerEmail.trim());
          }
          if (
            typeof params.paymentMode === 'string' &&
            ['cash', 'upi', 'card', 'credit'].includes(params.paymentMode.toLowerCase())
          ) {
            setPaymentMode(params.paymentMode.toLowerCase() as OfflinePaymentMode);
          }
          if (typeof params.discountAmount === 'number' && params.discountAmount >= 0) {
            setDiscountAmount(String(params.discountAmount));
          }
          if (typeof params.notes === 'string') {
            setNotes(params.notes.trim());
          }

          const rawItems = Array.isArray(params.items)
            ? (params.items as Array<{
                productId?: string;
                query?: string;
                quantity?: number;
                unitPrice?: number;
              }>)
            : [];

          const replaceExisting = Boolean(params.replaceItems);
          const nextDraft = replaceExisting ? [] : [...s.draftItems];
          const added: Array<{ productId: string; title: string; quantity: number; unitPrice: number }> = [];
          const missing: Array<{ query: string; quantity: number }> = [];
          const stockIssues: Array<{ productId: string; title: string; requested: number; available: number }> = [];

          for (const reqItem of rawItems) {
            const qty = Math.max(1, Math.floor(Number(reqItem.quantity) || 1));
            const matched = matchCatalogProductForInvoice(s.catalog, {
              productId: reqItem.productId,
              query: reqItem.query,
            });

            if (!matched) {
              missing.push({
                query: (reqItem.query || reqItem.productId || 'Unknown item').trim(),
                quantity: qty,
              });
              continue;
            }

            const existingIdx = nextDraft.findIndex((d) => d.productId === matched.id);
            const existingQty = existingIdx >= 0 ? nextDraft[existingIdx].quantity : 0;
            const totalRequested = existingQty + qty;
            const available = Math.max(0, Number(matched.stock || 0));

            if (available < totalRequested) {
              stockIssues.push({
                productId: matched.id,
                title: matched.title,
                requested: totalRequested,
                available,
              });
              continue;
            }

            const unitPrice =
              typeof reqItem.unitPrice === 'number' && reqItem.unitPrice > 0
                ? Math.round(reqItem.unitPrice * 100) / 100
                : Number(matched.price || 0);

            if (existingIdx >= 0) {
              nextDraft[existingIdx] = {
                ...nextDraft[existingIdx],
                quantity: totalRequested,
                unitPrice,
                availableStock: available,
              };
            } else {
              nextDraft.push({
                productId: matched.id,
                title: matched.title,
                sku: matched.sku,
                quantity: qty,
                unitPrice,
                availableStock: available,
              });
            }

            added.push({
              productId: matched.id,
              title: matched.title,
              quantity: qty,
              unitPrice,
            });
          }

          setDraftItems(nextDraft);
          setCreatedInvoice(null);
          setMissingNotices(
            missing.map((m) => `"${m.query}" (qty ${m.quantity}) is not in catalog — add product first.`)
          );
          setStockNotices(
            stockIssues.map(
              (si) =>
                `"${si.title}" needs ${si.requested}, only ${si.available} in stock.`
            )
          );

          const nextSubtotal =
            Math.round(
              nextDraft.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0) * 100
            ) / 100;

          return {
            ok: true,
            summary: `Drafted ${added.length} item(s).${
              missing.length > 0 ? ` Missing: ${missing.map((m) => m.query).join(', ')}.` : ''
            }${
              stockIssues.length > 0
                ? ` Stock issues: ${stockIssues.map((si) => `${si.title} (${si.available} left)`).join(', ')}.`
                : ''
            }`,
            data: {
              addedItems: added,
              missingProducts: missing,
              stockIssues,
              draftItemCount: nextDraft.length,
              subtotal: nextSubtotal,
              requiresUserConfirmationToFinalize: true,
            },
          };
        }

        return { ok: false, summary: `Unsupported billing action: ${action}` };
      },
    });
    return () => harness.registerAdminPageBridge(null);
  }, [harness]);

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="h-10 w-10 rounded-xl bg-indigo-900 text-white flex items-center justify-center shrink-0">
            <Receipt className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold">Counter Billing</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openQuickAdd()}
            title="Add New Product to Catalog"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-indigo-900 dark:text-indigo-200 text-xs sm:text-sm font-semibold hover:bg-indigo-50 dark:hover:bg-slate-800 transition"
          >
            <PackagePlus className="h-4 w-4" />
            <span>New Product</span>
          </button>
          {harness && (
            <button
              type="button"
              onClick={() => harness.setDrawerOpen(true)}
              title="Dictate Invoice with AI"
              aria-label="Dictate Invoice with AI"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-700 to-violet-700 text-white text-xs sm:text-sm font-semibold hover:opacity-95 transition shadow-sm"
            >
              <Sparkles className="h-4 w-4 text-amber-300" />
              <span>Dictate</span>
            </button>
          )}
        </div>
      </div>

      {/* Created Invoice Success Banner */}
      {createdInvoice && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
            <div>
              <p className="font-bold text-sm sm:text-base text-emerald-950 dark:text-emerald-100">
                {createdInvoice.invoiceNumber} &middot; ₹{createdInvoice.totalAmount.toFixed(2)}
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                {createdInvoice.customerName} &middot; {createdInvoice.paymentLabel} &middot; Stock updated
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void downloadSalesInvoicePdf(createdInvoice)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition"
            >
              <Download className="h-4 w-4" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              title="Print"
              aria-label="Print invoice"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-white text-emerald-900 text-xs font-semibold hover:bg-emerald-100 transition"
            >
              <Printer className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCreatedInvoice(null)}
              aria-label="Dismiss"
              className="p-2 rounded-xl text-emerald-700 hover:bg-emerald-100 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Missing Product / Stock Alerts (e.g. from AI dictation) */}
      {(missingNotices.length > 0 || stockNotices.length > 0) && (
        <div className="space-y-2">
          {missingNotices.map((msg, i) => (
            <div
              key={`miss-${i}`}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                {msg}
              </span>
              <button
                type="button"
                onClick={() => {
                  const match = msg.match(/"([^"]+)"/);
                  openQuickAdd({ title: match?.[1] || '' });
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 transition inline-flex items-center gap-1"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                Add Product
              </button>
            </div>
          ))}
          {stockNotices.map((msg, i) => (
            <div
              key={`stk-${i}`}
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-red-900"
            >
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
              {msg}
            </div>
          ))}
        </div>
      )}

      {/* Main 2-Column POS Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Catalog Picker */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search product, SKU, barcode..."
              aria-label="Search catalog products for invoice"
              className="w-full pl-9 pr-3 py-2.5 border border-slate-300 dark:border-slate-700 rounded-xl text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl">
            {filteredCatalog.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  &ldquo;{searchQuery.trim()}&rdquo; not in catalog
                </p>
                <button
                  type="button"
                  onClick={() => openQuickAdd({ title: searchQuery.trim() })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 transition"
                >
                  <PackagePlus className="h-4 w-4" />
                  <span>Add Product First</span>
                </button>
              </div>
            ) : (
              filteredCatalog.map((prod) => {
                const inDraft = draftItems.find((d) => d.productId === prod.id);
                const remaining = Math.max(0, Number(prod.stock || 0) - (inDraft?.quantity || 0));
                const outOfStock = prod.stock <= 0;

                return (
                  <div
                    key={prod.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold truncate">{prod.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px]">
                        <span className="font-bold text-indigo-700 dark:text-amber-300 tabular-nums">
                          ₹{Number(prod.price).toFixed(0)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-full font-semibold ${
                            outOfStock
                              ? 'bg-red-100 text-red-800'
                              : prod.stock <= 5
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {outOfStock ? 'Out' : `${prod.stock} stock`}
                        </span>
                        {prod.sku && (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {prod.sku}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={outOfStock || remaining <= 0}
                      onClick={() => addProductToDraft(prod, 1)}
                      title={
                        outOfStock
                          ? 'Out of stock'
                          : remaining <= 0
                            ? 'Max stock added'
                            : `Add ${prod.title}`
                      }
                      aria-label={`Add ${prod.title} to invoice`}
                      className="shrink-0 p-2 rounded-xl bg-indigo-900 text-white hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 transition"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Invoice Draft */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          {/* Customer Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="relative">
              <User className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer Name"
                aria-label="Customer name"
                className="w-full pl-9 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs sm:text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
            <input
              type="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Phone (optional)"
              aria-label="Customer phone"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs sm:text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>

          {/* Payment Mode Pills */}
          <div className="grid grid-cols-4 gap-2">
            {PAYMENT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = paymentMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMode(opt.id)}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold border transition ${
                    active
                      ? 'bg-indigo-900 text-white border-indigo-900 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Line Items */}
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
            {draftItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Select in-stock items or use AI Dictate.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[280px] overflow-y-auto">
                {draftItems.map((item) => (
                  <div
                    key={item.productId}
                    className="p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500">
                        Max: {item.availableStock}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        value={item.unitPrice}
                        onChange={(e) => updateLinePrice(item.productId, e.target.value)}
                        aria-label={`Unit price for ${item.title}`}
                        className="w-20 px-2 py-1 text-right text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 tabular-nums"
                      />

                      <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => updateLineQty(item.productId, item.quantity - 1)}
                          aria-label={`Decrease quantity for ${item.title}`}
                          className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="px-2 text-xs font-bold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={item.quantity >= item.availableStock}
                          onClick={() => updateLineQty(item.productId, item.quantity + 1)}
                          aria-label={`Increase quantity for ${item.title}`}
                          className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <span className="w-16 text-right text-xs sm:text-sm font-bold tabular-nums">
                        ₹{(item.unitPrice * item.quantity).toFixed(0)}
                      </span>

                      <button
                        type="button"
                        onClick={() => removeLineItem(item.productId)}
                        aria-label={`Remove ${item.title}`}
                        className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Discount + Totals */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">Discount (₹)</span>
              <input
                type="number"
                min={0}
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                aria-label="Flat discount amount"
                className="w-24 px-2.5 py-1 text-right text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 tabular-nums"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{subtotal.toFixed(2)}</span>
            </div>

            <div className="flex items-center justify-between text-lg font-extrabold text-indigo-950 dark:text-amber-300">
              <span>Total</span>
              <span className="tabular-nums">₹{grandTotal.toFixed(2)}</span>
            </div>
          </div>

          {/* Finalize CTA */}
          <button
            type="button"
            disabled={submitting || draftItems.length === 0}
            onClick={() => void handleCreateInvoice()}
            className="w-full py-3 rounded-xl bg-indigo-900 hover:bg-indigo-800 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow-sm"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FilePlus2 className="h-4 w-4" />
            )}
            <span>
              {submitting
                ? 'Creating...'
                : `Create Invoice (${formatOfflinePaymentLabel(paymentMode)})`}
            </span>
          </button>
        </section>
      </div>

      {/* Recent Counter Invoices */}
      {recentOrders.length > 0 && (
        <section className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Receipt className="h-4 w-4 text-indigo-700 dark:text-indigo-400" />
              Recent Bills ({recentOrders.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm min-w-[600px]">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Items</th>
                  <th className="px-4 py-2.5">Total</th>
                  <th className="px-4 py-2.5 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">
                      INV-{ord.id.slice(0, 8).toUpperCase()}
                    </td>
                    <td className="px-4 py-2.5">
                      {ord.address?.full_name || 'Walk-in Customer'}
                    </td>
                    <td className="px-4 py-2.5">{ord.order_items?.length || 0}</td>
                    <td className="px-4 py-2.5 font-bold tabular-nums">
                      ₹{Number(ord.total_amount).toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void downloadOrderInvoicePdf(ord)}
                        title="Download PDF"
                        aria-label={`Download invoice INV-${ord.id.slice(0, 8).toUpperCase()}`}
                        className="p-1.5 rounded-lg text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Quick Add Missing Product Modal */}
      {quickAddOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQuickAddOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2">
                <PackagePlus className="h-4 w-4 text-indigo-700" />
                Add Product First
              </h2>
              <button
                type="button"
                onClick={() => setQuickAddOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAddSubmit} className="p-5 space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={qaTitle}
                  onChange={(e) => setQaTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold mb-1">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.5"
                    value={qaPrice}
                    onChange={(e) => setQaPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">MRP (₹)</label>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={qaMrp}
                    onChange={(e) => setQaMrp(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Stock *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={qaStock}
                    onChange={(e) => setQaStock(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold mb-1">Category *</label>
                  <select
                    required
                    value={qaCategoryId}
                    onChange={(e) => setQaCategoryId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Qty for Bill</label>
                  <input
                    type="number"
                    min={1}
                    value={qaAddToInvoiceQty}
                    onChange={(e) => setQaAddToInvoiceQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Brand (optional)"
                  value={qaBrand}
                  onChange={(e) => setQaBrand(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <input
                  type="text"
                  placeholder="SKU (optional)"
                  value={qaSku}
                  onChange={(e) => setQaSku(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={quickAddSaving}
                  className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {quickAddSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save &amp; Add to Bill</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
