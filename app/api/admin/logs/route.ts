import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  clearApplicationLogs,
  createRequestId,
  logAppEvent,
  readApplicationLogs,
} from '@/lib/utils/logger';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const level = req.nextUrl.searchParams.get('level') || 'all';
  const category = req.nextUrl.searchParams.get('category') || 'all';
  const search = req.nextUrl.searchParams.get('search') || '';
  const limitParam = Number(req.nextUrl.searchParams.get('limit') || '100');

  const result = await readApplicationLogs({
    level,
    category,
    search,
    limit: Number.isFinite(limitParam) ? limitParam : 100,
  });

  return NextResponse.json({ ok: true, ...result });
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await clearApplicationLogs();
  await logAppEvent({
    level: 'info',
    category: 'admin',
    event: 'admin.logs.cleared',
    message: 'Admin cleared stored application logs',
    requestId: createRequestId(),
    userId: user.id,
    actorEmail: user.email,
  });

  return NextResponse.json({ ok: true });
}
