import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  TIER_START_ECO_SCALE_DEFAULT,
  TIER_START_ECO_SCALE_MAX,
  TIER_START_ECO_SCALE_MIN,
  type AiKind,
  type FactionChoice,
  type LobbyPreset,
  type LobbyPresetBot,
  type StartBoxRect,
  type StartPosType,
  type TierStartBranch,
  type TierStartConfig,
  type TierStartTier,
} from '@within-reason/shared';

const LUA_AI_NAMES = new Set([
  'raptorsai',
  'scavengersai',
  'simpleai',
  'simpledefenderai',
  'simpleconstructorai',
]);

const BUILTIN_TIMESTAMP = '2026-01-01T00:00:00.000Z';

const BUILTIN_PRESETS: readonly LobbyPreset[] = [
  {
    id: 'builtin-standard',
    name: 'Standard Team PvP',
    description: 'Clean BAR team defaults with balanced starting resources.',
    builtIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    modOptions: {},
  },
  {
    id: 'builtin-high-eco',
    name: 'Fast High-Eco (2x Income & BP)',
    description: 'Double resource income and buildpower with 2000 starting metal/energy.',
    builtIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    modOptions: {
      multiplier_resourceincome: '2',
      multiplier_buildpower: '2',
      startmetal: '2000',
      startenergy: '2000',
      maxunits: '3000',
    },
  },
  {
    id: 'builtin-raptors',
    name: 'Raptors Survival (Normal)',
    description: 'Co-op defense against Raptors wave AI with Extra Units enabled.',
    builtIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    modOptions: {
      raptor_difficulty: 'normal',
      raptor_graceperiodmult: '1',
      experimentalextraunits: '1',
    },
    bots: [
      {
        allyTeamId: 1,
        aiShortName: 'RaptorsAI',
        aiKind: 'lua',
      },
    ],
  },
  {
    id: 'builtin-scavengers',
    name: 'Scavengers Invasion (Normal)',
    description: 'Co-op survival against Scavengers wave AI with Extra Units enabled.',
    builtIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    modOptions: {
      scav_difficulty: 'normal',
      scav_graceperiodmult: '1',
      experimentalextraunits: '1',
    },
    bots: [
      {
        allyTeamId: 1,
        aiShortName: 'ScavengersAI',
        aiKind: 'lua',
      },
    ],
  },
  {
    id: 'builtin-experimental',
    name: 'Extra Units + Legion Faction',
    description: 'Unlocks experimental extra units and the Legion faction.',
    builtIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    modOptions: {
      experimentalextraunits: '1',
      experimentallegionfaction: '1',
    },
  },
];

const BUILTIN_IDS = new Set(BUILTIN_PRESETS.map((p) => p.id));

function defaultPresetsFilePath(): string {
  const cacheDir =
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data');
  return path.join(cacheDir, 'presets.json');
}

function clonePreset(preset: LobbyPreset): LobbyPreset {
  return {
    ...preset,
    modOptions: { ...preset.modOptions },
    ...(preset.startBoxes
      ? { startBoxes: preset.startBoxes.map((b) => ({ ...b })) }
      : {}),
    ...(preset.bots
      ? {
          bots: preset.bots.map((bot) => ({
            ...bot,
            ...(bot.aiOptions ? { aiOptions: { ...bot.aiOptions } } : {}),
          })),
        }
      : {}),
    ...(preset.enabledCustomUnits
      ? { enabledCustomUnits: [...preset.enabledCustomUnits] }
      : {}),
    ...(preset.tierStart === null
      ? { tierStart: null }
      : preset.tierStart !== undefined
        ? { tierStart: { ...preset.tierStart } }
        : {}),
  };
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Untitled Preset';
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  return cleaned || 'Untitled Preset';
}

function sanitizeOptionalString(raw: unknown, maxLen = 500): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned || undefined;
}

function sanitizeModOptions(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    if (typeof v === 'string') {
      out[key] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = String(v);
    } else if (typeof v === 'boolean') {
      out[key] = v ? '1' : '0';
    }
  }
  return out;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function roundBoxCoord(val: number): number {
  return Math.round(clamp01(val) * 10_000) / 10_000;
}

