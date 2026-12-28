'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_WEB_SEARCH_COHORT_SIZE,
  DEFAULT_WEB_SEARCH_MAX_AI_CALLS,
  DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS,
  WebImageSearchItemRecord,
  WebImageSearchRunRecord,
} from '@/lib/utils/webImageSearchTypes';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';

type Props = {
  initialRun: WebImageSearchRunRecord | null;
  initialItems: WebImageSearchItemRecord[];
  initialLoadError?: string | null;
};

type FilterTab = 'review' | 'pending' | 'approved' | 'no_match' | 'failed' | 'all';

export function AdminWebImageSearchClient({
  initialRun,
  initialItems,
  initialLoadError = null,
}: Props) {
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();
  const [run, setRun] = useState<WebImageSearchRunRecord | null>(initialRun);
  const [items, setItems] = useState<WebImageSearchItemRecord[]>(initialItems);
  const [loadError, setLoadError] = useState<string | null>(initialLoadError);
  const [filterTab, setFilterTab] = useState<FilterTab>('review');

  const [startingRun, setStartingRun] = useState(false);
  const [batchSearching, setBatchSearching] = useState(false);
  const [rateCooldownSec, setRateCooldownSec] = useState(0);
  const [pauseBanner, setPauseBanner] = useState<string | null>(null);
  const [queryEdits, setQueryEdits] = useState<Record<string, string>>({});
  const [busyItemIds, setBusyItemIds] = useState<Record<string, string>>({});

  const pauseRequestedRef = useRef(false);

  useEffect(() => {
    if (rateCooldownSec <= 0) return;
    const timer = setInterval(() => {
      setRateCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [rateCooldownSec]);

  const refreshRunState = async (runId?: string) => {
    const qs = runId ? `?runId=${encodeURIComponent(runId)}` : '';
    const res = await fetch(`/api/admin/products/image-search/runs${qs}`, {
      cache: 'no-store',
    });
    const payload = (await res.json().catch(() => ({}))) as {
      run?: WebImageSearchRunRecord | null;
      items?: WebImageSearchItemRecord[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(payload.error || 'Failed to refresh trial state');
    }
    setRun(payload.run || null);
    setItems(Array.isArray(payload.items) ? payload.items : []);
    setLoadError(null);
  };

  const handleStartNewTrial = async () => {
    setStartingRun(true);
    setLoadError(null);
    setPauseBanner(null);

    try {
      const res = await fetch('/api/admin/products/image-search/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohortSize: DEFAULT_WEB_SEARCH_COHORT_SIZE,
          maxSearchCalls: DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS,
          maxAiCalls: DEFAULT_WEB_SEARCH_MAX_AI_CALLS,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        run?: WebImageSearchRunRecord | null;
        items?: WebImageSearchItemRecord[];
        error?: string;
      };
      if (!res.ok || !payload.run) {
        throw new Error(payload.error || 'Failed to initialize 30-product trial');
      }
      setRun(payload.run);
      setItems(Array.isArray(payload.items) ? payload.items : []);
      setFilterTab('pending');
      showToast(`Started 30-product trial (${payload.items?.length || 0} products queued).`, {
        type: 'success',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to start trial.';
      setLoadError(msg);
      showToast(msg, { type: 'error' });
    } finally {
      setStartingRun(false);
    }
  };

  const stats = useMemo(() => {
    const pending = items.filter((i) => i.status === 'pending').length;
    const review = items.filter((i) => i.status === 'candidates_ready').length;
    const approved = items.filter((i) => i.status === 'approved').length;
    const noMatch = items.filter((i) => i.status === 'no_match').length;
    const failed = items.filter((i) => i.status === 'failed').length;
    const resolved = approved + noMatch + failed;
    const hitRatePct = resolved > 0 ? Math.round((approved / resolved) * 100) : 0;

    const byStratum = ['brand_and_sku', 'brand_only', 'sku_only', 'title_only'].map((stratum) => {
      const sub = items.filter((i) => i.cohort_stratum === stratum);
      return {
        stratum,
        total: sub.length,
        approved: sub.filter((i) => i.status === 'approved').length,
        noMatch: sub.filter((i) => i.status === 'no_match').length,
        failed: sub.filter((i) => i.status === 'failed').length,
      };
    });

    return { pending, review, approved, noMatch, failed, resolved, hitRatePct, byStratum };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (filterTab === 'review') return items.filter((i) => i.status === 'candidates_ready');
    if (filterTab === 'pending') return items.filter((i) => i.status === 'pending');
    if (filterTab === 'approved') return items.filter((i) => i.status === 'approved');
    if (filterTab === 'no_match') return items.filter((i) => i.status === 'no_match');
    if (filterTab === 'failed') return items.filter((i) => i.status === 'failed');
    return items;
  }, [items, filterTab]);

  const runSearchForItem = async (itemId?: string, editedQuery?: string): Promise<boolean> => {
    if (!run) return false;
    if (itemId) {
      setBusyItemIds((prev) => ({ ...prev, [itemId]: 'Searching...' }));
    }

    try {
      const res = await fetch('/api/admin/products/image-search/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: run.id,
          ...(itemId ? { itemId } : {}),
          ...(editedQuery !== undefined ? { editedQuery } : {}),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        done?: boolean;
        rateLimited?: boolean;
        budgetReached?: boolean;
        retryAfterSeconds?: number;
        visionRateLimited?: boolean;
        visionSummary?: string;
        error?: string;
      };

      await refreshRunState(run.id);

      if (res.status === 429 || payload.rateLimited || payload.budgetReached) {
        const waitSec = payload.retryAfterSeconds ?? 20;
        if (payload.rateLimited) setRateCooldownSec(waitSec);
        setPauseBanner(payload.error || 'Paused cleanly due to rate limit or budget cap.');
        return false;
      }

      if (!res.ok) {
        showToast(payload.error || 'Search step failed.', { type: 'error' });
        return false;
      }

      if (payload.visionRateLimited) {
        setPauseBanner(
          'Vision AI rate-limited on an item — candidates were saved as "Not Verified" so paid search credits were preserved.'
        );
      }

      if (itemId && editedQuery !== undefined) {
        showToast(payload.visionSummary || 'Updated search candidates ready.', { type: 'info' });
      }

      return !payload.done;
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Search request failed.', { type: 'error' });
      return false;
    } finally {
      if (itemId) {
        setBusyItemIds((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
      }
    }
  };

  const webSearchBridgeRef = useRef({
    run,
    items,
    stats,
    filterTab,
    runSearchForItem,
    refreshRunState,
  });
  webSearchBridgeRef.current = {
    run,
    items,
    stats,
    filterTab,
    runSearchForItem,
    refreshRunState,
  };

  useEffect(() => {
    if (!harness) return;
    harness.registerAdminPageBridge({
      routeKey: 'web_image_search',
      pageTitle: 'Web Image Search',
      getSnapshot: () => {
        const s = webSearchBridgeRef.current;
        return {
          hasActiveRun: Boolean(s.run),
          runId: s.run?.id || null,
          runStatus: s.run?.status || null,
          searchCallsUsed: s.run?.search_calls_used ?? 0,
          maxSearchCalls: s.run?.max_search_calls ?? DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS,
          aiCallsUsed: s.run?.ai_calls_used ?? 0,
          maxAiCalls: s.run?.max_ai_calls ?? DEFAULT_WEB_SEARCH_MAX_AI_CALLS,
          filterTab: s.filterTab,
          stats: s.stats,
          sampleItems: s.items.slice(0, 8).map((item) => ({
            id: item.id,
            productId: item.product_id,
            title: item.product?.title || item.default_query,
            status: item.status,
            candidatesCount: item.candidates_json.length,
          })),
        };
      },
      applyFilters: (params) => {
        if (params.reset) {
          setFilterTab('review');
          return { applied: ['reset'], summary: 'Switched back to Review Ready tab.' };
        }
        const tabRaw = String(params.tab || params.status || '').trim().toLowerCase();
        const valid: FilterTab[] = ['review', 'pending', 'approved', 'no_match', 'failed', 'all'];
        if (valid.includes(tabRaw as FilterTab)) {
          setFilterTab(tabRaw as FilterTab);
          return { applied: [`tab=${tabRaw}`], summary: `Switched Web Image Search tab to ${tabRaw}.` };
        }
        return { applied: [], summary: 'No matching web image search tab provided.' };
      },
      runAction: async (action, params = {}) => {
        const s = webSearchBridgeRef.current;
        if (!s.run) {
          return { ok: false, summary: 'No active web image search trial run yet.' };
        }
        if (action === 'refresh') {
          await s.refreshRunState(s.run.id);
          return { ok: true, summary: 'Refreshed web image search trial state.' };
        }
        if (action === 'run_next_search_step') {
          const targetId = typeof params.targetId === 'string' ? params.targetId.trim() || undefined : undefined;
          const editedQuery = typeof params.query === 'string' ? params.query.trim() || undefined : undefined;
          const more = await s.runSearchForItem(targetId, editedQuery);
          return {
            ok: true,
            summary: more
              ? 'Ran web image search step and refreshed candidates.'
              : 'Search step completed (no more pending items or paused).',
          };
        }
        return { ok: false, summary: `Unsupported web image search action: ${action}` };
      },
    });
    return () => harness.registerAdminPageBridge(null);
  }, [harness]);

  const handleRunBatchSearch = async () => {
    if (!run) return;
    pauseRequestedRef.current = false;
    setBatchSearching(true);
    setPauseBanner(null);

    const pendingCount = items.filter((i) => i.status === 'pending').length;
    for (let stepIdx = 0; stepIdx < pendingCount; stepIdx++) {
      if (pauseRequestedRef.current) {
        setPauseBanner('Batch search paused. Click Resume anytime without repeating saved searches.');
        break;
      }
      const shouldContinue = await runSearchForItem();
      if (!shouldContinue || pauseRequestedRef.current) break;
      await new Promise((resolve) => setTimeout(resolve, 350));
    }

    setBatchSearching(false);
    await refreshRunState(run.id).catch(() => {});
  };

  const handleApproveCandidate = async (
    item: WebImageSearchItemRecord,
    candidateUrl: string
  ) => {
    if (!run) return;
    const existingImgs = item.product?.images || [];
    let mode: 'append' | 'replace' = 'append';
    let confirmReplace = false;

    if (existingImgs.length > 0) {
      const wantsReplace = window.confirm(
        `"${item.product?.title || 'Product'}" already has ${existingImgs.length} image(s).\nClick OK to APPEND this image (keeping existing), or Cancel to abort.`
      );
      if (!wantsReplace) return;
    }

    setBusyItemIds((prev) => ({ ...prev, [item.id]: 'Saving...' }));
    try {
      const res = await fetch('/api/admin/products/image-search/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: run.id,
          itemId: item.id,
          candidateUrl,
          mode,
          confirmReplace,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };
      if (!res.ok || !payload.success) {
        throw new Error(payload.error || `Approval failed (${res.status})`);
      }
      showToast(`Approved & saved image for "${item.product?.title || 'Product'}"!`, {
        type: 'success',
      });
      await refreshRunState(run.id);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Approval failed.', { type: 'error' });
    } finally {
      setBusyItemIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleMarkNoMatch = async (item: WebImageSearchItemRecord) => {
    if (!run) return;
    setBusyItemIds((prev) => ({ ...prev, [item.id]: 'Updating...' }));
    try {
      const res = await fetch('/api/admin/products/image-search/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: run.id, itemId: item.id }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'Failed to mark as no match');
      showToast(`Marked "${item.product?.title || 'Product'}" as No good match.`, { type: 'info' });
      await refreshRunState(run.id);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Decision failed.', { type: 'error' });
    } finally {
      setBusyItemIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold mb-1.5">
            <Link
              href="/admin/products/images"
              className="inline-flex items-center gap-1.5 text-indigo-700 hover:text-indigo-900 dark:text-indigo-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Own Photo Bulk Upload
            </Link>
            <span className="text-slate-400">•</span>
            <Link href="/admin/products" className="text-slate-600 hover:text-slate-900 dark:text-slate-300">
              Products Dashboard
            </Link>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2.5 text-slate-900 dark:text-white">
            <Globe className="h-7 w-7 text-indigo-700 dark:text-indigo-400" />
            Web Image Search (30-Product Trial)
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            Powered by Serper.dev + Vision quality vetting. Searches only official URLs from search
            results, resizes safely on server (&lt; 4 MB), and requires explicit admin approval.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleStartNewTrial()}
          disabled={startingRun || batchSearching}
          className="px-4 py-2 rounded-xl bg-indigo-900 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-800 disabled:bg-slate-400 transition inline-flex items-center gap-2"
        >
          {startingRun && <Loader2 className="h-4 w-4 animate-spin" />}
          Start New 30-Product Trial
        </button>
      </div>

      {loadError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-4 text-xs sm:text-sm flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-bold">Setup Note</p>
            <p className="mt-0.5">{loadError}</p>
          </div>
        </div>
      )}

      {!run ? (
        <div className="bg-white text-slate-700 border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <p className="text-base font-bold text-slate-900">No Web Image Search Trial Run Yet</p>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto">
            Click &ldquo;Start New 30-Product Trial&rdquo; above to sample 30 missing-image
            products (mix of Brand+SKU, SKU-only, and Title-only) with a cap of{' '}
            {DEFAULT_WEB_SEARCH_MAX_SEARCH_CALLS} Serper searches and{' '}
            {DEFAULT_WEB_SEARCH_MAX_AI_CALLS} actual AI requests.
          </p>
        </div>
      ) : (
        <>
          {/* Live KPI & Trial Report Card */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Approved</p>
              <p className="text-2xl font-extrabold text-emerald-700 mt-1">{stats.approved}</p>
              <p className="text-[11px] text-slate-500">{stats.hitRatePct}% hit rate</p>
            </div>
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Needs Review</p>
              <p className="text-2xl font-extrabold text-indigo-700 mt-1">{stats.review}</p>
              <p className="text-[11px] text-slate-500">{stats.pending} pending search</p>
            </div>
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">No Good Match</p>
              <p className="text-2xl font-extrabold text-slate-700 mt-1">{stats.noMatch}</p>
            </div>
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Failed</p>
              <p className="text-2xl font-extrabold text-red-700 mt-1">{stats.failed}</p>
            </div>
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Serper Searches</p>
              <p className="text-2xl font-extrabold text-slate-900 mt-1">
                {run.search_calls_used} / {run.max_search_calls}
              </p>
            </div>
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Actual AI Calls</p>
              <p className="text-2xl font-extrabold text-purple-700 mt-1">
                {run.ai_calls_used} / {run.max_ai_calls}
              </p>
            </div>
          </section>

          {/* Cohort Breakdown Summary */}
          <section className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs sm:text-sm font-bold text-slate-900">
                Trial Controls &amp; Cohort Breakdown ({items.length} products)
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!batchSearching ? (
                  <button
                    type="button"
                    onClick={() => void handleRunBatchSearch()}
                    disabled={stats.pending === 0}
                    className="px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 transition inline-flex items-center gap-1.5"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {run.search_calls_used > 0
                      ? `Resume Pending Searches (${stats.pending}${
                          rateCooldownSec > 0 ? ` • ${rateCooldownSec}s` : ''
                        })`
                      : `Search Pending (${stats.pending})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      pauseRequestedRef.current = true;
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition inline-flex items-center gap-1.5"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause Search
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void runSearchForItem()}
                  disabled={batchSearching || stats.pending === 0}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 transition"
                >
                  Run 1 Product
                </button>
              </div>
            </div>

            {pauseBanner && (
              <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                <span>{pauseBanner}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 text-[11px]">
              {stats.byStratum
                .filter((s) => s.total > 0)
                .map((s) => (
                  <span
                    key={s.stratum}
                    className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 font-medium"
                  >
                    {s.stratum.replace(/_/g, ' ')}: {s.approved}/{s.total} approved
                  </span>
                ))}
            </div>
          </section>

          {/* Filter Tabs */}
          <div className="flex flex-wrap gap-2 text-xs">
            {(
              [
                ['review', `Needs Review (${stats.review})`],
                ['pending', `Pending (${stats.pending})`],
                ['approved', `Approved (${stats.approved})`],
                ['no_match', `No Match (${stats.noMatch})`],
                ['failed', `Failed (${stats.failed})`],
                ['all', `All (${items.length})`],
              ] as Array<[FilterTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterTab(key)}
                className={`px-3 py-1.5 rounded-xl font-semibold transition ${
                  filterTab === key
                    ? 'bg-indigo-900 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Trial Item Cards */}
          <div className="space-y-4">
            {filteredItems.length === 0 ? (
              <div className="bg-white text-slate-500 border border-slate-200 rounded-2xl p-8 text-center text-xs sm:text-sm">
                No trial items in this filter tab.
              </div>
            ) : (
              filteredItems.map((item) => {
                const busyText = busyItemIds[item.id];
                const currentQuery = queryEdits[item.id] ?? item.edited_query ?? item.default_query;

                return (
                  <div
                    key={item.id}
                    className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            #{item.sort_order} • {item.cohort_stratum.replace(/_/g, ' ')}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              item.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : item.status === 'candidates_ready'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : item.status === 'no_match'
                                    ? 'bg-slate-200 text-slate-700'
                                    : item.status === 'failed'
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.status.replace(/_/g, ' ')}
                          </span>
                          {item.vision_status === 'not_verified' &&
                            item.candidates_json.length > 0 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                                Not Verified (Manual Check Needed)
                              </span>
                            )}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-1">
                          {item.product?.title || item.product_id}
                        </h3>
                        <div className="flex flex-wrap gap-1.5 mt-1 text-[11px]">
                          {item.product?.brand && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-medium">
                              Brand: {item.product.brand}
                            </span>
                          )}
                          {item.product?.sku && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                              SKU: {item.product.sku}
                            </span>
                          )}
                          {item.product?.pack_size && (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-medium">
                              Pack: {item.product.pack_size}
                            </span>
                          )}
                        </div>
                      </div>

                      {item.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => void handleMarkNoMatch(item)}
                          disabled={Boolean(busyText)}
                          className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          No good match
                        </button>
                      )}
                    </div>

                    {/* Editable Query Bar (allowed anytime before final approval) */}
                    {item.status !== 'approved' && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={currentQuery}
                            onChange={(e) =>
                              setQueryEdits((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder="Edit search query..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white text-slate-900"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const hasManualEdit =
                              currentQuery.trim() !== item.default_query.trim() ||
                              Boolean(item.edited_query);
                            void runSearchForItem(
                              item.id,
                              hasManualEdit ? currentQuery : undefined
                            );
                          }}
                          disabled={Boolean(busyText) || batchSearching || !currentQuery.trim()}
                          className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:bg-slate-400 inline-flex items-center justify-center gap-1.5 shrink-0"
                        >
                          {busyText ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          {busyText || (item.search_attempts > 0 ? 'Edit Query & Re-search' : 'Search Now')}
                        </button>
                      </div>
                    )}

                    {item.error_message && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                        {item.error_message}
                      </p>
                    )}

                    {/* Approved Provenance Audit Banner */}
                    {item.status === 'approved' && item.stored_public_url && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                        <div className="w-20 h-20 rounded-lg border border-emerald-200 bg-white overflow-hidden shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={item.stored_public_url}
                            alt={item.product?.title || 'Approved product image'}
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="text-xs space-y-1 min-w-0">
                          <p className="font-bold text-emerald-900 flex items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                            Approved &amp; Saved to Bucket ({item.approved_image_width}×
                            {item.approved_image_height} px)
                          </p>
                          <p className="text-emerald-800 truncate">
                            Source:{' '}
                            <a
                              href={item.approved_source_url || '#'}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                            >
                              {item.approved_source_url}
                            </a>
                          </p>
                          <p className="text-emerald-700">
                            Approver: {item.approved_by_email} •{' '}
                            {item.approved_at ? new Date(item.approved_at).toLocaleString() : ''}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Up to 4 Candidates Grid */}
                    {item.candidates_json.length > 0 && item.status !== 'approved' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
                        {item.candidates_json.slice(0, 4).map((cand, idx) => (
                          <div
                            key={`${cand.imageUrl}-${idx}`}
                            className="border border-slate-200 rounded-xl p-2.5 flex flex-col justify-between gap-2.5 bg-slate-50/50"
                          >
                            <div className="space-y-2">
                              <div className="aspect-square w-full rounded-lg border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={cand.previewDataUrl}
                                  alt={cand.title || `Candidate ${idx + 1}`}
                                  className="w-full h-full object-contain"
                                />
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-bold">
                                <span
                                  className={`px-1.5 py-0.5 rounded ${
                                    cand.authorityTier === 'manufacturer'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : cand.authorityTier === 'distributor'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {cand.authorityTier}
                                </span>
                                <span className="text-slate-600">
                                  {cand.width}×{cand.height} px
                                </span>
                              </div>

                              <div className="text-[11px]">
                                <a
                                  href={cand.sourcePageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-indigo-700 hover:underline inline-flex items-center gap-1 break-all"
                                >
                                  {cand.domain || 'View Source'}
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              </div>

                              <div
                                className={`text-[10px] rounded-lg px-2 py-1 flex items-start gap-1 ${
                                  cand.verificationStatus === 'verified'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-100'
                                    : 'bg-amber-50 text-amber-900 border border-amber-200'
                                }`}
                              >
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>
                                  {cand.verificationStatus === 'verified' ? 'Verified: ' : 'Not Verified: '}
                                  {cand.visionNote}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleApproveCandidate(item, cand.imageUrl)}
                              disabled={Boolean(busyText)}
                              className="w-full py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:bg-slate-400 transition"
                            >
                              {busyText === 'Saving...' ? 'Saving...' : 'Approve'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Diagnostic list of rejected candidates (never approvable) */}
                    {Array.isArray(item.rejected_candidates_json) &&
                      item.rejected_candidates_json.length > 0 &&
                      item.status !== 'approved' && (
                        <details className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
                          <summary className="font-semibold text-slate-700 cursor-pointer select-none">
                            Rejected Candidates ({item.rejected_candidates_json.length}) — Why skipped
                          </summary>
                          <div className="mt-2 divide-y divide-slate-200">
                            {item.rejected_candidates_json.map((rej, idx) => (
                              <div key={`${rej.imageUrl}-${idx}`} className="py-1.5 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 font-bold text-[10px] uppercase">
                                    {rej.stage}
                                  </span>
                                  <span className="font-semibold text-slate-800">
                                    {rej.domain || 'unknown host'}
                                  </span>
                                  <a
                                    href={rej.imageUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-700 underline truncate max-w-xs"
                                  >
                                    {rej.imageUrl}
                                  </a>
                                </div>
                                <p className="text-[11px] text-slate-600">{rej.reason}</p>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
