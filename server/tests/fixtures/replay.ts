import fs from 'node:fs';
import path from 'node:path';

// The historical benchmark is opt-in. Never discover or copy player recordings.
export const testSandbox = path.resolve(import.meta.dirname, '../../../.test-sandbox');
const fixture = path.join(testSandbox, 'fixtures', 'kings_assault_2026.09.03.sdfz');
export const hasReplayFixture = fs.lstatSync(fixture, { throwIfNoEntry: false })?.isFile() === true;

export function loadSandboxFixture(): Buffer {
  if (!hasReplayFixture) throw new Error('Expected an explicitly supplied Kings Assault test fixture');
  return fs.readFileSync(fixture);
}
