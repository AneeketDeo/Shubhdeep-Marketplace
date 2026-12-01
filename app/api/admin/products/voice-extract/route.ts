import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { getCategories } from '@/lib/actions/products';
import {
  SimpleCategory,
  extractWithGemini,
  extractWithGroqLlm,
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
  try {
    const user = await getCurrentUser();
    if (!user || !(await isAdminEmail(user.email))) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { groqKey, geminiKey, groqConfigured, geminiConfigured } = getAiKeyStatus();
    if (!groqConfigured && !geminiConfigured) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'AI Voice Assistant is not configured yet. Please set GROQ_API_KEY or GEMINI_API_KEY in your .env file.',
        },
        { status: 503 }
      );
    }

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
        audioMimeType = rawAudio.type || 'audio/webm';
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

    const tryGroqFirst =
      preferredProvider === 'groq' ||
      (preferredProvider === 'auto' && groqConfigured);

    let lastError: string | null = null;

    // Path 1: Groq (Whisper audio transcription + Llama structured extraction)
    if (tryGroqFirst && groqConfigured) {
      try {
        let resolvedTranscript = transcript;
        if (audioFile) {
          const sttText = await transcribeWithGroqWhisper(
            groqKey,
            audioFile,
            audioFileName
          );
          if (sttText) {
            resolvedTranscript = sttText;
          }
        }

        if (!resolvedTranscript || resolvedTranscript.length < 3) {
          throw new Error('Could not hear clear speech from the audio recording.');
        }

        const result = await extractWithGroqLlm(groqKey, resolvedTranscript, categories);
        return NextResponse.json({
          ok: true,
          providerUsed: 'groq',
          transcript: result.transcript,
          product: result.product,
        });
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : 'Groq extraction failed';
      }
    }

    // Path 2: Gemini (supports direct audio upload OR transcript)
    if (geminiConfigured) {
      try {
        const audioBuffer = audioFile
          ? Buffer.from(await audioFile.arrayBuffer())
          : undefined;
        const result = await extractWithGemini({
          apiKey: geminiKey,
          transcript,
          audioBuffer,
          audioMimeType,
          categories,
        });
        return NextResponse.json({
          ok: true,
          providerUsed: 'gemini',
          transcript: result.transcript,
          product: result.product,
        });
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : 'Gemini extraction failed';
      }
    }

    // Path 3: If preferred was Gemini and failed, try Groq fallback if configured
    if (!tryGroqFirst && groqConfigured) {
      try {
        let resolvedTranscript = transcript;
        if (audioFile) {
          const sttText = await transcribeWithGroqWhisper(
            groqKey,
            audioFile,
            audioFileName
          );
          if (sttText) resolvedTranscript = sttText;
        }
        if (resolvedTranscript.length >= 3) {
          const result = await extractWithGroqLlm(groqKey, resolvedTranscript, categories);
          return NextResponse.json({
            ok: true,
            providerUsed: 'groq',
            transcript: result.transcript,
            product: result.product,
          });
        }
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : lastError;
      }
    }

    return NextResponse.json(
      {
        ok: false,
        error: lastError || 'AI extraction failed. Please check your API key configuration.',
      },
      { status: 502 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Voice AI request failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
