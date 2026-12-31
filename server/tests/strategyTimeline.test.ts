import { expect, it } from 'vitest';
import { analyzePadl } from '../src/strategy/analyze.js';
import { timeline } from '../src/strategy/timeline.js';
import { fixture } from './fixtures/strategy.js';

it('projects completed structures, mobile samples and opposing hit locations without private evidence', async () => {
  const rows = fixture();
  const position = { x: 1100, z: 1300, privateField: 'private' };
  Object.assign(rows[5], { position });
  Object.assign(rows[10], { position });
  const constructor = { ...rows[6], seat: 1, unit_def: 'corck', role: 'builder.mobile',
    mobile_armed: false, subject_id: '23345.1', position };
  const loss = { ...rows[5], frame: 240, event_type: 'DESTROY' };
  Object.assign(rows[12], { positions: [['23345.1', position, true], ['34567.1', position, false]], commander: position });
  rows.splice(13, 0, loss);
  rows.splice(7, 0, constructor);
  async function* lines() {
    for (const [seq, row] of rows.entries()) yield JSON.stringify({ ...row, seq });
  }
  const { value } = await analyzePadl(lines()).next();
  const data = timeline(value);
  const [a, b] = data.players;
  expect(data).toMatchObject({ width: 5120, height: 5120, observed: 180 });
  expect(a.buildings).toEqual([{ unit: 'armlab', id: 1, x: 1100, z: 1300, seconds: 1.5, role: 'factory.bot', lost: 8 }]);
  expect(b.buildings).toEqual([]);
  expect(a.samples[1].mobiles).toEqual([{ id: 2, unit: 'armflea', role: 'combat.scout', x: 3000, z: 2500 }]);
  expect(a.samples[36].mobiles[0]).toMatchObject({ id: 2, x: 2000 });
  expect(b.samples[1].mobiles).toEqual([{ id: 3, unit: 'corck', role: 'builder.mobile', x: 1100, z: 1300 }]);
  expect(b.samples[1].commander).toEqual({ x: 1100, z: 1300 });
  expect(a.hits).toEqual([{ x: 1100, z: 1300, amount: 15, seconds: 4, target: 'cormex' }]);
  expect(b.hits).toEqual([]);
  expect(JSON.stringify(data)).not.toMatch(/34567\.1|playerKey|sensors|pressure|private|rating|orders/);
});