function sanitizeStartBoxes(raw: unknown): StartBoxRect[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const boxes: StartBoxRect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const l = Number(obj.left);
    const t = Number(obj.top);
    const r = Number(obj.right);
    const b = Number(obj.bottom);
    if (
      !Number.isFinite(l) ||
      !Number.isFinite(t) ||
      !Number.isFinite(r) ||
      !Number.isFinite(b)
    ) {
      continue;
    }
    const left = roundBoxCoord(Math.min(l, r));
    const right = roundBoxCoord(Math.max(l, r));
    const top = roundBoxCoord(Math.min(t, b));
    const bottom = roundBoxCoord(Math.max(t, b));
    boxes.push({ left, top, right, bottom });
  }
  return boxes.length > 0 ? boxes : undefined;
}

function sanitizeFaction(raw: unknown): FactionChoice | undefined {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'armada') return 'Armada';
    if (lower === 'cortex') return 'Cortex';
    if (lower === 'legion') return 'Legion';
    if (lower === 'random') return 'Random';
    return undefined;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    switch (Math.trunc(raw)) {
      case 0:
        return 'Armada';
      case 1:
        return 'Cortex';
      case 2:
        return 'Random';
      case 3:
      case 4:
        return 'Legion';
      default:
        return undefined;
    }
  }
  return undefined;
}

function inferAiKind(shortName: string): AiKind {
  const lower = shortName.trim().toLowerCase();
  if (
    LUA_AI_NAMES.has(lower) ||
    /^(raptors|scavengers|simple).*ai$/i.test(lower)
  ) {
    return 'lua';
  }
  return 'skirmish';
}

const VALID_TIER_START_TIERS = new Set<TierStartTier>(['t2', 't3', 't4']);
const VALID_TIER_START_BRANCHES = new Set<TierStartBranch>([
  'auto',
  'bots',
  'vehicles',
  'air',
  'sea',
]);

function sanitizeStartBranch(raw: unknown): TierStartBranch | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return VALID_TIER_START_BRANCHES.has(trimmed as TierStartBranch)
    ? (trimmed as TierStartBranch)
    : undefined;
}

function sanitizeTierStart(raw: unknown): TierStartConfig | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const tier = typeof obj.tier === 'string' ? obj.tier.trim() : '';
  if (!VALID_TIER_START_TIERS.has(tier as TierStartTier)) {
    return undefined;
  }
  const rawScale =
    typeof obj.ecoScale === 'number'
      ? obj.ecoScale
      : typeof obj.ecoScale === 'string' && obj.ecoScale.trim() !== ''
        ? Number(obj.ecoScale)
        : Number.NaN;
  const clamped = Number.isFinite(rawScale)
    ? Math.max(
        TIER_START_ECO_SCALE_MIN,
        Math.min(TIER_START_ECO_SCALE_MAX, rawScale),
      )
    : TIER_START_ECO_SCALE_DEFAULT;
  const ecoScale = Math.round(clamped * 100) / 100;
  return {
    tier: tier as TierStartTier,
    ecoScale,
  };
}

function sanitizeBots(raw: unknown): LobbyPresetBot[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const bots: LobbyPresetBot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const aiShortName =
      typeof obj.aiShortName === 'string' ? obj.aiShortName.trim() : '';
    if (!aiShortName) continue;
    const allyTeamId =
      typeof obj.allyTeamId === 'number' && Number.isFinite(obj.allyTeamId)
        ? Math.max(0, Math.trunc(obj.allyTeamId))
        : 1;
    const aiKind: AiKind =
      obj.aiKind === 'lua' || obj.aiKind === 'skirmish'
        ? obj.aiKind
        : inferAiKind(aiShortName);
    const bot: LobbyPresetBot = {
      allyTeamId,
      aiShortName,
      aiKind,
    };
    if (typeof obj.aiVersion === 'string' && obj.aiVersion.trim()) {
      bot.aiVersion = obj.aiVersion.trim();
    }
    if (obj.aiOptions && typeof obj.aiOptions === 'object' && !Array.isArray(obj.aiOptions)) {
      const opts = sanitizeModOptions(obj.aiOptions);
      if (Object.keys(opts).length > 0) {
        bot.aiOptions = opts;
      }
    }
    const faction = sanitizeFaction(obj.faction);
    if (faction) bot.faction = faction;
    if (typeof obj.handicap === 'number' && Number.isFinite(obj.handicap)) {
      bot.handicap = obj.handicap;
    }
    const startBranch = sanitizeStartBranch(obj.startBranch);
    if (startBranch) bot.startBranch = startBranch;
    bots.push(bot);
  }
  return bots.length > 0 ? bots : undefined;
}

