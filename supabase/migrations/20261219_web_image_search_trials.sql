-- =============================================================================
-- Migration: Phase 2 Web Image Search Trial Runs, Atomic Claims & Provenance
-- Server-only access via service_role after server-side admin verification.
-- Intentionally NO anon or authenticated RLS policies or RPC execute grants.
-- Note: Do not execute automatically; review and run in Supabase SQL Editor.
-- =============================================================================

-- 1. Trial run header: budgets, actual search/AI counters & pause/resume state
CREATE TABLE IF NOT EXISTS public.product_image_search_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL DEFAULT 'serper',
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'paused_rate_limit', 'paused_budget', 'completed')
  ),
  cohort_size INTEGER NOT NULL DEFAULT 30 CHECK (cohort_size >= 1 AND cohort_size <= 200),
  max_search_calls INTEGER NOT NULL DEFAULT 45 CHECK (max_search_calls >= 1),
  -- Estimated actual HTTP AI requests for 30 products (+ up to 15 edits = 45 searches * ~4 avg fallback/retry attempts)
  max_ai_calls INTEGER NOT NULL DEFAULT 180 CHECK (max_ai_calls >= 1),
  search_calls_used INTEGER NOT NULL DEFAULT 0 CHECK (search_calls_used >= 0),
  ai_calls_used INTEGER NOT NULL DEFAULT 0 CHECK (ai_calls_used >= 0),
  rate_limit_until TIMESTAMPTZ,
  last_error TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- 2. One row per product in the trial: persisted query, cached candidates, claim lock & provenance
