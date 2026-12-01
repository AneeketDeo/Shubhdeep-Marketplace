'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertAdmin, getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { Order, OrderStatus, Address } from '@/lib/types/database';
import { verifyRazorpaySignature } from '@/lib/utils/razorpay';
import { calculatePlanBillingTotal } from '@/lib/utils/billing';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { calculateShippingCost } from '@/lib/utils/shipping';

export async function getUserPriorOrderCount(
  userId: string,
  clientOverride?: ReturnType<typeof createAdminClient>
): Promise<number> {
  if (!userId) return 0;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return 0;
  }

  try {
    const adminSupabase = clientOverride || createAdminClient();
    const ordersQuery = adminSupabase.from('orders') as unknown as {
      select?: (
        cols: string,
        opts: { count: 'exact'; head: boolean }
      ) => {
        eq: (col: string, val: string) => {
          neq: (col: string, val: string) => Promise<{ count: number | null; error: unknown }>;
        };
      };
    };

    if (typeof ordersQuery?.select !== 'function') {
      return 0;
    }

    const { count, error } = await ordersQuery
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .neq('status', 'cancelled');

    if (error) return 0;
    return Math.max(0, Number(count || 0));
  } catch {
    return 0;
  }
}

async function restoreOrderStock(
  adminSupabase: ReturnType<typeof createAdminClient>,
  items: Array<{ product_id: string; quantity: number }>
) {
  for (const item of items) {
    const { error } = await adminSupabase.rpc('decrement_stock', {
      product_id: item.product_id,
      quantity: -item.quantity,
    });

    if (error) {
      // Fallback if decrement_stock RPC rejects negative quantities
      const { data: prod } = await adminSupabase
        .from('products')
        .select('stock')
        .eq('id', item.product_id)
        .single();
      if (prod) {
        await adminSupabase
          .from('products')
          .update({ stock: prod.stock + item.quantity })
          .eq('id', item.product_id);
      }
    }
  }
}

