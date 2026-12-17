export const DEFAULT_WEB_SEARCH_COHORT_SIZE = 30;
export const DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS = 45;
export const DEFAULT_WEB_SEARCH_MAX_AI_CALLS = 180;

export type CohortStratum = 'brand_and_sku' | 'brand_only' | 'sku_only' | 'title_only';

export type SearchAuthorityTier = 'manufacturer' | 'distributor' | 'marketplace' | 'web';

export type RejectedCandidateStage =
  | 'filter'
  | 'http'
  | 'timeout'
  | 'ssrf'
  | 'format'
  | 'size'
  | 'tls'
  | 'download'
  | 'resolution'
  | 'vision';

export type RejectedWebCandidate = {
  imageUrl: string;
  sourcePageUrl: string;
  domain: string;
  stage: RejectedCandidateStage;
  reason: string;
};

export type VettedWebImageCandidate = {
  imageUrl: string;
  sourcePageUrl: string;
  domain: string;
  title: string;
  width: number;
  height: number;
  authorityTier: SearchAuthorityTier;
  verificationStatus: 'verified' | 'not_verified';
  visionNote: string;
  previewDataUrl: string;
};

export type WebImageSearchRunRecord = {
  id: string;
  provider: string;
  status: 'active' | 'paused_rate_limit' | 'paused_budget' | 'completed';
  cohort_size: number;
  max_search_calls: number;
  max_ai_calls: number;
  search_calls_used: number;
  ai_calls_used: number;
  rate_limit_until: string | null;
  last_error: string | null;
  created_by_email: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type WebImageSearchItemRecord = {
  id: string;
  run_id: string;
  product_id: string;
  cohort_stratum: CohortStratum;
  sort_order: number;
  status: 'pending' | 'candidates_ready' | 'approved' | 'no_match' | 'failed';
  default_query: string;
  edited_query: string | null;
  search_attempts: number;
  search_cached_at: string | null;
  vision_status: 'pending' | 'verified' | 'not_verified' | 'failed';
  candidates_json: VettedWebImageCandidate[];
  rejected_candidates_json?: RejectedWebCandidate[];
  error_message: string | null;
  approved_source_url: string | null;
  approved_source_page_url: string | null;
  approved_image_width: number | null;
  approved_image_height: number | null;
  stored_public_url: string | null;
  approved_by_email: string | null;
  approved_at: string | null;
  product?: {
    id: string;
    title: string;
    brand: string | null;
    sku: string | null;
    pack_size: string | null;
    images: string[];
  };
};
