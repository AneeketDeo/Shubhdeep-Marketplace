import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUser } from '@/lib/actions/auth';
import { logAppEvent } from '@/lib/utils/logger';

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(3, 'Please write a short review (at least 3 characters)').max(600),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return NextResponse.json({ reviews: [] });
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('product_reviews')
      .select('id, product_id, author_name, rating, comment, created_at')
      .eq('product_id', id)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      return NextResponse.json({ reviews: [] });
    }

    const reviews = (data || []).map((row) => ({
      id: row.id,
      productId: row.product_id,
      authorName: row.author_name || 'Verified Buyer',
      rating: Number(row.rating),
      comment: row.comment,
      createdAt: row.created_at,
      verified: true,
    }));

    return NextResponse.json({ reviews });
  } catch {
    return NextResponse.json({ reviews: [] });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: 'Please sign in to submit a product rating and review.' },
        { status: 401 }
      );
    }

    const { id: productId } = await context.params;
    const body = await req.json();
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid review input' },
        { status: 400 }
      );
    }

    const authorName =
      (user.user_metadata?.full_name as string) ||
      (user.email ? user.email.split('@')[0] : 'Customer');

    const fallbackReview = {
      id: `rev_${Date.now()}`,
      productId,
      authorName,
      rating: parsed.data.rating,
      comment: parsed.data.comment,
      createdAt: new Date().toISOString(),
      verified: true,
    };

    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const adminSupabase = createAdminClient();
        const { data: inserted, error } = await adminSupabase
          .from('product_reviews')
          .insert({
            product_id: productId,
            user_id: user.id,
            author_name: authorName,
            rating: parsed.data.rating,
            comment: parsed.data.comment,
          })
          .select('id, product_id, author_name, rating, comment, created_at')
          .single();

        if (!error && inserted) {
          await logAppEvent({
            level: 'info',
            category: 'catalog',
            event: 'product.review_created',
            message: `Review (${parsed.data.rating}/5) added for product ${productId}`,
            userId: user.id,
            actorEmail: user.email,
          });
          return NextResponse.json({
            persistedToDb: true,
            review: {
              id: inserted.id,
              productId: inserted.product_id,
              authorName: inserted.author_name,
              rating: Number(inserted.rating),
              comment: inserted.comment,
              createdAt: inserted.created_at,
              verified: true,
            },
          });
        }
      } catch {
        // Fallback smoothly if table migration has not been applied yet
      }
    }

    return NextResponse.json({
      persistedToDb: false,
      review: fallbackReview,
    });
  } catch {
    return NextResponse.json({ error: 'Unable to submit review' }, { status: 500 });
  }
}
