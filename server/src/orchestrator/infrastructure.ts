import { portPoolError } from '@within-reason/shared';
import type { ServerPool } from './serverPool.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { InfrastructureStatus, RuntimeSettings, ReleaseAction, ReleaseStatus } from '@within-reason/shared';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const keys = ['maxGameServers', 'lobbyIdleTimeoutMinutes', 'hostDisconnectGraceSeconds'] as const;
type Entry = InfrastructureStatus['history'][number];

// One lobby owns admission in phase one. Keep this independent of HTTP, room
// objects and port leases so a future manager can consume the same policy.
export class Infrastructure {
  private readonly db;
  private revision = 0;
  private overrides: Partial<RuntimeSettings> = {};
  private settings: RuntimeSettings;

  constructor(
    file: string,
    private readonly defaults: RuntimeSettings,
    private readonly apply: (settings: RuntimeSettings) => void,
    private readonly now: () => number,
    private readonly pool?: ServerPool,
  ) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    // The latest audit entry is also the durable configuration. One insert
    // commits both, before the synchronous, non-throwing admission update.
    this.db.exec(`CREATE TABLE IF NOT EXISTS changes (
      revision INTEGER PRIMARY KEY, overrides TEXT NOT NULL, entry TEXT NOT NULL
    )`);
    this.db.exec('CREATE TABLE IF NOT EXISTS release_request (id INTEGER PRIMARY KEY, revision INTEGER, action TEXT)');
    const last = this.db.prepare('SELECT revision, overrides FROM changes ORDER BY revision DESC LIMIT 1').get();
    if (last) {
      this.revision = Number(last.revision);
      this.overrides = JSON.parse(String(last.overrides));
    }
    this.settings = { ...defaults, ...this.overrides };
    if (defaults.scaling && pool && this.settings.forwardedPorts) {
      const { basePort, maxPort } = pool.getCapacity();
      // Never silently fall back to unforwarded slots after a host resize.
      this.settings.forwardedPorts = this.settings.forwardedPorts.filter(
        p => p.containerPort >= basePort && p.containerPort <= maxPort);
    }
    this.settings.maxGameServers = Math.max(1, Math.min(this.settings.forwardedPorts?.length ?? defaults.maxGameServers, this.settings.maxGameServers));
    if (this.defaults.scaling && this.settings.scaling) {
      const maximum = this.settings.maxGameServers;
      this.settings.scaling = { ...this.settings.scaling, minimum: Math.min(this.settings.scaling.minimum, maximum),
        spare: Math.min(this.settings.scaling.spare, maximum) };
    } else delete this.settings.scaling;
    this.apply(this.settings);
  }

  private report?: ReleaseStatus;

  releaseStatus() {
    if (!this.report) return;
    const pending = this.db.prepare('SELECT action FROM release_request').get();
    return { ...this.report, pending: pending?.action };
  }

  // The host consumes a single compare-and-swap request. The lobby cannot
  // supply compose arguments, images or paths, even with a valid admin login.
  requestRelease(body: { revision?: number; action?: ReleaseAction } | null) {
    if (!body?.action || !['enable', 'pause', 'check', 'deploy', 'rollback'].includes(body.action) ||
        Object.keys(body).length !== 2) return 400;
    if (!this.report || this.report.revision !== body.revision ||
        this.now() - this.report.heartbeat > 120000) return 409;
    return this.db.prepare('INSERT OR IGNORE INTO release_request VALUES(1,?,?)')
      .run(body.revision, body.action).changes ? 202 : 409;
  }

  reportRelease(report: ReleaseStatus) {
    if (!Number.isSafeInteger(report?.revision) || !Array.isArray(report.history)) return null;
    this.report = { ...report, heartbeat: this.now() };
    this.db.prepare('DELETE FROM release_request WHERE revision <> ?').run(report.revision);
    return this.db.prepare('SELECT action,revision FROM release_request').get() ?? {};
  }

  snapshot() {
    const history = this.db.prepare('SELECT entry FROM changes ORDER BY revision DESC LIMIT 20')
      .all().map(row => JSON.parse(String(row.entry)) as Entry);
    return { revision: this.revision, defaults: this.defaults, settings: this.settings, overrides: this.overrides, history };
  }

  update(body: unknown, actor: string) {
    if (!body || typeof body !== 'object' || !('revision' in body) || !('settings' in body) ||
        Object.keys(body).length !== 2 || !Number.isSafeInteger(body.revision)) return 400;
    if (body.revision !== this.revision) return 409;
    const requested = body.settings;
    const overrides: Partial<RuntimeSettings> = {};
    if (requested !== null) {
      if (typeof requested !== 'object') return 400;
      const hasPorts = 'forwardedPorts' in requested;
      if (Object.keys(requested).length !== keys.length + Number(!!this.defaults.scaling) + Number(hasPorts)) return 400;
      const ports = hasPorts ? (requested as RuntimeSettings).forwardedPorts : this.settings.forwardedPorts;
      if (ports !== undefined) {
        if (portPoolError(ports, this.defaults.scaling ? this.pool?.getCapacity() : undefined)) return 400;
        overrides.forwardedPorts = ports;
      }
      if (this.defaults.scaling) {
        const { scaling, maxGameServers } = requested as RuntimeSettings;
        if (!scaling || typeof scaling !== 'object' || Object.keys(scaling).length !== 4 ||
            typeof scaling.automatic !== 'boolean' ||
            !Number.isSafeInteger(scaling.minimum) || scaling.minimum < 1 || scaling.minimum > maxGameServers ||
            !Number.isSafeInteger(scaling.spare) || scaling.spare < 0 || scaling.spare > maxGameServers ||
            !Number.isSafeInteger(scaling.idleMinutes) || scaling.idleMinutes < 1 || scaling.idleMinutes > 1440) return 400;
        const { automatic, minimum, spare, idleMinutes } = scaling;
        overrides.scaling = { automatic, minimum, spare, idleMinutes };
      }
      for (const key of keys) {
        const value = (requested as Record<string, unknown>)[key];
        const max = key === 'maxGameServers' ? (ports?.length ?? this.defaults.maxGameServers) :
          key === 'lobbyIdleTimeoutMinutes' ? 1440 : 3600;
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 ||
            (value > max && (key === 'maxGameServers' || value !== this.defaults[key]))) return 400;
        if (value !== this.defaults[key]) overrides[key] = value;
      }
    }
    const after = { ...this.defaults, ...overrides };
    if (this.pool && !this.pool.canApply(after.forwardedPorts)) return 423;
    const entry: Entry = {
      revision: this.revision + 1, at: this.now(), actor,
      before: this.settings, after, reset: requested === null,
    };
    this.db.prepare('INSERT INTO changes (revision, overrides, entry) VALUES (?, ?, ?)')
      .run(entry.revision, JSON.stringify(overrides), JSON.stringify(entry));
    this.revision = entry.revision;
    this.overrides = overrides;
    this.settings = after;
    this.apply(after);
    return 200;
  }

  close() { if (this.db.isOpen) this.db.close(); }
}
