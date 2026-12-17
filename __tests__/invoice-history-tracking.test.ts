import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PGlite } from '@electric-sql/pglite';

const testState = vi.hoisted(() => ({
  client: null as any,
  getCurrentUserMock: vi.fn(),
  isAdminEmailMock: vi.fn(),
  assertAdminMock: vi.fn(),
  getCategoriesMock: vi.fn(),
  getProductsMock: vi.fn(),
  revalidatePathMock: vi.fn(),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return { ...actual, cache: (fn: unknown) => fn };
});

vi.mock('next/cache', () => ({
  revalidatePath: testState.revalidatePathMock,
  revalidateTag: vi.fn(),
}));

vi.mock('@/lib/actions/auth', () => ({
  getCurrentUser: testState.getCurrentUserMock,
  isAdminEmail: testState.isAdminEmailMock,
  assertAdmin: testState.assertAdminMock,
}));

vi.mock('@/lib/actions/products', () => ({
  getCategories: testState.getCategoriesMock,
  getProducts: testState.getProductsMock,
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => testState.client),
}));

import { importInvoiceProducts } from '@/lib/actions/admin';
import {
  assertDocumentMutableForModification,
  createInvoiceUploadSession,
  findAlreadyImportedInvoiceConflicts,
  listInvoiceHistory,
  mergeInvoiceDocumentsInDb,
  pruneExpiredInvoiceImages,
  recordPageParseResult,
  storeUploadedInvoicePageImage,
} from '@/lib/actions/invoiceTracking';
import { DEFAULT_INVOICE_MAX_PDF_BYTES } from '@/lib/utils/invoiceUploadLimits';
import { mergeInvoiceGroupIntoPrevious, InvoiceGroup } from '@/lib/utils/invoiceReviewHelpers';
import { POST as extractPost } from '@/app/api/admin/products/invoice-extract/route';
import { POST as mergePost } from '@/app/api/admin/invoices/merge/route';
import { POST as pageImagePost } from '@/app/api/admin/invoices/[id]/page-image/route';
import { GET as cleanupGet } from '@/app/api/admin/invoices/cleanup/route';

const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

/**
 * Lightweight PostgREST-compatible Supabase adapter backed by a REAL PostgreSQL instance (PGlite)
 * so PL/pgSQL functions, FOR UPDATE locks, FK/CHECK/UNIQUE constraints, and SQL updates execute for real.
 */
