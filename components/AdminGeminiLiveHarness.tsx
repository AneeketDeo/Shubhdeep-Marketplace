'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAdminHarness } from '@/components/AdminHarnessProvider';
import {
  HARNESS_ALLOWED_COMMANDS,
  HARNESS_SENSITIVE_BLOCKED_COMMANDS,
} from '@/lib/utils/geminiLiveHarness';

export function AdminGeminiLiveHarness() {
  const harness = useAdminHarness();
  const [tab, setTab] = useState<'session' | 'policy'>('session');
  const [inputText, setInputText] = useState('');
  const [attachingUrl, setAttachingUrl] = useState<string | null>(null);
  const [attachedUrls, setAttachedUrls] = useState<Record<string, boolean>>({});
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const eventCount = harness?.events.length ?? 0;
  const lastEventDetailLen = harness?.events[eventCount - 1]?.detail?.length ?? 0;
  const isDrawerOpen = Boolean(harness?.drawerOpen);

  useEffect(() => {
    if (!isDrawerOpen || tab !== 'session') return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [eventCount, lastEventDetailLen, tab, isDrawerOpen]);

  if (!harness) return null;

  const {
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
  } = harness;

  const handleAttachCandidate = async (
    imageUrl: string,
    sourcePageUrl: string,
    productId?: string | null
  ) => {
    setAttachingUrl(imageUrl);
    try {
      const res = await attachWebCandidateImage({ imageUrl, sourcePageUrl, productId });
      if (res.success) {
        setAttachedUrls((prev) => ({ ...prev, [imageUrl]: true }));
      }
    } finally {
      setAttachingUrl(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = inputText.trim();
    if (!val) return;
    setInputText('');
    await sendTextCommand(val);
  };

  if (!drawerOpen) {
    return (
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        title="AI Assistant"
        aria-label="AI Assistant"
        className="fixed bottom-4 right-4 z-[60] relative h-12 w-12 rounded-full shadow-lg border border-indigo-400/40 bg-gradient-to-br from-indigo-700 via-violet-700 to-indigo-900 text-white flex items-center justify-center hover:scale-105 active:scale-95 transition"
      >
        <Sparkles className="h-5 w-5 text-amber-300" />
        {status === 'live' && (
          <span className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-indigo-900 animate-pulse" />
        )}
      </button>
    );
  }

  return (
    <aside
      aria-label="AI Assistant"
      className="fixed bottom-3 right-3 z-[60] w-[calc(100vw-1.5rem)] sm:w-[420px] max-h-[min(78vh,calc(100vh-5.5rem))] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles className="h-4 w-4 text-amber-300" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold truncate">{currentPageLabel}</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  status === 'live'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : status === 'connecting'
                      ? 'bg-amber-500/20 text-amber-200'
                      : status === 'error'
                        ? 'bg-red-500/20 text-red-200'
                        : 'bg-slate-700 text-slate-300'
                }`}
              >
                {status === 'live'
                  ? 'LIVE'
                  : status === 'connecting'
                    ? 'CONNECTING'
                    : status === 'error'
                      ? 'ERROR'
                      : 'IDLE'}
              </span>
            </div>
            <p className="text-[10px] text-slate-400 truncate">{liveModel}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          title="Minimize AI Assistant"
          aria-label="Minimize AI Assistant"
          className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Tabs + Live Audio Controls */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab('session')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition ${
              tab === 'session'
                ? 'bg-indigo-900 text-white'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            Copilot
          </button>
          <button
            type="button"
            onClick={() => setTab('policy')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition inline-flex items-center gap-1 ${
              tab === 'policy'
                ? 'bg-indigo-900 text-white'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Policy
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {status === 'live' || status === 'connecting' ? (
            <button
              type="button"
              onClick={stopSession}
              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 inline-flex items-center gap-1"
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startSession({ enableMic: true })}
              disabled={configured === false}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:bg-slate-400 inline-flex items-center gap-1"
            >
              <Mic className="h-3.5 w-3.5" />
              Start Voice
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleMic()}
            title={micActive ? 'Mute Mic' : 'Unmute Mic'}
            aria-label={micActive ? 'Mute Mic' : 'Unmute Mic'}
            className={`p-1.5 rounded-lg border text-xs transition inline-flex items-center gap-1 ${
              micActive
                ? 'bg-red-50 border-red-300 text-red-700'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200'
            }`}
          >
            {micActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            {micActive && (
              <span
                aria-hidden="true"
                className="w-6 h-1.5 rounded-full bg-red-200 overflow-hidden inline-block"
              >
                <span
                  className="block h-full bg-red-600 transition-all duration-75"
                  style={{ width: `${Math.max(12, Math.round(micLevel * 100))}%` }}
                />
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleSpeakerMute}
            title={speakerMuted ? 'Unmute Audio' : 'Mute Audio'}
            aria-label={speakerMuted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-1.5 rounded-lg border bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200"
          >
            {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Body */}
      {tab === 'policy' ? (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <h3 className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              Non-Sensitive Commands Allowed ({HARNESS_ALLOWED_COMMANDS.length})
            </h3>
            <ul className="space-y-1">
              {HARNESS_ALLOWED_COMMANDS.map((cmd) => (
                <li
                  key={cmd.name}
                  className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>{cmd.label}</span>
                    <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                      {cmd.name}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    {cmd.reason}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5">
            <h3 className="font-bold text-red-800 dark:text-red-300 flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4" />
              Sensitive Commands Hard-Blocked ({HARNESS_SENSITIVE_BLOCKED_COMMANDS.length})
            </h3>
            <ul className="space-y-1">
              {HARNESS_SENSITIVE_BLOCKED_COMMANDS.map((cmd) => (
                <li
                  key={cmd.name}
                  className="p-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>{cmd.label}</span>
                    <span className="font-mono text-[10px] text-red-700 dark:text-red-300">
                      {cmd.name}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    {cmd.reason}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs min-h-[220px]">
            {configured === false && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                Gemini Live API key is not configured on the server. Configure it in server environment variables to start Live sessions.
              </div>
            )}

            {errorMessage && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800">
                {errorMessage}
              </div>
            )}

            {events.length === 0 ? (
              <div className="text-slate-500 dark:text-slate-400 text-center py-6 space-y-2">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  Control your Admin Panel with Gemini 4 Live
                </p>
                <p className="text-[11px]">
                  Active screen: <strong>{currentPageLabel}</strong>. Try: &ldquo;Filter low stock
                  items&rdquo;, &ldquo;Add Classmate 172 page notebook MRP 60&rdquo;, &ldquo;Show
                  pending orders&rdquo;, or &ldquo;Find web images for this product&rdquo;.
                </p>
              </div>
            ) : (
              events.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-2.5 rounded-xl border ${
                    ev.kind === 'blocked'
                      ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
                      : ev.kind === 'error'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : ev.kind === 'tool'
                          ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800'
                          : ev.kind === 'user'
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                            : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-bold opacity-80">
                    <span>{ev.title}</span>
                    <span>{ev.timestamp}</span>
                  </div>
                  {ev.detail && <p className="mt-1 text-xs break-words">{ev.detail}</p>}
                  {ev.imageCandidates && ev.imageCandidates.length > 0 && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {ev.imageCandidates.map((cand) => {
                        const isAttaching = attachingUrl === cand.imageUrl;
                        const isAttached = Boolean(attachedUrls[cand.imageUrl]);
                        return (
                          <div
                            key={cand.imageUrl}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 flex flex-col gap-1"
                          >
                            <div className="relative aspect-square w-full rounded-lg bg-white border border-slate-100 overflow-hidden flex items-center justify-center">
                              {cand.previewDataUrl ? (
                                <img
                                  src={cand.previewDataUrl}
                                  alt={cand.title || 'Candidate product photo'}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <span className="text-[10px] text-slate-400 px-1 text-center">
                                  No preview
                                </span>
                              )}
                              <span
                                className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                  cand.verificationStatus === 'verified'
                                    ? 'bg-emerald-700 text-white'
                                    : 'bg-amber-600 text-white'
                                }`}
                              >
                                {cand.verificationStatus === 'verified' ? 'Verified' : 'Unverified'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-slate-600 dark:text-slate-300">
                              <span className="truncate font-medium">{cand.domain}</span>
                              <a
                                href={cand.sourcePageUrl || cand.imageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open source ${cand.domain}`}
                                className="shrink-0 text-indigo-600 dark:text-indigo-300 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                            <button
                              type="button"
                              disabled={isAttaching || isAttached}
                              onClick={() =>
                                void handleAttachCandidate(
                                  cand.imageUrl,
                                  cand.sourcePageUrl,
                                  ev.imageTargetProductId
                                )
                              }
                              className="w-full py-1 px-2 rounded-lg text-[10px] font-semibold inline-flex items-center justify-center gap-1 bg-indigo-900 text-white hover:bg-indigo-800 disabled:bg-emerald-700 disabled:opacity-90 transition"
                            >
                              {isAttaching ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Adding...
                                </>
                              ) : isAttached ? (
                                <>
                                  <CheckCircle2 className="h-3 w-3" />
                                  Added
                                </>
                              ) : (
                                <>
                                  <ImagePlus className="h-3 w-3" />
                                  Add Image
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {ev.fallbackRoute && (
                    <Link
                      href={ev.fallbackRoute}
                      className="mt-1.5 inline-block text-[11px] font-semibold underline text-indigo-700 dark:text-indigo-300"
                    >
                      Open {ev.fallbackRoute} manually &rarr;
                    </Link>
                  )}
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-2.5 border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Ask or dictate a command..."
              className="flex-1 px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || status === 'connecting'}
              aria-label="Send command"
              className="p-2 rounded-xl bg-indigo-900 text-white hover:bg-indigo-800 disabled:bg-slate-400 transition"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
            {events.length > 0 && (
              <button
                type="button"
                onClick={clearEvents}
                className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-1"
              >
                Clear
              </button>
            )}
          </form>
        </>
      )}
    </aside>
  );
}
