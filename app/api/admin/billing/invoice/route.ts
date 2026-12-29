import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { z } from 'zod';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { upsertOrderMeta } from '@/lib/actions/orderMetaStore';
import { appendStatusTimeline } from '@/lib/utils/orderManagement';
import { logAppEvent } from '@/lib/utils/logger';
import {
  formatOfflinePaymentLabel,
  OfflinePaymentMode,
} from '@/lib/utils/offlineInvoice';

const offlineInvoiceItemSchema = z.object({
  productId: z.string().trim().min(1, 'productId is required'),
  quantity: z.number().int().min(1, 'Quantity must be at least 1'),
  unitPrice: z.number().positive('Unit price must be greater than 0').optional(),
});

const createOfflineInvoiceSchema = z.object({
  customerName: z.string().trim().max(120).optional().default('Walk-in Customer'),
  customerPhone: z.string().trim().max(30).optional().default('In-Store'),
  customerEmail: z
    .string()
    .trim()
    .email('Invalid email')
    .optional()
    .or(z.literal(''))
    .nullable(),
  customerAddress: z
    .string()
    .trim()
    .max(250)
    .optional()
    .default('In-Store Counter Sale, Dhayari, Pune'),
  paymentMode: z.enum(['cash', 'upi', 'card', 'credit']).default('cash'),
  discountAmount: z.number().min(0).optional().default(0),
  notes: z.string().trim().max(300).optional().default(''),
  items: z.array(offlineInvoiceItemSchema).min(1, 'Add at least one product to the invoice'),
});

