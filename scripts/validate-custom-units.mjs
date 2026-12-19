#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const cliModulePath = path.join(
  repoRoot,
  'server',
  'dist',
  'src',
  'mutators',
  'cliValidate.js',
);

if (!fs.existsSync(cliModulePath)) {
  console.error(
    'Server build output not found. Run `npm run build` (or `tsc -b shared server`) first.',
  );
  process.exit(1);
}

const { runValidateCustomUnitsCli } = await import(
  pathToFileURL(cliModulePath).href
);
const exitCode = runValidateCustomUnitsCli(process.argv.slice(2));
process.exit(exitCode);
