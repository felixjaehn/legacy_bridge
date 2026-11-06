/** Token bucket per principal and tool (security rule 5). In memory: a restart refills every bucket. */
export interface RateLimitOptions {
  /** Calls allowed in a burst. */
  burst: number;
  /** Calls refilled per minute. */
  perMinute: number;
  now?: () => number;
}

export const DEFAULT_RATE_LIMIT: RateLimitOptions = { burst: 60, perMinute: 120 };

export type RateDecision = { ok: true } | { ok: false; retryAfterSeconds: number; message: string };

export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private readonly now: () => number;

  constructor(private readonly o: RateLimitOptions = DEFAULT_RATE_LIMIT) {
    if (!(o.burst >= 1) || !(o.perMinute > 0))
      throw new Error('Rate limit needs burst >= 1 and perMinute > 0. Fix the rateLimit setting.');
    this.now = o.now ?? Date.now;
  }

  /** Takes one token for `principal` on `tool`, or says how long to wait. */
  take(principal: string, tool: string): RateDecision {
    const key = `${principal}\u0000${tool}`;
    const t = this.now();
    const perMs = this.o.perMinute / 60_000;
    const b = this.buckets.get(key) ?? { tokens: this.o.burst, at: t };
    const tokens = Math.min(this.o.burst, b.tokens + (t - b.at) * perMs);
    if (tokens >= 1) {
      this.buckets.set(key, { tokens: tokens - 1, at: t });
      return { ok: true };
    }
    this.buckets.set(key, { tokens, at: t });
    const retryAfterSeconds = Math.max(1, Math.ceil((1 - tokens) / perMs / 1000));
    return {
      ok: false,
      retryAfterSeconds,
      message: `rate limit: ${principal} called ${tool} too often (${this.o.perMinute} calls per minute, burst ${this.o.burst}). Wait ${retryAfterSeconds} s and try again`,
    };
  }
}
