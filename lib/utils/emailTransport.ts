import nodemailer from 'nodemailer';

export type EmailProviderId = 'gmail' | 'resend';
export type EmailProviderPreference = 'auto' | EmailProviderId;

export type SendEmailPayload = {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};

export type SendEmailResult = {
  sent: boolean;
  provider?: EmailProviderId;
  fallbackUsed?: boolean;
  skipped?: 'no_provider_configured';
  error?: string;
};

function isConfiguredSecret(val?: string | null): boolean {
  const trimmed = (val || '').trim();
  if (!trimmed) return false;
  if (/^(your_|replace_with_|example)/i.test(trimmed)) return false;
  return true;
}

export function hasResendConfig(): boolean {
  return isConfiguredSecret(process.env.RESEND_API_KEY);
}

export function hasGmailConfig(): boolean {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  return isConfiguredSecret(user) && user.includes('@') && isConfiguredSecret(pass);
}

export function getEmailProviderPreference(): EmailProviderPreference {
  const raw = (process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase();
  if (raw === 'gmail' || raw === 'resend') return raw;
  return 'auto';
}

export function resolveEmailProviderOrder(): EmailProviderId[] {
  const pref = getEmailProviderPreference();
  const gmailReady = hasGmailConfig();
  const resendReady = hasResendConfig();

  const order: EmailProviderId[] = [];
  if (pref === 'resend') {
    if (resendReady) order.push('resend');
    if (gmailReady) order.push('gmail');
  } else {
    // 'gmail' or 'auto': prefer Gmail App Password when configured (ideal while domain isn't verified on Resend),
    // or Resend when only RESEND_API_KEY is set.
    if (gmailReady) order.push('gmail');
    if (resendReady) order.push('resend');
  }
  return order;
}

export function getEmailTransportStatus() {
  return {
    preference: getEmailProviderPreference(),
    gmailConfigured: hasGmailConfig(),
    resendConfigured: hasResendConfig(),
    activeOrder: resolveEmailProviderOrder(),
  };
}

async function sendViaResend(payload: SendEmailPayload): Promise<{ ok: boolean; error?: string }> {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const fromAddress =
    process.env.CONTACT_FROM_EMAIL || 'Shubhdeep Marketplace <onboarding@resend.dev>';
  const toList = Array.isArray(payload.to) ? payload.to : [payload.to];

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromAddress,
      to: toList,
      ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
      subject: payload.subject,
      text: payload.text,
      ...(payload.html ? { html: payload.html } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return {
      ok: false,
      error: `Resend HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
    };
  }

  return { ok: true };
}

async function sendViaGmail(payload: SendEmailPayload): Promise<{ ok: boolean; error?: string }> {
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const appPassword = (process.env.GMAIL_APP_PASSWORD || '')
    .replace(/\s+/g, '')
    .trim();
  const displayName =
    (process.env.GMAIL_FROM_NAME || 'Shubhdeep Marketplace').trim();
  const toList = Array.isArray(payload.to) ? payload.to : [payload.to];

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: gmailUser,
      pass: appPassword,
    },
  });

  await transporter.sendMail({
    from: `"${displayName.replace(/"/g, '')}" <${gmailUser}>`,
    to: toList.join(', '),
    ...(payload.replyTo ? { replyTo: payload.replyTo } : {}),
    subject: payload.subject,
    text: payload.text,
    ...(payload.html ? { html: payload.html } : {}),
  });

  return { ok: true };
}

export async function sendTransactionalEmail(
  payload: SendEmailPayload
): Promise<SendEmailResult> {
  const providers = resolveEmailProviderOrder();
  if (providers.length === 0) {
    return { sent: false, skipped: 'no_provider_configured' };
  }

  const errors: string[] = [];

  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    try {
      const outcome =
        provider === 'gmail'
          ? await sendViaGmail(payload)
          : await sendViaResend(payload);

      if (outcome.ok) {
        return {
          sent: true,
          provider,
          fallbackUsed: i > 0,
        };
      }

      if (outcome.error) {
        errors.push(`${provider}: ${outcome.error}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Transport error';
      errors.push(`${provider}: ${msg}`);
    }
  }

  return {
    sent: false,
    provider: providers[0],
    error: errors.join(' | ') || 'Email delivery failed',
  };
}
