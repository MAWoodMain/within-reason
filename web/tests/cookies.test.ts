import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearLegacyPasscodeCookie,
  getSavedPlayerName,
  PLAYER_NAME_COOKIE,
  PLAYER_NAME_STORAGE_KEY,
  ROOM_PASSCODE_COOKIE,
  sanitizePlayerName,
  savePlayerName,
} from '../src/cookies.js';

function createMockDocument(initialCookie = ''): {
  cookie: string;
  writes: string[];
} {
  const writes: string[] = [];
  const cookieJar: Record<string, string> = {};

  if (initialCookie) {
    for (const part of initialCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        cookieJar[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
      }
    }
  }

  return {
    writes,
    get cookie(): string {
      return Object.entries(cookieJar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    },
    set cookie(assignment: string) {
      writes.push(assignment);
      const [pair, ...attrs] = assignment.split(';').map((s) => s.trim());
      if (!pair) return;
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) return;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      const isExpired = attrs.some((a) => a.toLowerCase() === 'max-age=0');
      if (isExpired) {
        delete cookieJar[name];
      } else {
        cookieJar[name] = val;
      }
    },
  };
}

function createMockLocalStorage(options?: {
  initial?: Record<string, string>;
  throwOnSet?: Error;
  throwOnGet?: Error;
}): Storage {
  const store = new Map<string, string>(Object.entries(options?.initial ?? {}));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      if (options?.throwOnGet) throw options.throwOnGet;
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (options?.throwOnSet) throw options.throwOnSet;
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('player name preferences and legacy cookie migration', () => {
  it('exports expected storage and legacy cookie constants', () => {
    expect(PLAYER_NAME_STORAGE_KEY).toBe('within_reason_player_name');
    expect(PLAYER_NAME_COOKIE).toBe('within_reason_player_name');
    expect(ROOM_PASSCODE_COOKIE).toBe('within_reason_room_passcode');
  });

  it('sanitizes player names using server 32-char rules', () => {
    expect(sanitizePlayerName('  Cmdr   Alpha  ')).toBe('Cmdr Alpha');
    expect(sanitizePlayerName('Bob{test};=[1]\r\n')).toBe('Bobtest1');
    expect(sanitizePlayerName('A'.repeat(50))).toBe('A'.repeat(32));
    expect(sanitizePlayerName('   ;={}   ')).toBe('');
  });

  it('saves and reads player name from localStorage with no expiry and clears legacy cookies', () => {
    const storage = createMockLocalStorage();
    const mockDoc = createMockDocument(
      `${PLAYER_NAME_COOKIE}=OldName; ${ROOM_PASSCODE_COOKIE}=oldsecret`,
    );
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    const saved = savePlayerName('  Commander Bob  ');
    expect(saved).toBe('Commander Bob');
    expect(storage.getItem(PLAYER_NAME_STORAGE_KEY)).toBe('Commander Bob');
    expect(getSavedPlayerName()).toBe('Commander Bob');

    // Both legacy cookies expired, passcode never persisted
    expect(mockDoc.cookie).not.toContain(ROOM_PASSCODE_COOKIE);
    expect(mockDoc.cookie).not.toContain(PLAYER_NAME_COOKIE);
    expect(storage.getItem(ROOM_PASSCODE_COOKIE)).toBeNull();
  });

  it('migrates valid legacy within_reason_player_name cookie into localStorage with 32-char sanitization and clears legacy passcode cookie', () => {
    const storage = createMockLocalStorage();
    const rawName = `  Commander   ${'X'.repeat(40)}{bad};=  `;
    const mockDoc = createMockDocument(
      `${PLAYER_NAME_COOKIE}=${encodeURIComponent(rawName)}; ${ROOM_PASSCODE_COOKIE}=hunter2`,
    );
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'https:' } });

    const expected = sanitizePlayerName(rawName);
    expect(expected.length).toBe(32);

    expect(getSavedPlayerName()).toBe(expected);
    expect(storage.getItem(PLAYER_NAME_STORAGE_KEY)).toBe(expected);
    expect(mockDoc.cookie).not.toContain(PLAYER_NAME_COOKIE);
    expect(mockDoc.cookie).not.toContain(ROOM_PASSCODE_COOKIE);
    expect(mockDoc.writes.some((w) => w.includes('; Secure'))).toBe(true);
  });

  it('clears within_reason_room_passcode cookie on clearLegacyPasscodeCookie()', () => {
    const mockDoc = createMockDocument(
      `${ROOM_PASSCODE_COOKIE}=secret123; other=keep`,
    );
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'https:' } });

    clearLegacyPasscodeCookie();

    expect(mockDoc.writes).toEqual([
      `${ROOM_PASSCODE_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax; Secure`,
    ]);
    expect(mockDoc.cookie).toBe('other=keep');
  });

  it('falls back cleanly to in-memory storage when localStorage.setItem throws SecurityError', () => {
    const secErr = Object.assign(new Error('Storage blocked'), {
      name: 'SecurityError',
    });
    const storage = createMockLocalStorage({ throwOnSet: secErr });
    const mockDoc = createMockDocument();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    expect(savePlayerName('  SafePilot  ')).toBe('SafePilot');
    expect(getSavedPlayerName()).toBe('SafePilot');
  });

  it('migrates legacy cookie to in-memory fallback when localStorage.setItem throws SecurityError', () => {
    const secErr = Object.assign(new Error('Storage blocked'), {
      name: 'SecurityError',
    });
    const storage = createMockLocalStorage({ throwOnSet: secErr });
    const mockDoc = createMockDocument(
      `${PLAYER_NAME_COOKIE}=LegacyAce; ${ROOM_PASSCODE_COOKIE}=oldpass`,
    );
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    expect(getSavedPlayerName()).toBe('LegacyAce');
    expect(mockDoc.cookie).not.toContain(ROOM_PASSCODE_COOKIE);
    expect(getSavedPlayerName()).toBe('LegacyAce');
  });

  it('ignores malformed legacy cookie values safely', () => {
    const storage = createMockLocalStorage();
    const mockDoc = createMockDocument(
      `${PLAYER_NAME_COOKIE}=%E0%A4%A; ${ROOM_PASSCODE_COOKIE}=stale`,
    );
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    expect(getSavedPlayerName()).toBe('');
    expect(mockDoc.cookie).not.toContain(ROOM_PASSCODE_COOKIE);
  });
});