export async function createOrder(data: {
  userId?: string;
  items: Array<{ productId: string; quantity: number; price?: number }>;
  address: Omit<Address, 'id' | 'user_id'>;
  paymentMethod: 'razorpay' | 'cod';
  promoCode?: string | null;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
}): Promise<{ orderId: string; error?: string }> {
  const supabase = await createClient();
  const adminSupabase = createAdminClient();

  try {
    if (!data.items || data.items.length === 0) {
      return { orderId: '', error: 'Order must contain at least one item' };
    }

    for (const item of data.items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        return { orderId: '', error: 'Invalid item quantity' };
      }
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { orderId: '', error: 'Please sign in to place an order' };
    }

    const effectiveUserId = user.id;

    // Verify payment if Razorpay was used
    if (data.paymentMethod === 'razorpay') {
      const { data: settingRow } = await adminSupabase
        .from('settings')
        .select('value')
        .eq('key', 'razorpay_enabled')
        .maybeSingle();

      let razorpayEnabled = true;
      if (settingRow?.value !== undefined) {
        if (typeof settingRow.value === 'string') {
          try {
            razorpayEnabled = !!JSON.parse(settingRow.value).enabled;
          } catch {
            razorpayEnabled = String(settingRow.value) === 'true';
          }
        } else if (typeof settingRow.value === 'object' && settingRow.value !== null) {
          razorpayEnabled = !!(settingRow.value as { enabled?: boolean }).enabled;
        }
      }

      if (!razorpayEnabled) {
        return { orderId: '', error: 'Razorpay payment is currently disabled' };
      }

      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (!keySecret) {
        return { orderId: '', error: 'Razorpay is not configured on the server' };
      }

      if (!data.razorpayOrderId || !data.razorpayPaymentId || !data.razorpaySignature) {
        return { orderId: '', error: 'Missing Razorpay payment verification details' };
      }

      const isValid = verifyRazorpaySignature(
        data.razorpayOrderId,
        data.razorpayPaymentId,
        data.razorpaySignature,
        keySecret
      );

      if (!isValid) {
        return { orderId: '', error: 'Invalid Razorpay payment signature' };
      }
    }

    // Merge duplicate productIds and fetch authoritative prices & stock from DB
    const quantityByProduct = new Map<string, number>();
    for (const item of data.items) {
      quantityByProduct.set(
        item.productId,
        (quantityByProduct.get(item.productId) || 0) + item.quantity
      );
    }

    const productIds = Array.from(quantityByProduct.keys());
    const { data: dbProducts, error: productsError } = await adminSupabase
      .from('products')
      .select('id, title, price, stock')
      .in('id', productIds);

    if (productsError) {
      return { orderId: '', error: productsError.message };
    }

    const productMap = new Map((dbProducts || []).map((p) => [p.id, p]));
    const verifiedItems: Array<{ productId: string; quantity: number; price: number }> = [];

    for (const [productId, quantity] of quantityByProduct.entries()) {
      const product = productMap.get(productId);
      if (!product) {
        return { orderId: '', error: 'One or more products in your cart no longer exist' };
      }
      if (product.stock < quantity) {
        return {
          orderId: '',
          error: `Insufficient stock for "${product.title}" (available: ${product.stock})`,
        };
      }
      verifiedItems.push({
        productId,
        quantity,
        price: Number(product.price),
      });
    }

    // Create address
    const { data: addressData, error: addressError } = await adminSupabase
      .from('addresses')
      .insert({
        user_id: effectiveUserId,
        ...data.address,
      })
      .select()
      .single();

    if (addressError) {
      return { orderId: '', error: addressError.message };
    }

    const rawSubtotal = verifiedItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );
    const promoSummary = calculatePlanBillingTotal(rawSubtotal, data.promoCode);
    const safeDiscount = Math.min(Math.max(0, rawSubtotal - 1), promoSummary.discountAmount);
    const discountedSubtotal = Math.max(0, Math.round((rawSubtotal - safeDiscount) * 100) / 100);
    const priorOrderCount = await getUserPriorOrderCount(effectiveUserId, adminSupabase);
    const { shippingFee, isFirstOrderFree, isAboveFreeThreshold } = calculateShippingCost(
      priorOrderCount,
      discountedSubtotal
    );
    const totalAmount = Math.max(
      1,
      Math.round((discountedSubtotal + shippingFee) * 100) / 100
    );

    const { data: orderData, error: orderError } = await adminSupabase
      .from('orders')
      .insert({
        user_id: effectiveUserId,
        status: 'pending',
        payment_status: data.paymentMethod === 'razorpay' ? 'paid' : 'cod',
        total_amount: totalAmount,
        address_id: addressData.id,
      })
      .select()
      .single();

    if (orderError) {
      await adminSupabase.from('addresses').delete().eq('id', addressData.id);
      return { orderId: '', error: orderError.message };
    }

    const orderItems = verifiedItems.map((item) => ({
      order_id: orderData.id,
      product_id: item.productId,
      quantity: item.quantity,
      price: item.price,
    }));

    const { error: itemsError } = await adminSupabase
      .from('order_items')
      .insert(orderItems);

    if (itemsError) {
      await adminSupabase.from('orders').delete().eq('id', orderData.id);
      await adminSupabase.from('addresses').delete().eq('id', addressData.id);
      return { orderId: '', error: itemsError.message };
    }

    const decremented: Array<{ product_id: string; quantity: number }> = [];
    for (const item of verifiedItems) {
      const { error: stockError } = await adminSupabase.rpc('decrement_stock', {
        product_id: item.productId,
        quantity: item.quantity,
      });

      if (stockError) {
        await restoreOrderStock(adminSupabase, decremented);
        await adminSupabase.from('orders').delete().eq('id', orderData.id);
        await adminSupabase.from('addresses').delete().eq('id', addressData.id);
        return { orderId: '', error: stockError.message || 'Insufficient stock' };
      }

      decremented.push({ product_id: item.productId, quantity: item.quantity });
    }

    revalidatePath('/orders');
    revalidatePath(`/orders/${orderData.id}`);
    revalidatePath('/admin/orders');
    revalidatePath('/admin/products');
    revalidatePath('/');
    revalidatePath('/category/all');

    await logAppEvent({
      level: 'info',
      category: 'order',
      event: 'order.created',
      message: `Order ${orderData.id.slice(0, 8)} placed (${data.paymentMethod}) for Rs. ${totalAmount}`,
      requestId: createRequestId(),
      userId: effectiveUserId,
      actorEmail: user.email,
      metadata: {
        orderId: orderData.id,
        paymentMethod: data.paymentMethod,
        totalAmount,
        shippingFee,
        isFirstOrderFree,
        isAboveFreeThreshold,
        itemCount: verifiedItems.length,
        promoCode: data.promoCode || null,
      },
    });

    return { orderId: orderData.id };
  } catch (error: any) {
    await logAppEvent({
      level: 'error',
      category: 'order',
      event: 'order.create_exception',
      message: error?.message || 'Unexpected error creating order',
      requestId: createRequestId(),
    });
    return { orderId: '', error: error.message };
  }
}

