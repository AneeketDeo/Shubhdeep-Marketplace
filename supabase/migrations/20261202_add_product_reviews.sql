-- Optional configurable product variants JSON column
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS variants jsonb;

-- Storefront customer ratings and reviews table
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name text NOT NULL,
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_created
  ON public.product_reviews(product_id, created_at DESC);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read product reviews" ON public.product_reviews;
CREATE POLICY "Public read product reviews"
  ON public.product_reviews
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users insert own reviews" ON public.product_reviews;
CREATE POLICY "Authenticated users insert own reviews"
  ON public.product_reviews
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);
