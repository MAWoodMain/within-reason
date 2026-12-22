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
const binary = 'within-reason-launcher' + (process.platform === 'win32' ? '.exe' : '');
fs.mkdirSync('native', {recursive:true});
const output = path.resolve('native',binary);
execFileSync('go',['build','-buildvcs=false','-trimpath','-o',output,'./cmd/within-reason-launcher'],{
  cwd:'../launcher', stdio:'inherit', env:{...process.env, CGO_ENABLED:'0'}
});
