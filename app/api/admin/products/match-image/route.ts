import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  fetchAdminCatalogImageProducts,
  toCatalogImageMatchTargets,
} from '@/lib/actions/productImages';
import {
  matchProductPhotoTwoStage,
  VisionRateLimitError,
} from '@/lib/utils/productImageVision';
import { validateProductImageBuffer } from '@/lib/utils/productImageUpload';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      imageBase64?: string;
      mimeType?: string;
      fileName?: string;
      onlyMissingImages?: boolean;
    };

    const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    if (!rawBase64) {
      return NextResponse.json({ error: 'Preview thumbnail is required.' }, { status: 400 });
    }

    const mimeType = (body.mimeType || 'image/jpeg').trim().toLowerCase();
    const buffer = Buffer.from(rawBase64, 'base64');
    const validation = validateProductImageBuffer(
      buffer,
      body.fileName || 'thumbnail.jpg',
      mimeType,
      2 * 1024 * 1024
    );
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: validation.status });
    }

    const allProducts = await fetchAdminCatalogImageProducts();
    const filteredProducts =
      body.onlyMissingImages === true
        ? allProducts.filter((p) => p.images.length === 0)
        : allProducts;
    const targets = toCatalogImageMatchTargets(
      filteredProducts.length > 0 ? filteredProducts : allProducts
    );

    const matchResult = await matchProductPhotoTwoStage({
      imageBase64: buffer.toString('base64'),
      imageMimeType: validation.normalizedMime,
      catalog: targets,
      maxShortlist: 15,
    });

    return NextResponse.json({
      success: true,
      ...matchResult,
    });
  } catch (err) {
    if (err instanceof VisionRateLimitError) {
      return NextResponse.json(
        {
          error: err.message,
          rateLimited: true,
          retryAfterSeconds: err.retryAfterSeconds,
          clues: err.clues || null,
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to match photo using Vision AI right now.',
      },
      { status: 500 }
    );
  }
}
