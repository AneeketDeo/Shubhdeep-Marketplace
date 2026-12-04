import { NextRequest, NextResponse } from 'next/server';
import { isStrictValidEmail } from '@/lib/utils/validation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { sendTransactionalEmail } from '@/lib/utils/emailTransport';

const STORE_EMAIL = 'shubhdeepenterprise@gmail.com';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body?.name || '').trim();
    const email = String(body?.email || '').trim();
    const message = String(body?.message || '').trim();

    if (name.length < 2) {
      return NextResponse.json(
        { ok: false, error: 'Please enter your full name (at least 2 characters).' },
        { status: 400 }
      );
    }

    if (!isStrictValidEmail(email)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Please enter a valid email address (e.g. name@example.com).',
        },
        { status: 400 }
      );
    }

    if (message.length < 5) {
      return NextResponse.json(
        { ok: false, error: 'Please enter a message (at least 5 characters).' },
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
