import { Order, OrderStatus, OrderTimelineEntry } from '@/lib/types/database';

export type OrderManagementMeta = {
  customer_email?: string | null;
  cancellation_comment?: string | null;
  cancelled_by?: 'admin' | 'customer' | null;
  cancelled_at?: string | null;
  courier_partner?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  estimated_delivery?: string | null;
  admin_notes?: string | null;
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  status_history?: OrderTimelineEntry[];
};

export function sanitizeShortText(value?: string | null, maxLen = 120): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  return trimmed || null;
}

export function sanitizeTrackingUrl(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeCancellationComment(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 500);
  return trimmed || null;
}

export function sanitizeOrderMeta(
  raw?: Partial<OrderManagementMeta> | null
): OrderManagementMeta | null {
  if (!raw || typeof raw !== 'object') return null;

  const history = Array.isArray(raw.status_history)
    ? raw.status_history
        .filter(
          (entry): entry is OrderTimelineEntry =>
            Boolean(entry && typeof entry.status === 'string' && typeof entry.at === 'string')
        )
        .slice(-20)
    : undefined;

  const cleaned: OrderManagementMeta = {
    ...(raw.customer_email ? { customer_email: sanitizeShortText(raw.customer_email, 160) } : {}),
    ...(raw.cancellation_comment
      ? { cancellation_comment: sanitizeCancellationComment(raw.cancellation_comment) }
      : {}),
    ...(raw.cancelled_by === 'admin' || raw.cancelled_by === 'customer'
      ? { cancelled_by: raw.cancelled_by }
      : {}),
    ...(raw.cancelled_at ? { cancelled_at: sanitizeShortText(raw.cancelled_at, 64) } : {}),
    ...(raw.courier_partner ? { courier_partner: sanitizeShortText(raw.courier_partner, 80) } : {}),
    ...(raw.tracking_number ? { tracking_number: sanitizeShortText(raw.tracking_number, 80) } : {}),
    ...(raw.tracking_url ? { tracking_url: sanitizeTrackingUrl(raw.tracking_url) } : {}),
    ...(raw.estimated_delivery
      ? { estimated_delivery: sanitizeShortText(raw.estimated_delivery, 80) }
      : {}),
    ...(raw.admin_notes ? { admin_notes: sanitizeCancellationComment(raw.admin_notes) } : {}),
    ...(raw.razorpay_order_id
      ? { razorpay_order_id: sanitizeShortText(raw.razorpay_order_id, 80) }
      : {}),
    ...(raw.razorpay_payment_id
      ? { razorpay_payment_id: sanitizeShortText(raw.razorpay_payment_id, 80) }
      : {}),
    ...(history && history.length > 0 ? { status_history: history } : {}),
  };

  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

export type OrderDashboardKpis = {
  totalOrders: number;
  pendingCount: number;
  shippedCount: number;
  deliveredCount: number;
  cancelledCount: number;
  activeRevenue: number;
  paidRevenue: number;
  codRevenue: number;
  avgOrderValue: number;
};

export function computeOrderDashboardKpis(orders: Order[]): OrderDashboardKpis {
  let pendingCount = 0;
  let shippedCount = 0;
  let deliveredCount = 0;
  let cancelledCount = 0;
  let activeRevenue = 0;
  let paidRevenue = 0;
  let codRevenue = 0;

  for (const order of orders) {
    const amount = Number(order.total_amount || 0);
    if (order.status === 'pending') pendingCount++;
    else if (order.status === 'shipped') shippedCount++;
    else if (order.status === 'delivered') deliveredCount++;
    else if (order.status === 'cancelled') cancelledCount++;

    if (order.status !== 'cancelled') {
      activeRevenue += amount;
      if (order.payment_status === 'paid') paidRevenue += amount;
      else codRevenue += amount;
    }
  }

  const nonCancelledCount = orders.length - cancelledCount;

  return {
    totalOrders: orders.length,
    pendingCount,
    shippedCount,
    deliveredCount,
    cancelledCount,
    activeRevenue: Math.round(activeRevenue * 100) / 100,
    paidRevenue: Math.round(paidRevenue * 100) / 100,
    codRevenue: Math.round(codRevenue * 100) / 100,
    avgOrderValue:
      nonCancelledCount > 0
        ? Math.round((activeRevenue / nonCancelledCount) * 100) / 100
        : 0,
  };
}

function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  // Guard CSV formula injection in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildOrdersCsv(orders: Order[]): string {
  const headers = [
    'Order ID',
    'Created At',
    'Status',
    'Payment Status',
    'Total Amount (INR)',
    'Customer Name',
    'Phone',
    'Customer Email',
    'City',
    'State',
    'Pincode',
    'Items Count',
    'Courier Partner',
    'Tracking Number',
    'Cancellation Comment',
  ];

  const rows = orders.map((order) => [
    order.id,
    order.created_at,
    order.status.toUpperCase(),
    order.payment_status.toUpperCase(),
    Number(order.total_amount || 0).toFixed(2),
    order.address?.full_name || '',
    order.address?.phone || '',
    order.customer_email || '',
    order.address?.city || '',
    order.address?.state || '',
    order.address?.pincode || '',
    order.order_items?.length || 0,
    order.courier_partner || '',
    order.tracking_number || '',
    order.cancellation_comment || '',
  ]);

  return [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\n');
}

export function appendStatusTimeline(
  existing: OrderTimelineEntry[] | undefined,
  status: OrderStatus | 'confirmed',
  actor?: string,
  comment?: string | null
): OrderTimelineEntry[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  list.push({
    status,
    at: new Date().toISOString(),
    ...(actor ? { actor } : {}),
    ...(comment ? { comment } : {}),
  });
  return list.slice(-20);
}
