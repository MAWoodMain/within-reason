// Run npx tsc -b shared && node scripts/generate-map-capabilities.mjs
// Go embeds this snapshot for standalone builds without Node or a server.
import { deepStrictEqual } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { MANAGED_MAP_CAPABILITIES } from '../shared/dist/clientCompatibility.js';

const snapshot = new URL('../launcher/internal/launch/map-capabilities.json', import.meta.url);
if (process.argv.includes('--check')) {
  deepStrictEqual(JSON.parse(readFileSync(snapshot, 'utf8')), MANAGED_MAP_CAPABILITIES,
    'Stale launcher map requirements. Run node scripts/generate-map-capabilities.mjs after building shared.');
} else {
  writeFileSync(snapshot, JSON.stringify(MANAGED_MAP_CAPABILITIES, null, 2) + '\n');
}
