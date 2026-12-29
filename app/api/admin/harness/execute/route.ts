import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { z } from 'zod';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  createCategory,
  createProduct,
  updateCategory,
} from '@/lib/actions/admin';
import { getAllOrders, updateOrderFulfillmentDetails } from '@/lib/actions/orders';
import { listInvoiceHistory } from '@/lib/actions/invoiceTracking';
import { getCategories, getProducts } from '@/lib/actions/products';
import { createAdminClient } from '@/lib/supabase/admin';
import { computeProductDashboardKpis } from '@/lib/utils/productDashboard';
import {
  getHarnessCommandPolicyEntry,
  HARNESS_ALLOWED_COMMANDS,
  HARNESS_SENSITIVE_BLOCKED_COMMANDS,
  isSensitiveHarnessCommand,
  matchCategoryOption,
} from '@/lib/utils/geminiLiveHarness';
import { logAppEvent, readApplicationLogs } from '@/lib/utils/logger';
import { sanitizeCatalogMetadata } from '@/lib/utils/productMetadata';
import {
  buildProductImageSearchQuery,
  createCascadingImageSearchProvider,
  NoWebImageSearchProviderError,
  SearchProviderRateLimitError,
} from '@/lib/utils/webImageSearchProvider';
import { vetWebImageCandidates } from '@/lib/utils/webImageVisionVetter';

const searchProductsArgsSchema = z.object({
  query: z.string().trim().max(120).optional(),
  filter: z.enum(['all', 'low_stock', 'out_of_stock', 'missing_image']).optional().default('all'),
  limit: z.number().int().min(1).max(25).optional().default(10),
});

const getProductDetailsArgsSchema = z.object({
  productId: z.string().trim().optional(),
  query: z.string().trim().optional(),
});

const listOrdersArgsSchema = z.object({
  status: z
    .enum(['all', 'pending', 'confirmed', 'shipped', 'delivered', 'cancelled'])
    .optional()
    .default('all'),
  limit: z.number().int().min(1).max(25).optional().default(10),
});

const getOrderDetailsArgsSchema = z.object({
  orderId: z.string().trim().min(1, 'orderId is required'),
});

const listInvoiceHistoryArgsSchema = z.object({
  status: z.string().trim().optional(),
  query: z.string().trim().optional(),
  limit: z.number().int().min(1).max(25).optional().default(10),
});

const getRecentLogsArgsSchema = z.object({
  level: z.enum(['all', 'info', 'warn', 'error']).optional().default('all'),
  category: z.string().trim().optional().default('all'),
  limit: z.number().int().min(1).max(30).optional().default(15),
});

const createProductArgsSchema = z.object({
  title: z.string().trim().min(1, 'Title is required'),
  description: z.string().trim().optional(),
  price: z.number().positive('Price must be greater than 0'),
  mrp: z.number().positive().nullable().optional(),
  stock: z.number().int().min(0, 'Stock cannot be negative'),
  category_id: z.string().trim().optional(),
  category_name: z.string().trim().optional(),
  subcategory: z.string().trim().max(64).optional(),
  sku: z.string().trim().max(48).optional(),
  brand: z.string().trim().max(64).optional(),
  publication: z.string().trim().max(96).optional(),
  author: z.string().trim().max(96).optional(),
  isbn: z.string().trim().max(32).optional(),
  pack_size: z.string().trim().max(48).optional(),
});

const adjustStockArgsSchema = z
  .object({
    productId: z.string().trim().min(1, 'productId is required'),
    stock: z.number().int().min(0).optional(),
    delta: z.number().int().optional(),
  })
  .refine((v) => v.stock !== undefined || v.delta !== undefined, {
    message: 'Provide either stock or delta.',
  });

const createCategoryArgsSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(80),
});

const updateCategoryArgsSchema = z.object({
  id: z.string().trim().min(1, 'Category ID is required'),
  name: z.string().trim().min(1, 'New category name is required').max(80),
});

