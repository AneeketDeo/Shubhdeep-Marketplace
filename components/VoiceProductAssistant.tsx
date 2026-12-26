'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Sparkles,
  Volume2,
  VolumeX,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ImagePlus,
  Bot,
} from 'lucide-react';
import { Category } from '@/lib/types/database';
import { ExtractedProductFields } from '@/lib/utils/voiceProductAi';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';

type VoiceProductAssistantProps = {
  categories: Category[];
  onApplyFields: (fields: ExtractedProductFields) => void;
};

type ProviderPreference = 'auto' | 'groq' | 'gemini';

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: any) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function VoiceProductAssistant({
  categories,
  onApplyFields,
}: VoiceProductAssistantProps) {
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();

  const [configured, setConfigured] = useState<boolean | null>(null);
  const [providers, setProviders] = useState({ groq: false, gemini: false });
  const [providerPref, setProviderPref] = useState<ProviderPreference>('auto');

  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speakReply, setSpeakReply] = useState(true);
  const [transcript, setTranscript] = useState('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const latestTranscriptRef = useRef('');

  useEffect(() => {
    latestTranscriptRef.current = transcript;
  }, [transcript]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/products/voice-extract')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setConfigured(Boolean(data.configured));
        if (data.providers) {
          setProviders({
            groq: Boolean(data.providers.groq),
            gemini: Boolean(data.providers.gemini),
          });
        }
      })
      .catch(() => {
        if (active) setConfigured(false);
      });

    return () => {
      active = false;
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {}
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const speakConfirmation = (text: string) => {
    if (!speakReply || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-IN';
      utterance.rate = 1.02;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis failures on restricted browsers
    }
  };

  const runExtraction = async (audioBlob?: Blob, customTranscript?: string) => {
    const cleanTranscript = (customTranscript ?? latestTranscriptRef.current).trim();
    if (!audioBlob && cleanTranscript.length < 3) {
      setStatusMessage({
        type: 'error',
        text: 'Please speak or type your product details first.',
      });
      return;
    }

    setProcessing(true);
    setStatusMessage({
      type: 'info',
      text: 'Listening processed. Extracting product fields with AI...',
    });

    try {
      const formData = new FormData();
      if (audioBlob && audioBlob.size > 0) {
        const uploadName =
          audioBlob instanceof File && audioBlob.name ? audioBlob.name : 'dictation.webm';
        formData.append('audio', audioBlob, uploadName);
      }
      if (cleanTranscript) {
        formData.append('transcript', cleanTranscript);
      }
      formData.append('provider', providerPref);
      formData.append(
        'categories',
        JSON.stringify(categories.map((c) => ({ id: c.id, name: c.name })))
      );

      const res = await fetch('/api/admin/products/voice-extract', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.ok || !data.product) {
        const errMsg = data.error || 'Unable to extract product details';
        setStatusMessage({ type: 'error', text: errMsg });
        showToast(errMsg, { type: 'error' });
        return;
      }

      if (data.transcript && !cleanTranscript) {
        setTranscript(data.transcript);
      } else if (data.transcript) {
        setTranscript(data.transcript);
      }

      onApplyFields(data.product as ExtractedProductFields);

      const replyText =
        data.product.assistantReply ||
        'Product fields filled. Please upload product image(s) manually.';
      const providerBadge =
        data.providerUsed === 'local-fallback'
          ? 'Local Fallback'
          : String(data.providerUsed || 'AI').toUpperCase();
      setStatusMessage({
        type: 'success',
        text: data.fallbackNotice
          ? `${data.fallbackNotice} ${replyText}`
          : `${replyText} (${providerBadge})`,
      });
      showToast('AI filled product details! Add images to publish.', {
        type: 'success',
      });
      speakConfirmation(replyText);
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Network error contacting the Voice AI service.',
      });
      showToast('Voice AI extraction failed', { type: 'error' });
    } finally {
      setProcessing(false);
    }
  };

  const startListening = async () => {
    setStatusMessage(null);
    audioChunksRef.current = [];

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      const msg =
        'Microphone access requires a secure HTTPS connection (or localhost). Please open this page over HTTPS.';
      setStatusMessage({ type: 'error', text: msg });
      showToast(msg, { type: 'error' });
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const msg =
        'Your browser does not support microphone capture. You can still type dictation below.';
      setStatusMessage({ type: 'error', text: msg });
      showToast(msg, { type: 'error' });
      return;
    }

    // Request microphone permission FIRST directly inside the user click handler
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      let msg =
        'Microphone access was denied or unavailable. Please allow microphone permission in your browser site settings and try again.';
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        msg = 'No microphone device was found on your computer.';
      } else if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        msg =
          'Microphone permission is blocked. Click the lock/tune icon in your browser address bar, set Microphone to Allow, and retry.';
      } else if (err instanceof Error && err.message) {
        msg = `Microphone error: ${err.message}`;
      }
      setStatusMessage({ type: 'error', text: msg });
      showToast(msg, { type: 'error' });
      return;
    }

    try {
      mediaStreamRef.current = stream;
      const preferredMimeTypes = [
        'audio/ogg;codecs=opus',
        'audio/mp4',
        'audio/webm;codecs=opus',
        'audio/webm',
      ];
      const mimeType =
        typeof MediaRecorder !== 'undefined'
          ? preferredMimeTypes.find((t) => MediaRecorder.isTypeSupported(t))
          : undefined;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          audioChunksRef.current.push(evt.data);
        }
      };

      recorder.onstop = () => {
        const resolvedMime = (recorder.mimeType || mimeType || 'audio/webm')
          .split(';')[0]
          .trim();
        const ext = resolvedMime.includes('ogg')
          ? 'ogg'
          : resolvedMime.includes('mp4')
            ? 'm4a'
            : 'webm';
        const blob =
          audioChunksRef.current.length > 0
            ? new Blob(audioChunksRef.current, { type: resolvedMime })
            : undefined;
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        void runExtraction(blob ? new File([blob], `dictation.${ext}`, { type: resolvedMime }) : undefined);
      };

      recorder.start(250);
      setListening(true);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      const msg =
        err instanceof Error
          ? `Unable to start audio recorder: ${err.message}`
          : 'Unable to start audio recorder.';
      setStatusMessage({ type: 'error', text: msg });
      showToast(msg, { type: 'error' });
      return;
    }

    // Start live Web Speech API captions alongside MediaRecorder if available
    const SpeechCtor =
      typeof window !== 'undefined'
        ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
        : null;

    if (SpeechCtor) {
      try {
        const rec: SpeechRecognitionLike = new SpeechCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-IN';
        const basePrefix = latestTranscriptRef.current
          ? `${latestTranscriptRef.current.trim()} `
          : '';
        rec.onresult = (event: any) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0]?.transcript || '';
          }
          setTranscript(`${basePrefix}${combined}`.trim());
        };
        rec.onerror = () => {};
        rec.start();
        speechRecRef.current = rec;
      } catch {
        // Live caption preview is optional; MediaRecorder audio still works cleanly
      }
    }
  };

  const stopListeningAndExtract = () => {
    setListening(false);
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {}
      speechRecRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      void runExtraction(undefined);
    }
  };

  return (
    <div className="max-w-2xl mb-6 bg-indigo-50/70 border border-indigo-200 rounded-2xl p-5 shadow-sm space-y-4 text-gray-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-900 text-white flex-shrink-0">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-indigo-950">
                AI Voice Product Assistant
              </h2>
              {configured === true && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  AI Ready ({[providers.groq && 'Groq', providers.gemini && 'Gemini'].filter(Boolean).join(' + ')})
                </span>
              )}
              {configured === false && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                  AI Key Needed in Server .env
                </span>
              )}
            </div>
            <p className="text-xs text-gray-700 mt-0.5">
              Speak naturally about product title, description, selling price, MRP, stock, and
              category. Only product images need to be uploaded manually below.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSpeakReply((v) => !v)}
          title={speakReply ? 'Mute spoken replies' : 'Enable spoken replies'}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-medium text-indigo-900 hover:bg-indigo-100"
        >
          {speakReply ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          <span>{speakReply ? 'Voice Reply On' : 'Muted'}</span>
        </button>
      </div>

      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-3">
        {harness && (
          <button
            type="button"
            onClick={() =>
              void harness.startSession({
                enableMic: true,
                initialContextText: `I am on Add Product. Available categories: ${categories
                  .slice(0, 12)
                  .map((c) => c.name)
                  .join(', ')}. Listen as I describe products and call fill_product_form_fields live.`,
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition shadow-sm"
          >
            <Bot className="h-4 w-4" />
            <span>
              {harness.status === 'live'
                ? 'Gemini 4 Live Connected'
                : 'Start Gemini 4 Live Upload'}
            </span>
          </button>
        )}

        {!listening ? (
          <button
            type="button"
            disabled={processing}
            onClick={startListening}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-900 text-white text-sm font-semibold hover:bg-indigo-800 disabled:bg-gray-400 transition shadow-sm"
          >
            <Mic className="h-4 w-4" />
            <span>Start Voice Dictation</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopListeningAndExtract}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition shadow-sm animate-pulse"
          >
            <Square className="h-4 w-4 fill-current" />
            <span>Stop Listening &amp; Fill Form</span>
          </button>
        )}

        <select
          aria-label="AI Provider"
          value={providerPref}
          onChange={(e) => setProviderPref(e.target.value as ProviderPreference)}
          className="px-3 py-2 border border-indigo-200 rounded-xl bg-white text-xs font-semibold text-gray-800"
        >
          <option value="auto">Auto AI Provider</option>
          <option value="groq">Groq (Whisper + Llama)</option>
          <option value="gemini">Google Gemini</option>
        </select>

        <span className="inline-flex items-center gap-1 text-xs text-gray-600 ml-auto">
          <ImagePlus className="h-3.5 w-3.5 text-indigo-700" />
          Images added manually below
        </span>
      </div>

      {/* Dictation transcript + text fallback */}
      <div className="space-y-2">
        <textarea
          rows={2}
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder='Dictation appears here, or type e.g. "Classmate A4 spiral notebook 300 pages ruled paper, selling price 120 rupees, MRP 150, stock 35, category Notebooks"'
          className="w-full px-3.5 py-2 border border-indigo-200 rounded-xl bg-white text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={processing || listening || transcript.trim().length < 3}
            onClick={() => runExtraction(undefined, transcript)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-indigo-300 bg-white text-indigo-900 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50"
          >
            {processing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{processing ? 'Extracting...' : 'Extract & Fill Fields'}</span>
          </button>

          {transcript && !listening && (
            <button
              type="button"
              onClick={() => {
                setTranscript('');
                setStatusMessage(null);
              }}
              className="text-xs text-gray-600 hover:text-gray-900 hover:underline"
            >
              Clear Dictation
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : statusMessage.type === 'error'
                ? 'bg-red-50 border border-red-200 text-red-800'
                : 'bg-white border border-indigo-200 text-indigo-900'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />
          ) : statusMessage.type === 'error' ? (
            <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5" />
          ) : (
            <Loader2 className="h-4 w-4 text-indigo-700 animate-spin flex-shrink-0 mt-0.5" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}
    </div>
  );
}
