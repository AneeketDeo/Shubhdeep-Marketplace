'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Order, OrderStatus, PaymentStatus } from '@/lib/types/database';
import { OrderStatusSelect } from '@/components/OrderStatusSelect';
import { DownloadInvoiceButton } from '@/components/DownloadInvoiceButton';
import {
  updateOrderFulfillmentDetails,
  updateOrderStatus,
} from '@/lib/actions/orders';
import {
  buildOrdersCsv,
  computeOrderDashboardKpis,
} from '@/lib/utils/orderManagement';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';
import {
  ChevronDown,
  ChevronUp,
  Search,
  Download,
  Truck,
  CheckCircle2,
  Clock,
  IndianRupee,
  XCircle,
  Save,
  Mail,
  Phone,
  MapPin,
} from 'lucide-react';

type AdminOrdersListProps = {
  orders: Order[];
};

const STATUS_TABS: Array<{ label: string; value: 'all' | OrderStatus }> = [
  { label: 'All Orders', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Shipped', value: 'shipped' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Cancelled', value: 'cancelled' },
];

export function AdminOrdersList({ orders: initialOrders }: AdminOrdersListProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();

  const [orders, setOrders] = useState<Order[]>(initialOrders);
  useEffect(() => {
    setOrders(initialOrders);
  }, [initialOrders]);
  const [filter, setFilter] = useState<'all' | OrderStatus>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Draft fulfillment form values keyed by orderId
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        courierPartner: string;
        trackingNumber: string;
        trackingUrl: string;
        estimatedDelivery: string;
        adminNotes: string;
        paymentStatus: PaymentStatus;
      }
    >
  >({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);

  const kpis = useMemo(() => computeOrderDashboardKpis(orders), [orders]);

  const ordersBridgeRef = useRef({
    orders,
    kpis,
    filter,
    paymentFilter,
    searchTerm,
    expandedId,
  });
  ordersBridgeRef.current = {
    orders,
    kpis,
    filter,
    paymentFilter,
    searchTerm,
    expandedId,
  };

  useEffect(() => {
    if (!harness) return;
    harness.registerAdminPageBridge({
      routeKey: 'orders',
      pageTitle: 'Orders Management',
      getSnapshot: () => {
        const s = ordersBridgeRef.current;
        return {
          totalOrders: s.orders.length,
          activeFilters: {
            status: s.filter,
            paymentStatus: s.paymentFilter,
            searchTerm: s.searchTerm,
          },
          expandedOrderId: s.expandedId,
          kpis: s.kpis,
          recentOrders: s.orders.slice(0, 8).map((o) => ({
            id: o.id,
            status: o.status,
            payment_status: o.payment_status,
            total_amount: o.total_amount,
            customer: o.address?.full_name || o.customer_email || null,
            tracking_number: o.tracking_number || null,
          })),
        };
      },
      applyFilters: (params) => {
        const applied: string[] = [];
        if (params.reset) {
          setFilter('all');
          setPaymentFilter('all');
          setSearchTerm('');
          return { applied: ['reset'], summary: 'Reset all order filters.' };
        }
        if (typeof params.status === 'string') {
          const v = params.status.trim().toLowerCase();
          if (['all', 'pending', 'shipped', 'delivered', 'cancelled'].includes(v)) {
            setFilter(v as 'all' | OrderStatus);
            applied.push(`status=${v}`);
          }
        }
        if (typeof params.paymentStatus === 'string') {
          const v = params.paymentStatus.trim().toLowerCase();
          if (['all', 'pending', 'paid', 'failed'].includes(v)) {
            setPaymentFilter(v as 'all' | PaymentStatus);
            applied.push(`paymentStatus=${v}`);
          }
        }
        if (typeof params.query === 'string') {
          setSearchTerm(params.query.trim());
          applied.push(`search="${params.query.trim()}"`);
        }
        return {
          applied,
          summary:
            applied.length > 0 ? `Applied ${applied.join(', ')}` : 'No matching order filters.',
        };
      },
      runAction: (action, params = {}) => {
        if (action === 'refresh') {
          router.refresh();
          return { ok: true, summary: 'Refreshed orders list.' };
        }
        const findOrder = () => {
          const tid = typeof params.targetId === 'string' ? params.targetId.trim().toLowerCase() : '';
          const q = typeof params.query === 'string' ? params.query.trim().toLowerCase() : '';
          return ordersBridgeRef.current.orders.find(
            (o) =>
              (tid && (o.id.toLowerCase() === tid || o.id.toLowerCase().startsWith(tid))) ||
              (q &&
                (o.id.toLowerCase().includes(q) ||
                  (o.address?.full_name || '').toLowerCase().includes(q) ||
                  (o.tracking_number || '').toLowerCase().includes(q)))
          );
        };
        if (action === 'expand_order') {
          const hit = findOrder();
          if (!hit) return { ok: false, summary: 'Order not found on current list.' };
          setExpandedId(hit.id);
          return { ok: true, summary: `Expanded order ${hit.id.slice(0, 8)}.`, data: { orderId: hit.id } };
        }
        if (action === 'fill_tracking_draft') {
          const hit = findOrder();
          if (!hit) return { ok: false, summary: 'Order not found for tracking draft.' };
          setExpandedId(hit.id);
          setDrafts((prev) => {
            const base = prev[hit.id] || {
              courierPartner: hit.courier_partner || '',
              trackingNumber: hit.tracking_number || '',
              trackingUrl: hit.tracking_url || '',
              estimatedDelivery: hit.estimated_delivery || '',
              adminNotes: hit.admin_notes || '',
              paymentStatus: hit.payment_status,
            };
            return {
              ...prev,
              [hit.id]: {
                ...base,
                ...(typeof params.courierPartner === 'string'
                  ? { courierPartner: params.courierPartner }
                  : {}),
                ...(typeof params.trackingNumber === 'string'
                  ? { trackingNumber: params.trackingNumber }
                  : {}),
                ...(typeof params.trackingUrl === 'string'
                  ? { trackingUrl: params.trackingUrl }
                  : {}),
                ...(typeof params.estimatedDelivery === 'string'
                  ? { estimatedDelivery: params.estimatedDelivery }
                  : {}),
                ...(typeof params.adminNotes === 'string'
                  ? { adminNotes: params.adminNotes }
                  : {}),
              },
            };
          });
          return {
            ok: true,
            summary: `Prepared tracking draft on order ${hit.id.slice(0, 8)} for review.`,
            data: { orderId: hit.id },
          };
        }
        return { ok: false, summary: `Unsupported orders action: ${action}` };
      },
    });
    return () => harness.registerAdminPageBridge(null);
  }, [harness, router]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((order) => {
      if (filter !== 'all' && order.status !== filter) return false;
      if (paymentFilter !== 'all' && order.payment_status !== paymentFilter) return false;

      if (!q) return true;
      const itemTitles = (order.order_items || [])
        .map((i) => i.product?.title || '')
        .join(' ');
      const haystack = [
        order.id,
        order.id.slice(0, 8),
        order.address?.full_name,
        order.address?.phone,
        order.address?.city,
        order.address?.pincode,
        order.customer_email,
        order.courier_partner,
        order.tracking_number,
        itemTitles,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [orders, filter, paymentFilter, searchTerm]);

  const getDraft = (order: Order) =>
    drafts[order.id] || {
      courierPartner: order.courier_partner || '',
      trackingNumber: order.tracking_number || '',
      trackingUrl: order.tracking_url || '',
      estimatedDelivery: order.estimated_delivery || '',
      adminNotes: order.admin_notes || '',
      paymentStatus: order.payment_status,
    };

  const updateDraftField = (
    order: Order,
    field: keyof ReturnType<typeof getDraft>,
    value: string
  ) => {
    const current = getDraft(order);
    setDrafts((prev) => ({
      ...prev,
      [order.id]: {
        ...current,
        [field]: value,
      },
    }));
  };

  const handleSaveFulfillment = async (order: Order) => {
    const draft = getDraft(order);
    setSavingOrderId(order.id);
    const res = await updateOrderFulfillmentDetails(order.id, {
      courierPartner: draft.courierPartner,
      trackingNumber: draft.trackingNumber,
      trackingUrl: draft.trackingUrl,
      estimatedDelivery: draft.estimatedDelivery,
      adminNotes: draft.adminNotes,
      paymentStatus: draft.paymentStatus,
    });
    setSavingOrderId(null);

    if (!res.success) {
      showToast(res.error || 'Failed to save fulfillment details', { type: 'error' });
      return;
    }

    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id
          ? {
              ...o,
              courier_partner: draft.courierPartner || null,
              tracking_number: draft.trackingNumber || null,
              tracking_url: draft.trackingUrl || null,
              estimated_delivery: draft.estimatedDelivery || null,
              admin_notes: draft.adminNotes || null,
              payment_status: draft.paymentStatus,
            }
          : o
      )
    );
    showToast('Tracking & fulfillment details saved', { type: 'success' });
    router.refresh();
  };

  const handleDispatchAndEmail = async (order: Order) => {
    const draft = getDraft(order);
    setSavingOrderId(order.id);
    const res = await updateOrderStatus(order.id, 'shipped', {
      courierPartner: draft.courierPartner,
      trackingNumber: draft.trackingNumber,
      trackingUrl: draft.trackingUrl,
      estimatedDelivery: draft.estimatedDelivery,
      adminNotes: draft.adminNotes,
      paymentStatus: draft.paymentStatus,
    });
    setSavingOrderId(null);

    if (!res.success) {
      showToast(res.error || 'Failed to mark order as shipped', { type: 'error' });
      return;
    }

    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id
          ? {
              ...o,
              status: 'shipped',
              courier_partner: draft.courierPartner || null,
              tracking_number: draft.trackingNumber || null,
              tracking_url: draft.trackingUrl || null,
              estimated_delivery: draft.estimatedDelivery || null,
              payment_status: draft.paymentStatus,
            }
          : o
      )
    );
    showToast(
      res.emailSent
        ? 'Order marked Shipped & tracking email sent!'
        : 'Order marked Shipped!',
      { type: 'success' }
    );
    router.refresh();
  };

  const handleExportCsv = () => {
    const csv = buildOrdersCsv(filteredOrders);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shubhdeep-orders-${filter}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredOrders.length} order(s) to CSV`, { type: 'info' });
  };

  return (
    <div className="space-y-6">
      {/* Order Management KPI Cards */}
      <section aria-label="Order KPIs" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Pending &amp; In Transit
            </span>
            <Clock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-gray-900 tabular-nums">
            {kpis.pendingCount + kpis.shippedCount}
          </p>
          <p className="text-xs text-gray-600">
            <strong className="text-amber-800">{kpis.pendingCount} pending dispatch</strong> &middot;{' '}
            {kpis.shippedCount} shipped
          </p>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Delivered Orders
            </span>
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-emerald-700 tabular-nums">
            {kpis.deliveredCount}
          </p>
          <p className="text-xs text-gray-600">
            Out of {kpis.totalOrders} total order{kpis.totalOrders === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Active Order Revenue
            </span>
            <IndianRupee className="h-5 w-5 text-indigo-700" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-indigo-950 tabular-nums">
            ₹{Math.round(kpis.activeRevenue).toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-gray-600 tabular-nums">
            Paid ₹{Math.round(kpis.paidRevenue).toLocaleString('en-IN')} &middot; COD ₹
            {Math.round(kpis.codRevenue).toLocaleString('en-IN')} (Avg ₹
            {kpis.avgOrderValue.toFixed(0)})
          </p>
        </div>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Cancelled Orders
            </span>
            <XCircle className="h-5 w-5 text-red-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-red-700 tabular-nums">
            {kpis.cancelledCount}
          </p>
          <p className="text-xs text-gray-600">
            Inventory automatically restored on cancel
          </p>
        </div>
      </section>

      {/* Search, Payment Filter & Export Toolbar */}
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Search orders"
              placeholder="Search order ID, customer name, phone, city, tracking ID, item..."
              className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            aria-label="Filter by payment method"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentStatus)}
            className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900"
          >
            <option value="all">All Payments</option>
            <option value="paid">Paid Online</option>
            <option value="cod">Cash on Delivery</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredOrders.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs sm:text-sm font-semibold transition disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {STATUS_TABS.map((tab) => {
            const count =
              tab.value === 'all'
                ? orders.length
                : orders.filter((o) => o.status === tab.value).length;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setFilter(tab.value)}
                className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition ${
                  filter === tab.value
                    ? 'bg-indigo-900 text-white border-indigo-900'
                    : 'bg-white text-gray-800 border-gray-200 hover:border-indigo-300'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px]">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Order ID
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Customer &amp; Contact
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Items
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Amount
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Status (Emails User)
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Payment
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Date
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-gray-600">
                    No orders match your current filters.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const isExpanded = expandedId === order.id;
                  const draft = getDraft(order);
                  const isSaving = savingOrderId === order.id;

                  return (
                    <tr key={order.id} className="align-top">
                      <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-gray-900">
                        #{order.id.slice(0, 8)}
                        {order.tracking_number && (
                          <div className="text-[11px] font-mono text-indigo-700 mt-0.5">
                            TRK: {order.tracking_number}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : order.id)}
                          className="mt-1 flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline"
                        >
                          {isExpanded ? (
                            <>
                              Hide Management <ChevronUp className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            <>
                              Manage &amp; Track <ChevronDown className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                      </td>
                      <td className="px-5 py-4 text-sm text-gray-900">
                        <div className="font-medium">{order.address?.full_name || 'N/A'}</div>
                        {order.address?.phone && (
                          <div className="text-xs text-gray-600 flex items-center gap-1 mt-0.5">
                            <Phone className="h-3 w-3 text-gray-400" />
                            {order.address.phone}
                          </div>
                        )}
                        {order.customer_email && (
                          <div className="text-xs text-indigo-700 flex items-center gap-1 mt-0.5">
                            <Mail className="h-3 w-3" />
                            {order.customer_email}
                          </div>
                        )}
                        {order.cancellation_comment && (
                          <div className="mt-2 text-xs text-red-800 bg-red-50 border border-red-100 px-2.5 py-1.5 rounded-lg max-w-xs">
                            <strong>Cancel Note:</strong> {order.cancellation_comment}
                          </div>
                        )}
                        {isExpanded && (
                          <div className="mt-3 space-y-3 bg-gray-50 border border-gray-200 p-3.5 rounded-xl max-w-sm">
                            {order.address && (
                              <div className="text-xs text-gray-700 flex items-start gap-1.5">
                                <MapPin className="h-3.5 w-3.5 text-indigo-700 shrink-0 mt-0.5" />
                                <span>
                                  {order.address.address_line}, {order.address.city},{' '}
                                  {order.address.state} - {order.address.pincode}
                                </span>
                              </div>
                            )}

                            {/* Tracking & Fulfillment Editor */}
                            <div className="pt-2 border-t border-gray-200 space-y-2">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1">
                                <Truck className="h-3.5 w-3.5" />
                                Dispatch, Tracking &amp; Notes
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={draft.courierPartner}
                                  onChange={(e) =>
                                    updateDraftField(order, 'courierPartner', e.target.value)
                                  }
                                  placeholder="Courier (e.g. Delhivery)"
                                  className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white text-gray-900"
                                />
                                <input
                                  type="text"
                                  value={draft.trackingNumber}
                                  onChange={(e) =>
                                    updateDraftField(order, 'trackingNumber', e.target.value)
                                  }
                                  placeholder="Tracking ID / AWB"
                                  className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white text-gray-900"
                                />
                              </div>
                              <input
                                type="url"
                                value={draft.trackingUrl}
                                onChange={(e) =>
                                  updateDraftField(order, 'trackingUrl', e.target.value)
                                }
                                placeholder="Tracking Link (https://...)"
                                className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white text-gray-900"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={draft.estimatedDelivery}
                                  onChange={(e) =>
                                    updateDraftField(order, 'estimatedDelivery', e.target.value)
                                  }
                                  placeholder="ETA (e.g. 2-3 Days)"
                                  className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white text-gray-900"
                                />
                                <select
                                  aria-label="Update payment status"
                                  value={draft.paymentStatus}
                                  onChange={(e) =>
                                    updateDraftField(
                                      order,
                                      'paymentStatus',
                                      e.target.value as PaymentStatus
                                    )
                                  }
                                  className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white text-gray-900"
                                >
                                  <option value="cod">COD</option>
                                  <option value="paid">Paid</option>
                                </select>
                              </div>
                              <textarea
                                rows={2}
                                value={draft.adminNotes}
                                onChange={(e) =>
                                  updateDraftField(order, 'adminNotes', e.target.value)
                                }
                                placeholder="Internal admin notes (not emailed)"
                                className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white text-gray-900"
                              />
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleSaveFulfillment(order)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 text-xs font-semibold text-gray-800"
                                >
                                  <Save className="h-3 w-3" />
                                  Save Details
                                </button>
                                {order.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleDispatchAndEmail(order)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-900 hover:bg-indigo-800 text-white text-xs font-semibold"
                                  >
                                    <Truck className="h-3 w-3" />
                                    Ship &amp; Email Tracking
                                  </button>
                                )}
                              </div>
                            </div>

                            {order.status_history && order.status_history.length > 0 && (
                              <div className="pt-2 border-t border-gray-200 space-y-1">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                  Timeline
                                </p>
                                {order.status_history.map((entry, idx) => (
                                  <p key={idx} className="text-[11px] text-gray-700">
                                    <strong className="uppercase">{entry.status}</strong> &middot;{' '}
                                    {new Date(entry.at).toLocaleString('en-IN')}
                                    {entry.comment ? ` ("${entry.comment}")` : ''}
                                  </p>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-sm text-gray-900">
                        <div>{order.order_items?.length || 0} item(s)</div>
                        {isExpanded && order.order_items && (
                          <ul className="mt-2 space-y-1 text-xs text-gray-700 bg-gray-50 p-2.5 rounded-lg border border-gray-200 max-w-xs">
                            {order.order_items.map((item) => (
                              <li key={item.id}>
                                {item.product?.title || item.product_id.slice(0, 8)} &times;{' '}
                                {item.quantity} (₹{item.price.toFixed(2)})
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-gray-900 tabular-nums">
                        ₹{order.total_amount.toFixed(2)}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <OrderStatusSelect
                          orderId={order.id}
                          currentStatus={order.status}
                          customerName={order.address?.full_name}
                          onStatusUpdated={(nextStatus, comment) => {
                            setOrders((prev) =>
                              prev.map((o) =>
                                o.id === order.id
                                  ? {
                                      ...o,
                                      status: nextStatus,
                                      ...(comment ? { cancellation_comment: comment } : {}),
                                    }
                                  : o
                              )
                            );
                          }}
                        />
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                            order.payment_status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {order.payment_status.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-gray-600">
                        {new Date(order.created_at).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <DownloadInvoiceButton order={order} compact />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
