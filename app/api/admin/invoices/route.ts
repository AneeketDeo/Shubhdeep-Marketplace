import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  createInvoiceUploadSession,
  getUploadResumeData,
  listInvoiceHistory,
} from '@/lib/actions/invoiceTracking';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const searchParams = req.nextUrl.searchParams;
    const resumeUpload = searchParams.get('resumeUpload') || '';
    const resumeDocument = searchParams.get('resumeDocument') || '';

    if (resumeUpload || resumeDocument) {
      const resumed = await getUploadResumeData({
        uploadId: resumeUpload || undefined,
        documentId: resumeDocument || undefined,
      });
      return NextResponse.json({ ok: true, ...resumed });
    }

    const status = searchParams.get('status') || 'all';
    const search = searchParams.get('search') || '';
    const limit = Number(searchParams.get('limit') || 100);
    const history = await listInvoiceHistory({ status, search, limit });

    return NextResponse.json({ ok: true, ...history });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to load invoice history' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const fileName = String(body?.fileName || '').trim() || 'invoice-upload';
    const rawType = String(body?.fileType || 'image').toLowerCase();
    const fileType: 'pdf' | 'image' | 'text' =
      rawType === 'pdf' || rawType === 'text' ? rawType : 'image';
    const fileSizeBytes =
      typeof body?.fileSizeBytes === 'number' && Number.isFinite(body.fileSizeBytes)
        ? Math.max(0, Math.round(body.fileSizeBytes))
        : null;
    const pageCount = Math.max(1, Math.round(Number(body?.pageCount || 1)));
    const initialPages = Array.isArray(body?.initialPages)
      ? body.initialPages.map((p: any, idx: number) => ({
          pageNumber: Math.max(1, Math.round(Number(p?.pageNumber || idx + 1))),
          status: p?.status === 'skipped' ? ('skipped' as const) : ('pending' as const),
          skipReason: p?.skipReason ? String(p.skipReason) : undefined,
          rotationDeg: Number.isFinite(Number(p?.rotationDeg)) ? Number(p.rotationDeg) : 0,
        }))
      : Array.from({ length: pageCount }, (_, idx) => ({
          pageNumber: idx + 1,
          status: 'pending' as const,
        }));

    const session = await createInvoiceUploadSession({
      fileName,
      fileType,
      fileSizeBytes,
      pageCount,
      uploadedBy: user.id,
      uploadedByEmail: user.email ?? null,
      initialPages,
    });

    return NextResponse.json({ ok: true, ...session }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to create invoice upload session' },
      { status: 500 }
    );
  }
}
