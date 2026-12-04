export type OrderEmailEvent = 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export type OrderEmailItem = {
  title: string;
  quantity: number;
  price: number;
};

export type BuildOrderEmailInput = {
  event: OrderEmailEvent;
  orderId: string;
  customerName?: string | null;
  totalAmount: number;
  paymentMethodLabel?: string | null;
  items?: OrderEmailItem[];
  shippingAddressText?: string | null;
  courierPartner?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  estimatedDelivery?: string | null;
  cancellationComment?: string | null;
  cancelledBy?: 'admin' | 'customer' | null;
  siteUrl?: string;
};

export type BuiltOrderEmail = {
  subject: string;
  text: string;
  html: string;
};

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EVENT_COPY: Record<
  OrderEmailEvent,
  {
    badge: string;
    heading: string;
    intro: string;
    accentHex: string;
    badgeBgHex: string;
  }
> = {
  confirmed: {
    badge: 'Order Confirmed',
    heading: 'Thank you for your order!',
    intro:
      'We have received your order and our Dhayari, Pune stationery team is preparing your items for dispatch.',
    accentHex: '#1a146b',
    badgeBgHex: '#e0e7ff',
  },
  shipped: {
    badge: 'Order Shipped',
    heading: 'Your order is on the way!',
    intro:
      'Great news! Your order has been dispatched from Shubhdeep Enterprises and is heading to your delivery address.',
    accentHex: '#312e81',
    badgeBgHex: '#e0e7ff',
  },
  delivered: {
    badge: 'Order Delivered',
    heading: 'Your order has been delivered!',
    intro:
      'Your stationery & academic supplies have been marked delivered. We hope everything arrived in great condition.',
    accentHex: '#047857',
    badgeBgHex: '#d1fae5',
  },
  cancelled: {
    badge: 'Order Cancelled',
    heading: 'Your order has been cancelled',
    intro:
      'This order has been cancelled and any reserved inventory has been released. If you paid online, any eligible refund will be processed to your original payment method.',
    accentHex: '#b91c1c',
    badgeBgHex: '#fee2e2',
  },
};

