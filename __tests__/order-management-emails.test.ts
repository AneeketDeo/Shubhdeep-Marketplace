import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildOrderNotificationEmail } from '@/lib/utils/orderEmails';
import {
  buildOrdersCsv,
  computeOrderDashboardKpis,
  sanitizeTrackingUrl,
} from '@/lib/utils/orderManagement';
import { Order } from '@/lib/types/database';

const {
  mockRevalidatePath,
  mockServerGetUser,
  mockGetCurrentUser,
  mockIsAdminEmail,
  mockAdminFrom,
  mockAdminRpc,
  mockGetUserById,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockServerGetUser: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockIsAdminEmail: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockAdminRpc: vi.fn(),
  mockGetUserById: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: vi.fn(),
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: mockGetCurrentUser,
  isAdminEmail: mockIsAdminEmail,
  assertAdmin: vi.fn(async () => {
    const u = await mockGetCurrentUser();
    if (!u || !(await mockIsAdminEmail(u.email))) {
      throw new Error('Unauthorized: Admin access required');
    }
    return u;
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockServerGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
    rpc: mockAdminRpc,
    auth: {
      admin: {
        getUserById: mockGetUserById,
      },
    },
  })),
}));

import { createOrder, updateOrderStatus } from '@/lib/actions/orders';

