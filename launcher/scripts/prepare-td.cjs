// Use the same catalog and generated unit definitions as the hosted TD mode.
// Redirect its sole workspace import to source so desktop builds need no server install.
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const out = path.resolve(process.argv[2]);
const ts = createRequire(path.join(root, 'desktop/package.json'))('typescript');
function buildModule(file, catalog) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const result = {};
  const resolve = name => {
    if (name === '@within-reason/shared' && catalog) return catalog;
    throw new Error('Unexpected dependency in the desktop TD bundle: ' + name);
  };
  new Function('exports', 'require', compiled.outputText)(result, resolve);
  return result;
}
const catalog = buildModule('shared/src/tdCatalog.ts');
const { TD_DEFAULT_MOD_OPTIONS } = catalog;
const { buildTdTweakDefs } = buildModule('server/src/rooms/tdTweakDefs.ts', catalog);
const pack = path.join(out, 'tower-defense');
fs.cpSync(path.join(root, 'mutators/tower-defense'), pack, { recursive: true });
fs.writeFileSync(path.join(out, 'td-options.json'), JSON.stringify({
  ...TD_DEFAULT_MOD_OPTIONS,
  td_player_team: '0',
  td_creep_team: '1',
  tweakdefs9: Buffer.from(buildTdTweakDefs()).toString('base64'),
}));
