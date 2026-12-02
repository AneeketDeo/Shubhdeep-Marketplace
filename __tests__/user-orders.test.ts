import crypto from 'crypto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const {
  mockRevalidatePath,
  mockGetCurrentUser,
  mockIsAdminEmail,
  mockServerFrom,
  mockServerGetUser,
  mockAdminFrom,
  mockAdminRpc,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockIsAdminEmail: vi.fn(),
  mockServerFrom: vi.fn(),
  mockServerGetUser: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockAdminRpc: vi.fn(),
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
    from: mockServerFrom,
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
    rpc: mockAdminRpc,
  })),
}));

import { createOrder, getOrderById, cancelOrder, markOrderPaid } from '@/lib/actions/orders';
import { calculateShippingCost, STANDARD_SHIPPING_FEE } from '@/lib/utils/shipping';

describe('User Side — Orders, Razorpay Verification & Cancellation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.RAZORPAY_KEY_SECRET = 'test_secret_123';
    mockIsAdminEmail.mockResolvedValue(false);
  });

  it('rejects order creation when user is not signed in', async () => {
    mockServerGetUser.mockResolvedValue({ data: { user: null } });

    const res = await createOrder({
      items: [{ productId: 'p1', quantity: 1, price: 100 }],
      address: {
        full_name: 'Test User',
        phone: '9876543210',
        address_line: '123 Street',
        city: 'Pune',
        state: 'MH',
        pincode: '411001',
      },
      paymentMethod: 'cod',
    });

    expect(res.orderId).toBe('');
    expect(res.error).toContain('sign in');
  });

  it('creates COD order using DB authoritative prices and decrements stock', async () => {
    mockServerGetUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'u@example.com' } } });

    const insertedOrders: unknown[] = [];

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: 'p1', title: 'Notebook', price: 250, stock: 10 }],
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
          insert: (payload: unknown) => {
            insertedOrders.push(payload);
            return {
              select: () => ({
                single: async () => ({ data: { id: 'order-123' }, error: null }),
              }),
            };
          },
        };
      }
      if (table === 'order_items') {
        return {
          insert: async () => ({ error: null }),
        };
      }
      return {};
    });

    mockAdminRpc.mockResolvedValue({ error: null });

    const res = await createOrder({
      items: [{ productId: 'p1', quantity: 2, price: 1 }], // tampered client price = 1
      address: {
        full_name: 'Aarav',
        phone: '8830864523',
        address_line: 'Shop No 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'cod',
    });

    expect(res).toEqual({ orderId: 'order-123' });
    // Authoritative total must be 250 * 2 = 500, NOT 1 * 2 = 2
    expect((insertedOrders[0] as { total_amount: number }).total_amount).toBe(500);
    expect(mockAdminRpc).toHaveBeenCalledWith('decrement_stock', {
      product_id: 'p1',
      quantity: 2,
    });
  });

  it('rejects Razorpay order with invalid signature and accepts valid signature', async () => {
    mockServerGetUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'u@example.com' } } });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'settings') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { value: { enabled: true } }, error: null }),
            }),
          }),
        };
      }
      if (table === 'products') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: 'p1', title: 'Pen', price: 100, stock: 5 }],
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
              single: async () => ({ data: { id: 'order-rzp' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'order_items') {
        return { insert: async () => ({ error: null }) };
      }
      return {};
    });
    mockAdminRpc.mockResolvedValue({ error: null });

    const invalidRes = await createOrder({
      items: [{ productId: 'p1', quantity: 1 }],
      address: {
        full_name: 'Aarav',
        phone: '8830864523',
        address_line: 'Shop 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'razorpay',
      razorpayOrderId: 'order_abc',
      razorpayPaymentId: 'pay_xyz',
      razorpaySignature: 'bad_signature',
    });

    expect(invalidRes.orderId).toBe('');
    expect(invalidRes.error).toContain('Invalid Razorpay payment signature');

    const validSignature = crypto
      .createHmac('sha256', 'test_secret_123')
      .update('order_abc|pay_xyz')
      .digest('hex');

    const validRes = await createOrder({
      items: [{ productId: 'p1', quantity: 1 }],
      address: {
        full_name: 'Aarav',
        phone: '8830864523',
        address_line: 'Shop 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'razorpay',
      razorpayOrderId: 'order_abc',
      razorpayPaymentId: 'pay_xyz',
      razorpaySignature: validSignature,
    });

    expect(validRes).toEqual({ orderId: 'order-rzp' });
  });

  it('allows owner to fetch order via getOrderById and blocks unrelated user', async () => {
    mockAdminFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: 'ord-1', user_id: 'owner-1', status: 'pending' },
            error: null,
          }),
        }),
      }),
    }));

    mockGetCurrentUser.mockResolvedValue({ id: 'owner-1', email: 'o@example.com' });
    const owned = await getOrderById('ord-1');
    expect(owned?.id).toBe('ord-1');

    mockGetCurrentUser.mockResolvedValue({ id: 'other-user', email: 'x@example.com' });
    const denied = await getOrderById('ord-1');
    expect(denied).toBeNull();
  });

  it('cancels pending order and restores stock; blocks cancelling shipped order', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'owner-1', email: 'o@example.com' });

    const updates: unknown[] = [];
    let currentOrderStatus = 'pending';

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'ord-1',
                  user_id: 'owner-1',
                  status: currentOrderStatus,
                  order_items: [{ product_id: 'p1', quantity: 3 }],
                },
                error: null,
              }),
            }),
          }),
          update: (payload: unknown) => {
            updates.push(payload);
            return {
              eq: async () => ({ error: null }),
            };
          },
        };
      }
      return {};
    });

    mockAdminRpc.mockResolvedValue({ error: null });

    const okRes = await cancelOrder('ord-1');
    expect(okRes).toEqual({ success: true });
    expect(updates[0]).toEqual({ status: 'cancelled' });
    expect(mockAdminRpc).toHaveBeenCalledWith('decrement_stock', {
      product_id: 'p1',
      quantity: -3,
    });

    currentOrderStatus = 'shipped';
    const failRes = await cancelOrder('ord-1');
    expect(failRes.success).toBe(false);
    expect(failRes.error).toContain('Only pending orders');
  });

  it('allows owner to pay online after placing a COD order and rejects invalid signature', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'owner-1', email: 'o@example.com' });

    const paymentUpdates: unknown[] = [];
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'settings') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { value: { enabled: true } }, error: null }),
            }),
          }),
        };
      }
      if (table === 'orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'ord-cod-1',
                  user_id: 'owner-1',
                  status: 'pending',
                  payment_status: 'cod',
                },
                error: null,
              }),
            }),
          }),
          update: (payload: unknown) => {
            paymentUpdates.push(payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      return {};
    });

    const badPay = await markOrderPaid('ord-cod-1', {
      razorpayOrderId: 'order_1',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: 'tampered',
    });
    expect(badPay.success).toBe(false);
    expect(paymentUpdates).toHaveLength(0);

    const validSig = crypto
      .createHmac('sha256', 'test_secret_123')
      .update('order_1|pay_1')
      .digest('hex');

    const goodPay = await markOrderPaid('ord-cod-1', {
      razorpayOrderId: 'order_1',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: validSig,
    });
    expect(goodPay).toEqual({ success: true });
    expect(paymentUpdates[0]).toEqual({ payment_status: 'paid' });
  });

  it('gives free shipping on first order and on subsequent orders >= Rs 500, charging Rs 49 below Rs 500', async () => {
    expect(calculateShippingCost(0, 200)).toEqual({
      priorOrderCount: 0,
      isFirstOrderFree: true,
      isAboveFreeThreshold: false,
      isFreeShipping: true,
      freeShippingThreshold: 500,
      amountRemainingForFreeShipping: 0,
      shippingFee: 0,
    });
    expect(calculateShippingCost(1, 200)).toEqual({
      priorOrderCount: 1,
      isFirstOrderFree: false,
      isAboveFreeThreshold: false,
      isFreeShipping: false,
      freeShippingThreshold: 500,
      amountRemainingForFreeShipping: 300,
      shippingFee: STANDARD_SHIPPING_FEE,
    });
    expect(calculateShippingCost(1, 500)).toEqual({
      priorOrderCount: 1,
      isFirstOrderFree: false,
      isAboveFreeThreshold: true,
      isFreeShipping: true,
      freeShippingThreshold: 500,
      amountRemainingForFreeShipping: 0,
      shippingFee: 0,
    });

    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'repeat-user', email: 'repeat@example.com' } },
    });

    const insertedOrders: Array<{ total_amount: number }> = [];
    let priorCount = 0;

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: 'p1', title: 'Notebook', price: 200, stock: 10 }],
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
          select: () => ({
            eq: () => ({
              neq: async () => ({ count: priorCount, error: null }),
            }),
          }),
          insert: (payload: { total_amount: number }) => {
            insertedOrders.push(payload);
            return {
              select: () => ({
                single: async () => ({
                  data: { id: `order-${insertedOrders.length}` },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      if (table === 'order_items') {
        return { insert: async () => ({ error: null }) };
      }
      return {};
    });

    mockAdminRpc.mockResolvedValue({ error: null });

    const basePayload = {
      items: [{ productId: 'p1', quantity: 1, price: 200 }],
      address: {
        full_name: 'Repeat Buyer',
        phone: '9922914315',
        address_line: 'Shop 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'cod' as const,
    };

    // 1st order: free shipping -> 200
    priorCount = 0;
    const firstOrder = await createOrder(basePayload);
    expect(firstOrder.error).toBeUndefined();
    expect(insertedOrders[0].total_amount).toBe(200);

    // 2nd order under Rs 500: paid shipping -> 200 + STANDARD_SHIPPING_FEE
    priorCount = 1;
    const secondOrder = await createOrder(basePayload);
    expect(secondOrder.error).toBeUndefined();
    expect(insertedOrders[1].total_amount).toBe(200 + STANDARD_SHIPPING_FEE);

    // 3rd order >= Rs 500: free shipping -> 600
    const largeSecondOrder = await createOrder({
      ...basePayload,
      items: [{ productId: 'p1', quantity: 3, price: 200 }],
    });
    expect(largeSecondOrder.error).toBeUndefined();
    expect(insertedOrders[2].total_amount).toBe(600);
  });

  it('preserves first-order free shipping when the user cancels their first order', async () => {
    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'cancel-first-user', email: 'firstcancel@example.com' } },
    });
    mockGetCurrentUser.mockResolvedValue({
      id: 'cancel-first-user',
      email: 'firstcancel@example.com',
    });

    const ordersDb: Array<{
      id: string;
      user_id: string;
      status: string;
      total_amount: number;
      order_items: Array<{ product_id: string; quantity: number }>;
    }> = [];

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: 'p1', title: 'Notebook', price: 200, stock: 10 }],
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
          select: (cols: string) => {
            // getUserPriorOrderCount query
            if (cols === 'id') {
              return {
                eq: (_col: string, uid: string) => ({
                  neq: async (_statusCol: string, excludedStatus: string) => ({
                    count: ordersDb.filter(
                      (o) => o.user_id === uid && o.status !== excludedStatus
                    ).length,
                    error: null,
                  }),
                }),
              };
            }
            // cancelOrder single lookup query
            return {
              eq: (_col: string, oid: string) => ({
                single: async () => ({
                  data: ordersDb.find((o) => o.id === oid) || null,
                  error: null,
                }),
              }),
            };
          },
          insert: (payload: { user_id: string; status: string; total_amount: number }) => {
            const newOrder = {
              id: `ord-${ordersDb.length + 1}`,
              user_id: payload.user_id,
              status: payload.status,
              total_amount: payload.total_amount,
              order_items: [{ product_id: 'p1', quantity: 1 }],
            };
            ordersDb.push(newOrder);
            return {
              select: () => ({
                single: async () => ({ data: { id: newOrder.id }, error: null }),
              }),
            };
          },
          update: (payload: { status: string }) => ({
            eq: async (_col: string, oid: string) => {
              const target = ordersDb.find((o) => o.id === oid);
              if (target) target.status = payload.status;
              return { error: null };
            },
          }),
        };
      }
      if (table === 'order_items') {
        return { insert: async () => ({ error: null }) };
      }
      return {};
    });

    mockAdminRpc.mockResolvedValue({ error: null });

    const orderPayload = {
      items: [{ productId: 'p1', quantity: 1, price: 200 }],
      address: {
        full_name: 'First Cancel Buyer',
        phone: '9922914315',
        address_line: 'Shop 1',
        city: 'Pune',
        state: 'MH',
        pincode: '411041',
      },
      paymentMethod: 'cod' as const,
    };

    // 1. Place first order under Rs 500 -> Free shipping (total = 200)
    const firstOrder = await createOrder(orderPayload);
    expect(firstOrder.error).toBeUndefined();
    expect(ordersDb[0].total_amount).toBe(200);

    // 2. Cancel the first order
    const cancelRes = await cancelOrder(firstOrder.orderId);
    expect(cancelRes).toEqual({ success: true });
    expect(ordersDb[0].status).toBe('cancelled');

    // 3. Place replacement order under Rs 500 -> Still treated as first order -> Free shipping (total = 200)
    const replacementOrder = await createOrder(orderPayload);
    expect(replacementOrder.error).toBeUndefined();
    expect(ordersDb[1].total_amount).toBe(200);
  });
});
