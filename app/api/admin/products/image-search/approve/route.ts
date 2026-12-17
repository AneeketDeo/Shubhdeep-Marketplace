import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { approveWebImageCandidateAdmin } from '@/lib/actions/webImageSearch';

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
      runId?: string;
      itemId?: string;
      candidateUrl?: string;
      mode?: 'append' | 'replace';
      confirmReplace?: boolean;
    };

    const runId = typeof body.runId === 'string' ? body.runId.trim() : '';
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    const candidateUrl = typeof body.candidateUrl === 'string' ? body.candidateUrl.trim() : '';

    if (!runId || !itemId || !candidateUrl) {
      return NextResponse.json(
        { error: 'runId, itemId, and candidateUrl are required.' },
        { status: 400 }
      );
    }

    const outcome = await approveWebImageCandidateAdmin({
      runId,
      itemId,
      candidateUrl,
      approverUserId: user.id,
      approverEmail: user.email || '',
      mode: body.mode === 'replace' ? 'replace' : 'append',
      confirmReplace: Boolean(body.confirmReplace),
    });

    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to approve candidate image.' },
      { status: 500 }
    );
  }
}
