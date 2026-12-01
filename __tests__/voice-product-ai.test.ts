import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  isConfiguredApiKey,
  normalizeExtractedProduct,
  parseAiJsonObject,
} from '@/lib/utils/voiceProductAi';

const mocks = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  isAdminEmailMock: vi.fn(),
  getCategoriesMock: vi.fn(),
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: mocks.getCurrentUserMock,
  isAdminEmail: mocks.isAdminEmailMock,
}));

vi.mock('@/lib/actions/products', () => ({
  getCategories: mocks.getCategoriesMock,
}));

import { GET, POST } from '@/app/api/admin/products/voice-extract/route';

describe('Admin Side: AI Voice Product Assistant', () => {
  const originalGroq = process.env.GROQ_API_KEY;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = '';
    process.env.GEMINI_API_KEY = '';
  });

  afterEach(() => {
    process.env.GROQ_API_KEY = originalGroq;
    process.env.GEMINI_API_KEY = originalGemini;
    global.fetch = originalFetch;
  });

  it('validates API keys, parses fenced LLM JSON, and normalizes product fields safely', () => {
    expect(isConfiguredApiKey('')).toBe(false);
    expect(isConfiguredApiKey('your_groq_api_key')).toBe(false);
    expect(isConfiguredApiKey('gsk_live_test_key_123456')).toBe(true);

    const parsed = parseAiJsonObject(
      '```json\n{"title":"Spiral Notebook","description":"A4 300 pages","price":"120","mrp":"150","stock":30,"category_name":"Notebooks"}\n```'
    );

    const normalized = normalizeExtractedProduct(parsed, [
      { id: 'cat-nb', name: 'Notebooks' },
      { id: 'cat-pen', name: 'Pens' },
    ]);

    expect(normalized.title).toBe('Spiral Notebook');
    expect(normalized.description).toBe('A4 300 pages');
    expect(normalized.price).toBe(120);
    expect(normalized.mrp).toBe(150);
    expect(normalized.stock).toBe(30);
    expect(normalized.category_id).toBe('cat-nb');
    expect(normalized.category_name).toBe('Notebooks');

    // Drops invalid MRP lower than selling price
    const badMrp = normalizeExtractedProduct(
      { title: 'Pen', price: 50, mrp: 30, stock: 5 },
      []
    );
    expect(badMrp.mrp).toBeUndefined();
  });

  it('rejects unauthenticated and non-admin requests with 401 and falls back locally when API keys are absent', async () => {
    mocks.getCurrentUserMock.mockResolvedValueOnce(null);
    const unauthGet = await GET();
    expect(unauthGet.status).toBe(401);

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'u1', email: 'user@example.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(false);
    const nonAdminPost = await POST(
      new NextRequest('http://localhost/api/admin/products/voice-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: 'Notebook 100 rupees' }),
      })
    );
    expect(nonAdminPost.status).toBe(401);

    mocks.getCurrentUserMock.mockResolvedValueOnce({ id: 'admin-1', email: 'admin@example.com' });
    mocks.isAdminEmailMock.mockResolvedValueOnce(true);
    mocks.getCategoriesMock.mockResolvedValueOnce([{ id: 'cat-nb', name: 'Notebooks' }]);
    const noKeyPost = await POST(
      new NextRequest('http://localhost/api/admin/products/voice-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: 'Spiral Notebook, selling price 100 rupees, mrp 130, stock 20, category Notebooks',
        }),
      })
    );
    expect(noKeyPost.status).toBe(200);
    const noKeyJson = await noKeyPost.json();
    expect(noKeyJson.providerUsed).toBe('local-fallback');
    expect(noKeyJson.product.price).toBe(100);
    expect(noKeyJson.product.mrp).toBe(130);
    expect(noKeyJson.product.stock).toBe(20);
    expect(noKeyJson.product.category_id).toBe('cat-nb');
  });

  it('cascades Gemini 404 model deprecation smoothly and falls back cleanly on total AI failure', async () => {
    process.env.GEMINI_API_KEY = 'AIzaMockKey_ValidLength_123456';
    mocks.getCurrentUserMock.mockResolvedValue({ id: 'admin-1', email: 'admin@example.com' });
    mocks.isAdminEmailMock.mockResolvedValue(true);
    mocks.getCategoriesMock.mockResolvedValue([{ id: 'cat-pen', name: 'Pens' }]);

    // First Gemini model returns 404, second returns 200
    let postCalls = 0;
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/v1beta/models?')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-3.8-flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-3.5-flash-lite',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200 }
        );
      }
      postCalls++;
      if (postCalls === 1) {
        return new Response(
          JSON.stringify({ error: { code: 404, message: 'Model deprecated' } }),
          { status: 404 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      title: 'Pilot Gel Pen',
                      description: 'Smooth 0.5mm blue ink pen.',
                      price: 45,
                      mrp: 50,
                      stock: 60,
                      category_id: 'cat-pen',
                      category_name: 'Pens',
                      assistantReply: 'Filled Pilot Gel Pen details.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const okRes = await POST(
      new NextRequest('http://localhost/api/admin/products/voice-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'gemini',
          transcript: 'Pilot Gel Pen price 45 mrp 50 stock 60 Pens',
        }),
      })
    );
    const okJson = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(okJson.providerUsed).toBe('gemini');
    expect(okJson.product.title).toBe('Pilot Gel Pen');

    // If all remote Gemini calls fail with 500, route still smoothly resolves via local-fallback
    global.fetch = vi
      .fn()
      .mockResolvedValue(new Response('Service Unavailable', { status: 503 })) as unknown as typeof fetch;

    const fallbackRes = await POST(
      new NextRequest('http://localhost/api/admin/products/voice-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'gemini',
          transcript: 'Gel Ink Pen price 25 mrp 30 stock 40 category Pens',
        }),
      })
    );
    const fallbackJson = await fallbackRes.json();
    expect(fallbackRes.status).toBe(200);
    expect(fallbackJson.providerUsed).toBe('local-fallback');
    expect(fallbackJson.product.price).toBe(25);
    expect(fallbackJson.product.mrp).toBe(30);
    expect(fallbackJson.product.stock).toBe(40);
  });

  it('extracts structured product details via Groq when configured for admin requests', async () => {
    process.env.GROQ_API_KEY = 'gsk_mock_valid_key_987654321';
    mocks.getCurrentUserMock.mockResolvedValue({ id: 'admin-1', email: 'admin@example.com' });
    mocks.isAdminEmailMock.mockResolvedValue(true);
    mocks.getCategoriesMock.mockResolvedValue([{ id: 'cat-1', name: 'Notebooks' }]);

    global.fetch = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: 'Classmate A4 Notebook',
                  description: 'Smooth ruled pages for students.',
                  price: 95,
                  mrp: 120,
                  stock: 25,
                  category_id: 'cat-1',
                  category_name: 'Notebooks',
                  assistantReply: 'Filled details for Classmate A4 Notebook.',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const req = new NextRequest('http://localhost/api/admin/products/voice-extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'Classmate A4 Notebook price 95 mrp 120 stock 25 notebooks',
      }),
    });

    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.providerUsed).toBe('groq');
    expect(json.product.title).toBe('Classmate A4 Notebook');
    expect(json.product.price).toBe(95);
    expect(json.product.mrp).toBe(120);
    expect(json.product.stock).toBe(25);
    expect(json.product.category_id).toBe('cat-1');
  });

  it('discovers active Groq models dynamically when default llama models are restricted', async () => {
    process.env.GROQ_API_KEY = 'gsk_dynamic_discovery_key_999999';
    mocks.getCurrentUserMock.mockResolvedValue({ id: 'admin-1', email: 'admin@example.com' });
    mocks.isAdminEmailMock.mockResolvedValue(true);
    mocks.getCategoriesMock.mockResolvedValue([{ id: 'cat-1', name: 'Notebooks' }]);

    global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/openai/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'openai/gpt-oss-120b', active: true }],
          }),
          { status: 200 }
        );
      }
      const parsedBody = JSON.parse(String(init?.body || '{}'));
      expect(parsedBody.model).toBe('openai/gpt-oss-120b');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: 'Demo Spiral Book',
                  description: 'High quality ruled notebook.',
                  price: 80,
                  mrp: 100,
                  stock: 15,
                  category_id: 'cat-1',
                  category_name: 'Notebooks',
                  assistantReply: 'Filled Demo Spiral Book details.',
                }),
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const req = new NextRequest('http://localhost/api/admin/products/voice-extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Demo Spiral Book price 80 mrp 100 stock 15' }),
    });

    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.providerUsed).toBe('groq');
    expect(json.modelUsed).toBe('openai/gpt-oss-120b');
    expect(json.product.title).toBe('Demo Spiral Book');
  });
});
