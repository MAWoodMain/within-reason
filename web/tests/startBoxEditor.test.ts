import { expect, it } from 'vitest';
import { editStartBoxes } from '../src/features/lobby/maps/startBoxEditor.js';

const west = { left: 0, top: 0, right: 0.25, bottom: 1 };
const east = { left: 0.75, top: 0, right: 1, bottom: 1 };
const teams = [{ allyTeamId: 0, startBox: west }, { allyTeamId: 1, startBox: east }];

it('preserves untouched team geometry when replacing a preset with a lasso', () => {
  const preset = {
    startboxes: [
      { rect: west, poly: [] },
      { rect: east, poly: [{ x: 150, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }] },
    ],
  };
  const points = [{ x: 0, y: 0 }, { x: 0.3, y: 0 }, { x: 0.2, y: 1 }];
  expect(editStartBoxes(teams, 0, preset, { kind: 'lasso', points })).toEqual([
    { allyTeamId: 0, startBox: { ...west, right: 0.3 }, startPoly: points },
    { allyTeamId: 1, startBox: east, startPoly: [{ x: 0.75, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] },
  ]);
  expect(teams[0]).not.toHaveProperty('startPoly');
});

it('rejects small lasso gestures before applying the minimum rectangle size', () => {
  const points = [{ x: 0, y: 0 }, { x: 0.02, y: 0 }, { x: 0.02, y: 0.7 }];
  expect(editStartBoxes(teams, 0, undefined, { kind: 'lasso', points })).toBeNull();
});

it('clears only the selected freehand shape on a rectangular drag', () => {
  const startPoly = [{ x: 0, y: 0 }, { x: 0.25, y: 0 }, { x: 0.25, y: 1 }];
  const existing = teams.map(team => ({ ...team, startPoly }));
  const result = editStartBoxes(existing, 0, undefined, {
    kind: 'rect', start: { x: 0.25, y: 1 }, end: { x: 0, y: 0 },
  });
  expect(result).toEqual([teams[0], existing[1]]);
  expect(existing[0].startPoly).toBe(startPoly);
});
