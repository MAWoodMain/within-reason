import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { detectNullAiVersion, linkReadOnlyDataDir, linkReadOnlyTree } from './assets.mjs';
import { versusOverlay } from './td/versusOverlay.mjs';
import { parseScenarios } from './td/scenarios.mjs';

function temporaryRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-verify-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('installed map names take precedence when merging in cached assets', t => {
  const root = temporaryRoot(t);
  const [install, cache, run] = ['install', 'cache', 'run'].map(name => path.join(root, name));
  for (const dir of [install, cache]) {
    fs.mkdirSync(path.join(dir, 'maps'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'maps', 'common.sd7'), path.basename(dir));
  }
  fs.writeFileSync(path.join(cache, 'maps', 'extra.sd7'), 'extra');
  linkReadOnlyDataDir(install, cache, run, 'maps');
  assert.equal(fs.readFileSync(path.join(run, 'maps', 'common.sd7'), 'utf8'), 'install');
  assert.equal(fs.readFileSync(path.join(run, 'maps', 'extra.sd7'), 'utf8'), 'extra');
});

test('AI files are shared while each sandbox owns its writable subdirectories', t => {
  const root = temporaryRoot(t);
  const run = path.join(root, 'run');
  const ai = path.join(root, 'engine', 'AI');
  const version = path.join('Skirmish', 'NullAI', '0.4');
  fs.mkdirSync(path.join(ai, version), { recursive: true });
  fs.writeFileSync(path.join(ai, version, 'sample.txt'), 'fixture');
  assert.equal(detectNullAiVersion(run), '0.1');
  linkReadOnlyTree(ai, path.join(run, 'AI'));
  assert.equal(detectNullAiVersion(run), '0.4');
  fs.mkdirSync(path.join(run, 'AI', version, 'log'));
  assert.equal(fs.existsSync(path.join(ai, version, 'log')), false);
  assert.equal(fs.readFileSync(path.join(run, 'AI', version, 'sample.txt'), 'utf8'), 'fixture');
});

test('TD groups follow the player cap and keep strategy trials opt-in', () => {
  const { selected, trial } = parseScenarios(['td-versus-3', 'versus', '--strategy', 'mixed'], 4);
  assert.deepEqual(selected, ['td-versus-3', 'td-versus-2', 'td-versus-4']);
  assert.equal(trial.strategy, 'mixed');
  assert.ok(!parseScenarios([], 4).selected.includes('td-strategy'));
  assert.throws(() => parseScenarios(['td-versus-5'], 4), /No matching scenarios/);
});

test('only the Versus load observer starts at wave 46 and neither replaces the wave gadget', () => {
  const standard = versusOverlay(16, false);
  const stress = versusOverlay(16, true);
  const scenario = 'luarules/configs/verify-td-scenario.lua';
  assert.deepEqual(standard.map(entry => entry.path), [
    'luarules/configs/verify-td-builder.lua',
    'luarules/configs/zzz_td_versus.lua',
  ]);
  assert.deepEqual(stress.filter(entry => entry.path !== scenario), standard);
  assert.deepEqual(stress.filter(entry => entry.path === scenario), [
    { path: scenario, data: Buffer.from('return { firstWave = 46 }\n') },
  ]);
  assert.equal(fs.existsSync(new URL('../../mutators/tower-defense/' + scenario, import.meta.url)), false);
});
