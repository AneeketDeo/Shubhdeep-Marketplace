import crypto from 'node:crypto';
import { revalidatePath, revalidateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertAdmin } from '@/lib/actions/auth';
import {
  fetchAdminCatalogImageProducts,
  safelyDeleteProductImageObjects,
} from '@/lib/actions/productImages';
import { PRODUCT_IMAGES_BUCKET } from '@/lib/utils/productImageUpload';
import { logAppEvent } from '@/lib/utils/logger';
import { downloadExternalImageSafely } from '@/lib/utils/safeImageDownloader';
import { normalizeProductImageOnServer } from '@/lib/utils/webImageServerProcessor';
import {
  DEFAULT_WEB_SEARCH_COHORT_SIZE,
  DEFAULT_WEB_SEARCH_MAX_AI_CALLS,
  DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS,
  VettedWebImageCandidate,
  WebImageSearchItemRecord,
  WebImageSearchRunRecord,
} from '@/lib/utils/webImageSearchTypes';
import {
  buildProductImageSearchQuery,
  createCascadingImageSearchProvider,
  ImageSearchProvider,
  SearchProviderRateLimitError,
  selectStratifiedTrialProducts,
} from '@/lib/utils/webImageSearchProvider';
import { vetWebImageCandidates } from '@/lib/utils/webImageVisionVetter';

export {
  DEFAULT_WEB_SEARCH_COHORT_SIZE,
  DEFAULT_WEB_SEARCH_MAX_AI_CALLS,
  DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS,
};
export type { WebImageSearchItemRecord, WebImageSearchRunRecord };

function revalidateAfterWebApproval(productId: string) {
  try {
    revalidateTag('products', 'max');
    revalidatePath('/');
    revalidatePath('/category/all');
    revalidatePath('/admin/products');
    revalidatePath('/admin/products/images');
    revalidatePath('/admin/products/images/web-search');
    revalidatePath(`/product/${productId}`);
  } catch {
    // Non-blocking in test environments
  }
}

export async function recomputeAndSyncRunCompletion(
  adminSupabase: ReturnType<typeof createAdminClient>,
  runId: string
): Promise<void> {
  const { data: run } = await adminSupabase
    .from('product_image_search_runs')
    .select('id, status')
    .eq('id', runId)
    .single();
  if (!run) return;

  const { data: items } = await adminSupabase
    .from('product_image_search_items')
    .select('status')
    .eq('run_id', runId);

  const unresolved = (items || []).filter(
    (i: { status: string }) => i.status === 'pending' || i.status === 'candidates_ready'
  );

  if ((items || []).length > 0 && unresolved.length === 0) {
    await adminSupabase
      .from('product_image_search_runs')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', runId);
  }
}

export async function getLatestOrSpecificTrialRunAdmin(runId?: string): Promise<{
  run: WebImageSearchRunRecord | null;
  items: WebImageSearchItemRecord[];
}> {
  await assertAdmin();
  const adminSupabase = createAdminClient();

  // Periodically clear any stale claims left by closed tabs
  try {
    await adminSupabase.rpc('release_stale_web_image_search_claims', {
      p_run_id: runId || null,
    });
  } catch {
    // Safe fallback if migration hasn't run yet
  }

  let runRow: WebImageSearchRunRecord | null = null;

  if (runId) {
    const { data, error } = await adminSupabase
      .from('product_image_search_runs')
      .select('*')
      .eq('id', runId)
      .maybeSingle();
    if (error) {
      throw new Error(error.message);
    }
    runRow = (data as WebImageSearchRunRecord | null) || null;
  } else {
    const { data, error } = await adminSupabase
      .from('product_image_search_runs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) {
      throw new Error(error.message);
    }
    runRow = Array.isArray(data) && data[0] ? (data[0] as WebImageSearchRunRecord) : null;
  }

  if (!runRow) {
    return { run: null, items: [] };
  }

  const [{ data: itemRows, error: itemsErr }, catalog] = await Promise.all([
    adminSupabase
      .from('product_image_search_items')
      .select('*')
      .eq('run_id', runRow.id)
      .order('sort_order', { ascending: true }),
    fetchAdminCatalogImageProducts(),
  ]);

  if (itemsErr) {
    throw new Error(itemsErr.message);
  }

  const catalogById = new Map(catalog.map((p) => [p.id, p]));
  const items: WebImageSearchItemRecord[] = ((itemRows as any[]) || []).map((row) => {
    const prod = catalogById.get(row.product_id);
    return {
      ...row,
      candidates_json: Array.isArray(row.candidates_json) ? row.candidates_json : [],
      rejected_candidates_json: Array.isArray(row.rejected_candidates_json)
        ? row.rejected_candidates_json
        : [],
      product: prod
        ? {
            id: prod.id,
            title: prod.title,
            brand: prod.brand,
            sku: prod.sku,
            pack_size: prod.pack_size,
            images: prod.images,
          }
        : undefined,
    };
  });

  return { run: runRow, items };
}

