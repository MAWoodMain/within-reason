import {
  campaignAllows, campaignUnlocked, type CampaignDefinition,
} from '@within-reason/shared';

// Account-free servers omit progress. A tracked account with no record starts at mission one.
export function completedMissions(
  campaign: CampaignDefinition,
  progress?: Record<string, number>,
): number | undefined {
  return progress === undefined ? undefined : progress[campaign.id] ?? 0;
}

export function missionLimit(
  campaign: CampaignDefinition,
  completed?: number,
  partyLimit?: number,
): number {
  const personal = completed === undefined ? campaign.missions.length : campaignUnlocked(campaign, completed);
  return Math.min(personal, partyLimit ?? personal);
}

export function missionLock(
  campaign: CampaignDefinition,
  mission: string,
  completed?: number,
): string {
  if (completed === undefined || campaignAllows(campaign, completed, mission)) return '';
  const chapter = campaign.missions.indexOf(mission) + 1;
  if (chapter < 2 || completed < 0) return 'Campaign progress unavailable. You can spectate.';
  return `Mission ${chapter} locked. Win mission ${chapter - 1} to play.`;
}