export function buildOrderNotificationEmail(
  input: BuildOrderEmailInput
): BuiltOrderEmail {
  const shortId = input.orderId.slice(0, 8).toUpperCase();
  const customer = (input.customerName || '').trim() || 'Valued Customer';
  const copy = EVENT_COPY[input.event];
  const baseUrl = (
    input.siteUrl ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://shubhdeep-marketplace.vercel.app'
  ).replace(/\/+$/, '');
  const orderUrl = `${baseUrl}/orders/${encodeURIComponent(input.orderId)}`;
  const items = Array.isArray(input.items) ? input.items : [];
  const cancelNote = (input.cancellationComment || '').trim();

  const subjectByEvent: Record<OrderEmailEvent, string> = {
    confirmed: `Order Confirmed (#${shortId}) | Shubhdeep Marketplace`,
    shipped: `Order Shipped (#${shortId}) | Shubhdeep Marketplace`,
    delivered: `Order Delivered (#${shortId}) | Shubhdeep Marketplace`,
    cancelled: `Order Cancelled (#${shortId}) | Shubhdeep Marketplace`,
  };

  const textLines: string[] = [
    `Hello ${customer},`,
    '',
    `${copy.heading} (Order #${shortId})`,
    copy.intro,
  ];

  if (input.event === 'cancelled' && cancelNote) {
    textLines.push('', `Reason / Note from Store: ${cancelNote}`);
  }

  if (
    (input.event === 'shipped' || input.event === 'delivered') &&
    (input.courierPartner || input.trackingNumber || input.estimatedDelivery)
  ) {
    textLines.push('', 'Shipment Details:');
    if (input.courierPartner) textLines.push(`- Courier: ${input.courierPartner}`);
    if (input.trackingNumber) textLines.push(`- Tracking ID: ${input.trackingNumber}`);
    if (input.estimatedDelivery) {
      textLines.push(`- Estimated Delivery: ${input.estimatedDelivery}`);
    }
    if (input.trackingUrl) textLines.push(`- Track Parcel: ${input.trackingUrl}`);
  }

  if (items.length > 0) {
    textLines.push('', 'Order Items:');
    for (const item of items) {
      textLines.push(
        `- ${item.title} x ${item.quantity} (Rs. ${(item.price * item.quantity).toFixed(2)})`
      );
    }
  }

  textLines.push('', `Order Total: Rs. ${Number(input.totalAmount || 0).toFixed(2)}`);
  if (input.paymentMethodLabel) {
    textLines.push(`Payment: ${input.paymentMethodLabel}`);
  }
  if (input.shippingAddressText) {
    textLines.push(`Delivery Address: ${input.shippingAddressText}`);
  }

  textLines.push(
    '',
    `View full order details & download PDF invoice: ${orderUrl}`,
    '',
    'Need help? Call 9922914315 / 9822438092 or reply to shubhdeepenterprise@gmail.com.',
    'Thank you for shopping with Shubhdeep Enterprises!'
  );

  const cancelHtmlBlock =
    input.event === 'cancelled' && cancelNote
      ? `<div style="margin:16px 0;padding:14px 16px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;">
          <p style="margin:0 0 4px 0;font-size:12px;font-weight:700;text-transform:uppercase;color:#991b1b;">Note from Store Admin</p>
          <p style="margin:0;font-size:14px;color:#7f1d1d;line-height:1.5;">${escapeEmailHtml(cancelNote)}</p>
        </div>`
      : '';

  const trackingHtmlBlock =
    (input.event === 'shipped' || input.event === 'delivered') &&
    (input.courierPartner || input.trackingNumber || input.estimatedDelivery || input.trackingUrl)
      ? `<div style="margin:16px 0;padding:14px 16px;border-radius:10px;background:#eef2ff;border:1px solid #c7d2fe;">
          <p style="margin:0 0 6px 0;font-size:12px;font-weight:700;text-transform:uppercase;color:#312e81;">Shipment Tracking</p>
          ${input.courierPartner ? `<p style="margin:2px 0;font-size:13px;color:#1e293b;"><strong>Courier:</strong> ${escapeEmailHtml(input.courierPartner)}</p>` : ''}
          ${input.trackingNumber ? `<p style="margin:2px 0;font-size:13px;color:#1e293b;"><strong>Tracking ID:</strong> ${escapeEmailHtml(input.trackingNumber)}</p>` : ''}
          ${input.estimatedDelivery ? `<p style="margin:2px 0;font-size:13px;color:#1e293b;"><strong>Estimated Delivery:</strong> ${escapeEmailHtml(input.estimatedDelivery)}</p>` : ''}
          ${input.trackingUrl ? `<p style="margin:8px 0 0 0;"><a href="${escapeEmailHtml(input.trackingUrl)}" style="color:#1a146b;font-weight:700;font-size:13px;">Track Package Online &rarr;</a></p>` : ''}
        </div>`
      : '';

  const itemsRowsHtml = items
    .map(
      (item) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px;color:#0f172a;">${escapeEmailHtml(item.title)} &times; ${item.quantity}</td>
        <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px;font-weight:600;color:#0f172a;text-align:right;">Rs. ${(item.price * item.quantity).toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
      <div style="background:#1a146b;padding:20px 24px;color:#ffffff;">
        <p style="margin:0;font-size:18px;font-weight:700;">Shubhdeep Marketplace</p>
        <p style="margin:4px 0 0 0;font-size:12px;color:#fde68a;">Academic &amp; Stationery Store</p>
      </div>
      <div style="padding:24px;">
        <span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;background:${copy.badgeBgHex};color:${copy.accentHex};">
          ${copy.badge}
        </span>
        <h1 style="margin:12px 0 8px 0;font-size:22px;color:#0f172a;">${copy.heading}</h1>
        <p style="margin:0 0 12px 0;font-size:14px;color:#334155;">Hello ${escapeEmailHtml(customer)},</p>
        <p style="margin:0 0 16px 0;font-size:14px;color:#334155;line-height:1.5;">${copy.intro}</p>

        ${cancelHtmlBlock}
        ${trackingHtmlBlock}

        <div style="margin:16px 0;padding:16px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;">
          <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#0f172a;">Order #${escapeEmailHtml(shortId)}</p>
          ${
            itemsRowsHtml
              ? `<table style="width:100%;border-collapse:collapse;">${itemsRowsHtml}</table>`
              : ''
          }
          <table style="width:100%;margin-top:8px;">
            <tr>
              <td style="font-size:14px;font-weight:700;color:#0f172a;">Total Amount</td>
              <td style="font-size:15px;font-weight:700;color:#1a146b;text-align:right;">Rs. ${Number(input.totalAmount || 0).toFixed(2)}</td>
            </tr>
          </table>
          ${input.paymentMethodLabel ? `<p style="margin:8px 0 0 0;font-size:12px;color:#475569;"><strong>Payment:</strong> ${escapeEmailHtml(input.paymentMethodLabel)}</p>` : ''}
          ${input.shippingAddressText ? `<p style="margin:4px 0 0 0;font-size:12px;color:#475569;"><strong>Delivery Address:</strong> ${escapeEmailHtml(input.shippingAddressText)}</p>` : ''}
        </div>

        <div style="margin:20px 0;">
          <a href="${escapeEmailHtml(orderUrl)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#1a146b;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">
            View Order &amp; Invoice
          </a>
        </div>

        <p style="margin:16px 0 0 0;font-size:12px;color:#64748b;line-height:1.5;">
          Need help? Call 9922914315 / 9822438092 or email shubhdeepenterprise@gmail.com.
        </p>
      </div>
    </div>
  </body>
</html>`;

  return {
    subject: subjectByEvent[input.event],
    text: textLines.join('\n'),
    html,
  };
}