const updateOrderTrackingArgsSchema = z.object({
  orderId: z.string().trim().min(1, 'orderId is required'),
  courierPartner: z.string().trim().max(80).nullable().optional(),
  trackingNumber: z.string().trim().max(80).nullable().optional(),
  trackingUrl: z.string().trim().max(300).nullable().optional(),
  estimatedDelivery: z.string().trim().max(80).nullable().optional(),
  adminNotes: z.string().trim().max(400).nullable().optional(),
});

const searchProductWebImagesArgsSchema = z.object({
  query: z.string().trim().max(180).optional(),
  title: z.string().trim().max(160).optional(),
  brand: z.string().trim().max(80).optional(),
  pack_size: z.string().trim().max(48).optional(),
  sku: z.string().trim().max(48).optional(),
  productId: z.string().trim().max(100).optional(),
  limit: z.number().int().min(1).max(4).optional().default(4),
});

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ ok: false, error: 'Admin access required.' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      toolName?: string;
      args?: Record<string, unknown>;
    };
    const toolName = String(body.toolName || '').trim();
    const rawArgs = body.args && typeof body.args === 'object' ? body.args : {};

    if (!toolName) {
      return NextResponse.json({ ok: false, error: 'toolName is required.' }, { status: 400 });
    }

    const policy = getHarnessCommandPolicyEntry(toolName);
    if (!policy || isSensitiveHarnessCommand(toolName)) {
      await logAppEvent({
        level: 'warn',
        category: 'admin',
        event: 'admin.harness.sensitive_command_blocked',
        userId: user.id,
        message: `Blocked sensitive or unknown harness command "${toolName}"`,
        metadata: {
          actorEmail: user.email,
          toolName,
          classification: policy?.sensitivity || 'sensitive',
          reason: policy?.reason || 'Unregistered command',
        },
      });

      return NextResponse.json(
        {
          ok: false,
          blocked: true,
          classification: 'sensitive',
          command: toolName,
          fallbackAdminRoute: policy?.fallbackAdminRoute || '/admin/products',
          error: policy
            ? `Blocked: "${policy.label}" (${toolName}) is classified as a Sensitive command and cannot be executed by the AI harness. ${policy.reason}`
            : `Blocked: "${toolName}" is not an allowed non-sensitive harness command.`,
        },
        { status: 403 }
      );
    }

    if (policy.executionTarget !== 'server') {
      return NextResponse.json(
        { ok: false, error: `Command "${toolName}" executes in browser context only.` },
        { status: 400 }
      );
    }

    let result: unknown;

    switch (toolName) {
      case 'get_harness_command_policy': {
        result = {
          nonSensitiveAllowed: HARNESS_ALLOWED_COMMANDS.map((c) => ({
            name: c.name,
            label: c.label,
            domain: c.domain,
            target: c.executionTarget,
            reason: c.reason,
          })),
          sensitiveBlocked: HARNESS_SENSITIVE_BLOCKED_COMMANDS.map((c) => ({
            name: c.name,
            label: c.label,
            domain: c.domain,
            fallbackAdminRoute: c.fallbackAdminRoute || '/admin/products',
            reason: c.reason,
          })),
        };
        break;
      }

      case 'search_products': {
        const parsed = searchProductsArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid search args' },
            { status: 400 }
          );
        }
        const all = await getProducts({
          includeOutOfStock: true,
          search: parsed.data.query,
        });
        const filtered = all.filter((p) => {
          if (parsed.data.filter === 'low_stock') return p.stock > 0 && p.stock <= 5;
          if (parsed.data.filter === 'out_of_stock') return p.stock <= 0;
          if (parsed.data.filter === 'missing_image') {
            return !Array.isArray(p.images) || p.images.length === 0;
          }
          return true;
        });
        result = {
          totalMatched: filtered.length,
          products: filtered.slice(0, parsed.data.limit).map((p) => ({
            id: p.id,
            title: p.title,
            price: p.price,
            mrp: p.mrp ?? null,
            stock: p.stock,
            sku: p.sku || null,
            brand: p.brand || null,
            pack_size: p.pack_size || null,
            imagesCount: Array.isArray(p.images) ? p.images.length : 0,
            category_id: p.category_id,
          })),
        };
        break;
      }

      case 'get_product_details': {
        const parsed = getProductDetailsArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json({ ok: false, error: 'Invalid query.' }, { status: 400 });
        }
        const all = await getProducts({ includeOutOfStock: true });
        const qId = (parsed.data.productId || '').toLowerCase();
        const qText = (parsed.data.query || '').toLowerCase();
        const found = all.find(
          (p) =>
            (qId && p.id.toLowerCase() === qId) ||
            (qText &&
              (p.title.toLowerCase().includes(qText) ||
                (p.sku || '').toLowerCase() === qText))
        );
        if (!found) {
          return NextResponse.json({ ok: false, error: 'Product not found.' }, { status: 404 });
        }
        result = { product: found };
        break;
      }

      case 'list_categories': {
        const categories = await getCategories();
        result = { categories };
        break;
      }

      case 'get_dashboard_stats': {
        const [products, categories] = await Promise.all([
          getProducts({ includeOutOfStock: true }),
          getCategories(),
        ]);
        const kpis = computeProductDashboardKpis(products, categories);
        result = { kpis };
        break;
      }

      case 'list_orders': {
        const parsed = listOrdersArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json({ ok: false, error: 'Invalid order filters.' }, { status: 400 });
        }
        const orders = await getAllOrders();
        const filtered =
          parsed.data.status === 'all'
            ? orders
            : orders.filter((o) => o.status === parsed.data.status);
        result = {
          totalMatched: filtered.length,
          orders: filtered.slice(0, parsed.data.limit).map((o) => ({
            id: o.id,
            status: o.status,
            payment_status: o.payment_status,
            total_amount: o.total_amount,
            created_at: o.created_at,
            customer_name: o.address?.full_name || null,
            tracking_number: o.tracking_number || null,
            items_count: Array.isArray(o.order_items) ? o.order_items.length : 0,
          })),
        };
        break;
      }

      case 'get_order_details': {
        const parsed = getOrderDetailsArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json({ ok: false, error: 'orderId is required.' }, { status: 400 });
        }
        const orders = await getAllOrders();
        const needle = parsed.data.orderId.toLowerCase();
        const order = orders.find(
          (o) => o.id.toLowerCase() === needle || o.id.toLowerCase().startsWith(needle)
        );
        if (!order) {
          return NextResponse.json({ ok: false, error: 'Order not found.' }, { status: 404 });
        }
        result = { order };
        break;
      }

      case 'list_invoice_history': {
        const parsed = listInvoiceHistoryArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json({ ok: false, error: 'Invalid invoice filter.' }, { status: 400 });
        }
        const history = await listInvoiceHistory({
          status: parsed.data.status,
          search: parsed.data.query,
          limit: parsed.data.limit,
        });
        result = {
          count: history.rows.length,
          countsByStatus: history.countsByStatus,
          documents: history.rows.map((d) => ({
            id: d.id,
            supplier_name: d.supplier_name,
            invoice_number: d.invoice_number,
            status: d.status,
            page_number: d.page_number,
            created_at: d.created_at,
          })),
        };
        break;
      }

      case 'get_store_settings': {
        const adminSupabase = createAdminClient();
        const { data } = await adminSupabase
          .from('settings')
          .select('value')
          .eq('key', 'razorpay_enabled')
          .maybeSingle();
        let razorpayEnabled = true;
        if (data?.value && typeof data.value === 'object') {
          razorpayEnabled = Boolean((data.value as { enabled?: boolean }).enabled);
        }
        result = { razorpayEnabled };
        break;
      }

      case 'get_recent_logs': {
        const parsed = getRecentLogsArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json({ ok: false, error: 'Invalid log query.' }, { status: 400 });
        }
        result = await readApplicationLogs({
          level: parsed.data.level,
          category: parsed.data.category,
          limit: parsed.data.limit,
        });
        break;
      }

      case 'create_product': {
        const parsed = createProductArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid product data' },
            { status: 400 }
          );
        }
        const categories = await getCategories();
        const matchedCat = matchCategoryOption(
          categories,
          parsed.data.category_id,
          parsed.data.category_name
        );
        const resolvedCatId = matchedCat?.id || categories[0]?.id || '';
        if (!resolvedCatId) {
          return NextResponse.json({ ok: false, error: 'No category available.' }, { status: 400 });
        }

        const mrp =
          parsed.data.mrp !== undefined && parsed.data.mrp !== null
            ? Math.max(parsed.data.mrp, parsed.data.price)
            : null;
        const meta = sanitizeCatalogMetadata(parsed.data);
        const createRes = await createProduct({
          title: parsed.data.title,
          description: parsed.data.description || parsed.data.title,
          price: parsed.data.price,
          mrp,
          stock: parsed.data.stock,
          category_id: resolvedCatId,
          images: [],
          ...(meta || {}),
        });
        if (!createRes.success) {
          return NextResponse.json(
            { ok: false, error: createRes.error || 'Product creation failed.' },
            { status: 409 }
          );
        }
        result = {
          created: true,
          productId: createRes.productId || null,
          title: parsed.data.title,
          category_id: resolvedCatId,
        };
        break;
      }

      case 'adjust_product_stock': {
        const parsed = adjustStockArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid stock adjustment' },
            { status: 400 }
          );
        }
        const adminSupabase = createAdminClient();
        const { data: prod, error: fetchErr } = await adminSupabase
          .from('products')
          .select('id, title, stock')
          .eq('id', parsed.data.productId)
          .single();
        if (fetchErr || !prod) {
          return NextResponse.json({ ok: false, error: 'Product not found.' }, { status: 404 });
        }
        const currentStock = Number(prod.stock ?? 0);
        const nextStock =
          parsed.data.stock !== undefined
            ? Math.max(0, parsed.data.stock)
            : Math.max(0, currentStock + Number(parsed.data.delta || 0));
        const { error: updErr } = await adminSupabase
          .from('products')
          .update({ stock: nextStock })
          .eq('id', prod.id);
        if (updErr) {
          return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
        }
        try {
          revalidateTag('products', 'max');
          revalidatePath('/');
          revalidatePath('/category/all');
          revalidatePath('/admin/products');
          revalidatePath(`/product/${prod.id}`);
        } catch {}
        result = { productId: prod.id, title: prod.title, previousStock: currentStock, newStock: nextStock };
        break;
      }

      case 'create_category': {
        const parsed = createCategoryArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid category name' },
            { status: 400 }
          );
        }
        const catRes = await createCategory(parsed.data.name);
        if (!catRes.success) {
          return NextResponse.json({ ok: false, error: catRes.error }, { status: 400 });
        }
        result = {
          created: !catRes.alreadyExisted,
          alreadyExisted: Boolean(catRes.alreadyExisted),
          id: catRes.category?.id || null,
          name: catRes.category?.name || parsed.data.name,
          category: catRes.category || null,
        };
        break;
      }

      case 'update_category': {
        const parsed = updateCategoryArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid category update' },
            { status: 400 }
          );
        }
        const catRes = await updateCategory(parsed.data.id, parsed.data.name);
        if (!catRes.success) {
          return NextResponse.json({ ok: false, error: catRes.error }, { status: 400 });
        }
        result = { updated: true, id: parsed.data.id, name: parsed.data.name };
        break;
      }

      case 'update_order_tracking': {
        const parsed = updateOrderTrackingArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid tracking update' },
            { status: 400 }
          );
        }
        // Strictly omit paymentStatus (only tracking/internal notes allowed in non-sensitive tool)
        const trackRes = await updateOrderFulfillmentDetails(parsed.data.orderId, {
          courierPartner: parsed.data.courierPartner,
          trackingNumber: parsed.data.trackingNumber,
          trackingUrl: parsed.data.trackingUrl,
          estimatedDelivery: parsed.data.estimatedDelivery,
          adminNotes: parsed.data.adminNotes,
        });
        if (!trackRes.success) {
          return NextResponse.json({ ok: false, error: trackRes.error }, { status: 400 });
        }
        result = { updated: true, orderId: parsed.data.orderId };
        break;
      }

      case 'search_product_web_images': {
        const parsed = searchProductWebImagesArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: parsed.error.issues[0]?.message || 'Invalid image search args' },
            { status: 400 }
          );
        }

        const provider = createCascadingImageSearchProvider();
        if (provider.configuredProviderNames.length === 0) {
          return NextResponse.json(
            {
              ok: false,
              error:
                'No web image search provider is configured. Set SERPER_API_KEY, TAVILY_API_KEY, or BRAVE_SEARCH_API_KEY in server environment variables.',
            },
            { status: 503 }
          );
        }

        let targetProd: {
          id: string;
          title: string;
          brand?: string | null;
          sku?: string | null;
          pack_size?: string | null;
        } | null = null;

        if (parsed.data.productId) {
          const allProds = await getProducts({ includeOutOfStock: true });
          const hit = allProds.find(
            (p) => p.id.toLowerCase() === parsed.data.productId!.toLowerCase()
          );
          if (hit) {
            targetProd = hit;
          }
        }

        const effectiveTitle = (
          targetProd?.title ||
          parsed.data.title ||
          parsed.data.query ||
          ''
        ).trim();
        const effectiveQuery = (
          parsed.data.query ||
          buildProductImageSearchQuery({
            title: effectiveTitle,
            brand: parsed.data.brand ?? targetProd?.brand,
            sku: parsed.data.sku ?? targetProd?.sku,
            pack_size: parsed.data.pack_size ?? targetProd?.pack_size,
          })
        ).trim();

        if (!effectiveQuery) {
          return NextResponse.json(
            { ok: false, error: 'Provide a product title or search query for web image search.' },
            { status: 400 }
          );
        }

        try {
          const rawCandidates = await provider.searchImages(effectiveQuery, 10);
          let aiRemaining = 3;
          const vetted = await vetWebImageCandidates({
            product: {
              title: effectiveTitle || effectiveQuery,
              brand: parsed.data.brand ?? targetProd?.brand ?? null,
              sku: parsed.data.sku ?? targetProd?.sku ?? null,
              pack_size: parsed.data.pack_size ?? targetProd?.pack_size ?? null,
            },
            rawCandidates,
            reserveAiAttempt: async () => {
              if (aiRemaining <= 0) return false;
              aiRemaining -= 1;
              return true;
            },
            maxCandidatesToReturn: parsed.data.limit,
          });

          result = {
            queryUsed: effectiveQuery,
            providerUsed: provider.lastUsedProvider || provider.configuredProviderNames[0] || 'cascade',
            providersConfigured: provider.configuredProviderNames,
            productId: targetProd?.id || null,
            productTitle: targetProd?.title || effectiveTitle || effectiveQuery,
            visionStatus: vetted.visionStatus,
            visionSummary: vetted.visionSummary,
            candidates: vetted.candidates.slice(0, parsed.data.limit).map((c) => ({
              imageUrl: c.imageUrl,
              sourcePageUrl: c.sourcePageUrl,
              domain: c.domain,
              title: c.title,
              width: c.width,
              height: c.height,
              authorityTier: c.authorityTier,
              verificationStatus: c.verificationStatus,
              visionNote: c.visionNote,
              previewDataUrl: c.previewDataUrl || null,
            })),
            rejectedCount: vetted.rejectedCandidates.length,
          };
        } catch (searchErr) {
          if (searchErr instanceof NoWebImageSearchProviderError) {
            return NextResponse.json({ ok: false, error: searchErr.message }, { status: 503 });
          }
          if (searchErr instanceof SearchProviderRateLimitError) {
            return NextResponse.json(
              { ok: false, error: searchErr.message },
              { status: 429 }
            );
          }
          throw searchErr;
        }
        break;
      }

      default:
        return NextResponse.json(
          { ok: false, error: `Unsupported server harness tool "${toolName}".` },
          { status: 400 }
        );
    }

    await logAppEvent({
      level: 'info',
      category: 'admin',
      event: 'admin.harness.tool_executed',
      userId: user.id,
      durationMs: Date.now() - startedAt,
      message: `Executed non-sensitive harness tool "${toolName}"`,
      metadata: {
        actorEmail: user.email,
        toolName,
        classification: policy.sensitivity,
      },
    });

    return NextResponse.json({
      ok: true,
      classification: policy.sensitivity,
      command: toolName,
      result,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Unexpected harness execution error.',
      },
      { status: 500 }
    );
  }
}
