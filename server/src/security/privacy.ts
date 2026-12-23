import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { PrivacyVersion, PrivacyDocument, PrivacyStatus } from '@within-reason/shared';

export class PrivacyError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const columns = 'version, digest, publishedAt, effectiveAt, summary, material, adultsOnly';

function version(row: Record<string, unknown>): PrivacyVersion {
  return {
    version: Number(row.version), digest: String(row.digest),
    publishedAt: Number(row.publishedAt), effectiveAt: Number(row.effectiveAt),
    summary: String(row.summary), material: row.material === 1, adultsOnly: row.adultsOnly === 1,
  };
}

export class PrivacyNotices {
  constructor(private db: DatabaseSync, private now: () => number) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS privacy_versions (
        version INTEGER PRIMARY KEY, digest TEXT NOT NULL, publishedAt INTEGER NOT NULL,
        effectiveAt INTEGER NOT NULL, summary TEXT NOT NULL, material INTEGER NOT NULL,
        adultsOnly INTEGER NOT NULL DEFAULT 0, markdown TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS adult_confirmations (
        account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK(source IN ('operator','self')),
        confirmedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS privacy_receipts (
        account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL REFERENCES privacy_versions(version),
        digest TEXT NOT NULL, acknowledgedAt INTEGER NOT NULL,
        PRIMARY KEY(account,version)
      );
      CREATE INDEX IF NOT EXISTS privacy_receipt_versions ON privacy_receipts(version);
    `);
  }

  // A newer effective publication supersedes older versions, including
  // previously scheduled changes. Restoring never mutates history.
  private current(at: number) {
    const row = this.db.prepare(`SELECT ${columns} FROM privacy_versions
      WHERE effectiveAt <= ? ORDER BY version DESC LIMIT 1`).get(at);
    return row ? version(row) : null;
  }

  private missing(id: string, policy: PrivacyVersion | null) {
    return !!policy && !this.db.prepare(
      'SELECT 1 FROM privacy_receipts WHERE account=? AND version=?'
    ).get(id, policy.version);
  }

  required(id: string) { return this.missing(id, this.current(this.now())); }

  private adultConfirmed(id: string) {
    return !!this.db.prepare('SELECT 1 FROM adult_confirmations WHERE account=?').get(id);
  }

  // Explicit IDs only. Never mark future accounts or acknowledge a notice on a player's behalf.
  confirmAdults(ids: unknown) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
        ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
      throw new PrivacyError(400, 'Specify 1–100 distinct account IDs.');
    }
    const existing = this.db.prepare('SELECT 1 FROM accounts WHERE id=?');
    const confirm = this.db.prepare("INSERT OR IGNORE INTO adult_confirmations VALUES (?, 'operator', ?)");
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const at = this.now();
      for (const id of ids) {
        if (!existing.get(id)) throw new PrivacyError(409, 'Account list changed. Check account IDs.');
        confirm.run(id, at);
      }
      this.db.exec('COMMIT');
      return { confirmed: ids.length };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  status(accountId?: string): PrivacyStatus {
    const at = this.now();
    const current = this.current(at);
    const next = this.db.prepare(`SELECT ${columns} FROM privacy_versions
      WHERE version > ? AND effectiveAt > ? ORDER BY version DESC LIMIT 1`).get(current?.version ?? 0, at);
    return { current, upcoming: next ? version(next) : null,
      ...(accountId && current?.adultsOnly ? { adultConfirmed: this.adultConfirmed(accountId) } : {}),
      required: !!accountId && this.missing(accountId, current), accountId };
  }

  document(id: number): PrivacyDocument {
    const row = Number.isSafeInteger(id) && this.db.prepare('SELECT * FROM privacy_versions WHERE version=?').get(id);
    if (!row) throw new PrivacyError(404, 'Policy version not found.');
    return { ...version(row), markdown: String(row.markdown) };
  }

  history() {
    return {
      ...this.status(),
      accounts: Number(this.db.prepare('SELECT COUNT(*) AS n FROM accounts').get()!.n),
      versions: this.db.prepare(`SELECT ${columns}, (SELECT COUNT(*) FROM privacy_receipts r
        WHERE r.version=v.version) AS receipts FROM privacy_versions v ORDER BY version DESC`)
        .all().map(row => ({ ...version(row), receipts: Number(row.receipts) })),
    };
  }

  publish(body: Partial<PrivacyDocument> & { latest?: number } = {}) {
    const { summary, material, markdown, latest, adultsOnly = false } = body ?? {};
    const publishedAt = this.now();
    const effectiveAt = body?.effectiveAt ?? publishedAt;
    if (typeof markdown !== 'string' || !markdown.trim() || Buffer.byteLength(markdown) > 131072 ||
        markdown.includes('\0') || typeof summary !== 'string' || !summary.trim() ||
        summary.length > 1000 || typeof material !== 'boolean' || typeof adultsOnly !== 'boolean' || !Number.isSafeInteger(effectiveAt) ||
        effectiveAt < publishedAt || effectiveAt > 8640000000000000) {
      throw new PrivacyError(400, 'Provide Markdown (up to 128 KiB), a change summary (1–1000 characters), a material flag and an optional future date.');
    }
    const last = this.db.prepare('SELECT * FROM privacy_versions ORDER BY version DESC LIMIT 1').get();
    if (latest !== (last?.version ?? 0)) throw new PrivacyError(409, 'Publication changed. Refresh before publishing.');
    if (last && Number(last.effectiveAt) > publishedAt && effectiveAt > publishedAt) {
      throw new PrivacyError(409, 'A publication is already scheduled. Publish immediately to supersede it.');
    }
    const digest = createHash('sha256').update(markdown).digest('hex');
    const { lastInsertRowid } = this.db.prepare(`INSERT INTO privacy_versions
      (digest, publishedAt, effectiveAt, summary, material, adultsOnly, markdown) VALUES(?,?,?,?,?,?,?)`)
      .run(digest, publishedAt, effectiveAt, summary.trim(), Number(material), Number(adultsOnly), markdown);
    return this.document(Number(lastInsertRowid));
  }

  acknowledge(id: string, input?: Partial<PrivacyVersion> & { adultConfirmed?: boolean }) {
    const at = this.now();
    const current = this.current(at);
    if (!current && !input) return;
    if (!current || current.version !== input?.version || current.digest !== input.digest) {
      throw new PrivacyError(409, 'Review the current privacy policy before continuing.');
    }
    if (current.adultsOnly && !this.adultConfirmed(id)) {
      if (input.adultConfirmed !== true) throw new PrivacyError(400, 'You must be 18 or older to play here.');
      this.db.prepare("INSERT INTO adult_confirmations VALUES (?, 'self', ?)").run(id, at);
    }
    this.db.prepare('INSERT OR IGNORE INTO privacy_receipts VALUES (?,?,?,?)')
      .run(id, current.version, current.digest, at);
  }
}
