import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { findRepoRoot } from '../orchestrator/matchRunner.js';
import { MutatorService } from './mutatorService.js';

export function runValidateCustomUnitsCli(argv: string[]): number {
  let customDir: string | undefined;
  const filterUnitIds: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir' || arg === '-d') {
      customDir = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run validate:units [-- <unit_id> ...] [--dir <mutators_dir>]',
          '',
          'Validates standalone custom units & buildings under mutators/units/<unit_id>/:',
          '  - unit.json schema, modes, category, author, tags, and builder group references',
          '  - folder name === unit.json id === zzz_* prefix',
          '  - units/<id>.lua key match, building yardmap/movement sanity checks',
          '  - referenced objectname (.s3o header + textures), script, and buildpic assets',
          '  - Lua syntax (when luac is available), .sdz composition, and cross-unit VFS collisions',
        ].join('\n'),
      );
      return 0;
    }
    if (arg && !arg.startsWith('-')) {
      filterUnitIds.push(arg);
    }
  }

  const repoMutatorsDir = path.join(findRepoRoot(), 'mutators');
  const mutatorsDirs = customDir
    ? [path.resolve(customDir)]
    : [repoMutatorsDir];

  const tmpCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-validate-units-'));
  try {
    const svc = new MutatorService({
      mutatorsDirs,
      cacheDir: tmpCacheDir,
      quietDiagnostics: true,
    });

    const report = svc.validateAll(
      filterUnitIds.length > 0 ? filterUnitIds : undefined,
    );
    const unitsById = new Map(svc.listUnits().map((u) => [u.id, u]));

    const errors = report.diagnostics.filter((d) => d.severity === 'error');
    const warnings = report.diagnostics.filter((d) => d.severity === 'warning');

    console.log(
      `Validated ${report.checkedUnits.length} custom unit(s) in ${mutatorsDirs.join(', ')}:`,
    );
    for (const id of report.checkedUnits) {
      const unit = unitsById.get(id);
      const dirSegment = `${path.sep}units${path.sep}${id}${path.sep}`;
      const matchesUnit = (d: { unitId?: string; sourcePath: string }) =>
        d.unitId === id ||
        d.sourcePath.includes(dirSegment) ||
        d.sourcePath.endsWith(`${path.sep}units${path.sep}${id}`);
      const unitErrors = errors.filter(matchesUnit).length;
      const unitWarnings = warnings.filter(matchesUnit).length;
      const status =
        unitErrors > 0
          ? `FAIL (${unitErrors} error${unitErrors === 1 ? '' : 's'})`
          : unitWarnings > 0
            ? `OK (${unitWarnings} warning${unitWarnings === 1 ? '' : 's'})`
            : 'OK';
      const meta = unit
        ? `${unit.kind}/${unit.category ?? 'auto'} modes=[${(unit.modes ?? ['standard']).join(',')}]${unit.author ? ` by ${unit.author}` : ''}`
        : 'unloaded';
      console.log(`  [${status}] ${id} (${meta})`);
    }

    if (warnings.length > 0) {
      console.log(`\nWarnings (${warnings.length}):`);
      for (const w of warnings) {
        console.log(`  WARN [${w.code}] ${w.sourcePath}: ${w.message}`);
      }
    }

    if (errors.length > 0) {
      console.error(`\nErrors (${errors.length}):`);
      for (const e of errors) {
        console.error(`  ERROR [${e.code}] ${e.sourcePath}: ${e.message}`);
      }
      return 1;
    }

    console.log('\nAll custom unit validation checks passed.');
    return 0;
  } finally {
    fs.rmSync(tmpCacheDir, { recursive: true, force: true });
  }
}
