export type RoomMode = 'custom' | 'resume';
export const CUSTOM_GAME_MODES = ['standard', 'moba', 'td', 'scav', 'glasswake', 'siege', 'rtd', 'lasttoll'] as const;
export type CustomGameMode = (typeof CUSTOM_GAME_MODES)[number];

export function isCustomGameMode(value: unknown): value is CustomGameMode {
  return CUSTOM_GAME_MODES.some(mode => mode === value);
}

export const LAST_TOLL_MODE_PACK_ID = 'lasttoll';
export const LAST_TOLL_COMMANDER_ID = 'zzz_votive_commander';
export const LAST_TOLL_MAX_PLAYERS = 2;
export const LAST_TOLL_MISSIONS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export const LAST_TOLL_TITLES = [
  'Present', 'Return fares', 'Below the line', 'Draught marks', 'Twenty seconds of quiet',
  'The school run', 'Please acknowledge receipt', 'The last pour', 'Someone to take nights',
] as const;
export const GLASSWAKE_MODE_PACK_ID = 'glasswake';
export const GLASSWAKE_DIFFICULTIES = ['calm', 'surge', 'tempest'] as const;
export const GLASSWAKE_WAVES = ['6', '10', '14'] as const;
export const GLASSWAKE_MAX_PLAYERS = 8;

export type CustomUnitMode = CustomGameMode | 'internal';
export type MobaLaneRole = 'top' | 'jungle' | 'mid' | 'bot' | 'support';
export type TdLayoutId = 'serpentine' | 'spiral' | 'dual_merge' | 'u_bend' | 'whaletail_pier' | 'versus';
export type TdVariant = 'coop' | 'versus';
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
// A commander doubles as an opt-in for the mutator composer.
// Set group to null for self-contained factions. Otherwise the named group
// stays private unless those units are explicitly enabled for stock builders.
export const CUSTOM_FACTIONS = [
  { name: 'Dust Column', commander: 'zzz_column_marshal', group: 'Dust Column' },
  { name: 'The Order of the Last Toll', commander: 'zzz_votive_commander', group: null },
  { name: 'The Pelagic Assembly', commander: 'zzz_pelagic_commander', group: null },
  { name: 'The Union of Independent Appliances', commander: 'zzz_union_foreman', group: null },
] as const;

export type FactionChoice = 'Armada' | 'Cortex' | 'Legion' | 'Random'
  | (typeof CUSTOM_FACTIONS)[number]['name'];

export function isFactionCommander(id: string): boolean {
  return CUSTOM_FACTIONS.some(f => f.commander === id);
}

export function supportsExtraFactions(mode: CustomGameMode = 'standard'): boolean {
  return mode === 'standard' || mode === 'scav' || mode === 'siege' || mode === 'glasswake' || mode === 'lasttoll';
}

export function enabledFactions(lobby: CustomLobbyConfig) {
  return supportsExtraFactions(lobby.gameMode)
    ? CUSTOM_FACTIONS.filter(f => lobby.enabledCustomUnits?.includes(f.commander))
    : [];
}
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
  /** Party limit, expressed as the number of playable missions. */
  campaignUnlocked?: number;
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

export interface LavaTideStage {
  targetLevel: number;  // world elmos
  speed: number;        // unsigned elmos / second (> 0)
  dwellSeconds: number; // seconds held after reaching targetLevel
}

export interface MapDefaultLavaConfig {
  initialLevel: number;
  initialGrow: number;
  damagePerSecond: number;
  tideRhythm: LavaTideStage[];
  source: 'sdp';
}

export interface MapTerrainMetadata {
  mapName: string;
  slug: string | null;
  widthElmos: number | null;
  heightElmos: number | null;
  minHeight: number | null;   // api.bar-rts.com top-level `minDepth` (signed elmos)
  maxHeight: number | null;   // api.bar-rts.com top-level `maxDepth` (signed elmos)
  notDeformable: boolean;
  voidWater: boolean;
  voidGround: boolean;
  tidalStrength: number | null;
  hasHeightmap: boolean;      // true when slug resolved and minHeight/maxHeight are finite
  defaultLava: MapDefaultLavaConfig | null;
}

