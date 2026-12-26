import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { z } from 'zod';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { safelyDeleteProductImageObjects } from '@/lib/actions/productImages';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAppEvent } from '@/lib/utils/logger';
import { PRODUCT_IMAGES_BUCKET } from '@/lib/utils/productImageUpload';
import { downloadExternalImageSafely } from '@/lib/utils/safeImageDownloader';
import { normalizeProductImageOnServer } from '@/lib/utils/webImageServerProcessor';

export const maxDuration = 60;

const attachBodySchema = z.object({
  imageUrl: z
    .string()
    .trim()
    .min(1, 'imageUrl is required')
    .refine((v) => {
      try {
        return new URL(v).protocol === 'https:';
      } catch {
        return false;
      }
    }, 'imageUrl must be a valid https:// URL'),
  sourcePageUrl: z.string().trim().max(1000).optional(),
  productId: z.string().trim().max(100).optional(),
  mode: z.enum(['append', 'replace']).optional().default('append'),
  confirmReplace: z.boolean().optional().default(false),
});

export async function POST(req: NextRequest) {
  let uploadedPath: string | null = null;
  const adminSupabase = createAdminClient();

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = attachBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid image attach request.' },
        { status: 400 }
      );
    }

    const { imageUrl, sourcePageUrl, productId, mode, confirmReplace } = parsed.data;
    let existingImages: string[] = [];

    if (productId) {
      const { data: prodRow, error: prodErr } = await adminSupabase
        .from('products')
        .select('id, images')
        .eq('id', productId)
        .single();
      if (prodErr || !prodRow) {
        return NextResponse.json({ error: 'Target product not found.' }, { status: 404 });
      }
      existingImages = Array.isArray(prodRow.images)
        ? prodRow.images.filter(
            (u: unknown): u is string => typeof u === 'string' && u.trim().length > 0
          )
        : [];
      if (mode === 'replace' && existingImages.length > 0 && !confirmReplace) {
        return NextResponse.json(
          {
            error:
              'Product already has image(s). Confirm replacement before overwriting.',
          },
          { status: 409 }
        );
      }
    }

    // SSRF-safe download + server-side square white canvas normalization
    const downloaded = await downloadExternalImageSafely(imageUrl);
    const normalized = await normalizeProductImageOnServer(
      downloaded.buffer,
      `harness-${productId || 'draft'}`
    );

    const safeFolder = (productId || 'draft').replace(/[^a-zA-Z0-9_-]/g, '') || 'draft';
    const nonce = crypto.randomBytes(6).toString('hex');
    const storagePath = `products/${safeFolder}/${Date.now()}-${nonce}.${normalized.ext}`;

    const { error: uploadErr } = await adminSupabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(storagePath, normalized.buffer, {
        contentType: normalized.mimeType,
        upsert: false,
        cacheControl: '31536000',
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: uploadErr.message || 'Failed to upload processed image.' },
        { status: 500 }
      );
    }

    uploadedPath = storagePath;
    const {
      data: { publicUrl },
    } = adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).getPublicUrl(storagePath);

    let updatedImages: string[] | undefined;

    if (productId) {
      updatedImages =
        mode === 'replace'
          ? [publicUrl]
          : [...existingImages.filter((u) => u !== publicUrl), publicUrl];

      const { error: updateErr } = await adminSupabase
        .from('products')
        .update({ images: updatedImages })
        .eq('id', productId);

      if (updateErr) {
        await adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([storagePath]).catch(() => {});
        uploadedPath = null;
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }

      if (mode === 'replace' && existingImages.length > 0) {
        await safelyDeleteProductImageObjects(adminSupabase, existingImages, productId);
      }

      try {
        revalidateTag('products', 'max');
        revalidatePath('/');
        revalidatePath('/category/all');
        revalidatePath('/admin/products');
        revalidatePath('/admin/products/images');
        revalidatePath(`/product/${productId}`);
      } catch {}
    }

    await logAppEvent({
      level: 'info',
      category: 'admin',
      event: 'admin.product_images.live_harness_attached',
      userId: user.id,
      message: productId
        ? 'Attached web search image directly to product from Gemini 4 Live Harness'
        : 'Staged web search image into ProductForm draft from Gemini 4 Live Harness',
      metadata: {
        productId: productId || null,
        sourceUrl: imageUrl,
        sourcePageUrl: sourcePageUrl || imageUrl,
        storedPublicUrl: publicUrl,
        approverEmail: user.email,
        mode,
      },
    });

    return NextResponse.json({
      success: true,
      publicUrl,
      images: updatedImages,
      provenance: {
        sourceUrl: imageUrl,
        sourcePageUrl: sourcePageUrl || imageUrl,
        approverEmail: user.email,
        width: normalized.originalWidth,
        height: normalized.originalHeight,
        outputWidth: normalized.outputWidth,
        outputHeight: normalized.outputHeight,
        lowResolutionWarning: normalized.lowResolutionWarning,
      },
    });
  } catch (err) {
    if (uploadedPath) {
      await adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([uploadedPath]).catch(() => {});
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to attach web image safely.',
      },
      { status: 400 }
    );
  }
}