export async function getUserOrders(userId: string): Promise<Order[]> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return [];
  }

  const currentUser = await getCurrentUser();
  if (!currentUser || (currentUser.id !== userId && !(await isAdminEmail(currentUser.email)))) {
    return [];
  }

  const client = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createAdminClient()
    : await createClient();

  const { data, error } = await client
    .from('orders')
    .select('*, address:addresses(*), order_items:order_items(*, product:products(*))')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching orders:', error);
    return [];
  }

  return data || [];
}

export async function getOrderById(
  orderId: string,
  userId?: string
): Promise<Order | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return null;
  }

  const useAdmin = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const client = useAdmin ? createAdminClient() : await createClient();

  let query = client
    .from('orders')
    .select('*, address:addresses(*), order_items:order_items(*, product:products(*))')
    .eq('id', orderId);

  if (userId) {
    query = query.eq('user_id', userId);
  }

  // Run user lookup and order query in parallel to cut latency in half
  const [currentUser, { data, error }] = await Promise.all([
    getCurrentUser(),
    query.single(),
  ]);

  if (error || !data) {
    if (error) console.error('Error fetching order:', error);
    return null;
  }

  // Enforce ownership check when reading via admin client
  const isOwner = currentUser && data.user_id === currentUser.id;
  const isAdmin = currentUser && (await isAdminEmail(currentUser.email));
  const isGuestOrder = typeof data.user_id === 'string' && data.user_id.startsWith('guest-');

  if (userId && data.user_id !== userId) {
    return null;
  }

  if (!isOwner && !isAdmin && !isGuestOrder) {
    return null;
  }

  return data;
}

export async function getAllOrders(): Promise<Order[]> {
  await assertAdmin();
  const adminSupabase = createAdminClient();
  const { data, error } = await adminSupabase
    .from('orders')
    .select('*, address:addresses(*), order_items:order_items(*, product:products(*))')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching orders:', error);
    return [];
  }

  return data || [];
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const { data: existingOrder, error: fetchError } = await adminSupabase
    .from('orders')
    .select('id, status, order_items(product_id, quantity)')
    .eq('id', orderId)
    .single();

  if (fetchError || !existingOrder) {
    return { success: false, error: fetchError?.message || 'Order not found' };
  }

  if (existingOrder.status === 'cancelled' && status !== 'cancelled') {
    return { success: false, error: 'Cannot reactivate a cancelled order' };
  }

  const { error } = await adminSupabase
    .from('orders')
    .update({ status })
    .eq('id', orderId);

  if (error) {
    if (error.message?.includes('orders_status_check')) {
      return {
        success: false,
        error:
          "Database constraint 'orders_status_check' does not allow 'cancelled' yet. Run supabase/migration.sql in your Supabase SQL Editor.",
      };
    }
    return { success: false, error: error.message };
  }

  if (status === 'cancelled' && existingOrder.status !== 'cancelled') {
    await restoreOrderStock(
      adminSupabase,
      (existingOrder.order_items || []) as Array<{ product_id: string; quantity: number }>
    );
  }

  revalidatePath('/admin/orders');
  revalidatePath('/admin/products');
  revalidatePath('/orders');
  revalidatePath(`/orders/${orderId}`);
  revalidatePath('/');
  revalidatePath('/category/all');

  return { success: true };
}

