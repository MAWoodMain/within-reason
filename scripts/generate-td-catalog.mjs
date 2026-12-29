// Run with npx tsc -b shared && node scripts/generate-td-catalog.mjs.
// Keep the mode archive self-contained and independent of the Node build.
import { writeFileSync } from 'node:fs';
import {
  TD_BUILTIN_CREEPS, TD_BUILTIN_TOWERS, TD_DIFFICULTIES, TD_DOMAINS, TD_WAVE_PRESETS,
} from '../shared/dist/tdCatalog.js';

function literal(value) {
  if (Array.isArray(value)) return '{ ' + value.map(literal).join(', ') + ' }';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') {
    return '"' + value.replace(/["\\\x00-\x1f]/g,
      c => '\\' + c.charCodeAt(0).toString().padStart(3, '0')) + '"';
  }
  throw new Error('Unsupported TD catalog value ' + String(value));
}

function records(rows, keyed = false) {
  return rows.map(({ id, ...data }) => {
    const fields = Object.entries({ id, ...data }).map(([name, value]) => name + ' = ' + literal(value));
    const index = keyed ? '[' + literal(id) + '] = ' : '';
    return '\t\t' + index + '{\n\t\t\t' + fields.join(',\n\t\t\t') + ',\n\t\t},';
  }).join('\n');
}

const output = `-- Generated from shared/src/tdCatalog.ts. Regenerate with
-- npx tsc -b shared && node scripts/generate-td-catalog.mjs
return {
	domains = ${literal(TD_DOMAINS.map(d => d.id))},
	difficulties = {
${records(TD_DIFFICULTIES, true)}
	},
	presets = {
${records(TD_WAVE_PRESETS, true)}
	},
	towers = {
${records(TD_BUILTIN_TOWERS)}
	},
	creeps = {
${records(TD_BUILTIN_CREEPS)}
	},
}
`;
writeFileSync(new URL('../mutators/tower-defense/luarules/configs/zzz_td_builtin.lua', import.meta.url), output);