export async function createWebImageTrialRunAdmin(params: {
  userId: string;
  userEmail: string;
  cohortSize?: number;
  maxSearchCalls?: number;
  maxAiCalls?: number;
}): Promise<{ run: WebImageSearchRunRecord; items: WebImageSearchItemRecord[] }> {
  const adminSupabase = createAdminClient();
  const cohortSize = Math.max(1, Math.min(200, params.cohortSize ?? DEFAULT_WEB_SEARCH_COHORT_SIZE));
  const maxSearchCalls = Math.max(1, params.maxSearchCalls ?? DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS);
  const maxAiCalls = Math.max(1, params.maxAiCalls ?? DEFAULT_WEB_SEARCH_MAX_AI_CALLS);

  const catalog = await fetchAdminCatalogImageProducts();
  const missing = catalog.filter((p) => p.images.length === 0);
  const selected = selectStratifiedTrialProducts(missing, cohortSize);

  if (selected.length === 0) {
    throw new Error('All products already have images—no missing-image products left for a trial.');
  }

  const { data: runRow, error: runErr } = await adminSupabase
    .from('product_image_search_runs')
    .insert({
      provider: 'serper',
      status: 'active',
      cohort_size: selected.length,
      max_search_calls: maxSearchCalls,
      max_ai_calls: maxAiCalls,
      search_calls_used: 0,
      ai_calls_used: 0,
      created_by: params.userId,
      created_by_email: params.userEmail,
    })
    .select('*')
    .single();

  if (runErr || !runRow) {
    throw new Error(runErr?.message || 'Failed to create web image search trial run.');
  }

  const insertItems = selected.map((entry, idx) => ({
    run_id: runRow.id,
    product_id: entry.product.id,
    cohort_stratum: entry.stratum,
    sort_order: idx + 1,
    status: 'pending',
    default_query: buildProductImageSearchQuery(entry.product),
    vision_status: 'pending',
    candidates_json: [],
  }));

  const { error: itemsErr } = await adminSupabase
    .from('product_image_search_items')
    .insert(insertItems);

  if (itemsErr) {
    await adminSupabase.from('product_image_search_runs').delete().eq('id', runRow.id);
    throw new Error(itemsErr.message || 'Failed to initialize trial product items.');
  }

  await logAppEvent({
    level: 'info',
    category: 'admin',
    event: 'admin.product_images.web_trial_created',
    userId: params.userId,
    message: `Initialized ${selected.length}-product Serper web image trial`,
    metadata: {
      runId: runRow.id,
      cohortSize: selected.length,
      maxSearchCalls,
      maxAiCalls,
    },
  });

  const loaded = await getLatestOrSpecificTrialRunAdmin(runRow.id);
  if (!loaded.run) {
    throw new Error('Trial run created, but unable to reload initialized trial.');
  }
  return { run: loaded.run, items: loaded.items };
}

/**
 * Claims an item, checks/reserves search & per-request AI budgets atomically, runs Serper + Vision
 * vetting (reusing stored candidates cleanly on Vision fallback), and releases claim when done.
 */
