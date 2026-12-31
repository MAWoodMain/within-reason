export function fixture() {
  const rows: Record<string, unknown>[] = [];
  function add(kind: string, seat: number | null, frame: number, data: Record<string, unknown>) {
    rows.push({ schema_version: '0.1', match_key: 'demo', kind, seat, frame, seq: rows.length, ...data });
  }
  add('MATCH', null, 0, {
    fps: 30, date: '2026-12-01', engine: '2026.09.03', build: 'Beyond All Reason test-32018-ad135b9',
    settings_baseline: 'standard-32018', map: 'Ravaged Remake v1.2', dimensions: [5120, 5120],
    mode: 'Duel', ranked: true, inclusion: 'screened', split: 'holdout',
    observed_until: 5401, duration_s: 800, missing_intervals: [], options: {},
  });
  add('PLAYER', 0, 0, { team: 0, faction: 'arm', rating: 33, mu: 38, sigma: 5, source: 'BAR match_players pregame',
    player_key: 'P007', spawn: { x: 4304, z: 704 }, name: 'redact-me' });
  add('PLAYER', 1, 0, { team: 1, faction: 'cor', rating: 33, player_key: 'redact-me' });
  for (let f = 0; f <= 5400; f += 150) {
    if (f === 150) {
      add('EVENT', 0, 45, { event_type: 'FINISH_BUILD', subject_id: '34567.1', role: 'factory.bot', unit_def: 'armlab', factory: true });
      add('EVENT', 0, 60, { event_type: 'FINISH_BUILD', subject_id: '12345.1', builder_id: '34567.1',
        role: 'combat.scout', unit_def: 'armflea', mobile_armed: true });
      add('EVENT', 1, 90, { event_type: 'RADAR_ENTER', subject_id: '12345.1', unit_def: 'redact-me' });
      add('EVENT', 1, 91, { event_type: 'LOS_ENTER', subject_id: '12345.1' });
      add('EVENT', 1, 100, { event_type: 'ORDER', target_id: '12345.1', command: 20, lua: false, shift: false });
      add('EVENT', 0, 120, { event_type: 'DAMAGE', actor_id: '12345.1', target_team: 1,
        target_role: 'economy.extractor', target_def: 'cormex', amount: 15, paralyzer: false });
    }
    for (const seat of [0, 1]) {
      add('STATE', seat, f, {
        metal: { income: 12 }, energy: { income: 150 }, extractors_alive: 5, extractors_completed: 6,
        positions: seat || !f ? [] : [['12345.1', { x: f === 150 ? 3000 : 2000, z: 2500 }, true]],
      });
    }
  }
  return rows;
}
