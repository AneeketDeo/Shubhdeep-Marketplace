'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { GeminiLiveAudioBridge } from '@/lib/utils/liveAudioBridge';
import {
  ADMIN_ROUTE_MAP,
  AdminRouteKey,
  DEFAULT_GEMINI_LIVE_MODEL,
  getHarnessCommandPolicyEntry,
  isSensitiveHarnessCommand,
} from '@/lib/utils/geminiLiveHarness';
import { useAppAuth } from '@/components/Providers';

export type HarnessWebImageCandidate = {
  imageUrl: string;
  sourcePageUrl: string;
  domain: string;
  title: string;
  width: number | null;
  height: number | null;
  authorityTier: string;
  verificationStatus: 'verified' | 'not_verified';
  visionNote?: string;
  previewDataUrl?: string | null;
};

export type HarnessTimelineEvent = {
  id: string;
  kind: 'user' | 'assistant' | 'tool' | 'blocked' | 'system' | 'error';
  title: string;
  detail?: string;
  fallbackRoute?: string;
  timestamp: string;
  streamOpen?: boolean;
  imageCandidates?: HarnessWebImageCandidate[];
  imageTargetProductId?: string | null;
  imageTargetProductTitle?: string;
};

export type ProductWorkspaceBridge = {
  setMode: (mode: 'single' | 'invoice') => void;
};

export type ProductFormBridge = {
  fillFields: (fields: Record<string, unknown>) => {
    updatedFields: string[];
    selectedCategory?: { id: string; name: string } | null;
    unmatchedCategoryRequested?: string;
    availableCategories?: Array<{ id: string; name: string }>;
    warnings?: string[];
  };
  triggerAutofill: (query: string) => { matchedTitle?: string | null; message: string };
  generateSku: () => { sku: string };
  addImageUrl?: (publicUrl: string) => { added: boolean; count: number };
  syncCategoryOption?: (
    category: { id: string; name: string },
    selectNow?: boolean
  ) => { synced: boolean; selected: boolean; category: { id: string; name: string } };
  submitForm: () => { submitted: boolean; message: string };
};

export type AdminPageBridge = {
  routeKey: string;
  pageTitle: string;
  getSnapshot: () => Record<string, unknown>;
  applyFilters?: (params: Record<string, unknown>) => {
    applied: string[];
    summary: string;
  };
  runAction?: (
    action: string,
    params?: Record<string, unknown>
  ) =>
    | Promise<{ ok: boolean; summary: string; data?: unknown }>
    | { ok: boolean; summary: string; data?: unknown };
};

export type AdminHarnessContextValue = {
  status: 'idle' | 'connecting' | 'live' | 'error';
  micActive: boolean;
  micLevel: number;
  speakerMuted: boolean;
  liveModel: string;
  currentPageLabel: string;
  configured: boolean | null;
  errorMessage: string | null;
  events: HarnessTimelineEvent[];
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  startSession: (options?: { enableMic?: boolean; initialContextText?: string }) => Promise<void>;
  stopSession: () => void;
  toggleMic: () => Promise<void>;
  toggleSpeakerMute: () => void;
  sendTextCommand: (text: string) => Promise<void>;
  attachWebCandidateImage: (params: {
    imageUrl: string;
    sourcePageUrl?: string;
    productId?: string | null;
  }) => Promise<{ success: boolean; publicUrl?: string; attachedTo?: string; error?: string }>;
  clearEvents: () => void;
  registerWorkspaceBridge: (bridge: ProductWorkspaceBridge | null) => void;
  registerProductFormBridge: (bridge: ProductFormBridge | null) => void;
  registerAdminPageBridge: (bridge: AdminPageBridge | null) => void;
};

const AdminHarnessContext = createContext<AdminHarnessContextValue | null>(null);

export function useAdminHarness() {
  return useContext(AdminHarnessContext);
}

