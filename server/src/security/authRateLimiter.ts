export interface LockoutStep {
  /** Minimum failed attempts within the sliding window to trigger this lockout */
  threshold: number;
  /** Lockout duration in milliseconds */
  durationMs: number;
}

export interface AuthRateLimiterOptions {
  /** Sliding window for counting failures (default: 15 minutes) */
  windowMs?: number;
  /** Artificial delay in ms applied to every failed auth attempt (default: 600ms) */
  failDelayMs?: number;
  /** Progressive instance-wide lockout steps across ALL IPs combined */
  globalLockoutSteps?: LockoutStep[];
  /** Progressive per-IP lockout steps (defense in depth) */
  perIpLockoutSteps?: LockoutStep[];
  /** Optional clock injection for deterministic testing */
  now?: () => number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  scope?: 'global' | 'ip';
}

export const DEFAULT_AUTH_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_AUTH_FAIL_DELAY_MS = 600;

export const DEFAULT_GLOBAL_LOCKOUT_STEPS: readonly LockoutStep[] = [
  { threshold: 10, durationMs: 30 * 1000 },
  { threshold: 20, durationMs: 2 * 60 * 1000 },
  { threshold: 30, durationMs: 10 * 60 * 1000 },
  { threshold: 45, durationMs: 30 * 60 * 1000 },
];

export const DEFAULT_PER_IP_LOCKOUT_STEPS: readonly LockoutStep[] = [
  { threshold: 5, durationMs: 60 * 1000 },
  { threshold: 10, durationMs: 5 * 60 * 1000 },
  { threshold: 15, durationMs: 15 * 60 * 1000 },
];

const MAX_TRACKED_IPS = 4096;

interface IpBucket {
  failures: number[];
  lockedUntil: number;
}

function resolveLockoutDuration(
  failureCount: number,
  steps: readonly LockoutStep[],
): number {
  let duration = 0;
  for (const step of steps) {
    if (failureCount >= step.threshold && step.durationMs > duration) {
      duration = step.durationMs;
    }
  }
  return duration;
}

/**
 * Instance-wide + per-IP authentication failure rate limiter.
 *
 * Tracks failed secrets, room passcodes, and invalid auth tokens across the
 * entire server instance so distributed / rotating-IP brute-force attacks are
 * throttled and locked out just as aggressively as single-IP attacks.
 */
export class AuthRateLimiter {
  private readonly windowMs: number;
  private readonly failDelayMs: number;
  private readonly globalSteps: readonly LockoutStep[];
  private readonly perIpSteps: readonly LockoutStep[];
  private readonly now: () => number;

  private globalFailures: number[] = [];
  private globalLockedUntil = 0;
  private readonly ipBuckets = new Map<string, IpBucket>();

  constructor(options: AuthRateLimiterOptions = {}) {
    this.windowMs = options.windowMs ?? DEFAULT_AUTH_WINDOW_MS;
    this.failDelayMs = options.failDelayMs ?? DEFAULT_AUTH_FAIL_DELAY_MS;
    this.globalSteps = options.globalLockoutSteps ?? DEFAULT_GLOBAL_LOCKOUT_STEPS;
    this.perIpSteps = options.perIpLockoutSteps ?? DEFAULT_PER_IP_LOCKOUT_STEPS;
    this.now = options.now ?? (() => Date.now());
  }

  getFailDelayMs(): number {
    return this.failDelayMs;
  }

  /**
   * Checks whether an auth attempt from `ip` is currently permitted.
   * Must be called BEFORE checking credentials or parsing file uploads.
   */
  check(ip: string): RateLimitCheckResult {
    const t = this.now();
    this.prune(t);

    if (this.globalLockedUntil > t) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((this.globalLockedUntil - t) / 1000),
        ),
        scope: 'global',
      };
    }

    const bucket = this.ipBuckets.get(ip);
    if (bucket && bucket.lockedUntil > t) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((bucket.lockedUntil - t) / 1000),
        ),
        scope: 'ip',
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  /**
   * Records a failed authentication attempt globally and for `ip`.
   * Returns updated rate limit status (indicating if a new lockout just engaged).
   */
  recordFailure(ip: string): RateLimitCheckResult {
    const t = this.now();
    this.prune(t);

    this.globalFailures.push(t);
    const globalDuration = resolveLockoutDuration(
      this.globalFailures.length,
      this.globalSteps,
    );
    if (globalDuration > 0) {
      this.globalLockedUntil = Math.max(this.globalLockedUntil, t + globalDuration);
    }

    let bucket = this.ipBuckets.get(ip);
    if (!bucket) {
      if (this.ipBuckets.size >= MAX_TRACKED_IPS) {
        const oldestKey = this.ipBuckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.ipBuckets.delete(oldestKey);
        }
      }
      bucket = { failures: [], lockedUntil: 0 };
      this.ipBuckets.set(ip, bucket);
    }

    bucket.failures.push(t);
    const ipDuration = resolveLockoutDuration(
      bucket.failures.length,
      this.perIpSteps,
    );
    if (ipDuration > 0) {
      bucket.lockedUntil = Math.max(bucket.lockedUntil, t + ipDuration);
    }

    return this.check(ip);
  }

  /**
   * Resets failure counters after a verified legitimate host authentication
   * (only reachable when not locked out).
   */
  recordHostSuccess(ip: string): void {
    this.globalFailures = [];
    this.globalLockedUntil = 0;
    this.ipBuckets.delete(ip);
  }

  /**
   * Resets only the caller's per-IP bucket after a valid room join.
   * Deliberately does NOT clear global failures.
   */
  recordMemberSuccess(ip: string): void {
    this.ipBuckets.delete(ip);
  }

  /**
   * Applies the configured server-side failure delay to slow down brute force.
   */
  async delayFailure(): Promise<void> {
    if (this.failDelayMs <= 0) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, this.failDelayMs));
  }

  getGlobalFailureCount(): number {
    this.prune(this.now());
    return this.globalFailures.length;
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    if (this.globalFailures.length > 0) {
      this.globalFailures = this.globalFailures.filter((ts) => ts >= cutoff);
    }
    if (this.globalLockedUntil <= nowMs) {
      this.globalLockedUntil = 0;
    }

    for (const [key, bucket] of this.ipBuckets) {
      bucket.failures = bucket.failures.filter((ts) => ts >= cutoff);
      if (bucket.lockedUntil <= nowMs) {
        bucket.lockedUntil = 0;
      }
      if (bucket.failures.length === 0 && bucket.lockedUntil === 0) {
        this.ipBuckets.delete(key);
      }
    }
  }
}