function sanitizeStartPosType(raw: unknown): StartPosType | undefined {
  if (raw === 0 || raw === 1 || raw === 2 || raw === 3) {
    return raw;
  }
  return undefined;
}

function sanitizeEnabledCustomUnits(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const seen = new Set<string>();
  const units: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 64 || /[\x00-\x1f\x7f\s/\\]/.test(trimmed)) {
      continue;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      units.push(trimmed);
    }
  }
  return units.length > 0 ? units : undefined;
}

function sanitizePresetId(raw: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (
      trimmed &&
      !BUILTIN_IDS.has(trimmed) &&
      !trimmed.startsWith('builtin-') &&
      /^[a-zA-Z0-9._-]{1,80}$/.test(trimmed)
    ) {
      return trimmed;
    }
  }
  return `preset-${crypto.randomUUID()}`;
}

export type SavePresetInput = Omit<
  LobbyPreset,
  'id' | 'updatedAt' | 'builtIn'
> & { id?: string };

export class PresetStore {
  private readonly filePath: string;

  constructor(filePath?: string) {
    this.filePath = filePath ?? defaultPresetsFilePath();
  }

  private readUserPresets(): LobbyPreset[] {
    if (!fs.existsSync(this.filePath)) {
      return [];
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      const results: LobbyPreset[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const obj = item as Record<string, unknown>;
        const id = typeof obj.id === 'string' ? obj.id.trim() : '';
        if (!id || BUILTIN_IDS.has(id) || id.startsWith('builtin-')) continue;
        const startPosType = sanitizeStartPosType(obj.startPosType);
        const startBoxes = sanitizeStartBoxes(obj.startBoxes);
        const bots = sanitizeBots(obj.bots);
        const enabledCustomUnits = sanitizeEnabledCustomUnits(obj.enabledCustomUnits);
        const tierStart = sanitizeTierStart(obj.tierStart);
        const description = sanitizeOptionalString(obj.description);
        const mapName = sanitizeOptionalString(obj.mapName, 200);
        results.push({
          id,
          name: sanitizeName(obj.name),
          ...(description ? { description } : {}),
          builtIn: false,
          updatedAt:
            typeof obj.updatedAt === 'string' && obj.updatedAt
              ? obj.updatedAt
              : new Date().toISOString(),
          ...(mapName ? { mapName } : {}),
          ...(startPosType !== undefined ? { startPosType } : {}),
          modOptions: sanitizeModOptions(obj.modOptions),
          ...(startBoxes ? { startBoxes } : {}),
          ...(bots ? { bots } : {}),
          ...(enabledCustomUnits ? { enabledCustomUnits } : {}),
          ...(tierStart !== undefined ? { tierStart } : {}),
        });
      }
      return results;
    } catch {
      return [];
    }
  }