export type WaterDepthBandId = 'dry' | 'tick_shallow' | 'land_fordable' | 'ford_and_ship' | 'ford_and_sub' | 'deep';
export type WaterUnitFilterId = 'all' | 'bots_tanks' | 'ticks' | 'ships' | 'subs' | 'amphib_hover';
export type LavaTideRhythmMode = 'default' | 'enabled' | 'disabled';
export type LavaTideStartMode = 'lavastartlow' | 'lavastarthigh';

export interface WaterLavaDraftState {
  waterLevel: number;
  lava: boolean;
  tides: LavaTideRhythmMode;
  startMode: LavaTideStartMode;
  highLevel: number;
  highDwell: number;
  lowLevel: number;
  lowDwell: number;
  tweakLava: string;
}

export interface LavaTideKeyframe {
  timeSec: number;
  level: number;
  /** Signed elmos per second until the next keyframe. */
  rate: number;
  stageIndex: number;
}

export interface LavaTideTimeline {
  keyframes: LavaTideKeyframe[];
  durationSec: number;
  isStatic: boolean;
}

export interface WaterLavaAreaStats {
  dryPct: number;
  fordablePct: number;
  deepPct: number;
  shipNavigablePct: number;
  safePct: number;
  submergedPct: number;
}

export interface StartboxFloodSummary {
  allyTeamId: number;
  label: string;
  submergedPct: number;
}

export interface WaterLavaWarning {
  code: 'deformation' | 'void_water' | 'flood' | 'invalid_tweak';
  severity: 'warning' | 'critical';
  message: string;
  allyTeamId?: number;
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
  isEditor: boolean;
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
  /** Private to the receiving member. Never persist in the shared lobby. */
  campaignCompleted?: number;
  roomId: string;
  title: string;
  mode: RoomMode;
  createdAt: string;
  hasPasscode: boolean;
  activeHostPort?: number | null;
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
  lastCompletedMatch?: LastCompletedMatchSummary | null;
}

export interface ServerCapacityInfo {
  total: number;
  inUse: number;
  available: number;
  basePort: number;
  maxPort: number;
}

export type PublicRoomStatus =
  | 'waiting'
  | 'starting'
  | 'in_game'
  | 'waiting_for_server'
  | 'stopped'
  | 'error';

export interface PublicRoomSummary {
  /** One-based mission position in the campaign. */
  campaignMission?: number;
  roomId: string;
  title: string;
  mode: RoomMode;
  gameMode: CustomGameMode | 'resume';
  tdVariant?: TdVariant;
  mapName: string;
  hostName: string;
  humanPlayerCount: number;
  hasPasscode: boolean;
  matchStatus: MatchStatus;
  status: PublicRoomStatus;
  canSpectate: boolean;
  createdAt: string;
}

export interface BrowserRoomMembershipSummary {
  roomId: string;
  memberId: string;
  displayName: string;
  isHost: boolean;
  isEditor: boolean;
  expiresAt: string;
}

export interface PublicRoomsListResponse {
  access?: Pick<PlayerAccount, 'id' | 'can_host' | 'admin' | 'campaignProgress'> | null;
  capacity: ServerCapacityInfo;
  rooms: PublicRoomSummary[];
  memberships: Record<string, BrowserRoomMembershipSummary>;
}

export interface AdminLiveRoomSummary {
  roomId: string;
  title: string;
  mode: RoomMode;
  gameMode: CustomGameMode | 'resume';
  mapName: string;
  hostName: string;
  humanPlayerCount: number;
  connectedCount: number;
  hasPasscode: boolean;
  matchStatus: MatchStatus;
  assignedPort: number | null;
  matchStartedAt: string | null;
  durationSeconds: number | null;
  processCount: number;
  createdAt: string;
  idleSince: string | null;
}

export interface AdminSystemStats {
  cpuCount: number;
  loadAvg1m: number;
  totalMemBytes: number;
  freeMemBytes: number;
  processRssBytes: number;
  replayBufferBytes: number;
}

