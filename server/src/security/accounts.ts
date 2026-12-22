import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Request, Response } from 'express';
import type { PlayerAccount } from '@within-reason/shared';
import { sendSignupCode, type SendEmail } from '../email/signup.js';
import { isMailbox } from '../email/resend.js';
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
    can_host: row.can_host === 1, admin: row.admin === 1,
  };
}

export class Accounts {
  private readonly db;
  // Challenges disappear on restart. The rolling mail budget survives it.
  private readonly challenges = new Map<string, {
    email: string; digest: Buffer; expires: number; attempts: number;
  }>();

  constructor(private options: AccountOptions, private now: () => number) {
    if (options.file !== ':memory:') mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(options.file);
    if (options.file !== ':memory:') chmodSync(options.file, 0o600);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        can_host INTEGER NOT NULL DEFAULT 0,
        admin INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sessions (
        digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
        expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sends (recipient TEXT, network TEXT, sent INTEGER);
    `);
  }

  close() { this.db.close(); }

  async requestCode(raw: unknown, ip: string) {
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
    if (Number(counts.total) >= 95 || Number(counts.mailbox) >= 5 ||
        Number(counts.source) >= 15 || (counts.last != null && Number(counts.last) > now - 60000)) {
      throw new AccountError(429, 'Too many code requests. Wait a while before trying again.');
    }
    this.db.prepare('INSERT INTO sends VALUES (?,?,?)').run(recipient, network, now);
    const id = token();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    try {
      await sendSignupCode(this.options.send, email, code, randomUUID());
    } catch {
      throw new AccountError(503, 'Email delivery failed. Try again later.');
    }
    for (const [key, entry] of this.challenges) {
      if (entry.email === email) this.challenges.delete(key);
    }
    this.challenges.set(id, {
      email, digest: Buffer.from(hash(id + code), 'hex'),
      expires: this.now() + 600000, attempts: 5,
    });
    return id;
  }

  // Live rooms are ephemeral. A launcher only has a room token, so associate
  // each membership with the issuing login session until logout or expiry.
  private readonly owners = new Map<string, Map<string, string>>();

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
    if (user) this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(user.id);
    else this.db.prepare('DELETE FROM sessions WHERE digest = ?').run(this.sessionHash(req) ?? '');
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: isRequestSecure(req) });
  }

  verify(req: Request, res: Response) {
    const { challenge, code } = req.body ?? {};
    const entry = this.challenges.get(challenge);
    const invalid = new AccountError(400, 'Invalid or expired code. Use the latest email or request a new code.');
    if (!entry || entry.expires <= this.now()) throw invalid;
    if (--entry.attempts === 0) this.challenges.delete(challenge);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
        !timingSafeEqual(entry.digest, Buffer.from(hash(challenge + code), 'hex'))) throw invalid;
    this.challenges.delete(challenge);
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
    const result = this.db.prepare(`INSERT OR IGNORE INTO accounts
      (id,email,name) VALUES (?,?,?)`).run(id, entry.email, clean);
    if (!result.changes) throw new AccountError(409, 'Already registered. Sign in again.');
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
    return account(row);
  }
}
