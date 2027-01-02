'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

// Pin the same version as the server image. Update the sizes and SHA-256 values
// from github.com/beyond-all-reason/RecoilEngine/releases alongside the tag.
const version = '2026.09.03';
const builds = {
  linux: { os: 'linux', size: 33025734, hash: 'f4323cce98b522047f38019974ac4d6ee57df4c8ed1ef3a406f7b8a99813a205' },
  win32: { os: 'windows', size: 24253489, hash: '168e793b5f336880502829d0954f33059de4b8cba707d540dedb72da963f9998' },
};
const game = 'Beyond All Reason test-32279-1d0dc3b';
const sdp = 'packages/7f73e4132643185b0fc9d98c44b5b45c.sdp';
const maps = ['Supreme Isthmus v2.1', 'Full Metal Plate 1.7'];
const files = {
  [sdp]: 'e5a59a494e87d23280bd4b957abc3a4cc5ecbb9abe58763f89dcecde664c0db7',
  'maps/full_metal_plate_1.7.sd7': 'cbad23a51bd903beefe23319fdfe87c3d318253fb9bc428759db763fad03847b',
  'maps/supreme_isthmus_v2.1.sd7': '06156e19cb82d12c5858b6e5bf086f6512e2980f67de923905d161a65fba630b',
};
const engine = 'engine/recoil_' + version;
const ext = process.platform === 'win32' ? '.exe' : '';
const library = 'within-reason-library.json';
const slots = ['build-a', 'build-b'];

function managedPath(root) {
  try {
    const slot = fs.readFileSync(path.join(root, 'active'), 'utf8');
    if (!slots.includes(slot)) return null;
    const dir = path.join(root, slot);
    if (!fs.lstatSync(dir).isDirectory()) return null;
    return fs.lstatSync(path.join(dir, library)).isFile() ? dir : null;
  } catch { return null; }
}

async function verify(file, expected, signal) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, {signal})) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw Error('File verification failed. Please retry the installation.');
}

const TOTAL_STEPS = 5;

function emitProgress(progress, phase, step, percent, message) {
  progress({ phase, step, totalSteps: TOTAL_STEPS, percent, message });
}

async function download(build, archive, signal, progress) {
  const url = 'https://github.com/beyond-all-reason/RecoilEngine/releases/download/' +
    version + '/recoil_' + version + '_amd64-' + build.os + '.7z';
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15 * 60 * 1000)]);
  const res = await fetch(url, {signal:deadline});
  if (!res.ok || !res.body || !res.url.startsWith('https://')) throw Error('Unable to download the Recoil engine.');
  let size = 0, previous = -1;
  await pipeline(res.body, async function* track(source) {
    for await (const chunk of source) {
      size += chunk.length;
      if (size > build.size) throw Error('Unexpected engine download size.');
      const percent = Math.floor(size * 100 / build.size);
      if (percent !== previous) {
        emitProgress(progress, 'downloading-engine', 1, percent, 'Downloading Recoil ' + version + ' · ' + percent + '%');
        previous = percent;
      }
      yield chunk;
    }
  }, fs.createWriteStream(archive, {flags:'wx'}), {signal: deadline});
  if (size !== build.size) throw Error('Incomplete engine download.');
  await verify(archive, build.hash, signal);
}

function checkListing(listing) {
  const names = listing.split(/\r?\n/).filter(line => line.startsWith('Path = '));
  if (!names.length || /^(?:Symbolic Link|Hard Link) = |^Attributes = .* [lbcp]/m.test(listing)) {
    throw Error('Unexpected engine archive format.');
  }
  for (const line of names) {
    const name = line.slice(7);
    if (name.includes(':') || name.split(/[\\/]/).some(part => ['', '.', '..'].includes(part))) {
      throw Error('Unsafe engine archive path.');
    }
  }
}