export interface AdminDeploymentVersion {
  deployed: string | null;
  master: string | null;
  checkedAt: number;
}

export interface AdminLiveRoomsResponse {
  capacity: ServerCapacityInfo;
  system: AdminSystemStats;
  rooms: AdminLiveRoomSummary[];
}

export type MatchReportCategory =
  | 'bug'
  | 'balance'
  | 'ui'
  | 'pathing'
  | 'crash'
  | 'lag'
  | 'note';

export type MatchReportSource = 'chat' | 'ui';

export interface MatchBugReportCamera {
  name?: string;
  px?: number;
  py?: number;
  pz?: number;
  rx?: number;
  ry?: number;
  dist?: number;
  height?: number;
}

export interface MatchBugReportSelectedUnit {
  unitID?: number;
  defName: string;
  hp?: number;
  maxHp?: number;
  xp?: number;
  tdRank?: number;
  tdKills?: number;
}

export interface MatchBugReportContext {
  gameFrame?: number;
  clock?: string;
  camera?: MatchBugReportCamera;
  cursorWorld?: { x: number; z: number };
  selectedUnits?: MatchBugReportSelectedUnit[];
  modeState?: Record<string, unknown>;
  recentErrors?: string[];
}

export interface MatchBugReport {
  reportId: string;
  reportSeq: number;
  source: MatchReportSource;
  category: MatchReportCategory;
  note: string;
  postGameNote?: string;
  playerNum: number;
  playerName: string;
  receivedAt: string; // ISO-8601
  approxGameSec?: number;
  gameFrame?: number;
  context?: MatchBugReportContext;
}

export interface MatchTelemetryTdLane {
  lane: number;
  team: number;
  playerId?: number;
  playerName: string;
  placement: number;
  eliminatedFrame?: number;
  wavesSurvived: number;
  lives: number;
  metal: number;
  kills: number;
  leaks: number;
  sabotageSpent: number;
  sabotageSends: number;
  sabotageLeaks: number;
}

export interface MatchTelemetryTdWave {
  wave: number;
  domains?: string[];
  totalHp?: number;
  count?: number;
  livesBefore?: number;
  livesAfter?: number;
  leakedByDef?: Record<string, number>;
  durationSec?: number;
  metalTotal?: number;
}

export interface MatchTelemetryTdTowerSummary {
  built: number;
  sold: number;
  maxRank: number;
  totalKills: number;
  totalDamage: number;
  totalMetalInvested: number;
  /** Sum of fractions of active waves each tower was present. */
  towerWaves?: number;
  /** Same fractions weighted by metal invested at that time. */
  metalWaves?: number;
}

export interface MatchTelemetryMobaChampion {
  defName: string;
  team: number;
  lane?: string;
  level?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  gold?: number;
}

export interface GlasswakeSummary {
  swarmKills: number;
  commanders: number;
  supplies: number;
  repairs: number;
  /** Omitted until the Crown arrives. */
  crownHealthPercent?: number;
}

export interface MatchTelemetrySnapshot {
  gameMode: CustomGameMode;
  updatedAt: string;
  gameFrame?: number;
  durationSec?: number;
  winner?: string | number | null;
  outcome?: string;
  glasswake?: GlasswakeSummary;
  // TD fields
  variant?: TdVariant;
  sabotage?: boolean;
  winnerLane?: number;
  laneResults?: MatchTelemetryTdLane[];
  waves?: MatchTelemetryTdWave[];
  towers?: Record<string, MatchTelemetryTdTowerSummary>;
  abilities?: { empCasts?: number; junoCasts?: number };
  waveReached?: number;
  livesRemaining?: number;
  // MOBA fields
  blueKills?: number;
  redKills?: number;
  turretFallTimes?: Array<{ side?: string; lane?: string; tier?: number; timeSec: number }>;
  champions?: MatchTelemetryMobaChampion[];
  // Standard fields
  teamCount?: number;
  customUnitsEnabled?: string[];
  customUnitsBuiltCount?: number;
  // Extensible bag for any mode-specific extras
  extra?: Record<string, unknown>;
}