CREATE TABLE IF NOT EXISTS public.product_image_search_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.product_image_search_runs(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  cohort_stratum TEXT NOT NULL CHECK (
    cohort_stratum IN ('brand_and_sku', 'brand_only', 'sku_only', 'title_only')
  ),
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'candidates_ready', 'approved', 'no_match', 'failed')
  ),
  default_query TEXT NOT NULL,
  edited_query TEXT,
  search_attempts INTEGER NOT NULL DEFAULT 0,
  search_cached_at TIMESTAMPTZ,
  vision_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    vision_status IN ('pending', 'verified', 'not_verified', 'failed')
  ),
  -- Array of up to 4 candidates sourced strictly from search results (never LLM-invented)
  candidates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  -- Concurrent tab / worker claim lock (with automatic stale expiry)
  claim_token UUID,
  claim_purpose TEXT CHECK (claim_purpose IN ('search', 'approve', 'decision')),
  claimed_by TEXT,
  claimed_at TIMESTAMPTZ,
  claim_expires_at TIMESTAMPTZ,
  -- Mandatory approval audit & storage linkage
  approved_source_url TEXT,
  approved_source_page_url TEXT,
  approved_image_width INTEGER,
  approved_image_height INTEGER,
  stored_public_url TEXT,
  stored_storage_path TEXT,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_email TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (run_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_product_img_search_items_run_status
  ON public.product_image_search_items (run_id, status, sort_order);

CREATE INDEX IF NOT EXISTS idx_product_img_search_items_product
  ON public.product_image_search_items (product_id);

-- 3. Strict RLS: enabled with zero policies so anon/authenticated cannot read or write
ALTER TABLE public.product_image_search_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_image_search_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_image_search_runs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.product_image_search_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_image_search_runs TO service_role;
GRANT ALL ON TABLE public.product_image_search_items TO service_role;

-- 4. Atomic claim RPC (auto-releases expired stale claims) so two tabs cannot search or approve twice
CREATE OR REPLACE FUNCTION public.claim_web_image_search_item(
  p_item_id UUID,
  p_purpose TEXT,
  p_actor_email TEXT DEFAULT NULL,
  p_ttl_seconds INTEGER DEFAULT 90,
  p_force_re_search BOOLEAN DEFAULT false
)
RETURNS TABLE (
  acquired BOOLEAN,
  error_code TEXT,
  error_message TEXT,
  claim_token UUID,
  run_id UUID,
  product_id UUID,
  item_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item RECORD;
  v_token UUID;
  v_ttl INTEGER := GREATEST(15, LEAST(COALESCE(p_ttl_seconds, 90), 300));
BEGIN
  IF p_purpose NOT IN ('search', 'approve', 'decision') THEN
    RETURN QUERY SELECT false, 'INVALID_PURPOSE'::TEXT, 'Invalid claim purpose.'::TEXT,
      NULL::UUID, NULL::UUID, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_item
  FROM public.product_image_search_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'NOT_FOUND'::TEXT, 'Trial item not found.'::TEXT,
      NULL::UUID, NULL::UUID, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  -- Release stale claim if prior worker/tab timed out or crashed
  IF v_item.claim_token IS NOT NULL AND v_item.claim_expires_at IS NOT NULL AND v_item.claim_expires_at <= now() THEN
    UPDATE public.product_image_search_items
    SET
      claim_token = NULL,
      claim_purpose = NULL,
      claimed_by = NULL,
      claimed_at = NULL,
      claim_expires_at = NULL,
      updated_at = now()
    WHERE id = p_item_id;
    v_item.claim_token := NULL;
    v_item.claim_expires_at := NULL;
  END IF;

  IF v_item.claim_token IS NOT NULL AND (v_item.claim_expires_at IS NULL OR v_item.claim_expires_at > now()) THEN
    RETURN QUERY SELECT
      false,
      'CONCURRENT_CLAIM'::TEXT,
      'This product is currently being processed by another tab or request. Please wait a moment.'::TEXT,
      NULL::UUID,
      v_item.run_id,
      v_item.product_id,
      v_item.status;
    RETURN;
  END IF;

  IF p_purpose = 'search' AND NOT COALESCE(p_force_re_search, false)
     AND v_item.status IN ('candidates_ready', 'approved', 'no_match') THEN
    RETURN QUERY SELECT
      false,
      'ALREADY_SEARCHED'::TEXT,
      format('Search results are already saved for this product (status: %s).', v_item.status),
      NULL::UUID,
      v_item.run_id,
      v_item.product_id,
      v_item.status;
    RETURN;
  END IF;

  IF p_purpose = 'approve' AND v_item.status = 'approved' THEN
    RETURN QUERY SELECT
      false,
      'ALREADY_APPROVED'::TEXT,
      'An image has already been approved and linked for this product.'::TEXT,
      NULL::UUID,
      v_item.run_id,
      v_item.product_id,
      v_item.status;
    RETURN;
  END IF;

  v_token := gen_random_uuid();

  UPDATE public.product_image_search_items
  SET
    claim_token = v_token,
    claim_purpose = p_purpose,
    claimed_by = p_actor_email,
    claimed_at = now(),
    claim_expires_at = now() + make_interval(secs => v_ttl),
    updated_at = now()
  WHERE id = p_item_id;

  RETURN QUERY SELECT
    true,
    NULL::TEXT,
    'ok'::TEXT,
    v_token,
    v_item.run_id,
    v_item.product_id,
    v_item.status;
END;
$$;

-- 5. Release claim (matching token, or cleanup all expired stale claims)
CREATE OR REPLACE FUNCTION public.release_web_image_search_item_claim(
  p_item_id UUID,
  p_claim_token UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.product_image_search_items
  SET
    claim_token = NULL,
    claim_purpose = NULL,
    claimed_by = NULL,
    claimed_at = NULL,
    claim_expires_at = NULL,
    updated_at = now()
  WHERE id = p_item_id
    AND (
      (p_claim_token IS NOT NULL AND claim_token = p_claim_token)
      OR (p_claim_token IS NULL AND claim_expires_at IS NOT NULL AND claim_expires_at <= now())
    );
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_stale_web_image_search_claims(
  p_run_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_released INTEGER := 0;
BEGIN
  UPDATE public.product_image_search_items
  SET
    claim_token = NULL,
    claim_purpose = NULL,
    claimed_by = NULL,
    claimed_at = NULL,
    claim_expires_at = NULL,
    updated_at = now()
  WHERE claim_token IS NOT NULL
    AND claim_expires_at IS NOT NULL
    AND claim_expires_at <= now()
    AND (p_run_id IS NULL OR run_id = p_run_id);

  GET DIAGNOSTICS v_released = ROW_COUNT;
  RETURN v_released;
END;
$$;

-- 6. Atomic budget reservation RPC so search/AI spend caps cannot be exceeded
CREATE OR REPLACE FUNCTION public.reserve_web_image_search_budget(
  p_run_id UUID,
  p_search_delta INTEGER DEFAULT 0,
  p_ai_delta INTEGER DEFAULT 0
)
RETURNS TABLE (
  allowed BOOLEAN,
  reason TEXT,
  search_calls_used INTEGER,
  max_search_calls INTEGER,
  ai_calls_used INTEGER,
  max_ai_calls INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_run RECORD;
  v_s_delta INTEGER := GREATEST(0, COALESCE(p_search_delta, 0));
  v_a_delta INTEGER := GREATEST(0, COALESCE(p_ai_delta, 0));
BEGIN
  SELECT * INTO v_run
  FROM public.product_image_search_runs
  WHERE id = p_run_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'Trial run not found', 0, 0, 0, 0;
    RETURN;
  END IF;

  IF v_run.search_calls_used + v_s_delta > v_run.max_search_calls THEN
    UPDATE public.product_image_search_runs
    SET status = 'paused_budget', updated_at = now()
    WHERE id = p_run_id;

    RETURN QUERY SELECT
      false,
      format('Search call cap reached (%s/%s).', v_run.search_calls_used, v_run.max_search_calls),
      v_run.search_calls_used,
      v_run.max_search_calls,
      v_run.ai_calls_used,
      v_run.max_ai_calls;
    RETURN;
  END IF;

  IF v_run.ai_calls_used + v_a_delta > v_run.max_ai_calls THEN
    RETURN QUERY SELECT
      false,
      format('AI call cap reached (%s/%s).', v_run.ai_calls_used, v_run.max_ai_calls),
      v_run.search_calls_used,
      v_run.max_search_calls,
      v_run.ai_calls_used,
      v_run.max_ai_calls;
    RETURN;
  END IF;

  UPDATE public.product_image_search_runs
  SET
    search_calls_used = v_run.search_calls_used + v_s_delta,
    ai_calls_used = v_run.ai_calls_used + v_a_delta,
    updated_at = now()
  WHERE id = p_run_id
  RETURNING * INTO v_run;

  RETURN QUERY SELECT
    true,
    'ok'::TEXT,
    v_run.search_calls_used,
    v_run.max_search_calls,
    v_run.ai_calls_used,
    v_run.max_ai_calls;
END;
$$;

-- 7. Atomic approval RPC: verifies claim, verifies candidate URL provenance, links product image,
--    and records source URL + approver + timestamp in ONE Postgres transaction.
CREATE OR REPLACE FUNCTION public.approve_web_image_search_item_atomic(
  p_item_id UUID,
  p_claim_token UUID,
  p_approved_source_url TEXT,
  p_approved_source_page_url TEXT,
  p_approved_width INTEGER,
  p_approved_height INTEGER,
  p_stored_public_url TEXT,
  p_stored_storage_path TEXT,
  p_approver_user_id UUID,
  p_approver_email TEXT,
  p_mode TEXT DEFAULT 'append',
  p_confirm_replace BOOLEAN DEFAULT false
)
RETURNS TABLE (
  ok BOOLEAN,
  error_code TEXT,
  error_message TEXT,
  updated_images TEXT[],
  previous_images TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item RECORD;
  v_prod RECORD;
  v_existing TEXT[];
  v_next TEXT[];
  v_in_candidates BOOLEAN := false;
  v_mode TEXT := CASE WHEN p_mode = 'replace' THEN 'replace' ELSE 'append' END;
  v_clean_public TEXT := btrim(COALESCE(p_stored_public_url, ''));
  v_clean_source TEXT := btrim(COALESCE(p_approved_source_url, ''));
  v_clean_email TEXT := btrim(COALESCE(p_approver_email, ''));
BEGIN
  IF v_clean_source = '' OR v_clean_public = '' OR v_clean_email = '' THEN
    RETURN QUERY SELECT false, 'MISSING_PROVENANCE'::TEXT,
      'Source URL, stored URL, and approver email are mandatory.'::TEXT,
      ARRAY[]::TEXT[], ARRAY[]::TEXT[];
    RETURN;
  END IF;

  SELECT * INTO v_item
  FROM public.product_image_search_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'NOT_FOUND'::TEXT, 'Trial item not found.'::TEXT,
      ARRAY[]::TEXT[], ARRAY[]::TEXT[];
    RETURN;
  END IF;

  IF v_item.claim_token IS DISTINCT FROM p_claim_token THEN
    RETURN QUERY SELECT false, 'CLAIM_MISMATCH'::TEXT, 'Claim token mismatch or claim expired.'::TEXT,
      ARRAY[]::TEXT[], ARRAY[]::TEXT[];
    RETURN;
  END IF;

  IF v_item.status = 'approved' THEN
    RETURN QUERY SELECT false, 'ALREADY_APPROVED'::TEXT,
      'Item already has an approved image.'::TEXT,
      ARRAY[]::TEXT[], ARRAY[]::TEXT[];
    RETURN;
  END IF;

  -- Verify selected URL actually belongs to this item's stored search candidates
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(v_item.candidates_json, '[]'::jsonb)) AS cand
    WHERE btrim(COALESCE(cand->>'imageUrl', '')) = v_clean_source
  ) INTO v_in_candidates;

  IF NOT v_in_candidates THEN
    RETURN QUERY SELECT false, 'UNTRUSTED_URL'::TEXT,
      'Approved URL does not belong to this product item''s persisted search candidates.'::TEXT,
      ARRAY[]::TEXT[], ARRAY[]::TEXT[];
    RETURN;
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = v_item.product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'PRODUCT_NOT_FOUND'::TEXT, 'Linked product not found.'::TEXT,
      ARRAY[]::TEXT[], ARRAY[]::TEXT[];
    RETURN;
  END IF;

  v_existing := COALESCE(v_prod.images, ARRAY[]::TEXT[]);

  IF v_mode = 'replace' AND COALESCE(array_length(v_existing, 1), 0) > 0 AND NOT COALESCE(p_confirm_replace, false) THEN
    RETURN QUERY SELECT false, 'CONFIRM_REPLACE_REQUIRED'::TEXT,
      'Product already has existing images. Confirmation is required before replacing.'::TEXT,
      v_existing, v_existing;
    RETURN;
  END IF;

  IF v_mode = 'replace' THEN
    v_next := ARRAY[v_clean_public];
  ELSE
    SELECT ARRAY(
      SELECT u FROM unnest(v_existing) AS u
      WHERE btrim(COALESCE(u, '')) <> '' AND u <> v_clean_public
    ) || ARRAY[v_clean_public] INTO v_next;
  END IF;

  UPDATE public.products
  SET images = v_next
  WHERE id = v_item.product_id;

  UPDATE public.product_image_search_items
  SET
    status = 'approved',
    approved_source_url = v_clean_source,
    approved_source_page_url = btrim(COALESCE(p_approved_source_page_url, '')),
    approved_image_width = p_approved_width,
    approved_image_height = p_approved_height,
    stored_public_url = v_clean_public,
    stored_storage_path = btrim(COALESCE(p_stored_storage_path, '')),
    approved_by = p_approver_user_id,
    approved_by_email = v_clean_email,
    approved_at = now(),
    claim_token = NULL,
    claim_purpose = NULL,
    claimed_by = NULL,
    claimed_at = NULL,
    claim_expires_at = NULL,
    error_message = NULL,
    updated_at = now()
  WHERE id = p_item_id;

  RETURN QUERY SELECT true, NULL::TEXT, 'ok'::TEXT, v_next, v_existing;
END;
$$;

-- Lock down all SECURITY DEFINER RPCs exclusively to service_role
REVOKE ALL ON FUNCTION public.claim_web_image_search_item(UUID, TEXT, TEXT, INTEGER, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_web_image_search_item_claim(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_stale_web_image_search_claims(UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_web_image_search_budget(UUID, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_web_image_search_item_atomic(
  UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, UUID, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_web_image_search_item(UUID, TEXT, TEXT, INTEGER, BOOLEAN)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.release_web_image_search_item_claim(UUID, UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.release_stale_web_image_search_claims(UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_web_image_search_budget(UUID, INTEGER, INTEGER)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_web_image_search_item_atomic(
  UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, UUID, TEXT, TEXT, BOOLEAN
) TO service_role;