export async function cancelOrder(
  orderId: string
): Promise<{ success: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: 'Please sign in to cancel an order' };
  }

  const adminSupabase = createAdminClient();
  const { data: order, error: fetchError } = await adminSupabase
    .from('orders')
    .select('id, user_id, status, order_items(product_id, quantity)')
    .eq('id', orderId)
    .single();

  if (fetchError || !order) {
    return { success: false, error: 'Order not found' };
  }

  const isAdmin = await isAdminEmail(user.email);
  if (order.user_id !== user.id && !isAdmin) {
    return { success: false, error: 'Unauthorized to cancel this order' };
  }

  if (order.status !== 'pending') {
    return {
      success: false,
      error: `Only pending orders can be cancelled (current status: ${order.status})`,
    };
  }

  const { error: updateError } = await adminSupabase
    .from('orders')
    .update({ status: 'cancelled' })
    .eq('id', orderId);

  if (updateError) {
    if (updateError.message?.includes('orders_status_check')) {
      return {
        success: false,
        error:
          "Database constraint 'orders_status_check' does not allow 'cancelled' yet. Run supabase/migration.sql in your Supabase SQL Editor.",
      };
    }
    return { success: false, error: updateError.message };
  }

  await restoreOrderStock(
    adminSupabase,
    (order.order_items || []) as Array<{ product_id: string; quantity: number }>
  );

  revalidatePath('/orders');
  revalidatePath(`/orders/${orderId}`);
  revalidatePath('/admin/orders');
  revalidatePath('/admin/products');
  revalidatePath('/');
  revalidatePath('/category/all');

  return { success: true };
}

export async function markOrderPaid(
  orderId: string,
  payment: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
): Promise<{ success: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: 'Please sign in to complete online payment' };
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keySecret) {
    return { success: false, error: 'Razorpay is not configured on the server' };
  }

  const adminSupabase = createAdminClient();
  const { data: settingRow } = await adminSupabase
    .from('settings')
    .select('value')
    .eq('key', 'razorpay_enabled')
    .maybeSingle();

  let razorpayEnabled = true;
  if (settingRow?.value !== undefined) {
    if (typeof settingRow.value === 'string') {
      try {
        razorpayEnabled = !!JSON.parse(settingRow.value).enabled;
      } catch {
        razorpayEnabled = String(settingRow.value) === 'true';
      }
    } else if (typeof settingRow.value === 'object' && settingRow.value !== null) {
      razorpayEnabled = !!(settingRow.value as { enabled?: boolean }).enabled;
    }
  }

  if (!razorpayEnabled) {
    return { success: false, error: 'Online payment is currently disabled' };
  }

  const { data: order, error: fetchError } = await adminSupabase
    .from('orders')
    .select('id, user_id, status, payment_status')
    .eq('id', orderId)
    .single();

  if (fetchError || !order) {
    return { success: false, error: 'Order not found' };
  }

  const isAdmin = await isAdminEmail(user.email);
  if (order.user_id !== user.id && !isAdmin) {
    return { success: false, error: 'Unauthorized to pay for this order' };
  }

  if (order.status === 'cancelled') {
    return { success: false, error: 'Cannot pay for a cancelled order' };
  }

  if (order.payment_status === 'paid') {
    return { success: true };
  }

  const isValid = verifyRazorpaySignature(
    payment.razorpayOrderId,
    payment.razorpayPaymentId,
    payment.razorpaySignature,
    keySecret
  );

  if (!isValid) {
    return { success: false, error: 'Invalid Razorpay payment signature' };
  }

  const { error: updateError } = await adminSupabase
    .from('orders')
    .update({ payment_status: 'paid' })
    .eq('id', orderId);

  if (updateError) {
    return { success: false, error: updateError.message };
  }

  revalidatePath('/orders');
  revalidatePath(`/orders/${orderId}`);
  revalidatePath('/success');
  revalidatePath('/admin/orders');

  return { success: true };
}
