import type { FactionChoice } from '../gameModes.js';
import type { AiKind, StartPosType, TierStartBranch, TierStartConfig } from './lobby.js';
import type { StartBoxRect } from './maps.js';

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
