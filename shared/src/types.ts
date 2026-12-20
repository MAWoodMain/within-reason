export type RoomMode = 'custom' | 'resume';
export type CustomGameMode = 'standard' | 'moba' | 'td';
export type CustomUnitMode = CustomGameMode | 'internal';
export type MobaLaneRole = 'top' | 'jungle' | 'mid' | 'bot' | 'support';
export type TdLayoutId = 'serpentine' | 'spiral' | 'dual_merge' | 'u_bend' | 'whaletail_pier';
export type TdDomainId =
  | 'standard'
  | 'swarm'
  | 'fast'
  | 'armored'
  | 'stealth'
  | 'air'
  | 'boss';
export type TdTowerCategory =
  | 'basic'
  | 'splash'
  | 'heavy'
  | 'anti_air'
  | 'support';
export type TdWavePresetId = 'quick_15' | 'standard_30' | 'endless';
export type TdDifficultyId = 'casual' | 'normal' | 'hard' | 'insane';
export type TdPrepMode = 'timed' | 'manual' | 'auto';

export interface TdUnitSplitConfig {
  unitId: string;
  count: number;
}

export interface TdTowerManifestConfig {
  role: 'tower';
  category: TdTowerCategory;
  cost: number;
  footprint?: [number, number];
  counters?: TdDomainId[];
  levelCostMult?: number;
  sellRefundRatio?: number;
  packTag?: string;
}

export interface TdCreepManifestConfig {
  role: 'creep';
  domains: TdDomainId[];
  tier: number;
  hp: number;
  speed: number;
  bounty: number;
  livesCost?: number;
  splitInto?: TdUnitSplitConfig;
  packTag?: string;
}

export type TdUnitManifestConfig = TdTowerManifestConfig | TdCreepManifestConfig;
export type MutatorPackKind = 'units' | 'mode';
export type FactionChoice = 'Armada' | 'Cortex' | 'Legion' | 'Random';
export type AiKind = 'skirmish' | 'lua';
export type StartPosType = 0 | 1 | 2 | 3;

export type TierStartTier = 't2' | 't3' | 't4';
export type TierStartBranch = 'auto' | 'bots' | 'vehicles' | 'air' | 'sea';

export interface TierStartConfig {
  tier: TierStartTier;
  ecoScale: number;
}

export const TIER_START_ECO_SCALE_MIN = 0.5;
export const TIER_START_ECO_SCALE_MAX = 3.0;
export const TIER_START_ECO_SCALE_STEP = 0.25;
export const TIER_START_ECO_SCALE_DEFAULT = 1.0;

export const TIER_START_REQUIRED_T4_UNITS: readonly string[] = [
  'zzz_eco_t4_singularity_reactor',
  'zzz_eco_t4_matter_synthesizer',
  'zzz_eco_t4_quantum_vault',
  'zzz_eco_t4_nano_array',
];

export const TIER_START_RECOMMENDED_T4_UNITS: readonly string[] = [
  ...TIER_START_REQUIRED_T4_UNITS,
  'zzz_eco_t3_metal_extractor',
  'zzz_eco_t3_constructor',
];

export const TIER_START_CUSTOM_T3_UNITS: readonly string[] = [
  'zzz_eco_t3_metal_extractor',
  'zzz_eco_t3_fusion_reactor',
  'zzz_eco_t3_energy_converter',
  'zzz_eco_t3_resource_vault',
  'zzz_eco_t3_nano_spire',
  'zzz_eco_t3_constructor',
];

export interface StartBoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StartBoxPoint {
  x: number;
  y: number;
}

export interface CustomAllyTeamConfig {
  allyTeamId: number;
  name?: string;
  startBox: StartBoxRect;
  /** Optional normalized (0..1) polygon vertices when custom-drawn via Shift+drag. */
  startPoly?: StartBoxPoint[];
}

/**
 * Extensible archive descriptor for future custom `.sdz` unit packs
 * (see docs/CUSTOM_UNITS_NOTES.md).
 */
