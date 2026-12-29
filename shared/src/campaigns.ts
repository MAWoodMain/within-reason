import { LAST_TOLL_MAX_PLAYERS, LAST_TOLL_MISSIONS, LAST_TOLL_TITLES, type CustomGameMode } from './gameModes.js';

/** Keep published mission IDs in order. A new story or a reordered arc needs a new id. */
export interface CampaignDefinition {
  readonly id: string;
  readonly mode: CustomGameMode;
  readonly title: string;
  readonly missionTitles: readonly string[];
  /** Bound the team counters accepted from gameplay reports. */
  readonly maxTeams: number;
  readonly missionOption: string;
  readonly missions: readonly string[];
  /** Number of timed objectives within each mission, when reported. */
  readonly stagesPerMission: number;
}

export const LAST_TOLL_CAMPAIGN = {
  id: 'lasttoll',
  mode: 'lasttoll',
  title: 'The Forty-First Answer',
  missionTitles: LAST_TOLL_TITLES,
  maxTeams: LAST_TOLL_MAX_PLAYERS + 1,
  missionOption: 'lt_mission',
  missions: LAST_TOLL_MISSIONS,
  stagesPerMission: 3,
} as const satisfies CampaignDefinition;

export const CAMPAIGNS: readonly CampaignDefinition[] = [LAST_TOLL_CAMPAIGN];

export function campaignForMode(mode?: string): CampaignDefinition | undefined {
  return CAMPAIGNS.find(campaign => campaign.mode === mode);
}

/** Number of playable missions, including replays. A missing account binding has no access. */
export function campaignUnlocked(campaign: CampaignDefinition, completed: number): number {
  if (!Number.isSafeInteger(completed) || completed < 0) return 0;
  return Math.min(campaign.missions.length, completed + 1);
}

export function campaignAllows(campaign: CampaignDefinition, completed: number, mission: string): boolean {
  const index = campaign.missions.indexOf(mission);
  return index >= 0 && index < campaignUnlocked(campaign, completed);
}
