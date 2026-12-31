import { NextRequest, NextResponse } from 'next/server';
import { isStrictValidEmail } from '@/lib/utils/validation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { sendTransactionalEmail } from '@/lib/utils/emailTransport';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/utils/rateLimit';

const STORE_EMAIL = 'shubhdeepenterprise@gmail.com';
const MAX_NAME_LEN = 120;
const MAX_EMAIL_LEN = 160;
const MAX_MESSAGE_LEN = 4000;

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIpFromHeaders(req.headers);
    const rl = checkRateLimit(`contact:${ip}`, { maxRequests: 6, windowMs: 10 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many inquiries sent recently. Please try again in a few minutes.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const name = String(body?.name || '').replace(/[\r\n]+/g, ' ').trim();
    const email = String(body?.email || '').replace(/[\r\n]+/g, '').trim();
    const message = String(body?.message || '').trim();

    if (name.length < 2 || name.length > MAX_NAME_LEN) {
      return NextResponse.json(
        { ok: false, error: `Please enter your full name (2–${MAX_NAME_LEN} characters).` },
        { status: 400 }
      );
    }

    if (email.length > MAX_EMAIL_LEN || !isStrictValidEmail(email)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Please enter a valid email address (e.g. name@example.com).',
        },
        { status: 400 }
      );
    }

    if (message.length < 5 || message.length > MAX_MESSAGE_LEN) {
      return NextResponse.json(
        { ok: false, error: `Please enter a message (5–${MAX_MESSAGE_LEN} characters).` },
        { status: 400 }
      );
    }

    // Best-effort save to Supabase contact_messages if configured
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const adminSupabase = createAdminClient();
        await adminSupabase.from('contact_messages').insert({
          name,
          email,
          message,
        });
      } catch {
        // Ignore if optional contact_messages table has not been created yet
      }
    }

    const emailResult = await sendTransactionalEmail({
      to: STORE_EMAIL,
      replyTo: email,
      subject: `New Store Inquiry from ${name}`,
      text: `Name: ${name}\nEmail: ${email}\n\nMessage:\n${message}`,
    });

    if (emailResult.sent) {
      await logAppEvent({
        level: 'info',
        category: 'contact',
        event: 'contact.email_sent',
        message: `Contact inquiry delivered via ${emailResult.provider}`,
        requestId: createRequestId(),
        actorEmail: email,
        metadata: { provider: emailResult.provider, fallbackUsed: emailResult.fallbackUsed },
      });

      return NextResponse.json({
        ok: true,
        deliveredViaEmail: true,
        provider: emailResult.provider,
        recipient: STORE_EMAIL,
      });
    }

    if (emailResult.error && emailResult.skipped !== 'no_provider_configured') {
      await logAppEvent({
        level: 'error',
        category: 'contact',
        event: 'contact.email_failed',
        message: `Email delivery failed: ${emailResult.error}`,
        requestId: createRequestId(),
      });
      return NextResponse.json(
        { ok: false, error: `Email delivery failed: ${emailResult.error}` },
        { status: 502 }
      );
    }

    await logAppEvent({
      level: 'info',
      category: 'contact',
      event: 'contact.inquiry_logged',
      message: 'Contact inquiry recorded (email transport fallback)',
      requestId: createRequestId(),
      actorEmail: email,
    });

    const subject = encodeURIComponent(`Store Inquiry from ${name}`);
    const bodyText = encodeURIComponent(
      `Name: ${name}\nEmail: ${email}\n\nMessage:\n${message}`
    );

    return NextResponse.json({
      ok: true,
      deliveredViaEmail: false,
      recipient: STORE_EMAIL,
      mailtoUrl: `mailto:${STORE_EMAIL}?subject=${subject}&body=${bodyText}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || 'Failed to submit inquiry' },
      { status: 500 }
    );
  }
}
