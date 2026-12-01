import { NextRequest, NextResponse } from 'next/server';
import { isStrictValidEmail } from '@/lib/utils/validation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';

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

    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey) {
      const fromAddress =
        process.env.CONTACT_FROM_EMAIL || 'Shubhdeep Marketplace <onboarding@resend.dev>';

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [STORE_EMAIL],
          reply_to: email,
          subject: `New Store Inquiry from ${name}`,
          text: `Name: ${name}\nEmail: ${email}\n\nMessage:\n${message}`,
        }),
      });

      if (!resendRes.ok) {
        const errText = await resendRes.text();
        await logAppEvent({
          level: 'error',
          category: 'contact',
          event: 'contact.resend_failed',
          message: `Resend email failed (${resendRes.status})`,
          requestId: createRequestId(),
          metadata: { status: resendRes.status },
        });
        return NextResponse.json(
          { ok: false, error: `Email delivery failed: ${errText}` },
          { status: 502 }
        );
      }

      await logAppEvent({
        level: 'info',
        category: 'contact',
        event: 'contact.email_sent',
        message: 'Contact inquiry delivered via email',
        requestId: createRequestId(),
        actorEmail: email,
      });

      return NextResponse.json({
        ok: true,
        deliveredViaEmail: true,
        recipient: STORE_EMAIL,
      });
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
