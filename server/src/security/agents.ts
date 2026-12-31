import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { allowedScopes, type AgentInfo, type Scope, type PlayerAccount } from '@within-reason/shared';

const day = 86400000;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const validScopes = (list: unknown, allowed: Scope[]): list is Scope[] =>
  Array.isArray(list) && list.length <= allowed.length && new Set(list).size === list.length &&
  list.every(scope => allowed.includes(scope));

type Pending = { name: string; until: number; device: string; agent?: string; denied?: boolean; next: number };
type Row = Record<string, unknown>;

export class AgentAccess {
  // Verification codes and device secrets are short lived. Restart cancels
  // outstanding requests. Completed installations survive a lobby handoff.
  private pending = new Map<string, Pending>();
  constructor(private db: DatabaseSync, private now: () => number) {
    db.exec(`CREATE TABLE IF NOT EXISTS agents(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL, digest TEXT UNIQUE, created INTEGER, expires INTEGER,
      lastUsed INTEGER, approved TEXT, scopes TEXT, revision INTEGER DEFAULT 1);
      CREATE INDEX IF NOT EXISTS agent_owner ON agents(owner);
      CREATE TABLE IF NOT EXISTS agent_events(
        seq INTEGER PRIMARY KEY, at INTEGER, agent TEXT, actor TEXT, action TEXT, result INTEGER, detail TEXT);
      CREATE TRIGGER IF NOT EXISTS forget_agent_actor AFTER DELETE ON accounts
        BEGIN UPDATE agent_events SET actor='deleted' WHERE actor=OLD.id; END;`);
  }

  audit(agent: string, actor: string, action: string, result: number, detail = '') {
    this.db.prepare('INSERT INTO agent_events(at,agent,actor,action,result,detail) VALUES(?,?,?,?,?,?)')
      .run(this.now(), agent, actor, action, result, detail);
    this.db.exec('DELETE FROM agent_events WHERE seq <= (SELECT max(seq)-10000 FROM agent_events)');
  }

  events(before: number) {
    return this.db.prepare('SELECT * FROM agent_events WHERE seq < ? ORDER BY seq DESC LIMIT 100').all(before);
  }

  private prune() {
    for (const [code, request] of this.pending) if (request.until <= this.now()) this.pending.delete(code);
    this.db.prepare('DELETE FROM agents WHERE expires<=? OR (digest IS NULL AND created<=?)')
      .run(this.now(), this.now() - 600000);
  }

