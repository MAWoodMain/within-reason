import type {
  InfrastructureChange,
  InfrastructureStatus,
  AdminAnalyticsSummary,
  AdminDeploymentVersion,
  AdminLiveRoomsResponse,
  AdminMatchDetailResponse,
  AdminMatchesListResponse,
  AdminMatchesQuery,
  AiKind,
  ApplyPresetMessage,
  BarMapCatalogEntry,
  MapTerrainMetadata,
  BarModOptionsCatalog,
  BarMutatorCatalogEntry,
  BarMutatorUnitSummary,
  BrowserRoomMembershipSummary,
  ClientWsMessage,
  CustomAllyTeamConfig,
  CustomGameMode,
  FactionChoice,
  LaunchPayload,
  LobbyChatMessage,
  LobbyPreset,
  LobbyPresetBot,
  MatchArchiveMeta,
  MatchArchiveStorageStats,
  MatchBugReport,
  MatchInterviewDifficulty,
  MatchInterviewSubmission,
  MatchPatchRequest,
  MatchStatus,
  MatchTelemetry,
  MobaLaneRole,
  MutatorCatalogResponse,
  PublicRoomsListResponse,
  ReplayPreviewData,
  ReplayServiceStatus,
  ReplaySettings,
  RoomState,
  ServerCapacityInfo,
  ServerWsMessage,
  StartBoxRect,
  StartPosType,
  TierStartConfig,
} from '@within-reason/shared';

export interface AuthRoomSession {
  roomId: string;
  memberId: string;
  token: string;
  isHost: boolean;
  displayName: string;
}

export interface AuthStatusResponse {
  missingDesktopFeatures?: string[];
  privacy?: import('@within-reason/shared').PrivacyStatus;
  accountsEnabled?: boolean;
  account?: import('@within-reason/shared').PlayerAccount | null;
  authenticated: boolean;
  role: 'host' | 'none';
  showLightweightLauncher?: boolean;
  downloadsUnlocked: boolean;
  roomMemberships?: Record<string, BrowserRoomMembershipSummary>;
  roomSession?: AuthRoomSession;
}

export interface HostLoginResponse extends AuthStatusResponse {
  ok: boolean;
}

export interface CreateRoomResponse {
  roomId: string;
  hostToken: string;
  memberId: string;
  state: RoomState;
}

export interface JoinRoomResponse {
  memberId: string;
  joinToken: string;
  state: RoomState;
  joinedAsSpectator?: boolean;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(
    code: string,
    message: string,
    status: number,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  if (text.length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new ApiError('HTTP_ERROR', `Request failed (${res.status})`, res.status);
      }
      throw new ApiError('INVALID_RESPONSE', 'Server returned invalid JSON', res.status);
    }
  }

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      error?: unknown;
      message?: unknown;
      retryAfterSeconds?: unknown;
    };
    const code = typeof errObj.error === 'string' ? errObj.error : 'HTTP_ERROR';
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Request failed with status ${res.status}`;
    const retryAfterSeconds =
      typeof errObj.retryAfterSeconds === 'number' &&
      Number.isFinite(errObj.retryAfterSeconds)
        ? errObj.retryAfterSeconds
        : undefined;
    throw new ApiError(code, message, res.status, retryAfterSeconds);
  }

  return data as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<AuthStatusResponse>(res);
}

export async function loginHost(hostSecret: string): Promise<HostLoginResponse> {
  const res = await fetch('/api/auth/host', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ hostSecret }),
  });
  return parseJsonResponse<HostLoginResponse>(res);
}

export async function logoutAuth(): Promise<void> {
  const res = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  });
  await parseJsonResponse<{ ok?: boolean }>(res);
}

export async function leaveRoomSession(): Promise<void> {
  const res = await fetch('/api/auth/leave-room', {
    method: 'POST',
    credentials: 'same-origin',
  });
  await parseJsonResponse<{ ok?: boolean }>(res);
}

export async function fetchPublicRooms(): Promise<PublicRoomsListResponse> {
  const res = await fetch('/api/rooms', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<PublicRoomsListResponse>(res);
}

export async function fetchCapacity(): Promise<ServerCapacityInfo> {
  const res = await fetch('/api/capacity', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<ServerCapacityInfo>(res);
}

export async function leaveRoom(roomId: string, token?: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/leave`, {
    method: 'POST',
    credentials: 'same-origin',
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  await parseJsonResponse<{ ok?: boolean }>(res);
}

export async function closeRoom(roomId: string, token?: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  await parseJsonResponse<{ ok?: boolean }>(res);
}

