import { createAdminClient } from '@/lib/supabase/admin';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogCategory =
  | 'voice_ai'
  | 'payment'
  | 'order'
  | 'auth'
  | 'admin'
  | 'contact'
  | 'catalog'
  | 'billing'
  | 'system';

export const SOC2_LOG_RETENTION_DAYS = Math.max(
  365,
  Number(process.env.LOG_RETENTION_DAYS || 365) || 365
);

export function computeRetainUntilIso(
  from = new Date(),
  retentionDays = SOC2_LOG_RETENTION_DAYS
): string {
  const safeDays = Math.max(365, Math.floor(retentionDays));
  return new Date(from.getTime() + safeDays * 24 * 60 * 60 * 1000).toISOString();
}

export function getRetentionCutoffIso(
  now = new Date(),
  retentionDays = SOC2_LOG_RETENTION_DAYS
): string {
  const safeDays = Math.max(365, Math.floor(retentionDays));
  return new Date(now.getTime() - safeDays * 24 * 60 * 60 * 1000).toISOString();
}

export function isLogExpiredForRetention(
  createdAtIso: string,
  now = new Date(),
  retentionDays = SOC2_LOG_RETENTION_DAYS
): boolean {
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return false;
  const safeDays = Math.max(365, Math.floor(retentionDays));
  return now.getTime() - createdMs > safeDays * 24 * 60 * 60 * 1000;
}

export type StructuredLogEntry = {
  id: string;
  created_at: string;
  retain_until?: string | null;
  level: LogLevel;
  category: LogCategory;
  event: string;
  message: string;
  request_id?: string | null;
  user_id?: string | null;
  actor_email?: string | null;
  duration_ms?: number | null;
  metadata: Record<string, unknown>;
};

const SENSITIVE_KEY_RE =
  /(?:api_?key|secret|token|password|signature|authorization|cookie|cvv|pin|service_role)/i;
const SENSITIVE_VALUE_RE =
  /(?:gsk_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|rzp_(?:live|test)_[A-Za-z0-9]{6,}|eyJ[A-Za-z0-9_-]{10,}|re_[A-Za-z0-9]{10,}|Bearer\s+[A-Za-z0-9._-]{10,})/g;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return value.replace(SENSITIVE_VALUE_RE, '[REDACTED]');
  }

  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitiveData(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }

  return value;
}

export function createRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().slice(0, 12);
    }
  } catch {
    // Fallback below
  }
  return `req_${Date.now().toString(36)}`;
}

function hasSupabaseAdminEnv(): boolean {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return false;
  if (url.includes('ci-placeholder') || key.includes('placeholder') || key.includes('your_')) {
    return false;
  }
  return true;
}

function isMissingLogsTableError(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null;
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('application_logs') ||
    msg.includes('does not exist')
  );
}

const LOG_BUFFER_KEY = 'application_logs_buffer';
const MAX_BUFFER_LOGS = 120;

async function persistLogToDb(entry: StructuredLogEntry): Promise<void> {
  if (!hasSupabaseAdminEnv() || process.env.VITEST) return;

  try {
    const adminSupabase = createAdminClient();
    const baseRow = {
      level: entry.level,
      category: entry.category,
      event: entry.event,
      message: entry.message,
      request_id: entry.request_id || null,
      user_id: entry.user_id || null,
      actor_email: entry.actor_email || null,
      duration_ms: entry.duration_ms ?? null,
      metadata: entry.metadata,
      created_at: entry.created_at,
    };

    let { error } = await adminSupabase.from('application_logs').insert({
      ...baseRow,
      retain_until: entry.retain_until || computeRetainUntilIso(new Date(entry.created_at)),
    });

    if (error && error.message?.toLowerCase().includes('retain_until')) {
      const retry = await adminSupabase.from('application_logs').insert(baseRow);
      error = retry.error;
    }

    if (!error) return;
    if (!isMissingLogsTableError(error)) return;

    // Fallback to rolling JSON buffer in settings table until migration is run
    const { data: existing } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', LOG_BUFFER_KEY)
      .maybeSingle();

    const prevList = Array.isArray(existing?.value)
      ? (existing.value as StructuredLogEntry[])
      : [];
    const nextList = [entry, ...prevList].slice(0, MAX_BUFFER_LOGS);

    await adminSupabase.from('settings').upsert(
      {
        key: LOG_BUFFER_KEY,
        value: nextList,
        updated_at: entry.created_at,
      },
      { onConflict: 'key' }
    );
  } catch {
    // Logging must never crash primary application execution
  }
}

export type LogEventInput = {
  level?: LogLevel;
  category: LogCategory;
  event: string;
  message: string;
  requestId?: string;
  userId?: string;
  actorEmail?: string | null;
  durationMs?: number;
  metadata?: Record<string, unknown>;
  persistDb?: boolean;
};

export async function logAppEvent(input: LogEventInput): Promise<StructuredLogEntry> {
  const level: LogLevel = input.level || 'info';
  const now = new Date();
  const entry: StructuredLogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    created_at: now.toISOString(),
    retain_until: computeRetainUntilIso(now),
    level,
    category: input.category,
    event: input.event,
    message: redactSensitiveData(input.message) as string,
    request_id: input.requestId || null,
    user_id: input.userId || null,
    actor_email: input.actorEmail || null,
    duration_ms:
      typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
        ? Math.round(input.durationMs)
        : null,
    metadata: (redactSensitiveData(input.metadata || {}) as Record<string, unknown>) || {},
  };

  // Emit structured JSON line to application logs (stdout/stderr for Vercel & container log drains)
  if (!process.env.VITEST) {
    const serialized = JSON.stringify(entry);
    if (level === 'error') {
      console.error(serialized);
    } else if (level === 'warn') {
      console.warn(serialized);
    } else {
      console.info(serialized);
    }
  }

  const shouldPersist = input.persistDb ?? level !== 'debug';
  if (shouldPersist) {
    await persistLogToDb(entry);
  }

  return entry;
}