export function AdminHarnessProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useAppAuth();

  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [liveModel, setLiveModel] = useState(DEFAULT_GEMINI_LIVE_MODEL);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [events, setEvents] = useState<HarnessTimelineEvent[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [registeredPageTitle, setRegisteredPageTitle] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const audioBridgeRef = useRef<GeminiLiveAudioBridge | null>(null);
  const setupCompleteRef = useRef(false);
  const pendingInitialTextRef = useRef<string | null>(null);
  const workspaceBridgeRef = useRef<ProductWorkspaceBridge | null>(null);
  const productFormBridgeRef = useRef<ProductFormBridge | null>(null);
  const pageBridgeRef = useRef<AdminPageBridge | null>(null);
  const pendingNavigationTargetRef = useRef<{ routeKey: string; startedAt: number } | null>(null);
  const pendingRouteActionsRef = useRef<
    Array<{ routeKey: string; type: 'filter' | 'action'; args: Record<string, unknown> }>
  >([]);
  const pathnameRef = useRef(pathname);

  const currentPageLabel =
    registeredPageTitle ||
    (pathname.startsWith('/admin/products/new')
      ? 'Add Product'
      : pathname.includes('/edit')
        ? 'Edit Product'
        : pathname.startsWith('/admin/products/images/web-search')
          ? 'Web Image Search'
          : pathname.startsWith('/admin/products/images')
            ? 'Bulk Product Images'
            : pathname.startsWith('/admin/products')
              ? 'Products Catalog'
              : pathname.startsWith('/admin/billing')
                ? 'Counter Billing'
                : pathname.startsWith('/admin/orders')
                ? 'Orders'
                : pathname.startsWith('/admin/categories')
                  ? 'Categories'
                  : pathname.startsWith('/admin/invoice/history')
                    ? 'Invoice History'
                    : pathname.startsWith('/admin/logs')
                      ? 'Application Logs'
                      : pathname.startsWith('/admin/settings')
                        ? 'Store Settings'
                        : 'Admin Panel');
  const currentPageLabelRef = useRef(currentPageLabel);
  currentPageLabelRef.current = currentPageLabel;

  const sendRealtimeAudioChunk = useCallback((ws: WebSocket, base64Pcm: string) => {
    if (ws.readyState !== WebSocket.OPEN || !setupCompleteRef.current) return;
    ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: base64Pcm,
          },
        },
      })
    );
  }, []);

  const sendRealtimeAudioEnd = useCallback((ws: WebSocket | null) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || !setupCompleteRef.current) return;
    ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
  }, []);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const appendEvent = useCallback(
    (entry: Omit<HarnessTimelineEvent, 'id' | 'timestamp'>) => {
      setEvents((prev) => [
        ...prev.slice(-60).map((e) => (e.streamOpen ? { ...e, streamOpen: false } : e)),
        {
          ...entry,
          streamOpen: false,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    },
    []
  );

  const appendStreamingEvent = useCallback(
    (kind: 'user' | 'assistant', title: string, rawChunk: string) => {
      const chunk = rawChunk.replace(/\r/g, '');
      if (!chunk.trim()) return;
      setEvents((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.streamOpen && last.kind === kind && last.title === title) {
          const prevText = last.detail || '';
          const needsSpace =
            prevText.length > 0 &&
            !/[\s(\[-]$/.test(prevText) &&
            !/^[\s.,!?;:)\]]/.test(chunk);
          const merged = `${prevText}${needsSpace ? ' ' : ''}${chunk.trimStart()}`;
          return [
            ...prev.slice(0, -1),
            {
              ...last,
              detail: merged,
              timestamp: new Date().toLocaleTimeString(),
            },
          ];
        }
        return [
          ...prev.slice(-60).map((e) => (e.streamOpen ? { ...e, streamOpen: false } : e)),
          {
            kind,
            title,
            detail: chunk.trim(),
            streamOpen: true,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: new Date().toLocaleTimeString(),
          },
        ];
      });
    },
    []
  );

  const closeOpenStreams = useCallback(() => {
    setEvents((prev) =>
      prev.some((e) => e.streamOpen)
        ? prev.map((e) => (e.streamOpen ? { ...e, streamOpen: false } : e))
        : prev
    );
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/harness/live-token')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setConfigured(Boolean(data.configured));
        if (data.liveModel) setLiveModel(String(data.liveModel));
      })
      .catch(() => {
        if (active) setConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const stopSession = useCallback(() => {
    setupCompleteRef.current = false;
    pendingInitialTextRef.current = null;
    if (audioBridgeRef.current) {
      audioBridgeRef.current.dispose();
      audioBridgeRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setMicLevel(0);
    setMicActive(false);
    setStatus('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, [stopSession]);

  const executeSingleToolCall = useCallback(
    async (fnName: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const policy = getHarnessCommandPolicyEntry(fnName);

      // 1. Explicit hard-block guard for sensitive commands
      if (!policy || isSensitiveHarnessCommand(fnName)) {
        const msg = policy
          ? `Blocked sensitive command "${policy.label}" (${fnName}). ${policy.reason}`
          : `Blocked unregistered command "${fnName}".`;
        appendEvent({
          kind: 'blocked',
          title: `Blocked Sensitive Command: ${fnName}`,
          detail: msg,
          fallbackRoute: policy?.fallbackAdminRoute || '/admin/products',
        });
        return {
          ok: false,
          blocked: true,
          classification: 'sensitive',
          fallbackAdminRoute: policy?.fallbackAdminRoute || '/admin/products',
          error: msg,
        };
      }

      // 2. Client UI / Navigation tools
      if (policy.executionTarget === 'client') {
        switch (fnName) {
          case 'get_current_admin_context': {
            const bridge = pageBridgeRef.current;
            const snapshot = bridge ? bridge.getSnapshot() : {};
            return {
              ok: true,
              pathname: pathnameRef.current,
              routeKey: bridge?.routeKey || pathnameRef.current,
              pageTitle: bridge?.pageTitle || currentPageLabelRef.current,
              hasActiveProductForm: Boolean(productFormBridgeRef.current),
              hasFilterBridge: Boolean(bridge?.applyFilters),
              hasActionBridge: Boolean(bridge?.runAction),
              snapshot,
            };
          }

          case 'filter_current_admin_view': {
            const bridge = pageBridgeRef.current;
            const pendingNav = pendingNavigationTargetRef.current;
            const navInFlight =
              pendingNav &&
              Date.now() - pendingNav.startedAt < 8_000 &&
              bridge?.routeKey !== pendingNav.routeKey;
            if (navInFlight) {
              pendingRouteActionsRef.current.push({
                routeKey: pendingNav.routeKey,
                type: 'filter',
                args,
              });
              return {
                ok: true,
                queuedForRoute: pendingNav.routeKey,
                summary: `Queued filter for ${pendingNav.routeKey}; it will apply automatically as soon as the page mounts.`,
              };
            }
            if (!bridge?.applyFilters) {
              return {
                ok: false,
                error: `The current screen (${pathnameRef.current}) does not expose interactive filters. Navigate to Products, Orders, Invoice History, Logs, or Web Image Search first.`,
              };
            }
            const res = bridge.applyFilters(args);
            appendEvent({
              kind: 'tool',
              title: `Filtered ${bridge.pageTitle}`,
              detail: res.summary,
            });
            return { ok: true, pageTitle: bridge.pageTitle, ...res };
          }

          case 'control_current_admin_page': {
            const bridge = pageBridgeRef.current;
            const action = String(args.action || '').trim();
            const pendingNav = pendingNavigationTargetRef.current;
            const navInFlight =
              pendingNav &&
              Date.now() - pendingNav.startedAt < 8_000 &&
              bridge?.routeKey !== pendingNav.routeKey;
            if (navInFlight) {
              pendingRouteActionsRef.current.push({
                routeKey: pendingNav.routeKey,
                type: 'action',
                args,
              });
              return {
                ok: true,
                queuedForRoute: pendingNav.routeKey,
                summary: `Queued "${action}" for ${pendingNav.routeKey}; it will run automatically once the page mounts.`,
              };
            }
            if (!bridge?.runAction) {
              return {
                ok: false,
                error: `No interactive page action bridge is mounted on ${pathnameRef.current}.`,
              };
            }
            const res = await bridge.runAction(action, args);
            appendEvent({
              kind: res.ok ? 'tool' : 'error',
              title: `${bridge.pageTitle}: ${action}`,
              detail: res.summary,
            });
            return { ...res, pageTitle: bridge.pageTitle, action };
          }

          case 'navigate_admin_page': {
            const routeKey = String(args.route || 'products') as AdminRouteKey;
            const productId = typeof args.productId === 'string' ? args.productId.trim() : '';
            const targetPath =
              routeKey === 'products_edit' && productId
                ? `/admin/products/${encodeURIComponent(productId)}/edit`
                : ADMIN_ROUTE_MAP[routeKey] || '/admin/products';
            if (pageBridgeRef.current?.routeKey !== routeKey) {
              pendingNavigationTargetRef.current = { routeKey, startedAt: Date.now() };
            }
            router.push(targetPath);
            appendEvent({
              kind: 'tool',
              title: `Navigated -> ${targetPath}`,
            });
            return { ok: true, navigatedTo: targetPath, routeKey };
          }

          case 'switch_product_workspace_mode': {
            const mode = args.mode === 'invoice' ? 'invoice' : 'single';
            if (!pathnameRef.current.startsWith('/admin/products/new')) {
              router.push('/admin/products/new');
            }
            if (workspaceBridgeRef.current) {
              workspaceBridgeRef.current.setMode(mode);
              appendEvent({
                kind: 'tool',
                title: `Switched workspace to ${mode} mode`,
              });
              return { ok: true, mode };
            }
            return {
              ok: true,
              note: `Navigated to /admin/products/new. Switch to ${mode} tab once loaded.`,
            };
          }

          case 'fill_product_form_fields': {
            if (!productFormBridgeRef.current) {
              router.push('/admin/products/new');
              return {
                ok: false,
                error:
                  'ProductForm is not mounted yet. Navigated to /admin/products/new — please retry filling once loaded.',
              };
            }
            const res = productFormBridgeRef.current.fillFields(args);
            appendEvent({
              kind: 'tool',
              title: `Updated ProductForm (${res.updatedFields.length} field(s))`,
              detail: res.updatedFields.join(', '),
            });
            return { ok: true, ...res };
          }

          case 'trigger_product_autofill': {
            if (!productFormBridgeRef.current) {
              return {
                ok: false,
                error: 'Open /admin/products/new (Single Product Form) first to run autofill.',
              };
            }
            const q = String(args.query || '');
            const res = productFormBridgeRef.current.triggerAutofill(q);
            appendEvent({
              kind: 'tool',
              title: res.matchedTitle ? `Autofilled "${res.matchedTitle}"` : 'Autofill Lookup',
              detail: res.message,
            });
            return { ok: Boolean(res.matchedTitle), ...res };
          }

          case 'generate_product_sku': {
            if (!productFormBridgeRef.current) {
              return { ok: false, error: 'Open ProductForm first to generate SKU.' };
            }
            const res = productFormBridgeRef.current.generateSku();
            appendEvent({ kind: 'tool', title: `Generated SKU ${res.sku}` });
            return { ok: true, ...res };
          }

          case 'draft_sales_invoice': {
            const bridge = pageBridgeRef.current;
            if (!bridge || bridge.routeKey !== 'billing' || !bridge.runAction) {
              pendingNavigationTargetRef.current = {
                routeKey: 'billing',
                startedAt: Date.now(),
              };
              pendingRouteActionsRef.current.push({
                routeKey: 'billing',
                type: 'action',
                args: { action: 'draft_invoice_items', ...args },
              });
              router.push('/admin/billing');
              appendEvent({
                kind: 'tool',
                title: 'Opening Counter Billing & Drafting Invoice',
              });
              return {
                ok: true,
                queued: true,
                summary:
                  'Navigated to /admin/billing and queued the dictated invoice draft. Call get_current_admin_context next to inspect any missing products or stock issues.',
              };
            }
            const res = await bridge.runAction('draft_invoice_items', args);
            appendEvent({
              kind: 'tool',
              title: 'Drafted Counter Invoice',
              detail: res.summary,
            });
            return res;
          }

          case 'submit_product_form': {
            if (!productFormBridgeRef.current) {
              return { ok: false, error: 'No active ProductForm mounted on this page.' };
            }
            const res = productFormBridgeRef.current.submitForm();
            appendEvent({ kind: 'tool', title: 'Triggered Product Form Submit', detail: res.message });
            return { ok: res.submitted, ...res };
          }

          default:
            return { ok: false, error: `Unknown client tool ${fnName}` };
        }
      }

      // 3. Server API tools (admin + Zod verified)
      const execRes = await fetch('/api/admin/harness/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolName: fnName, args }),
      });
      const payload = (await execRes.json().catch(() => ({}))) as Record<string, unknown>;

      if (execRes.status === 403 && payload.blocked) {
        appendEvent({
          kind: 'blocked',
          title: `Blocked Sensitive Command: ${fnName}`,
          detail: String(payload.error || 'Blocked by server policy'),
          fallbackRoute:
            typeof payload.fallbackAdminRoute === 'string'
              ? payload.fallbackAdminRoute
              : '/admin/products',
        });
        return payload;
      }

      if (!execRes.ok) {
        appendEvent({
          kind: 'error',
          title: `Tool Failed: ${fnName}`,
          detail: String(payload.error || `HTTP ${execRes.status}`),
        });
        return { ok: false, error: payload.error || `HTTP ${execRes.status}` };
      }

      const resPayload =
        payload.result && typeof payload.result === 'object'
          ? (payload.result as Record<string, unknown>)
          : null;

      if (fnName === 'create_category' && resPayload) {
        const createdCat = resPayload.category as { id?: string; name?: string } | null | undefined;
        if (createdCat?.id && createdCat?.name && productFormBridgeRef.current?.syncCategoryOption) {
          productFormBridgeRef.current.syncCategoryOption(
            { id: createdCat.id, name: createdCat.name },
            true
          );
        }
        router.refresh();
        appendEvent({
          kind: 'tool',
          title: resPayload.alreadyExisted
            ? `Selected Existing Category: ${String(resPayload.name || '')}`
            : `Created & Selected Category: ${String(resPayload.name || '')}`,
        });
        return payload;
      }

      if (fnName === 'create_product' && resPayload) {
        const bridge = pageBridgeRef.current;
        if (bridge?.routeKey === 'billing' && bridge.runAction && resPayload.productId) {
          await bridge.runAction('sync_new_product', {
            product: {
              id: resPayload.productId,
              title: args.title,
              price: args.price,
              mrp: args.mrp ?? args.price,
              stock: args.stock,
              category_id: resPayload.categoryId || args.category_id || '',
              sku: args.sku,
              brand: args.brand,
            },
          });
        }
        router.refresh();
      } else if (
        fnName === 'update_category' ||
        fnName === 'adjust_product_stock' ||
        fnName === 'update_order_tracking'
      ) {
        router.refresh();
      }

      if (fnName === 'search_product_web_images' && resPayload) {
        const rawCandidates = Array.isArray(resPayload.candidates)
          ? (resPayload.candidates as HarnessWebImageCandidate[])
          : [];
        const providerBadge =
          typeof resPayload.providerUsed === 'string' && resPayload.providerUsed
            ? ` via ${resPayload.providerUsed}`
            : '';
        appendEvent({
          kind: 'tool',
          title: `Web Image Search (${rawCandidates.length} found${providerBadge})`,
          detail:
            typeof resPayload.visionSummary === 'string'
              ? resPayload.visionSummary
              : `Query: "${String(resPayload.queryUsed || '')}"`,
          imageCandidates: rawCandidates,
          imageTargetProductId:
            typeof resPayload.productId === 'string' ? resPayload.productId : null,
          imageTargetProductTitle:
            typeof resPayload.productTitle === 'string' ? resPayload.productTitle : undefined,
        });

        // Strip large previewDataUrl thumbnails before sending toolResponse back to Live WebSocket
        return {
          ...payload,
          result: {
            ...resPayload,
            candidates: rawCandidates.map(({ previewDataUrl, ...rest }) => ({
              ...rest,
              hasThumbnailPreview: Boolean(previewDataUrl),
            })),
          },
        };
      }

      appendEvent({
        kind: 'tool',
        title: `Executed ${policy.label}`,
        detail: typeof payload.result === 'object' ? 'Completed cleanly' : String(payload.result || ''),
      });
      return payload;
    },
    [appendEvent, router]
  );

  const handleServerMessage = useCallback(
    async (ws: WebSocket, rawData: string | Blob) => {
      let txt = '';
      try {
        txt = typeof rawData === 'string' ? rawData : await rawData.text();
      } catch {
        return;
      }

      let msg: Record<string, any>;
      try {
        msg = JSON.parse(txt);
      } catch {
        return;
      }

      if (msg.setupComplete) {
        setupCompleteRef.current = true;
        setStatus('live');
        appendEvent({
          kind: 'system',
          title: `Connected to ${liveModel}`,
          detail: 'Ready for voice or text commands.',
        });
        if (pendingInitialTextRef.current && ws.readyState === WebSocket.OPEN) {
          const textToSend = pendingInitialTextRef.current;
          pendingInitialTextRef.current = null;
          ws.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: 'user', parts: [{ text: textToSend }] }],
                turnComplete: true,
              },
            })
          );
        }
        return;
      }

      if (msg.serverContent) {
        const sc = msg.serverContent;
        if (sc.interrupted) {
          audioBridgeRef.current?.clearPlaybackQueue();
          closeOpenStreams();
        }
        if (sc.inputTranscription?.text) {
          appendStreamingEvent('user', 'You (Voice)', String(sc.inputTranscription.text));
        }
        if (sc.outputTranscription?.text) {
          appendStreamingEvent('assistant', 'Gemini 4 Live', String(sc.outputTranscription.text));
        }
        const parts = sc.modelTurn?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (part?.inlineData?.mimeType?.startsWith('audio/pcm') && part.inlineData.data) {
              audioBridgeRef.current?.enqueueOutputPcm24k(String(part.inlineData.data));
            }
            if (typeof part?.text === 'string' && part.text.trim()) {
              appendStreamingEvent('assistant', 'Gemini 4 Live', part.text);
            }
          }
        }
        if (sc.turnComplete) {
          closeOpenStreams();
        }
      }

      if (msg.toolCall?.functionCalls && Array.isArray(msg.toolCall.functionCalls)) {
        closeOpenStreams();
        const responses: Array<Record<string, unknown>> = [];
        for (const fc of msg.toolCall.functionCalls) {
          const fnName = String(fc?.name || '');
          const fnArgs = fc?.args && typeof fc.args === 'object' ? fc.args : {};
          const outcome = await executeSingleToolCall(fnName, fnArgs);
          responses.push({
            id: fc.id,
            name: fnName,
            response: { result: outcome },
          });
        }
        if (ws.readyState === WebSocket.OPEN && responses.length > 0) {
          ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
        }
      }
    },
    [appendEvent, appendStreamingEvent, closeOpenStreams, executeSingleToolCall, liveModel]
  );

  const startSession = useCallback(
    async (options?: { enableMic?: boolean; initialContextText?: string }) => {
      if (status === 'connecting' || status === 'live') {
        if (options?.enableMic && !micActive && audioBridgeRef.current && wsRef.current) {
          await audioBridgeRef.current.startMicrophone((b64, level) => {
            setMicLevel(level);
            if (wsRef.current) sendRealtimeAudioChunk(wsRef.current, b64);
          });
          setMicActive(true);
        }
        if (options?.initialContextText && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: 'user', parts: [{ text: options.initialContextText }] }],
                turnComplete: true,
              },
            })
          );
        }
        return;
      }

      setStatus('connecting');
      setErrorMessage(null);
      setDrawerOpen(true);
      setupCompleteRef.current = false;
      pendingInitialTextRef.current = options?.initialContextText || null;

      const bridge = new GeminiLiveAudioBridge();
      bridge.setSpeakerMuted(speakerMuted);
      audioBridgeRef.current = bridge;

      // Capture mic permission immediately inside user click before async token/WS waits
      let micReady = false;
      if (options?.enableMic) {
        try {
          await bridge.prepareMicrophoneStream();
          micReady = true;
        } catch (micErr) {
          const msg =
            micErr instanceof Error ? micErr.message : 'Microphone access denied.';
          appendEvent({
            kind: 'error',
            title: 'Microphone Unavailable',
            detail: `${msg} You can still type commands below.`,
          });
        }
      }

      try {
        const tokenRes = await fetch('/api/admin/harness/live-token', { method: 'POST' });
        const tokenData = (await tokenRes.json().catch(() => ({}))) as {
          wsUrl?: string;
          model?: string;
          liveModel?: string;
          error?: string;
        };
        if (!tokenRes.ok || !tokenData.wsUrl || !tokenData.model) {
          throw new Error(tokenData.error || 'Failed to start Gemini 4 Live session.');
        }

        if (tokenData.liveModel) setLiveModel(tokenData.liveModel);

        const ws = new WebSocket(tokenData.wsUrl);
        wsRef.current = ws;

        ws.onopen = async () => {
          ws.send(JSON.stringify({ setup: { model: tokenData.model } }));

          if (micReady) {
            try {
              await bridge.startMicrophone((b64, level) => {
                setMicLevel(level);
                sendRealtimeAudioChunk(ws, b64);
              });
              setMicActive(true);
            } catch (micErr) {
              const msg =
                micErr instanceof Error ? micErr.message : 'Microphone start failed.';
              appendEvent({
                kind: 'error',
                title: 'Microphone Unavailable',
                detail: `${msg} You can still type commands below.`,
              });
            }
          }
        };

        ws.onmessage = (ev) => {
          void handleServerMessage(ws, ev.data);
        };

        ws.onerror = () => {
          setErrorMessage('WebSocket connection to Gemini 4 Live encountered an error.');
          setStatus('error');
        };

        ws.onclose = (ev) => {
          setupCompleteRef.current = false;
          audioBridgeRef.current?.stopMicrophone();
          setMicLevel(0);
          setMicActive(false);
          if (ev.code !== 1000 && ev.reason) {
            setErrorMessage(`Session closed (${ev.code}): ${ev.reason}`);
            setStatus('error');
          } else {
            setStatus('idle');
          }
        };
      } catch (err) {
        bridge.dispose();
        audioBridgeRef.current = null;
        const msg = err instanceof Error ? err.message : 'Unable to start Gemini 4 Live.';
        setErrorMessage(msg);
        setStatus('error');
        showToast(msg, { type: 'error' });
      }
    },
    [
      appendEvent,
      handleServerMessage,
      micActive,
      sendRealtimeAudioChunk,
      showToast,
      speakerMuted,
      status,
    ]
  );

  const toggleMic = useCallback(async () => {
    if (status !== 'live' && status !== 'connecting') {
      await startSession({ enableMic: true });
      return;
    }
    const bridge = audioBridgeRef.current;
    const ws = wsRef.current;
    if (!bridge || !ws) return;

    if (micActive) {
      bridge.stopMicrophone();
      sendRealtimeAudioEnd(ws);
      setMicLevel(0);
      setMicActive(false);
    } else {
      try {
        await bridge.startMicrophone((b64, level) => {
          setMicLevel(level);
          sendRealtimeAudioChunk(ws, b64);
        });
        setMicActive(true);
      } catch (micErr) {
        const msg = micErr instanceof Error ? micErr.message : 'Microphone access denied.';
        appendEvent({
          kind: 'error',
          title: 'Microphone Unavailable',
          detail: msg,
        });
        showToast(msg, { type: 'error' });
      }
    }
  }, [
    appendEvent,
    micActive,
    sendRealtimeAudioChunk,
    sendRealtimeAudioEnd,
    showToast,
    startSession,
    status,
  ]);

  const toggleSpeakerMute = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      audioBridgeRef.current?.setSpeakerMuted(next);
      return next;
    });
  }, []);

  const sendTextCommand = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        await startSession({ enableMic: false, initialContextText: text });
        appendEvent({ kind: 'user', title: 'You (Text)', detail: text });
        return;
      }

      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text }] }],
            turnComplete: true,
          },
        })
      );
      appendEvent({ kind: 'user', title: 'You (Text)', detail: text });
    },
    [appendEvent, startSession]
  );

  const attachWebCandidateImage = useCallback(
    async (params: {
      imageUrl: string;
      sourcePageUrl?: string;
      productId?: string | null;
    }): Promise<{ success: boolean; publicUrl?: string; attachedTo?: string; error?: string }> => {
      try {
        const formAdd = productFormBridgeRef.current?.addImageUrl;
        const targetProdId = params.productId?.trim() || undefined;
        const res = await fetch('/api/admin/products/attach-web-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageUrl: params.imageUrl,
            sourcePageUrl: params.sourcePageUrl,
            productId: targetProdId,
            mode: 'append',
          }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          publicUrl?: string;
          error?: string;
        };
        if (!res.ok || !payload.publicUrl) {
          const msg = payload.error || `Failed to attach image (${res.status})`;
          showToast(msg, { type: 'error' });
          return { success: false, error: msg };
        }

        let attachedTo = targetProdId ? 'Product record' : 'Storage bucket';
        if (formAdd) {
          const addedRes = formAdd(payload.publicUrl);
          if (addedRes.added) {
            attachedTo = targetProdId ? 'Product record & Form' : 'ProductForm draft';
          }
        }
        appendEvent({
          kind: 'tool',
          title: 'Web Image Attached',
          detail: `Verified & saved safely (${attachedTo}).`,
        });
        return { success: true, publicUrl: payload.publicUrl, attachedTo };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to attach web image.';
        showToast(msg, { type: 'error' });
        return { success: false, error: msg };
      }
    },
    [appendEvent, showToast]
  );

  const clearEvents = useCallback(() => setEvents([]), []);

  const registerWorkspaceBridge = useCallback((bridge: ProductWorkspaceBridge | null) => {
    workspaceBridgeRef.current = bridge;
  }, []);

  const registerProductFormBridge = useCallback((bridge: ProductFormBridge | null) => {
    productFormBridgeRef.current = bridge;
  }, []);

  const registerAdminPageBridge = useCallback(
    (bridge: AdminPageBridge | null) => {
      pageBridgeRef.current = bridge;
      setRegisteredPageTitle(bridge?.pageTitle || null);

      if (!bridge) return;
      if (pendingNavigationTargetRef.current?.routeKey === bridge.routeKey) {
        pendingNavigationTargetRef.current = null;
      }

      const queued = pendingRouteActionsRef.current.filter(
        (item) => item.routeKey === bridge.routeKey
      );
      if (queued.length === 0) return;
      pendingRouteActionsRef.current = pendingRouteActionsRef.current.filter(
        (item) => item.routeKey !== bridge.routeKey
      );

      for (const item of queued) {
        if (item.type === 'filter' && bridge.applyFilters) {
          const res = bridge.applyFilters(item.args);
          appendEvent({
            kind: 'tool',
            title: `Filtered ${bridge.pageTitle}`,
            detail: res.summary,
          });
        } else if (item.type === 'action' && bridge.runAction) {
          const action = String(item.args.action || '').trim();
          void Promise.resolve(bridge.runAction(action, item.args)).then((res) => {
            appendEvent({
              kind: res.ok ? 'tool' : 'error',
              title: `${bridge.pageTitle}: ${action}`,
              detail: res.summary,
            });
          });
        }
      }
    },
    [appendEvent]
  );

  return (
    <AdminHarnessContext.Provider
      value={{
        status,
        micActive,
        micLevel,
        speakerMuted,
        liveModel,
        currentPageLabel,
        configured,
        errorMessage,
        events,
        drawerOpen,
        setDrawerOpen,
        startSession,
        stopSession,
        toggleMic,
        toggleSpeakerMute,
        sendTextCommand,
        attachWebCandidateImage,
        clearEvents,
        registerWorkspaceBridge,
        registerProductFormBridge,
        registerAdminPageBridge,
      }}
    >
      {children}
    </AdminHarnessContext.Provider>
  );
}
