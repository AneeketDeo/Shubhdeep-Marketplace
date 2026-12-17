import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  createWebImageTrialRunAdmin,
  getLatestOrSpecificTrialRunAdmin,
} from '@/lib/actions/webImageSearch';

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }

    const runId = req.nextUrl.searchParams.get('runId')?.trim() || undefined;
    const data = await getLatestOrSpecificTrialRunAdmin(runId);
    return NextResponse.json({ success: true, ...data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load web image search trial.' },
      { status: 500 }
    );
  }
}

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
      cohortSize?: number;
      maxSearchCalls?: number;
      maxAiCalls?: number;
    };

    const data = await createWebImageTrialRunAdmin({
      userId: user.id,
      userEmail: user.email || '',
      cohortSize: body.cohortSize,
      maxSearchCalls: body.maxSearchCalls,
      maxAiCalls: body.maxAiCalls,
    });

    return NextResponse.json({ success: true, ...data }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to start web image search trial.' },
      { status: 500 }
    );
  }
}