describe('Order Management, Lifecycle Emails & Admin Cancellation Comments', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.RESEND_API_KEY = 're_test_key_12345';
    process.env.CONTACT_FROM_EMAIL = 'Shubhdeep <orders@shubhdeep.test>';
    mockIsAdminEmail.mockResolvedValue(false);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('builds safe HTML and text emails for confirmed, shipped, delivered, and cancelled with admin comment', () => {
    const shipped = buildOrderNotificationEmail({
      event: 'shipped',
      orderId: 'ord-12345678',
      customerName: 'Ananya',
      totalAmount: 450,
      paymentMethodLabel: 'Paid Online',
      courierPartner: 'Delhivery',
      trackingNumber: 'AWB998877',
      trackingUrl: 'https://track.example.com/AWB998877',
      estimatedDelivery: 'Tomorrow 6 PM',
      items: [{ title: 'Classmate A4 Notebook', quantity: 2, price: 225 }],
    });
    expect(shipped.subject).toContain('Order Shipped (#ORD-1234)');
    expect(shipped.text).toContain('AWB998877');
    expect(shipped.html).toContain('Delhivery');

    const cancelledWithComment = buildOrderNotificationEmail({
      event: 'cancelled',
      orderId: 'ord-87654321',
      customerName: 'Rohan <script>',
      totalAmount: 300,
      cancellationComment: 'Requested edition out of stock; full refund initiated.',
    });
    expect(cancelledWithComment.subject).toContain('Order Cancelled (#ORD-8765)');
    expect(cancelledWithComment.text).toContain(
      'Requested edition out of stock; full refund initiated.'
    );
    expect(cancelledWithComment.html).toContain('Note from Store Admin');
    expect(cancelledWithComment.html).not.toContain('<script>');
  });

  it('sends confirmation email on createOrder and sends shipped, delivered & cancelled (with comment) emails on admin updates', async () => {
    const sentPayloads: Array<{ to: string[]; subject: string; text: string }> = [];
    global.fetch = vi.fn(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || '{}'));
      sentPayloads.push(parsed);
      return new Response(JSON.stringify({ id: 'email-1' }), { status: 200 });
    }) as unknown as typeof fetch;

    const settingsStore: Record<string, unknown> = {};
    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'buyer@example.com' } },
    });
    mockGetCurrentUser.mockResolvedValue({
      id: 'admin-1',
      email: 'admin@shubhdeep.com',
    });
    mockIsAdminEmail.mockResolvedValue(true);
    mockGetUserById.mockResolvedValue({
      data: { user: { email: 'buyer@example.com' } },
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: 'p1', title: 'Gel Pen Set', price: 150, stock: 20 }],
              error: null,
            }),
          }),
        };
      }
      if (table === 'addresses') {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'addr-1' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'orders') {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'ord-99990000' }, error: null }),
            }),
          }),
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'ord-99990000',
                  user_id: 'user-1',
                  status: 'pending',
                  payment_status: 'cod',
                  total_amount: 300,
                  address: { full_name: 'Buyer One', city: 'Pune', state: 'MH', pincode: '411041' },
                  order_items: [
                    { product_id: 'p1', quantity: 2, price: 150, product: { title: 'Gel Pen Set' } },
                  ],
                },
                error: null,
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'order_items') {
        return { insert: async () => ({ error: null }) };
      }
      if (table === 'settings') {
        return {
          select: () => ({
            eq: (_col: string, key: string) => ({
              single: async () => ({ data: { value: settingsStore[key] || {} }, error: null }),
            }),
          }),
          upsert: async (row: { key: string; value: unknown }) => {
            settingsStore[row.key] = row.value;
            return { error: null };
          },
        };
      }
      return { insert: async () => ({ error: null }) };
    });
    mockAdminRpc.mockResolvedValue({ error: null });

    const created = await createOrder({
      items: [{ productId: 'p1', quantity: 2 }],
      address: {
        full_name: 'Buyer One',
        phone: '9876543210',
        address_line: 'Nirmitee Icon',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411041',
      },
      paymentMethod: 'cod',
    });
    expect(created.orderId).toBe('ord-99990000');

    const shippedRes = await updateOrderStatus('ord-99990000', 'shipped', {
      courierPartner: 'India Post',
      trackingNumber: 'IP123456IN',
    });
    expect(shippedRes).toEqual({ success: true, emailSent: true });

    const deliveredRes = await updateOrderStatus('ord-99990000', 'delivered');
    expect(deliveredRes).toEqual({ success: true, emailSent: true });

    const cancelRes = await updateOrderStatus('ord-99990000', 'cancelled', {
      cancellationComment: 'Customer called to cancel due to address change.',
    });
    expect(cancelRes).toEqual({ success: true, emailSent: true });

    expect(sentPayloads).toHaveLength(4);
    expect(sentPayloads[0].subject).toContain('Order Confirmed');
    expect(sentPayloads[1].subject).toContain('Order Shipped');
    expect(sentPayloads[1].text).toContain('IP123456IN');
    expect(sentPayloads[2].subject).toContain('Order Delivered');
    expect(sentPayloads[3].subject).toContain('Order Cancelled');
    expect(sentPayloads[3].text).toContain('Customer called to cancel due to address change.');
  });

  it('computes Order KPIs, sanitizes tracking URLs, and builds safe CSV exports', () => {
    const orders: Order[] = [
      {
        id: 'ord-1',
        user_id: 'u1',
        status: 'pending',
        payment_status: 'cod',
        total_amount: 500,
        created_at: '2026-12-03T10:00:00Z',
        address_id: 'a1',
        address: {
          id: 'a1',
          user_id: 'u1',
          full_name: '=SUM(A1:A2)',
          phone: '9922914315',
          address_line: 'Line 1',
          city: 'Pune',
          state: 'MH',
          pincode: '411041',
        },
        cancellation_comment: null,
      },
      {
        id: 'ord-2',
        user_id: 'u2',
        status: 'delivered',
        payment_status: 'paid',
        total_amount: 1000,
        created_at: '2026-12-03T11:00:00Z',
        address_id: 'a2',
      },
      {
        id: 'ord-3',
        user_id: 'u3',
        status: 'cancelled',
        payment_status: 'paid',
        total_amount: 400,
        created_at: '2026-12-03T12:00:00Z',
        address_id: 'a3',
        cancellation_comment: 'Out of stock',
      },
    ];

    const kpis = computeOrderDashboardKpis(orders);
    expect(kpis.totalOrders).toBe(3);
    expect(kpis.pendingCount).toBe(1);
    expect(kpis.deliveredCount).toBe(1);
    expect(kpis.cancelledCount).toBe(1);
    expect(kpis.activeRevenue).toBe(1500);
    expect(kpis.paidRevenue).toBe(1000);
    expect(kpis.codRevenue).toBe(500);
    expect(kpis.avgOrderValue).toBe(750);

    expect(sanitizeTrackingUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeTrackingUrl('https://track.example.com/123')).toBe(
      'https://track.example.com/123'
    );

    const csv = buildOrdersCsv(orders);
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('Out of stock');
  });
});
