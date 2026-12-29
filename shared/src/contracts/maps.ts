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