export async function createRoom(params: {
  hostSecret?: string;
  passcode?: string;
  title?: string;
  hostName?: string;
  targetFrame?: number;
  file?: File;
  replayUrl?: string;
}): Promise<CreateRoomResponse> {
  const hasSecret =
    typeof params.hostSecret === 'string' && params.hostSecret.length > 0;
  const passcode = params.passcode ?? '';

  if (params.file) {
    const form = new FormData();
    form.set('replay', params.file);
    form.set('passcode', passcode);
    if (params.title && params.title.trim().length > 0) {
      form.set('title', params.title.trim());
    }
    if (params.hostName && params.hostName.trim().length > 0) {
      form.set('hostName', params.hostName.trim());
    }
    if (params.targetFrame !== undefined) {
      form.set('targetFrame', String(params.targetFrame));
    }

    const headers: Record<string, string> = {};
    if (hasSecret) {
      headers['X-Host-Secret'] = params.hostSecret!;
    }

    const res = await fetch('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: form,
    });

    return parseJsonResponse<CreateRoomResponse>(res);
  }

  const payload: Record<string, unknown> = {
    passcode,
  };
  if (params.title && params.title.trim().length > 0) {
    payload.title = params.title.trim();
  }
  if (params.replayUrl !== undefined) {
    payload.replayUrl = params.replayUrl.trim();
  }
  if (params.hostName && params.hostName.trim().length > 0) {
    payload.hostName = params.hostName.trim();
  }
  if (params.targetFrame !== undefined) {
    payload.targetFrame = params.targetFrame;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (hasSecret) {
    headers['X-Host-Secret'] = params.hostSecret!;
  }

  const res = await fetch('/api/rooms', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(payload),
  });

  return parseJsonResponse<CreateRoomResponse>(res);
}

export async function replaceRoomReplay(params: {
  roomId: string;
  token?: string;
  targetFrame?: number;
  file?: File;
  replayUrl?: string;
}): Promise<{ state: RoomState }> {
  const endpoint = `/api/rooms/${encodeURIComponent(params.roomId)}/replay`;

  if (params.file) {
    const form = new FormData();
    form.set('replay', params.file);
    if (params.targetFrame !== undefined) {
      form.set('targetFrame', String(params.targetFrame));
    }

    const headers: Record<string, string> = {};
    if (params.token) {
      headers.Authorization = `Bearer ${params.token}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: form,
    });
    return parseJsonResponse<{ state: RoomState }>(res);
  }

  const payload: Record<string, unknown> = {};
  if (params.replayUrl !== undefined) {
    payload.replayUrl = params.replayUrl.trim();
  }
  if (params.targetFrame !== undefined) {
    payload.targetFrame = params.targetFrame;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.token) {
    headers.Authorization = `Bearer ${params.token}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ state: RoomState }>(res);
}

export async function createRoomWithFile(params: {
  hostSecret?: string;
  file: File;
  passcode?: string;
  title?: string;
  hostName?: string;
  targetFrame?: number;
}): Promise<CreateRoomResponse> {
  return createRoom(params);
}

export async function createRoomWithUrl(params: {
  hostSecret?: string;
  replayUrl: string;
  passcode?: string;
  title?: string;
  hostName?: string;
  targetFrame?: number;
}): Promise<CreateRoomResponse> {
  return createRoom(params);
}

export async function joinRoom(params: {
  roomId: string;
  passcode?: string;
  displayName: string;
  asSpectator?: boolean;
}): Promise<JoinRoomResponse> {
  const res = await fetch(
    `/api/rooms/${encodeURIComponent(params.roomId.trim())}/join`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        passcode: params.passcode ?? '',
        displayName: params.displayName.trim(),
        ...(params.asSpectator ? { asSpectator: true } : {}),
      }),
    },
  );

  return parseJsonResponse<JoinRoomResponse>(res);
}

export async function fetchRoomState(
  roomId: string,
  token?: string,
): Promise<{ state: RoomState }> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
    credentials: 'same-origin',
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  return parseJsonResponse<{ state: RoomState }>(res);
}

export async function fetchLaunchPayload(
  roomId: string,
  token?: string,
): Promise<LaunchPayload> {
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  const res = await fetch(
    `/api/rooms/${encodeURIComponent(roomId)}/launch${qs}`,
    {
      credentials: 'same-origin',
      headers: {
        'X-Within-Reason-Client': 'web-preview',
      },
    },
  );
  return parseJsonResponse<LaunchPayload>(res);
}

