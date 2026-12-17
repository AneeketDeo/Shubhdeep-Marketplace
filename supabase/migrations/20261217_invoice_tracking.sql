-- Idempotent migration: Invoice Upload, Per-Page Document & Item Tracking + Atomic Import RPC
-- NOTE: Do NOT remove settings.imported_invoice_fingerprints until migration is verified by admin.
-- NOTE: Access is strictly backend-only via service_role after server-side admin verification;
-- intentionally NO authenticated-user or anon RLS policies are added on these tables.

-- gen_random_uuid() is built into PostgreSQL 13+ (including Supabase Postgres 15/16)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pgcrypto') THEN
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
  END IF;
END $$;

-- 1. One row per upload session/file (PDF, single image, or pasted text)
CREATE TABLE IF NOT EXISTS public.invoice_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'image', 'text')),
  file_size_bytes BIGINT,
  page_count INTEGER NOT NULL DEFAULT 1 CHECK (page_count >= 1),
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. One row per PDF page / logical invoice (merged continuation pages link via merged_into_document_id)
CREATE TABLE IF NOT EXISTS public.invoice_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.invoice_uploads(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK (page_number >= 1),
  merged_pages INTEGER[] NOT NULL DEFAULT ARRAY[1],
  merged_into_document_id UUID REFERENCES public.invoice_documents(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN (
      'pending',
      'parsed',
      'parse_failed',
      'skipped',
      'partially_imported',
      'imported',
      'import_failed'
    )
  ),
  skip_reason TEXT,
  error_message TEXT,
  parse_attempts INTEGER NOT NULL DEFAULT 0,
  rotation_deg INTEGER NOT NULL DEFAULT 0,
  supplier_name TEXT NOT NULL DEFAULT '',
  invoice_number TEXT NOT NULL DEFAULT '',
  supplier_key TEXT GENERATED ALWAYS AS (
    lower(regexp_replace(coalesce(supplier_name, ''), '[^a-zA-Z0-9]', '', 'g'))
  ) STORED,
  invoice_number_key TEXT GENERATED ALWAYS AS (
    lower(regexp_replace(coalesce(invoice_number, ''), '[^a-zA-Z0-9]', '', 'g'))
  ) STORED,
  invoice_date TEXT NOT NULL DEFAULT '',
  invoice_type TEXT NOT NULL DEFAULT 'mixed' CHECK (
    invoice_type IN ('digital', 'handwritten', 'mixed', 'text', 'non_invoice')
  ),
  invoice_total NUMERIC(12, 2),
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider_used TEXT,
  model_used TEXT,
  page_image_path TEXT,
  page_image_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
  retain_images_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '180 days'),
  -- Optional link to IMS purchase_receipts; never auto-created by Marketplace import
  purchase_receipt_id UUID REFERENCES public.purchase_receipts(id) ON DELETE SET NULL,
  last_parsed_at TIMESTAMPTZ,
  imported_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  imported_by_email TEXT,
  last_imported_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (upload_id, page_number)
);

-- 3. One row per extracted line item + per-item import state and product linkage
CREATE TABLE IF NOT EXISTS public.invoice_document_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.invoice_documents(id) ON DELETE CASCADE,
  line_number INTEGER NOT NULL DEFAULT 1,
  client_row_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'restock', 'skip')),
  selected BOOLEAN NOT NULL DEFAULT true,
  title TEXT NOT NULL,
  raw_line TEXT,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  category_name TEXT,
  subcategory TEXT,
  brand TEXT,
  publication TEXT,
  author TEXT,
  isbn TEXT,
  sku TEXT,
  hsn TEXT,
  gst_percent NUMERIC(5, 2),
  quantity INTEGER NOT NULL DEFAULT 0,
  free_quantity INTEGER NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  mrp NUMERIC(10, 2),
  selling_price NUMERIC(10, 2),
  purchase_rate NUMERIC(10, 2),
  line_amount NUMERIC(12, 2),
  mrp_source TEXT CHECK (mrp_source IN ('column', 'title', 'missing')),
  confidence TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  notes TEXT,
  payload_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  import_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    import_status IN ('pending', 'created', 'restocked', 'skipped', 'failed')
  ),
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  stock_delta_applied INTEGER NOT NULL DEFAULT 0,
  import_error TEXT,
  imported_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_id, client_row_id)
);

