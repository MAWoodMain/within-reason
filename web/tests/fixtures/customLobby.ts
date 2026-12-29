import { afterEach, vi } from 'vitest';
import { type RoomState } from '@within-reason/shared';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  vi.restoreAllMocks();
});

export function mockJsonFetch(status: number, body: unknown) {
  const spy = vi.fn<typeof fetch>(async () => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  globalThis.fetch = spy;
  return spy;
}

export function makeCustomRoomState(
  mutatorIds: string[] = [],
  enabledCustomUnits?: string[],
  modOptions: Record<string, string> = {},
): RoomState {
  return {
    roomId: 'custom-1',
    title: 'Test Room',
    mode: 'custom',
    createdAt: '2026-01-01T00:00:00.000Z',
    hasPasscode: true,
    replay: null,
    targetFrame: 0,
    maxAIsPerWorker: 24,
    slots: [],
    members: [],
    matchStatus: 'IDLE',
    customLobby: {
      title: 'Test Room',
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
      allyTeams: [],
      startBoxPresetIndex: null,
      modOptions,
      mapOptions: {},
      ...(enabledCustomUnits !== undefined ? { enabledCustomUnits } : {}),
      mutators: mutatorIds.map((id) => ({
        id,
        name: 'Within Reason Test Pack',
        fileName: `${id}.sdz`,
        sha256: 'abc',
        downloadUrl: `/api/mutators/${id}.sdz`,
        gameType: 'Beyond All Reason',
      })),
    },
  };
}

export function createStorageMock(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

export function makeRoleTestState(overrides: Partial<RoomState> = {}): RoomState {
  return {
    roomId: 'room-roles-1',
    title: 'Role Matrix Room',
    mode: 'custom',
    createdAt: '2026-12-20T00:00:00.000Z',
    hasPasscode: false,
    replay: null,
    targetFrame: 0,
    maxAIsPerWorker: 24,
    matchStatus: 'IDLE',
    slots: [
      {
        playerNum: 0,
        originalName: 'HostPlayer',
        teamId: 0,
        allyTeamId: 0,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'human',
        claimedByMemberId: 'm-host',
        claimedByName: 'HostPlayer',
      },
      {
        playerNum: 1,
        originalName: 'EditorPlayer',
        teamId: 1,
        allyTeamId: 0,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'human',
        claimedByMemberId: 'm-editor',
        claimedByName: 'EditorPlayer',
      },
      {
        playerNum: 2,
        originalName: 'RegularPlayer',
        teamId: 2,
        allyTeamId: 1,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'human',
        claimedByMemberId: 'm-player',
        claimedByName: 'RegularPlayer',
      },
      {
        playerNum: 3,
        originalName: 'BARb (hard)',
        teamId: 3,
        allyTeamId: 1,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'ai',
        aiShortName: 'BARb',
        aiKind: 'skirmish',
        aiOptions: { profile: 'hard' },
        claimedByMemberId: null,
        claimedByName: null,
      },
      {
        playerNum: 4,
        originalName: 'SpecEditor',
        teamId: 0,
        allyTeamId: null,
        originalStatus: 'spectator',
        lastCommandFrame: null,
        mode: 'spectator',
        claimedByMemberId: 'm-spec',
        claimedByName: 'SpecEditor',
      },
    ],
    members: [
      {
        memberId: 'm-host',
        displayName: 'HostPlayer',
        isHost: true,
        isEditor: false,
        ready: true,
        connected: true,
        claimedPlayerNum: 0,
      },
      {
        memberId: 'm-editor',
        displayName: 'EditorPlayer',
        isHost: false,
        isEditor: true,
        ready: true,
        connected: true,
        claimedPlayerNum: 1,
      },
      {
        memberId: 'm-player',
        displayName: 'RegularPlayer',
        isHost: false,
        isEditor: false,
        ready: true,
        connected: true,
        claimedPlayerNum: 2,
      },
      {
        memberId: 'm-spec',
        displayName: 'SpecEditor',
        isHost: false,
        isEditor: true,
        ready: true,
        connected: true,
        claimedPlayerNum: 4,
      },
      {
        memberId: 'm-unseated',
        displayName: 'UnseatedGuest',
        isHost: false,
        isEditor: false,
        ready: false,
        connected: true,
        claimedPlayerNum: null,
      },
      {
        memberId: 'm-unseated-ed',
        displayName: 'UnseatedEditor',
        isHost: false,
        isEditor: true,
        ready: false,
        connected: true,
        claimedPlayerNum: null,
      },
    ],
    customLobby: {
      title: 'Role Matrix Room',
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      gameMode: 'standard',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
      isFfa: false,
      allyTeams: [
        {
          allyTeamId: 0,
          name: 'Team 1',
          startBox: { left: 0, top: 0, right: 0.3, bottom: 1 },
        },
        {
          allyTeamId: 1,
          name: 'Team 2',
          startBox: { left: 0.7, top: 0, right: 1, bottom: 1 },
        },
      ],
      startBoxPresetIndex: null,
      modOptions: {},
      mapOptions: {},
    },
    ...overrides,
  };
}
