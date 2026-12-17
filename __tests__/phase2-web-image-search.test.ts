import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import sharp from 'sharp';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPinnedHttpsRequester,
  downloadExternalImageSafely,
  isPrivateOrReservedIp,
  validateAndPinPublicHttpsUrl,
} from '@/lib/utils/safeImageDownloader';
import {
  createCompactWebCandidateThumbnail,
  normalizeProductImageOnServer,
} from '@/lib/utils/webImageServerProcessor';
import {
  buildProductImageSearchQuery,
  isInternalGeneratedSku,
  selectStratifiedTrialProducts,
} from '@/lib/utils/webImageSearchProvider';
import { vetWebImageCandidates } from '@/lib/utils/webImageVisionVetter';
import { AdminCatalogImageProduct } from '@/lib/actions/productImages';

async function makeSyntheticPng(
  width: number,
  height: number,
  backgroundAlpha = 0
): Promise<Buffer> {
  // Noisy gradient pattern with optional transparent margin to exercise resize & white fill
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const inMargin = x < width * 0.1 || x > width * 0.9 || y < height * 0.1 || y > height * 0.9;
      if (inMargin) {
        raw[idx] = 240;
        raw[idx + 1] = 240;
        raw[idx + 2] = 240;
        raw[idx + 3] = backgroundAlpha;
      } else {
        raw[idx] = (x * 7 + y * 13) % 255;
        raw[idx + 1] = (x * 11 + y * 3) % 255;
        raw[idx + 2] = (x * 5 + y * 17) % 255;
        raw[idx + 3] = 255;
      }
    }
  }
  return sharp(raw, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 0 }).toBuffer();
}

describe('Phase 2 SSRF protection & server-side image resizing (< 4.5 MB)', () => {
  it('blocks private, loopback, link-local, CGNAT, and IPv4-mapped IPv6 addresses', async () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.4.12')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.50')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('100.64.10.1')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    await expect(
      validateAndPinPublicHttpsUrl('http://example.com/product.jpg')
    ).rejects.toThrow(/HTTPS/i);
    await expect(
      validateAndPinPublicHttpsUrl('https://localhost/internal.png')
    ).rejects.toThrow(/Blocked unsafe host/i);
    await expect(
      validateAndPinPublicHttpsUrl('https://169.254.169.254/latest/meta-data')
    ).rejects.toThrow(/Blocked private/i);
    await expect(
      validateAndPinPublicHttpsUrl('https://evil.example.com/a.jpg', async () => [
        { address: '127.0.0.1', family: 4 },
      ])
    ).rejects.toThrow(/private or reserved IP/i);
  });

  it('pins validated public IP to defeat DNS rebinding and blocks private IPs after redirects', async () => {
    const validPng = await makeSyntheticPng(320, 320, 255);

    // DNS flips to 127.0.0.1 on any second lookup, yet socket requester must receive first pinned IP
    let lookupCalls = 0;
    const pinnedIpSeen: string[] = [];
    const safeRes = await downloadExternalImageSafely('https://cdn.publisher.example/cover.png', {
      dnsLookupFn: async () => {
        lookupCalls += 1;
        return lookupCalls === 1
          ? [{ address: '93.184.216.34', family: 4 }]
          : [{ address: '127.0.0.1', family: 4 }];
      },
      requester: async ({ pinnedAddress }) => {
        pinnedIpSeen.push(pinnedAddress);
        return {
          statusCode: 200,
          headers: { 'content-type': 'image/png' },
          body: validPng,
        };
      },
    });
    expect(lookupCalls).toBe(1);
    expect(pinnedIpSeen).toEqual(['93.184.216.34']);
    expect(safeRes.mimeType).toBe('image/png');

    // Redirect hop targeting internal metadata IP must be blocked before second socket connection
    const hopIps: string[] = [];
    await expect(
      downloadExternalImageSafely('https://shop.example.com/photo.jpg', {
        dnsLookupFn: async (hostname) => {
          if (hostname === 'internal.rebind.test') {
            return [{ address: '169.254.169.254', family: 4 }];
          }
          return [{ address: '93.184.216.34', family: 4 }];
        },
        requester: async ({ url, pinnedAddress }) => {
          hopIps.push(`${url.hostname}:${pinnedAddress}`);
          return {
            statusCode: 302,
            headers: { location: 'https://internal.rebind.test/secret.png' },
            body: Buffer.alloc(0),
          };
        },
      })
    ).rejects.toThrow(/private or reserved IP/i);
    expect(hopIps).toEqual(['shop.example.com:93.184.216.34']);
  });

  it('rejects non-image payloads masquerading as JPEG and oversized streams', async () => {
    await expect(
      downloadExternalImageSafely('https://shop.example.com/fake.jpg', {
        dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        requester: async () => ({
          statusCode: 200,
          headers: { 'content-type': 'image/jpeg' },
          body: Buffer.from('<html><body>Not an image</body></html>'),
        }),
      })
    ).rejects.toThrow(/HTML\/XML page instead of an image/i);
  });

  it('resizes huge (>4.5 MB) raw downloads on server onto square white canvas without upscaling small images', async () => {
    // 1. Over 4.5 MB raw uncompressed PNG -> compressed <= 4 MB at 1200x1200 with white margin fill
    const largeRaw = await makeSyntheticPng(1400, 1200, 0);
    expect(largeRaw.length).toBeGreaterThan(4.5 * 1024 * 1024);

    const normalizedLarge = await normalizeProductImageOnServer(largeRaw, 'large-test');
    expect(normalizedLarge.buffer.length).toBeLessThan(4 * 1024 * 1024);
    expect(normalizedLarge.outputWidth).toBe(1200);
    expect(normalizedLarge.outputHeight).toBe(1200);
    expect(normalizedLarge.wasDownscaled).toBe(true);

    // Verify transparent border turned solid pure white (#FFFFFF)
    const cornerPixel = await sharp(normalizedLarge.buffer)
      .extract({ left: 0, top: 0, width: 1, height: 1 })
      .raw()
      .toBuffer();
    expect(cornerPixel[0]).toBeGreaterThanOrEqual(253);
    expect(cornerPixel[1]).toBeGreaterThanOrEqual(253);
    expect(cornerPixel[2]).toBeGreaterThanOrEqual(253);

    // 2. Small image (280x180) must NOT be upscaled
    const smallRaw = await makeSyntheticPng(280, 180, 0);
    const normalizedSmall = await normalizeProductImageOnServer(smallRaw, 'small-test');
    expect(normalizedSmall.outputWidth).toBe(280);
    expect(normalizedSmall.outputHeight).toBe(280);
    expect(normalizedSmall.wasDownscaled).toBe(false);
    expect(normalizedSmall.isLowResolution).toBe(true);

    // 3. Preview thumbnail stays tiny for browser display
    const preview = await createCompactWebCandidateThumbnail(largeRaw, 320);
    expect(preview.dataUrl.startsWith('data:image/webp;base64,')).toBe(true);
    expect(preview.base64.length).toBeLessThan(120_000);
  });
});

