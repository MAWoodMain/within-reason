import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const scriptsDir = fileURLToPath(new URL('../../', import.meta.url));
export const repoRoot = path.resolve(scriptsDir, '..');

const serverDistRoot = path.join(repoRoot, 'server', 'dist', 'src');
const sharedDistTd = path.join(repoRoot, 'shared', 'dist', 'tdCatalog.js');

if (!fs.existsSync(path.join(serverDistRoot, 'mutators', 'mutatorService.js'))) {
  console.error(
    'Server build output not found. Run `npm run build` (or `tsc -b shared server`) first.',
  );
  process.exit(1);
}

export const { MutatorService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'mutatorService.js')).href
);
export const { buildDeterministicZip } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'zipBuilder.js')).href
);
export const { ModOptionsCatalogService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'catalog', 'modOptionsParser.js')).href
);
export const { resolveDefaultBarDataDir, resolveEngineDir } = await import(
  pathToFileURL(path.join(serverDistRoot, 'orchestrator', 'matchRunner.js')).href
);
export const { buildTdTweakDefs } = await import(
  pathToFileURL(path.join(serverDistRoot, 'rooms', 'tdTweakDefs.js')).href
);
export const {
  PIER_MAP, SKYFAIR_OPTIONS, SKYFAIR_UNITS, SKYFAIR_TOWERS, TD_MAP_NAME, TD_MAP_FILE_NAME,
  TD_MODE_PACK_ID, TD_BUILTIN_TOWERS, TD_BUILTIN_CREEPS, TD_VERSUS_MAX_PLAYERS, TD_VERSUS_MAX_UNITS,
} =
  await import(pathToFileURL(sharedDistTd).href);
