import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockInsert } = vi.hoisted(() => ({
  mockInsert: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: () => ({ insert: mockInsert }),
  })),
}));

import { isStrictValidEmail } from '@/lib/utils/validation';
import { POST as contactPost } from '@/app/api/contact/route';

describe('User Side — Contact Strict Email Validation & Inquiry Delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.RESEND_API_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('enforces strict email validation rules', () => {
    expect(isStrictValidEmail('customer@example.com')).toBe(true);
    expect(isStrictValidEmail('first.last+tag@sub.domain.in')).toBe(true);

    expect(isStrictValidEmail('')).toBe(false);
    expect(isStrictValidEmail('invalid')).toBe(false);
    expect(isStrictValidEmail('user@localhost')).toBe(false);
    expect(isStrictValidEmail('user@domain.c')).toBe(false);
    expect(isStrictValidEmail('.user@domain.com')).toBe(false);
    expect(isStrictValidEmail('user..name@domain.com')).toBe(false);
    expect(isStrictValidEmail('user@domain..com')).toBe(false);
    expect(isStrictValidEmail('user name@domain.com')).toBe(false);
  });

  it('rejects invalid email and returns mailto fallback when Resend is unconfigured', async () => {
    const badReq = new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Amit',
        email: 'bad@email',
        message: 'Need bulk quote for 100 notebooks',
      }),
    });
    const badRes = await contactPost(badReq);
    expect(badRes.status).toBe(400);

    const goodReq = new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Amit',
        email: 'amit@example.com',
        message: 'Need bulk quote for 100 notebooks',
      }),
    });
    const goodRes = await contactPost(goodReq);
    const json = await goodRes.json();

    expect(goodRes.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.deliveredViaEmail).toBe(false);
    expect(json.recipient).toBe('shubhdeepenterprise@gmail.com');
    expect(json.mailtoUrl).toContain('mailto:shubhdeepenterprise@gmail.com');
  });

  it('sends email to shubhdeepenterprise@gmail.com via Resend when configured', async () => {
    process.env.RESEND_API_KEY = 're_test_123';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'email_1' }), { status: 200 }));

    const req = new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Neha',
        email: 'neha@example.com',
        message: 'Do you have A4 sketchbooks in stock?',
      }),
    });

    const res = await contactPost(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.deliveredViaEmail).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({ method: 'POST' })
    );

    fetchSpy.mockRestore();
  });
});
