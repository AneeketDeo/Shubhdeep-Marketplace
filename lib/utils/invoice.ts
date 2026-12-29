import { Order } from '@/lib/types/database';
import type { BillingEvent } from '@/lib/utils/billing';

export const STORE_INVOICE_INFO = {
  name: 'Shubhdeep Enterprises',
  email: 'shubhdeepenterprise@gmail.com',
  phone: '9922914315 / 9822438092',
  address:
    'Shop No 1, Nirmitee Icon, Near Raykar Nagar Bus Stop, Besides Murli Veg, Dhayari, Pune - 411041',
  hours: 'Monday to Sunday: 10:00 AM - 10:00 PM',
};

export type InvoiceLineItem = {
  index: number;
  title: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type InvoiceData = {
  invoiceNumber: string;
  orderId: string;
  orderDate: string;
  status: string;
  paymentLabel: string;
  customer: {
    name: string;
    phone: string;
    address: string;
  };
  items: InvoiceLineItem[];
  subtotal: number;
  shippingLabel: string;
  totalAmount: number;
  fileName: string;
};

export function buildInvoiceData(order: Order): InvoiceData {
  const shortId = order.id.slice(0, 8).toUpperCase();
  const items: InvoiceLineItem[] = (order.order_items || []).map((item, idx) => {
    const unitPrice = Number(item.price || 0);
    const quantity = Number(item.quantity || 0);
    return {
      index: idx + 1,
      title: item.product?.title || `Product #${item.product_id.slice(0, 8)}`,
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
    };
  });

  const computedSubtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const totalAmount = Number(order.total_amount ?? computedSubtotal);
  const netAdjustment = Math.round((totalAmount - computedSubtotal) * 100) / 100;
  const shippingLabel =
    netAdjustment > 0
      ? `Rs. ${netAdjustment.toFixed(2)}`
      : netAdjustment < 0
        ? `- Rs. ${Math.abs(netAdjustment).toFixed(2)}`
        : 'FREE';

  const addr = order.address;
  const formattedAddress = addr
    ? `${addr.address_line}, ${addr.city}, ${addr.state} - ${addr.pincode}`
    : 'N/A';

  return {
    invoiceNumber: `INV-${shortId}`,
    orderId: order.id,
    orderDate: new Date(order.created_at).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
    status: order.status.toUpperCase(),
    paymentLabel:
      order.payment_status === 'paid'
        ? 'PAID (Online / Razorpay)'
        : 'Cash on Delivery (COD)',
    customer: {
      name: addr?.full_name || 'Customer',
      phone: addr?.phone || 'N/A',
      address: formattedAddress,
    },
    items,
    subtotal: computedSubtotal > 0 ? computedSubtotal : totalAmount,
    shippingLabel,
    totalAmount,
    fileName: `Invoice_${shortId}.pdf`,
  };
}

async function renderAndSaveInvoicePdf(invoice: InvoiceData): Promise<InvoiceData> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;
  const maxHeaderLeftWidth = pageWidth - margin * 2 - 140;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const headerAddressLines: string[] = doc.splitTextToSize(
    STORE_INVOICE_INFO.address,
    maxHeaderLeftWidth
  );
  const headerContactLine = `Ph: ${STORE_INVOICE_INFO.phone} | Email: ${STORE_INVOICE_INFO.email}`;
  const headerHoursLine = STORE_INVOICE_INFO.hours;
  const headerHeight = Math.max(106, 56 + headerAddressLines.length * 12 + 34);

  // Header Banner
  doc.setFillColor(30, 58, 138); // Deep Indigo
  doc.rect(0, 0, pageWidth, headerHeight, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(STORE_INVOICE_INFO.name, margin, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(headerAddressLines, margin, 54);
  const afterAddressY = 54 + headerAddressLines.length * 12;
  doc.text(headerContactLine, margin, afterAddressY);
  doc.text(headerHoursLine, margin, afterAddressY + 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('INVOICE', pageWidth - margin, 38, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(invoice.invoiceNumber, pageWidth - margin, 56, { align: 'right' });

  let y = headerHeight + 28;
  doc.setTextColor(15, 23, 42);

  // Order Metadata & Bill To side-by-side
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Bill To / Customer:', margin, y);
  doc.text('Billing Details:', pageWidth / 2 + 10, y);

  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(invoice.customer.name, margin, y);
  doc.text(`Ref ID: ${invoice.orderId.slice(0, 18)}`, pageWidth / 2 + 10, y);

  y += 15;
  doc.text(`Phone / Contact: ${invoice.customer.phone}`, margin, y);
  doc.text(`Date: ${invoice.orderDate}`, pageWidth / 2 + 10, y);

  y += 15;
  const wrappedAddress = doc.splitTextToSize(
    invoice.customer.address,
    pageWidth / 2 - margin - 10
  );
  doc.text(wrappedAddress, margin, y);
  doc.text(`Status: ${invoice.status}`, pageWidth / 2 + 10, y);
  doc.text(`Payment: ${invoice.paymentLabel}`, pageWidth / 2 + 10, y + 15);

  y += Math.max(wrappedAddress.length * 13, 30) + 20;

  // Items Table Header
  const colX = {
    no: margin,
    item: margin + 32,
    qty: pageWidth - margin - 170,
    price: pageWidth - margin - 110,
    total: pageWidth - margin,
  };

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y - 14, pageWidth - margin * 2, 22, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('#', colX.no + 4, y);
  doc.text('Item Description', colX.item, y);
  doc.text('Qty', colX.qty, y, { align: 'right' });
  doc.text('Unit Price', colX.price, y, { align: 'right' });
  doc.text('Total', colX.total - 4, y, { align: 'right' });

  y += 18;
  doc.setFont('helvetica', 'normal');

  if (invoice.items.length === 0) {
    doc.text('Line items unavailable', colX.item, y);
    y += 20;
  } else {
    for (const item of invoice.items) {
      if (y > 740) {
        doc.addPage();
        y = 50;
      }
      const titleLines = doc.splitTextToSize(item.title, colX.qty - colX.item - 24);
      doc.text(String(item.index), colX.no + 4, y);
      doc.text(titleLines, colX.item, y);
      doc.text(String(item.quantity), colX.qty, y, { align: 'right' });
      doc.text(`Rs. ${item.unitPrice.toFixed(2)}`, colX.price, y, { align: 'right' });
      doc.text(`Rs. ${item.lineTotal.toFixed(2)}`, colX.total - 4, y, {
        align: 'right',
      });

      y += Math.max(titleLines.length * 13, 18);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y - 5, pageWidth - margin, y - 5);
      y += 6;
    }
  }

  // Totals Summary
  y += 10;
  const summaryLeft = pageWidth - margin - 200;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Subtotal:', summaryLeft, y);
  doc.text(`Rs. ${invoice.subtotal.toFixed(2)}`, pageWidth - margin - 4, y, {
    align: 'right',
  });

  y += 16;
  doc.text('Shipping / Discount:', summaryLeft, y);
  doc.text(invoice.shippingLabel, pageWidth - margin - 4, y, { align: 'right' });

  y += 18;
  doc.setDrawColor(30, 58, 138);
  doc.line(summaryLeft, y - 10, pageWidth - margin, y - 10);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Grand Total:', summaryLeft, y + 2);
  doc.text(`Rs. ${invoice.totalAmount.toFixed(2)}`, pageWidth - margin - 4, y + 2, {
    align: 'right',
  });

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'This is a computer-generated invoice. Thank you for shopping with Shubhdeep Enterprises!',
    pageWidth / 2,
    800,
    { align: 'center' }
  );

  doc.save(invoice.fileName);
  return invoice;
}

export async function downloadOrderInvoicePdf(order: Order): Promise<InvoiceData> {
  const invoice = buildInvoiceData(order);
  return renderAndSaveInvoicePdf(invoice);
}

export async function downloadSalesInvoicePdf(params: {
  invoiceNumber: string;
  orderId: string;
  createdAt: string;
  paymentLabel: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: Array<{
    index: number;
    title: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
}): Promise<InvoiceData> {
  const invoice: InvoiceData = {
    invoiceNumber: params.invoiceNumber,
    orderId: params.orderId,
    orderDate: new Date(params.createdAt).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
    status: 'DELIVERED',
    paymentLabel: `IN-STORE (${params.paymentLabel})`,
    customer: {
      name: params.customerName || 'Walk-in Customer',
      phone: params.customerPhone || 'In-Store',
      address: params.customerAddress || 'In-Store Counter Sale, Dhayari, Pune',
    },
    items: params.items,
    subtotal: params.subtotal,
    shippingLabel:
      params.discountAmount > 0 ? `- Rs. ${params.discountAmount.toFixed(2)}` : 'Rs. 0.00',
    totalAmount: params.totalAmount,
    fileName: `${params.invoiceNumber}.pdf`,
  };
  return renderAndSaveInvoicePdf(invoice);
}

export async function downloadBillingEventInvoicePdf(
  event: BillingEvent,
  customerEmail: string
): Promise<InvoiceData> {
  const shortId = event.id.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase() || 'SUB';
  const gross = Number(event.amount || 0) + Number(event.discountAmount || 0);

  const invoice: InvoiceData = {
    invoiceNumber: `INV-SUB-${shortId}`,
    orderId: event.id,
    orderDate: new Date(event.createdAt).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
    status: event.status.toUpperCase(),
    paymentLabel: event.methodLabel || 'Online / Razorpay',
    customer: {
      name: customerEmail || 'Customer',
      phone: customerEmail || 'Account Holder',
      address: 'Digital Plan / Subscription Billing, Shubhdeep Marketplace',
    },
    items: [
      {
        index: 1,
        title: event.title,
        quantity: 1,
        unitPrice: gross,
        lineTotal: gross,
      },
    ],
    subtotal: gross,
    shippingLabel:
      event.discountAmount > 0
        ? `- Rs. ${event.discountAmount.toFixed(2)} (${event.promoCode || 'PROMO'})`
        : 'Rs. 0.00',
    totalAmount: Number(event.amount || 0),
    fileName: `Billing_Invoice_${shortId}.pdf`,
  };

  return renderAndSaveInvoicePdf(invoice);
}
