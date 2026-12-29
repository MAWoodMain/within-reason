import { type AiKind, type BarAiCatalogEntry } from '@within-reason/shared';
import { type RoomSlot } from '../../../rosterLogic.js';

export interface BotOptionSpec {
  id: string;
  label: string;
  aiShortName: string;
  aiKind: AiKind;
  aiOptions?: Record<string, string>;
}

export const MOBA_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = [
  {
    id: 'NullAI',
    label: 'MOBA Bot (Instant)',
    aiShortName: 'NullAI',
    aiKind: 'lua',
  },
];

export const BARB_DIFFICULTIES: ReadonlyArray<{
  key: string;
  label: string;
}> = [
  { key: 'easy', label: 'Easy' },
  { key: 'medium', label: 'Medium' },
  { key: 'hard', label: 'Hard' },
  { key: 'hard_aggressive', label: 'Hard Aggressive' },
];

export const BARB_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = BARB_DIFFICULTIES.map(
  (d) => ({
    id: `BARb:${d.key}`,
    label: d.label,
    aiShortName: 'BARb',
    aiKind: 'skirmish',
    aiOptions: { profile: d.key },
  }),
);

export const COOP_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = [
  {
    id: 'RaptorsAI',
    label: 'RaptorsAI',
    aiShortName: 'RaptorsAI',
    aiKind: 'lua',
  },
  {
    id: 'ScavengersAI',
    label: 'ScavengersAI',
    aiShortName: 'ScavengersAI',
    aiKind: 'lua',
  },
];

export const SIMPLE_LUA_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = [
  {
    id: 'SimpleAI',
    label: 'SimpleAI',
    aiShortName: 'SimpleAI',
    aiKind: 'lua',
  },
  {
    id: 'SimpleDefenderAI',
    label: 'SimpleDefenderAI',
    aiShortName: 'SimpleDefenderAI',
    aiKind: 'lua',
  },
  {
    id: 'SimpleConstructorAI',
    label: 'SimpleConstructorAI',
    aiShortName: 'SimpleConstructorAI',
    aiKind: 'lua',
  },
];

export function formatBotDisplayName(slot: RoomSlot, isMoba: boolean): string {
  const shortName = slot.aiShortName ?? 'BARb';
  if (isMoba && shortName.trim().toLowerCase() === 'nullai') {
    const raw = slot.aiDisplayName?.trim();
    if (raw) {
      const suffixMatch = /^nullai(?:[_\s-]+(\d+))?$/i.exec(raw);
      if (suffixMatch) {
        return suffixMatch[1] ? `MOBA Bot ${suffixMatch[1]}` : 'MOBA Bot';
      }
      return raw;
    }
    return 'MOBA Bot';
  }
  return (
    slot.aiDisplayName ||
    `${shortName}${slot.aiOptions?.profile ? ` (${slot.aiOptions.profile})` : ''}`
  );
}

export function getExtraBotOptions(
  luaAIs: readonly BarAiCatalogEntry[],
  skirmishAIs: readonly BarAiCatalogEntry[],
  isMoba: boolean,
): BotOptionSpec[] {
  const coreIds = new Set<string>([
    ...(isMoba ? MOBA_BOT_OPTIONS.map((b) => b.id) : []),
    ...BARB_BOT_OPTIONS.map((b) => b.id),
    ...COOP_BOT_OPTIONS.map((b) => b.id),
    ...SIMPLE_LUA_BOT_OPTIONS.map((b) => b.id),
  ]);
  const extras: BotOptionSpec[] = [];

  for (const ai of skirmishAIs) {
    if (ai.profiles && ai.profiles.length > 0) {
      for (const prof of ai.profiles) {
        const id = `${ai.shortName}:${prof.key}`;
        if (!coreIds.has(id)) {
          coreIds.add(id);
          extras.push({
            id,
            label: `${ai.name || ai.shortName} (${prof.name})`,
            aiShortName: ai.shortName,
            aiKind: ai.kind,
            aiOptions: { profile: prof.key },
          });
        }
      }
    } else if (!coreIds.has(ai.shortName)) {
      coreIds.add(ai.shortName);
      extras.push({
        id: ai.shortName,
        label: ai.name || ai.shortName,
        aiShortName: ai.shortName,
        aiKind: ai.kind,
      });
    }
  }

  for (const ai of luaAIs) {
    if (!coreIds.has(ai.shortName)) {
      coreIds.add(ai.shortName);
      extras.push({
        id: ai.shortName,
        label: ai.name || ai.shortName,
        aiShortName: ai.shortName,
        aiKind: ai.kind,
      });
    }
  }

  return extras;
}
