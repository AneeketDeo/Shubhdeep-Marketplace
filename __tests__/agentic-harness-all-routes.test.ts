import fs from 'node:fs';
import path from 'node:path';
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
  normalizeCategoryText,
} from '@/lib/utils/geminiLiveHarness';
import {
  BraveImageSearchProvider,
  CascadingImageSearchProvider,
  getConfiguredImageSearchProviders,
  NoWebImageSearchProviderError,
  SearchProviderRateLimitError,
  TavilyImageSearchProvider,
} from '@/lib/utils/webImageSearchProvider';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  downsampleFloat32,
  float32ToInt16Pcm,
  int16PcmToFloat32,
} from '@/lib/utils/liveAudioBridge';

describe('Unit — Agentic Harness Catalog, Policy & All-Route System Playbook', () => {
  it('registers all 10 admin routes and exposes all route-wide agentic tools as non-sensitive', () => {
    const expectedRoutes = [
      'products',
      'products_new',
      'products_edit',
      'products_images',
      'web_image_search',
      'categories',
      'orders',
      'invoice_history',
      'logs',
      'settings',
    ];
    for (const key of expectedRoutes) {
      expect(ADMIN_ROUTE_MAP[key as keyof typeof ADMIN_ROUTE_MAP]).toBeTruthy();
    }

    const newAgenticTools = [
      'get_current_admin_context',
      'filter_current_admin_view',
      'control_current_admin_page',
      'search_product_web_images',
    ];
    const declared = new Set(HARNESS_ALLOWED_DECLARATIONS.map((d) => d.name));
    for (const tool of newAgenticTools) {
      const entry = getHarnessCommandPolicyEntry(tool);
      expect(entry).not.toBeNull();
      expect(entry?.sensitivity).toBe('non_sensitive');
      expect(entry?.allowedInHarness).toBe(true);
      expect(isSensitiveHarnessCommand(tool)).toBe(false);
      expect(declared.has(tool)).toBe(true);
    }

    expect(HARNESS_SENSITIVE_BLOCKED_COMMANDS.length).toBeGreaterThanOrEqual(14);
    for (const blocked of HARNESS_SENSITIVE_BLOCKED_COMMANDS) {
      expect(declared.has(blocked.name)).toBe(false);
      expect(isSensitiveHarnessCommand(blocked.name)).toBe(true);
    }

    expect(HARNESS_COMMAND_CATALOG.length).toBe(
      HARNESS_ALLOWED_COMMANDS.length + HARNESS_SENSITIVE_BLOCKED_COMMANDS.length
    );
  });

  it('includes agentic instructions for every admin route in buildGeminiLiveHarnessSystemInstruction', () => {
    const prompt = buildGeminiLiveHarnessSystemInstruction();
    expect(prompt).toContain('get_current_admin_context');
    expect(prompt).toContain('filter_current_admin_view');
    expect(prompt).toContain('control_current_admin_page');
    expect(prompt).toContain('PRODUCTS (/admin/products)');
    expect(prompt).toContain('ADD / EDIT PRODUCT');
    expect(prompt).toContain('AUTO-CREATE MISSING CATEGORIES');
    expect(prompt).toContain('BULK & WEB IMAGE SEARCH');
    expect(prompt).toContain('ORDERS (/admin/orders)');
    expect(prompt).toContain('CATEGORIES (/admin/categories)');
    expect(prompt).toContain('INVOICE HISTORY (/admin/invoice/history)');
    expect(prompt).toContain('LOGS (/admin/logs) & SETTINGS (/admin/settings)');
  });
});