export interface MutatorArchiveSpec {
  id: string;
  name: string;
  fileName: string;
  sha256: string;
  downloadUrl: string;
  gameType: string;
}

export type BarMutatorUnitOptionEffect =
  | { kind: 'builder_group'; group: string }
  | { kind: 'unitdef_scale'; fields: string[] }
  | { kind: 'unitdef_set'; field: string }
  | { kind: 'weapon_damage_scale' }
  | { kind: 'customparam'; param: string };

export interface BarMutatorUnitOptionListItem {
  key: string;
  name: string;
  desc?: string;
  builderGroups?: string[];
}

export interface BarMutatorUnitBoolOption {
  key: string;
  type: 'bool';
  label: string;
  desc?: string;
  default: boolean;
  effect?: BarMutatorUnitOptionEffect;
}

export interface BarMutatorUnitNumberOption {
  key: string;
  type: 'number';
  label: string;
  desc?: string;
  min: number;
  max: number;
  step: number;
  default: number;
  effect?: BarMutatorUnitOptionEffect;
}

export interface BarMutatorUnitListOption {
  key: string;
  type: 'list';
  label: string;
  desc?: string;
  default: string;
  items: BarMutatorUnitOptionListItem[];
  effect?: BarMutatorUnitOptionEffect;
}

export type BarMutatorUnitOption =
  | BarMutatorUnitBoolOption
  | BarMutatorUnitNumberOption
  | BarMutatorUnitListOption;

export type CustomUnitCategory =
  | 'economy'
  | 'defense'
  | 'ground'
  | 'air'
  | 'naval'
  | 'experimental'
  | 'utility';

export interface BarMutatorUnitSummary {
  id: string;
  name: string;
  kind: 'unit' | 'building';
  category?: CustomUnitCategory;
  description: string;
  author?: string;
  group?: string;
  modes?: CustomUnitMode[];
  tags?: string[];
  builders?: Record<string, string[]>;
  options?: BarMutatorUnitOption[];
  td?: TdUnitManifestConfig;
}

export interface BarMutatorCatalogEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  kind?: MutatorPackKind;
  units: BarMutatorUnitSummary[];
}

