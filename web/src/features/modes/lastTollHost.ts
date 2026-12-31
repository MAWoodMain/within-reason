import { LAST_TOLL_CAMPAIGN } from '@within-reason/shared';
import { completedMissions, missionLimit, missionLock } from '../../campaign.js';
import { lastTollSetup } from '../../components/LastTollPanel.js';
import { lobbyCover } from '../../components/LobbyCover.js';
import type { HostContext } from './hostForms.js';

export class LastTollHost {
  private mission: string;

  constructor(private campaignProgress?: Record<string, number>) {
    this.mission = this.suggestedMission;
  }

  private get campaignCompleted(): number | undefined {
    return completedMissions(LAST_TOLL_CAMPAIGN, this.campaignProgress);
  }

  private get suggestedMission(): string {
    const completed = this.campaignCompleted;
    const limit = completed === undefined ? 1 : missionLimit(LAST_TOLL_CAMPAIGN, completed);
    return LAST_TOLL_CAMPAIGN.missions[Math.max(0, limit - 1)];
  }

  updateCampaignProgress(root: HTMLElement, busy: boolean, progress: Record<string, number>): void {
    const previous = this.campaignCompleted;
    const followLatest = this.mission === this.suggestedMission;
    this.campaignProgress = progress;
    if (previous === this.campaignCompleted) return;
    if (followLatest || missionLock(LAST_TOLL_CAMPAIGN, this.mission, this.campaignCompleted)) {
      this.mission = this.suggestedMission;
    }
    const panel = root.querySelector('.lt-setup');
    if (!panel) return;
    const focused = document.activeElement?.id === 'lt_mission';
    const setup = lastTollSetup(this.mission, id => { this.mission = id; }, this.campaignCompleted);
    panel.replaceChildren(...Array.from(setup.children));
    const submit = root.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = busy || missionLimit(LAST_TOLL_CAMPAIGN, this.campaignCompleted) <= 0;
    if (focused) root.querySelector<HTMLSelectElement>('#lt_mission')?.focus({ preventScroll: true });
  }

  params() {
    return {
      gameMode: LAST_TOLL_CAMPAIGN.mode,
      title: 'The Forty-First Answer',
      modOptions: { [LAST_TOLL_CAMPAIGN.missionOption]: this.mission },
    };
  }

  append(form: HTMLFormElement, { submit }: HostContext): void {
    if (missionLimit(LAST_TOLL_CAMPAIGN, this.campaignCompleted) <= 0) submit.disabled = true;
    form.append(
      lobbyCover({
        art: 'last-toll',
        kicker: 'The Order of the Last Toll · 1–2 players',
        title: 'The Forty-First Answer',
        description: 'Lead a foundry crew into Mercy Basin. Build a base and fight through nine story missions solo or with a second commander.',
      }),
      lastTollSetup(this.mission, id => { this.mission = id; }, this.campaignCompleted),
    );
  }
}
