import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearSavedPasscode,
  COOKIE_MAX_AGE_SECONDS,
  getSavedPlayerPrefs,
  PLAYER_NAME_COOKIE,
  ROOM_PASSCODE_COOKIE,
  savePlayerPrefs,
} from '../src/cookies.js';

function createMockDocument(initialCookie = ''): {
  cookie: string;
  writes: string[];
} {
  const writes: string[] = [];
  let cookieJar: Record<string, string> = {};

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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('player preference cookies', () => {
  it('exports expected cookie constants', () => {
    expect(PLAYER_NAME_COOKIE).toBe('within_reason_player_name');
    expect(ROOM_PASSCODE_COOKIE).toBe('within_reason_room_passcode');
    expect(COOKIE_MAX_AGE_SECONDS).toBe(2592000);
  });

  it('parses and decodes saved player prefs from cookieSource', () => {
    const raw = [
      'other_cookie=ignored',
      `${PLAYER_NAME_COOKIE}_extra=nope`,
      `${PLAYER_NAME_COOKIE}=${encodeURIComponent('Cmdr Alpha=1; test')}`,
      `${ROOM_PASSCODE_COOKIE}=${encodeURIComponent('p@ss word/123')}`,
    ].join('; ');

    expect(getSavedPlayerPrefs(raw)).toEqual({
      displayName: 'Cmdr Alpha=1; test',
      passcode: 'p@ss word/123',
    });
  });

  it('returns empty strings when cookies are missing or malformed', () => {
    expect(getSavedPlayerPrefs('')).toEqual({ displayName: '', passcode: '' });
    expect(
      getSavedPlayerPrefs(
        `${PLAYER_NAME_COOKIE}=%E0%A4%A; ${ROOM_PASSCODE_COOKIE}=valid`,
      ),
    ).toEqual({
      displayName: '',
      passcode: 'valid',
    });
  });

  it('reads document.cookie when cookieSource is omitted and returns empty if document is undefined', () => {
    expect(getSavedPlayerPrefs()).toEqual({ displayName: '', passcode: '' });

    const mockDoc = createMockDocument(
      `${PLAYER_NAME_COOKIE}=Zaphod; ${ROOM_PASSCODE_COOKIE}=42`,
    );
    vi.stubGlobal('document', mockDoc);

    expect(getSavedPlayerPrefs()).toEqual({
      displayName: 'Zaphod',
      passcode: '42',
    });
  });

  it('saves trimmed non-empty prefs with 30-day Max-Age and omits Secure on http', () => {
    const mockDoc = createMockDocument();
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    savePlayerPrefs({
      displayName: '  Commander Bob  ',
      passcode: '  secret pass  ',
    });

    expect(mockDoc.writes).toEqual([
      `${PLAYER_NAME_COOKIE}=${encodeURIComponent('Commander Bob')}; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
      `${ROOM_PASSCODE_COOKIE}=${encodeURIComponent('secret pass')}; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    ]);
    expect(getSavedPlayerPrefs()).toEqual({
      displayName: 'Commander Bob',
      passcode: 'secret pass',
    });
  });

  it('includes Secure attribute when window.location.protocol is https:', () => {
    const mockDoc = createMockDocument();
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'https:' } });

    savePlayerPrefs({ displayName: 'Alice', passcode: 'hunter2' });
    expect(mockDoc.writes).toEqual([
      `${PLAYER_NAME_COOKIE}=Alice; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE_SECONDS}; Secure`,
      `${ROOM_PASSCODE_COOKIE}=hunter2; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE_SECONDS}; Secure`,
    ]);

    clearSavedPasscode();
    expect(mockDoc.writes[2]).toBe(
      `${ROOM_PASSCODE_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax; Secure`,
    );
  });

  it('skips empty or omitted fields in savePlayerPrefs', () => {
    const mockDoc = createMockDocument();
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    savePlayerPrefs({ displayName: '   ', passcode: undefined });
    expect(mockDoc.writes).toEqual([]);

    savePlayerPrefs({ displayName: 'SoloName' });
    expect(mockDoc.writes).toHaveLength(1);
    expect(mockDoc.writes[0]).toContain(`${PLAYER_NAME_COOKIE}=SoloName`);
  });

  it('clearSavedPasscode expires only passcode cookie and keeps displayName', () => {
    const mockDoc = createMockDocument(
      `${PLAYER_NAME_COOKIE}=Alice; ${ROOM_PASSCODE_COOKIE}=oldpass`,
    );
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    clearSavedPasscode();

    expect(mockDoc.writes).toEqual([
      `${ROOM_PASSCODE_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`,
    ]);
    expect(getSavedPlayerPrefs()).toEqual({
      displayName: 'Alice',
      passcode: '',
    });
  });
});
