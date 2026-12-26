import { NextResponse } from 'next/server';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { isConfiguredApiKey } from '@/lib/utils/voiceProductAi';
import {
  buildGeminiLiveHarnessSystemInstruction,
  DEFAULT_GEMINI_LIVE_MODEL,
  HARNESS_ALLOWED_COMMANDS,
  HARNESS_ALLOWED_DECLARATIONS,
  HARNESS_SENSITIVE_BLOCKED_COMMANDS,
} from '@/lib/utils/geminiLiveHarness';
import { logAppEvent } from '@/lib/utils/logger';

function getResolvedGeminiLiveModel(): string {
  const configured = (process.env.GEMINI_LIVE_MODEL || '').trim().replace(/^models\//, '');
  return configured || DEFAULT_GEMINI_LIVE_MODEL;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (!(await isAdminEmail(user.email))) {
    return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  }

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  return NextResponse.json({
    ok: true,
    configured: isConfiguredApiKey(geminiKey),
    liveModel: getResolvedGeminiLiveModel(),
    allowedCount: HARNESS_ALLOWED_COMMANDS.length,
    sensitiveBlockedCount: HARNESS_SENSITIVE_BLOCKED_COMMANDS.length,
  });
}

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }

    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!isConfiguredApiKey(geminiKey)) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 503 }
      );
    }

    const liveModel = getResolvedGeminiLiveModel();
    const modelPath = `models/${liveModel}`;
    const expireAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const newSessionExpireAt = new Date(Date.now() + 60 * 1000).toISOString();

    const upstreamRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/auth_tokens?key=${encodeURIComponent(
        geminiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uses: 1,
          expireTime: expireAt,
          newSessionExpireTime: newSessionExpireAt,
          bidiGenerateContentSetup: {
            model: modelPath,
            generationConfig: {
              responseModalities: ['AUDIO'],
              temperature: 0.3,
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: buildGeminiLiveHarnessSystemInstruction() }],
            },
            tools: [
              {
                functionDeclarations: HARNESS_ALLOWED_DECLARATIONS,
              },
            ],
          },
        }),
      }
    );

    const upstreamPayload = (await upstreamRes.json().catch(() => ({}))) as {
      name?: string;
      error?: { message?: string };
    };

    if (!upstreamRes.ok || !upstreamPayload.name) {
      return NextResponse.json(
        {
          error:
            upstreamPayload?.error?.message ||
            `Failed to mint Gemini 4 Live ephemeral token (${upstreamRes.status}).`,
        },
        { status: upstreamRes.status === 400 || upstreamRes.status === 403 ? 502 : upstreamRes.status }
      );
    }

    const token = upstreamPayload.name;
    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(
      token
    )}`;

    await logAppEvent({
      level: 'info',
      category: 'admin',
      event: 'admin.harness.live_session_started',
      userId: user.id,
      message: `Issued Gemini 4 Live ephemeral token for ${liveModel}`,
      metadata: {
        actorEmail: user.email,
        model: liveModel,
        expiresAt: expireAt,
      },
    });

    return NextResponse.json({
      ok: true,
      token,
      wsUrl,
      model: modelPath,
      liveModel,
      expiresAt: expireAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unexpected error creating Gemini 4 Live token.',
      },
      { status: 500 }
    );
  }
}
