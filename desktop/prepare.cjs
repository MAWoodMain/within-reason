const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.arch !== 'x64' || !['linux','win32'].includes(process.platform)) {
  throw Error('Build on Windows or Linux x64.');
}
const origin = process.env.DESKTOP_DEFAULT_ORIGIN || '';
if (origin && (new URL(origin).origin !== origin || !origin.startsWith('https://'))) {
  throw Error('DESKTOP_DEFAULT_ORIGIN must be a canonical HTTPS origin without a trailing slash.');
}
const { https, publicKey } = require('./lib/update.cjs');
const updateKey = process.env.DESKTOP_UPDATE_KEY;
const updateUrl = process.env.DESKTOP_UPDATE_URL || (updateKey && origin ? origin + '/desktop/update.json' : undefined);
if (process.env.DESKTOP_RELEASE === 'true' && !(origin && updateKey && updateUrl)) {
  throw Error('Release builds require an origin and a pinned update key.');
}
if (updateUrl || updateKey) {
  https(updateUrl);
  publicKey(updateKey);
}
const profiles = require('../launcher/internal/launch/settings-profiles.json').map(({id, label}) => ({id, label}));
fs.writeFileSync('server.json', JSON.stringify({origin, official: process.env.DESKTOP_RELEASE === 'true', updateUrl, updateKey, profiles}));
fs.copyFileSync('../web/public/icon-512.png','icon.png');
const fontFiles = [
  ['rajdhani', 'rajdhani-latin-600-normal.woff2'],
  ['rajdhani', 'rajdhani-latin-700-normal.woff2'],
  ['inter', 'inter-latin-400-normal.woff2'],
  ['inter', 'inter-latin-500-normal.woff2'],
  ['inter', 'inter-latin-600-normal.woff2'],
  ['jetbrains-mono', 'jetbrains-mono-latin-400-normal.woff2'],
  ['jetbrains-mono', 'jetbrains-mono-latin-600-normal.woff2'],
];
fs.mkdirSync('fonts', { recursive: true });
for (const [pkg, file] of fontFiles) {
  const src = path.join('..', 'node_modules', '@fontsource', pkg, 'files', file);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join('fonts', file));
}
const target = process.argv[2] || process.platform;
if (!['linux', 'win32'].includes(target)) throw Error('Unknown build target.');
const binary = 'within-reason-launcher' + (target === 'win32' ? '.exe' : '');
const native = path.resolve('native', target);
fs.mkdirSync(native, {recursive:true});
// The Windows resource writer requires a PE without a COFF symbol table.
const linkerFlags = target === 'win32' ? ['-ldflags=-s -w'] : [];
execFileSync('go',['build','-buildvcs=false','-trimpath',...linkerFlags,'-o',path.join(native, binary),'./cmd/within-reason-launcher'],{
  cwd:'../launcher', stdio:'inherit',
  env:{...process.env, CGO_ENABLED:'0', GOARCH:'amd64', GOOS:target === 'win32' ? 'windows' : 'linux'}
});

fs.copyFileSync('../LICENSE', path.join(native, 'Within-Reason-GPL-2.txt'));
fs.cpSync('notices', path.join(native, 'notices'), {recursive:true});
fs.copyFileSync('node_modules/electron-builder/LICENSE', path.join(native, 'notices', 'electron-builder.txt'));
const archiver = target === 'win32' ? 'win/x64/7za.exe' : 'linux/x64/7za';
const output = path.join(native, path.basename(archiver));
fs.copyFileSync(path.join('node_modules/7zip-bin',archiver), output);
fs.chmodSync(output, 0o755);
fs.copyFileSync('node_modules/7zip-bin/LICENSE.txt', path.join(native,'7zip-bin-LICENSE.txt'));
fs.copyFileSync('7zip-notice.txt', path.join(native,'7zip-notice.txt'));
execFileSync(process.execPath, ['../launcher/scripts/prepare-td.cjs', native], {stdio:'inherit'});
