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
fs.writeFileSync('server.json', JSON.stringify({origin}));
fs.copyFileSync('../web/public/icon-512.png','icon.png');
const target = process.argv[2] || process.platform;
if (!['linux', 'win32'].includes(target)) throw Error('Unknown build target.');
const binary = 'within-reason-launcher' + (target === 'win32' ? '.exe' : '');
const native = path.resolve('native', target);
fs.mkdirSync(native, {recursive:true});
execFileSync('go',['build','-buildvcs=false','-trimpath','-o',path.join(native, binary),'./cmd/within-reason-launcher'],{
  cwd:'../launcher', stdio:'inherit',
  env:{...process.env, CGO_ENABLED:'0', GOARCH:'amd64', GOOS:target === 'win32' ? 'windows' : 'linux'}
});
