import type { UserMetricsService } from '../metrics/userMetricsService.js';
import type { MutatorService } from '../mutators/index.js';
import type { Accounts } from '../security/accounts.js';
import type { ConnectedClient } from '../websocket/send.js';
import type { MatchController, ServerApp } from './contracts.js';

interface LifecycleOptions extends Pick<
  ServerApp, 'server' | 'wss' | 'serverPool' | 'roomManager' | 'matchArchiveService'
> {
  now: () => number;
  sweepArchive: boolean;
  accounts?: Accounts;
  metrics?: UserMetricsService;
  infrastructure: { close(): void };
  strategies: { close(): void };
  matchController: MatchController;
  mutatorService: MutatorService;
  clients: Set<ConnectedClient>;
  closeInvalidSessions: () => void;
}

export function startServerLifecycle({
  now,
  sweepArchive,
  accounts,
  metrics,
  infrastructure,
  strategies,
  matchArchiveService,
  roomManager,
  serverPool,
  matchController,
  mutatorService,
  clients,
  closeInvalidSessions,
  wss,
  server,
}: LifecycleOptions): ServerApp['close'] {
  // Run after metrics backfill and queue archive expiry before serving reads.
  // A failed cleanup should be visible and retryable without blocking startup.
  const expireDiagnostics = () => {
    const cutoff = now() - 90 * 86_400_000;
    metrics?.expireFeedback(cutoff);
    roomManager.expireCompletedReports(cutoff);
    if (!sweepArchive) return Promise.resolve();
    return matchArchiveService.expireDiagnostics(cutoff).catch(() => {
      console.warn('[MatchArchive] Diagnostic expiry incomplete. Retrying on the next sweep.');
    });
  };
  let expiry = expireDiagnostics();
  const expiryTimer = setInterval(() => {
    expiry = expireDiagnostics();
  }, 60 * 60_000).unref();
  const sessionSweep = accounts && setInterval(closeInvalidSessions, 30_000).unref();

  return async (): Promise<void> => {
    const reservationsBeforeClose = serverPool.listReservations();
    if (matchController.detach) {
      await matchController.detach();
    } else if (matchController.stopAllMatches) {
      await matchController.stopAllMatches().catch(() => {});
    } else {
      const roomIds = new Set([
        ...roomManager.listRoomIds(),
        ...reservationsBeforeClose.map((r) => r.roomId),
      ]);
      await Promise.all([...roomIds].map((id) => matchController.stopMatch(id).catch(() => {})));
    }
    if (!matchController.detach) for (const res of serverPool.listReservations()) {
      serverPool.release(res.attemptId);
      roomManager.clearMatchAttempt(res.roomId, res.attemptId);
      mutatorService.pinRoomArchives(res.roomId, []);
    }
    clearInterval(expiryTimer);
    await expiry;
    if (sessionSweep) clearInterval(sessionSweep);
    await matchArchiveService.waitForArchiveWrites();

    for (const client of clients) {
      client.ws.close(1001, 'Server shutting down');
    }
    clients.clear();

    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });

    if (server.listening) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
    // Closing a socket recomputes campaign access and can schedule host timers.
    // Drain these callbacks before disposing rooms and their backing stores.
    roomManager.dispose();
    accounts?.close();
    infrastructure.close();
    strategies.close();
    metrics?.close();
  };
}
