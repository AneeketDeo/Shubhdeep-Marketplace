import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSave, mockDocInstance } = vi.hoisted(() => {
  const mockSave = vi.fn();
  const mockDocInstance = {
    internal: { pageSize: { getWidth: () => 595 } },
    setFillColor: vi.fn(),
    rect: vi.fn(),
    setTextColor: vi.fn(),
    setFont: vi.fn(),
    setFontSize: vi.fn(),
    text: vi.fn(),
    splitTextToSize: vi.fn((str: string) => [str]),
    setDrawColor: vi.fn(),
    line: vi.fn(),
    addPage: vi.fn(),
    save: mockSave,
  };
  return { mockSave, mockDocInstance };
});

vi.mock('jspdf', () => ({
  jsPDF: vi.fn(() => mockDocInstance),
}));

import {
  buildInvoiceData,
  downloadOrderInvoicePdf,
  STORE_INVOICE_INFO,
} from '@/lib/utils/invoice';
import { Order } from '@/lib/types/database';

describe('User & Admin Side — Client-Side PDF Invoice Generation', () => {
  const sampleOrder: Order = {
    id: 'abcd1234-5678-90ef-ghij-klmnopqrstuv',
    user_id: 'user-1',
    status: 'pending',
    payment_status: 'paid',
    total_amount: 348,
    created_at: '2026-11-30T10:00:00.000Z',
    address_id: 'addr-1',
    address: {
      id: 'addr-1',
      user_id: 'user-1',
      full_name: 'Riya Sharma',
      phone: '9876543210',
      address_line: '12 MG Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
    },
    order_items: [
      {
        id: 'oi-1',
        order_id: 'abcd1234-5678-90ef-ghij-klmnopqrstuv',
        product_id: 'prod-1',
        quantity: 2,
        price: 124,
        product: {
          id: 'prod-1',
          title: 'A5 Hardcover Notebook',
          description: 'Ruled notebook',
          price: 124,
          stock: 10,
          category_id: 'cat-1',
          images: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
      },
      {
        id: 'oi-2',
        order_id: 'abcd1234-5678-90ef-ghij-klmnopqrstuv',
        product_id: 'prod-2',
        quantity: 1,
        price: 100,
        product: {
          id: 'prod-2',
          title: 'Fine Gel Pen Set',
          description: 'Pack of 5',
          price: 100,
          stock: 20,
          category_id: 'cat-2',
          images: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('builds structured invoice data with updated store contact details', () => {
    const invoice = buildInvoiceData(sampleOrder);

    expect(STORE_INVOICE_INFO.name).toBe('Shubhdeep Enterprises');
    expect(STORE_INVOICE_INFO.email).toBe('shubhdeepenterprise@gmail.com');
    expect(STORE_INVOICE_INFO.phone).toBe('9922914315 / 9822438092');
    expect(STORE_INVOICE_INFO.address).toBe(
      'Shop No 1, Nirmitee Icon, Near Raykar Nagar Bus Stop, Besides Murli Veg, Dhayari, Pune - 411041'
    );

    expect(invoice.invoiceNumber).toBe('INV-ABCD1234');
    expect(invoice.fileName).toBe('Invoice_ABCD1234.pdf');
    expect(invoice.paymentLabel).toBe('PAID (Online / Razorpay)');
    expect(invoice.customer.name).toBe('Riya Sharma');
    expect(invoice.items).toHaveLength(2);
    expect(invoice.items[0].lineTotal).toBe(248);
    expect(invoice.subtotal).toBe(348);
    expect(invoice.totalAmount).toBe(348);
  });

  it('generates and downloads PDF purely on client side via jspdf without header overlap', async () => {
    const invoice = await downloadOrderInvoicePdf(sampleOrder);

    expect(invoice.fileName).toBe('Invoice_ABCD1234.pdf');
    expect(mockSave).toHaveBeenCalledWith('Invoice_ABCD1234.pdf');
    expect(mockDocInstance.text).toHaveBeenCalled();
    // Ensure store address in header is wrapped inside left column (reserving >= 140pt for Invoice #)
    expect(mockDocInstance.splitTextToSize).toHaveBeenCalledWith(
      STORE_INVOICE_INFO.address,
      595 - 80 - 140
    );
  });
});
