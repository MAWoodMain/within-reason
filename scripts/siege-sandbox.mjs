// Each verification layers a disposable observer archive on the production mode pack.
// Only maps, assets and engine binaries are read from the local BAR installation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SIEGE_MODE_PACK_ID } from '@within-reason/shared';
import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';
import { encodeStartboxOverride } from '../server/dist/src/orchestrator/scriptGenerator.js';

export function siegeSandbox(options) {
  return modeSandbox({ mode: 'siege', pack: SIEGE_MODE_PACK_ID, testGame: 'WR Siege Test', ...options });
}

// Both siege and reverse TD use Full Metal Plate and a disposable observer.
export function modeSandbox({ mode, pack, testGame, label = mode, graphics = false, ai = graphics, observer, files = [], units = [] }) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const barDataDir = resolveDefaultBarDataDir();
  const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
  const engine = resolveEngineDir(barDataDir, engineVersion);
  const sandbox = path.join(root, '.test-sandbox', graphics ? 'graphics' : '');
  fs.mkdirSync(sandbox, { recursive: true });
  const dir = fs.mkdtempSync(path.join(sandbox, label + '-'));
  console.log(engineVersion, gameType, dir);

  const map = 'full_metal_plate_1.7.sd7';
  fs.mkdirSync(path.join(dir, 'maps'));
  fs.copyFileSync(path.join(barDataDir, 'maps', map), path.join(dir, 'maps', map));
  for (const name of ['packages', 'pool']) {
    fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
  }
  for (const name of [...(ai ? ['AI'] : []), 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
    const src = path.join(engine, name);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
  }

  const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
  const built = service.buildModeArchiveForGameType(pack, gameType, 'verify-' + mode, units, mode);
  const games = path.join(dir, 'games');
  fs.mkdirSync(games);
  fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);

  fs.writeFileSync(path.join(games, 'observer.sdz'), buildDeterministicZip([
    {
      path: 'modinfo.lua',
      data: Buffer.from(`return {
        name="${testGame}", version="1", shortName="BYAR", game="Beyond All Reason",
        shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
      }`),
    },
    { path: `luarules/gadgets/zzz_verify_${mode}.lua`, data: Buffer.from(observer) },
    ...files,
  ]));

  return { dir, engine };
}

// Fixed positions can reset the engine's ally rectangles. Use the production override.
export const startBoxes = encodeStartboxOverride([
  { allyTeamId: 0, startBox: { left: 0, right: 0.25, top: 0, bottom: 1 } },
  { allyTeamId: 1, startBox: { left: 0.75, right: 1, top: 0, bottom: 1 } },
]);
