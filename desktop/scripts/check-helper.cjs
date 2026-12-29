'use strict';
// Verify the helper in the actual installer, not the independently built
// lightweight launcher in Docker. Never execute downloaded release assets.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MAX_INSTALLER, releaseVersion } = require('../lib/update.cjs');
const requirements = require('../../launcher/internal/launch/map-capabilities.json');

const prefix = 'WR_CLIENT_INFO_V1=';
const suffix = '=END_WR_CLIENT_INFO';
const nativeFiles = {
  linux: { installer: 'linux-x86_64.AppImage', folder: 'linux-unpacked', helper: 'within-reason-launcher' },
  win32: { installer: 'win-x64.exe', folder: 'win-unpacked', helper: 'within-reason-launcher.exe' },
};

function extract(file, type, member, maxBuffer = 32 * 1024 * 1024) {
  // Extract only a fixed member to stdout. Never unpack archive paths to disk.
  const output = execFileSync('7z', ['x', '-so', '-bd', '-y', '-t' + type, file, member],
    { maxBuffer, timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  if (!output.length) throw Error('Missing installer member ' + member);
  return output;
}

function embeddedHelper(file, platform, read = extract) {
  const member = path.join('resources', 'launcher', nativeFiles[platform].helper);
  if (platform === 'linux') return read(file, 'SquashFS', member);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-helper-'));
  try {
    const payload = path.join(dir, 'app-64.7z');
    fs.writeFileSync(payload, read(file, 'Nsis', path.join('$PLUGINSDIR', 'app-64.7z'), MAX_INSTALLER));
    return read(payload, '7z', member);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function clientInfo(bytes) {
  const start = bytes.indexOf(prefix);
  if (start < 0) {
    // Old releases embedded a User-Agent string. Use it only as a hint, never
    // as evidence that a particular map allowlist or profile was implemented.
    const legacy = bytes.toString('latin1').match(/within-reason-launcher\/(\d{1,9}\.\d{1,9}\.\d{1,9})/);
    return { version: legacy?.[1] ?? 'unknown', capabilities: [], legacy: true };
  }
  const end = bytes.indexOf(suffix, start + prefix.length);
  if (start !== bytes.lastIndexOf(prefix) || end < 0 || end - start > 4096) {
    throw Error('Invalid or ambiguous launcher metadata');
  }
  const info = JSON.parse(bytes.toString('utf8', start + prefix.length, end));
  if (typeof info?.version !== 'string' || !Array.isArray(info.capabilities) ||
      !info.capabilities.every(id => typeof id === 'string' && /^[a-z0-9-]+$/.test(id))) {
    throw Error('Invalid launcher metadata');
  }
  releaseVersion(info.version);
  return { version: info.version, capabilities: info.capabilities };
}

function belowMinimum(version, minimum) {
  const actual = releaseVersion(version);
  const required = releaseVersion(minimum);
  const first = actual.findIndex((part, i) => part !== required[i]);
  return first !== -1 && actual[first] < required[first];
}

function checkHelper(bytes, { reuse = false, native } = {}) {
  const info = clientInfo(bytes);
  const missing = requirements
    .filter(rule => info.legacy || belowMinimum(info.version, rule.minimum) || !info.capabilities.includes(rule.desktopCapability))
    .map(rule => rule.desktopCapability + ' (launcher >= ' + rule.minimum + ')');
  if (!info.capabilities.includes('mode-profiles-v2')) missing.push('mode-profiles-v2');
  if (!reuse && missing.length) throw Error('Missing or outdated embedded launcher features: ' + missing.join(', '));
  if (native) {
    if (!bytes.equals(native.unpacked)) throw Error('Installer does not contain the tested launcher');
    assert.deepEqual(native.run(), info, 'Native launcher disagrees with embedded metadata');
  }
  return { info, missing };
}

function main(command) {
  if (!['--native', '--approved', '--reuse'].includes(command)) throw Error('Expected --native, --approved or --reuse');
  const native = command === '--native';
  const version = require('../package.json').version;
  releaseVersion(version);
  const dir = path.resolve(__dirname, native ? '../dist' : '../../web/public/desktop');
  for (const platform of native ? [process.platform] : Object.keys(nativeFiles)) {
    const { installer, folder, helper } = nativeFiles[platform];
    const bytes = embeddedHelper(path.join(dir, 'Within-Reason-' + version + '-' + installer), platform);
    const binary = path.join(dir, folder, 'resources', 'launcher', helper);
    // Only execute the CI runner's own freshly built, unpacked helper.
    const { info, missing } = checkHelper(bytes, {
      reuse: command === '--reuse',
      native: native && {
        unpacked: fs.readFileSync(binary),
        run: () => JSON.parse(execFileSync(binary, ['client-info'], { encoding: 'utf8', timeout: 10000 })),
      },
    });
    const summary = 'Desktop ' + version + ' (' + platform + ') embedded launcher ' + info.version;
    if (!missing.length) console.log(summary + ' meets current requirements.');
    else {
      const message = summary + ' lacks confirmed support for ' + missing.join(', ') + '.';
      console.warn('::warning::' + message + ' Reusing the verified feed until a new Desktop is approved.');
    }
  }
}

if (require.main === module) main(process.argv[2]);
module.exports = { embeddedHelper, clientInfo, checkHelper };