// Wait for close even when cancelling, so cleanup never races the downloader.
function execute(program, args, cwd, signal, phase, progress, meta = null) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd, windowsHide:true, stdio:['ignore','pipe','ignore'],
      env: {
        ...process.env,
        PRD_HTTP_SEARCH_URL: 'https://files-cdn.beyondallreason.dev/find',
        PRD_RAPID_USE_STREAMER: 'false',
        PRD_RAPID_REPO_MASTER: 'https://repos-cdn.beyondallreason.dev/repos.gz',
      },
    });
    let text = '', previous = '';
    const stop = () => child.kill('SIGKILL');
    signal.addEventListener('abort', stop, {once:true});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (args[0] === 'l') {
        text += chunk;
        if (text.length > 1024 * 1024) stop();
      } else {
        const percent = [...chunk.matchAll(/\[Progress\]\s+(\d+)%/g)].at(-1)?.[1];
        if (percent && percent !== previous) {
          const clamped = Math.max(0, Math.min(100, Number(percent)));
          if (meta) emitProgress(progress, meta.id, meta.step, clamped, phase + ' · ' + clamped + '%');
          else progress(phase + ' · ' + clamped + '%');
        }
        if (percent) previous = percent;
      }
    });
    child.on('error', () => reject(Error(phase + ' failed. Check the Desktop installation.')));
    child.once('close', code => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) reject(signal.reason);
      else if (code !== 0) reject(Error(phase + ' failed. Verify disk space and internet access, then retry.'));
      else resolve(text);
    });
  });
}

async function provision(dir, sevenZip, signal, progress) {
  const build = builds[process.platform];
  if (!build || process.arch !== 'x64') throw Error('Only Windows and Linux x64 are supported.');
  const archive = path.join(dir, 'recoil.7z');
  const bin = path.join(dir, engine);
  const downloader = path.join(bin, 'pr-downloader' + ext);
  emitProgress(progress, 'downloading-engine', 1, 0, 'Downloading Recoil ' + version);
  await download(build, archive, signal, progress);
  emitProgress(progress, 'extracting-engine', 2, null, 'Extracting verified engine');
  checkListing(await execute(sevenZip, ['l','-ba','-slt',archive], dir, signal, 'Checking archive', progress, { id: 'extracting-engine', step: 2 }));
  await execute(sevenZip, ['x','-y','-o' + bin,archive], dir, signal, 'Extracting engine', progress, { id: 'extracting-engine', step: 2 });
  await fsp.unlink(archive);
  for (const item of ['spring' + ext, 'pr-downloader' + ext, 'AI/Skirmish/BARb/stable/AIInfo.lua', 'base/springcontent.sdz']) {
    const file = path.join(bin, item);
    if (!(await fsp.lstat(file)).isFile()) throw Error('Incomplete Recoil installation.');
    if (process.platform === 'linux' && !item.includes('/')) await fsp.chmod(file, 0o755);
  }
  const run = async (id, step, phase, ...args) => {
    emitProgress(progress, id, step, 0, phase);
    await execute(downloader, ['--filesystem-writepath', dir, ...args], dir, signal, phase, progress, { id, step });
  };
  await run('downloading-game', 3, 'Downloading Beyond All Reason', '--download-game', game);
  await run('downloading-maps', 4, 'Downloading maps', ...maps.flatMap(name => ['--download-map', name]));
  emitProgress(progress, 'validating', 5, null, 'Checking downloaded files');
  for (const [name, hash] of Object.entries(files)) await verify(path.join(dir, name), hash, signal);
  await run('validating', 5, 'Validating game content', '--validate-sdp', path.join(dir, sdp));
  await fsp.writeFile(path.join(dir, library), JSON.stringify({game, maps}));
}

// Keep an existing playable build in place until its replacement is complete.
// Only the private, inactive slot is ever rebuilt. No writes to detected BAR.
async function install({root, sevenZip, signal = new AbortController().signal, progress = () => {}}) {
  if (!path.isAbsolute(root) || !path.isAbsolute(sevenZip)) throw Error('Expected absolute installer paths.');
  signal.throwIfAborted();
  await fsp.mkdir(root, {recursive:true, mode:0o700});
  if (!(await fsp.lstat(root)).isDirectory()) throw Error('Invalid Desktop storage directory.');
  const slot = managedPath(root) === path.join(root, slots[0]) ? slots[1] : slots[0];
  const dir = path.join(root, slot);
  await fsp.rm(dir, {recursive:true, force:true, maxRetries:3});
  const disk = await fsp.statfs(root);
  if (disk.bavail * disk.bsize < 4 * 1024 ** 3) throw Error('Free at least 4 GiB for the game and maps.');
  await fsp.mkdir(dir, {mode:0o700});
  try {
    await provision(dir, sevenZip, signal, progress);
    signal.throwIfAborted();
    const marker = path.join(root, 'active.new');
    await fsp.rm(marker, {force:true});
    await fsp.writeFile(marker, slot, {flag:'wx'});
    await fsp.rename(marker, path.join(root, 'active'));
    return dir;
  } catch (error) {
    await fsp.rm(dir, {recursive:true, force:true, maxRetries:3});
    throw error;
  }
}

module.exports = { install, managedPath, checkListing, verify };
