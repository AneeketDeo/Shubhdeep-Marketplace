import { describe, it, expect, beforeEach, vi } from 'vitest';
import { utils, write } from 'xlsx';
import { NextRequest } from 'next/server';

const {
  mockRevalidatePath,
  mockServerGetUser,
  mockAdminFrom,
  mockAdminRpc,
  mockCategories,
  mockRazorpayCreate,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockServerGetUser: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockAdminRpc: vi.fn(),
  mockCategories: vi.fn(),
  mockRazorpayCreate: vi.fn(),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    cache: (fn: unknown) => fn,
  };
});

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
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
  })),
}));

vi.mock('@/lib/actions/products', () => ({
  getCategories: mockCategories,
}));

vi.mock('razorpay', () => ({
  default: vi.fn().mockImplementation(() => ({
    orders: { create: mockRazorpayCreate },
  })),
}));

import { isAdminEmail, assertAdmin } from '@/lib/actions/auth';
import {
  createProduct,
  deleteProduct,
  createCategory,
  updateCategory,
  deleteCategory,
} from '@/lib/actions/admin';
import { getAllOrders, updateOrderStatus } from '@/lib/actions/orders';
import { POST as bulkUploadPost } from '@/app/api/admin/products/bulk-upload/route';
import { GET as settingsGet, POST as settingsPost } from '@/app/api/admin/settings/route';
import { POST as razorpayCreateOrderPost } from '@/app/api/razorpay/create-order/route';
import { POST as razorpayVerifyPaymentPost } from '@/app/api/razorpay/verify-payment/route';
import crypto from 'crypto';

