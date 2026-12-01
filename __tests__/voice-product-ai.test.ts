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

  it('rejects unauthenticated and non-admin requests with 401 and handles missing AI keys with 503', async () => {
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
    const noKeyPost = await POST(
      new NextRequest('http://localhost/api/admin/products/voice-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: 'Notebook 100 rupees' }),
      })
    );
    expect(noKeyPost.status).toBe(503);
  });

  it('extracts structured product details via Groq when configured for admin requests', async () => {
    process.env.GROQ_API_KEY = 'gsk_mock_valid_key_987654321';
    mocks.getCurrentUserMock.mockResolvedValue({ id: 'admin-1', email: 'admin@example.com' });
    mocks.isAdminEmailMock.mockResolvedValue(true);
    mocks.getCategoriesMock.mockResolvedValue([{ id: 'cat-1', name: 'Notebooks' }]);

    global.fetch = vi.fn().mockResolvedValue(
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
});