  start(name: unknown) {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,47}$/.test(name)) return 400;
    this.prune();
    if (this.pending.size >= 256) return 429;
    const device = secret();
    let code: string;
    do {
      code = Array.from(randomBytes(8), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
    } while (this.pending.has(code));
    this.pending.set(code, { name, until: this.now() + 600000, device: hash(device), next: 0 });
    return { code: code.slice(0, 4) + '-' + code.slice(4), device, interval: 5, expiresIn: 600 };
  }

  review(body: Record<string, unknown>, user: PlayerAccount) {
    const code = typeof body.code === 'string' ? body.code.replace('-', '').trim().toUpperCase() : '';
    const request = this.pending.get(code);
    if (!request || request.until <= this.now() || request.denied || request.agent) return 404;
    const allowed = allowedScopes(user);
    if (body.action === 'inspect') return { name: request.name, until: request.until, allowed, owner: user.id };
    if (body.owner !== user.id) return 409;
    if (body.action === 'deny') {
      request.denied = true;
      this.audit('', user.id, 'deny', 200);
      return { denied: true };
    }
    if (body.action !== 'approve' || !validScopes(body.scopes, allowed) || !body.scopes.length ||
        typeof body.days !== 'number' || ![1, 7, 30].includes(body.days)) return 400;
    this.prune();
    if (Number(this.db.prepare('SELECT count(*) n FROM agents WHERE owner=?').get(user.id)?.n) >= 20) return 409;
    const id = randomUUID();
    const grants = JSON.stringify(body.scopes);
    this.db.prepare('INSERT INTO agents(id,owner,name,created,expires,approved,scopes) VALUES(?,?,?,?,?,?,?)')
      .run(id, user.id, request.name, this.now(), this.now() + body.days * day, grants, grants);
    request.agent = id;
    this.audit(id, user.id, 'approve', 200, body.scopes.join(', '));
    return { approved: true };
  }

  poll(device: unknown) {
    if (typeof device !== 'string' || device.length !== 43) return 400;
    const digest = hash(device);
    for (const [code, pending] of this.pending) {
      if (pending.device !== digest) continue;
      if (pending.until <= this.now()) return 410;
      if (pending.denied) return 403;
      if (pending.next > this.now()) return 429;
      pending.next = this.now() + 4500;
      if (!pending.agent) return 202;
      this.pending.delete(code);
      const token = 'wr1_' + secret();
      if (!this.db.prepare('UPDATE agents SET digest=? WHERE id=? AND digest IS NULL')
        .run(hash(token), pending.agent).changes) return 410;
      return { token, id: pending.agent };
    }
    return 410;
  }

  private decode(row: Row): AgentInfo {
    const allowed = allowedScopes({ admin: row.admin === 1, can_host: row.can_host === 1 });
    const ceiling: Scope[] = JSON.parse(String(row.approved));
    const enabled: Scope[] = JSON.parse(String(row.scopes));
    const approved = allowed.filter(scope => ceiling.includes(scope));
    const scopes = approved.filter(scope => enabled.includes(scope));
    return { id: String(row.id), owner: String(row.owner), name: String(row.name), created: Number(row.created),
      expires: Number(row.expires), lastUsed: row.lastUsed == null ? null : Number(row.lastUsed),
      revision: Number(row.revision), approved, scopes };
  }
  private select = 'SELECT agents.*, accounts.admin, accounts.can_host FROM agents JOIN accounts ON accounts.id=agents.owner';
  list(owner?: string) {
    this.prune();
    return this.db.prepare(this.select + ' WHERE (? IS NULL OR owner=?) ORDER BY created DESC')
      .all(owner ?? null, owner ?? null).map(row => this.decode(row));
  }
  monitorGrants() {
    const now = this.now();
    const agents = this.db.prepare(this.select + ' WHERE admin=1 AND expires>? AND digest IS NOT NULL').all(now)
      .map(row => ({ ...this.decode(row), digest: String(row.digest), actor: 'agent ' + String(row.id) }));
    const sessions = this.db.prepare(`SELECT digest, account_id, expires FROM sessions
      JOIN accounts ON accounts.id=sessions.account_id WHERE admin=1 AND expires>?`).all(now)
      .map(row => ({ owner: String(row.account_id), digest: String(row.digest), expires: Number(row.expires),
        actor: 'admin ' + hash(String(row.account_id)).slice(0,12),
        scopes: ['health.read','history.read','events.read','monitor.manage','automation.request','automation.manage','automation.approve','releases.deploy','releases.rollback'] }));
    return [...agents,...sessions];
  }
  authenticate(token: string) {
    if (!/^wr1_[A-Za-z0-9_-]{43}$/.test(token)) return;
    const row = this.db.prepare(this.select + ' WHERE digest=? AND expires>?').get(hash(token), this.now());
    if (!row) return;
    const agent = this.decode(row);
    this.db.prepare('UPDATE agents SET lastUsed=? WHERE id=?').run(this.now(), agent.id);
    return { agent, admin: row.admin === 1, can_host: row.can_host === 1 };
  }
  change(body: Record<string, unknown>, actor: string, ownOnly = false) {
    if (typeof body.id !== 'string') return 400;
    const row = this.db.prepare(this.select + ' WHERE agents.id=?').get(body.id);
    if (!row || (ownOnly && row.owner !== actor)) return 404;
    const info = this.decode(row);
    if (body.revision !== info.revision) return 409;
    if (body.action === 'revoke') {
      this.db.prepare('DELETE FROM agents WHERE id=?').run(info.id);
    } else if (!ownOnly && body.action === 'permissions' && validScopes(body.scopes, info.approved)) {
      this.db.prepare('UPDATE agents SET scopes=?,revision=revision+1 WHERE id=?')
        .run(JSON.stringify(body.scopes), info.id);
    } else return 400;
    this.audit(info.id, actor, body.action, 200, body.action === 'permissions' ? (body.scopes as Scope[]).join(', ') : '');
    return 200;
  }
  revokeAll(id: string) {
    this.db.prepare('DELETE FROM agents WHERE owner=?').run(id);
    this.audit('', id, 'sign out everywhere', 200);
  }
  // Never regain an old grant automatically after a role is removed and later restored.
  reconcile(user: PlayerAccount) {
    for (const info of this.list(user.id)) {
      const result = this.db.prepare('UPDATE agents SET approved=?,scopes=?,revision=revision+1 WHERE id=? AND approved<>?')
        .run(JSON.stringify(info.approved), JSON.stringify(info.scopes), info.id, JSON.stringify(info.approved));
      if (result.changes) this.audit(info.id, 'account policy', 'permissions', 200, info.scopes.join(', '));
    }
  }
}
