import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ROUTE_MAP,
  buildGeminiLiveHarnessSystemInstruction,
  DEFAULT_GEMINI_LIVE_MODEL,
  getHarnessCommandPolicyEntry,
  HARNESS_ALLOWED_COMMANDS,
  HARNESS_ALLOWED_DECLARATIONS,
  HARNESS_COMMAND_CATALOG,
  HARNESS_SENSITIVE_BLOCKED_COMMANDS,
  isSensitiveHarnessCommand,
  matchCategoryOption,
} from '@/lib/utils/geminiLiveHarness';
import {
  CascadingImageSearchProvider,
  NoWebImageSearchProviderError,
  SearchProviderRateLimitError,
} from '@/lib/utils/webImageSearchProvider';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  downsampleFloat32,
  float32ToInt16Pcm,
  int16PcmToFloat32,
} from '@/lib/utils/liveAudioBridge';

describe('Gemini 4 Live Harness: explicit sensitive vs non-sensitive command categorization', () => {
  it('explicitly classifies every command cleanly and omits all sensitive tools from Gemini declarations', () => {
    expect(DEFAULT_GEMINI_LIVE_MODEL).toBe('gemini-4-live');
    expect(Object.keys(ADMIN_ROUTE_MAP).length).toBeGreaterThanOrEqual(9);

    const sensitiveExpected = [
      'delete_product',
      'bulk_delete_products',
      'delete_category',
      'cancel_order',
      'update_order_status',
      'mark_order_paid',
      'update_store_settings',
      'update_product_price',
      'bulk_create_products',
      'import_invoice_products',
      'trigger_invoice_cleanup',
      'prune_application_logs',
      'delete_product_image',
      'approve_web_image',
    ];

    for (const cmd of sensitiveExpected) {
      const entry = getHarnessCommandPolicyEntry(cmd);
      expect(entry).not.toBeNull();
      expect(entry?.sensitivity).toBe('sensitive');
      expect(entry?.allowedInHarness).toBe(false);
      expect(isSensitiveHarnessCommand(cmd)).toBe(true);
    }

    const declaredNames = new Set(HARNESS_ALLOWED_DECLARATIONS.map((d) => d.name));
    for (const blocked of HARNESS_SENSITIVE_BLOCKED_COMMANDS) {
      expect(declaredNames.has(blocked.name)).toBe(false);
    }
    for (const allowed of HARNESS_ALLOWED_COMMANDS) {
      expect(allowed.sensitivity).toBe('non_sensitive');
      expect(isSensitiveHarnessCommand(allowed.name)).toBe(false);
    }

    // Fail closed for unregistered arbitrary command names
    expect(isSensitiveHarnessCommand('drop_database')).toBe(true);
    expect(HARNESS_COMMAND_CATALOG.length).toBe(
      HARNESS_ALLOWED_COMMANDS.length + HARNESS_SENSITIVE_BLOCKED_COMMANDS.length
    );

    const sysPrompt = buildGeminiLiveHarnessSystemInstruction();
    expect(sysPrompt).toContain('BLOCKED (Sensitive');
    expect(sysPrompt).toContain('cancel_order');
    expect(sysPrompt).toContain('delete_product');
  });

  it('converts and downsamples 16kHz/24kHz PCM audio cleanly', () => {
    const src = new Float32Array([0, 0.5, -0.5, 1, -1, 1.5, -1.5]);
    const int16 = float32ToInt16Pcm(src);
    expect(int16[0]).toBe(0);
    expect(int16[3]).toBe(32767);
    expect(int16[4]).toBe(-32768);
    expect(int16[5]).toBe(32767);
    expect(int16[6]).toBe(-32768);

    const b64 = arrayBufferToBase64(int16.buffer as ArrayBuffer);
    const decodedBytes = base64ToUint8Array(b64);
    const restoredInt16 = new Int16Array(
      decodedBytes.buffer,
      decodedBytes.byteOffset,
      decodedBytes.byteLength / 2
    );
    const backToFloat = int16PcmToFloat32(restoredInt16);
    expect(backToFloat[1]).toBeCloseTo(0.5, 3);
    expect(backToFloat[2]).toBeCloseTo(-0.5, 3);

    const rate48k = new Float32Array(480).fill(0.25);
    const down16k = downsampleFloat32(rate48k, 48_000, 16_000);
    expect(down16k.length).toBe(160);
    expect(down16k[0]).toBeCloseTo(0.25, 4);
  });
});

