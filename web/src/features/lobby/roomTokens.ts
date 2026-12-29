import type { AuthSession } from '../../components/CreateRoom.js';

const LEGACY_SESSION_STORAGE_KEY = 'within-reason:active-session';
const ROOM_TOKENS_STORAGE_KEY = 'within-reason:room-tokens';

interface StoredRoomToken {
  roomId: string;
  memberId: string;
  token: string;
  displayName: string;
}

export function clearLegacyAuthoritySession(): void {
  try {
    window.sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}

function readStoredRoomTokens(): Record<string, StoredRoomToken> {
  try {
    const raw = window.sessionStorage.getItem(ROOM_TOKENS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, StoredRoomToken> = {};
    for (const [roomId, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Partial<StoredRoomToken>;
      if (
        typeof entry.memberId === 'string' &&
        typeof entry.token === 'string'
      ) {
        out[roomId] = {
          roomId,
          memberId: entry.memberId,
          token: entry.token,
          displayName:
            typeof entry.displayName === 'string'
              ? entry.displayName
              : 'Player',
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSavedRoomToken(roomId: string): StoredRoomToken | null {
  const all = readStoredRoomTokens();
  return all[roomId] ?? null;
}

export function saveRoomToken(session: AuthSession): void {
  if (!session.token) return;
  try {
    const all = readStoredRoomTokens();
    all[session.roomId] = {
      roomId: session.roomId,
      memberId: session.memberId,
      token: session.token,
      displayName: session.displayName,
    };
    window.sessionStorage.setItem(ROOM_TOKENS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota / private-browsing failures
  }
}

export function removeSavedRoomToken(roomId: string): void {
  try {
    const all = readStoredRoomTokens();
    if (roomId in all) {
      delete all[roomId];
      if (Object.keys(all).length === 0) {
        window.sessionStorage.removeItem(ROOM_TOKENS_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(
          ROOM_TOKENS_STORAGE_KEY,
          JSON.stringify(all),
        );
      }
    }
  } catch {
    // Ignore storage failures
  }
}
