// Private operator-side projection. Only review is eligible for export after
// inspection. privateNotes may contain personal data and is for local display.
import { LAST_TOLL_MAPS } from '../../shared/src/lastTollMaps.js';
import { tacticalReplay } from '../../server/src/archive/tacticalReplay.js';
import { campaignReview, type ReviewInput } from '../../server/src/archive/campaignReview.js';

const maxReplay = 16 * 1024 * 1024;
const maxSeconds = 86400;

function counter(n: number, max: number) {
  return Number.isInteger(n) && n >= 0 && n <= max;
}

async function replayForMission(text: unknown, mission: number) {
  if (typeof text !== 'string' || !text || text.length > 4 * Math.ceil(maxReplay / 3)) return null;
  const bytes = Buffer.from(text, 'base64');
  if (bytes.length > maxReplay || bytes.toString('base64') !== text) return null;
  try {
    const replay = await tacticalReplay(bytes, LAST_TOLL_MAPS[mission - 1].name);
    if (replay.durationSeconds > maxSeconds || replay.departures.length > 256 ||
        replay.activity.length > maxSeconds / 15 ||
        replay.orders.some(order => !counter(order[0], maxSeconds)) ||
        replay.departures.some(event => !counter(event[0], maxSeconds))) return null;
    return replay;
  } catch {
    // A bad recording should not make the accompanying interviews unusable.
    return null;
  }
}

export async function extract(input: ReviewInput & { replay?: string }) {
  const privateNotes: string[] = [];
  const review = campaignReview(input, privateNotes);
  return {
    review: {...review, replay: await replayForMission(input.replay, review.mission)},
    privateNotes,
  };
}
