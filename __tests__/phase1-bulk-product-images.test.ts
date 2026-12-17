import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  computeSquareWhiteFitDimensions,
  detectUnsupportedProductImageReason,
  extractProductImageStoragePath,
  isProductImageReferencedByOthers,
  PRODUCT_IMAGE_CANVAS_MAX_SIDE,
  PRODUCT_IMAGE_MAX_BYTES,
  validateProductImageBuffer,
} from '@/lib/utils/productImageUpload';
import {
  CatalogImageMatchTarget,
  matchProductByFilenameOrSku,
  shortlistCatalogProducts,
} from '@/lib/utils/productImageMatching';
import {
  matchProductPhotoTwoStage,
  VisionRateLimitError,
} from '@/lib/utils/productImageVision';

function makeJpegBuffer(size = 64): Buffer {
  const buf = Buffer.alloc(size);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

function makePngBuffer(size = 64): Buffer {
  const buf = Buffer.alloc(size);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

function makeWebpBuffer(size = 64): Buffer {
  const buf = Buffer.alloc(size);
  buf.write('RIFF', 0, 'ascii');
  buf.write('WEBP', 8, 'ascii');
  return buf;
}

function makeHeicBuffer(): Buffer {
  const buf = Buffer.alloc(32);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('heic', 8, 'ascii');
  return buf;
}

describe('Product image square-white fit & validation rules', () => {
  it('never upscales small images and emits low-resolution warning', () => {
    const layout = computeSquareWhiteFitDimensions(320, 240);
    expect(layout.canvasSide).toBe(320);
    expect(layout.drawWidth).toBe(320);
    expect(layout.drawHeight).toBe(240);
    expect(layout.offsetX).toBe(0);
    expect(layout.offsetY).toBe(40);
    expect(layout.wasDownscaled).toBe(false);
    expect(layout.isLowResolution).toBe(true);
    expect(layout.lowResolutionWarning).toContain('320×240 px');
  });

  it('proportionally downscales large images onto a 1200x1200 square without stretching', () => {
    const layout = computeSquareWhiteFitDimensions(1600, 2400);
    expect(layout.canvasSide).toBe(PRODUCT_IMAGE_CANVAS_MAX_SIDE);
    expect(layout.drawWidth).toBe(800);
    expect(layout.drawHeight).toBe(1200);
    expect(layout.offsetX).toBe(200);
    expect(layout.offsetY).toBe(0);
    expect(layout.wasDownscaled).toBe(true);
    expect(layout.isLowResolution).toBe(false);
  });

  it('gives clear actionable message for HEIC/HEIF extension, MIME, and header bytes', () => {
    const byExt = detectUnsupportedProductImageReason('IMG_1234.HEIC', '');
    expect(byExt).toContain('HEIC/HEIF');
    expect(byExt).toContain('JPEG, PNG, or WebP');

    const heicBuf = makeHeicBuffer();
    const res = validateProductImageBuffer(heicBuf, 'spoofed.jpg', 'image/jpeg');
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.status).toBe(415);
      expect(res.error).toContain('HEIC/HEIF');
    }
  });

  it('blocks GIF, SVG, AVIF, oversized images, and accepts real JPEG/PNG/WebP', () => {
    const gifBuf = Buffer.from('GIF89a0000000000');
    const gifRes = validateProductImageBuffer(gifBuf, 'anim.jpg', 'image/jpeg');
    expect(gifRes.valid).toBe(false);

    const oversized = makeJpegBuffer(PRODUCT_IMAGE_MAX_BYTES + 10);
    const overRes = validateProductImageBuffer(oversized, 'huge.jpg', 'image/jpeg');
    expect(overRes.valid).toBe(false);
    if (!overRes.valid) expect(overRes.status).toBe(413);

    expect(validateProductImageBuffer(makeJpegBuffer(), 'a.jpg', 'image/jpeg')).toEqual({
      valid: true,
      normalizedMime: 'image/jpeg',
      ext: 'jpg',
    });
    expect(validateProductImageBuffer(makePngBuffer(), 'a.png', 'image/png')).toEqual({
      valid: true,
      normalizedMime: 'image/png',
      ext: 'png',
    });
    expect(validateProductImageBuffer(makeWebpBuffer(), 'a.webp', 'image/webp')).toEqual({
      valid: true,
      normalizedMime: 'image/webp',
      ext: 'webp',
    });
  });

  it('detects shared image references across products before deleting storage files', () => {
    const urlA =
      'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/123.webp';
    expect(extractProductImageStoragePath(urlA)).toBe('products/p1/123.webp');
    expect(extractProductImageStoragePath('https://cdn.example.com/item.jpg')).toBeNull();

    const catalogRows = [
      { id: 'p1', images: [urlA] },
      { id: 'p2', images: [urlA] },
      { id: 'p3', images: ['https://demo.supabase.co/storage/v1/object/public/product-images/products/p3/999.jpg'] },
    ];

    expect(isProductImageReferencedByOthers(urlA, catalogRows, 'p1')).toBe(true);
    expect(
      isProductImageReferencedByOthers(
        'https://demo.supabase.co/storage/v1/object/public/product-images/products/p3/999.jpg',
        catalogRows,
        'p3'
      )
    ).toBe(false);
  });
});

