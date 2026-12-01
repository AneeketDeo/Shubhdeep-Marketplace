import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { getCategories } from '@/lib/actions/products';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import {
  SimpleCategory,
  extractProductLocallyFromTranscript,
  extractWithGemini,
  extractWithGroqLlm,
  formatCleanAiError,
  isConfiguredApiKey,
  transcribeWithGroqWhisper,
} from '@/lib/utils/voiceProductAi';

function getAiKeyStatus() {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  return {
    groqKey,
    geminiKey,
    groqConfigured: isConfiguredApiKey(groqKey),
    geminiConfigured: isConfiguredApiKey(geminiKey),
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const status = getAiKeyStatus();
  return NextResponse.json({
    configured: status.groqConfigured || status.geminiConfigured,
    providers: {
      groq: status.groqConfigured,
      gemini: status.geminiConfigured,
    },
  });
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const requestId = createRequestId();

  try {
    const user = await getCurrentUser();
    if (!user || !(await isAdminEmail(user.email))) {
      await logAppEvent({
        level: 'warn',
        category: 'voice_ai',
        event: 'voice_extract.unauthorized',
        message: 'Unauthorized access attempt on voice-extract endpoint',
        requestId,
      });
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { groqKey, geminiKey, groqConfigured, geminiConfigured } = getAiKeyStatus();

    const contentType = req.headers.get('content-type') || '';
    let transcript = '';
    let preferredProvider = 'auto';
    let audioFile: Blob | null = null;
    let audioFileName = 'dictation.webm';
    let audioMimeType = 'audio/webm';
    let categories: SimpleCategory[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const rawAudio = formData.get('audio');
      if (rawAudio instanceof Blob && rawAudio.size > 0) {
        audioFile = rawAudio;
        audioMimeType = (rawAudio.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
        if (rawAudio instanceof File && rawAudio.name) {
          audioFileName = rawAudio.name;
        }
      }
      transcript = String(formData.get('transcript') || '').trim();
      preferredProvider = String(formData.get('provider') || 'auto').toLowerCase();
      const rawCategories = String(formData.get('categories') || '').trim();
      if (rawCategories) {
        try {
          const parsed = JSON.parse(rawCategories);
          if (Array.isArray(parsed)) {
            categories = parsed;
          }
        } catch {
          // Fall back to DB categories below
        }
      }
    } else {
      const body = await req.json();
      transcript = String(body?.transcript || '').trim();
      preferredProvider = String(body?.provider || 'auto').toLowerCase();
      if (Array.isArray(body?.categories)) {
        categories = body.categories;
      }
    }

    if (categories.length === 0) {
      const dbCategories = await getCategories();
      categories = dbCategories.map((c) => ({ id: c.id, name: c.name }));
    }

    if (!audioFile && transcript.length < 3) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Please record voice dictation or type product details before extracting.',
        },
        { status: 400 }
      );
    }

    if (!groqConfigured && !geminiConfigured) {
      if (transcript.length >= 3) {
        const localProduct = extractProductLocallyFromTranscript(transcript, categories);
        await logAppEvent({
          level: 'warn',
          category: 'voice_ai',
          event: 'voice_extract.no_cloud_keys_local_fallback',
          message: 'Cloud AI keys not configured; used local transcript parser',
          requestId,
          userId: user.id,
          actorEmail: user.email,
          durationMs: Date.now() - startedAt,
          metadata: {
            preferredProvider,
            groqConfigured,
            geminiConfigured,
            hasAudio: Boolean(audioFile),
          },
        });
        return NextResponse.json({
          ok: true,
          providerUsed: 'local-fallback',
          fallbackNotice:
            'Cloud AI API keys are not configured yet, so fields were parsed smoothly using local smart extraction.',
          transcript,
          product: localProduct,
        });
      }

      await logAppEvent({
        level: 'error',
        category: 'voice_ai',
        event: 'voice_extract.not_configured',
        message: 'No valid GROQ or GEMINI API key found and no transcript available',
        requestId,
        userId: user.id,
        actorEmail: user.email,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        {
          ok: false,
          error:
            'AI Voice Assistant is not configured yet. Please add a valid Groq or Gemini API key in .env, or type the product text directly.',
        },
        { status: 503 }
      );
    }

    const errors: string[] = [];
    let resolvedTranscript = transcript;

    const tryGroq = async () => {
      if (!groqConfigured) return null;
      let text = resolvedTranscript;

      if (audioFile) {
        try {
          const sttText = await transcribeWithGroqWhisper(groqKey, audioFile, audioFileName);
          if (sttText) {
            text = sttText;
            resolvedTranscript = sttText;
          }
        } catch (sttErr: unknown) {
          const sttMsg = sttErr instanceof Error ? sttErr.message : 'Whisper failed';
          if (text && text.length >= 3) {
            await logAppEvent({
              level: 'warn',
              category: 'voice_ai',
              event: 'voice_extract.groq_whisper_skipped_to_text',
              message: formatCleanAiError(sttMsg),
              requestId,
              userId: user.id,
              actorEmail: user.email,
              metadata: { audioMimeType, audioBytes: audioFile.size },
            });
          } else {
            throw sttErr;
          }
        }
      }

      if (!text || text.length < 3) {
        throw new Error('Could not capture clear speech from the audio.');
      }

      const res = await extractWithGroqLlm(groqKey, text, categories);
      return { providerUsed: 'groq', ...res };
    };

    const tryGemini = async () => {
      if (!geminiConfigured) return null;
      const audioBuffer = audioFile ? Buffer.from(await audioFile.arrayBuffer()) : undefined;

      try {
        const res = await extractWithGemini({
          apiKey: geminiKey,
          transcript: resolvedTranscript,
          audioBuffer,
          audioMimeType,
          categories,
        });
        if (res.transcript) {
          resolvedTranscript = res.transcript;
        }
        return { providerUsed: 'gemini', ...res };
      } catch (audioErr: unknown) {
        // If multimodal audio fails and live captions exist, retry text-only Gemini before failing over
        if (audioBuffer && resolvedTranscript && resolvedTranscript.length >= 3) {
          await logAppEvent({
            level: 'warn',
            category: 'voice_ai',
            event: 'voice_extract.gemini_audio_fallback_to_text',
            message: formatCleanAiError(
              audioErr instanceof Error ? audioErr.message : 'Gemini audio call failed'
            ),
            requestId,
            userId: user.id,
            actorEmail: user.email,
            metadata: { audioMimeType, audioBytes: audioBuffer.length },
          });
          const textRes = await extractWithGemini({
            apiKey: geminiKey,
            transcript: resolvedTranscript,
            categories,
          });
          return { providerUsed: 'gemini', ...textRes };
        }
        throw audioErr;
      }
    };

    const steps =
      preferredProvider === 'gemini'
        ? [tryGemini, tryGroq]
        : [tryGroq, tryGemini];

    for (const step of steps) {
      try {
        const result = await step();
        if (result) {
          await logAppEvent({
            level: 'info',
            category: 'voice_ai',
            event: 'voice_extract.succeeded',
            message: `Extracted product via ${result.providerUsed}`,
            requestId,
            userId: user.id,
            actorEmail: user.email,
            durationMs: Date.now() - startedAt,
            metadata: {
              providerUsed: result.providerUsed,
              modelUsed: result.modelUsed,
              preferredProvider,
              fallbackFromErrors: errors,
              hasAudio: Boolean(audioFile),
              extractedTitle: result.product.title || null,
            },
          });

          return NextResponse.json({
            ok: true,
            providerUsed: result.providerUsed,
            modelUsed: result.modelUsed,
            fallbackNotice:
              errors.length > 0
                ? `Primary AI provider failed (${errors[0]}), automatically switched to ${result.providerUsed.toUpperCase()}.`
                : undefined,
            transcript: result.transcript,
            product: result.product,
          });
        }
      } catch (err: unknown) {
        const msg = formatCleanAiError(
          err instanceof Error ? err.message : 'AI provider unavailable'
        );
        errors.push(msg);
        await logAppEvent({
          level: 'warn',
          category: 'voice_ai',
          event: 'voice_extract.provider_failed',
          message: msg,
          requestId,
          userId: user.id,
          actorEmail: user.email,
          metadata: {
            preferredProvider,
            groqConfigured,
            geminiConfigured,
            hasAudio: Boolean(audioFile),
            audioMimeType,
          },
        });
      }
    }

    if (resolvedTranscript && resolvedTranscript.length >= 3) {
      await logAppEvent({
        level: 'warn',
        category: 'voice_ai',
        event: 'voice_extract.local_fallback',
        message: 'All configured cloud AI providers failed; used local transcript parser',
        requestId,
        userId: user.id,
        actorEmail: user.email,
        durationMs: Date.now() - startedAt,
        metadata: {
          preferredProvider,
          groqConfigured,
          geminiConfigured,
          errors,
        },
      });

      return NextResponse.json({
        ok: true,
        providerUsed: 'local-fallback',
        fallbackNotice:
          'Cloud AI providers could not process right now, so fields were parsed smoothly via local fallback.',
        transcript: resolvedTranscript,
        product: extractProductLocallyFromTranscript(resolvedTranscript, categories),
      });
    }

    await logAppEvent({
      level: 'error',
      category: 'voice_ai',
      event: 'voice_extract.failed',
      message: errors[0] || 'Voice AI extraction failed with no usable transcript',
      requestId,
      userId: user.id,
      actorEmail: user.email,
      durationMs: Date.now() - startedAt,
      metadata: {
        preferredProvider,
        groqConfigured,
        geminiConfigured,
        errors,
      },
    });

    return NextResponse.json(
      {
        ok: false,
        error:
          errors[0] ||
          'Voice AI extraction failed cleanly. Please type or edit your product details below and retry.',
      },
      { status: 502 }
    );
  } catch (error: unknown) {
    const message = formatCleanAiError(
      error instanceof Error ? error.message : 'Voice AI request failed'
    );
    await logAppEvent({
      level: 'error',
      category: 'voice_ai',
      event: 'voice_extract.exception',
      message,
      requestId,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
