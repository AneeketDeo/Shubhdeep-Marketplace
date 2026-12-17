-- =============================================================================
-- Migration: Harden product-images Storage Bucket (Admin-Only Writes & Listing)
--
-- IMPORTANT DEPLOYMENT ORDER:
--   1. Deploy updated application code containing /api/admin/products/upload-image FIRST
--      so admin uploads in ProductForm and Bulk Product Photos use service_role.
--   2. Run the read-only inspection query in Supabase SQL Editor first to review
--      existing storage.objects policies and confirm none are shared unexpectedly:
--        SELECT policyname, cmd, roles, permissive, qual, with_check
--        FROM pg_policies
--        WHERE schemaname = 'storage' AND tablename = 'objects'
--        ORDER BY policyname;
--   3. Run this migration.
-- =============================================================================

-- 1. Restrict product-images bucket to JPEG/PNG/WebP and 4 MB max while keeping
--    the bucket public so existing and new /storage/v1/object/public/product-images/* URLs
--    continue to load without requiring any SELECT policy on storage.objects.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'product-images',
      'product-images',
      true,
      4194304,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = true,
      file_size_limit = 4194304,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
  END IF;
END $$;

-- 2. Remove SELECT (stops anon/authenticated .list() calls), INSERT, UPDATE, and DELETE
--    policies on storage.objects ONLY where they specifically target product-images
--    (never dropping policies that apply to invoice-pages or multiple buckets).
--    With bucket public = true, direct public CDN object URLs keep working globally,
--    while all writes/deletes/listings require service_role behind admin routes.
DO $$
DECLARE
  pol RECORD;
  expr TEXT;
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    FOR pol IN
      SELECT policyname, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
    LOOP
      expr := lower(coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, ''));
      IF expr ~ 'product[-_]images'
         AND expr !~ 'invoice[-_]pages'
         AND expr !~ '\bin\s*\(' THEN
        EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects;', pol.policyname);
      END IF;
    END LOOP;
  END IF;
END $$;
