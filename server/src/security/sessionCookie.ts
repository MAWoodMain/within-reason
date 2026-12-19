import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export const HOST_SESSION_COOKIE = 'within_reason_host';
export const ROOM_SESSION_COOKIE = 'within_reason_room';

const DEFAULT_HOST_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const DEFAULT_ROOM_TTL_SECONDS = 12 * 60 * 60; // 12 hours

export interface HostSessionPayload {
  role: 'host';
  exp: number;
}

export interface RoomSessionPayload {
  role: 'member';
  roomId: string;
  token: string;
  exp: number;
}

export type SessionPayload = HostSessionPayload | RoomSessionPayload;

export function parseCookies(cookieHeader: string | undefined): Map<string, string> {
  const result = new Map<string, string>();
  if (!cookieHeader) {
    return result;
  }
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!name) continue;
    try {
      result.set(name, decodeURIComponent(rawVal));
    } catch {
      result.set(name, rawVal);
    }
  }
  return result;
}

export function isRequestSecure(req: Request): boolean {
  if (req.secure) {
    return true;
  }
  const forwardedProto = req.header('x-forwarded-proto');
  if (forwardedProto) {
    const first = forwardedProto.split(',')[0]?.trim().toLowerCase();
    return first === 'https';
  }
  return false;
}

/**
 * Stateless HMAC-SHA256 signed HttpOnly cookie signer bound to the instance's
 * hostSecret (changing the secret immediately invalidates all cookies).
 */
export class SessionCookieSigner {
  private readonly key: Buffer;

  constructor(hostSecret: string) {
    this.key = crypto
      .createHmac('sha256', hostSecret)
      .update('within-reason:session-cookie:v1')
      .digest();
  }

  sign(payload: SessionPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url',
    );
    const sig = crypto
      .createHmac('sha256', this.key)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  verify(rawValue: string | undefined): SessionPayload | null {
    if (!rawValue) return null;
    const dotIdx = rawValue.indexOf('.');
    if (dotIdx <= 0 || dotIdx !== rawValue.lastIndexOf('.')) {
      return null;
    }
    const encoded = rawValue.slice(0, dotIdx);
    const providedSig = rawValue.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', this.key)
      .update(encoded)
      .digest('base64url');

    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as Partial<SessionPayload>;
      if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
        return null;
      }
      if (parsed.role === 'host') {
        return { role: 'host', exp: parsed.exp };
      }
      if (
        parsed.role === 'member' &&
        typeof parsed.roomId === 'string' &&
        parsed.roomId.length > 0 &&
        typeof parsed.token === 'string' &&
        parsed.token.length > 0
      ) {
        return {
          role: 'member',
          roomId: parsed.roomId,
          token: parsed.token,
          exp: parsed.exp,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  setHostCookie(
    req: Request,
    res: Response,
    ttlSeconds = DEFAULT_HOST_TTL_SECONDS,
  ): void {
    const token = this.sign({
      role: 'host',
      exp: Date.now() + ttlSeconds * 1000,
    });
    this.appendCookie(res, HOST_SESSION_COOKIE, token, ttlSeconds, isRequestSecure(req));
  }

  setRoomCookie(
    req: Request,
    res: Response,
    roomId: string,
    memberToken: string,
    ttlSeconds = DEFAULT_ROOM_TTL_SECONDS,
  ): void {
    const token = this.sign({
      role: 'member',
      roomId,
      token: memberToken,
      exp: Date.now() + ttlSeconds * 1000,
    });
    this.appendCookie(res, ROOM_SESSION_COOKIE, token, ttlSeconds, isRequestSecure(req));
  }

  clearRoomCookie(req: Request, res: Response): void {
    this.appendCookie(res, ROOM_SESSION_COOKIE, '', 0, isRequestSecure(req));
  }

  clearCookies(req: Request, res: Response): void {
    const secure = isRequestSecure(req);
    this.appendCookie(res, HOST_SESSION_COOKIE, '', 0, secure);
    this.appendCookie(res, ROOM_SESSION_COOKIE, '', 0, secure);
  }

  hasValidHostCookie(req: Request): boolean {
    const cookies = parseCookies(req.headers.cookie);
    const payload = this.verify(cookies.get(HOST_SESSION_COOKIE));
    return payload?.role === 'host';
  }

  getRoomCookie(req: Request): RoomSessionPayload | null {
    const cookies = parseCookies(req.headers.cookie);
    const payload = this.verify(cookies.get(ROOM_SESSION_COOKIE));
    return payload?.role === 'member' ? payload : null;
  }

  private appendCookie(
    res: Response,
    name: string,
    value: string,
    maxAgeSeconds: number,
    secure: boolean,
  ): void {
    const parts = [
      `${name}=${encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    ];
    if (secure) {
      parts.push('Secure');
    }
    res.append('Set-Cookie', parts.join('; '));
  }
}
