import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { processSingleWebSearchStepAdmin } from '@/lib/actions/webImageSearch';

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
      editedQuery?: string;
    };

    const runId = typeof body.runId === 'string' ? body.runId.trim() : '';
    if (!runId) {
      return NextResponse.json({ error: 'runId is required.' }, { status: 400 });
    }

    const outcome = await processSingleWebSearchStepAdmin({
      runId,
      itemId: typeof body.itemId === 'string' ? body.itemId.trim() || undefined : undefined,
      editedQuery: typeof body.editedQuery === 'string' ? body.editedQuery : undefined,
      actorEmail: user.email || '',
    });

    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Web image search step failed.' },
      { status: 500 }
    );
  }
}
