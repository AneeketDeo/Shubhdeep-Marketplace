import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockSendMail, mockCreateTransport, mockGetCurrentUser, mockIsAdminEmail } =
  vi.hoisted(() => ({
    mockSendMail: vi.fn(),
    mockCreateTransport: vi.fn(),
    mockGetCurrentUser: vi.fn(),
    mockIsAdminEmail: vi.fn(),
  }));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: mockCreateTransport.mockImplementation(() => ({
      sendMail: mockSendMail,
    })),
  },
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: mockGetCurrentUser,
  isAdminEmail: mockIsAdminEmail,
}));

import {
  getEmailTransportStatus,
  resolveEmailProviderOrder,
  sendTransactionalEmail,
} from '@/lib/utils/emailTransport';
import { GET as emailStatusGet } from '@/app/api/admin/email-status/route';
import { POST as contactPost } from '@/app/api/contact/route';

describe('Dual Email Transport — Google Gmail App Password SMTP & Resend Fallback', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.EMAIL_PROVIDER;
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    delete process.env.GMAIL_FROM_NAME;
    delete process.env.RESEND_API_KEY;
    delete process.env.CONTACT_FROM_EMAIL;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('prefers Gmail SMTP in auto mode when configured and allows explicit provider switching', () => {
    expect(resolveEmailProviderOrder()).toEqual([]);

    process.env.RESEND_API_KEY = 're_live_123456';
    expect(resolveEmailProviderOrder()).toEqual(['resend']);

    process.env.GMAIL_USER = 'shubhdeepenterprise@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
    expect(resolveEmailProviderOrder()).toEqual(['gmail', 'resend']);

    process.env.EMAIL_PROVIDER = 'resend';
    expect(resolveEmailProviderOrder()).toEqual(['resend', 'gmail']);

    const status = getEmailTransportStatus();
    expect(status).toEqual({
      preference: 'resend',
      gmailConfigured: true,
      resendConfigured: true,
      activeOrder: ['resend', 'gmail'],
    });
  });

  it('sends transactional email via Gmail SMTP with space-stripped Google App Password', async () => {
    process.env.GMAIL_USER = 'shubhdeepenterprise@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
    process.env.GMAIL_FROM_NAME = 'Shubhdeep Store';
    mockSendMail.mockResolvedValueOnce({ messageId: '<msg-1@gmail.com>' });

    const res = await sendTransactionalEmail({
      to: 'customer@example.com',
      replyTo: 'shubhdeepenterprise@gmail.com',
      subject: 'Order Confirmed (#ORD123)',
      text: 'Your order is confirmed.',
      html: '<p>Your order is confirmed.</p>',
    });

    expect(res).toEqual({ sent: true, provider: 'gmail', fallbackUsed: false });
    expect(mockCreateTransport).toHaveBeenCalledWith({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: 'shubhdeepenterprise@gmail.com',
        pass: 'abcdefghijklmnop',
      },
    });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Shubhdeep Store" <shubhdeepenterprise@gmail.com>',
        to: 'customer@example.com',
        subject: 'Order Confirmed (#ORD123)',
      })
    );
  });

  it('automatically falls back to Gmail SMTP when Resend fails (e.g. unverified domain 403)', async () => {
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_test_12345';
    process.env.GMAIL_USER = 'shubhdeepenterprise@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'wxyz abcd efgh ijkl';

    global.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ message: 'You can only send testing emails to your own email address' }),
        { status: 403 }
      );
    }) as unknown as typeof fetch;
    mockSendMail.mockResolvedValueOnce({ messageId: '<fallback-ok@gmail.com>' });

    const req = new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Kiran',
        email: 'kiran@example.com',
        message: 'Do you ship notebooks to Mumbai?',
      }),
    });
    const contactRes = await contactPost(req);
    const json = await contactRes.json();

    expect(contactRes.status).toBe(200);
    expect(json.deliveredViaEmail).toBe(true);
    expect(json.provider).toBe('gmail');
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  it('protects /api/admin/email-status behind admin authentication', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null);
    const unauth = await emailStatusGet();
    expect(unauth.status).toBe(401);

    mockGetCurrentUser.mockResolvedValueOnce({ id: 'a1', email: 'admin@shubhdeep.com' });
    mockIsAdminEmail.mockResolvedValueOnce(true);
    process.env.GMAIL_USER = 'shubhdeepenterprise@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';

    const authRes = await emailStatusGet();
    expect(authRes.status).toBe(200);
    expect(await authRes.json()).toMatchObject({
      gmailConfigured: true,
      resendConfigured: false,
      activeOrder: ['gmail'],
    });
  });
});