describe('Admin Side — Auth Guards, CRUD, Bulk Upload, Settings & Orders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.ADMIN_EMAIL = 'admin@shubhdeep.com';
    process.env.NEXT_PUBLIC_ADMIN_EMAIL = 'admin@shubhdeep.com';
  });

  it('validates admin email case-insensitively and fails closed when unset', async () => {
    expect(await isAdminEmail('ADMIN@Shubhdeep.com')).toBe(true);
    expect(await isAdminEmail('customer@example.com')).toBe(false);

    delete process.env.ADMIN_EMAIL;
    delete process.env.NEXT_PUBLIC_ADMIN_EMAIL;
    expect(await isAdminEmail('admin@shubhdeep.com')).toBe(false);
  });

  it('blocks non-admin from admin actions and allows admin CRUD', async () => {
    mockServerGetUser.mockResolvedValue({ data: { user: { id: 'c1', email: 'user@test.com' } } });
    await expect(assertAdmin()).rejects.toThrow('Unauthorized');

    const deniedProd = await createProduct({
      title: 'Pen',
      description: 'Blue pen',
      price: 20,
      mrp: 25,
      stock: 10,
      category_id: 'cat-1',
      images: ['/placeholder-product.svg'],
    });
    expect(deniedProd.success).toBe(false);

    const deniedCat = await createCategory('Pens');
    expect(deniedCat.success).toBe(false);

    // Switch to admin user
    mockServerGetUser.mockResolvedValue({ data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } } });
    mockAdminFrom.mockImplementation(() => ({
      insert: async () => ({ error: null }),
      update: () => ({ eq: async () => ({ error: null }) }),
      delete: () => ({ eq: async () => ({ error: null }) }),
    }));

    expect(
      await createProduct({
        title: 'Pen',
        description: 'Blue pen',
        price: 20,
        mrp: 25,
        stock: 10,
        category_id: 'cat-1',
        images: ['/placeholder-product.svg'],
      })
    ).toEqual({ success: true });
    expect(await deleteProduct('p1')).toEqual({ success: true });
    expect(await createCategory('Pens')).toEqual({ success: true });
    expect(await updateCategory('c1', 'Gel Pens')).toEqual({ success: true });
    expect(await deleteCategory('c1')).toEqual({ success: true });
  });

  it('enforces admin auth on bulk upload API and imports valid Excel rows with MRP', async () => {
    mockServerGetUser.mockResolvedValue({ data: { user: null } });
    const unauthReq = new NextRequest('http://localhost/api/admin/products/bulk-upload', {
      method: 'POST',
    });
    const unauthRes = await bulkUploadPost(unauthReq);
    expect(unauthRes.status).toBe(401);

    // Authenticated as admin with valid Excel workbook
    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } },
    });
    mockCategories.mockResolvedValue([{ id: 'cat-nb', name: 'Notebooks' }]);

    const insertedBatches: unknown[] = [];
    mockAdminFrom.mockImplementation(() => ({
      insert: (rows: unknown) => {
        insertedBatches.push(rows);
        return {
          select: async () => ({ data: rows, error: null }),
        };
      },
    }));

    const wb = utils.book_new();
    const ws = utils.json_to_sheet([
      {
        title: 'Classmate A4 Notebook',
        description: '172 pages single line',
        price: 60,
        mrp: 75,
        stock: 40,
        category: 'Notebooks',
      },
      {
        title: 'Invalid MRP Row',
        description: 'Should fail validation',
        price: 100,
        mrp: 80,
        stock: 5,
        category: 'Notebooks',
      },
    ]);
    utils.book_append_sheet(wb, ws, 'Sheet1');
    const xlsxBuf = write(wb, { type: 'buffer', bookType: 'xlsx' });

    const formData = new FormData();
    formData.append(
      'file',
      new File([xlsxBuf], 'products.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );

    const req = new NextRequest('http://localhost/api/admin/products/bulk-upload', {
      method: 'POST',
      body: formData,
    });

    const res = await bulkUploadPost(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.created).toBe(1);
    expect(json.failed).toBe(1);
    expect(json.validationErrors[0]).toContain('MRP');
    expect((insertedBatches[0] as Array<{ mrp: number }>)[0].mrp).toBe(75);
  });

  it('protects admin settings POST and toggles Razorpay setting', async () => {
    mockAdminFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { value: { enabled: false } }, error: null }),
        }),
      }),
      upsert: async () => ({ error: null }),
    }));

    const getRes = await settingsGet();
    expect(await getRes.json()).toEqual({ enabled: false });

    mockServerGetUser.mockResolvedValue({ data: { user: { id: 'c1', email: 'user@test.com' } } });
    const unauthPost = await settingsPost(
      new Request('http://localhost/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({ enabled: true }),
      })
    );
    expect(unauthPost.status).toBe(401);

    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } },
    });
    const adminPost = await settingsPost(
      new Request('http://localhost/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({ enabled: true }),
      })
    );
    expect(adminPost.status).toBe(200);
    expect(await adminPost.json()).toEqual({ ok: true, enabled: true });
  });

  it('validates amount (>= 100 paise) and creates Razorpay order in integer paise', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';

    const badReq = new NextRequest('http://localhost/api/razorpay/create-order', {
      method: 'POST',
      body: JSON.stringify({ amount: 0.5 }), // 50 paise < 100 minimum
    });
    expect((await razorpayCreateOrderPost(badReq)).status).toBe(400);

    mockRazorpayCreate.mockResolvedValue({
      id: 'order_rzp_1',
      amount: 1999,
      currency: 'INR',
    });

    const goodReq = new NextRequest('http://localhost/api/razorpay/create-order', {
      method: 'POST',
      body: JSON.stringify({ amount: 19.99 }),
    });
    const goodRes = await razorpayCreateOrderPost(goodReq);
    const json = await goodRes.json();
    expect(goodRes.status).toBe(200);
    expect(json.order_id).toBe('order_rzp_1');
    expect(mockRazorpayCreate).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1999, currency: 'INR' })
    );
  });

  it('verifies Razorpay payment signature in /api/razorpay/verify-payment', async () => {
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';

    const missingReq = new NextRequest('http://localhost/api/razorpay/verify-payment', {
      method: 'POST',
      body: JSON.stringify({ razorpay_order_id: 'order_1' }),
    });
    expect((await razorpayVerifyPaymentPost(missingReq)).status).toBe(400);

    const mismatchReq = new NextRequest('http://localhost/api/razorpay/verify-payment', {
      method: 'POST',
      body: JSON.stringify({
        razorpay_order_id: 'order_1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: 'invalid_sig',
      }),
    });
    expect((await razorpayVerifyPaymentPost(mismatchReq)).status).toBe(400);

    const validSig = crypto
      .createHmac('sha256', 'rzp_test_secret')
      .update('order_1|pay_1')
      .digest('hex');

    const validReq = new NextRequest('http://localhost/api/razorpay/verify-payment', {
      method: 'POST',
      body: JSON.stringify({
        razorpay_order_id: 'order_1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: validSig,
      }),
    });
    const validRes = await razorpayVerifyPaymentPost(validReq);
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({
      verified: true,
      orderId: 'order_1',
      paymentId: 'pay_1',
    });
  });

  it('fetches admin orders, updates status, and restores stock on admin cancellation', async () => {
    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } },
    });

    mockAdminFrom.mockImplementation(() => ({
      select: () => ({
        order: async () => ({
          data: [{ id: 'ord-1', status: 'pending', total_amount: 100 }],
          error: null,
        }),
        eq: () => ({
          single: async () => ({
            data: {
              id: 'ord-1',
              status: 'pending',
              order_items: [{ product_id: 'p1', quantity: 2 }],
            },
            error: null,
          }),
        }),
      }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }));
    mockAdminRpc.mockResolvedValue({ error: null });

    const orders = await getAllOrders();
    expect(orders).toHaveLength(1);

    const cancelRes = await updateOrderStatus('ord-1', 'cancelled');
    expect(cancelRes).toEqual({ success: true });
    expect(mockAdminRpc).toHaveBeenCalledWith('decrement_stock', {
      product_id: 'p1',
      quantity: -2,
    });
  });

  it('returns actionable migration message if orders_status_check constraint rejects cancelled', async () => {
    mockServerGetUser.mockResolvedValue({
      data: { user: { id: 'a1', email: 'admin@shubhdeep.com' } },
    });

    mockAdminFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: 'ord-1', status: 'shipped', order_items: [] },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: async () => ({
          error: {
            message:
              'new row for relation "orders" violates check constraint "orders_status_check"',
          },
        }),
      }),
    }));

    const res = await updateOrderStatus('ord-1', 'cancelled');
    expect(res.success).toBe(false);
    expect(res.error).toContain('supabase/migration.sql');
  });
});