describe('Unit — Smart Category Matching & Normalization', () => {
  const categories = [
    { id: '11111111-1111-1111-1111-111111111111', name: 'Notebooks' },
    { id: '22222222-2222-2222-2222-222222222222', name: 'Arts & Crafts' },
    { id: '33333333-3333-3333-3333-333333333333', name: 'Pens & Writing' },
    { id: '44444444-4444-4444-4444-444444444444', name: 'Office Accessories' },
    { id: '55555555-5555-5555-5555-555555555555', name: 'Academic Books' },
  ];

  it('normalizes punctuation and ampersands cleanly', () => {
    expect(normalizeCategoryText('Arts & Crafts!')).toBe('arts and crafts');
    expect(normalizeCategoryText('  Pens / Writing  ')).toBe('pens writing');
  });

  it('matches UUIDs, name-in-id mistakes, singular/plural stems, and rejects unrelated names', () => {
    expect(matchCategoryOption(categories, '11111111-1111-1111-1111-111111111111')?.name).toBe(
      'Notebooks'
    );
    expect(matchCategoryOption(categories, 'Notebooks', undefined)?.name).toBe('Notebooks');
    expect(matchCategoryOption(categories, undefined, 'notebook')?.name).toBe('Notebooks');
    expect(matchCategoryOption(categories, undefined, 'Art and Craft')?.name).toBe('Arts & Crafts');
    expect(matchCategoryOption(categories, undefined, 'Office Accessory')?.name).toBe(
      'Office Accessories'
    );
    expect(matchCategoryOption(categories, undefined, 'Pen')?.name).toBe('Pens & Writing');
    expect(matchCategoryOption(categories, undefined, 'Sports Equipment')).toBeNull();
    expect(matchCategoryOption([], '11111111-1111-1111-1111-111111111111', 'Notebooks')).toBeNull();
  });
});

