// Run npx tsc -b shared && node scripts/generate-map-capabilities.mjs
// Go embeds this snapshot for standalone builds without Node or a server.
import { writeFileSync } from 'node:fs';
import { MANAGED_MAP_CAPABILITIES } from '../shared/dist/clientCompatibility.js';

writeFileSync(
  new URL('../launcher/internal/launch/map-capabilities.json', import.meta.url),
  JSON.stringify(MANAGED_MAP_CAPABILITIES, null, 2) + '\n',
);
