export const PLAYER_NAME_COOKIE = 'within_reason_player_name';
export const ROOM_PASSCODE_COOKIE = 'within_reason_room_passcode';
export const COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface SavedPlayerPrefs {
  displayName: string;
  passcode: string;
}

function isHttpsProtocol(): boolean {
  return typeof window !== 'undefined' && window.location?.protocol === 'https:';
}

function safeDecodeCookieValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return '';
  }
}

export function getSavedPlayerPrefs(cookieSource?: string): SavedPlayerPrefs {
  const source =
    cookieSource !== undefined
      ? cookieSource
      : typeof document !== 'undefined'
        ? document.cookie
        : '';

  const prefs: SavedPlayerPrefs = {
    displayName: '',
    passcode: '',
  };

  if (!source) {
    return prefs;
  }

  for (const part of source.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();

    if (name === PLAYER_NAME_COOKIE) {
      prefs.displayName = safeDecodeCookieValue(rawValue);
    } else if (name === ROOM_PASSCODE_COOKIE) {
      prefs.passcode = safeDecodeCookieValue(rawValue);
    }
  }

  return prefs;
}

export function savePlayerPrefs(prefs: {
  displayName?: string;
  passcode?: string;
}): void {
  if (typeof document === 'undefined') return;
  const secureAttr = isHttpsProtocol() ? '; Secure' : '';
  const attrs = `Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE_SECONDS}${secureAttr}`;

  if (typeof prefs.displayName === 'string') {
    const trimmedName = prefs.displayName.trim();
    if (trimmedName.length > 0) {
      document.cookie = `${PLAYER_NAME_COOKIE}=${encodeURIComponent(trimmedName)}; ${attrs}`;
    }
  }

  if (typeof prefs.passcode === 'string') {
    const trimmedPasscode = prefs.passcode.trim();
    if (trimmedPasscode.length > 0) {
      document.cookie = `${ROOM_PASSCODE_COOKIE}=${encodeURIComponent(trimmedPasscode)}; ${attrs}`;
    }
  }
}

export function clearSavedPasscode(): void {
  if (typeof document === 'undefined') return;
  const secureAttr = isHttpsProtocol() ? '; Secure' : '';
  document.cookie = `${ROOM_PASSCODE_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureAttr}`;
}