function createPgliteSupabaseAdapter(db: PGlite) {
  const bucketStore = new Map<string, { buf: Buffer; contentType: string }>();

  const buildQuery = (table: string) => {
    let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
    let selectCols = '*';
    let selectOpts: { count?: string; head?: boolean } = {};
    let payloadData: any = null;
    let onConflictCols: string | null = null;
    const filters: Array<{ col: string; cmp: string; val: any }> = [];
    let orderClause: { col: string; asc: boolean } | null = null;
    let limitCount: number | null = null;

    const builder: any = {
      select(cols = '*', opts: any = {}) {
        selectCols = cols;
        selectOpts = opts || {};
        return builder;
      },
      insert(data: any) {
        op = 'insert';
        payloadData = data;
        return builder;
      },
      upsert(data: any, opts?: { onConflict?: string }) {
        op = 'upsert';
        payloadData = data;
        onConflictCols = opts?.onConflict || null;
        return builder;
      },
      update(data: any) {
        op = 'update';
        payloadData = data;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push({ col, cmp: '=', val });
        return builder;
      },
      neq(col: string, val: any) {
        filters.push({ col, cmp: '<>', val });
        return builder;
      },
      in(col: string, val: any[]) {
        filters.push({ col, cmp: 'IN', val });
        return builder;
      },
      is(col: string, val: any) {
        filters.push({ col, cmp: 'IS', val });
        return builder;
      },
      not(col: string, cmp: string, val: any) {
        filters.push({ col, cmp: `NOT_${cmp.toUpperCase()}`, val });
        return builder;
      },
      lt(col: string, val: any) {
        filters.push({ col, cmp: '<', val });
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderClause = { col, asc: opts?.ascending !== false };
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      async single() {
        const res = await exec();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        if (!row) return { data: null, error: { message: 'Row not found' } };
        return { data: row, error: null };
      },
      async maybeSingle() {
        const res = await exec();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data ?? null;
        return { data: row, error: null };
      },
      then(resolve: any, reject: any) {
        return exec().then(resolve, reject);
      },
    };

    const buildWhere = (params: any[]) => {
      if (filters.length === 0) return '';
      const clauses = filters.map((f) => {
        if (f.cmp === 'IS') {
          return `${f.col} IS ${f.val === null ? 'NULL' : String(f.val)}`;
        }
        if (f.cmp === 'NOT_IS') {
          return `${f.col} IS NOT ${f.val === null ? 'NULL' : String(f.val)}`;
        }
        if (f.cmp === 'IN' || f.cmp === 'NOT_IN') {
          let arr = f.val;
          if (typeof arr === 'string' && arr.startsWith('(')) {
            arr = arr
              .slice(1, -1)
              .split(',')
              .map((s) => s.trim().replace(/^"|"$/g, ''));
          }
          if (!Array.isArray(arr) || arr.length === 0) {
            return f.cmp === 'IN' ? '1 = 0' : '1 = 1';
          }
          const placeholders = arr.map((v) => {
            params.push(v);
            return `$${params.length}`;
          });
          return `${f.col} ${f.cmp === 'IN' ? 'IN' : 'NOT IN'} (${placeholders.join(', ')})`;
        }
        params.push(f.val);
        return `${f.col} ${f.cmp} $${params.length}`;
      });
      return ` WHERE ${clauses.join(' AND ')}`;
    };

    const exec = async (): Promise<{ data: any; error: any; count?: number }> => {
      try {
        const params: any[] = [];
        if (op === 'select') {
          const where = buildWhere(params);
          const ord = orderClause
            ? ` ORDER BY ${orderClause.col} ${orderClause.asc ? 'ASC' : 'DESC'}`
            : '';
          const lim = limitCount !== null ? ` LIMIT ${limitCount}` : '';

          if (selectOpts.head && selectOpts.count === 'exact') {
            const cntRes = await db.query<{ c: string }>(
              `SELECT COUNT(*)::text AS c FROM public.${table}${where}`,
              params
            );
            return { data: null, count: Number(cntRes.rows[0]?.c || 0), error: null };
          }

          // Handle Supabase embedded relation patterns used by our queries
          let sql = `SELECT * FROM public.${table}${where}${ord}${lim}`;
          if (table === 'purchase_receipts' && selectCols.includes('suppliers(name)')) {
            sql = `SELECT pr.*, json_build_object('name', s.name) AS suppliers FROM public.purchase_receipts pr LEFT JOIN public.suppliers s ON s.id = pr.supplier_id${where}${ord}${lim}`;
          } else if (table === 'invoice_documents' && selectCols.includes('invoice_uploads(*)')) {
            sql = `SELECT d.*, row_to_json(u.*) AS invoice_uploads FROM public.invoice_documents d LEFT JOIN public.invoice_uploads u ON u.id = d.upload_id${where.replace(
              /\b([a-z_]+)\b/g,
              (m) =>
                ['merged_into_document_id', 'status', 'supplier_name', 'invoice_number', 'invoice_number_key', 'upload_id', 'id', 'created_at'].includes(m)
                  ? `d.${m}`
                  : m
            )}${ord ? ord.replace('ORDER BY ', 'ORDER BY d.') : ''}${lim}`;
          } else if (table === 'invoice_document_items' && selectCols.includes('products(')) {
            sql = `SELECT i.*, CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'title', p.title, 'stock', p.stock, 'price', p.price) END AS products FROM public.invoice_document_items i LEFT JOIN public.products p ON p.id = i.product_id${where.replace(
              /\b([a-z_]+)\b/g,
              (m) => (['document_id', 'id', 'line_number'].includes(m) ? `i.${m}` : m)
            )}${ord ? ord.replace('ORDER BY ', 'ORDER BY i.') : ''}${lim}`;
          }

          const res = await db.query(sql, params);
          return { data: res.rows, count: res.rows.length, error: null };
        }

        if (op === 'insert' || op === 'upsert') {
          const rows = Array.isArray(payloadData) ? payloadData : [payloadData];
          const inserted: any[] = [];
          for (const row of rows) {
            const cols = Object.keys(row).filter((k) => row[k] !== undefined);
            const vals = cols.map((k) => {
              const v = row[k];
              if (
                table === 'invoice_document_items' ||
                table === 'invoice_documents' ||
                table === 'settings' ||
                table === 'products'
              ) {
                if (k === 'warnings' || k === 'page_image_paths' || k === 'payload_snapshot' || k === 'value' || k === 'variants') {
                  return v === null ? null : JSON.stringify(v);
                }
              }
              return v;
            });
            const rowParams = vals.map((v, idx) => {
              params.push(v);
              return `$${params.length - vals.length + idx + 1}`.replace(/.*/, () => `$${params.length}`);
            });
            // Simpler fresh per-row params array:
            const singleParams = vals;
            const ph = singleParams.map((_, idx) => `$${idx + 1}`).join(', ');
            let sql = `INSERT INTO public.${table} (${cols.join(', ')}) VALUES (${ph})`;
            if (op === 'upsert' && onConflictCols) {
              const conflictList = onConflictCols
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              const updateSet = cols
                .filter((c) => !conflictList.includes(c))
                .map((c) => `${c} = EXCLUDED.${c}`)
                .join(', ');
              sql += updateSet
                ? ` ON CONFLICT (${conflictList.join(', ')}) DO UPDATE SET ${updateSet}`
                : ` ON CONFLICT (${conflictList.join(', ')}) DO NOTHING`;
            }
            sql += ' RETURNING *';
            const r = await db.query(sql, singleParams);
            if (r.rows[0]) inserted.push(r.rows[0]);
          }
          return { data: inserted, error: null };
        }

        if (op === 'update') {
          const cols = Object.keys(payloadData).filter((k) => payloadData[k] !== undefined);
          const sets = cols.map((k) => {
            let v = payloadData[k];
            if (k === 'warnings' || k === 'page_image_paths' || k === 'payload_snapshot' || k === 'value' || k === 'variants') {
              v = v === null ? null : JSON.stringify(v);
            }
            params.push(v);
            return `${k} = $${params.length}`;
          });
          const where = buildWhere(params);
          const r = await db.query(
            `UPDATE public.${table} SET ${sets.join(', ')}${where} RETURNING *`,
            params
          );
          return { data: r.rows, error: null };
        }

        if (op === 'delete') {
          const where = buildWhere(params);
          const r = await db.query(`DELETE FROM public.${table}${where} RETURNING *`, params);
          return { data: r.rows, error: null };
        }

        return { data: null, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'SQL error' } };
      }
    };

    return builder;
  };

  return {
    bucketStore,
    from: (table: string) => buildQuery(table),
    async rpc(fnName: string, args: Record<string, any> = {}) {
      try {
        if (fnName === 'import_invoice_document_item_atomic') {
          const res = await db.query<{ result: any }>(
            `SELECT public.import_invoice_document_item_atomic(
              $1::uuid, $2::text, $3::text, $4::text, $5::text,
              $6::numeric, $7::numeric, $8::integer, $9::uuid, $10::text[],
              $11::jsonb, $12::uuid, $13::boolean, $14::uuid, $15::text, $16::uuid
            ) AS result`,
            [
              args.p_document_id ?? null,
              args.p_client_row_id ?? '',
              args.p_mode ?? 'create',
              args.p_title ?? '',
              args.p_description ?? '',
              args.p_price ?? 0,
              args.p_mrp ?? null,
              args.p_stock ?? 0,
              args.p_category_id ?? null,
              args.p_images ?? [],
              args.p_variants ? JSON.stringify(args.p_variants) : null,
              args.p_target_product_id ?? null,
              Boolean(args.p_update_mrp),
              args.p_actor_user_id ?? null,
              args.p_actor_email ?? null,
              args.p_item_id ?? null,
            ]
          );
          return { data: res.rows[0]?.result ?? null, error: null };
        }

        if (fnName === 'recompute_invoice_document_status') {
          const res = await db.query<{ result: string }>(
            `SELECT public.recompute_invoice_document_status($1::uuid, $2::uuid, $3::text) AS result`,
            [args.p_document_id, args.p_actor_user_id ?? null, args.p_actor_email ?? null]
          );
          return { data: res.rows[0]?.result ?? null, error: null };
        }

        return { data: null, error: { message: `Unknown RPC ${fnName}` } };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'RPC failure' } };
      }
    },
    storage: {
      from(bucket: string) {
        return {
          async upload(objectPath: string, body: Buffer | Uint8Array, opts?: { contentType?: string }) {
            bucketStore.set(`${bucket}/${objectPath}`, {
              buf: Buffer.from(body),
              contentType: opts?.contentType || 'image/jpeg',
            });
            return { data: { path: objectPath }, error: null };
          },
          async download(objectPath: string) {
            const hit = bucketStore.get(`${bucket}/${objectPath}`);
            if (!hit) return { data: null, error: { message: 'Not found in storage' } };
            return { data: new Blob([new Uint8Array(hit.buf)], { type: hit.contentType }), error: null };
          },
          async remove(paths: string[]) {
            const deleted: Array<{ name: string }> = [];
            for (const p of paths) {
              if (bucketStore.delete(`${bucket}/${p}`)) deleted.push({ name: p });
            }
            return { data: deleted, error: null };
          },
          async createSignedUrl(objectPath: string, expiresIn: number) {
            return {
              data: { signedUrl: `https://signed.local/${bucket}/${objectPath}?exp=${expiresIn}` },
              error: null,
            };
          },
        };
      },
    },
  };
}

