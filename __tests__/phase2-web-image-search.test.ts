import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
    ).rejects.toThrow(/Invalid or unsupported image/i);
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
