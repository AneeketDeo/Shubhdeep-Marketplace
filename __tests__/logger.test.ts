import { describe, it, expect } from 'vitest';
import {
  SOC2_LOG_RETENTION_DAYS,
  computeRetainUntilIso,
  createRequestId,
  isLogExpiredForRetention,
  logAppEvent,
  redactSensitiveData,
} from '@/lib/utils/logger';

describe('Observability: Structured Application & DB Logging', () => {
  it('redacts sensitive keys, tokens, signatures, and secrets recursively', () => {
    const dirty = {
      apiKey: 'gsk_1234567890abcdef',
      razorpay_signature: 'abc123signature',
      nested: {
        password: 'super-secret-password',
        note: 'Bearer my_jwt_token_value_12345 and AIzaSyDummyKeyValue12345',
        safeTitle: 'Classmate Spiral Notebook',
      },
      items: ['rzp_live_1234567890', 'normal-text'],
    };

    const clean = redactSensitiveData(dirty) as Record<string, any>;
    expect(clean.apiKey).toBe('[REDACTED]');
    expect(clean.razorpay_signature).toBe('[REDACTED]');
    expect(clean.nested.password).toBe('[REDACTED]');
    expect(clean.nested.note).not.toContain('my_jwt_token_value_12345');
    expect(clean.nested.note).not.toContain('AIzaSyDummyKeyValue12345');
    expect(clean.nested.safeTitle).toBe('Classmate Spiral Notebook');
    expect(clean.items[0]).toBe('[REDACTED]');
    expect(clean.items[1]).toBe('normal-text');
  });

  it('produces standardized JSON log entries with trace IDs and duration metrics', async () => {
    const requestId = createRequestId();
    expect(requestId.length).toBeGreaterThanOrEqual(6);

    const entry = await logAppEvent({
      level: 'warn',
      category: 'voice_ai',
      event: 'voice_extract.provider_failed',
      message: 'Failed with token gsk_secretvalue123456',
      requestId,
      actorEmail: 'admin@example.com',
      durationMs: 142.8,
      metadata: {
        apiKey: 'should-redact',
        providerUsed: 'groq',
      },
      persistDb: false,
    });

    expect(entry.level).toBe('warn');
    expect(entry.category).toBe('voice_ai');
    expect(entry.event).toBe('voice_extract.provider_failed');
    expect(entry.request_id).toBe(requestId);
    expect(entry.duration_ms).toBe(143);
    expect(entry.message).not.toContain('gsk_secretvalue123456');
    expect(entry.metadata.apiKey).toBe('[REDACTED]');
    expect(entry.metadata.providerUsed).toBe('groq');
    expect(entry.retain_until).toBeTruthy();
  });

  it('enforces SOC 2 minimum 365-day log retention window', () => {
    expect(SOC2_LOG_RETENTION_DAYS).toBeGreaterThanOrEqual(365);

    const now = new Date('2026-12-02T00:00:00.000Z');
    const retainUntil = new Date(computeRetainUntilIso(now));
    const diffDays = Math.round((retainUntil.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
    expect(diffDays).toBeGreaterThanOrEqual(365);

    const withinWindow = '2026-06-01T00:00:00.000Z';
    const olderThanYear = '2025-11-01T00:00:00.000Z';
    expect(isLogExpiredForRetention(withinWindow, now)).toBe(false);
    expect(isLogExpiredForRetention(olderThanYear, now)).toBe(true);
  });
});