  private writeUserPresets(presets: LobbyPreset[]): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(
      dir,
      `.${path.basename(this.filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
    );
    fs.writeFileSync(tmpPath, JSON.stringify(presets, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  list(): LobbyPreset[] {
    const userPresets = this.readUserPresets();
    return [...BUILTIN_PRESETS.map(clonePreset), ...userPresets.map(clonePreset)];
  }

  save(input: SavePresetInput): LobbyPreset {
    const id = sanitizePresetId(input.id);
    const description = sanitizeOptionalString(input.description);
    const mapName = sanitizeOptionalString(input.mapName, 200);
    const startPosType = sanitizeStartPosType(input.startPosType);
    const startBoxes = sanitizeStartBoxes(input.startBoxes);
    const bots = sanitizeBots(input.bots);
    const enabledCustomUnits = sanitizeEnabledCustomUnits(
      input.enabledCustomUnits,
    );
    const tierStart = sanitizeTierStart(input.tierStart);

    const saved: LobbyPreset = {
      id,
      name: sanitizeName(input.name),
      ...(description ? { description } : {}),
      builtIn: false,
      updatedAt: new Date().toISOString(),
      ...(mapName ? { mapName } : {}),
      ...(startPosType !== undefined ? { startPosType } : {}),
      modOptions: sanitizeModOptions(input.modOptions),
      ...(startBoxes ? { startBoxes } : {}),
      ...(bots ? { bots } : {}),
      ...(enabledCustomUnits ? { enabledCustomUnits } : {}),
      ...(tierStart !== undefined ? { tierStart } : {}),
    };

    const userPresets = this.readUserPresets();
    const existingIdx = userPresets.findIndex((p) => p.id === id);
    if (existingIdx >= 0) {
      userPresets[existingIdx] = saved;
    } else {
      userPresets.push(saved);
    }
    this.writeUserPresets(userPresets);
    return clonePreset(saved);
  }

  delete(id: string): boolean {
    if (!id || BUILTIN_IDS.has(id) || id.startsWith('builtin-')) {
      return false;
    }
    const userPresets = this.readUserPresets();
    const next = userPresets.filter((p) => p.id !== id);
    if (next.length === userPresets.length) {
      return false;
    }
    this.writeUserPresets(next);
    return true;
  }

  importChobbyPresets(rawJson: Record<string, unknown>): LobbyPreset[] {
    if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
      return [];
    }

    const imported: LobbyPreset[] = [];
    for (const [presetName, rawEntry] of Object.entries(rawJson)) {
      if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
        continue;
      }
      const entry = rawEntry as Record<string, unknown>;
      const mapName =
        typeof entry.Map === 'string' && entry.Map.trim()
          ? entry.Map.trim()
          : undefined;
      const modOptions = sanitizeModOptions(entry.Modoptions);

      // Normalize Chobby 0..200 start boxes (coordinates may be numbers or numeric strings)
      let startBoxes: StartBoxRect[] | undefined;
      const rawBoxes = entry['Start Boxes'];
      if (Array.isArray(rawBoxes) && rawBoxes.length > 0) {
        const parsedCoords: Array<{ l: number; t: number; r: number; b: number }> = [];
        let needs200Scale = false;
        for (const box of rawBoxes) {
          if (!box || typeof box !== 'object') continue;
          const b = box as Record<string, unknown>;
          const l = Number(b.left);
          const t = Number(b.top);
          const r = Number(b.right);
          const bt = Number(b.bottom);
          if (
            !Number.isFinite(l) ||
            !Number.isFinite(t) ||
            !Number.isFinite(r) ||
            !Number.isFinite(bt)
          ) {
            continue;
          }
          if (l > 1 || t > 1 || r > 1 || bt > 1) {
            needs200Scale = true;
          }
          parsedCoords.push({ l, t, r, b: bt });
        }
        if (parsedCoords.length > 0) {
          const divisor = needs200Scale ? 200 : 1;
          startBoxes = parsedCoords.map(({ l, t, r, b }) => ({
            left: roundBoxCoord(Math.min(l, r) / divisor),
            top: roundBoxCoord(Math.min(t, b) / divisor),
            right: roundBoxCoord(Math.max(l, r) / divisor),
            bottom: roundBoxCoord(Math.max(t, b) / divisor),
          }));
        }
      }

      // Map Chobby Bots object (note: Chobby stores empty bots as `[]`)
      let bots: LobbyPresetBot[] | undefined;
      const rawBots = entry.Bots;
      if (rawBots && typeof rawBots === 'object' && !Array.isArray(rawBots)) {
        const mappedBots: LobbyPresetBot[] = [];
        for (const rawBot of Object.values(rawBots as Record<string, unknown>)) {
          if (!rawBot || typeof rawBot !== 'object' || Array.isArray(rawBot)) {
            continue;
          }
          const b = rawBot as Record<string, unknown>;
          const aiLib = typeof b.aiLib === 'string' ? b.aiLib.trim() : '';
          if (!aiLib) continue;
          const allyNum = Number(b.allyNumber);
          const allyTeamId =
            Number.isFinite(allyNum) && allyNum >= 0 ? Math.trunc(allyNum) : 1;
          const bot: LobbyPresetBot = {
            allyTeamId,
            aiShortName: aiLib,
            aiKind: inferAiKind(aiLib),
          };
          const faction = sanitizeFaction(b.side);
          if (faction) bot.faction = faction;
          const handicap = Number(b.handicap);
          if (Number.isFinite(handicap) && handicap !== 0) {
            bot.handicap = handicap;
          }
          mappedBots.push(bot);
        }
        if (mappedBots.length > 0) {
          bots = mappedBots;
        }
      }

      const saved = this.save({
        name: presetName,
        ...(mapName ? { mapName } : {}),
        ...(startBoxes ? { startPosType: 2 as StartPosType, startBoxes } : {}),
        modOptions,
        ...(bots ? { bots } : {}),
      });
      imported.push(saved);
    }

    return imported;
  }
}
