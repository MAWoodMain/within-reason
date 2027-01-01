import type { Express } from 'express';
import type { GameWriter } from '../games/io.js';

class Window {
  private values: number[] = [];
  private cursor = 0;
  record(ms: number) {
    this.values[this.cursor++ % 512] = Math.max(0, Math.round(ms * 10) / 10);
  }
  snapshot() {
    const sorted = [...this.values].sort((a,b) => a - b);
    const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1] ?? 0;
    return { samples: sorted.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: percentile(1) };
  }
}

// Fixed-size aggregate samples only. Never retain paths, query strings or identities.
export function measureLobby(app: Express, writer?: GameWriter) {
  const api = new Window();
  const loop = new Window();
  let previous = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    loop.record(now - previous - 100);
    previous = now;
  }, 100).unref();
  app.use('/api', (_req, res, next) => {
    const start = performance.now();
    res.once('finish', () => api.record(performance.now() - start));
    next();
  });
  return {
    close: () => clearInterval(timer),
    snapshot: () => ({
      apiMs: api.snapshot(), eventLoopDelayMs: loop.snapshot(),
      gameWrites: writer && { pending: writer.depth, busyRetries: writer.retries,
        busyErrors: writer.busyErrors, failures: writer.failures },
    }),
  };
}