export async function fetchReplayPreview(
  roomId: string,
  token?: string,
): Promise<ReplayPreviewData> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/preview`, {
    credentials: 'same-origin',
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  return parseJsonResponse<ReplayPreviewData>(res);
}

export function buildMinimapImageUrl(roomId: string, token?: string): string {
  const base = `/api/rooms/${encodeURIComponent(roomId)}/minimap`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

export interface MapCatalogResponse {
  maps: BarMapCatalogEntry[];
  fetchedAt: number;
  source: 'remote' | 'local';
}

export async function fetchMapCatalog(): Promise<MapCatalogResponse> {
  const res = await fetch('/api/catalog/maps', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<MapCatalogResponse>(res);
}

export function getCatalogMinimapUrl(mapName: string, token?: string): string {
  const base = `/api/catalog/minimap?map=${encodeURIComponent(mapName)}`;
  return token ? `${base}&token=${encodeURIComponent(token)}` : base;
}

export async function fetchMapTerrain(mapName: string, token?: string, gameType?: string) {
  const query = new URLSearchParams({ map: mapName });
  if (gameType) query.set('gameType', gameType);
  const res = await fetch('/api/catalog/map-terrain?' + query, {
    credentials: 'same-origin',
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  return parseJsonResponse<MapTerrainMetadata>(res);
}

export function getCatalogHeightmapUrl(mapName: string, token?: string): string {
  const base = `/api/catalog/heightmap?map=${encodeURIComponent(mapName)}`;
  return token ? `${base}&token=${encodeURIComponent(token)}` : base;
}

export async function fetchModOptionsCatalog(
  gameType?: string,
): Promise<BarModOptionsCatalog> {
  const qs =
    gameType && gameType.trim().length > 0
      ? `?gameType=${encodeURIComponent(gameType.trim())}`
      : '';
  const res = await fetch(`/api/catalog/modoptions${qs}`, {
    credentials: 'same-origin',
  });
  return parseJsonResponse<BarModOptionsCatalog>(res);
}

export async function fetchMutatorCatalog(): Promise<MutatorCatalogResponse> {
  const res = await fetch('/api/catalog/mutators', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<MutatorCatalogResponse>(res);
}

export async function fetchCustomUnitsCatalog(
  mode?: CustomGameMode,
): Promise<{ units: BarMutatorUnitSummary[] }> {
  const qs = mode ? `?mode=${encodeURIComponent(mode)}` : '';
  const res = await fetch(`/api/catalog/custom-units${qs}`, {
    credentials: 'same-origin',
  });
  return parseJsonResponse<{ units: BarMutatorUnitSummary[] }>(res);
}

export async function fetchPresets(): Promise<LobbyPreset[]> {
  const res = await fetch('/api/presets', {
    credentials: 'same-origin',
  });
  const data = await parseJsonResponse<{ presets?: LobbyPreset[] }>(res);
  return Array.isArray(data.presets) ? data.presets : [];
}

export async function savePreset(params: {
  name: string;
  description?: string;
  mapName?: string;
  startPosType?: StartPosType;
  modOptions: Record<string, string>;
  startBoxes?: StartBoxRect[];
  bots?: LobbyPresetBot[];
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig | null;
}): Promise<LobbyPreset> {
  const res = await fetch('/api/presets', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponse<{ preset: LobbyPreset }>(res);
  return data.preset;
}

export async function deletePreset(id: string): Promise<void> {
  const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  await parseJsonResponse<{ ok?: boolean }>(res);
}

export async function importChobbyPresets(
  rawJson: Record<string, unknown>,
): Promise<{ imported: LobbyPreset[]; count: number }> {
  const res = await fetch('/api/presets/import-chobby', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ rawJson }),
  });
  return parseJsonResponse<{ imported: LobbyPreset[]; count: number }>(res);
}

export interface CreateCustomRoomBotInput {
  allyTeamId: number;
  aiShortName: string;
  aiVersion?: string;
  aiKind?: AiKind;
  aiOptions?: Record<string, string>;
  faction?: FactionChoice;
  handicap?: number;
  lane?: MobaLaneRole;
}

export interface CreateCustomRoomParams {
  enabledCustomUnits?: string[];
  hostSecret?: string;
  passcode?: string;
  hostName?: string;
  title?: string;
  mapName?: string;
  mapFileName?: string;
  gameType?: string;
  gameMode?: CustomGameMode;
  engineVersion?: string;
  startPosType?: StartPosType;
  allyTeams?: CustomAllyTeamConfig[];
  startBoxPresetIndex?: number | null;
  startBoxesSetEncoded?: string;
  modOptions?: Record<string, string>;
  presetName?: string;
  bots?: CreateCustomRoomBotInput[];
}

export async function createCustomRoom(
  params: CreateCustomRoomParams,
): Promise<CreateRoomResponse> {
  const payload: Record<string, unknown> = {
    mode: 'custom',
    passcode: params.passcode ?? '',
  };
  if (params.hostName && params.hostName.trim().length > 0) {
    payload.hostName = params.hostName.trim();
  }
  if (params.title !== undefined && params.title.trim().length > 0) {
    payload.title = params.title.trim();
  }
  if (params.mapName !== undefined && params.mapName.trim().length > 0) {
    payload.mapName = params.mapName.trim();
  }
  if (params.mapFileName !== undefined && params.mapFileName.trim().length > 0) {
    payload.mapFileName = params.mapFileName.trim();
  }
  if (params.gameType !== undefined && params.gameType.trim().length > 0) {
    payload.gameType = params.gameType.trim();
  }
  if (params.enabledCustomUnits !== undefined) payload.enabledCustomUnits = params.enabledCustomUnits;
  if (params.gameMode !== undefined) {
    payload.gameMode = params.gameMode;
  }
  if (params.engineVersion !== undefined && params.engineVersion.trim().length > 0) {
    payload.engineVersion = params.engineVersion.trim();
  }
  if (params.startPosType !== undefined) {
    payload.startPosType = params.startPosType;
  }
  if (params.allyTeams !== undefined) {
    payload.allyTeams = params.allyTeams;
  }
  if (params.startBoxPresetIndex !== undefined) {
    payload.startBoxPresetIndex = params.startBoxPresetIndex;
  }
  if (params.startBoxesSetEncoded !== undefined) {
    payload.startBoxesSetEncoded = params.startBoxesSetEncoded;
  }
  if (params.modOptions !== undefined) {
    payload.modOptions = params.modOptions;
  }
  if (params.presetName !== undefined && params.presetName.trim().length > 0) {
    payload.presetName = params.presetName.trim();
  }
  if (params.bots !== undefined && params.bots.length > 0) {
    payload.bots = params.bots;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (typeof params.hostSecret === 'string' && params.hostSecret.length > 0) {
    headers['X-Host-Secret'] = params.hostSecret;
  }

  const res = await fetch('/api/rooms', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(payload),
  });

  return parseJsonResponse<CreateRoomResponse>(res);
}

export type WsConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface RoomSocketHandlers {
  onPending?: (actions: readonly ClientWsMessage[]) => void;
  onAfkWarning?: (remainingMs: number | null) => void;
  onState: (state: RoomState, changed?: (keyof RoomState)[]) => void;
  onChatMessage?: (message: LobbyChatMessage) => void;
  onMatchStatus: (msg: {
    status: MatchStatus;
    detail?: string;
    currentFrame?: number;
    targetFrame?: number;
    telemetry?: MatchTelemetry;
  }) => void;
  onLauncherHandshake?: (msg: Omit<Extract<ServerWsMessage, { type: 'launcher_handshake' }>, 'type'>) => void;
  onError: (code: string, message: string) => void;
  onConnectionChange: (state: WsConnectionState) => void;
}

export class RoomSocketClient {
  private readonly roomId: string;
  private readonly token: string | undefined;
  private readonly handlers: RoomSocketHandlers;
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private supportsActions = false;
  private sequence = 0;
  private readonly pending = new Map<number, { command: ClientWsMessage; fingerprint: string; timer: number }>();
  private presetSequence = 0;
  private pendingPreset?: { requestId: string; finish: (error?: string) => void };

  constructor(
    roomId: string,
    token: string | undefined,
    handlers: RoomSocketHandlers,
  ) {
    this.roomId = roomId;
    this.token = token;
    this.handlers = handlers;
  }

  connect(): void {
    if (this.ws || this.reconnectTimer !== null) return;
    this.closedByUser = false;
    this.openSocket();
  }

  send(msg: ClientWsMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.handlers.onError(
        'WS_DISCONNECTED',
        'Not connected to lobby server; please wait for reconnect.',
      );
      return false;
    }
    const ws = this.ws;
    if (!this.supportsActions || ['apply_preset', 'lobby_activity', 'send_chat', 'leave_room', 'close_room'].includes(msg.type)) {
      ws.send(JSON.stringify(msg));
      return true;
    }

    const fingerprint = JSON.stringify(msg);
    // Settings may change again before confirmation. A → B → A is intentional.
    const sameKind = [...this.pending.values()].filter(p => p.command.type === msg.type);
    const editable = ['update_custom_config', 'set_timestamp', 'set_mod_options', 'update_slot_settings'].includes(msg.type);
    if (editable ? sameKind.at(-1)?.fingerprint === fingerprint : sameKind.some(p => p.fingerprint === fingerprint)) return false;

    const id = ++this.sequence;
    const frame: import('@within-reason/shared').LobbyAction = { type: 'lobby_action', id, command: msg };
    const timer = window.setTimeout(() => {
      if (this.ws !== ws || !this.pending.has(id)) return;
      // Reconnect to get authoritative state. Never replay an uncertain mutation.
      this.clearPending();
      ws.close(4000, 'Refreshing lobby');
      this.handlers.onError('ACTION_TIMEOUT', 'No confirmation received. Reconnecting to check the lobby. Your action may have applied.');
    }, 45000);
    this.pending.set(id, { command: msg, fingerprint, timer });
    try { ws.send(JSON.stringify(frame)); }
    catch {
      this.finishAction(id);
      this.handlers.onError('WS_DISCONNECTED', 'Could not send the change. Check your connection and try again.');
      return false;
    }
    this.notifyPending();
    return true;
  }

  private notifyPending() {
    this.handlers.onPending?.([...this.pending.values()].map(p => p.command));
  }

  private finishAction(id: number) {
    const action = this.pending.get(id);
    if (!action) return false;
    window.clearTimeout(action.timer);
    this.pending.delete(id);
    this.notifyPending();
    return true;
  }

  private clearPending() {
    if (!this.pending.size) return;
    for (const action of this.pending.values()) window.clearTimeout(action.timer);
    this.pending.clear();
    this.notifyPending();
  }

  applyPreset(request: Omit<ApplyPresetMessage, 'type' | 'requestId'>): Promise<void> {
    if (this.pendingPreset) return Promise.reject(new Error('A preset is already being applied.'));
    const requestId = `preset-${++this.presetSequence}`;
    return new Promise((resolve, reject) => {
      const finish = (error?: string) => {
        window.clearTimeout(timer);
        this.pendingPreset = undefined;
        if (error !== undefined) reject(new Error(error));
        else resolve();
      };
      const timer = window.setTimeout(() =>
        finish('The server did not confirm the preset. Check the lobby settings before retrying.'), 30000);
      this.pendingPreset = { requestId, finish };
      try {
        if (!this.send({ ...request, type: 'apply_preset', requestId })) {
          finish('Reconnect to the lobby before applying a preset.');
        }
      } catch (error) {
        finish(error instanceof Error ? error.message : 'Could not send the preset.');
      }
    });
  }

  grantEditAccess(targetMemberId: string): boolean {
    return this.send({ type: 'grant_edit_access', targetMemberId });
  }

  revokeEditAccess(targetMemberId: string): boolean {
    return this.send({ type: 'revoke_edit_access', targetMemberId });
  }

  leaveRoom(): boolean {
    return this.send({ type: 'leave_room' });
  }

  closeRoom(): boolean {
    return this.send({ type: 'close_room' });
  }

  close(): void {
    this.closedByUser = true;
    this.clearPending();
    this.pendingPreset?.finish('Lobby closed before confirming the preset.');
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close(1000, 'Client closed');
      this.ws = null;
    }
    this.handlers.onConnectionChange('closed');
  }

  private openSocket(): void {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const tokenQs = this.token
      ? `&token=${encodeURIComponent(this.token)}`
      : '';
    const wsUrl =
      `${protocol}//${window.location.host}/ws` +
      `?room=${encodeURIComponent(this.roomId)}${tokenQs}${this.handlers.onPending ? '&sync=1' : ''}`;

    this.handlers.onConnectionChange(
      this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting',
    );

    // During rolling updates a new frontend can briefly reach an older lobby.
    this.supportsActions = false;
    let baseline: RoomState | undefined;
    let revision = 0;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.handlers.onConnectionChange('connected');
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'room_state') {
        baseline = msg.state;
        revision = msg.revision ?? 0;
        this.supportsActions = revision > 0 && !!this.handlers.onPending;
        this.handlers.onState(baseline);
      } else if (msg.type === 'room_patch') {
        if (!baseline || msg.revision !== revision + 1) {
          ws.close(4000, 'Refreshing lobby');
          return;
        }
        revision = msg.revision;
        baseline = { ...baseline, ...msg.changes };
        for (const key of msg.removed) delete baseline[key];
        this.handlers.onState(baseline, [...Object.keys(msg.changes) as (keyof RoomState)[], ...msg.removed]);
      } else if (msg.type === 'action_applied') {
        this.finishAction(msg.id);
      } else if (msg.type === 'afk_warning') {
        this.handlers.onAfkWarning?.(msg.remainingMs);
      } else if (msg.type === 'chat_message') {
        this.handlers.onChatMessage?.(msg.message);
      } else if (msg.type === 'match_status') {
        this.handlers.onMatchStatus({
          status: msg.status,
          detail: msg.detail,
          currentFrame: msg.currentFrame,
          targetFrame: msg.targetFrame,
          telemetry: msg.telemetry,
        });
      } else if (msg.type === 'launcher_handshake') {
        this.handlers.onLauncherHandshake?.({
          launcherVersion: msg.launcherVersion,
          minRecommendedVersion: msg.minRecommendedVersion,
          outdated: msg.outdated,
          ...(msg.blockedMap ? { blockedMap: msg.blockedMap } : {}),
        });
      } else if (msg.type === 'preset_applied') {
        if (this.pendingPreset && this.pendingPreset.requestId === msg.requestId) this.pendingPreset.finish();
      } else if (msg.type === 'error') {
        if (msg.actionId && !this.finishAction(msg.actionId)) return;
        if (msg.requestId) {
          // A timed-out request can finish while a different edit is pending.
          if (this.pendingPreset?.requestId === msg.requestId) this.pendingPreset.finish(msg.message);
          return;
        }
        this.handlers.onError(msg.code, msg.message);
      }
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      const unconfirmed = this.pending.size > 0;
      this.clearPending();
      this.pendingPreset?.finish('Connection lost before confirming the preset. Check the lobby settings after reconnecting.');
      if (this.closedByUser) {
        this.handlers.onConnectionChange('closed');
        return;
      }
      if (event.code === 4001) {
        this.closedByUser = true;
        this.handlers.onConnectionChange('closed');
        this.handlers.onError('SESSION_EXPIRED', event.reason);
        return;
      }
      // 4003 (kicked by host) or 1000 normal close from server shouldn't spin forever
      if (event.code === 4003) {
        this.closedByUser = true;
        this.handlers.onConnectionChange('closed');
        this.handlers.onError('KICKED', event.reason || 'Removed from lobby by host');
        return;
      }
      if (event.code === 1000 && event.reason) {
        this.handlers.onConnectionChange('closed');
        this.handlers.onError('ROOM_CLOSED', event.reason);
        return;
      }
      if (unconfirmed) this.handlers.onError('WS_DISCONNECTED', 'Connection lost. Check the lobby after reconnecting before trying again.');
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    this.reconnectAttempt += 1;
    const delayMs = Math.min(5000, 400 * 2 ** Math.min(this.reconnectAttempt - 1, 4));
    this.handlers.onConnectionChange('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedByUser) {
        this.openSocket();
      }
    }, delayMs);
  }
}

