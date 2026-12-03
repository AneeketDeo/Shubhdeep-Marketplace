import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { bulkDeleteProducts } from '@/lib/actions/admin';

const bulkDeleteSchema = z.object({
  ids: z
    .array(z.string().trim().min(1))
    .min(1, 'Select at least one product to delete')
    .max(500, 'Cannot delete more than 500 products in a single batch'),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = bulkDeleteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid bulk delete request' },
        { status: 400 }
      );
    }

    const result = await bulkDeleteProducts(parsed.data.ids);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'Failed to delete selected products' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      deleted: result.deleted || parsed.data.ids.length,
    });
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request' }, { status: 400 });
  }
}
