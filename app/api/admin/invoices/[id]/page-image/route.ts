import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import {
  assertDocumentMutableForModification,
  storeUploadedInvoicePageImage,
} from '@/lib/actions/invoiceTracking';
import {
  getInvoiceUploadLimits,
  validateUploadedPageImage,
} from '@/lib/utils/invoiceUploadLimits';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id: documentId } = await context.params;
    const guard = await assertDocumentMutableForModification(documentId);
    if (!guard.mutable) {
      return NextResponse.json({ ok: false, error: guard.error }, { status: 409 });
    }

    const formData = await req.formData();
    const rawFile = formData.get('pageImage') ?? formData.get('file');
    const uploadId = String(formData.get('uploadId') || '').trim();
    const pageNumber = Math.max(1, Math.round(Number(formData.get('pageNumber') || 1)));
    const rotationDeg = Math.round(Number(formData.get('rotationDeg') || 0));

    if (!(rawFile instanceof Blob) || rawFile.size === 0 || !uploadId) {
      return NextResponse.json(
        { ok: false, error: 'pageImage and uploadId are required.' },
        { status: 400 }
      );
    }

    const limits = getInvoiceUploadLimits();
    const buffer = Buffer.from(await rawFile.arrayBuffer());
    const validation = validateUploadedPageImage(
      buffer,
      (rawFile.type || '').split(';')[0].trim(),
      limits.maxPageImageBytes
    );

    if (!validation.valid) {
      return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
    }

    const result = await storeUploadedInvoicePageImage({
      uploadId,
      documentId,
      pageNumber,
      imageBuffer: buffer,
      mimeType: validation.normalizedMime,
      rotationDeg,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    const msg = err?.message || 'Failed to upload page image';
    const isConflict = /blocked|imported item/i.test(msg);
    return NextResponse.json(
      { ok: false, error: msg },
      { status: isConflict ? 409 : 500 }
    );
  }
}