export interface MyMatchInterviewResponse {
  interview: MatchInterviewSubmission | null;
  myReports: MatchBugReport[];
  expiresAt: string | null;
  expired: boolean;
}

export interface SubmitMatchInterviewPayload {
  funRating?: number;
  difficulty?: MatchInterviewDifficulty;
  weakPicks?: string[];
  strongPicks?: string[];
  unfairWave?: number | null;
  tags?: string[];
  reportAnnotations?: Record<string, string>;
  freeText?: string;
}

export interface AdminAuthStatusResponse {
  configured: boolean;
  authenticated: boolean;
  authMethod?: 'bearer' | 'cookie' | 'account';
  accountsEnabled?: boolean;
}

export async function fetchMyMatchInterview(
  roomId: string,
  matchId: string,
  memberToken?: string,
): Promise<MyMatchInterviewResponse> {
  const headers: Record<string, string> = {};
  if (memberToken) {
    headers.Authorization = `Bearer ${memberToken}`;
  }
  const res = await fetch(
    `/api/rooms/${encodeURIComponent(roomId)}/matches/${encodeURIComponent(matchId)}/interview/mine`,
    {
      credentials: 'same-origin',
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    },
  );
  return parseJsonResponse<MyMatchInterviewResponse>(res);
}

export async function submitMatchInterview(
  roomId: string,
  matchId: string,
  payload: SubmitMatchInterviewPayload,
  memberToken?: string,
): Promise<{
  ok: boolean;
  interview: MatchInterviewSubmission;
  updatedReportCount: number;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memberToken) {
    headers.Authorization = `Bearer ${memberToken}`;
  }
  const res = await fetch(
    `/api/rooms/${encodeURIComponent(roomId)}/matches/${encodeURIComponent(matchId)}/interview`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(payload),
    },
  );
  return parseJsonResponse<{
    ok: boolean;
    interview: MatchInterviewSubmission;
    updatedReportCount: number;
  }>(res);
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatusResponse> {
  const res = await fetch('/api/admin/auth/status', {
    credentials: 'same-origin',
  });
  try {
    return await parseJsonResponse<AdminAuthStatusResponse>(res);
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.status === 503 || err.code === 'ADMIN_NOT_CONFIGURED')
    ) {
      return { configured: false, authenticated: false };
    }
    throw err;
  }
}

