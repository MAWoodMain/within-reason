import type { DatabaseSync } from 'node:sqlite';
import { publicBar, type Career } from './public.js';

export class Careers {
  private pending = new Map<string, Promise<Career>>();
  private attempts = new Map<string, number[]>();

  constructor(private db: DatabaseSync, private sync = publicBar()) {
    db.exec(`CREATE TABLE IF NOT EXISTS bar_careers (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      profile TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS forget_bar AFTER UPDATE OF bar_username ON accounts
      WHEN OLD.bar_username IS NOT NEW.bar_username BEGIN
        DELETE FROM bar_careers WHERE account_id=NEW.id;
      END;`);
  }

  cached(id: string): Career | undefined {
    const row = this.db.prepare('SELECT profile FROM bar_careers WHERE account_id=?').get(id);
    if (row) return JSON.parse(String(row.profile));
  }

  async load(id: string, name: string): Promise<Career> {
    const old = this.cached(id);
    const now = Date.now();
    if (old?.synced && now - old.synced < 3600_000) return old;
    const key = id + ':' + name;
    const existing = this.pending.get(key);
    if (existing) return existing;
    for (const [account, times] of this.attempts) if (times.at(-1)! <= now - 60_000) this.attempts.delete(account);
    const attempts = (this.attempts.get(id) ?? []).filter(time => time > now - 60_000);
    const offline: Career = { ...(old ?? { name, matches: [], ratings: {} }), issue: 'offline' };
    if (this.pending.size >= 4 || attempts.length >= 3) return old?.issue === 'missing' ? old : offline;
    this.attempts.set(id, [...attempts, now]);
    const task = this.sync(name, old).then(profile => {
      // A late response must never restore a removed or changed profile.
      this.db.prepare(`INSERT OR REPLACE INTO bar_careers(account_id,profile)
        SELECT id,? FROM accounts WHERE id=? AND bar_username=?`).run(JSON.stringify(profile), id, name);
      return profile;
    }).catch(() => offline).finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
}