describe('Unit — Provider-Agnostic Cascading Web Image Search (Serper -> Tavily -> Brave)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('TavilyImageSearchProvider parses top-level & result images, filters non-https, and handles 429', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            images: [
              'https://classmateshop.com/img1.jpg',
              { url: 'https://scooboo.in/img2.webp', description: 'Classmate 172p' },
              'http://insecure.example.com/skip.jpg',
            ],
            results: [
              {
                url: 'https://camlin.com/product-page',
                title: 'Camlin Marker',
                images: [
                  'https://camlin.com/img3.png',
                  'https://classmateshop.com/img1.jpg', // duplicate
                ],
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response('rate limited', { status: 429, headers: { 'retry-after': '15' } })
      );

    const tavily = new TavilyImageSearchProvider('tvly-test-key-1234567890');
    const items = await tavily.searchImages('Classmate notebook', 6);
    expect(items).toHaveLength(3);
    expect(items.every((i) => i.imageUrl.startsWith('https://'))).toBe(true);
    expect(items.find((i) => i.imageUrl === 'https://camlin.com/img3.png')?.sourcePageUrl).toBe(
      'https://camlin.com/product-page'
    );

    await expect(tavily.searchImages('Classmate notebook', 6)).rejects.toBeInstanceOf(
      SearchProviderRateLimitError
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('BraveImageSearchProvider parses dimensions, skips tiny icons < 250px, and handles 429', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                title: 'Tiny Icon',
                url: 'https://example.com/p1',
                properties: { url: 'https://example.com/icon.png', width: 64, height: 64 },
              },
              {
                title: 'Apsara Pencils Pack',
                url: 'https://hindustanpencils.com/apsara',
                properties: {
                  url: 'https://hindustanpencils.com/apsara.jpg',
                  width: 900,
                  height: 900,
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response('too many', { status: 429 }));

    const brave = new BraveImageSearchProvider('brave-test-key-1234567890');
    const items = await brave.searchImages('Apsara pencils', 5);
    expect(items).toHaveLength(1);
    expect(items[0].domain).toBe('hindustanpencils.com');
    expect(items[0].authorityTier).toBe('manufacturer');
    expect(items[0].width).toBe(900);

    await expect(brave.searchImages('Apsara pencils', 5)).rejects.toBeInstanceOf(
      SearchProviderRateLimitError
    );
  });

  it('CascadingImageSearchProvider fails over Serper (429) -> Tavily (empty) -> Brave (success)', async () => {
    const serper = {
      name: 'serper',
      searchImages: vi.fn().mockRejectedValue(new SearchProviderRateLimitError('Serper 429', 25)),
    };
    const tavily = {
      name: 'tavily',
      searchImages: vi.fn().mockResolvedValue([]),
    };
    const brave = {
      name: 'brave',
      searchImages: vi.fn().mockResolvedValue([
        {
          imageUrl: 'https://navneet.com/book.jpg',
          sourcePageUrl: 'https://navneet.com/p',
          domain: 'navneet.com',
          title: 'Navneet Digest',
          width: 700,
          height: 700,
          position: 1,
          authorityTier: 'manufacturer' as const,
          authorityScore: 50,
          isWatermarkedStockDomain: false,
        },
      ]),
    };

    const cascade = new CascadingImageSearchProvider([serper, tavily, brave]);
    const res = await cascade.searchImages('Navneet Digest', 4);
    expect(res).toHaveLength(1);
    expect(cascade.lastUsedProvider).toBe('brave');
    expect(serper.searchImages).toHaveBeenCalledTimes(1);
    expect(tavily.searchImages).toHaveBeenCalledTimes(1);
    expect(brave.searchImages).toHaveBeenCalledTimes(1);

    // All rate-limited -> throws SearchProviderRateLimitError
    const all429 = new CascadingImageSearchProvider([
      { name: 'serper', searchImages: vi.fn().mockRejectedValue(new SearchProviderRateLimitError('429', 15)) },
      { name: 'tavily', searchImages: vi.fn().mockRejectedValue(new SearchProviderRateLimitError('429', 20)) },
    ]);
    await expect(all429.searchImages('test')).rejects.toBeInstanceOf(SearchProviderRateLimitError);

    // None configured -> throws NoWebImageSearchProviderError
    const empty = new CascadingImageSearchProvider([]);
    await expect(empty.searchImages('test')).rejects.toBeInstanceOf(NoWebImageSearchProviderError);
  });

  it('honors WEB_IMAGE_SEARCH_PROVIDERS custom order when building configured providers', () => {
    const prevSerper = process.env.SERPER_API_KEY;
    const prevTavily = process.env.TAVILY_API_KEY;
    const prevBrave = process.env.BRAVE_SEARCH_API_KEY;
    const prevOrder = process.env.WEB_IMAGE_SEARCH_PROVIDERS;
    try {
      process.env.SERPER_API_KEY = 'serper-test-key-12345';
      process.env.TAVILY_API_KEY = 'tvly-test-key-12345';
      delete process.env.BRAVE_SEARCH_API_KEY;
      process.env.WEB_IMAGE_SEARCH_PROVIDERS = 'tavily,serper,brave';

      const list = getConfiguredImageSearchProviders();
      expect(list.map((p) => p.name)).toEqual(['tavily', 'serper']);
    } finally {
      process.env.SERPER_API_KEY = prevSerper;
      process.env.TAVILY_API_KEY = prevTavily;
      process.env.BRAVE_SEARCH_API_KEY = prevBrave;
      process.env.WEB_IMAGE_SEARCH_PROVIDERS = prevOrder;
    }
  });
});

describe('Unit — Live Audio Bridge & Wire Protocol Verification', () => {
  it('encodes/decodes 16kHz PCM cleanly and uses realtimeInput.audio without mediaChunks', () => {
    const wave48k = new Float32Array(480).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / 48_000));
    const down16k = downsampleFloat32(wave48k, 48_000, 16_000);
    expect(down16k.length).toBe(160);
    const int16 = float32ToInt16Pcm(down16k);
    const b64 = arrayBufferToBase64(int16.buffer as ArrayBuffer);
    const bytes = base64ToUint8Array(b64);
    const decoded = int16PcmToFloat32(
      new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
    );
    expect(decoded.length).toBe(160);

    const providerSrc = fs.readFileSync(
      path.join(process.cwd(), 'components', 'AdminHarnessProvider.tsx'),
      'utf8'
    );
    expect(providerSrc).toContain("mimeType: 'audio/pcm;rate=16000'");
    expect(providerSrc).toContain('audioStreamEnd: true');
    expect(providerSrc).toContain('setupCompleteRef.current');
    expect(providerSrc).toContain('pendingNavigationTargetRef');
    expect(providerSrc).toContain('pendingRouteActionsRef');
    expect(providerSrc).toContain('appendStreamingEvent');
    expect(providerSrc).toContain('closeOpenStreams');
    expect(providerSrc).not.toContain('mediaChunks');

    const drawerSrc = fs.readFileSync(
      path.join(process.cwd(), 'components', 'AdminGeminiLiveHarness.tsx'),
      'utf8'
    );
    expect(drawerSrc).toContain('z-[60]');
    expect(drawerSrc).toContain('max-h-[min(78vh,calc(100vh-5.5rem))]');
    expect(drawerSrc).toContain('messagesEndRef.current?.scrollIntoView');
    expect(drawerSrc).toContain('aria-label="AI Assistant"');
    expect(drawerSrc).toContain('Sparkles');
  });
});