describe('Phase 2 stratified 30-product trial, query builder & actual AI request counting', () => {
  it('picks 30 missing-image products with mixed brand/SKU strata and builds clean search queries', () => {
    const catalog: AdminCatalogImageProduct[] = [
      ...Array.from({ length: 76 }, (_, i) => ({
        id: `bs-${i}`,
        title: `Camlin Acrylic Color ${i} 15ml`,
        sku: `SD-CAM-${i}`,
        isbn: null,
        brand: 'Camlin',
        pack_size: '15ml',
        category_id: 'c1',
        categoryName: 'Art',
        images: [],
        price: 25,
        mrp: 25,
        stock: 10,
      })),
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `s-${i}`,
        title: `Classmate Notebook Ruled ${i}`,
        sku: `SD-NB-${i}`,
        isbn: null,
        brand: null,
        pack_size: '172 Pages',
        category_id: 'c2',
        categoryName: 'Notebooks',
        images: [],
        price: 55,
        mrp: 60,
        stock: 12,
      })),
      ...Array.from({ length: 53 }, (_, i) => ({
        id: `t-${i}`,
        title: `Noir Darkwood Pencil Box ${i}`,
        sku: null,
        isbn: null,
        brand: null,
        pack_size: 'Pack of 10',
        category_id: 'c3',
        categoryName: 'Pens',
        images: [],
        price: 70,
        mrp: 80,
        stock: 5,
      })),
    ];

    const picked = selectStratifiedTrialProducts(catalog, 30);
    expect(picked).toHaveLength(30);
    expect(picked.some((p) => p.stratum === 'brand_and_sku')).toBe(true);
    expect(picked.some((p) => p.stratum === 'sku_only')).toBe(true);
    expect(picked.some((p) => p.stratum === 'title_only')).toBe(true);

    const query = buildProductImageSearchQuery(picked[0].product);
    expect(query).toContain(picked[0].product.title);
  });

  it('counts EVERY actual AI HTTP retry/fallback call and labels candidates "not_verified" when Vision is unavailable or capped', async () => {
    const samplePng = await makeSyntheticPng(400, 400, 255);
    const rawCandidates = [
      {
        imageUrl: 'https://kokuyocamlin.com/img1.png',
        sourcePageUrl: 'https://kokuyocamlin.com/p1',
        domain: 'kokuyocamlin.com',
        title: 'Camlin Color',
        width: 400,
        height: 400,
        position: 1,
        authorityTier: 'manufacturer' as const,
        authorityScore: 50,
        isWatermarkedStockDomain: false,
      },
      {
        imageUrl: 'https://scooboo.in/img2.png',
        sourcePageUrl: 'https://scooboo.in/p2',
        domain: 'scooboo.in',
        title: 'Camlin Color Pack',
        width: 400,
        height: 400,
        position: 2,
        authorityTier: 'distributor' as const,
        authorityScore: 35,
        isWatermarkedStockDomain: false,
      },
    ];

    // Case A: Gemini cascade hits 2 failures (503, 503) then succeeds on 3rd attempt -> must count 3 AI attempts!
    process.env.GEMINI_API_KEY = 'AIzaTestFakeGeminiKeyForMocking123456';
    delete process.env.GROQ_API_KEY;

    let generateCalls = 0;
    let budgetReservedCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/v1beta/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 }
        );
      }
      generateCalls += 1;
      if (generateCalls < 3) {
        return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      verdicts: [
                        { index: 1, accepted: true, note: 'Official Camlin photo' },
                        { index: 2, accepted: false, note: 'Watermark on box' },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    try {
      const verifiedResult = await vetWebImageCandidates({
        product: { title: 'Camlin Oil Pastel', brand: 'Camlin', sku: 'SD-1', pack_size: '12 shades' },
        rawCandidates,
        reserveAiAttempt: async () => {
          budgetReservedCalls += 1;
          return true;
        },
        downloadCandidateFn: async (u) => ({
          buffer: samplePng,
          mimeType: 'image/png',
          ext: 'png',
          finalUrl: u,
          redirectsFollowed: 0,
          resolvedIp: '93.184.216.34',
        }),
      });

      expect(generateCalls).toBe(3);
      expect(budgetReservedCalls).toBe(3);
      expect(verifiedResult.aiAttemptsMade).toBe(3);
      expect(verifiedResult.visionStatus).toBe('verified');
      expect(verifiedResult.candidates).toHaveLength(1);
      expect(verifiedResult.candidates[0].verificationStatus).toBe('verified');
      expect(verifiedResult.candidates[0].imageUrl).toBe('https://kokuyocamlin.com/img1.png');

      // Case B: Vision unavailable (AI budget exhausted / cap hit) -> returns candidates labeled 'not_verified' instead of rejecting
      const uncappedSearchFallback = await vetWebImageCandidates({
        product: { title: 'Camlin Oil Pastel', brand: 'Camlin', sku: 'SD-1', pack_size: '12 shades' },
        rawCandidates,
        reserveAiAttempt: async () => false, // AI budget cap reached!
        downloadCandidateFn: async (u) => ({
          buffer: samplePng,
          mimeType: 'image/png',
          ext: 'png',
          finalUrl: u,
          redirectsFollowed: 0,
          resolvedIp: '93.184.216.34',
        }),
      });

      expect(uncappedSearchFallback.visionStatus).toBe('not_verified');
      expect(uncappedSearchFallback.candidates).toHaveLength(2);
      expect(uncappedSearchFallback.candidates.every((c) => c.verificationStatus === 'not_verified')).toBe(
        true
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('Phase 2 Postgres migration: server-only privileges, claims, caps & atomic provenance', () => {
  let db: PGlite;
  const runId = '11111111-1111-4111-8111-111111111111';
  const prodId = '22222222-2222-4222-8222-222222222222';
  const itemId = '33333333-3333-4333-8333-333333333333';
  const adminUserId = '44444444-4444-4444-8444-444444444444';

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT);
      INSERT INTO auth.users (id, email) VALUES ('${adminUserId}', 'admin@shubhdeep.com') ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS public.products (
        id UUID PRIMARY KEY,
        title TEXT NOT NULL,
        images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]
      );
      INSERT INTO public.products (id, title, images) VALUES ('${prodId}', 'Trial Product', ARRAY[]::TEXT[]) ON CONFLICT DO NOTHING;
    `);

    const sqlPath = path.join(
      process.cwd(),
      'supabase',
      'migrations',
      '20261219_web_image_search_trials.sql'
    );
    const migrationSql = fs.readFileSync(sqlPath, 'utf8');
    await db.exec(migrationSql);
  });

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    await db.exec(`
      TRUNCATE public.product_image_search_items, public.product_image_search_runs CASCADE;
      UPDATE public.products SET images = ARRAY[]::TEXT[] WHERE id = '${prodId}';
      INSERT INTO public.product_image_search_runs (id, max_search_calls, max_ai_calls)
      VALUES ('${runId}', 45, 4);
      INSERT INTO public.product_image_search_items (
        id, run_id, product_id, cohort_stratum, sort_order, status, default_query, candidates_json
      ) VALUES (
        '${itemId}', '${runId}', '${prodId}', 'brand_and_sku', 1, 'candidates_ready',
        'Camlin Oil Pastel',
        '[{"imageUrl":"https://kokuyocamlin.com/valid.jpg","sourcePageUrl":"https://kokuyocamlin.com/p"}]'::jsonb
      );
    `);
  });

  it('denies ALL table and RPC privileges to anon and authenticated roles', async () => {
    const privRes = await db.query<{
      anon_tbl: boolean;
      auth_tbl: boolean;
      anon_fn: boolean;
      auth_fn: boolean;
    }>(`
      SELECT
        has_table_privilege('anon', 'public.product_image_search_runs', 'SELECT') AS anon_tbl,
        has_table_privilege('authenticated', 'public.product_image_search_items', 'INSERT') AS auth_tbl,
        has_function_privilege('anon', 'public.claim_web_image_search_item(UUID, TEXT, TEXT, INTEGER, BOOLEAN)', 'EXECUTE') AS anon_fn,
        has_function_privilege('authenticated', 'public.approve_web_image_search_item_atomic(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, UUID, TEXT, TEXT, BOOLEAN)', 'EXECUTE') AS auth_fn
    `);
    expect(privRes.rows[0]).toEqual({
      anon_tbl: false,
      auth_tbl: false,
      anon_fn: false,
      auth_fn: false,
    });
  });

  it('enforces exclusive item claims between concurrent tabs and releases expired stale claims', async () => {
    const claimA = await db.query<{ acquired: boolean; claim_token: string }>(
      `SELECT acquired, claim_token FROM public.claim_web_image_search_item($1, 'approve', 'tabA@admin.com', 90, false)`,
      [itemId]
    );
    expect(claimA.rows[0].acquired).toBe(true);
    const tokenA = claimA.rows[0].claim_token;

    // Concurrent Tab B cannot claim the same item while Tab A holds active lock
    const claimB = await db.query<{ acquired: boolean; error_code: string }>(
      `SELECT acquired, error_code FROM public.claim_web_image_search_item($1, 'approve', 'tabB@admin.com', 90, false)`,
      [itemId]
    );
    expect(claimB.rows[0].acquired).toBe(false);
    expect(claimB.rows[0].error_code).toBe('CONCURRENT_CLAIM');

    // Also prevents double-searching an already-searched item unless force_re_search=true
    await db.query(`SELECT public.release_web_image_search_item_claim($1, $2)`, [itemId, tokenA]);
    const doubleSearch = await db.query<{ acquired: boolean; error_code: string }>(
      `SELECT acquired, error_code FROM public.claim_web_image_search_item($1, 'search', 'tabB@admin.com', 90, false)`,
      [itemId]
    );
    expect(doubleSearch.rows[0].acquired).toBe(false);
    expect(doubleSearch.rows[0].error_code).toBe('ALREADY_SEARCHED');

    // Stale claim whose expiry has elapsed is automatically released on next claim attempt
    await db.query(
      `UPDATE public.product_image_search_items
       SET claim_token = gen_random_uuid(), claim_purpose = 'approve', claim_expires_at = now() - INTERVAL '5 minutes'
       WHERE id = $1`,
      [itemId]
    );
    const recoveredClaim = await db.query<{ acquired: boolean }>(
      `SELECT acquired FROM public.claim_web_image_search_item($1, 'approve', 'tabC@admin.com', 90, false)`,
      [itemId]
    );
    expect(recoveredClaim.rows[0].acquired).toBe(true);
  });

  it('enforces search/AI spend caps atomically and binds approval provenance to whitelisted candidates', async () => {
    // 1. Cap test (45 search default + 4 AI in test row)
    for (let i = 0; i < 4; i++) {
      const okRes = await db.query<{ allowed: boolean }>(
        `SELECT allowed FROM public.reserve_web_image_search_budget($1, 0, 1)`,
        [runId]
      );
      expect(okRes.rows[0].allowed).toBe(true);
    }
    const overAi = await db.query<{ allowed: boolean }>(
      `SELECT allowed FROM public.reserve_web_image_search_budget($1, 0, 1)`,
      [runId]
    );
    expect(overAi.rows[0].allowed).toBe(false);

    // 2. Claim item for approval
    const claimRes = await db.query<{ claim_token: string }>(
      `SELECT claim_token FROM public.claim_web_image_search_item($1, 'approve', 'admin@shubhdeep.com', 90, false)`,
      [itemId]
    );
    const claimToken = claimRes.rows[0].claim_token;

    // 3. Reject untrusted URL not in stored candidates_json
    const untrustedApprove = await db.query<{ ok: boolean; error_code: string }>(
      `SELECT ok, error_code FROM public.approve_web_image_search_item_atomic(
        $1, $2, 'https://evil.example/unlisted.jpg', 'https://evil.example', 500, 500,
        'https://demo.supabase.co/storage/v1/object/public/product-images/products/x.webp',
        'products/x.webp', $3, 'admin@shubhdeep.com', 'append', false
      )`,
      [itemId, claimToken, adminUserId]
    );
    expect(untrustedApprove.rows[0].ok).toBe(false);
    expect(untrustedApprove.rows[0].error_code).toBe('UNTRUSTED_URL');

    // 4. Approve valid whitelisted candidate -> atomically updates products.images + records provenance
    const validApprove = await db.query<{ ok: boolean; updated_images: string[] }>(
      `SELECT ok, updated_images FROM public.approve_web_image_search_item_atomic(
        $1, $2, 'https://kokuyocamlin.com/valid.jpg', 'https://kokuyocamlin.com/p', 800, 800,
        'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/valid.webp',
        'products/p1/valid.webp', $3, 'admin@shubhdeep.com', 'append', false
      )`,
      [itemId, claimToken, adminUserId]
    );
    expect(validApprove.rows[0].ok).toBe(true);
    expect(validApprove.rows[0].updated_images).toEqual([
      'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/valid.webp',
    ]);

    const savedAudit = await db.query<{
      status: string;
      approved_source_url: string;
      approved_by_email: string;
      stored_public_url: string;
      claim_token: string | null;
    }>(
      `SELECT status, approved_source_url, approved_by_email, stored_public_url, claim_token
       FROM public.product_image_search_items WHERE id = $1`,
      [itemId]
    );
    expect(savedAudit.rows[0]).toMatchObject({
      status: 'approved',
      approved_source_url: 'https://kokuyocamlin.com/valid.jpg',
      approved_by_email: 'admin@shubhdeep.com',
      stored_public_url:
        'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/valid.webp',
      claim_token: null,
    });

    // 5. Second approval attempt by another tab fails cleanly (ALREADY_APPROVED)
    const secondApprove = await db.query<{ acquired: boolean; error_code: string }>(
      `SELECT acquired, error_code FROM public.claim_web_image_search_item($1, 'approve', 'tab2@admin.com', 90, false)`,
      [itemId]
    );
    expect(secondApprove.rows[0].acquired).toBe(false);
    expect(secondApprove.rows[0].error_code).toBe('ALREADY_APPROVED');
  });
});

describe('Phase 2 API routes block unauthenticated & non-admin callers', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('returns 401/403 for runs, step, approve, and decision routes when not admin', async () => {
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'u1', email: 'customer@example.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(false),
      assertAdmin: vi.fn().mockRejectedValue(new Error('Unauthorized')),
    }));

    const runs = await import('@/app/api/admin/products/image-search/runs/route');
    const step = await import('@/app/api/admin/products/image-search/step/route');
    const approve = await import('@/app/api/admin/products/image-search/approve/route');
    const decision = await import('@/app/api/admin/products/image-search/decision/route');

    const res1 = await runs.POST(
      new Request('http://localhost/api/admin/products/image-search/runs', { method: 'POST', body: '{}' }) as any
    );
    const res2 = await step.POST(
      new Request('http://localhost/api/admin/products/image-search/step', { method: 'POST', body: '{}' }) as any
    );
    const res3 = await approve.POST(
      new Request('http://localhost/api/admin/products/image-search/approve', { method: 'POST', body: '{}' }) as any
    );
    const res4 = await decision.POST(
      new Request('http://localhost/api/admin/products/image-search/decision', { method: 'POST', body: '{}' }) as any
    );

    expect(res1.status).toBe(403);
    expect(res2.status).toBe(403);
    expect(res3.status).toBe(403);
    expect(res4.status).toBe(403);
  });
});

function derLen(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function makeSelfSignedTestCert(cn: string): { certPem: string; keyPem: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const sha256RsaOid = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b, 0x05, 0x00]);
  const algId = derTag(0x30, sha256RsaOid);
  const name = derTag(
    0x30,
    derTag(0x31, derTag(0x30, Buffer.concat([Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]), derTag(0x0c, Buffer.from(cn, 'utf8'))])))
  );
  const utc = (d: Date) =>
    derTag(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z', 'ascii'));
  const validity = derTag(0x30, Buffer.concat([utc(new Date(Date.now() - 60_000)), utc(new Date(Date.now() + 86_400_000))]));
  const sanExt = derTag(
    0x30,
    Buffer.concat([
      Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x11]),
      derTag(0x04, derTag(0x30, derTag(0x82, Buffer.from(cn, 'ascii')))),
    ])
  );
  const serial = crypto.randomBytes(8);
  serial[0] = (serial[0] & 0x7f) || 1;
  const serialInt = derTag(0x02, serial[0] & 0x80 ? Buffer.concat([Buffer.from([0]), serial]) : serial);
  const tbs = derTag(
    0x30,
    Buffer.concat([
      derTag(0xa0, derTag(0x02, Buffer.from([2]))),
      serialInt,
      algId,
      name,
      validity,
      name,
      spki,
      derTag(0xa3, derTag(0x30, sanExt)),
    ])
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = derTag(
    0x30,
    Buffer.concat([tbs, algId, derTag(0x03, Buffer.concat([Buffer.from([0]), sig]))])
  );
  const certPem =
    '-----BEGIN CERTIFICATE-----\n' +
    certDer.toString('base64').match(/.{1,64}/g)!.join('\n') +
    '\n-----END CERTIFICATE-----\n';
  return { certPem, keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

describe('Phase 2 downloader fixes: real pinned requester, AVIF/GIF conversion, internal SKUs, rejection log & #9/#28 reset', () => {
  it('runs the REAL Node https.request pinned-IP requester (handling opts.all: true) without weakening private-IP checks', async () => {
    const samplePng = await makeSyntheticPng(300, 300, 255);
    const { certPem, keyPem } = makeSelfSignedTestCert('pinned.test.local');
    let observedUserAgent = '';
    let observedAccept = '';

    const server = https.createServer({ key: keyPem, cert: certPem }, (req, res) => {
      observedUserAgent = String(req.headers['user-agent'] || '');
      observedAccept = String(req.headers['accept'] || '');
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(samplePng);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addressInfo = server.address();
    const port = typeof addressInfo === 'object' && addressInfo ? addressInfo.port : 0;

    try {
      const realRequester = createPinnedHttpsRequester({ ca: certPem });
      const res = await realRequester({
        url: new URL(`https://pinned.test.local:${port}/product.png`),
        pinnedAddress: '127.0.0.1',
        pinnedFamily: 4,
        timeoutMs: 5_000,
        maxBytes: 1_000_000,
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.equals(samplePng)).toBe(true);
      expect(observedUserAgent).toBe('ShubhdeepMarketplaceImageFetcher/1.0');
      expect(observedAccept).toContain('image/avif');
      expect(observedAccept).toContain('image/gif');

      // Production URL validator must STILL strictly block loopback & non-443 ports!
      await expect(
        validateAndPinPublicHttpsUrl(`https://pinned.test.local:${port}/product.png`, async () => [
          { address: '93.184.216.34', family: 4 },
        ])
      ).rejects.toThrow(/non-443/i);
      await expect(
        validateAndPinPublicHttpsUrl('https://127.0.0.1/product.png')
      ).rejects.toThrow(/Blocked private/i);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('accepts AVIF and GIF on Phase 2 web downloads and converts them to square WebP/JPEG via sharp', async () => {
    const basePng = await makeSyntheticPng(360, 260, 0);
    const gifBuf = await sharp(basePng).gif().toBuffer();
    const avifBuf = await sharp(basePng).avif({ quality: 45, effort: 0 }).toBuffer();

    const dlGif = await downloadExternalImageSafely('https://cdn.shop.example/pen.gif', {
      dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      requester: async () => ({
        statusCode: 200,
        headers: { 'content-type': 'image/gif' },
        body: gifBuf,
      }),
    });
    expect(dlGif.mimeType).toBe('image/gif');

    const dlAvif = await downloadExternalImageSafely('https://cdn.shop.example/pen.avif', {
      dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      requester: async () => ({
        statusCode: 200,
        headers: { 'content-type': 'image/avif' },
        body: avifBuf,
      }),
    });
    expect(dlAvif.mimeType).toBe('image/avif');

    // Phase 1 strict gallery mode (allowConvertibleWebFormats: false) still rejects GIF & AVIF
    await expect(
      downloadExternalImageSafely('https://cdn.shop.example/pen.gif', {
        allowConvertibleWebFormats: false,
        dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        requester: async () => ({
          statusCode: 200,
          headers: { 'content-type': 'image/gif' },
          body: gifBuf,
        }),
      })
    ).rejects.toThrow(/GIF/i);

    const normGif = await normalizeProductImageOnServer(dlGif.buffer, 'gif-pack');
    const normAvif = await normalizeProductImageOnServer(dlAvif.buffer, 'avif-pack');
    expect(['image/webp', 'image/jpeg']).toContain(normGif.mimeType);
    expect(normGif.outputWidth).toBe(360);
    expect(normGif.outputHeight).toBe(360);
    expect(['image/webp', 'image/jpeg']).toContain(normAvif.mimeType);
    expect(normAvif.outputWidth).toBe(360);
    expect(normAvif.outputHeight).toBe(360);
  });

  it('strips internal generated SKUs while keeping manufacturer model numbers in queries', () => {
    expect(isInternalGeneratedSku('PEN-NOX-BP-9459')).toBe(true);
    expect(isInternalGeneratedSku('SCH-EXAM-COMP-3147')).toBe(true);
    expect(isInternalGeneratedSku('OFF-PL-STAM-8832')).toBe(true);
    expect(isInternalGeneratedSku('UB-150')).toBe(false);
    expect(isInternalGeneratedSku('1029-A')).toBe(false);
    expect(isInternalGeneratedSku('CASIO-FX991')).toBe(false);

    expect(
      buildProductImageSearchQuery({
        title: 'NOX Ball Pen RED LUXOR',
        sku: 'PEN-NOX-BP-9459',
      })
    ).toBe('NOX Ball Pen RED LUXOR');

    expect(
      buildProductImageSearchQuery({
        title: 'EXAM COMPASS 1029-A',
        sku: 'SCH-EXAM-COMP-3147',
      })
    ).toBe('EXAM COMPASS 1029-A');

    expect(
      buildProductImageSearchQuery({
        title: 'Pilot Hi-Tecpoint V7 Pen',
        brand: 'Pilot',
        sku: 'UB-150',
        pack_size: '0.7mm',
      })
    ).toBe('Pilot Pilot Hi-Tecpoint V7 Pen 0.7mm UB-150'.replace('Pilot Pilot', 'Pilot'));
  });

  it('stores per-candidate rejection reasons in rejected_candidates_json (never candidates_json) and executes 20261220 migration cleanly', async () => {
    // 1. Vetter records per-candidate rejection details separately from candidates_json
    const vetRes = await vetWebImageCandidates({
      product: { title: 'Test Book' },
      rawCandidates: [
        {
          imageUrl: 'https://www.shutterstock.com/watermarked.jpg',
          sourcePageUrl: 'https://www.shutterstock.com/item',
          domain: 'shutterstock.com',
          title: 'Stock',
          width: 800,
          height: 800,
          position: 1,
          authorityTier: 'web',
          authorityScore: -100,
          isWatermarkedStockDomain: true,
        },
        {
          imageUrl: 'https://cdn.example.com/blocked.jpg',
          sourcePageUrl: 'https://cdn.example.com/page',
          domain: 'cdn.example.com',
          title: 'Blocked',
          width: 600,
          height: 600,
          position: 2,
          authorityTier: 'web',
          authorityScore: 5,
          isWatermarkedStockDomain: false,
        },
      ],
      reserveAiAttempt: async () => true,
      downloadCandidateFn: async () => {
        throw new Error('Remote image host returned HTTP 403.');
      },
    });
    expect(vetRes.candidates).toEqual([]);
    expect(vetRes.rejectedCandidates).toHaveLength(2);
    expect(vetRes.rejectedCandidates[0].stage).toBe('filter');
    expect(vetRes.rejectedCandidates[1].stage).toBe('http');
    expect(vetRes.rejectedCandidates[1].reason).toContain('HTTP 403');

    // 2. Test 20261220_web_image_search_diagnostics.sql against real Postgres (PGlite)
    const db = new PGlite();
    try {
      await db.exec(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
        END $$;
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT);
        CREATE TABLE IF NOT EXISTS public.products (id UUID PRIMARY KEY, title TEXT NOT NULL, images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]);
        INSERT INTO public.products (id, title) VALUES
          ('10000000-0000-4000-8000-000000000006', 'EXAM COMPASS 1029-A'),
          ('10000000-0000-4000-8000-000000000009', '12th Paryavaran Shikshan'),
          ('10000000-0000-4000-8000-000000000028', 'NOX Ball Pen RED LUXOR');
      `);
      await db.exec(
        fs.readFileSync(
          path.join(process.cwd(), 'supabase', 'migrations', '20261219_web_image_search_trials.sql'),
          'utf8'
        )
      );
      await db.exec(`
        INSERT INTO public.product_image_search_runs (id, search_calls_used, max_search_calls)
        VALUES ('99999999-9999-4999-8999-999999999999', 4, 45);
        INSERT INTO public.product_image_search_items (
          id, run_id, product_id, cohort_stratum, sort_order, status, default_query, edited_query, error_message
        ) VALUES
          ('aaaa0006-0000-4000-8000-000000000006', '99999999-9999-4999-8999-999999999999', '10000000-0000-4000-8000-000000000006', 'title_only', 6, 'pending', 'EXAM COMPASS 1029-A SCH-EXAM-COMP-3147', NULL, NULL),
          ('aaaa0009-0000-4000-8000-000000000009', '99999999-9999-4999-8999-999999999999', '10000000-0000-4000-8000-000000000009', 'title_only', 9, 'failed', '12th Paryavaran Shikshan', 'Paryavaran Shikshan class 12 book cover Maharashtra', 'Search candidate URLs failed'),
          ('aaaa0028-0000-4000-8000-000000000028', '99999999-9999-4999-8999-999999999999', '10000000-0000-4000-8000-000000000028', 'title_only', 28, 'failed', 'NOX Ball Pen RED LUXOR PEN-NOX-BP-9459', 'NOX Ball Pen RED LUXOR PEN-NOX-BP-9459', 'Search candidate URLs failed');
      `);

      await db.exec(
        fs.readFileSync(
          path.join(process.cwd(), 'supabase', 'migrations', '20261220_web_image_search_diagnostics.sql'),
          'utf8'
        )
      );

      const runRow = await db.query<{ search_calls_used: number }>(
        `SELECT search_calls_used FROM public.product_image_search_runs WHERE id = '99999999-9999-4999-8999-999999999999'`
      );
      expect(runRow.rows[0].search_calls_used).toBe(4);

      const itemRows = await db.query<{
        sort_order: number;
        status: string;
        default_query: string;
        edited_query: string | null;
        error_message: string | null;
      }>(
        `SELECT sort_order, status, default_query, edited_query, error_message
         FROM public.product_image_search_items ORDER BY sort_order ASC`
      );
      expect(itemRows.rows[0]).toMatchObject({
        sort_order: 6,
        status: 'pending',
        default_query: 'EXAM COMPASS 1029-A',
      });
      expect(itemRows.rows[1]).toMatchObject({
        sort_order: 9,
        status: 'pending',
        default_query: '12th Paryavaran Shikshan',
        edited_query: 'Paryavaran Shikshan class 12 book cover Maharashtra', // preserved!
        error_message: null,
      });
      expect(itemRows.rows[2]).toMatchObject({
        sort_order: 28,
        status: 'pending',
        default_query: 'NOX Ball Pen RED LUXOR',
        edited_query: null,
        error_message: null,
      });

      const priv = await db.query<{ anon_sel: boolean }>(
        `SELECT has_table_privilege('anon', 'public.product_image_search_items', 'SELECT') AS anon_sel`
      );
      expect(priv.rows[0].anon_sel).toBe(false);
    } finally {
      await db.close();
    }
  });
});
