import crypto from 'node:crypto';

export const ROOM_ACCESS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface StoredRoomMembership {
  roomId: string;
  memberId: string;
  token: string;
  authenticatedAt: number;
  expiresAt: number;
}

export interface BrowserSessionStoreOptions {
  now?: () => number;
  maxAgeMs?: number;
}

/**
 * Server-side registry of per-room member credentials keyed by an opaque
 * browser session ID. Memberships enforce a strict non-renewing deadline
 * (default 24 hours from authentication) that is never extended by reads.
 */
export class BrowserSessionStore {
  onChange?: (roomId: string) => void;
  private readonly now: () => number;
  private readonly maxAgeMs: number;
  private readonly sessions = new Map<string, Map<string, StoredRoomMembership>>();

  constructor(options?: BrowserSessionStoreOptions) {
    this.now = options?.now ?? (() => Date.now());
    this.maxAgeMs = options?.maxAgeMs ?? ROOM_ACCESS_MAX_AGE_MS;
  }

  checkpoint(roomId: string) {
    const members = new Map<string, StoredRoomMembership>();
    for (const [id, rooms] of this.sessions) {
      const member = rooms.get(roomId);
      if (member && member.expiresAt > this.now()) members.set(id, member);
    }
    return members;
  }

  restore(members: Map<string, StoredRoomMembership>) {
    for (const [id, member] of members) {
      if (member.expiresAt <= this.now()) continue;
      const rooms = this.sessions.get(id) ?? new Map<string, StoredRoomMembership>();
      rooms.set(member.roomId, member);
      this.sessions.set(id, rooms);
    }
  }

  findSession(roomId: string, memberId: string): string | undefined {
    for (const [id, rooms] of this.sessions) {
      const membership = rooms.get(roomId);
      if (membership?.memberId === memberId && membership.expiresAt > this.now()) return id;
    }
  }

  createSessionId(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  setMembership(
    sessionId: string,
    roomId: string,
    memberId: string,
    token: string,
    expiresAt?: number,
  ): StoredRoomMembership {
    const authenticatedAt = this.now();
    const resolvedExpiresAt =
      typeof expiresAt === 'number' && Number.isFinite(expiresAt)
        ? expiresAt
        : authenticatedAt + this.maxAgeMs;

    const membership: StoredRoomMembership = {
      roomId,
      memberId,
      token,
      authenticatedAt,
      expiresAt: resolvedExpiresAt,
    };

    let rooms = this.sessions.get(sessionId);
    if (!rooms) {
      rooms = new Map();
      this.sessions.set(sessionId, rooms);
    }
    rooms.set(roomId, membership);
    this.onChange?.(roomId);
    return { ...membership };
  }

  getMembership(sessionId: string, roomId: string): StoredRoomMembership | null {
    if (!sessionId || !roomId) {
      return null;
    }
    const rooms = this.sessions.get(sessionId);
    if (!rooms) {
      return null;
    }
    const membership = rooms.get(roomId);
    if (!membership) {
      return null;
    }
    if (this.now() >= membership.expiresAt) {
      rooms.delete(roomId);
      if (rooms.size === 0) {
        this.sessions.delete(sessionId);
      }
      return null;
    }
    return { ...membership };
  }

  listMemberships(sessionId: string): StoredRoomMembership[] {
    if (!sessionId) {
      return [];
    }
    const rooms = this.sessions.get(sessionId);
    if (!rooms) {
      return [];
    }
    const currentNow = this.now();
    const active: StoredRoomMembership[] = [];
    for (const [roomId, membership] of rooms.entries()) {
      if (currentNow >= membership.expiresAt) {
        rooms.delete(roomId);
      } else {
        active.push({ ...membership });
      }
    }
    if (rooms.size === 0) {
      this.sessions.delete(sessionId);
    }
    return active;
  }

  removeMembership(sessionId: string, roomId: string): void {
    if (!sessionId || !roomId) {
      return;
    }
    const rooms = this.sessions.get(sessionId);
    if (!rooms) {
      return;
    }
    if (rooms.delete(roomId)) this.onChange?.(roomId);
    if (rooms.size === 0) {
      this.sessions.delete(sessionId);
    }
  }

  revokeMember(roomId: string, memberId: string): void {
    if (!roomId || !memberId) {
      return;
    }
    for (const [sessionId, rooms] of this.sessions.entries()) {
      const membership = rooms.get(roomId);
      if (membership && membership.memberId === memberId) {
        rooms.delete(roomId);
        this.onChange?.(roomId);
        if (rooms.size === 0) {
          this.sessions.delete(sessionId);
        }
      }
    }
  }

  revokeRoom(roomId: string): void {
    if (!roomId) {
      return;
    }
    for (const [sessionId, rooms] of this.sessions.entries()) {
      if (rooms.delete(roomId) && rooms.size === 0) {
        this.sessions.delete(sessionId);
      }
    }
  }
}
