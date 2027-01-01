import { Careers } from '../bar/careers.js';
import { AgentAccess } from './agents.js';
import { PrivacyNotices } from './privacy.js';
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Request, Response } from 'express';
import type { CampaignDefinition, PlayerAccount } from '@within-reason/shared';
import { sendSignupCode, type SendEmail } from '../email/signup.js';
import { isMailbox } from '../email/validation.js';
import { isRequestSecure, parseCookies } from './sessionCookie.js';

// Vitest 2 strips the mandatory node: prefix on SQLite imports.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const COOKIE = 'within_reason_account';
const DAY = 86_400_000;
const TTL = 30 * DAY;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');

export interface AccountOptions {
  file: string;
  send: SendEmail;
}

export class AccountError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function account(row: Record<string, unknown>): PlayerAccount {
  return {
    id: String(row.id), email: String(row.email), name: String(row.name),
    ...(typeof row.bar_username === 'string' && { barUsername: row.bar_username }),
    can_host: row.can_host === 1, admin: row.admin === 1,
  };
}

export class Accounts {
  private readonly db;
  readonly careers: Careers;
  readonly agents: AgentAccess;
  readonly privacy: PrivacyNotices;
  // Challenges disappear on restart. The rolling mail budget survives it.
  private readonly challenges = new Map<string, {
    email: string; deletionSession?: string; digest: Buffer; expires: number; attempts: number;
  }>();

