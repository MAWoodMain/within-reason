// Public summaries are a projection of the more detailed machine evidence.
export interface StrategySeat {
  seat: number;
  faction: string;
  rating: number | null;
  uncertainty: number | null;
  won: boolean | null;
  factory: string | null;
  factorySeconds: number | null;
  armedSeconds: number | null;
  damageSeconds: number | null;
  extractors180: number | null;
  metal180: number | null;
  opening: { unit: string; seconds: number }[];
}
export interface StrategyGame {
  id: string;
  map: string;
  build: string;
  duration: number | null;
  observed: number;
  players: StrategySeat[];
  strategies: { id: string; name: string; seat: number; revision?: number }[];
}
export interface StrategyAnalysis extends StrategyGame {
  version: string;
  split: 'development' | 'holdout' | null;
  detail: Record<string, unknown>;
}
export interface StrategyInput {
  name: string;
  description: string;
  tags: string[];
  steps: string[];
  evidence: { gameId: string; seat: number }[];
}
export interface KnownStrategy extends StrategyInput {
  evidenceCount?: number;
  id: string;
  revision: number;
  maps: { map: string; games: number; total: number }[];
}
export interface StrategyMap {
  map: string;
  games: number;
  strategies: { id: string; name: string; games: number }[];
}
export interface StrategyQuery {
  map?: string;
  strategy?: string;
  q?: string;
  limit?: number;
  offset?: number;
}
export interface StrategyPage<T> { items: T[]; total: number }

// Observer view. All times in simulation seconds, coordinates in world units.
export interface StrategyTimeline {
  map: string;
  width: number;
  height: number;
  observed: number;
  players: {
    seat: number;
    spawn: { x: number; z: number } | null;
    buildings: { id: number; unit: string; role: string; x: number; z: number; seconds: number; lost: number | null }[];
    samples: {
      seconds: number;
      commander: { x: number; z: number } | null;
      mobiles: { id: number; unit: string; role: string; x: number; z: number }[];
    }[];
    hits: { seconds: number; x: number; z: number; amount: number; target: string }[];
  }[];
}

// Each sparse cell is [column, row, distinct games]. Origin at top left.
export type StrategyCell = [number, number, number];
export interface StrategyDensity {
  map: string;
  gameId: string;
  width: number;
  height: number;
  grid: number;
  windows: {
    start: number;
    end: number;
    games: number;
    hits: StrategyCell[];
    extractors: StrategyCell[];
    buildings: StrategyCell[];
  }[];
}
