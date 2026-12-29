import { expect, it } from 'vitest';
import { CAMPAIGNS, campaignAllows, campaignForMode, campaignUnlocked } from '@within-reason/shared';

it('resolves each story and ordered mission ID without ambiguity', () => {
  expect(new Set(CAMPAIGNS.map(c => c.id)).size).toBe(CAMPAIGNS.length);
  for (const campaign of CAMPAIGNS) {
    expect(campaignForMode(campaign.mode)).toBe(campaign);
    expect(campaign.missionOption).toMatch(/^[a-zA-Z0-9_]+$/);
    expect(campaign.missions.length).toBeGreaterThan(0);
    expect(new Set(campaign.missions).size).toBe(campaign.missions.length);
    expect(campaign.missions.every(id => id.trim() !== '')).toBe(true);
    expect(campaign.missionTitles).toHaveLength(campaign.missions.length);
    expect(Number.isSafeInteger(campaign.stagesPerMission)).toBe(true);
    expect(campaign.stagesPerMission).toBeGreaterThan(0);
    expect(campaign.maxTeams).toBeGreaterThanOrEqual(2);
  }
  expect(campaignForMode('resume')).toBeUndefined();
});

it('allows only the next mission and replays regardless of the spelling of mission IDs', () => {
  const story = { ...CAMPAIGNS[0], missions: ['start', '10', '2', 'end'] };
  for (const invalid of [-1, 0.5, Infinity, NaN]) expect(campaignUnlocked(story, invalid)).toBe(0);
  for (let won = 0; won <= story.missions.length; won++) {
    expect(campaignAllows(story, won, 'unknown')).toBe(false);
    expect(story.missions.filter(id => campaignAllows(story, won, id))).toEqual(story.missions.slice(0, won + 1));
  }
});
