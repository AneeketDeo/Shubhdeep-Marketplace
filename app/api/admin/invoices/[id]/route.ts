import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  assertDocumentMutableForModification,
  getInvoiceDocumentDetail,
  saveEditableDocumentItems,
  storeUploadedInvoicePageImage,
} from '@/lib/actions/invoiceTracking';
import { validateUploadedPageImage } from '@/lib/utils/invoiceUploadLimits';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const detail = await getInvoiceDocumentDetail(id);
    return NextResponse.json({ ok: true, ...detail });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Invoice document not found' },
      { status: 404 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const guard = await assertDocumentMutableForModification(id);
      if (!guard.mutable) {
        return NextResponse.json({ ok: false, error: guard.error }, { status: 409 });
      }

      const formData = await req.formData();
      const rawFile = formData.get('pageImage');
      const uploadId = String(formData.get('uploadId') || '').trim();
      const pageNumber = Math.max(1, Math.round(Number(formData.get('pageNumber') || 1)));
      const rotationDeg = Math.round(Number(formData.get('rotationDeg') || 0));

      if (!(rawFile instanceof Blob) || rawFile.size === 0 || !uploadId) {
        return NextResponse.json(
          { ok: false, error: 'Missing pageImage or uploadId' },
          { status: 400 }
        );
      }

      const buf = Buffer.from(await rawFile.arrayBuffer());
      const validation = validateUploadedPageImage(buf, rawFile.type);
      if (!validation.valid) {
        return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
      }

      const stored = await storeUploadedInvoicePageImage({
        uploadId,
        documentId: id,
        pageNumber,
        imageBuffer: buf,
        mimeType: validation.normalizedMime,
        rotationDeg,
      });

      return NextResponse.json({ ok: true, ...stored });
    }

    const body = await req.json();
    if (Array.isArray(body?.items)) {
      await saveEditableDocumentItems({
        documentId: id,
        items: body.items,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const msg = err?.message || 'Failed to update invoice document';
    const isConflict = /blocked|imported item/i.test(msg);
    return NextResponse.json(
      { ok: false, error: msg },
      { status: isConflict ? 409 : 500 }
    );
  }
}
