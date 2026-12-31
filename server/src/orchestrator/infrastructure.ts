import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { InfrastructureStatus, RuntimeSettings } from '@within-reason/shared';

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
  ) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    // The latest audit entry is also the durable configuration. One insert
    // commits both, before the synchronous, non-throwing admission update.
    this.db.exec(`CREATE TABLE IF NOT EXISTS changes (
      revision INTEGER PRIMARY KEY, overrides TEXT NOT NULL, entry TEXT NOT NULL
    )`);
    const last = this.db.prepare('SELECT revision, overrides FROM changes ORDER BY revision DESC LIMIT 1').get();
    if (last) {
      this.revision = Number(last.revision);
      this.overrides = JSON.parse(String(last.overrides));
    }
    this.settings = { ...defaults, ...this.overrides };
    this.settings.maxGameServers = Math.min(defaults.maxGameServers, this.settings.maxGameServers);
    this.apply(this.settings);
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
      if (typeof requested !== 'object' || Object.keys(requested).length !== keys.length) return 400;
      for (const key of keys) {
        const value = (requested as Record<string, unknown>)[key];
        const max = key === 'maxGameServers' ? this.defaults.maxGameServers :
          key === 'lobbyIdleTimeoutMinutes' ? 1440 : 3600;
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 ||
            (value > max && value !== this.defaults[key])) return 400;
        if (value !== this.defaults[key]) overrides[key] = value;
      }
    }
    const after = { ...this.defaults, ...overrides };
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