async function restoreStockRollback(
  adminSupabase: ReturnType<typeof createAdminClient>,
  items: Array<{ product_id: string; quantity: number }>
) {
  for (const item of items) {
    const { error } = await adminSupabase.rpc('decrement_stock', {
      product_id: item.product_id,
      quantity: -item.quantity,
    });
    if (error) {
      const { data: prod } = await adminSupabase
        .from('products')
        .select('stock')
        .eq('id', item.product_id)
        .single();
      if (prod) {
        await adminSupabase
          .from('products')
          .update({ stock: Number(prod.stock || 0) + item.quantity })
          .eq('id', item.product_id);
      }
    }
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ ok: false, error: 'Admin access required.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = createOfflineInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues[0]?.message || 'Invalid invoice payload.',
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const adminSupabase = createAdminClient();

    // Merge duplicate productIds while preserving requested unitPrice override if provided
    const mergedByProduct = new Map<string, { quantity: number; unitPrice?: number }>();
    for (const item of payload.items) {
      const prev = mergedByProduct.get(item.productId);
      mergedByProduct.set(item.productId, {
        quantity: (prev?.quantity || 0) + item.quantity,
        unitPrice: item.unitPrice ?? prev?.unitPrice,
      });
    }

    const productIds = Array.from(mergedByProduct.keys());
    const { data: dbProducts, error: productsError } = await adminSupabase
      .from('products')
      .select('id, title, price, stock, sku, is_active')
      .in('id', productIds);

    if (productsError) {
      return NextResponse.json({ ok: false, error: productsError.message }, { status: 500 });
    }

    const productMap = new Map((dbProducts || []).map((p) => [p.id, p]));
    const missingProductIds: string[] = [];
    const stockIssues: Array<{
      productId: string;
      title: string;
      requested: number;
      available: number;
    }> = [];
    const verifiedItems: Array<{
      productId: string;
      title: string;
      quantity: number;
      unitPrice: number;
      availableStock: number;
    }> = [];

    for (const [productId, reqItem] of mergedByProduct.entries()) {
      const prod = productMap.get(productId);
      if (!prod) {
        missingProductIds.push(productId);
        continue;
      }
      const available = Math.max(0, Number(prod.stock || 0));
      if (available < reqItem.quantity) {
        stockIssues.push({
          productId,
          title: prod.title,
          requested: reqItem.quantity,
          available,
        });
        continue;
      }
      const unitPrice =
        reqItem.unitPrice && reqItem.unitPrice > 0
          ? Math.round(reqItem.unitPrice * 100) / 100
          : Number(prod.price || 0);
      verifiedItems.push({
        productId,
        title: prod.title,
        quantity: reqItem.quantity,
        unitPrice,
        availableStock: available,
      });
    }

    if (missingProductIds.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          code: 'PRODUCT_NOT_FOUND',
          missingProductIds,
          error:
            'One or more products do not exist in your catalog. Please add the product first before creating the invoice.',
        },
        { status: 400 }
      );
    }

    if (stockIssues.length > 0) {
      const first = stockIssues[0];
      return NextResponse.json(
        {
          ok: false,
          code: 'INSUFFICIENT_STOCK',
          stockIssues,
          error: `Insufficient stock for "${first.title}" (requested ${first.requested}, available ${first.available}).`,
        },
        { status: 409 }
      );
    }

    const subtotal =
      Math.round(
        verifiedItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0) * 100
      ) / 100;
    const safeDiscount = Math.min(
      Math.max(0, Math.round(payload.discountAmount * 100) / 100),
      Math.max(0, subtotal - 1)
    );
    const totalAmount = Math.max(1, Math.round((subtotal - safeDiscount) * 100) / 100);

    // 1. Create counter address row
    const { data: addressRow, error: addressError } = await adminSupabase
      .from('addresses')
      .insert({
        user_id: user.id,
        full_name: payload.customerName || 'Walk-in Customer',
        phone: payload.customerPhone || 'In-Store',
        address_line: payload.customerAddress || 'In-Store Counter Sale, Dhayari, Pune',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411041',
      })
      .select()
      .single();

    if (addressError || !addressRow) {
      return NextResponse.json(
        { ok: false, error: addressError?.message || 'Failed to save customer details.' },
        { status: 500 }
      );
    }

    // 2. Create delivered in-store order row
    const paymentStatus = payload.paymentMode === 'credit' ? 'cod' : 'paid';
    const { data: orderRow, error: orderError } = await adminSupabase
      .from('orders')
      .insert({
        user_id: user.id,
        status: 'delivered',
        payment_status: paymentStatus,
        total_amount: totalAmount,
        address_id: addressRow.id,
      })
      .select()
      .single();

    if (orderError || !orderRow) {
      await adminSupabase.from('addresses').delete().eq('id', addressRow.id);
      return NextResponse.json(
        { ok: false, error: orderError?.message || 'Failed to create invoice record.' },
        { status: 500 }
      );
    }

    // 3. Insert order_items
    const { error: itemsError } = await adminSupabase.from('order_items').insert(
      verifiedItems.map((item) => ({
        order_id: orderRow.id,
        product_id: item.productId,
        quantity: item.quantity,
        price: item.unitPrice,
      }))
    );

    if (itemsError) {
      await adminSupabase.from('orders').delete().eq('id', orderRow.id);
      await adminSupabase.from('addresses').delete().eq('id', addressRow.id);
      return NextResponse.json({ ok: false, error: itemsError.message }, { status: 500 });
    }

    // 4. Atomically deduct stock from products
    let batchHandled = false;
    if (verifiedItems.length > 1) {
      const { error: batchError } = await adminSupabase.rpc('place_order_stock_batch', {
        p_order_id: orderRow.id,
        p_items: verifiedItems.map((i) => ({
          product_id: i.productId,
          quantity: i.quantity,
        })),
      });

      if (!batchError) {
        batchHandled = true;
      } else {
        const msg = (batchError.message || '').toLowerCase();
        const missingRpc =
          batchError.code === '42883' ||
          batchError.code === 'PGRST202' ||
          msg.includes('could not find the function') ||
          msg.includes('does not exist');

        if (!missingRpc) {
          await adminSupabase.from('orders').delete().eq('id', orderRow.id);
          await adminSupabase.from('addresses').delete().eq('id', addressRow.id);
          return NextResponse.json(
            { ok: false, code: 'INSUFFICIENT_STOCK', error: batchError.message || 'Insufficient stock' },
            { status: 409 }
          );
        }
      }
    }

    if (!batchHandled) {
      const decremented: Array<{ product_id: string; quantity: number }> = [];
      for (const item of verifiedItems) {
        const { error: stockError } = await adminSupabase.rpc('decrement_stock', {
          product_id: item.productId,
          quantity: item.quantity,
        });

        if (stockError) {
          await restoreStockRollback(adminSupabase, decremented);
          await adminSupabase.from('orders').delete().eq('id', orderRow.id);
          await adminSupabase.from('addresses').delete().eq('id', addressRow.id);
          return NextResponse.json(
            { ok: false, code: 'INSUFFICIENT_STOCK', error: stockError.message || 'Insufficient stock' },
            { status: 409 }
          );
        }

        decremented.push({ product_id: item.productId, quantity: item.quantity });
      }
    }

    const paymentLabel = formatOfflinePaymentLabel(payload.paymentMode as OfflinePaymentMode);
    const adminNotes = [
      `In-Store POS Invoice`,
      `Payment: ${paymentLabel}`,
      safeDiscount > 0 ? `Discount: Rs. ${safeDiscount.toFixed(2)}` : null,
      payload.notes ? payload.notes : null,
    ]
      .filter(Boolean)
      .join(' • ');

    await upsertOrderMeta(orderRow.id, {
      customer_email: payload.customerEmail || null,
      admin_notes: adminNotes,
      status_history: appendStatusTimeline(
        appendStatusTimeline([], 'confirmed', user.email || user.id),
        'delivered',
        user.email || user.id,
        `In-Store Invoice (${paymentLabel})`
      ),
    });

    await logAppEvent({
      level: 'info',
      category: 'admin',
      event: 'admin.billing.invoice_created',
      userId: user.id,
      message: `Created in-store invoice INV-${orderRow.id.slice(0, 8).toUpperCase()} for ${payload.customerName || 'Walk-in Customer'} (₹${totalAmount})`,
      metadata: {
        actorEmail: user.email,
        orderId: orderRow.id,
        paymentMode: payload.paymentMode,
        itemCount: verifiedItems.length,
        subtotal,
        discountAmount: safeDiscount,
        totalAmount,
      },
    });

    revalidatePath('/admin/products');
    revalidatePath('/admin/orders');
    revalidatePath('/admin/billing');
    revalidatePath('/');
    revalidateTag('products', 'max');

    const invoiceNumber = `INV-${orderRow.id.slice(0, 8).toUpperCase()}`;
    const updatedStocks = Object.fromEntries(
      verifiedItems.map((i) => [i.productId, Math.max(0, i.availableStock - i.quantity)])
    );

    return NextResponse.json({
      ok: true,
      invoice: {
        invoiceNumber,
        orderId: orderRow.id,
        createdAt: orderRow.created_at,
        status: 'delivered',
        paymentStatus,
        paymentMode: payload.paymentMode,
        paymentLabel,
        customerName: addressRow.full_name,
        customerPhone: addressRow.phone,
        customerEmail: payload.customerEmail || null,
        customerAddress: addressRow.address_line,
        items: verifiedItems.map((item, idx) => ({
          index: idx + 1,
          productId: item.productId,
          title: item.title,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: Math.round(item.unitPrice * item.quantity * 100) / 100,
        })),
        subtotal,
        discountAmount: safeDiscount,
        totalAmount,
      },
      updatedStocks,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to create invoice.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