describe('Integration — All Admin Routes Register Live Agentic Page Bridges', () => {
  const routeBridgeSpecs = [
    {
      file: 'components/AdminProductsClient.tsx',
      tokens: ["routeKey: 'products'", 'registerAdminPageBridge', 'applyFilters', 'open_product_edit'],
    },
    {
      file: 'components/AdminBillingClient.tsx',
      tokens: [
        "routeKey: 'billing'",
        'registerAdminPageBridge',
        'draft_invoice_items',
        'sync_new_product',
      ],
    },
    {
      file: 'components/ProductForm.tsx',
      tokens: [
        'registerProductFormBridge',
        'registerAdminPageBridge',
        'syncCategoryOption',
        'addImageUrl',
        'matchCategoryOption',
      ],
    },
    {
      file: 'components/AdminBulkProductImagesClient.tsx',
      tokens: ["routeKey: 'products_images'", 'registerAdminPageBridge', 'applyFilters'],
    },
    {
      file: 'components/AdminWebImageSearchClient.tsx',
      tokens: [
        "routeKey: 'web_image_search'",
        'registerAdminPageBridge',
        'applyFilters',
        'run_next_search_step',
      ],
    },
    {
      file: 'components/AdminOrdersList.tsx',
      tokens: [
        "routeKey: 'orders'",
        'registerAdminPageBridge',
        'applyFilters',
        'expand_order',
        'fill_tracking_draft',
      ],
    },
    {
      file: 'components/CategoryManager.tsx',
      tokens: [
        "routeKey: 'categories'",
        'registerAdminPageBridge',
        'prefill_new_category',
        'start_rename_category',
      ],
    },
    {
      file: 'components/AdminInvoiceHistoryClient.tsx',
      tokens: [
        "routeKey: 'invoice_history'",
        'registerAdminPageBridge',
        'applyFilters',
        'open_invoice',
      ],
    },
    {
      file: 'components/AdminLogsClient.tsx',
      tokens: ["routeKey: 'logs'", 'registerAdminPageBridge', 'applyFilters', 'fetchLogs'],
    },
  ];

  for (const spec of routeBridgeSpecs) {
    it(`verifies ${spec.file} registers and cleans up its agentic page bridge`, () => {
      const content = fs.readFileSync(path.join(process.cwd(), spec.file), 'utf8');
      for (const token of spec.tokens) {
        expect(content).toContain(token);
      }
      expect(content).toContain('registerAdminPageBridge(null)');
    });
  }
});

