import { parseSdfzBuffer } from '../analyzer/sdfzParser.js';

// Never forward a demo packet or parser object. Emit only coarse relative
// times, match-local slots and tactical positions on a 64-elmo grid.
export async function tacticalReplay(input: Buffer, expectedMap?: string) {
  const { summary, preview } = await parseSdfzBuffer(input, 64 * 1024 * 1024);
  if (expectedMap && summary.mapName.trim().toLowerCase() !== expectedMap.toLowerCase()) {
    throw new Error('Replay does not match the selected map');
  }
  const slots = new Map<number, number>();
  function slot(player: number) {
    if (!slots.has(player)) slots.set(player, slots.size + 1);
    return slots.get(player)!;
  }
  return {
    durationSeconds: Math.round(summary.totalFrames / 30),
    gridElmos: 64,
    starts: preview.startPositions.map(p => [slot(p.playerNum), Math.round(p.x / 64), Math.round(p.z / 64)]),
    orders: preview.commandSamples.map(([frame, player, kind, x, z]) =>
      [Math.floor(frame / 30), slot(player), kind, Math.round(x / 64), Math.round(z / 64)]),
    activity: preview.activityBuckets.map(b => b.total),
    departures: preview.timelineEvents.filter(e => e.type === 'disconnect' || e.type === 'resign')
      .map(e => [Math.floor(e.frame / 30), slot(e.playerNum), e.type === 'resign' ? 1 : 0]),
  };
}
