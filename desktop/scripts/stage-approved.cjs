'use strict';
// Server builds never sign anything. Import only the two files named in a
// signed release, even if other attachments are present on GitHub.
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { publicKey, readManifest } = require('../lib/update.cjs');

const bootstrap = '0.2.0-beta.96';
const bootstrapHash = '47b207e650fcbcaedab3220758f18d865a41c36ae1d58ec44adf899e53c309c2';
const pattern = /^desktop-0\.2\.0-beta\.([1-9]\d{0,8})$/;
function latest(tags) {
  return tags.filter(tag => pattern.test(tag))
    .sort((a,b) => Number(b.match(pattern)[1]) - Number(a.match(pattern)[1]))[0];
}

async function stage({ version, key, origin, dir, download }) {
  if (!pattern.test('desktop-' + version)) throw Error('Unexpected Desktop version');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir).length) throw Error('Expected an empty staging directory');
  const feed = path.join(dir, 'update.json');
  await download('update.json', feed);
  const envelope = fs.readFileSync(feed);
  if (version === bootstrap && createHash('sha256').update(envelope).digest('hex') !== bootstrapHash) {
    throw Error('Unexpected bootstrap manifest');
  }
  for (const [platform, suffix] of [['win32','win-x64.exe'], ['linux','linux-x86_64.AppImage']]) {
    const file = readManifest(envelope, publicKey(key), platform, '0.2.0-beta.95');
    const name = 'Within-Reason-' + version + '-' + suffix;
    if (file?.version !== version || file.url !== origin + '/desktop/' + name) throw Error('Wrong release');
    const dest = path.join(dir, name);
    await download(name, dest);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(dest)) hash.update(chunk);
    if (fs.statSync(dest).size !== file.size || hash.digest('hex') !== file.sha256) throw Error('Installer mismatch');
  }
}

async function main() {
  const { ORIGIN: origin, PIN: key } = process.env;
  const tags = execFileSync('gh', ['api','--paginate','repos/{owner}/{repo}/releases?per_page=100',
    '--jq','.[] | select(.draft == false) | .tag_name'], {encoding:'utf8'}).trim().split('\n');
  const tag = latest(tags);
  const version = tag ? tag.slice('desktop-'.length) : bootstrap;
  const dir = 'web/public/desktop';
  await stage({ version, key, origin, dir, download(name, dest) {
    if (tag) {
      execFileSync('gh', ['release','download',tag,'--pattern',name,'--dir',dir]);
    } else {
      // First migration only. A changed live feed cannot silently replace beta.96.
      execFileSync('curl', ['--proto','=https','--fail','--silent','--retry','3',
        '--output', dest, origin + '/desktop/' + name]);
    }
  }});
  const pkg = require('../package.json');
  fs.writeFileSync(require.resolve('../package.json'), JSON.stringify({...pkg, version}, null, 2) + '\n');
  console.log('Verified approved Desktop ' + version);
}
if (require.main === module) main().catch(() => {
  console.error('Could not verify approved Desktop assets. Check the release, channel and feed expiry.');
  process.exitCode = 1;
});
module.exports = { latest, stage };
