import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { mergeInvoiceDocumentsInDb } from '@/lib/actions/invoiceTracking';

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const primaryDocumentId = String(body?.primaryDocumentId || '').trim();
    const targetDocumentId = String(body?.targetDocumentId || '').trim();

    if (!primaryDocumentId || !targetDocumentId) {
      return NextResponse.json(
        { ok: false, error: 'primaryDocumentId and targetDocumentId are required.' },
        { status: 400 }
      );
    }

    await mergeInvoiceDocumentsInDb({ primaryDocumentId, targetDocumentId });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const msg = err?.message || 'Failed to merge invoice documents';
    const isConflict = /blocked|imported item/i.test(msg);
    return NextResponse.json(
      { ok: false, error: msg },
      { status: isConflict ? 409 : 500 }
    );
  }
}
