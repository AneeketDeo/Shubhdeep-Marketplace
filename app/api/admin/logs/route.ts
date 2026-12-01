import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  createRequestId,
  logAppEvent,
  pruneExpiredApplicationLogs,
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

  const pruneResult = await pruneExpiredApplicationLogs();
  await logAppEvent({
    level: 'info',
    category: 'admin',
    event: 'admin.logs.retention_pruned',
    message: `Pruned ${pruneResult.prunedCount} expired log(s) older than ${pruneResult.retentionDays} days`,
    requestId: createRequestId(),
    userId: user.id,
    actorEmail: user.email,
    metadata: pruneResult,
  });

  return NextResponse.json({ ok: true, ...pruneResult });
}
