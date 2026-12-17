import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { pruneExpiredInvoiceImages } from '@/lib/actions/invoiceTracking';

async function isAuthorizedCleanupRequest(req: NextRequest): Promise<boolean> {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = req.headers.get('authorization') || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  const user = await getCurrentUser();
  return Boolean(user && (await isAdminEmail(user.email)));
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorizedCleanupRequest(req))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await pruneExpiredInvoiceImages();
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Cleanup failed' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