export type MatchInterviewDifficulty = 'too_easy' | 'just_right' | 'too_hard';

export interface MatchInterviewSubmission {
  matchId: string;
  playerName: string;
  submittedAt: string;
  updatedAt?: string;
  funRating?: number; // 1-5
  difficulty?: MatchInterviewDifficulty;
  weakPicks?: string[];
  strongPicks?: string[];
  unfairWave?: number | null;
  tags?: string[];
  reportAnnotations?: Record<string, string>; // reportId -> post-game note
  freeText?: string;
}

/** Public-safe archived player metadata (strictly no passwords, tokens, or IPs). */
export interface MatchArchivePlayer {
  name: string;
  teamId?: number;
  allyTeamId?: number;
  isSpectator: boolean;
  isAi?: boolean;
  aiShortName?: string;
  faction?: string;
}

export interface MatchArchiveOutcome {
  status: 'completed' | 'stopped' | 'error' | 'in_progress';
  winner?: string | number | null;
  winningAllyTeams?: number[];
  waveReached?: number;
  livesRemaining?: number;
  result?: 'victory' | 'defeat' | 'draw' | 'unknown';
  detail?: string;
}

export interface MatchArchiveMeta {
  matchId: string;
  roomId: string;
  startedAt: string;
  endedAt?: string;
  durationSec: number;
  roomMode: RoomMode;
  gameMode: CustomGameMode;
  mapName: string;
  engineVersion: string;
  gameType: string;
  gitSha?: string;
  mutatorArchiveId?: string;
  mutatorSha256?: string;
  players: MatchArchivePlayer[];
  modOptions: Record<string, string>;
  outcome: MatchArchiveOutcome;
  pinned: boolean;
  adminNotes?: string;
  tags?: string[];
  reportCount: number;
  clientErrorCount: number;
  /** First sync mismatch in the dedicated log. The engine may omit the frame. */
  serverDesync?: { firstFrame?: number };
  interviewCount: number;
  avgFunRating?: number | null;
  totalBytes: number;
  hasReplay: boolean;
  hasInfolog: boolean;
  hasScript: boolean;
  hasTelemetry: boolean;
  identitiesMasked?: boolean;
}

export interface MatchArchiveStorageStats {
  archiveDir: string;
  usedBytes: number;
  maxBytes: number;
  usageRatio: number;
  matchCount: number;
  pinnedCount: number;
  pinnedBytes: number;
  pinnedWarning: boolean; // true when pinnedBytes > 0.8 * maxBytes
}

export interface AdminMatchesQuery {
  mode?: CustomGameMode;
  hasReports?: boolean;
  hasErrors?: boolean;
  pinned?: boolean;
  map?: string;
  since?: string;
  limit?: number;
  offset?: number;
}