CREATE INDEX IF NOT EXISTS idx_invoice_uploads_created_at
  ON public.invoice_uploads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_documents_status_created
  ON public.invoice_documents (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_documents_fingerprint
  ON public.invoice_documents (supplier_key, invoice_number_key);
CREATE INDEX IF NOT EXISTS idx_invoice_documents_active_merged
  ON public.invoice_documents (merged_into_document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_documents_retain_until
  ON public.invoice_documents (retain_images_until)
  WHERE page_image_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoice_document_items_doc
  ON public.invoice_document_items (document_id, line_number);
CREATE INDEX IF NOT EXISTS idx_invoice_document_items_product
  ON public.invoice_document_items (product_id);

-- Strict backend-only RLS (zero anon/authenticated policies)
ALTER TABLE public.invoice_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_document_items ENABLE ROW LEVEL SECURITY;

-- Private Storage Bucket for uploaded invoice page images (service_role + short-lived signed URLs only)
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'invoice-pages',
      'invoice-pages',
      false,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 5242880,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  END IF;
END $$;

-- Helper: recompute document status & retention expiry from its line items
CREATE OR REPLACE FUNCTION public.recompute_invoice_document_status(
  p_document_id UUID,
  p_actor_user_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_doc RECORD;
  v_succeeded INTEGER := 0;
  v_failed INTEGER := 0;
  v_pending_active INTEGER := 0;
  v_next_status TEXT;
  v_next_retain TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_doc
  FROM public.invoice_documents
  WHERE id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE import_status IN ('created', 'restocked')),
    COUNT(*) FILTER (WHERE import_status = 'failed'),
    COUNT(*) FILTER (WHERE import_status = 'pending' AND action <> 'skip' AND selected = true)
  INTO v_succeeded, v_failed, v_pending_active
  FROM public.invoice_document_items
  WHERE document_id = p_document_id;

  IF v_succeeded > 0 AND v_failed = 0 AND v_pending_active = 0 THEN
    v_next_status := 'imported';
    v_next_retain := now() + INTERVAL '90 days';
  ELSIF v_succeeded > 0 THEN
    v_next_status := 'partially_imported';
    v_next_retain := now() + INTERVAL '180 days';
  ELSIF v_failed > 0 THEN
    v_next_status := 'import_failed';
    v_next_retain := now() + INTERVAL '180 days';
  ELSE
    v_next_status := v_doc.status;
    v_next_retain := CASE
      WHEN v_doc.status IN ('imported', 'skipped') THEN now() + INTERVAL '90 days'
      ELSE now() + INTERVAL '180 days'
    END;
  END IF;

  UPDATE public.invoice_documents
  SET
    status = v_next_status,
    retain_images_until = v_next_retain,
    imported_by = CASE WHEN v_succeeded > 0 THEN COALESCE(p_actor_user_id, imported_by) ELSE imported_by END,
    imported_by_email = CASE WHEN v_succeeded > 0 THEN COALESCE(NULLIF(p_actor_email, ''), imported_by_email) ELSE imported_by_email END,
    last_imported_at = CASE WHEN v_succeeded > 0 THEN now() ELSE last_imported_at END,
    updated_at = now()
  WHERE id = p_document_id;

  RETURN v_next_status;
END;
$$;

-- Atomic single-item import function:
-- Locks item row FOR UPDATE, blocks double-import/concurrent race, inserts/updates products stock,
-- updates item outcome, and recomputes document status inside ONE database transaction.
CREATE OR REPLACE FUNCTION public.import_invoice_document_item_atomic(
  p_document_id UUID,
  p_client_row_id TEXT,
  p_mode TEXT,
  p_title TEXT,
  p_description TEXT DEFAULT '',
  p_price NUMERIC DEFAULT 0,
  p_mrp NUMERIC DEFAULT NULL,
  p_stock INTEGER DEFAULT 0,
  p_category_id UUID DEFAULT NULL,
  p_images TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_variants JSONB DEFAULT NULL,
  p_target_product_id UUID DEFAULT NULL,
  p_update_mrp BOOLEAN DEFAULT false,
  p_actor_user_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_item_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item RECORD;
  v_prod RECORD;
  v_created_id UUID;
  v_dup_id UUID;
  v_add_qty INTEGER;
  v_next_stock INTEGER;
  v_doc_status TEXT;
  v_err TEXT;
BEGIN
  -- 1. Claim & lock the exact invoice item row first
  IF p_item_id IS NOT NULL THEN
    SELECT * INTO v_item
    FROM public.invoice_document_items
    WHERE id = p_item_id
    FOR UPDATE;
  ELSE
    SELECT * INTO v_item
    FROM public.invoice_document_items
    WHERE document_id = p_document_id
      AND client_row_id = p_client_row_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'already_imported', false,
      'error', 'Invoice item record not found'
    );
  END IF;

  -- Idempotency & concurrency guard: never add stock or create twice
  IF v_item.import_status IN ('created', 'restocked') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'already_imported', true,
      'import_status', v_item.import_status,
      'product_id', v_item.product_id,
      'stock_delta_applied', v_item.stock_delta_applied,
      'error', 'Item was already imported'
    );
  END IF;

  v_add_qty := GREATEST(0, COALESCE(p_stock, 0));

  IF p_mode = 'restock' THEN
    IF p_target_product_id IS NULL THEN
      UPDATE public.invoice_document_items
      SET import_status = 'failed', import_error = 'Missing target product for restock', updated_at = now()
      WHERE id = v_item.id;
      v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
      RETURN jsonb_build_object(
        'ok', false,
        'already_imported', false,
        'error', 'Missing target product for restock',
        'document_status', v_doc_status
      );
    END IF;

    SELECT id, title, stock, price, mrp INTO v_prod
    FROM public.products
    WHERE id = p_target_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      UPDATE public.invoice_document_items
      SET import_status = 'failed', import_error = 'Matching catalog product not found', updated_at = now()
      WHERE id = v_item.id;
      v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
      RETURN jsonb_build_object(
        'ok', false,
        'already_imported', false,
        'error', 'Matching catalog product not found',
        'document_status', v_doc_status
      );
    END IF;

    v_next_stock := GREATEST(0, COALESCE(v_prod.stock, 0) + v_add_qty);

    BEGIN
      UPDATE public.products
      SET
        stock = v_next_stock,
        price = CASE WHEN p_price IS NOT NULL AND p_price > 0 THEN p_price ELSE price END,
        mrp = CASE WHEN p_update_mrp THEN p_mrp ELSE mrp END
      WHERE id = p_target_product_id;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
      UPDATE public.invoice_document_items
      SET import_status = 'failed', import_error = v_err, updated_at = now()
      WHERE id = v_item.id;
      v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
      RETURN jsonb_build_object(
        'ok', false,
        'already_imported', false,
        'error', v_err,
        'document_status', v_doc_status
      );
    END;

    UPDATE public.invoice_document_items
    SET
      action = 'restock',
      selected = false,
      import_status = 'restocked',
      product_id = p_target_product_id,
      stock_delta_applied = v_add_qty,
      stock = v_add_qty,
      import_error = NULL,
      imported_at = now(),
      updated_at = now()
    WHERE id = v_item.id;

    v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
    RETURN jsonb_build_object(
      'ok', true,
      'already_imported', false,
      'import_status', 'restocked',
      'product_id', p_target_product_id,
      'new_stock', v_next_stock,
      'stock_delta_applied', v_add_qty,
      'document_status', v_doc_status
    );

  ELSIF p_mode = 'create' THEN
    -- Prevent duplicate product title inside the atomic transaction too
    SELECT id INTO v_dup_id
    FROM public.products
    WHERE lower(btrim(title)) = lower(btrim(coalesce(p_title, '')))
    LIMIT 1;

    IF v_dup_id IS NOT NULL THEN
      v_err := format('Duplicate product title "%s" already exists in catalog', btrim(coalesce(p_title, '')));
      UPDATE public.invoice_document_items
      SET import_status = 'failed', import_error = v_err, updated_at = now()
      WHERE id = v_item.id;
      v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
      RETURN jsonb_build_object(
        'ok', false,
        'already_imported', false,
        'error', v_err,
        'document_status', v_doc_status
      );
    END IF;

    BEGIN
      INSERT INTO public.products (
        title,
        description,
        price,
        mrp,
        stock,
        category_id,
        images,
        variants
      )
      VALUES (
        btrim(p_title),
        COALESCE(p_description, ''),
        p_price,
        p_mrp,
        v_add_qty,
        p_category_id,
        COALESCE(p_images, ARRAY[]::TEXT[]),
        p_variants
      )
      RETURNING id INTO v_created_id;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
      UPDATE public.invoice_document_items
      SET import_status = 'failed', import_error = v_err, updated_at = now()
      WHERE id = v_item.id;
      v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
      RETURN jsonb_build_object(
        'ok', false,
        'already_imported', false,
        'error', v_err,
        'document_status', v_doc_status
      );
    END;

    UPDATE public.invoice_document_items
    SET
      action = 'create',
      selected = false,
      import_status = 'created',
      product_id = v_created_id,
      stock_delta_applied = v_add_qty,
      stock = v_add_qty,
      import_error = NULL,
      imported_at = now(),
      updated_at = now()
    WHERE id = v_item.id;

    v_doc_status := public.recompute_invoice_document_status(v_item.document_id, p_actor_user_id, p_actor_email);
    RETURN jsonb_build_object(
      'ok', true,
      'already_imported', false,
      'import_status', 'created',
      'product_id', v_created_id,
      'new_stock', v_add_qty,
      'stock_delta_applied', v_add_qty,
      'document_status', v_doc_status
    );
  ELSE
    RETURN jsonb_build_object(
      'ok', false,
      'already_imported', false,
      'error', 'Invalid import mode: ' || COALESCE(p_mode, '')
    );
  END IF;
END;
$$;

-- One-time idempotent backfill of legacy settings.imported_invoice_fingerprints
-- IMPORTANT: Keeps settings.imported_invoice_fingerprints intact until verified.
DO $$
DECLARE
  v_legacy_upload_id CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_raw JSONB;
  v_entry JSONB;
  v_idx INTEGER := 0;
  v_sup TEXT;
  v_inv TEXT;
  v_item_count INTEGER;
  v_imported_at TIMESTAMPTZ;
BEGIN
  SELECT value INTO v_raw
  FROM public.settings
  WHERE key = 'imported_invoice_fingerprints';

  IF v_raw IS NULL OR jsonb_typeof(v_raw) <> 'array' OR jsonb_array_length(v_raw) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.invoice_uploads (
    id,
    file_name,
    file_type,
    page_count,
    uploaded_by_email
  )
  VALUES (
    v_legacy_upload_id,
    'Legacy Fingerprint Migration',
    'text',
    GREATEST(1, jsonb_array_length(v_raw)),
    'system-migration'
  )
  ON CONFLICT (id) DO UPDATE SET
    page_count = GREATEST(1, jsonb_array_length(v_raw)),
    updated_at = now();

  FOR v_entry IN SELECT * FROM jsonb_array_elements(v_raw)
  LOOP
    v_idx := v_idx + 1;
    v_sup := COALESCE(btrim(v_entry->>'supplierName'), '');
    v_inv := COALESCE(btrim(v_entry->>'invoiceNumber'), '');
    v_item_count := COALESCE((v_entry->>'itemCount')::INTEGER, 0);
    BEGIN
      v_imported_at := NULLIF(v_entry->>'importedAt', '')::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
      v_imported_at := now();
    END;

    IF v_inv <> '' THEN
      INSERT INTO public.invoice_documents (
        upload_id,
        page_number,
        merged_pages,
        status,
        supplier_name,
        invoice_number,
        invoice_type,
        warnings,
        retain_images_until,
        last_imported_at,
        created_at,
        updated_at
      )
      VALUES (
        v_legacy_upload_id,
        v_idx,
        ARRAY[v_idx],
        'imported',
        v_sup,
        v_inv,
        'text',
        jsonb_build_array('Migrated from settings.imported_invoice_fingerprints (items: ' || v_item_count || ')'),
        COALESCE(v_imported_at, now()) + INTERVAL '90 days',
        COALESCE(v_imported_at, now()),
        COALESCE(v_imported_at, now()),
        now()
      )
      ON CONFLICT (upload_id, page_number) DO NOTHING;
    END IF;
  END LOOP;
END $$;

-- Lock down SECURITY DEFINER RPC functions so only service_role (never PUBLIC, anon, or authenticated) can execute them
REVOKE ALL ON FUNCTION public.import_invoice_document_item_atomic(
  UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, UUID, TEXT[], JSONB, UUID, BOOLEAN, UUID, TEXT, UUID
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recompute_invoice_document_status(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.import_invoice_document_item_atomic(
  UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, UUID, TEXT[], JSONB, UUID, BOOLEAN, UUID, TEXT, UUID
) TO service_role;
GRANT EXECUTE ON FUNCTION public.recompute_invoice_document_status(UUID, UUID, TEXT)
  TO service_role;