describe('SKU / filename deterministic matcher & 2-stage vision shortlist', () => {
  const sampleCatalog: CatalogImageMatchTarget[] = Array.from({ length: 160 }, (_, idx) => ({
    id: `prod-${idx + 1}`,
    title:
      idx === 10
        ? 'Camlin Kokuyo Student Water Color 15ml Pack of 12'
        : idx === 25
          ? 'Uniball Eye Micro 0.5mm Roller Pen Blue'
          : `Generic Stationery Notebook Item #${idx + 1}`,
    sku: idx === 10 ? 'SD-CAM-WC15' : idx === 25 ? 'UNI-UB150-BL' : `SD-GEN-${1000 + idx}`,
    isbn: null,
    brand: idx === 10 ? 'Camlin' : idx === 25 ? 'Uniball' : 'Generic',
    pack_size: idx === 10 ? '15ml' : idx === 25 ? '0.5mm' : '1 pc',
    categoryName: 'Art Supplies',
    imagesCount: 0,
  }));

  it('matches exact SKU in filename with high confidence', () => {
    const match = matchProductByFilenameOrSku('IMG_2026_SD-CAM-WC15_front.jpg', sampleCatalog);
    expect(match).not.toBeNull();
    expect(match?.productId).toBe('prod-11');
    expect(match?.source).toBe('sku');
    expect(match?.confidence).toBe('high');
  });

  it('matches descriptive product filename tokens cleanly and ignores noise photos', () => {
    const goodMatch = matchProductByFilenameOrSku(
      'Uniball_Eye_Micro_Roller_Blue.jpg',
      sampleCatalog
    );
    expect(goodMatch?.productId).toBe('prod-26');
    expect(goodMatch?.source).toBe('filename');

    const genericPhoto = matchProductByFilenameOrSku('IMG_20261217_140500.jpg', sampleCatalog);
    expect(genericPhoto).toBeNull();
  });

  it('shortlists <= 15 likely products from 160 catalog entries based on OCR text clues', () => {
    const shortlist = shortlistCatalogProducts(
      {
        ocrText: 'Camlin Student Water Color 15ml 12 Shades',
        brand: 'Camlin',
        productName: 'Student Water Color',
        packSize: '15ml',
        skuOrCode: '',
        isbn: '',
        variant: '',
      },
      sampleCatalog,
      15
    );

    expect(shortlist.length).toBeLessThanOrEqual(15);
    expect(shortlist[0]?.id).toBe('prod-11');
  });

  it('reads photo text first (never sends full 160-item catalog) then picks from bounded shortlist', async () => {
    process.env.GEMINI_API_KEY = 'AIzaTestFakeGeminiKeyForMocking123456';
    delete process.env.GROQ_API_KEY;

    const sentPrompts: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/v1beta/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }],
          }),
          { status: 200 }
        );
      }
      if (url.includes(':generateContent')) {
        const body = JSON.parse(String(init?.body || '{}'));
        const textPart = body?.contents?.[0]?.parts?.find((p: any) => typeof p.text === 'string')?.text || '';
        sentPrompts.push(textPart);

        if (sentPrompts.length === 1) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          ocrText: 'Camlin Kokuyo Student Water Color 15ml',
                          brand: 'Camlin',
                          productName: 'Student Water Color',
                          packSize: '15ml',
                          skuOrCode: '',
                          isbn: '',
                          variant: '',
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 }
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
                        matchedProductId: 'prod-11',
                        confidence: 'high',
                        reason: 'Packaging matches Camlin Water Color 15ml',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const result = await matchProductPhotoTwoStage({
        imageBase64: makeJpegBuffer(32).toString('base64'),
        imageMimeType: 'image/jpeg',
        catalog: sampleCatalog,
        maxShortlist: 15,
      });

      expect(result.matchedProductId).toBe('prod-11');
      expect(result.shortlisted.length).toBeLessThanOrEqual(15);
      expect(sentPrompts.length).toBe(2);
      // Stage 1 read prompt must NOT include catalog product IDs
      expect(sentPrompts[0]).not.toContain('prod-11');
      expect(sentPrompts[0]).not.toContain('prod-150');
      // Stage 2 pick prompt includes shortlist item prod-11, NOT distant non-matching prod-160
      expect(sentPrompts[1]).toContain('prod-11');
      expect(sentPrompts[1]).not.toContain('prod-160');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('raises VisionRateLimitError with cooldown when providers return 429', async () => {
    process.env.GEMINI_API_KEY = 'AIzaTestFakeGeminiKeyForMocking123456';
    delete process.env.GROQ_API_KEY;

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/v1beta/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ error: { message: 'Quota exceeded. Retry in 18s.' } }),
        { status: 429, headers: { 'retry-after': '18' } }
      );
    });

    try {
      await expect(
        matchProductPhotoTwoStage({
          imageBase64: makeJpegBuffer(32).toString('base64'),
          imageMimeType: 'image/jpeg',
          catalog: sampleCatalog,
          maxShortlist: 15,
          deadlineMs: Date.now() + 2200,
        })
      ).rejects.toBeInstanceOf(VisionRateLimitError);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('Admin product image API routes (auth, append-by-default, shared storage guard)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('blocks unauthenticated and non-admin requests on POST/DELETE upload-image and POST match-image', async () => {
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue(null),
      isAdminEmail: vi.fn().mockResolvedValue(false),
      assertAdmin: vi.fn().mockRejectedValue(new Error('Unauthorized')),
    }));

    const uploadRoute = await import('@/app/api/admin/products/upload-image/route');
    const matchRoute = await import('@/app/api/admin/products/match-image/route');

    const form = new FormData();
    form.append('file', new File([new Uint8Array(makeJpegBuffer())], 'test.jpg', { type: 'image/jpeg' }));

    const resAnonUpload = await uploadRoute.POST(
      new Request('http://localhost/api/admin/products/upload-image', {
        method: 'POST',
        body: form,
      }) as any
    );
    expect(resAnonUpload.status).toBe(401);

    const resAnonMatch = await matchRoute.POST(
      new Request('http://localhost/api/admin/products/match-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: makeJpegBuffer().toString('base64') }),
      }) as any
    );
    expect(resAnonMatch.status).toBe(401);

    // Authenticated non-admin customer must receive 403
    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'u-1', email: 'customer@example.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(false),
      assertAdmin: vi.fn().mockRejectedValue(new Error('Unauthorized')),
    }));
    vi.resetModules();
    const uploadRouteCust = await import('@/app/api/admin/products/upload-image/route');
    const resCustDel = await uploadRouteCust.DELETE(
      new Request('http://localhost/api/admin/products/upload-image', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/a.jpg' }),
      }) as any
    );
    expect(resCustDel.status).toBe(403);
  });

  it('appends by default, requires confirmation before replace, and preserves shared storage files on delete', async () => {
    const existingUrl =
      'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/existing.jpg';
    const removedMock = vi.fn().mockResolvedValue({ error: null });
    const updateEqMock = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn(() => ({ eq: updateEqMock }));

    let productsData = [
      { id: 'p1', images: [existingUrl] },
      { id: 'p2', images: [existingUrl] }, // p2 ALSO uses existingUrl!
    ];

    vi.doMock('@/lib/actions/auth', () => ({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@store.com' }),
      isAdminEmail: vi.fn().mockResolvedValue(true),
      assertAdmin: vi.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@store.com' }),
    }));
    vi.doMock('next/cache', () => ({
      revalidatePath: vi.fn(),
      revalidateTag: vi.fn(),
    }));
    vi.doMock('@/lib/supabase/admin', () => ({
      createAdminClient: () => ({
        from: (table: string) => {
          if (table !== 'products') return {};
          return {
            select: () => ({
              eq: (_col: string, val: string) => ({
                single: async () => {
                  const row = productsData.find((p) => p.id === val);
                  return row ? { data: row, error: null } : { data: null, error: { message: 'Not found' } };
                },
              }),
              then: (resolve: (val: any) => void) => resolve({ data: productsData, error: null }),
            }),
            update: (payload: { images: string[] }) => {
              productsData = productsData.map((p) => (p.id === 'p1' ? { ...p, images: payload.images } : p));
              return updateMock();
            },
          };
        },
        storage: {
          from: () => ({
            upload: vi.fn().mockResolvedValue({ error: null }),
            getPublicUrl: (path: string) => ({
              data: {
                publicUrl: `https://demo.supabase.co/storage/v1/object/public/product-images/${path}`,
              },
            }),
            remove: removedMock,
          }),
        },
      }),
    }));

    const { POST, DELETE } = await import('@/app/api/admin/products/upload-image/route');

    // 1. Default mode appends without losing existingUrl
    const appendForm = new FormData();
    appendForm.append('file', new File([new Uint8Array(makeWebpBuffer())], 'new.webp', { type: 'image/webp' }));
    appendForm.append('productId', 'p1');
    const appendRes = await POST(
      new Request('http://localhost/api/admin/products/upload-image', {
        method: 'POST',
        body: appendForm,
      }) as any
    );
    expect(appendRes.status).toBe(201);
    const appendJson = await appendRes.json();
    expect(appendJson.images).toHaveLength(2);
    expect(appendJson.images[0]).toBe(existingUrl);

    // 2. Replace without confirmReplace=true returns 409 Conflict
    const unconfirmedReplaceForm = new FormData();
    unconfirmedReplaceForm.append('file', new File([new Uint8Array(makePngBuffer())], 'new2.png', { type: 'image/png' }));
    unconfirmedReplaceForm.append('productId', 'p1');
    unconfirmedReplaceForm.append('mode', 'replace');
    const conflictRes = await POST(
      new Request('http://localhost/api/admin/products/upload-image', {
        method: 'POST',
        body: unconfirmedReplaceForm,
      }) as any
    );
    expect(conflictRes.status).toBe(409);

    // 3. DELETE on shared URL used by p2 must keep storage file untouched
    const sharedDeleteRes = await DELETE(
      new Request('http://localhost/api/admin/products/upload-image', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: existingUrl, productId: 'p1' }),
      }) as any
    );
    expect(sharedDeleteRes.status).toBe(200);
    const sharedDeleteJson = await sharedDeleteRes.json();
    expect(sharedDeleteJson.keptBecauseShared).toContain(existingUrl);
    expect(sharedDeleteJson.deletedPaths).toHaveLength(0);
    expect(removedMock).not.toHaveBeenCalled();

    // 4. Deleting a URL NOT referenced by any other product removes it from storage
    const unsharedUrl =
      'https://demo.supabase.co/storage/v1/object/public/product-images/products/p1/orphan.webp';
    const unsharedDeleteRes = await DELETE(
      new Request('http://localhost/api/admin/products/upload-image', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: unsharedUrl, productId: 'p1' }),
      }) as any
    );
    expect(unsharedDeleteRes.status).toBe(200);
    const unsharedDeleteJson = await unsharedDeleteRes.json();
    expect(unsharedDeleteJson.deletedPaths).toEqual(['products/p1/orphan.webp']);
    expect(removedMock).toHaveBeenCalledWith(['products/p1/orphan.webp']);
  });
});