export async function adminLogin(token: string): Promise<{ ok: boolean }> {
  const res = await fetch('/api/admin/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token }),
  });
  return parseJsonResponse<{ ok: boolean }>(res);
}

export async function adminLogout(): Promise<{ ok: boolean }> {
  const res = await fetch('/api/admin/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  });
  return parseJsonResponse<{ ok: boolean }>(res);
}

export async function fetchAdminVersion(): Promise<AdminDeploymentVersion> {
  const res = await fetch('/api/admin/version', { credentials: 'same-origin' });
  return parseJsonResponse<AdminDeploymentVersion>(res);
}

export async function adminReplayAnalysis(
  signal: AbortSignal,
  change?: ReplaySettings | 'scan',
): Promise<ReplayServiceStatus> {
  const scan = change === 'scan';
  const response = await fetch('/api/admin/replay-analysis' + (scan ? '/scan' : ''), {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    method: scan ? 'POST' : change ? 'PUT' : 'GET',
    ...(change && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(scan ? {} : change),
    }),
  });
  return parseJsonResponse<ReplayServiceStatus>(response);
}

export async function fetchAdminStorage(): Promise<MatchArchiveStorageStats> {
  const res = await fetch('/api/admin/storage', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<MatchArchiveStorageStats>(res);
}

export async function fetchAdminMatches(
  query?: AdminMatchesQuery,
): Promise<AdminMatchesListResponse> {
  const params = new URLSearchParams();
  if (query?.mode) params.set('mode', query.mode);
  if (query?.hasReports !== undefined) {
    params.set('hasReports', String(query.hasReports));
  }
  if (query?.hasErrors !== undefined) {
    params.set('hasErrors', String(query.hasErrors));
  }
  if (query?.pinned !== undefined) {
    params.set('pinned', String(query.pinned));
  }
  if (query?.map && query.map.trim().length > 0) {
    params.set('map', query.map.trim());
  }
  if (query?.since && query.since.trim().length > 0) {
    params.set('since', query.since.trim());
  }
  if (query?.limit !== undefined) {
    params.set('limit', String(query.limit));
  }
  if (query?.offset !== undefined) {
    params.set('offset', String(query.offset));
  }
  const qs = params.toString();
  const res = await fetch(`/api/admin/matches${qs ? `?${qs}` : ''}`, {
    credentials: 'same-origin',
  });
  return parseJsonResponse<AdminMatchesListResponse>(res);
}

export async function fetchAdminMatchDetail(
  matchId: string,
): Promise<AdminMatchDetailResponse> {
  const res = await fetch(
    `/api/admin/matches/${encodeURIComponent(matchId)}`,
    {
      credentials: 'same-origin',
    },
  );
  return parseJsonResponse<AdminMatchDetailResponse>(res);
}

export async function patchAdminMatch(
  matchId: string,
  patch: MatchPatchRequest,
): Promise<MatchArchiveMeta> {
  const res = await fetch(
    `/api/admin/matches/${encodeURIComponent(matchId)}`,
    {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patch),
    },
  );
  return parseJsonResponse<MatchArchiveMeta>(res);
}

