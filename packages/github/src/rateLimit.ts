/**
 * GitHub API rate-limit and retry helpers.
 *
 * Pure functions: no timers, no network, no global state. Callers own sleep.
 */

export interface RateLimitSnapshot {
  limit: number | null;
  remaining: number | null;
  resetAt: Date | null;
  retryAfterMs: number | null;
  resource: string | null;
}

export function parseRateLimitHeaders(headers: Record<string, string | string[] | undefined>): RateLimitSnapshot {
  const read = (name: string): string | undefined => {
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
    if (!key) return undefined;
    const v = headers[key];
    if (Array.isArray(v)) return v.length === 1 ? v[0] : undefined;
    return typeof v === "string" ? v : undefined;
  };
  const num = (name: string): number | null => {
    const raw = read(name);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const retryAfterRaw = read("retry-after");
  const retryAfterMs = retryAfterRaw !== undefined && Number.isFinite(Number(retryAfterRaw))
    ? Math.max(0, Number(retryAfterRaw) * 1000)
    : null;
  const resetEpoch = num("x-ratelimit-reset");
  return {
    limit: num("x-ratelimit-limit"),
    remaining: num("x-ratelimit-remaining"),
    resetAt: resetEpoch !== null ? new Date(resetEpoch * 1000) : null,
    retryAfterMs,
    resource: read("x-ratelimit-resource") ?? null,
  };
}

export interface RetryOptions {
  attempt: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  random?: () => number; // 0..1
  rateLimit?: RateLimitSnapshot | null;
  now?: Date;
}

export interface RetryDecision {
  retry: boolean;
  delayMs: number;
  reason: "retry_after" | "rate_limit_reset" | "backoff" | "none";
}

export function computeRetryDelayMs(options: RetryOptions): RetryDecision {
  const attempt = Math.max(0, Math.floor(options.attempt));
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 60_000;
  const jitterRatio = options.jitterRatio ?? 0.2;
  const random = options.random ?? Math.random;
  const now = options.now ?? new Date();

  if (options.rateLimit?.retryAfterMs != null) {
    return { retry: true, delayMs: Math.min(maxDelayMs, options.rateLimit.retryAfterMs), reason: "retry_after" };
  }
  if (options.rateLimit?.remaining === 0 && options.rateLimit.resetAt) {
    const untilReset = options.rateLimit.resetAt.getTime() - now.getTime();
    if (untilReset > 0) {
      return { retry: true, delayMs: Math.min(maxDelayMs, untilReset), reason: "rate_limit_reset" };
    }
  }

  const exp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
  const jitter = exp * jitterRatio * random();
  return { retry: true, delayMs: Math.min(maxDelayMs, Math.round(exp + jitter)), reason: "backoff" };
}

export function shouldRetryStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}
