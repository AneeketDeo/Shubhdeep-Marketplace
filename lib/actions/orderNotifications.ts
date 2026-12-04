import { createAdminClient } from '@/lib/supabase/admin';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import {
  OrderEmailEvent,
  OrderEmailItem,
  buildOrderNotificationEmail,
} from '@/lib/utils/orderEmails';
import { isStrictValidEmail } from '@/lib/utils/validation';
import { sendTransactionalEmail } from '@/lib/utils/emailTransport';

export type DispatchOrderEmailParams = {
  event: OrderEmailEvent;
  orderId: string;
  userId?: string | null;
  recipientEmail?: string | null;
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
};

async function resolveRecipientEmail(
  explicitEmail?: string | null,
  userId?: string | null
): Promise<string | null> {
  const cleanedExplicit = (explicitEmail || '').trim();
  if (cleanedExplicit && isStrictValidEmail(cleanedExplicit)) {
    return cleanedExplicit;
  }

  if (
    userId &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    try {
      const adminSupabase = createAdminClient();
      const authAdmin = (
        adminSupabase as unknown as {
          auth?: {
            admin?: {
              getUserById?: (
                id: string
              ) => Promise<{ data?: { user?: { email?: string | null } } }>;
            };
          };
        }
      ).auth?.admin;

      if (typeof authAdmin?.getUserById === 'function') {
        const res = await authAdmin.getUserById(userId);
        const found = (res?.data?.user?.email || '').trim();
        if (found && isStrictValidEmail(found)) {
          return found;
        }
      }
    } catch {
      // Fallback safely when auth admin API is unavailable or mocked
    }
  }

  return null;
}

export async function sendOrderLifecycleEmail(
  params: DispatchOrderEmailParams
): Promise<{
  sent: boolean;
  provider?: 'gmail' | 'resend';
  skipped?: string;
  error?: string;
  recipient?: string;
}> {
  const requestId = createRequestId();

  try {
    const recipient = await resolveRecipientEmail(
      params.recipientEmail,
      params.userId
    );
    if (!recipient) {
      await logAppEvent({
        level: 'info',
        category: 'order',
        event: 'order.email_skipped',
        message: `Order ${params.orderId.slice(0, 8)} ${params.event} email skipped (no recipient email found)`,
        requestId,
        metadata: { orderId: params.orderId, emailEvent: params.event },
      });
      return { sent: false, skipped: 'no_recipient' };
    }

    const emailContent = buildOrderNotificationEmail({
      event: params.event,
      orderId: params.orderId,
      customerName: params.customerName,
      totalAmount: params.totalAmount,
      paymentMethodLabel: params.paymentMethodLabel,
      items: params.items,
      shippingAddressText: params.shippingAddressText,
      courierPartner: params.courierPartner,
      trackingNumber: params.trackingNumber,
      trackingUrl: params.trackingUrl,
      estimatedDelivery: params.estimatedDelivery,
      cancellationComment: params.cancellationComment,
      cancelledBy: params.cancelledBy,
    });

    const result = await sendTransactionalEmail({
      to: recipient,
      replyTo: 'shubhdeepenterprise@gmail.com',
      subject: emailContent.subject,
      text: emailContent.text,
      html: emailContent.html,
    });

    if (result.skipped === 'no_provider_configured') {
      await logAppEvent({
        level: 'info',
        category: 'order',
        event: 'order.email_simulated',
        message: `Order ${params.orderId.slice(0, 8)} ${params.event} notification logged (no email transport configured)`,
        requestId,
        actorEmail: recipient,
        metadata: {
          orderId: params.orderId,
          emailEvent: params.event,
          subject: emailContent.subject,
          hasCancellationComment: Boolean(params.cancellationComment),
        },
      });
      return { sent: false, skipped: 'no_provider_configured', recipient };
    }

    if (!result.sent) {
      await logAppEvent({
        level: 'warn',
        category: 'order',
        event: 'order.email_failed',
        message: `Failed sending ${params.event} email for order ${params.orderId.slice(0, 8)}: ${result.error || 'Unknown error'}`,
        requestId,
        actorEmail: recipient,
        metadata: { provider: result.provider, detail: result.error },
      });
      return { sent: false, provider: result.provider, error: result.error, recipient };
    }

    await logAppEvent({
      level: 'info',
      category: 'order',
      event: `order.email_${params.event}_sent`,
      message: `Sent ${params.event} email via ${result.provider} to ${recipient} for order ${params.orderId.slice(0, 8)}`,
      requestId,
      actorEmail: recipient,
      metadata: {
        orderId: params.orderId,
        emailEvent: params.event,
        provider: result.provider,
        fallbackUsed: result.fallbackUsed,
        hasCancellationComment: Boolean(params.cancellationComment),
      },
    });

    return { sent: true, provider: result.provider, recipient };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unexpected email delivery error';
    return { sent: false, error: message };
  }
}