  constructor(private options: AccountOptions, private now: () => number) {
    if (options.file !== ':memory:') mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(options.file);
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    if (options.file !== ':memory:') chmodSync(options.file, 0o600);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        can_host INTEGER NOT NULL DEFAULT 0,
        admin INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sessions (
        digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
        expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS account_browsers (
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        session_hash TEXT NOT NULL, PRIMARY KEY(account_id,session_hash)
      );
      CREATE TABLE IF NOT EXISTS campaign_progress (
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        campaign_id TEXT NOT NULL,
        completed INTEGER NOT NULL CHECK(completed > 0),
        PRIMARY KEY(account_id, campaign_id)
      );
      CREATE TABLE IF NOT EXISTS deletion_reviews (
        id TEXT PRIMARY KEY, deleted_at INTEGER NOT NULL, matches TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sends (recipient TEXT, network TEXT, sent INTEGER);
    `);
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('accounts') WHERE name='bar_username'").get()) {
      this.db.exec('ALTER TABLE accounts ADD COLUMN bar_username TEXT');
    }
    this.careers = new Careers(this.db);
    this.agents = new AgentAccess(this.db, now);
    this.privacy = new PrivacyNotices(this.db, now);
  }

  close() { this.db.close(); }

  private requireUser(req: Request) {
    const user = this.current(req);
    if (!user) throw new AccountError(401, 'Sign in again to delete your account.');
    return user;
  }

  setBarUsername(req: Request) {
    const user = this.current(req);
    if (!user) throw new AccountError(401, 'Please sign in again.');
    if (req.body?.accountId !== user.id) throw new AccountError(409, 'Account changed. Reload first.');
    const value = req.body.barUsername;
    if (typeof value !== 'string' || value.trim().length > 32 || /[\s\p{C}]/u.test(value.trim())) {
      throw new AccountError(400, 'Use up to 32 characters without spaces, or leave blank to clear.');
    }
    const barUsername = value.trim();
    this.db.prepare('UPDATE accounts SET bar_username=? WHERE id=?').run(barUsername || null, user.id);
    return { barUsername };
  }

  requestDeletion(req: Request, ip: string) {
    const user = this.requireUser(req);
    if (req.body?.accountId !== user.id) throw new AccountError(409, 'Account changed. Reload first.');
    return this.requestCode(user.email, ip, this.sessionHash(req));
  }

  hasAccount(id: string) {
    return !!this.db.prepare('SELECT 1 FROM accounts WHERE id=?').get(id);
  }

  campaignCompleted(accountId: string, campaign: CampaignDefinition): number {
    const row = this.db.prepare('SELECT completed FROM campaign_progress WHERE account_id=? AND campaign_id=?')
      .get(accountId, campaign.id);
    return Math.min(Number(row?.completed ?? 0), campaign.missions.length);
  }

  completeCampaignMission(accountIds: readonly string[], campaign: CampaignDefinition, mission: string): void {
    const previous = campaign.missions.indexOf(mission);
    if (previous < 0 || !accountIds.length) return;
    // Only advance surviving accounts whose next mission was the one just won.
    // One statement handles both players and duplicate game-over notifications.
    this.db.prepare(`
      INSERT INTO campaign_progress (account_id, campaign_id, completed)
      SELECT a.id, $campaign, $previous + 1 FROM accounts a
      LEFT JOIN campaign_progress p ON p.account_id = a.id AND p.campaign_id = $campaign
      WHERE a.id IN (SELECT value FROM json_each($crew)) AND coalesce(p.completed, 0) = $previous
      ON CONFLICT(account_id, campaign_id) DO UPDATE SET completed = excluded.completed
    `).run({ $campaign: campaign.id, $previous: previous, $crew: JSON.stringify(accountIds) });
  }

  linkedBrowsers() {
    return this.db.prepare('SELECT DISTINCT session_hash FROM account_browsers').all().map(row => String(row.session_hash));
  }

  browserHashes(accountId: string) {
    return this.db.prepare(
      'SELECT session_hash FROM account_browsers WHERE account_id=?',
    ).all(accountId).map(row => String(row.session_hash));
  }

  trackBrowser(req: Request, sessionHash?: string) {
    const user = this.current(req);
    if (user && sessionHash) this.db.prepare('INSERT OR IGNORE INTO account_browsers VALUES (?,?)')
      .run(user.id, sessionHash);
  }

  async requestCode(raw: unknown, ip: string, deletionSession?: string) {
    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!isMailbox(email)) throw new AccountError(400, 'Enter a valid email address.');
    const now = this.now();
    for (const [id, entry] of this.registrations) {
      if (entry.expires <= now) this.registrations.delete(id);
    }
    for (const [id, entry] of this.challenges) {
      if (entry.expires <= now) this.challenges.delete(id);
    }
    this.db.prepare('DELETE FROM sends WHERE sent <= ?').run(now - DAY);
    const recipient = hash(email);
    const network = hash(ip);
    const counts = this.db.prepare(`
      SELECT count(*) AS total, max(sent) FILTER (WHERE recipient = ?) AS last,
        count(*) FILTER (WHERE recipient = ? AND sent > ?) AS mailbox,
        count(*) FILTER (WHERE network = ? AND sent > ?) AS source FROM sends
    `).get(recipient, recipient, now - 3600000, network, now - 3600000)!;
    if (counts.last != null && Number(counts.last) > now - 60000) {
      throw new AccountError(429, 'Wait one minute after your last email code before requesting another.');
    }
    if (Number(counts.total) >= 95 || Number(counts.mailbox) >= 5 || Number(counts.source) >= 15) {
      throw new AccountError(429, 'Too many code requests. Wait a while before trying again.');
    }
    this.db.prepare('INSERT INTO sends VALUES (?,?,?)').run(recipient, network, now);
    const id = token();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    // Register before awaiting delivery so deletion also invalidates in-flight sign-ins.
    const entry = {
      email, deletionSession, digest: Buffer.from(hash(id + code), 'hex'),
      expires: now + 600000, attempts: 5,
    };
    this.challenges.set(id, entry);
    try {
      await sendSignupCode(this.options.send, email, code, randomUUID(), !!deletionSession);
    } catch {
      this.challenges.delete(id);
      throw new AccountError(503, 'Email delivery failed. Try again later.');
    }
    if (!this.challenges.has(id)) throw new AccountError(400, 'Request a new code.');
    for (const [key, other] of this.challenges) {
      if (key !== id && other.email === email && other.deletionSession === deletionSession) this.challenges.delete(key);
    }
    return id;
  }

  // Live rooms are ephemeral. A launcher only has a room token, so associate
  // each membership with the issuing login session until logout or expiry.
  private readonly owners = new Map<string, Map<string, string>>();

  roomOwners(room: string) { return this.owners.get(room); }

  restoreOwners(room: string, owners: Map<string, string>) {
    this.owners.set(room, owners);
  }

  bind(req: Request, room: string, member: string) {
    const digest = this.sessionHash(req);
    if (!digest) throw new AccountError(401, 'Sign in to play.');
    const members = this.owners.get(room) ?? new Map<string, string>();
    members.set(member, digest);
    this.owners.set(room, members);
  }

  unbind(room: string, member?: string) {
    if (member) this.owners.get(room)?.delete(member);
    else this.owners.delete(room);
  }

  owner(room: string, member: string, req?: Pick<Request, 'headers'>) {
    const digest = this.owners.get(room)?.get(member);
    if (!digest || (req && digest !== this.sessionHash(req))) return null;
    return this.lookup(digest);
  }

  private sessionHash(req: Pick<Request, 'headers'>) {
    const value = parseCookies(req.headers.cookie).get(COOKIE);
    return value ? hash(value) : undefined;
  }

  current(req: Request): PlayerAccount | null {
    const digest = this.sessionHash(req);
    if (!digest) return null;
    return this.lookup(digest);
  }

  private lookup(digest: string) {
    const row = this.db.prepare(`SELECT accounts.* FROM sessions JOIN accounts
      ON accounts.id = sessions.account_id WHERE digest = ? AND expires > ?`).get(digest, this.now());
    return row ? account(row) : null;
  }

  logout(req: Request, res: Response, everywhere = false) {
    const user = everywhere && this.current(req);
    if (user) this.agents.revokeAll(user.id);
    if (user) this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(user.id);
    else this.db.prepare('DELETE FROM sessions WHERE digest = ?').run(this.sessionHash(req) ?? '');
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: isRequestSecure(req) });
  }

  private consumeCode(req: Request, deletionSession?: string) {
    const { challenge, code } = req.body ?? {};
    const entry = this.challenges.get(challenge);
    const invalid = new AccountError(400, 'Invalid or expired code. Use the latest email or request a new code.');
    if (!entry || entry.deletionSession !== deletionSession || entry.expires <= this.now()) throw invalid;
    if (--entry.attempts === 0) this.challenges.delete(challenge);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
        !timingSafeEqual(entry.digest, Buffer.from(hash(challenge + code), 'hex'))) throw invalid;
    this.challenges.delete(challenge);
    return entry;
  }

  deleteAccount(req: Request, res: Response, scrub: (sessions: string[], id: string) => string[],
    revoke: (room: string, member: string) => void) {
    const user = this.requireUser(req);
    const entry = this.consumeCode(req, this.sessionHash(req));
    if (entry.email !== user.email) throw new AccountError(400, 'Account changed.');
    const browsers = this.browserHashes(user.id);
    const sessions = new Set(this.db.prepare('SELECT digest FROM sessions WHERE account_id=?')
      .all(user.id).map(row => String(row.digest)));
    let matches: string[];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM sessions WHERE account_id=?').run(user.id);
      this.db.prepare('DELETE FROM accounts WHERE id=?').run(user.id);
      matches = scrub(browsers, user.id);
      if (matches.length) this.db.prepare('INSERT INTO deletion_reviews VALUES (?,?,?)')
        .run(randomUUID(), this.now(), JSON.stringify(matches));
      this.db.exec('COMMIT');
    } catch {
      this.db.exec('ROLLBACK');
      throw new AccountError(503, 'Account deletion failed. Request a new code and try again later.');
    }
    for (const [id, pending] of this.challenges) {
      if (pending.email === user.email) this.challenges.delete(id);
    }
    for (const [id, pending] of this.registrations) {
      if (pending.email === user.email) this.registrations.delete(id);
    }
    for (const [room, members] of this.owners) {
      for (const [member, digest] of members) {
        if (sessions.has(digest)) {
          members.delete(member);
          revoke(room, member);
        }
      }
    }
    this.logout(req, res);
    return matches;
  }

  reviews() {
    return this.db.prepare('SELECT * FROM deletion_reviews ORDER BY deleted_at').all().map(row => ({
      id: row.id, deletedAt: row.deleted_at,
      matches: JSON.parse(String(row.matches)) as string[],
    }));
  }

  resolveReview(id: string) {
    this.db.prepare('DELETE FROM deletion_reviews WHERE id=?').run(id);
  }

  verify(req: Request, res: Response) {
    const entry = this.consumeCode(req);
    const row = this.db.prepare('SELECT * FROM accounts WHERE email = ?').get(entry.email);
    if (row) return this.signIn(account(row), req, res);
    // Exchange proof of email ownership for a short-lived single-use registration.
    const registration = token();
    this.registrations.set(registration, { email: entry.email, expires: this.now() + 600000 });
    return { registration };
  }

  private readonly registrations = new Map<string, { email: string; expires: number }>();

  register(req: Request, res: Response) {
    const { registration, name } = req.body ?? {};
    const entry = this.registrations.get(registration);
    if (!entry || entry.expires <= this.now()) throw new AccountError(400, 'Start again to verify your email.');
    const clean = typeof name === 'string' ? name.trim().normalize('NFKC') : '';
    if (!/^[\p{L}\p{N}_.-][\p{L}\p{N}_. -]{0,31}$/u.test(clean) || clean.length > 32) {
      throw new AccountError(400, 'Use 1–32 letters, numbers, spaces, dots, dashes or underscores.');
    }
    const id = randomUUID();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.db.prepare(`INSERT OR IGNORE INTO accounts
        (id,email,name) VALUES (?,?,?)`).run(id, entry.email, clean);
      if (!result.changes) throw new AccountError(409, 'Already registered. Sign in again.');
      this.privacy.acknowledge(id, req.body?.privacy);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    for (const [key, pending] of this.registrations) {
      if (pending.email === entry.email) this.registrations.delete(key);
    }
    return this.signIn({ id, email: entry.email, name: clean, can_host: false, admin: false }, req, res);
  }

  private signIn(user: PlayerAccount, req: Request, res: Response) {
    const session = token();
    this.db.prepare('DELETE FROM sessions WHERE expires <= ? OR digest = ?')
      .run(this.now(), this.sessionHash(req) ?? '');
    this.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(session), user.id, this.now() + TTL);
    res.cookie(COOKIE, session, { httpOnly: true, sameSite: 'lax', secure: isRequestSecure(req), maxAge: TTL });
    return { account: user };
  }

  list() {
    return this.db.prepare('SELECT * FROM accounts ORDER BY name COLLATE NOCASE, id').all().map(account);
  }

  setPermissions(id: string, body: unknown) {
    if (!body || typeof body !== 'object' || Object.keys(body).length !== 2 ||
        !('admin' in body) || typeof body.admin !== 'boolean' ||
        !('can_host' in body) || typeof body.can_host !== 'boolean') {
      throw new AccountError(400, 'Expected can_host and admin permissions.');
    }
    const row = this.db.prepare('UPDATE accounts SET can_host = ?, admin = ? WHERE id = ? RETURNING *')
      .get(Number(body.can_host), Number(body.admin), id);
    if (!row) throw new AccountError(404, 'Account not found.');
    this.agents.reconcile(account(row));
    return account(row);
  }
}