export interface AdminMatchesListResponse {
  matches: MatchArchiveMeta[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminMatchDetailResponse {
  meta: MatchArchiveMeta;
  reports: MatchBugReport[];
  telemetry: MatchTelemetrySnapshot | null;
  interviews: MatchInterviewSubmission[];
  files: {
    replayBytes: number | null;
    infologBytes: number | null;
    scriptBytes: number | null;
    telemetryBytes: number | null;
    reportsBytes: number | null;
    interviewsBytes: number | null;
  };
}

export interface MatchPatchRequest {
  pinned?: boolean;
  adminNotes?: string;
  tags?: string[];
}

export interface AdminAnalyticsSummary {
  mode: CustomGameMode | 'all';
  days: number;
  matchCount: number;
  completedCount: number;
  avgDurationSec: number;
  reportCategoryCounts: Record<string, number>;
  matchesWithErrors: number;
  interviewCount: number;
  avgFunRating: number | null;
  difficultyCounts: Record<MatchInterviewDifficulty, number>;
  glasswake?: {
    decidedMatches: number;
    matchesWithWave: number;
    avgWaveReached: number | null;
    victoryRate: number;
  };
  td?: {
    avgWaveReached: number | null;
    victoryRate: number | null;
    topLeakedCreeps: Array<{ defName: string; count: number }>;
    towerStats: Array<{
      towerId: string;
      matchesBuilt: number;
      totalBuilt: number;
      totalKills: number;
      totalDamage: number;
      totalMetalInvested: number;
      /** Legacy cumulative ratio, retained for existing API clients. */
      damagePerMetal: number;
      damagePerTowerWave?: number;
      damagePerMetalWave?: number;
    }>;
  };
}

export interface LastCompletedMatchReportRef {
  reportId: string;
  reportSeq: number;
  category: MatchReportCategory;
  note: string;
  postGameNote?: string;
  playerName: string;
  approxGameSec?: number;
  gameFrame?: number;
}

export interface LastCompletedMatchSummary {
  glasswake?: GlasswakeSummary;
  matchId: string;
  roomId: string;
  gameMode: CustomGameMode;
  mapName: string;
  durationSec: number;
  endedAt: string;
  interviewExpiresAt: string; // endedAt + 15 minutes
  outcomeSummary: string;
  builtTowers?: string[];
  maxWave?: number;
  reports: LastCompletedMatchReportRef[];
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
  | { type: 'lobby_activity' }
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
  | { type: 'kick_member'; memberId: string }
  | { type: 'grant_edit_access'; targetMemberId: string }
  | { type: 'revoke_edit_access'; targetMemberId: string }
  | { type: 'leave_room' }
  | { type: 'close_room' };

export type ServerWsMessage =
  | { type: 'afk_warning'; remainingMs: number | null }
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

/** Private account data. Never include in room state, player stats or launch scripts. */
export interface PlayerAccount {
  /** Number of completed missions from the start of each story, keyed by campaign ID. */
  campaignProgress?: Record<string, number>;
  id: string;
  email: string;
  name: string;
  can_host: boolean;
  admin: boolean;
}

export interface PrivacyVersion {
  adultsOnly?: boolean;
  version: number;
  digest: string;
  summary: string;
  material: boolean;
  publishedAt: number;
  effectiveAt: number;
}

export interface PrivacyDocument extends PrivacyVersion {
  markdown: string;
}

export interface PrivacyStatus {
  adultConfirmed?: boolean;
  current: PrivacyVersion | null;
  upcoming: PrivacyVersion | null;
  required: boolean;
  accountId?: string;
}

export interface HistoryMatch {
  id: string;
  started: string;
  seconds: number;
  mode: CustomGameMode | 'resume';
  game: CustomGameMode;
  map: string;
  status: string;
  result: string;
  humans: number;
  bots: number;
  difficulty: string | null;
  wave: number | null;
  lives: number | null;
  blue: number | null;
  red: number | null;
}

export interface MatchHistory {
  total: number;
  played: number;
  wins: number;
  losses: number;
  seconds: number;
  matches: HistoryMatch[];
  pageSize: number;
}

export interface HistoryPlayer {
  name: string;
  mine: number;
  ai: number;
  spectator: number;
  team: number | null;
  side: number | null;
  faction: string | null;
  result: string;
  defeated: string | null;
  left: string | null;
  lane: string | null;
  champion: string | null;
  level: number | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  gold: number | null;
}

export interface MatchSummary extends HistoryMatch {
  glasswake?: GlasswakeSummary;
  players: HistoryPlayer[];
  waves: { wave: number; lives: number | null; enemies: number | null }[];
  towers: {
    type: string;
    built: number;
    kills: number;
    damage: number;
    damagePerTowerWave: number | null;
    damagePerMetalWave: number | null;
  }[];
  lanes: { lane: number; kills: number; leaks: number; place: number }[];
  units: { team: number; finished: number; lost: number; kills: number }[];
  customUnits: number | null;
}

export interface HistoryReviewRow {
  participant: number;
  slot: number;
  match: string;
  name: string;
  map: string;
  mode: string;
  started: string;
  seconds: number;
  spectator: number;
  imported: number;
}