export async function readApplicationLogs(filters?: {
  level?: string;
  category?: string;
  search?: string;
  limit?: number;
}): Promise<{
  logs: StructuredLogEntry[];
  source: 'table' | 'buffer' | 'none';
  retentionDays: number;
  expiredCount: number;
}> {
  if (!hasSupabaseAdminEnv()) {
    return {
      logs: [],
      source: 'none',
      retentionDays: SOC2_LOG_RETENTION_DAYS,
      expiredCount: 0,
    };
  }

  const limit = Math.min(Math.max(1, filters?.limit || 100), 250);
  const adminSupabase = createAdminClient();
  const cutoffIso = getRetentionCutoffIso();

  let query = adminSupabase
    .from('application_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (filters?.level && filters.level !== 'all') {
    query = query.eq('level', filters.level);
  }
  if (filters?.category && filters.category !== 'all') {
    query = query.eq('category', filters.category);
  }

  const { data, error } = await query;

  if (!error) {
    let logs = (data || []) as StructuredLogEntry[];
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      logs = logs.filter(
        (l) =>
          l.event.toLowerCase().includes(q) ||
          l.message.toLowerCase().includes(q) ||
          JSON.stringify(l.metadata || {}).toLowerCase().includes(q)
      );
    }

    let expiredCount = 0;
    try {
      const { count } = await adminSupabase
        .from('application_logs')
        .select('id', { count: 'exact', head: true })
        .lt('created_at', cutoffIso);
      expiredCount = Number(count || 0);
    } catch {
      expiredCount = logs.filter((l) => isLogExpiredForRetention(l.created_at)).length;
    }

    return {
      logs,
      source: 'table',
      retentionDays: SOC2_LOG_RETENTION_DAYS,
      expiredCount,
    };
  }

  if (!isMissingLogsTableError(error)) {
    return {
      logs: [],
      source: 'none',
      retentionDays: SOC2_LOG_RETENTION_DAYS,
      expiredCount: 0,
    };
  }

  const { data: settingRow } = await adminSupabase
    .from('settings')
    .select('value')
    .eq('key', LOG_BUFFER_KEY)
    .maybeSingle();

  const allBufferLogs = Array.isArray(settingRow?.value)
    ? (settingRow.value as StructuredLogEntry[])
    : [];
  const expiredCount = allBufferLogs.filter((l) => isLogExpiredForRetention(l.created_at)).length;

  let bufferLogs = [...allBufferLogs];

  if (filters?.level && filters.level !== 'all') {
    bufferLogs = bufferLogs.filter((l) => l.level === filters.level);
  }
  if (filters?.category && filters.category !== 'all') {
    bufferLogs = bufferLogs.filter((l) => l.category === filters.category);
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    bufferLogs = bufferLogs.filter(
      (l) =>
        l.event.toLowerCase().includes(q) ||
        l.message.toLowerCase().includes(q) ||
        JSON.stringify(l.metadata || {}).toLowerCase().includes(q)
    );
  }

  return {
    logs: bufferLogs.slice(0, limit),
    source: 'buffer',
    retentionDays: SOC2_LOG_RETENTION_DAYS,
    expiredCount,
  };
}

/**
 * SOC 2 Audit Retention Cleanup: deletes ONLY logs older than SOC2_LOG_RETENTION_DAYS (365 days minimum),
 * ensuring active audit logs inside the retention window cannot be arbitrarily purged.
 */
export async function pruneExpiredApplicationLogs(): Promise<{
  prunedCount: number;
  retentionDays: number;
  cutoffDate: string;
}> {
  const cutoffDate = getRetentionCutoffIso();
  if (!hasSupabaseAdminEnv()) {
    return {
      prunedCount: 0,
      retentionDays: SOC2_LOG_RETENTION_DAYS,
      cutoffDate,
    };
  }

  const adminSupabase = createAdminClient();

  const { data: deletedRows, error } = await adminSupabase
    .from('application_logs')
    .delete()
    .lt('created_at', cutoffDate)
    .select('id');

  if (!error) {
    return {
      prunedCount: Array.isArray(deletedRows) ? deletedRows.length : 0,
      retentionDays: SOC2_LOG_RETENTION_DAYS,
      cutoffDate,
    };
  }

  if (isMissingLogsTableError(error)) {
    const { data: settingRow } = await adminSupabase
      .from('settings')
      .select('value')
      .eq('key', LOG_BUFFER_KEY)
      .maybeSingle();

    const prevList = Array.isArray(settingRow?.value)
      ? (settingRow.value as StructuredLogEntry[])
      : [];
    const retained = prevList.filter((l) => !isLogExpiredForRetention(l.created_at));
    const prunedCount = prevList.length - retained.length;

    if (prunedCount > 0) {
      await adminSupabase.from('settings').upsert(
        {
          key: LOG_BUFFER_KEY,
          value: retained,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
    }

    return {
      prunedCount,
      retentionDays: SOC2_LOG_RETENTION_DAYS,
      cutoffDate,
    };
  }

  return {
    prunedCount: 0,
    retentionDays: SOC2_LOG_RETENTION_DAYS,
    cutoffDate,
  };
}
