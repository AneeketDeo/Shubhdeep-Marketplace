import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  safelyDeleteProductImageObjects,
  uploadProductImageAdmin,
} from '@/lib/actions/productImages';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { PRODUCT_IMAGE_MAX_BYTES } from '@/lib/utils/productImageUpload';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const requestId = createRequestId();
  const startedAt = Date.now();

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }

    const contentLengthHeader = req.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > PRODUCT_IMAGE_MAX_BYTES + 200_000) {
      return NextResponse.json(
        { error: 'Uploaded image exceeds the 4 MB maximum file size limit.' },
        { status: 413 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Image file is required.' }, { status: 400 });
    }

    const productId = String(formData.get('productId') || '').trim() || undefined;
    const rawMode = String(formData.get('mode') || 'append').trim().toLowerCase();
    const mode: 'append' | 'replace' = rawMode === 'replace' ? 'replace' : 'append';
    const confirmReplace = String(formData.get('confirmReplace') || 'false').toLowerCase() === 'true';

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    const result = await uploadProductImageAdmin({
      buffer,
      fileName: file.name || 'product.webp',
      declaredMime: file.type,
      productId,
      mode,
      confirmReplace,
    });

    if (!result.success) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    await logAppEvent({
      level: 'info',
      category: 'admin',
      event: 'admin.product_images.upload',
      requestId,
      userId: user.id,
      durationMs: Date.now() - startedAt,
      message: `Uploaded product image (${result.mode})`,
      metadata: {
        userEmail: user.email,
        productId: result.productId || 'draft',
        mimeType: result.mimeType,
        bytes: result.bytes,
        storagePath: result.storagePath,
      },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unexpected error while uploading product image.',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      url?: string;
      urls?: string[];
      productId?: string;
    };

    const candidateUrls = [
      ...(typeof body.url === 'string' ? [body.url] : []),
      ...(Array.isArray(body.urls) ? body.urls.filter((u): u is string => typeof u === 'string') : []),
    ];

    if (candidateUrls.length === 0) {
      return NextResponse.json({ error: 'Image URL is required.' }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const excludeProductId = typeof body.productId === 'string' ? body.productId.trim() : undefined;
    const outcome = await safelyDeleteProductImageObjects(
      adminSupabase,
      candidateUrls,
      excludeProductId
    );

    return NextResponse.json({
      success: true,
      deletedPaths: outcome.deletedPaths,
      keptBecauseShared: outcome.keptBecauseShared,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unexpected error while checking product image cleanup.',
      },
      { status: 500 }
    );
  }
}