export async function processSingleWebSearchStepAdmin(params: {
  runId: string;
  itemId?: string;
  editedQuery?: string;
  actorEmail: string;
  searchProvider?: ImageSearchProvider;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const adminSupabase = createAdminClient();
  const provider = params.searchProvider ?? createCascadingImageSearchProvider();

  await adminSupabase.rpc('release_stale_web_image_search_claims', { p_run_id: params.runId });

  const isExplicitItemSearch = Boolean(params.itemId);
  let targetItem: WebImageSearchItemRecord | null = null;

  if (params.itemId) {
    const { data } = await adminSupabase
      .from('product_image_search_items')
      .select('*')
      .eq('id', params.itemId)
      .eq('run_id', params.runId)
      .maybeSingle();
    targetItem = (data as WebImageSearchItemRecord | null) || null;
  } else {
    const { data } = await adminSupabase
      .from('product_image_search_items')
      .select('*')
      .eq('run_id', params.runId)
      .eq('status', 'pending')
      .order('sort_order', { ascending: true })
      .limit(1);
    targetItem = Array.isArray(data) && data[0] ? (data[0] as WebImageSearchItemRecord) : null;
  }

  if (!targetItem) {
    await recomputeAndSyncRunCompletion(adminSupabase, params.runId);
    return {
      status: 200,
      body: { success: true, done: true, message: 'No pending items remaining in this trial.' },
    };
  }

  const { data: claimRows, error: claimErr } = await adminSupabase.rpc(
    'claim_web_image_search_item',
    {
      p_item_id: targetItem.id,
      p_purpose: 'search',
      p_actor_email: params.actorEmail,
      p_ttl_seconds: 90,
      p_force_re_search: isExplicitItemSearch || targetItem.status === 'failed',
    }
  );

  const claimRes = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (claimErr || !claimRes?.acquired) {
    return {
      status: 409,
      body: {
        error:
          claimRes?.error_message ||
          claimErr?.message ||
          'Unable to claim item for search (already processed or active in another tab).',
        code: claimRes?.error_code || 'CLAIM_FAILED',
      },
    };
  }

  const claimToken = String(claimRes.claim_token);

  try {
    // Reserve 1 Serper search slot before hitting Serper
    const { data: searchBudgetRows, error: budgetErr } = await adminSupabase.rpc(
      'reserve_web_image_search_budget',
      {
        p_run_id: params.runId,
        p_search_delta: 1,
        p_ai_delta: 0,
      }
    );
    const searchBudget = Array.isArray(searchBudgetRows) ? searchBudgetRows[0] : searchBudgetRows;
    if (budgetErr || !searchBudget?.allowed) {
      return {
        status: 429,
        body: {
          error: searchBudget?.reason || budgetErr?.message || 'Search call cap reached.',
          budgetReached: true,
        },
      };
    }

    const catalog = await fetchAdminCatalogImageProducts();
    const product = catalog.find((p) => p.id === targetItem!.product_id);
    if (!product) {
      await adminSupabase
        .from('product_image_search_items')
        .update({
          status: 'failed',
          error_message: 'Product no longer exists in catalog.',
          updated_at: new Date().toISOString(),
        })
        .eq('id', targetItem.id);
      return { status: 404, body: { error: 'Linked product no longer exists.' } };
    }

    const cleanEditedQuery =
      typeof params.editedQuery === 'string' && params.editedQuery.trim()
        ? params.editedQuery.trim().slice(0, 180)
        : null;
    const queryToRun = cleanEditedQuery || targetItem.edited_query || targetItem.default_query;

    let rawResults;
    try {
      rawResults = await provider.searchImages(queryToRun, 10);
    } catch (searchErr: unknown) {
      if (searchErr instanceof SearchProviderRateLimitError) {
        const until = new Date(Date.now() + searchErr.retryAfterSeconds * 1000).toISOString();
        await adminSupabase
          .from('product_image_search_runs')
          .update({
            status: 'paused_rate_limit',
            rate_limit_until: until,
            last_error: searchErr.message,
            updated_at: new Date().toISOString(),
          })
          .eq('id', params.runId);
        return {
          status: 429,
          body: {
            error: searchErr.message,
            rateLimited: true,
            retryAfterSeconds: searchErr.retryAfterSeconds,
          },
        };
      }
      const msg = searchErr instanceof Error ? searchErr.message : 'Image search failed.';
      await adminSupabase
        .from('product_image_search_items')
        .update({
          status: 'failed',
          edited_query: cleanEditedQuery ?? targetItem.edited_query,
          search_attempts: targetItem.search_attempts + 1,
          error_message: msg,
          updated_at: new Date().toISOString(),
        })
        .eq('id', targetItem.id);
      return { status: 502, body: { error: msg } };
    }

    const reserveAiAttempt = async (): Promise<boolean> => {
      const { data: aiRows } = await adminSupabase.rpc('reserve_web_image_search_budget', {
        p_run_id: params.runId,
        p_search_delta: 0,
        p_ai_delta: 1,
      });
      const res = Array.isArray(aiRows) ? aiRows[0] : aiRows;
      return Boolean(res?.allowed);
    };

    const vetted = await vetWebImageCandidates({
      product,
      rawCandidates: rawResults,
      reserveAiAttempt,
      maxCandidatesToReturn: 4,
    });

    await adminSupabase
      .from('product_image_search_runs')
      .update({
        status: 'active',
        rate_limit_until: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.runId);

    const nextStatus =
      vetted.candidates.length > 0
        ? 'candidates_ready'
        : vetted.visionStatus === 'verified'
          ? 'candidates_ready' // lets admin edit query or click "No good match"
          : 'failed';

    await adminSupabase
      .from('product_image_search_items')
      .update({
        status: nextStatus,
        edited_query: cleanEditedQuery ?? targetItem.edited_query,
        search_attempts: targetItem.search_attempts + 1,
        search_cached_at: new Date().toISOString(),
        vision_status: vetted.visionStatus,
        candidates_json: vetted.candidates,
        rejected_candidates_json: vetted.rejectedCandidates,
        error_message: vetted.candidates.length === 0 ? vetted.visionSummary : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetItem.id);

    if (vetted.candidates.length === 0 && vetted.rejectedCandidates.length > 0) {
      await logAppEvent({
        level: 'warn',
        category: 'admin',
        event: 'admin.product_images.web_search_candidates_rejected',
        message: vetted.visionSummary,
        metadata: {
          runId: params.runId,
          itemId: targetItem.id,
          queryUsed: queryToRun,
          rejectedCount: vetted.rejectedCandidates.length,
          rejectedCandidates: vetted.rejectedCandidates.slice(0, 8),
        },
      });
    }

    await recomputeAndSyncRunCompletion(adminSupabase, params.runId);

    return {
      status: 200,
      body: {
        success: true,
        itemId: targetItem.id,
        productId: targetItem.product_id,
        queryUsed: queryToRun,
        providerUsed: provider.lastUsedProvider || provider.name,
        candidatesCount: vetted.candidates.length,
        visionStatus: vetted.visionStatus,
        aiAttemptsMade: vetted.aiAttemptsMade,
        visionRateLimited: vetted.visionRateLimited,
        retryAfterSeconds: vetted.retryAfterSeconds,
        visionSummary: vetted.visionSummary,
      },
    };
  } finally {
    await adminSupabase.rpc('release_web_image_search_item_claim', {
      p_item_id: targetItem.id,
      p_claim_token: claimToken,
    });
  }
}

/**
 * Claims an item, verifies candidateUrl belongs to stored search candidates, SSRF-downloads,
 * normalizes on the server via sharp (< 4 MB, white square canvas, no upscaling), uploads to
 * `product-images`, and atomically links + records source URL & approver in Postgres.
 */
export async function approveWebImageCandidateAdmin(params: {
  runId: string;
  itemId: string;
  candidateUrl: string;
  approverUserId: string;
  approverEmail: string;
  mode?: 'append' | 'replace';
  confirmReplace?: boolean;
  downloader?: typeof downloadExternalImageSafely;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const adminSupabase = createAdminClient();
  const downloadFn = params.downloader ?? downloadExternalImageSafely;
  const cleanUrl = (params.candidateUrl || '').trim();
  const requestedMode: 'append' | 'replace' = params.mode === 'replace' ? 'replace' : 'append';

  if (!cleanUrl) {
    return { status: 400, body: { error: 'candidateUrl is required.' } };
  }

  await adminSupabase.rpc('release_stale_web_image_search_claims', { p_run_id: params.runId });

  const { data: claimRows, error: claimErr } = await adminSupabase.rpc(
    'claim_web_image_search_item',
    {
      p_item_id: params.itemId,
      p_purpose: 'approve',
      p_actor_email: params.approverEmail,
      p_ttl_seconds: 90,
      p_force_re_search: false,
    }
  );
  const claimRes = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (claimErr || !claimRes?.acquired) {
    return {
      status: 409,
      body: {
        error:
          claimRes?.error_message ||
          claimErr?.message ||
          'Unable to claim item for approval.',
        code: claimRes?.error_code || 'CLAIM_FAILED',
      },
    };
  }

  const claimToken = String(claimRes.claim_token);
  let uploadedStoragePath: string | null = null;

  try {
    const { data: itemRow, error: itemErr } = await adminSupabase
      .from('product_image_search_items')
      .select('*')
      .eq('id', params.itemId)
      .eq('run_id', params.runId)
      .single();

    if (itemErr || !itemRow) {
      return { status: 404, body: { error: 'Trial item not found.' } };
    }

    const candidates: VettedWebImageCandidate[] = Array.isArray(itemRow.candidates_json)
      ? itemRow.candidates_json
      : [];
    const matchedCandidate = candidates.find((c) => (c.imageUrl || '').trim() === cleanUrl);

    if (!matchedCandidate) {
      return {
        status: 400,
        body: {
          error:
            'Selected URL does not belong to this item’s persisted search candidates.',
        },
      };
    }

    // Check product existing images & replace confirmation before downloading/uploading
    const { data: prodRow } = await adminSupabase
      .from('products')
      .select('id, images')
      .eq('id', itemRow.product_id)
      .single();
    const existingImgs = Array.isArray(prodRow?.images)
      ? prodRow.images.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];
    if (requestedMode === 'replace' && existingImgs.length > 0 && !params.confirmReplace) {
      return {
        status: 409,
        body: {
          error:
            'This product already has image(s). Confirm replacement before overwriting.',
        },
      };
    }

    // SSRF-safe download + server-side square white resize/compression (< 4 MB)
    const downloaded = await downloadFn(matchedCandidate.imageUrl);
    const normalized = await normalizeProductImageOnServer(
      downloaded.buffer,
      `web-${itemRow.product_id}`
    );

    const nonce = crypto.randomBytes(6).toString('hex');
    const safeProdFolder = String(itemRow.product_id).replace(/[^a-zA-Z0-9_-]/g, '');
    const storagePath = `products/${safeProdFolder}/${Date.now()}-${nonce}.${normalized.ext}`;

    const { error: uploadErr } = await adminSupabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(storagePath, normalized.buffer, {
        contentType: normalized.mimeType,
        upsert: false,
        cacheControl: '31536000',
      });

    if (uploadErr) {
      return {
        status: 500,
        body: { error: uploadErr.message || 'Failed to upload processed image to bucket.' },
      };
    }

    uploadedStoragePath = storagePath;

    const {
      data: { publicUrl },
    } = adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).getPublicUrl(storagePath);

    const { data: rpcRows, error: rpcErr } = await adminSupabase.rpc(
      'approve_web_image_search_item_atomic',
      {
        p_item_id: params.itemId,
        p_claim_token: claimToken,
        p_approved_source_url: matchedCandidate.imageUrl,
        p_approved_source_page_url: matchedCandidate.sourcePageUrl || matchedCandidate.imageUrl,
        p_approved_width: normalized.originalWidth,
        p_approved_height: normalized.originalHeight,
        p_stored_public_url: publicUrl,
        p_stored_storage_path: storagePath,
        p_approver_user_id: params.approverUserId,
        p_approver_email: params.approverEmail,
        p_mode: requestedMode,
        p_confirm_replace: Boolean(params.confirmReplace),
      }
    );

    const rpcRes = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    if (rpcErr || !rpcRes?.ok) {
      await adminSupabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([storagePath]).catch(() => {});
      uploadedStoragePath = null;
      const errCode = rpcRes?.error_code || 'APPROVAL_FAILED';
      return {
        status: errCode === 'CONFIRM_REPLACE_REQUIRED' || errCode === 'ALREADY_APPROVED' ? 409 : 400,
        body: {
          error: rpcRes?.error_message || rpcErr?.message || 'Atomic image approval failed.',
          code: errCode,
        },
      };
    }

    // RPC committed & already cleared claimToken; null so finally doesn't double-release
    uploadedStoragePath = null;

    if (requestedMode === 'replace' && Array.isArray(rpcRes.previous_images)) {
      await safelyDeleteProductImageObjects(
        adminSupabase,
        rpcRes.previous_images,
        itemRow.product_id
      );
    }

    await recomputeAndSyncRunCompletion(adminSupabase, params.runId);
    revalidateAfterWebApproval(itemRow.product_id);

    await logAppEvent({
      level: 'info',
      category: 'admin',
      event: 'admin.product_images.web_approved',
      userId: params.approverUserId,
      message: 'Approved web image search candidate with provenance',
      metadata: {
        runId: params.runId,
        itemId: params.itemId,
        productId: itemRow.product_id,
        sourceUrl: matchedCandidate.imageUrl,
        sourcePageUrl: matchedCandidate.sourcePageUrl,
        storedPublicUrl: publicUrl,
        approverEmail: params.approverEmail,
        mode: requestedMode,
      },
    });

    return {
      status: 200,
      body: {
        success: true,
        publicUrl,
        images: rpcRes.updated_images,
        provenance: {
          sourceUrl: matchedCandidate.imageUrl,
          sourcePageUrl: matchedCandidate.sourcePageUrl,
          approverEmail: params.approverEmail,
          width: normalized.originalWidth,
          height: normalized.originalHeight,
          outputWidth: normalized.outputWidth,
          outputHeight: normalized.outputHeight,
          lowResolutionWarning: normalized.lowResolutionWarning,
        },
      },
    };
  } catch (err: unknown) {
    if (uploadedStoragePath) {
      await adminSupabase.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .remove([uploadedStoragePath])
        .catch(() => {});
    }
    return {
      status: 400,
      body: {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to safely download and approve candidate image.',
      },
    };
  } finally {
    await adminSupabase.rpc('release_web_image_search_item_claim', {
      p_item_id: params.itemId,
      p_claim_token: claimToken,
    });
  }
}

export async function markWebImageNoMatchAdmin(params: {
  runId: string;
  itemId: string;
  actorEmail: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const adminSupabase = createAdminClient();
  const { data: claimRows, error: claimErr } = await adminSupabase.rpc(
    'claim_web_image_search_item',
    {
      p_item_id: params.itemId,
      p_purpose: 'decision',
      p_actor_email: params.actorEmail,
      p_ttl_seconds: 60,
      p_force_re_search: false,
    }
  );
  const claimRes = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (claimErr || !claimRes?.acquired) {
    return {
      status: 409,
      body: {
        error: claimRes?.error_message || claimErr?.message || 'Unable to claim item.',
      },
    };
  }

  const claimToken = String(claimRes.claim_token);

  try {
    const { data: itemRow } = await adminSupabase
      .from('product_image_search_items')
      .select('id, status')
      .eq('id', params.itemId)
      .eq('run_id', params.runId)
      .single();

    if (!itemRow) {
      return { status: 404, body: { error: 'Trial item not found.' } };
    }
    if (itemRow.status === 'approved') {
      return {
        status: 409,
        body: { error: 'Cannot mark as no-match after an image has been approved.' },
      };
    }

    await adminSupabase
      .from('product_image_search_items')
      .update({
        status: 'no_match',
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.itemId);

    await recomputeAndSyncRunCompletion(adminSupabase, params.runId);
    return { status: 200, body: { success: true, itemId: params.itemId, status: 'no_match' } };
  } finally {
    await adminSupabase.rpc('release_web_image_search_item_claim', {
      p_item_id: params.itemId,
      p_claim_token: claimToken,
    });
  }
}
