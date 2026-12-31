import type { RequestHandler } from 'express';

// The updater runs inside the existing admin trust boundary. Never persist a lock
// indefinitely: a failed host or an interrupted rollout must let players back in.
export function maintenanceGate(now: () => number, busy: (since: number, requireEmpty: boolean) => boolean,
  rollingBusy?: () => boolean) {
  let lastActivity = now();
  let writes = 0;
  const startup = Number(process.env.WR_UPDATE_UNTIL);
  let until = Number.isFinite(startup) ? Math.min(startup, now() + 240_000) : 0;
  const locked = () => now() < until;
  const touch = () => { lastActivity = now(); };

  const middleware: RequestHandler = (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
        req.path === '/api/admin/maintenance') return next();
    if (locked()) {
      res.set('Retry-After', '10').status(503).json({
        code: 'MAINTENANCE', message: 'Server updating. Please try again shortly.',
      });
      return;
    }
    // Worker polls must respect a lock, but never perpetually reset the updater's
    // quiet period. Count active uploads as writes until their responses close.
    if (req.path.startsWith('/api/strategy-library/worker/') && !req.path.endsWith('/import')) return next();
    if (req.path.startsWith('/api/')) {
      writes++;
      res.once('close', () => {
        writes--;
        touch();
      });
    }
    next();
  };

  const control: RequestHandler = (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'DELETE') {
      until = 0;
      touch();
    }

    const idleSeconds = Math.floor((now() - lastActivity) / 1000);
    if (req.method === 'POST') {
      const seconds = req.body?.idleSeconds;
      if (!Number.isInteger(seconds) || seconds < 300 || seconds > 86400) {
        res.status(400).json({ error: 'Invalid quiet period' });
        return;
      }
      // No await between the final check and closing both admission paths.
      // A stale empty probe must never shorten the quiet period for a new room.
      const requireEmpty = req.body?.onlyIfEmpty === true;
      const blocked = req.body?.rolling === true
        ? (rollingBusy?.() ?? true)
        : busy(now() - seconds * 1000, requireEmpty) || (!requireEmpty && idleSeconds < seconds);
      if (locked() || writes || blocked) {
        res.status(409).json({ idleSeconds });
        return;
      }
      until = now() + 90_000;
    }
    res.json({ locked: locked(), idleSeconds });
  };
  return { middleware, control, locked, touch };
}