describe('Gemini 4 Live Harness API routes: auth, ephemeral token isolation, and sensitive hard-blocks', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('blocks unauthenticated (401) and non-admin (403) callers on live-token and execute routes', async () => {
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue(null),
      isAdminEmail: vi.fn().mockResolvedValue(false),
      assertAdmin: vi.fn().mockRejectedValue(new Error('Unauthorized')),
    }));

    const tokenRoute = await import('@/app/api/admin/harness/live-token/route');
    const execRoute = await import('@/app/api/admin/harness/execute/route');

    expect((await tokenRoute.GET()).status).toBe(401);
    expect((await tokenRoute.POST()).status).toBe(401);
    expect(
      (
        await execRoute.POST(
          new Request('http://localhost/api/admin/harness/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ toolName: 'get_dashboard_stats', args: {} }),
          }) as any
        )
      ).status
    ).toBe(401);

    vi.resetModules();
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'cust-1', email: 'buyer@example.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(false),
      assertAdmin: vi.fn().mockRejectedValue(new Error('Unauthorized')),
    }));

    const tokenCust = await import('@/app/api/admin/harness/live-token/route');
    const execCust = await import('@/app/api/admin/harness/execute/route');
    expect((await tokenCust.POST()).status).toBe(403);
    expect(
      (
        await execCust.POST(
          new Request('http://localhost/api/admin/harness/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ toolName: 'get_dashboard_stats', args: {} }),
          }) as any
        )
      ).status
    ).toBe(403);
  });

  it('mints server-locked ephemeral token for gemini-4-live without leaking GEMINI_API_KEY', async () => {
    const fakeServerKey = 'FakeGeminiServerSecretKeyForUnitTestOnly123';
    process.env.GEMINI_API_KEY = fakeServerKey;
    delete process.env.GEMINI_LIVE_MODEL;

    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
      assertAdmin: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
    }));
    vi.doMock('@/lib/utils/logger', () => ({
      logAppEvent: vi.fn().mockResolvedValue(undefined),
      readApplicationLogs: vi.fn().mockResolvedValue({ logs: [] }),
    }));

    const sentBodies: any[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const u = typeof input === 'string' ? input : input.toString();
      if (u.includes('/v1beta/auth_tokens')) {
        sentBodies.push(JSON.parse(String(init?.body || '{}')));
        return new Response(
          JSON.stringify({ name: 'auth_tokens/ephemeral-test-token-123' }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const tokenRoute = await import('@/app/api/admin/harness/live-token/route');
      const res = await tokenRoute.POST();
      expect(res.status).toBe(200);
      const jsonText = await res.text();
      const json = JSON.parse(jsonText);

      expect(json.token).toBe('auth_tokens/ephemeral-test-token-123');
      expect(json.model).toBe('models/gemini-4-live');
      expect(json.wsUrl).toContain('BidiGenerateContentConstrained');
      expect(jsonText).not.toContain(fakeServerKey);

      expect(sentBodies).toHaveLength(1);
      expect(sentBodies[0].bidiGenerateContentSetup.model).toBe('models/gemini-4-live');
      const declared = sentBodies[0].bidiGenerateContentSetup.tools[0].functionDeclarations.map(
        (d: any) => d.name
      );
      expect(declared).toContain('fill_product_form_fields');
      expect(declared).not.toContain('delete_product');
      expect(declared).not.toContain('cancel_order');
      expect(declared).not.toContain('update_order_status');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('hard-blocks ALL sensitive commands with 403 and executes non-sensitive admin tools safely', async () => {
    const deleteProductSpy = vi.fn();
    const bulkDeleteSpy = vi.fn();
    const deleteCategorySpy = vi.fn();
    const cancelOrderSpy = vi.fn();
    const updateStatusSpy = vi.fn();
    const createProductSpy = vi.fn().mockResolvedValue({ success: true });
    const createCategorySpy = vi.fn().mockResolvedValue({ success: true });
    const logSpy = vi.fn().mockResolvedValue(undefined);

    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
      assertAdmin: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
    }));
    vi.doMock('next/cache', () => ({
      revalidatePath: vi.fn(),
      revalidateTag: vi.fn(),
    }));
    vi.doMock('@/lib/utils/logger', () => ({
      logAppEvent: logSpy,
      readApplicationLogs: vi.fn().mockResolvedValue({ logs: [] }),
    }));
    vi.doMock('@/lib/actions/admin', () => ({
      createProduct: createProductSpy,
      updateProduct: vi.fn(),
      deleteProduct: deleteProductSpy,
      bulkDeleteProducts: bulkDeleteSpy,
      createCategory: createCategorySpy,
      updateCategory: vi.fn().mockResolvedValue({ success: true }),
      deleteCategory: deleteCategorySpy,
    }));
    vi.doMock('@/lib/actions/orders', () => ({
      getAllOrders: vi.fn().mockResolvedValue([]),
      updateOrderFulfillmentDetails: vi.fn().mockResolvedValue({ success: true }),
      cancelOrder: cancelOrderSpy,
      updateOrderStatus: updateStatusSpy,
    }));
    vi.doMock('@/lib/actions/products', () => ({
      getCategories: vi.fn().mockResolvedValue([{ id: 'cat-1', name: 'Notebooks' }]),
      getProducts: vi.fn().mockResolvedValue([
        {
          id: 'prod-1',
          title: 'Classmate A4 Notebook',
          price: 55,
          mrp: 60,
          stock: 20,
          category_id: 'cat-1',
          images: [],
        },
      ]),
    }));
    vi.doMock('@/lib/actions/invoiceTracking', () => ({
      listInvoiceHistory: vi.fn().mockResolvedValue({ rows: [], countsByStatus: {} }),
    }));
    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: () => ({
        from: (table: string) => {
          if (table === 'products') {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({
                    data: { id: 'prod-1', title: 'Classmate A4 Notebook', stock: 20 },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { value: { enabled: true } } }),
              }),
            }),
          };
        },
      }),
    }));

    const { POST } = await import('@/app/api/admin/harness/execute/route');

    const sensitiveCommandsToBlock = [
      'delete_product',
      'bulk_delete_products',
      'delete_category',
      'cancel_order',
      'update_order_status',
      'mark_order_paid',
      'update_store_settings',
      'trigger_invoice_cleanup',
      'prune_application_logs',
      'nonexistent_dangerous_op',
    ];

    for (const cmd of sensitiveCommandsToBlock) {
      const res = await POST(
        new Request('http://localhost/api/admin/harness/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ toolName: cmd, args: { id: 'x', confirmed: true } }),
        }) as any
      );
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.blocked).toBe(true);
      expect(data.classification).toBe('sensitive');
    }

    expect(deleteProductSpy).not.toHaveBeenCalled();
    expect(bulkDeleteSpy).not.toHaveBeenCalled();
    expect(deleteCategorySpy).not.toHaveBeenCalled();
    expect(cancelOrderSpy).not.toHaveBeenCalled();
    expect(updateStatusSpy).not.toHaveBeenCalled();

    // Non-sensitive tools succeed cleanly
    const policyRes = await POST(
      new Request('http://localhost/api/admin/harness/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolName: 'get_harness_command_policy', args: {} }),
      }) as any
    );
    expect(policyRes.status).toBe(200);
    const policyJson = await policyRes.json();
    expect(policyJson.classification).toBe('non_sensitive');
    expect(policyJson.result.sensitiveBlocked.length).toBeGreaterThanOrEqual(14);

    const createRes = await POST(
      new Request('http://localhost/api/admin/harness/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: 'create_product',
          args: {
            title: 'Camlin Oil Pastel 12',
            price: 60,
            mrp: 65,
            stock: 25,
            category_name: 'Notebooks',
          },
        }),
      }) as any
    );
    expect(createRes.status).toBe(200);
    expect(createProductSpy).toHaveBeenCalledTimes(1);

    const stockRes = await POST(
      new Request('http://localhost/api/admin/harness/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: 'adjust_product_stock',
          args: { productId: 'prod-1', delta: 5 },
        }),
      }) as any
    );
    expect(stockRes.status).toBe(200);
    const stockJson = await stockRes.json();
    expect(stockJson.result.newStock).toBe(25);
  });

  it('uses realtimeInput.audio (not deprecated mediaChunks) in AdminHarnessProvider', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(
      path.join(process.cwd(), 'components', 'AdminHarnessProvider.tsx'),
      'utf8'
    );
    expect(src).toContain("mimeType: 'audio/pcm;rate=16000'");
    expect(src).toContain('audioStreamEnd: true');
    expect(src).not.toContain('mediaChunks');
  });

  it('searches web product images via Serper in harness execute without enabling googleSearch on Live setup', async () => {
    process.env.SERPER_API_KEY = 'serper-test-key-123456';

    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
      assertAdmin: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
    }));
    vi.doMock('@/lib/utils/logger', () => ({
      logAppEvent: vi.fn().mockResolvedValue(undefined),
      readApplicationLogs: vi.fn().mockResolvedValue({ logs: [] }),
    }));
    vi.doMock('@/lib/actions/products', () => ({
      getCategories: vi.fn().mockResolvedValue([]),
      getProducts: vi.fn().mockResolvedValue([]),
    }));
    vi.doMock('@/lib/utils/webImageSearchProvider', async (importOriginal) => {
      const orig = await importOriginal<typeof import('@/lib/utils/webImageSearchProvider')>();
      return {
        ...orig,
        createCascadingImageSearchProvider: () =>
          new orig.CascadingImageSearchProvider([
            {
              name: 'serper',
              async searchImages() {
                return [
                  {
                    imageUrl: 'https://camlin.com/marker.jpg',
                    sourcePageUrl: 'https://camlin.com/product',
                    domain: 'camlin.com',
                    title: 'Camlin White Board Marker Black',
                    width: 800,
                    height: 800,
                    position: 1,
                    authorityTier: 'manufacturer',
                    authorityScore: 50,
                    isWatermarkedStockDomain: false,
                  },
                ];
              },
            },
          ]),
      };
    });
    vi.doMock('@/lib/utils/webImageVisionVetter', () => ({
      vetWebImageCandidates: vi.fn().mockResolvedValue({
        candidates: [
          {
            imageUrl: 'https://camlin.com/marker.jpg',
            sourcePageUrl: 'https://camlin.com/product',
            domain: 'camlin.com',
            title: 'Camlin White Board Marker Black',
            width: 800,
            height: 800,
            authorityTier: 'manufacturer',
            verificationStatus: 'verified',
            visionNote: 'Matched cleanly.',
            previewDataUrl: 'data:image/webp;base64,AA==',
          },
        ],
        rejectedCandidates: [],
        visionStatus: 'verified',
        aiAttemptsMade: 1,
        visionRateLimited: false,
        retryAfterSeconds: 0,
        visionSummary: 'Vision verified 1 clean candidate.',
      }),
    }));

    const { POST } = await import('@/app/api/admin/harness/execute/route');
    const res = await POST(
      new Request('http://localhost/api/admin/harness/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: 'search_product_web_images',
          args: { title: 'Camlin White Board Marker', brand: 'Camlin', limit: 4 },
        }),
      }) as any
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.result.candidates).toHaveLength(1);
    expect(json.result.candidates[0].imageUrl).toBe('https://camlin.com/marker.jpg');

    const declNames = HARNESS_ALLOWED_DECLARATIONS.map((d) => d.name);
    expect(declNames).toContain('search_product_web_images');
    expect(declNames).toContain('get_current_admin_context');
    expect(declNames).toContain('filter_current_admin_view');
    expect(declNames).toContain('control_current_admin_page');
    expect(declNames).not.toContain('approve_web_image');
  });

  it('enforces admin auth, https validation, SSRF download and bucket upload on attach-web-image', async () => {
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
    }));
    vi.doMock('next/cache', () => ({
      revalidatePath: vi.fn(),
      revalidateTag: vi.fn(),
    }));
    vi.doMock('@/lib/utils/logger', () => ({
      logAppEvent: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock('@/lib/utils/safeImageDownloader', () => ({
      downloadExternalImageSafely: vi.fn().mockResolvedValue({
        buffer: Buffer.from('img-bytes'),
        contentType: 'image/webp',
        finalUrl: 'https://camlin.com/marker.jpg',
        extension: 'webp',
      }),
    }));
    vi.doMock('@/lib/utils/webImageServerProcessor', () => ({
      normalizeProductImageOnServer: vi.fn().mockResolvedValue({
        buffer: Buffer.from('processed-webp'),
        mimeType: 'image/webp',
        ext: 'webp',
        originalWidth: 800,
        originalHeight: 800,
        outputWidth: 800,
        outputHeight: 800,
        lowResolutionWarning: null,
      }),
    }));
    const uploadSpy = vi.fn().mockResolvedValue({ error: null });
    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: () => ({
        storage: {
          from: () => ({
            upload: uploadSpy,
            getPublicUrl: (p: string) => ({
              data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/product-images/${p}` },
            }),
            remove: vi.fn().mockResolvedValue({ error: null }),
          }),
        },
      }),
    }));

    const { POST } = await import('@/app/api/admin/products/attach-web-image/route');

    const badProtoRes = await POST(
      new Request('http://localhost/api/admin/products/attach-web-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrl: 'http://127.0.0.1/secret.png' }),
      }) as any
    );
    expect(badProtoRes.status).toBe(400);

    const okRes = await POST(
      new Request('http://localhost/api/admin/products/attach-web-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrl: 'https://camlin.com/marker.jpg',
          sourcePageUrl: 'https://camlin.com/product',
        }),
      }) as any
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.success).toBe(true);
    expect(okJson.publicUrl).toContain('product-images/products/draft/');
    expect(uploadSpy).toHaveBeenCalledTimes(1);
  });

  it('matches category UUIDs, singular/plural names, punctuation variants, and names passed in category_id', () => {
    const cats = [
      { id: 'cat-nb', name: 'Notebooks' },
      { id: 'cat-art', name: 'Arts & Crafts' },
      { id: 'cat-pen', name: 'Pens & Writing' },
    ];
    expect(matchCategoryOption(cats, 'cat-nb', undefined)?.id).toBe('cat-nb');
    expect(matchCategoryOption(cats, 'Notebooks', undefined)?.id).toBe('cat-nb');
    expect(matchCategoryOption(cats, undefined, 'notebook')?.id).toBe('cat-nb');
    expect(matchCategoryOption(cats, undefined, 'Art and Craft')?.id).toBe('cat-art');
    expect(matchCategoryOption(cats, undefined, 'Pens')?.id).toBe('cat-pen');
    expect(matchCategoryOption(cats, undefined, 'Musical Instruments')).toBeNull();
  });

  it('cascades web image search cleanly across providers (Serper -> Tavily -> Brave)', async () => {
    const serperMock = {
      name: 'serper',
      searchImages: vi.fn().mockRejectedValue(new SearchProviderRateLimitError('Serper 429', 30)),
    };
    const tavilyMock = {
      name: 'tavily',
      searchImages: vi.fn().mockResolvedValue([
        {
          imageUrl: 'https://classmateshop.com/notebook.jpg',
          sourcePageUrl: 'https://classmateshop.com/product',
          domain: 'classmateshop.com',
          title: 'Classmate Notebook',
          width: 800,
          height: 800,
          position: 1,
          authorityTier: 'manufacturer' as const,
          authorityScore: 50,
          isWatermarkedStockDomain: false,
        },
      ]),
    };
    const braveMock = {
      name: 'brave',
      searchImages: vi.fn(),
    };

    const cascade = new CascadingImageSearchProvider([serperMock, tavilyMock, braveMock]);
    const results = await cascade.searchImages('Classmate 172 page notebook', 4);
    expect(results).toHaveLength(1);
    expect(cascade.lastUsedProvider).toBe('tavily');
    expect(serperMock.searchImages).toHaveBeenCalledTimes(1);
    expect(tavilyMock.searchImages).toHaveBeenCalledTimes(1);
    expect(braveMock.searchImages).not.toHaveBeenCalled();

    const emptyCascade = new CascadingImageSearchProvider([]);
    await expect(emptyCascade.searchImages('anything')).rejects.toBeInstanceOf(
      NoWebImageSearchProviderError
    );
  });
});
