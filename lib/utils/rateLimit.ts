type RateLimitBucket = {
  timestamps: number[];
};

const MAX_TRACKED_KEYS = 2000;
const buckets = new Map<string, RateLimitBucket>();

export function getClientIpFromHeaders(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 80);
  return 'unknown';
}

export function checkRateLimit(
  key: string,
  options: { maxRequests: number; windowMs: number }
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  const cutoff = now - options.windowMs;

  if (buckets.size > MAX_TRACKED_KEYS) {
    for (const [k, b] of buckets.entries()) {
      const fresh = b.timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(k);
      } else {
        b.timestamps = fresh;
      }
    }
    if (buckets.size > MAX_TRACKED_KEYS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
  }

  const bucket = buckets.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= options.maxRequests) {
    const earliest = bucket.timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((earliest + options.windowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, options.maxRequests - bucket.timestamps.length),
  };
}

export function resetRateLimitsForTest(): void {
  buckets.clear();
}