export interface MutatorDiagnostic {
  sourcePath: string;
  unitId?: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface MutatorCatalogResponse {
  units: BarMutatorUnitSummary[];
  mutators: BarMutatorCatalogEntry[];
}

export interface CustomLobbyConfig {
  title: string;
  engineVersion: string;
  gameType: string;
  gameMode?: CustomGameMode;
  mapName: string;
  mapFileName?: string;
  startPosType: StartPosType;
  isFfa?: boolean;
  allyTeams: CustomAllyTeamConfig[];
  startBoxPresetIndex: number | null;
  startBoxesSetEncoded?: string;
  modOptions: Record<string, string>;
  mapOptions: Record<string, string>;
  presetName?: string;
  mutators?: MutatorArchiveSpec[];
  /** Granular per-unit enabled IDs across custom mutator packs. */
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig;
}

export interface LobbyChatMessage {
  id: string;
  memberId: string;
  senderName: string;
  text: string;
  timestamp: string;
  isHost: boolean;
}

export interface BarStartboxPolygon {
  poly: StartBoxPoint[];
  rect: StartBoxRect;
}

export interface BarStartboxSet {
  maxPlayersPerStartbox?: number;
  startboxes: BarStartboxPolygon[];
}

export interface BarMapCatalogEntry {
  springName: string;
  displayName: string;
  fileName: string;
  author: string;
  description: string;
  certified: boolean;
  width: number;
  height: number;
  playerCountMin: number;
  playerCountMax: number;
  mapLists: string[];
  previewUrl: string | null;
  startboxesSets: BarStartboxSet[];
  teiserverStartboxesEncoded?: string;
  isLocalOnly?: boolean;
  playCount?: number;
  lastPlayedAt?: string | null;
}

export type ModOptionType =
  | 'bool'
  | 'number'
  | 'list'
  | 'string'
  | 'subheader'
  | 'separator'
  | 'link';

export interface ModOptionSection {
  key: string;
  name: string;
  desc: string;
  weight?: number;
  hidden?: boolean;
}

export interface ModOptionListItem {
  key: string;
  name: string;
  desc: string;
  lock?: string[];
  unlock?: string[];
}

export interface ModOptionSchema {
  key: string;
  name: string;
  desc: string;
  hint?: string;
  section: string;
  type: ModOptionType;
  def?: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  maxlen?: number;
  items?: ModOptionListItem[];
  hidden?: boolean;
  lock?: string[];
  unlock?: string[];
}

export interface BarAiProfile {
  key: string;
  name: string;
  desc?: string;
}

export interface BarAiCatalogEntry {
  shortName: string;
  name: string;
  desc: string;
  kind: AiKind;
  version?: string;
  profiles?: BarAiProfile[];
}

export interface BarModOptionsCatalog {
  gameType: string;
  engineVersion: string;
  source: 'sdp' | 'fallback';
  sections: ModOptionSection[];
  options: ModOptionSchema[];
  luaAIs: BarAiCatalogEntry[];
  skirmishAIs: BarAiCatalogEntry[];
}

export interface LobbyPresetBot {
  allyTeamId: number;
  aiShortName: string;
  aiVersion?: string;
  aiKind: AiKind;
  aiOptions?: Record<string, string>;
  faction?: FactionChoice;
  handicap?: number;
  startBranch?: TierStartBranch;
}

export interface LobbyPreset {
  id: string;
  name: string;
  description?: string;
  builtIn?: boolean;
  updatedAt: string;
  mapName?: string;
  startPosType?: StartPosType;
  modOptions: Record<string, string>;
  startBoxes?: StartBoxRect[];
  bots?: LobbyPresetBot[];
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig | null;
}

export type PlayerStatusKind = 'active' | 'resigned' | 'disconnected' | 'spectator';

export interface ReplayPlayerInfo {
  playerNum: number;
  name: string;
  teamId: number;
  allyTeamId: number | null;
  spectator: boolean;
  countryCode?: string;
  rank?: number;
  skill?: string;
  accountId?: string;
  isDynamicJoin?: boolean;
  joinedAtFrame?: number;
}

export interface ReplayTeamInfo {
  teamId: number;
  allyTeamId: number;
  teamLeader: number;
  rgbColor: [number, number, number] | null;
  side?: string;
  handicap?: number;
}

export interface ReplayAllyTeamInfo {
  allyTeamId: number;
  numAllies?: number;
  startRectLeft?: number;
  startRectTop?: number;
  startRectRight?: number;
  startRectBottom?: number;
}

export interface ReplaySummary {
  engineVersion: string;
  gameType: string;
  mapName: string;
  gameId: string;
  unixTime: number;
  startPosType: number;
  totalFrames: number;
  durationSeconds: number;
  headerGameTimeSec: number;
  wallclockTimeSec: number;
  maxPlayerNumSeen: number;
  players: ReplayPlayerInfo[];
  teams: ReplayTeamInfo[];
  allyTeams: ReplayAllyTeamInfo[];
}

export interface ReplayPlayerStatus {
  playerNum: number;
  name: string;
  teamId: number;
  allyTeamId: number | null;
  status: PlayerStatusKind;
  lastCommandFrame: number | null;
}

export interface ReplaySnapshotAtFrame {
  targetFrame: number;
  totalFrames: number;
  maxPlayerNumSeen: number;
  players: ReplayPlayerStatus[];
}

export interface ReplayActivityBucket {
  startFrame: number;
  endFrame: number;
  byAllyTeam: Record<number, number>;
  total: number;
}

export type ReplayTimelineEventType = 'resign' | 'disconnect' | 'ping' | 'chat';
export type ReplayChatScope = 'all' | 'allies' | 'spectators';

export interface ReplayTimelineEvent {
  frame: number;
  type: ReplayTimelineEventType;
  playerNum: number;
  playerName: string;
  allyTeamId: number | null;
  text: string;
  x?: number;
  z?: number;
  scope?: ReplayChatScope;
}

export interface ReplayStartPos {
  playerNum: number;
  teamId: number;
  allyTeamId: number | null;
  playerName: string;
  x: number;
  z: number;
}

/**
 * Compact positional order tuple: [frame, playerNum, kindCode, x, z]
 * kindCode: 0 = move, 1 = combat, 2 = build
 */
export type ReplayCommandSample = [number, number, number, number, number];

export interface ReplayPreviewData {
  mapName: string;
  mapWidthElmos: number;
  mapHeightElmos: number;
  hasMinimapImage: boolean;
  totalFrames: number;
  bucketSizeFrames: number;
  activityBuckets: ReplayActivityBucket[];
  startPositions: ReplayStartPos[];
  events: ReplayTimelineEvent[];
  commandSamples: ReplayCommandSample[];
}

export type SlotMode = 'human' | 'ai' | 'unclaimed' | 'spectator';

export interface SlotAssignment {
  playerNum: number;
  originalName: string;
  teamId: number;
  allyTeamId: number | null;
  originalStatus: PlayerStatusKind;
  lastCommandFrame: number | null;
  mode: SlotMode;
  claimedByMemberId: string | null;
  claimedByName: string | null;
  isDynamicSpectator?: boolean;
  aiShortName?: string;
  aiVersion?: string;
  aiOptions?: Record<string, string>;
  /** Custom-lobby fields */
  faction?: FactionChoice;
  rgbColor?: [number, number, number];
  handicap?: number;
  aiKind?: AiKind;
  aiDisplayName?: string;
  lane?: MobaLaneRole;
  startBranch?: TierStartBranch;
}

export interface RoomMember {
  memberId: string;
  displayName: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  claimedPlayerNum: number | null;
}

export type MatchStatus =
  | 'IDLE'
  | 'WAITING_FOR_CLIENTS'
  | 'REPLAYING_DEMO'
  | 'SYNC_BARRIER'
  | 'LIVE'
  | 'STOPPED'
  | 'ERROR';

export interface MatchSyncProgress {
  frame: number;
  synced: number;
  total: number;
}

export type PlayerLoadState =
  | 'waiting'
  | 'loading'
  | 'loaded'
  | 'catching_up'
  | 'synced'
  | 'ingame'
  | 'disconnected';

export interface MatchTelemetry {
  connectedPlayerNums: number[];
  playerStates?: Record<number, PlayerLoadState>;
  syncProgress: MatchSyncProgress | null;
  recentLogs: string[];
}

export interface RoomState {
  roomId: string;
  mode: RoomMode;
  createdAt: string;
  replay: ReplaySummary | null;
  customLobby?: CustomLobbyConfig;
  targetFrame: number;
  maxAIsPerWorker: number;
  slots: SlotAssignment[];
  members: RoomMember[];
  chatMessages?: LobbyChatMessage[];
  matchStatus: MatchStatus;
  matchStatusDetail?: string;
  replayProgressFrame?: number;
  matchError?: string;
  matchTelemetry?: MatchTelemetry;
}

/**
 * Matches Phase 1 CResumeController::LoadConfig JSON schema verbatim
 * (engine-patch/RecoilEngine/rts/Net/ResumeController.cpp).
 */
export interface ResumeSlotConfigJson {
  playerNum: number;
  role: SlotMode;
  newName?: string;
  password?: string;
  teamId?: number;
  aiShortName?: string;
  aiVersion?: string;
}

/**
 * Matches Phase 1 CResumeController::LoadConfig aiWorkers[] schema verbatim.
 */
export interface ResumeAIWorkerConfigJson {
  workerIndex: number;
  playerNum: number;
  name: string;
  password: string;
  assignedTeams: number[];
}

/**
 * Matches Phase 1 CResumeController::LoadConfig root JSON schema verbatim.
 */
export interface ResumeConfigJson {
  hostPort?: number;
  keepDemoChat?: boolean;
  handoffCountdownSec?: number;
  slots: ResumeSlotConfigJson[];
  aiWorkers?: ResumeAIWorkerConfigJson[];
}

export interface ManagedMapSpec {
  name: string;
  version: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
}

export interface LaunchPayload {
  managedMap?: ManagedMapSpec;
  engineVersion: string;
  gameType: string;
  mapName: string;
  hostIp: string;
  hostPort: number;
  myPlayerName: string;
  myPasswd: string;
  mutators?: MutatorArchiveSpec[];
}

export type ClientWsMessage =
  | { type: 'set_timestamp'; targetFrame: number }
  | { type: 'claim_slot'; playerNum: number }
  | { type: 'claim_spectator' }
  | { type: 'unclaim_slot'; playerNum?: number }
  | {
      type: 'set_slot_mode';
      playerNum: number;
      mode: 'ai' | 'unclaimed';
      aiShortName?: string;
      aiVersion?: string;
      aiOptions?: Record<string, string>;
    }
  | {
      type: 'set_all_unclaimed_mode';
      mode: 'ai' | 'unclaimed';
      aiShortName?: string;
      aiVersion?: string;
    }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'force_start' }
  | { type: 'stop_match' }
  | {
      type: 'update_custom_config';
      title?: string;
      mapName?: string;
      mapFileName?: string;
      gameType?: string;
      startPosType?: StartPosType;
      isFfa?: boolean;
      startBoxPresetIndex?: number | null;
      startBoxesSetEncoded?: string | null;
      allyTeams?: CustomAllyTeamConfig[];
      mapOptions?: Record<string, string>;
      presetName?: string | null;
      mutatorIds?: string[];
      enabledCustomUnits?: string[];
      tierStart?: TierStartConfig | null;
    }
  | {
      type: 'set_mod_options';
      updates: Record<string, string | null>;
      replaceAll?: boolean;
      presetName?: string | null;
    }
  | {
      type: 'add_ai_slot';
      allyTeamId: number;
      aiShortName: string;
      aiVersion?: string;
      aiKind?: AiKind;
      aiOptions?: Record<string, string>;
      faction?: FactionChoice;
      handicap?: number;
      lane?: MobaLaneRole;
      startBranch?: TierStartBranch;
    }
  | { type: 'remove_slot'; playerNum: number }
  | {
      type: 'set_ally_team_count';
      count: number;
      startBoxes?: StartBoxRect[];
      startBoxPresetIndex?: number | null;
      startBoxesSetEncoded?: string | null;
    }
  | { type: 'move_to_team'; allyTeamId: number; playerNum?: number }
  | {
      type: 'update_slot_settings';
      playerNum?: number;
      faction?: FactionChoice;
      rgbColor?: [number, number, number];
      handicap?: number;
      aiShortName?: string;
      aiVersion?: string;
      aiKind?: AiKind;
      aiOptions?: Record<string, string>;
      lane?: MobaLaneRole | null;
      startBranch?: TierStartBranch | null;
    }
  | { type: 'balance_teams' }
  | { type: 'send_chat'; text: string }
  | { type: 'kick_member'; memberId: string };

export type ServerWsMessage =
  | { type: 'room_state'; state: RoomState }
  | { type: 'chat_message'; message: LobbyChatMessage }
  | {
      type: 'match_status';
      status: MatchStatus;
      detail?: string;
      currentFrame?: number;
      targetFrame?: number;
      telemetry?: MatchTelemetry;
    }
  | {
      type: 'launcher_handshake';
      launcherVersion: string | null;
      minRecommendedVersion: string;
      outdated: boolean;
    }
  | { type: 'error'; code: string; message: string };