describe('Integration — Server Harness Execute, Live Token & Safe Web Image Attach Across All Routes', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('executes non-sensitive tools across Products, Categories, Orders, Invoices, Logs & Settings routes', async () => {
    const updateFulfillmentSpy = vi.fn().mockResolvedValue({ success: true });
    const createCategorySpy = vi.fn().mockResolvedValue({
      success: true,
      category: { id: 'cat-new-1', name: 'Art Supplies' },
      alreadyExisted: false,
    });
    const updateCategorySpy = vi.fn().mockResolvedValue({ success: true });
    const createProductSpy = vi.fn().mockResolvedValue({ success: true });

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
      logAppEvent: vi.fn().mockResolvedValue(undefined),
      readApplicationLogs: vi.fn().mockResolvedValue({
        source: 'table',
        logs: [{ level: 'error', category: 'admin', event: 'test.err', message: 'Sample error' }],
      }),
    }));
    vi.doMock('@/lib/actions/admin', () => ({
      createCategory: createCategorySpy,
      updateCategory: updateCategorySpy,
      createProduct: createProductSpy,
    }));
    vi.doMock('@/lib/actions/products', () => ({
      getCategories: vi.fn().mockResolvedValue([
        { id: 'cat-nb', name: 'Notebooks' },
        { id: 'cat-art', name: 'Arts & Crafts' },
      ]),
      getProducts: vi.fn().mockResolvedValue([
        {
          id: 'prod-1',
          title: 'Classmate 172p Notebook',
          price: 60,
          mrp: 65,
          stock: 3,
          category_id: 'cat-nb',
          images: [],
          sku: 'NB-CLM-172',
        },
        {
          id: 'prod-2',
          title: 'Camlin Marker Black',
          price: 30,
          mrp: 30,
          stock: 0,
          category_id: 'cat-art',
          images: ['https://example.supabase.co/p2.webp'],
        },
      ]),
    }));
    vi.doMock('@/lib/actions/orders', () => ({
      getAllOrders: vi.fn().mockResolvedValue([
        {
          id: 'ord-9999-aaaa',
          status: 'pending',
          payment_status: 'paid',
          total_amount: 450,
          created_at: '2026-12-27T10:00:00Z',
          address: { full_name: 'Aarav Kulkarni' },
          tracking_number: null,
          order_items: [{ id: 'oi-1' }],
        },
      ]),
      updateOrderFulfillmentDetails: updateFulfillmentSpy,
    }));
    vi.doMock('@/lib/actions/invoiceTracking', () => ({
      listInvoiceHistory: vi.fn().mockResolvedValue({
        rows: [
          {
            id: 'inv-1',
            supplier_name: 'Swarajya Enterprises',
            invoice_number: 'SE/26-27/0879',
            status: 'parsed',
            page_number: 1,
            created_at: '2026-12-26T10:00:00Z',
          },
        ],
        countsByStatus: { parsed: 1 },
      }),
    }));
    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: () => ({
        from: (table: string) => {
          if (table === 'products') {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({
                    data: { id: 'prod-1', title: 'Classmate 172p Notebook', stock: 3 },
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
                maybeSingle: async () => ({ data: { value: { enabled: false } } }),
              }),
            }),
          };
        },
      }),
    }));

    const { POST } = await import('@/app/api/admin/harness/execute/route');
    const callTool = async (toolName: string, args: Record<string, unknown> = {}) => {
      const res = await POST(
        new Request('http://localhost/api/admin/harness/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ toolName, args }),
        }) as any
      );
      return { status: res.status, json: await res.json() };
    };

    // Products route tools
    const lowStock = await callTool('search_products', { filter: 'low_stock' });
    expect(lowStock.status).toBe(200);
    expect(lowStock.json.result.totalMatched).toBe(1);

    const missingImg = await callTool('search_products', { filter: 'missing_image' });
    expect(missingImg.status).toBe(200);
    expect(missingImg.json.result.products[0].id).toBe('prod-1');

    const details = await callTool('get_product_details', { query: 'NB-CLM-172' });
    expect(details.status).toBe(200);
    expect(details.json.result.product.title).toBe('Classmate 172p Notebook');

    const stats = await callTool('get_dashboard_stats');
    expect(stats.status).toBe(200);
    expect(stats.json.result.kpis.totalProducts).toBe(2);

    // Categories route tools (returns new category id+name for immediate ProductForm sync)
    const createdCat = await callTool('create_category', { name: 'Art Supplies' });
    expect(createdCat.status).toBe(200);
    expect(createdCat.json.result.category).toEqual({ id: 'cat-new-1', name: 'Art Supplies' });

    const renamedCat = await callTool('update_category', { id: 'cat-nb', name: 'Notebooks & Pads' });
    expect(renamedCat.status).toBe(200);
    expect(updateCategorySpy).toHaveBeenCalledWith('cat-nb', 'Notebooks & Pads');

    // Create product with singular category name ("notebook" -> "cat-nb")
    const createdProd = await callTool('create_product', {
      title: 'Navneet Graph Book',
      price: 45,
      mrp: 50,
      stock: 15,
      category_name: 'notebook',
    });
    expect(createdProd.status).toBe(200);
    expect(createdProd.json.result.category_id).toBe('cat-nb');

    // Orders route tools (and verify paymentStatus is NEVER passed by update_order_tracking)
    const ordersList = await callTool('list_orders', { status: 'pending' });
    expect(ordersList.status).toBe(200);
    expect(ordersList.json.result.totalMatched).toBe(1);

    const orderDetail = await callTool('get_order_details', { orderId: 'ord-9999' });
    expect(orderDetail.status).toBe(200);
    expect(orderDetail.json.result.order.id).toBe('ord-9999-aaaa');

    const tracking = await callTool('update_order_tracking', {
      orderId: 'ord-9999-aaaa',
      courierPartner: 'Delhivery',
      trackingNumber: 'DLV123456',
      paymentStatus: 'paid', // attempted extra field must be ignored
    });
    expect(tracking.status).toBe(200);
    expect(updateFulfillmentSpy).toHaveBeenCalledWith(
      'ord-9999-aaaa',
      expect.not.objectContaining({ paymentStatus: 'paid' })
    );

    // Invoice history, logs, settings
    const invoices = await callTool('list_invoice_history', { query: 'Swarajya' });
    expect(invoices.status).toBe(200);
    expect(invoices.json.result.count).toBe(1);

    const logs = await callTool('get_recent_logs', { level: 'error' });
    expect(logs.status).toBe(200);
    expect(logs.json.result.logs).toHaveLength(1);

    const settings = await callTool('get_store_settings');
    expect(settings.status).toBe(200);
    expect(settings.json.result.razorpayEnabled).toBe(false);

    // Client-only tools rejected cleanly on server endpoint (400)
    for (const clientTool of [
      'get_current_admin_context',
      'filter_current_admin_view',
      'control_current_admin_page',
      'navigate_admin_page',
    ]) {
      const res = await callTool(clientTool, {});
      expect(res.status).toBe(400);
    }
  });

  it('cascades search_product_web_images from Serper failure to Tavily and enforces attach-web-image safety', async () => {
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
                throw new orig.SearchProviderRateLimitError('Serper 429', 20);
              },
            },
            {
              name: 'tavily',
              async searchImages() {
                return [
                  {
                    imageUrl: 'https://classmateshop.com/172p.jpg',
                    sourcePageUrl: 'https://classmateshop.com/product/172p',
                    domain: 'classmateshop.com',
                    title: 'Classmate 172p Notebook',
                    width: 800,
                    height: 800,
                    position: 1,
                    authorityTier: 'manufacturer',
                    authorityScore: 60,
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
            imageUrl: 'https://classmateshop.com/172p.jpg',
            sourcePageUrl: 'https://classmateshop.com/product/172p',
            domain: 'classmateshop.com',
            title: 'Classmate 172p Notebook',
            width: 800,
            height: 800,
            authorityTier: 'manufacturer',
            verificationStatus: 'verified',
            visionNote: 'Exact match.',
            previewDataUrl: 'data:image/webp;base64,AA==',
          },
        ],
        rejectedCandidates: [],
        visionStatus: 'verified',
        aiAttemptsMade: 1,
        visionRateLimited: false,
        retryAfterSeconds: 0,
        visionSummary: 'Verified 1 candidate.',
      }),
    }));

    const { POST: execPost } = await import('@/app/api/admin/harness/execute/route');
    const searchRes = await execPost(
      new Request('http://localhost/api/admin/harness/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: 'search_product_web_images',
          args: { title: 'Classmate 172p Notebook', brand: 'Classmate', limit: 4 },
        }),
      }) as any
    );
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.result.providerUsed).toBe('tavily');
    expect(searchJson.result.candidates).toHaveLength(1);

    // Now test attach-web-image: 409 replace without confirmReplace, and 200 append to existing product
    const prodUpdateSpy = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    vi.doMock('@/lib/utils/safeImageDownloader', () => ({
      downloadExternalImageSafely: vi.fn().mockResolvedValue({
        buffer: Buffer.from('bytes'),
        contentType: 'image/webp',
        finalUrl: 'https://classmateshop.com/172p.jpg',
        extension: 'webp',
      }),
    }));
    vi.doMock('@/lib/utils/webImageServerProcessor', () => ({
      normalizeProductImageOnServer: vi.fn().mockResolvedValue({
        buffer: Buffer.from('webp'),
        mimeType: 'image/webp',
        ext: 'webp',
        originalWidth: 800,
        originalHeight: 800,
        outputWidth: 800,
        outputHeight: 800,
        lowResolutionWarning: null,
      }),
    }));
    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'prod-1', images: ['https://example.supabase.co/old.webp'] },
                error: null,
              }),
            }),
          }),
          update: prodUpdateSpy,
        }),
        storage: {
          from: () => ({
            upload: vi.fn().mockResolvedValue({ error: null }),
            getPublicUrl: (p: string) => ({
              data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/product-images/${p}` },
            }),
            remove: vi.fn().mockResolvedValue({ error: null }),
          }),
        },
      }),
    }));

    const { POST: attachPost } = await import('@/app/api/admin/products/attach-web-image/route');
    const replaceUnconfirmed = await attachPost(
      new Request('http://localhost/api/admin/products/attach-web-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrl: 'https://classmateshop.com/172p.jpg',
          productId: 'prod-1',
          mode: 'replace',
          confirmReplace: false,
        }),
      }) as any
    );
    expect(replaceUnconfirmed.status).toBe(409);

    const appendOk = await attachPost(
      new Request('http://localhost/api/admin/products/attach-web-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrl: 'https://classmateshop.com/172p.jpg',
          sourcePageUrl: 'https://classmateshop.com/product/172p',
          productId: 'prod-1',
          mode: 'append',
        }),
      }) as any
    );
    expect(appendOk.status).toBe(200);
    const appendJson = await appendOk.json();
    expect(appendJson.images).toHaveLength(2);
    expect(prodUpdateSpy).toHaveBeenCalledTimes(1);
  });

  it('mints live-token with all new route-wide tools and omits googleSearch & sensitive tools', async () => {
    process.env.GEMINI_API_KEY = 'FakeGeminiKeyForLiveTokenTestOnly999';
    delete process.env.GEMINI_LIVE_MODEL;

    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'adm-1', email: 'admin@shubhdeep.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
    }));
    vi.doMock('@/lib/utils/logger', () => ({
      logAppEvent: vi.fn().mockResolvedValue(undefined),
    }));

    const sentSetupBodies: any[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const u = typeof input === 'string' ? input : input.toString();
      if (u.includes('/v1beta/auth_tokens')) {
        sentSetupBodies.push(JSON.parse(String(init?.body || '{}')));
        return new Response(JSON.stringify({ name: 'auth_tokens/test-999' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const tokenRoute = await import('@/app/api/admin/harness/live-token/route');
    const getRes = await tokenRoute.GET();
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.configured).toBe(true);
    expect(getJson.liveModel).toBe(DEFAULT_GEMINI_LIVE_MODEL);
    expect(getJson.allowedCount).toBe(HARNESS_ALLOWED_COMMANDS.length);
    expect(getJson.sensitiveBlockedCount).toBe(HARNESS_SENSITIVE_BLOCKED_COMMANDS.length);

    const postRes = await tokenRoute.POST();
    expect(postRes.status).toBe(200);
    expect(sentSetupBodies).toHaveLength(1);
    const tools = sentSetupBodies[0].bidiGenerateContentSetup.tools;
    expect(tools.some((t: any) => 'googleSearch' in t)).toBe(false);
    const names = tools[0].functionDeclarations.map((d: any) => d.name);
    expect(names).toContain('get_current_admin_context');
    expect(names).toContain('filter_current_admin_view');
    expect(names).toContain('control_current_admin_page');
    expect(names).toContain('search_product_web_images');
    expect(names).not.toContain('delete_product');
    expect(names).not.toContain('approve_web_image');
  });
});
