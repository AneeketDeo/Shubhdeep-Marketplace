import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';

const MAX_SKEW_SECONDS = 300;

function verifyHmacSignature(
  timestamp: string,
  rawBody: string,
  signature: string,
  secret: string
): boolean {
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - tsNum) > MAX_SKEW_SECONDS) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function POST(req: NextRequest) {
  const secret = (process.env.REVALIDATE_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'REVALIDATE_WEBHOOK_SECRET is not configured' },
      { status: 503 }
    );
  }

  const timestamp = req.headers.get('x-ims-timestamp') || '';
  const signature = req.headers.get('x-ims-signature') || '';
  const rawBody = await req.text();

  if (!timestamp || !signature || !verifyHmacSignature(timestamp, rawBody, signature, secret)) {
    return NextResponse.json({ ok: false, error: 'Invalid signature' }, { status: 401 });
  }

  let body: {
    tags?: string[];
    productIds?: string[];
    categoryIds?: string[];
    paths?: string[];
  } = {};

  try {
    if (rawBody.trim()) {
      body = JSON.parse(rawBody);
    }
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  const tags = Array.isArray(body.tags) && body.tags.length > 0 ? body.tags : ['products'];
  for (const tag of tags.slice(0, 10)) {
    if (typeof tag === 'string' && tag.trim()) {
      revalidateTag(tag.trim(), 'max');
    }
  }

  const basePaths = Array.isArray(body.paths) && body.paths.length > 0
    ? body.paths
    : ['/', '/category/all'];

  const pathsToRevalidate = new Set<string>();
  for (const p of basePaths.slice(0, 20)) {
    if (typeof p === 'string' && p.startsWith('/')) {
      pathsToRevalidate.add(p);
    }
  }
  for (const id of (Array.isArray(body.productIds) ? body.productIds : []).slice(0, 50)) {
    if (typeof id === 'string' && id.trim()) {
      pathsToRevalidate.add(`/product/${id.trim()}`);
    }
  }
  for (const cid of (Array.isArray(body.categoryIds) ? body.categoryIds : []).slice(0, 20)) {
    if (typeof cid === 'string' && cid.trim()) {
      pathsToRevalidate.add(`/category/${cid.trim()}`);
    }
  }

  for (const p of pathsToRevalidate) {
    revalidatePath(p);
  }

  return NextResponse.json({
    ok: true,
    revalidatedAt: new Date().toISOString(),
    pathCount: pathsToRevalidate.size,
  });
}
