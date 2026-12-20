export const PLAYER_NAME_STORAGE_KEY = 'within_reason_player_name';
export const PLAYER_NAME_COOKIE = 'within_reason_player_name';
export const ROOM_PASSCODE_COOKIE = 'within_reason_room_passcode';
export const MAX_PLAYER_NAME_LENGTH = 32;

let memoryFallbackName = '';
let memoryFallbackActive = false;
let memoryFallbackStorageRef: Storage | null = null;

function isHttpsProtocol(): boolean {
  return (
    typeof window !== 'undefined' && window.location?.protocol === 'https:'
  );
}

function safeDecodeCookieValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return '';
  }
}

function expireCookie(name: string): void {
  if (typeof document === 'undefined') return;
  const secureAttr = isHttpsProtocol() ? '; Secure' : '';
  document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secureAttr}`;
}

function parseLegacyCookies(cookieSource?: string): {
  hasPlayerName: boolean;
  rawPlayerName: string;
  hasPasscode: boolean;
} {
  const source =
    cookieSource !== undefined
      ? cookieSource
      : typeof document !== 'undefined'
        ? document.cookie
        : '';

  const result = {
    hasPlayerName: false,
    rawPlayerName: '',
    hasPasscode: false,
  };

  if (!source) {
    return result;
  }

  for (const part of source.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();

    if (name === PLAYER_NAME_COOKIE) {
      result.hasPlayerName = true;
      result.rawPlayerName = safeDecodeCookieValue(rawValue);
    } else if (name === ROOM_PASSCODE_COOKIE) {
      result.hasPasscode = true;
    }
  }

  return result;
}

function getStorageOrNull(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage !== null) {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function checkFallbackRef(storage: Storage | null): void {
  if (
    memoryFallbackActive &&
    storage !== null &&
    memoryFallbackStorageRef !== null &&
    storage !== memoryFallbackStorageRef
  ) {
    memoryFallbackActive = false;
    memoryFallbackName = '';
    memoryFallbackStorageRef = null;
  }
}

/**
 * Matches server `sanitizeDisplayName` rules:
 * strips TDF-unsafe characters, collapses whitespace, trims, and caps at 32 chars.
 */
export function sanitizePlayerName(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\0{};=[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PLAYER_NAME_LENGTH)
    .trim();
}

export function clearLegacyPasscodeCookie(): void {
  expireCookie(ROOM_PASSCODE_COOKIE);
}

export function savePlayerName(name: string): string {
  const cleaned = sanitizePlayerName(name);
  if (typeof document !== 'undefined') {
    const legacy = parseLegacyCookies();
    if (legacy.hasPlayerName) {
      expireCookie(PLAYER_NAME_COOKIE);
    }
    if (legacy.hasPasscode) {
      clearLegacyPasscodeCookie();
    }
  }
  if (!cleaned) {
    return '';
  }

  const storage = getStorageOrNull();
  if (storage) {
    try {
      storage.setItem(PLAYER_NAME_STORAGE_KEY, cleaned);
      memoryFallbackActive = false;
      memoryFallbackName = '';
      memoryFallbackStorageRef = null;
      return cleaned;
    } catch {
      // Fall back to in-memory storage when localStorage throws (e.g. SecurityError / quota)
      memoryFallbackActive = true;
      memoryFallbackName = cleaned;
      memoryFallbackStorageRef = storage;
      return cleaned;
    }
  }

  memoryFallbackActive = true;
  memoryFallbackName = cleaned;
  memoryFallbackStorageRef = null;
  return cleaned;
}

export function getSavedPlayerName(cookieSource?: string): string {
  const storage = getStorageOrNull();
  checkFallbackRef(storage);

  const legacy = parseLegacyCookies(cookieSource);
  if (cookieSource === undefined && legacy.hasPasscode) {
    clearLegacyPasscodeCookie();
  }

  if (storage) {
    try {
      const stored = storage.getItem(PLAYER_NAME_STORAGE_KEY);
      if (typeof stored === 'string') {
        const cleaned = sanitizePlayerName(stored);
        if (cleaned.length > 0) {
          if (cleaned !== stored) {
            try {
              storage.setItem(PLAYER_NAME_STORAGE_KEY, cleaned);
            } catch {
              // Ignore write error while reading
            }
          }
          if (cookieSource === undefined && legacy.hasPlayerName) {
            expireCookie(PLAYER_NAME_COOKIE);
          }
          return cleaned;
        }
      }
    } catch {
      if (memoryFallbackActive && memoryFallbackName) {
        return memoryFallbackName;
      }
    }
  }

  if (memoryFallbackActive && memoryFallbackName) {
    return memoryFallbackName;
  }

  if (legacy.hasPlayerName) {
    const migrated = sanitizePlayerName(legacy.rawPlayerName);
    if (migrated.length > 0) {
      return savePlayerName(migrated);
    }
    if (cookieSource === undefined) {
      expireCookie(PLAYER_NAME_COOKIE);
    }
  }

  return '';
}
