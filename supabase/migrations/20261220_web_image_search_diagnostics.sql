-- =============================================================================
-- Migration: Phase 2 Per-Candidate Rejection Diagnostics + Clean Internal SKUs
--            + Reset Failed Items #9 & #28 (Preserving search_calls_used)
-- Server-only access via service_role; never run automatically.
-- =============================================================================

-- 1. Add server-only column for rejected candidate diagnostics (never stored in candidates_json
--    so approve_web_image_search_item_atomic can never approve a rejected URL).
ALTER TABLE public.product_image_search_items
  ADD COLUMN IF NOT EXISTS rejected_candidates_json JSONB NOT NULL DEFAULT '[]'::jsonb;

REVOKE ALL ON TABLE public.product_image_search_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_image_search_items TO service_role;

-- 2. Reset failed items #9 and #28 back to pending while keeping run.search_calls_used intact.
--    If edited_query equals default_query verbatim (sent automatically before manual edits),
--    clear edited_query so the cleaned default_query takes effect; NEVER overwrite hand-edited queries.
UPDATE public.product_image_search_items
SET
  edited_query = CASE
    WHEN edited_query IS NOT NULL AND btrim(edited_query) = btrim(default_query) THEN NULL
    ELSE edited_query
  END,
  status = 'pending',
  vision_status = 'pending',
  error_message = NULL,
  candidates_json = '[]'::jsonb,
  rejected_candidates_json = '[]'::jsonb,
  claim_token = NULL,
  claim_purpose = NULL,
  claimed_by = NULL,
  claimed_at = NULL,
  claim_expires_at = NULL,
  updated_at = now()
WHERE sort_order IN (9, 28)
  AND status = 'failed';

-- 3. Strip internal auto-generated store SKUs (e.g. PEN-NOX-BP-9459) from default_query on
--    pending items while preserving real manufacturer model numbers (e.g. 1029-A, 3613, RD-15).
--    Does NOT touch edited_query.
UPDATE public.product_image_search_items
SET
  default_query = btrim(
    regexp_replace(
      regexp_replace(
        default_query,
        '\m[A-Z]{2,4}(-[A-Z0-9]{1,4}){1,2}-[0-9]{4}\M',
        '',
        'g'
      ),
      '\s{2,}',
      ' ',
      'g'
    )
  ),
  updated_at = now()
WHERE status = 'pending'
  AND default_query ~ '\m[A-Z]{2,4}(-[A-Z0-9]{1,4}){1,2}-[0-9]{4}\M';