export async function deleteAdminMatch(
  matchId: string,
): Promise<{ ok: boolean; deleted: boolean }> {
  const res = await fetch(
    `/api/admin/matches/${encodeURIComponent(matchId)}`,
    {
      method: 'DELETE',
      credentials: 'same-origin',
    },
  );
  return parseJsonResponse<{ ok: boolean; deleted: boolean }>(res);
}

export async function fetchAdminAnalytics(options?: {
  mode?: CustomGameMode | 'all';
  days?: number;
}): Promise<AdminAnalyticsSummary> {
  const params = new URLSearchParams();
  if (options?.mode) params.set('mode', options.mode);
  if (options?.days !== undefined) params.set('days', String(options.days));
  const qs = params.toString();
  const res = await fetch(
    `/api/admin/analytics/summary${qs ? `?${qs}` : ''}`,
    {
      credentials: 'same-origin',
    },
  );
  return parseJsonResponse<AdminAnalyticsSummary>(res);
}

export async function fetchAdminLiveRooms(): Promise<AdminLiveRoomsResponse> {
  const res = await fetch('/api/admin/rooms', {
    credentials: 'same-origin',
  });
  return parseJsonResponse<AdminLiveRoomsResponse>(res);
}

export async function adminStopRoom(
  roomId: string,
): Promise<{ ok: boolean; state: RoomState | null }> {
  const res = await fetch(
    `/api/admin/rooms/${encodeURIComponent(roomId)}/stop`,
    {
      method: 'POST',
      credentials: 'same-origin',
    },
  );
  return parseJsonResponse<{ ok: boolean; state: RoomState | null }>(res);
}