describe('Real-DB Invoice Upload Tracking, Atomic Import, Re-Parse Guards & Retention', () => {
  let db: PGlite;
  let adapter: ReturnType<typeof createPgliteSupabaseAdapter>;
  const adminUserId = '11111111-1111-4111-8111-111111111111';
  const catId = '22222222-2222-4222-8222-222222222222';
  const existingProdId = '33333333-3333-4333-8333-333333333333';

  beforeAll(async () => {
    db = new PGlite();

    // Create minimal prerequisite Supabase auth, roles + store schema cleanly before executing real migration SQL
    await db.exec(`
      DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (
        id UUID PRIMARY KEY,
        email TEXT
      );
      INSERT INTO auth.users (id, email) VALUES ('${adminUserId}', 'admin@store.com');

      CREATE TABLE IF NOT EXISTS public.categories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS public.products (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        price NUMERIC(10,2) NOT NULL DEFAULT 0,
        mrp NUMERIC(10,2),
        stock INTEGER NOT NULL DEFAULT 0,
        category_id UUID REFERENCES public.categories(id),
        images TEXT[] DEFAULT ARRAY[]::TEXT[],
        variants JSONB,
        created_at TIMESTAMPTZ DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS public.suppliers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS public.purchase_receipts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        receipt_number TEXT,
        supplier_id UUID REFERENCES public.suppliers(id),
        supplier_doc_no TEXT,
        received_date DATE
      );

      CREATE TABLE IF NOT EXISTS public.settings (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS public.application_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at TIMESTAMPTZ DEFAULT now(),
        retain_until TIMESTAMPTZ,
        level TEXT,
        category TEXT,
        event TEXT,
        message TEXT,
        request_id TEXT,
        user_id UUID,
        actor_email TEXT,
        duration_ms INTEGER,
        metadata JSONB
      );

      INSERT INTO public.settings (key, value) VALUES (
        'imported_invoice_fingerprints',
        '[{"supplierName":"Legacy Vendor Co","invoiceNumber":"LEG-100","itemCount":2,"importedAt":"2026-11-01T10:00:00Z"}]'::jsonb
      );
    `);

    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '20261217_invoice_tracking.sql'),
      'utf8'
    );
    await db.exec(migrationSql);

    adapter = createPgliteSupabaseAdapter(db);
    testState.client = adapter;
  });

  afterAll(async () => {
    await db?.close();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://real-test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'real-service-role-test-key';
    process.env.ADMIN_EMAIL = 'admin@store.com';

    testState.getCurrentUserMock.mockResolvedValue({ id: adminUserId, email: 'admin@store.com' });
    testState.isAdminEmailMock.mockResolvedValue(true);
    testState.assertAdminMock.mockResolvedValue({ id: adminUserId, email: 'admin@store.com' });
    testState.getCategoriesMock.mockResolvedValue([{ id: catId, name: 'Stationery' }]);
    testState.getProductsMock.mockResolvedValue([
      {
        id: existingProdId,
        title: 'Pilot V7 Blue Pen',
        price: 75,
        mrp: 75,
        stock: 10,
        category_id: catId,
        sku: 'V7-BLU',
        images: [],
      },
    ]);

    await db.exec(`
      DELETE FROM public.invoice_document_items;
      DELETE FROM public.invoice_documents WHERE upload_id <> '00000000-0000-4000-8000-000000000001';
      DELETE FROM public.invoice_uploads WHERE id <> '00000000-0000-4000-8000-000000000001';
      DELETE FROM public.products;
      DELETE FROM public.categories;
      INSERT INTO public.categories (id, name) VALUES ('${catId}', 'Stationery');
      INSERT INTO public.products (id, title, price, mrp, stock, category_id)
      VALUES ('${existingProdId}', 'Pilot V7 Blue Pen', 75, 75, 10, '${catId}');
    `);
    adapter.bucketStore.clear();
  });

  it('verifies RLS enabled with ZERO authenticated/anon policies and legacy fingerprint migration kept intact', async () => {
    const rlsRes = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('invoice_uploads','invoice_documents','invoice_document_items')`
    );
    expect(rlsRes.rows).toHaveLength(3);
    for (const r of rlsRes.rows) {
      expect(r.relrowsecurity).toBe(true);
    }

    const policyRes = await db.query<{ policyname: string }>(
      `SELECT policyname FROM pg_policies WHERE tablename IN ('invoice_uploads','invoice_documents','invoice_document_items')`
    );
    expect(policyRes.rows).toHaveLength(0);

    // Requirement #5: settings.imported_invoice_fingerprints still intact AND migrated into invoice_documents
    const settingsRow = await db.query<{ value: any }>(
      `SELECT value FROM public.settings WHERE key = 'imported_invoice_fingerprints'`
    );
    expect(settingsRow.rows).toHaveLength(1);
    expect(settingsRow.rows[0].value[0].invoiceNumber).toBe('LEG-100');

    const migratedDoc = await db.query<{ supplier_name: string; invoice_number: string; status: string }>(
      `SELECT supplier_name, invoice_number, status FROM public.invoice_documents WHERE invoice_number = 'LEG-100'`
    );
    expect(migratedDoc.rows).toHaveLength(1);
    expect(migratedDoc.rows[0].status).toBe('imported');

    // Verify SECURITY DEFINER RPCs cannot be executed by anon or authenticated roles, only service_role
    const privRes = await db.query<{
      proname: string;
      anon_can: boolean;
      user_can: boolean;
      service_can: boolean;
    }>(
      `SELECT proname,
              has_function_privilege('anon', oid, 'EXECUTE') AS anon_can,
              has_function_privilege('authenticated', oid, 'EXECUTE') AS user_can,
              has_function_privilege('service_role', oid, 'EXECUTE') AS service_can
       FROM pg_proc
       WHERE proname IN ('import_invoice_document_item_atomic', 'recompute_invoice_document_status')
       ORDER BY proname`
    );
    expect(privRes.rows).toHaveLength(2);
    for (const row of privRes.rows) {
      expect(row.anon_can).toBe(false);
      expect(row.user_can).toBe(false);
      expect(row.service_can).toBe(true);
    }
  });

  it('Req #1 (Real Postgres DB): executes item import atomically and prevents double-stock on concurrent & repeated requests', async () => {
    const { upload, documents } = await createInvoiceUploadSession({
      fileName: 'concurrent-test.pdf',
      fileType: 'pdf',
      pageCount: 1,
      uploadedBy: adminUserId,
      uploadedByEmail: 'admin@store.com',
      initialPages: [{ pageNumber: 1, status: 'pending' }],
    });
    const docId = documents[0].id;

    await storeUploadedInvoicePageImage({
      uploadId: upload.id,
      documentId: docId,
      pageNumber: 1,
      imageBuffer: Buffer.from(VALID_JPEG_BYTES),
      mimeType: 'image/jpeg',
    });

    await recordPageParseResult({
      documentId: docId,
      status: 'parsed',
      invoice: {
        supplierName: 'Vagad Enterprises',
        invoiceNumber: 'CONC-001',
        invoiceDate: '2026-12-17',
        invoiceType: 'digital',
        invoiceTotal: 600,
        warnings: [],
      },
      items: [
        {
          tempId: `${docId}::r1`,
          lineNumber: 1,
          rawLine: 'Pilot V7 Blue Pen',
          title: 'Pilot V7 Blue Pen',
          description: '',
          category_id: catId,
          category_name: 'Stationery',
          mrp: 75,
          price: 75,
          purchaseRate: 50,
          lineAmount: 250,
          quantity: 5,
          freeQuantity: 0,
          stock: 5,
          hsn: '',
          gstPercent: null,
          mrpSource: 'column',
          needsReview: false,
          reviewReason: '',
          notes: '',
          confidence: 'high',
          matchedProductId: existingProdId,
          matchedProductTitle: 'Pilot V7 Blue Pen',
          matchedProductStock: 10,
          matchReason: 'title',
          action: 'restock',
          selected: true,
        },
        {
          tempId: `${docId}::r2`,
          lineNumber: 2,
          rawLine: 'Camlin Sketch Book A4 MRP 90',
          title: 'Camlin Sketch Book A4',
          description: 'Drawing book',
          category_id: catId,
          category_name: 'Stationery',
          mrp: 90,
          price: 90,
          purchaseRate: 60,
          lineAmount: 240,
          quantity: 4,
          freeQuantity: 0,
          stock: 4,
          hsn: '',
          gstPercent: null,
          mrpSource: 'title',
          needsReview: false,
          reviewReason: '',
          notes: '',
          confidence: 'high',
          matchedProductId: null,
          matchedProductTitle: null,
          matchedProductStock: null,
          matchReason: null,
          action: 'create',
          selected: true,
        },
      ],
      providerUsed: 'gemini',
      modelUsed: 'gemini-3.8-flash',
    });

    // Fire TWO CONCURRENT import requests + ONE REPEATED request for the SAME restock item
    const [rA, rB] = await Promise.all([
      importInvoiceProducts({
        createItems: [],
        restockItems: [
          {
            clientRowId: `${docId}::r1`,
            documentId: docId,
            productId: existingProdId,
            title: 'Pilot V7 Blue Pen',
            addStock: 5,
            price: 75,
          },
        ],
      }),
      importInvoiceProducts({
        createItems: [],
        restockItems: [
          {
            clientRowId: `${docId}::r1`,
            documentId: docId,
            productId: existingProdId,
            title: 'Pilot V7 Blue Pen',
            addStock: 5,
            price: 75,
          },
        ],
      }),
    ]);

    // Total restocks applied across BOTH concurrent calls MUST equal strictly 1 (never 2!)
    expect(rA.restocked + rB.restocked).toBe(1);
    expect(rA.alreadyImportedRowIds.length + rB.alreadyImportedRowIds.length).toBe(1);

    // Check REAL Postgres DB state: stock must be 10 + 5 = 15 (NOT 20!) and document status = 'partially_imported'
    const prodRow = await db.query<{ stock: number }>(`SELECT stock FROM public.products WHERE id = $1`, [existingProdId]);
    expect(prodRow.rows[0].stock).toBe(15);

    const docAfterPartial = await db.query<{ status: string }>(
      `SELECT status FROM public.invoice_documents WHERE id = $1`,
      [docId]
    );
    expect(docAfterPartial.rows[0].status).toBe('partially_imported');

    // Now finish remaining create item -> document becomes 'imported' and retention = ~90 days; purchase_receipts stays 0!
    const rFinish = await importInvoiceProducts({
      createItems: [
        {
          clientRowId: `${docId}::r2`,
          documentId: docId,
          title: 'Camlin Sketch Book A4',
          description: 'Drawing book',
          price: 90,
          mrp: 90,
          stock: 4,
          category_id: catId,
          images: [],
        },
      ],
      restockItems: [],
      invoiceRecords: [{ documentId: docId, supplierName: 'Vagad Enterprises', invoiceNumber: 'CONC-001', itemCount: 1 }],
    });
    expect(rFinish.created).toBe(1);

    const docFinal = await db.query<{ status: string }>(
      `SELECT status FROM public.invoice_documents WHERE id = $1`,
      [docId]
    );
    expect(docFinal.rows[0].status).toBe('imported');

    const prCount = await db.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM public.purchase_receipts`);
    expect(Number(prCount.rows[0].c)).toBe(0); // Req #8: Never auto-created purchase_receipts
  });

  it('Req #2: blocks re-parse, rotate, and merge whenever an invoice has imported items', async () => {
    const { upload, documents } = await createInvoiceUploadSession({
      fileName: 'lock-guard.pdf',
      fileType: 'pdf',
      pageCount: 2,
      uploadedBy: adminUserId,
      uploadedByEmail: 'admin@store.com',
      initialPages: [
        { pageNumber: 1, status: 'pending' },
        { pageNumber: 2, status: 'pending' },
      ],
    });
    const doc1 = documents[0].id;
    const doc2 = documents[1].id;

    await storeUploadedInvoicePageImage({
      uploadId: upload.id,
      documentId: doc1,
      pageNumber: 1,
      imageBuffer: Buffer.from(VALID_JPEG_BYTES),
      mimeType: 'image/jpeg',
    });

    await recordPageParseResult({
      documentId: doc1,
      status: 'parsed',
      invoice: {
        supplierName: 'Vagad',
        invoiceNumber: 'LOCK-1',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: 100,
        warnings: [],
      },
      items: [
        {
          tempId: `${doc1}::r1`,
          lineNumber: 1,
          rawLine: 'Pilot V7 Blue Pen',
          title: 'Pilot V7 Blue Pen',
          description: '',
          category_id: catId,
          category_name: 'Stationery',
          mrp: 75,
          price: 75,
          purchaseRate: 50,
          lineAmount: 50,
          quantity: 1,
          freeQuantity: 0,
          stock: 1,
          hsn: '',
          gstPercent: null,
          mrpSource: 'column',
          needsReview: false,
          reviewReason: '',
          notes: '',
          confidence: 'high',
          matchedProductId: existingProdId,
          matchedProductTitle: 'Pilot V7 Blue Pen',
          matchedProductStock: 10,
          matchReason: 'title',
          action: 'restock',
          selected: true,
        },
      ],
    });

    // Import that single item -> doc1 now has imported item
    const imp = await importInvoiceProducts({
      createItems: [],
      restockItems: [
        {
          clientRowId: `${doc1}::r1`,
          documentId: doc1,
          productId: existingProdId,
          title: 'Pilot V7 Blue Pen',
          addStock: 1,
        },
      ],
    });
    expect(imp.restocked).toBe(1);

    // 1. Server guard detects lock
    const guard = await assertDocumentMutableForModification(doc1);
    expect(guard.mutable).toBe(false);
    expect(guard.importedCount).toBe(1);

    // 2. Re-parse route returns 409 Conflict
    const reparseForm = new FormData();
    reparseForm.append('documentId', doc1);
    reparseForm.append('uploadId', upload.id);
    reparseForm.append('pageNumber', '1');
    reparseForm.append('invoiceFile', new Blob([VALID_JPEG_BYTES], { type: 'image/jpeg' }), 'p1.jpg');
    const extractRes = await extractPost(
      new NextRequest('http://localhost/api/admin/products/invoice-extract', {
        method: 'POST',
        body: reparseForm,
      })
    );
    expect(extractRes.status).toBe(409);

    // 3. Rotate / page-image upload route returns 409 Conflict
    const rotForm = new FormData();
    rotForm.append('uploadId', upload.id);
    rotForm.append('pageNumber', '1');
    rotForm.append('rotationDeg', '90');
    rotForm.append('pageImage', new Blob([VALID_JPEG_BYTES], { type: 'image/jpeg' }), 'p1-rot.jpg');
    const rotRes = await pageImagePost(
      new NextRequest(`http://localhost/api/admin/invoices/${doc1}/page-image`, {
        method: 'POST',
        body: rotForm,
      }),
      { params: Promise.resolve({ id: doc1 }) }
    );
    expect(rotRes.status).toBe(409);

    // 4. Merge API returns 409 Conflict + DB merge rejects + pure UI helper returns unchanged groups
    const mergeRes = await mergePost(
      new NextRequest('http://localhost/api/admin/invoices/merge', {
        method: 'POST',
        body: JSON.stringify({ primaryDocumentId: doc1, targetDocumentId: doc2 }),
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(mergeRes.status).toBe(409);
    await expect(
      mergeInvoiceDocumentsInDb({ primaryDocumentId: doc1, targetDocumentId: doc2 })
    ).rejects.toThrow(/imported item/i);

    const g1: InvoiceGroup = {
      groupId: doc1,
      documentId: doc1,
      hasImportedItems: true,
      sourceFileName: 'lock-guard.pdf',
      pageNumber: 1,
      totalPages: 2,
      mergedPages: [1],
      status: 'ready',
      rotationDeg: 0,
      invoice: {
        supplierName: 'Vagad',
        invoiceNumber: 'LOCK-1',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: 100,
        warnings: [],
      },
      items: [],
    };
    const g2: InvoiceGroup = { ...g1, groupId: doc2, documentId: doc2, hasImportedItems: false, pageNumber: 2, mergedPages: [2] };
    expect(mergeInvoiceGroupIntoPrevious([g1, g2], doc2)).toHaveLength(2);
  });

  it('Req #3: re-uploading an already imported invoice requires explicit confirmation verified on the server', async () => {
    // Upload & import Invoice #INV-DUP-99 once
    const session1 = await createInvoiceUploadSession({
      fileName: 'first.pdf',
      fileType: 'pdf',
      pageCount: 1,
      uploadedBy: adminUserId,
      uploadedByEmail: 'admin@store.com',
      initialPages: [{ pageNumber: 1, status: 'pending' }],
    });
    const doc1 = session1.documents[0].id;
    await recordPageParseResult({
      documentId: doc1,
      status: 'parsed',
      invoice: {
        supplierName: 'Swarajya Enterprises',
        invoiceNumber: 'INV-DUP-99',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: 200,
        warnings: [],
      },
      items: [
        {
          tempId: `${doc1}::r1`,
          lineNumber: 1,
          rawLine: 'Pilot V7 Blue Pen',
          title: 'Pilot V7 Blue Pen',
          description: '',
          category_id: catId,
          category_name: 'Stationery',
          mrp: 75,
          price: 75,
          purchaseRate: 50,
          lineAmount: 50,
          quantity: 2,
          freeQuantity: 0,
          stock: 2,
          hsn: '',
          gstPercent: null,
          mrpSource: 'column',
          needsReview: false,
          reviewReason: '',
          notes: '',
          confidence: 'high',
          matchedProductId: existingProdId,
          matchedProductTitle: 'Pilot V7 Blue Pen',
          matchedProductStock: 10,
          matchReason: 'title',
          action: 'restock',
          selected: true,
        },
      ],
    });

    const firstImport = await importInvoiceProducts({
      createItems: [],
      restockItems: [
        {
          clientRowId: `${doc1}::r1`,
          documentId: doc1,
          productId: existingProdId,
          title: 'Pilot V7 Blue Pen',
          addStock: 2,
        },
      ],
      invoiceRecords: [{ documentId: doc1, supplierName: 'Swarajya Enterprises', invoiceNumber: 'INV-DUP-99', itemCount: 1 }],
    });
    expect(firstImport.success).toBe(true);

    // Re-upload the SAME supplier + invoice number in a NEW upload session WITHOUT confirmedDuplicateKeys -> Server MUST reject!
    const session2 = await createInvoiceUploadSession({
      fileName: 'reupload.pdf',
      fileType: 'pdf',
      pageCount: 1,
      uploadedBy: adminUserId,
      uploadedByEmail: 'admin@store.com',
      initialPages: [{ pageNumber: 1, status: 'pending' }],
    });
    const doc2 = session2.documents[0].id;
    await recordPageParseResult({
      documentId: doc2,
      status: 'parsed',
      invoice: {
        supplierName: 'Swarajya Enterprises',
        invoiceNumber: 'INV-DUP-99',
        invoiceDate: '',
        invoiceType: 'digital',
        invoiceTotal: 200,
        warnings: [],
      },
      items: [
        {
          tempId: `${doc2}::r1`,
          lineNumber: 1,
          rawLine: 'Pilot V7 Blue Pen',
          title: 'Pilot V7 Blue Pen',
          description: '',
          category_id: catId,
          category_name: 'Stationery',
          mrp: 75,
          price: 75,
          purchaseRate: 50,
          lineAmount: 50,
          quantity: 3,
          freeQuantity: 0,
          stock: 3,
          hsn: '',
          gstPercent: null,
          mrpSource: 'column',
          needsReview: false,
          reviewReason: '',
          notes: '',
          confidence: 'high',
          matchedProductId: existingProdId,
          matchedProductTitle: 'Pilot V7 Blue Pen',
          matchedProductStock: 12,
          matchReason: 'title',
          action: 'restock',
          selected: true,
        },
      ],
    });

    const unconfirmedAttempt = await importInvoiceProducts({
      createItems: [],
      restockItems: [
        {
          clientRowId: `${doc2}::r1`,
          documentId: doc2,
          productId: existingProdId,
          title: 'Pilot V7 Blue Pen',
          addStock: 3,
        },
      ],
      invoiceRecords: [{ documentId: doc2, supplierName: 'Swarajya Enterprises', invoiceNumber: 'INV-DUP-99', itemCount: 1 }],
    });

    expect(unconfirmedAttempt.success).toBe(false);
    expect(unconfirmedAttempt.requiresDuplicateConfirmation).toBe(true);
    expect(unconfirmedAttempt.duplicateInvoiceConflicts).toHaveLength(1);
    expect(unconfirmedAttempt.duplicateInvoiceConflicts![0].invoiceNumber).toBe('INV-DUP-99');

    // Stock MUST remain 12 (not 15)
    const stockCheck = await db.query<{ stock: number }>(`SELECT stock FROM public.products WHERE id = $1`, [existingProdId]);
    expect(stockCheck.rows[0].stock).toBe(12);

    // Explicit confirmation allows proceeding cleanly
    const confirmedAttempt = await importInvoiceProducts({
      createItems: [],
      restockItems: [
        {
          clientRowId: `${doc2}::r1`,
          documentId: doc2,
          productId: existingProdId,
          title: 'Pilot V7 Blue Pen',
          addStock: 3,
        },
      ],
      invoiceRecords: [{ documentId: doc2, supplierName: 'Swarajya Enterprises', invoiceNumber: 'INV-DUP-99', itemCount: 1 }],
      confirmedDuplicateKeys: [unconfirmedAttempt.duplicateInvoiceConflicts![0].key],
    });
    expect(confirmedAttempt.success).toBe(true);
    expect(confirmedAttempt.restocked).toBe(1);

    // Also verifies legacy settings fingerprint triggers server confirmation conflict cleanly
    const legacyConflicts = await findAlreadyImportedInvoiceConflicts([
      { supplierName: 'Legacy Vendor Co', invoiceNumber: 'LEG-100' },
    ]);
    expect(legacyConflicts.length).toBeGreaterThanOrEqual(1);
  });

  it('Req #4, #7, #9 & PDF worker sync: saves page images upfront, prunes expired storage safely, syncs worker, and agrees on 20 MB limit', async () => {
    const { upload, documents } = await createInvoiceUploadSession({
      fileName: 'interrupted.pdf',
      fileType: 'pdf',
      fileSizeBytes: 500_000,
      pageCount: 2,
      uploadedBy: adminUserId,
      uploadedByEmail: 'admin@store.com',
      initialPages: [
        { pageNumber: 1, status: 'pending' },
        { pageNumber: 2, status: 'pending' },
      ],
    });

    await storeUploadedInvoicePageImage({
      uploadId: upload.id,
      documentId: documents[0].id,
      pageNumber: 1,
      imageBuffer: Buffer.from(VALID_JPEG_BYTES),
      mimeType: 'image/jpeg',
    });

    const history = await listInvoiceHistory({ status: 'pending' });
    expect(history.rows.some((r) => r.id === documents[0].id)).toBe(true);

    // Force expiry past retain_images_until and run cleanup endpoint with CRON_SECRET
    process.env.CRON_SECRET = 'cron-test-secret-xyz';
    await db.query(
      `UPDATE public.invoice_documents SET retain_images_until = now() - INTERVAL '2 days' WHERE id = $1`,
      [documents[0].id]
    );

    const cleanupRes = await cleanupGet(
      new NextRequest('http://localhost/api/admin/invoices/cleanup', {
        method: 'GET',
        headers: { Authorization: 'Bearer cron-test-secret-xyz' },
      })
    );
    expect(cleanupRes.status).toBe(200);
    const cleanupJson = await cleanupRes.json();
    expect(cleanupJson.removedFiles).toBe(1);

    // DB audit row STILL exists cleanly with null page_image_path
    const docAfterPrune = await db.query<{ page_image_path: string | null }>(
      `SELECT page_image_path FROM public.invoice_documents WHERE id = $1`,
      [documents[0].id]
    );
    expect(docAfterPrune.rows[0].page_image_path).toBeNull();

    // Direct prune call when nothing else expired returns 0
    const noopPrune = await pruneExpiredInvoiceImages();
    expect(noopPrune.removedFiles).toBe(0);

    // 20 MB limit consistency across code, .env.example, and tests
    expect(DEFAULT_INVOICE_MAX_PDF_BYTES).toBe(20 * 1024 * 1024);
    const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
    expect(envExample).toContain(`INVOICE_MAX_PDF_BYTES=${20 * 1024 * 1024}`);

    // PDF worker sync invariant: public/pdf.worker.min.mjs MUST match installed pdfjs-dist legacy worker byte-for-byte
    const installedWorker = fs.readFileSync(
      path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs')
    );
    const publicWorker = fs.readFileSync(path.join(process.cwd(), 'public', 'pdf.worker.min.mjs'));
    expect(Buffer.compare(installedWorker, publicWorker)).toBe(0);
  });
});