export async function adminCloseRoom(
  roomId: string,
): Promise<{ ok: boolean; deleted: boolean }> {
  const res = await fetch(`/api/admin/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  return parseJsonResponse<{ ok: boolean; deleted: boolean }>(res);
}

export function getAdminMatchReplayUrl(matchId: string): string {
  return `/api/admin/matches/${encodeURIComponent(matchId)}/replay`;
}

export function getAdminMatchBundleUrl(matchId: string): string {
  return `/api/admin/matches/${encodeURIComponent(matchId)}/bundle.zip`;
}

export function getAdminMatchLogUrl(matchId: string): string {
  return `/api/admin/matches/${encodeURIComponent(matchId)}/log`;
}

export function getAdminMatchScriptUrl(matchId: string): string {
  return `/api/admin/matches/${encodeURIComponent(matchId)}/script`;
}

async function metricsRequest<T>(
  endpoint: string,
  query: URLSearchParams,
): Promise<T> {
  const res = await fetch('/api/admin/metrics/' + endpoint + '?' + query, {
    credentials: 'same-origin',
  });
  return parseJsonResponse<T>(res);
}
export const fetchAdminMetricsOverview = (days = 30, packVersion?: string | null) =>
  metricsRequest<import('@within-reason/shared').MetricsOverviewResponse>(
    'overview',
    new URLSearchParams({ days: String(days), ...(packVersion ? { packVersion } : {}) }),
  );
export const fetchAdminMetricsPlayers = (q: URLSearchParams) =>
  metricsRequest<import('@within-reason/shared').MetricsPlayersResponse>(
    'players',
    q,
  );
export const fetchAdminMetricsPlayerDetail = (
  name: string,
  q: URLSearchParams,
) =>
  metricsRequest<import('@within-reason/shared').MetricsPlayerDetail>(
    'players/' + encodeURIComponent(name),
    q,
  );
export const fetchAdminTdLeaderboard = (q: URLSearchParams) =>
  metricsRequest<import('@within-reason/shared').TdLeaderboardResponse>(
    'leaderboards/td',
    q,
  );

export async function accountRequest<T>(
  path: string, body?: object, method = body ? 'POST' : 'GET',
): Promise<T> {
  const response = await fetch('/api/' + path, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return parseJsonResponse<T>(response);
}

export async function adminInfrastructure(signal: AbortSignal, change?: InfrastructureChange) {
  const response = await fetch('/api/admin/infrastructure', {
    signal, credentials: 'same-origin', cache: 'no-store',
    ...(change && {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
    }),
  });
  return parseJsonResponse<InfrastructureStatus>(response);
}

export async function requestRelease(signal: AbortSignal, revision: number, action: import('@within-reason/shared').ReleaseAction) {
  const response = await fetch('/api/admin/releases', {
    signal, credentials: 'same-origin', method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, action }),
  });
  if (!response.ok) throw new Error('Release request rejected. Refresh and try again.');
}

export async function adminMapCache(signal: AbortSignal, command?: import('@within-reason/shared').MapCacheCommand) {
  const response = await fetch('/api/admin/infrastructure/map-cache', {
    signal, credentials:'same-origin', cache:'no-store',
    ...(command && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command)}),
  });
  return parseJsonResponse<import('@within-reason/shared').MapCacheReport>(response);
}

export async function checkPort(pair: import('@within-reason/shared').ForwardedPort, signal: AbortSignal) {
  const response = await fetch('/api/admin/infrastructure/check-port', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pair),
  });
  return parseJsonResponse<{ result: import('@within-reason/shared').PortCheck }>(response);
}
