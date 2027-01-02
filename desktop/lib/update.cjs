'use strict';
// Desktop updates are independent of the lobby and its account cookies.
const { createHash, createPublicKey, verify, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');

const MAX_INSTALLER = 512 * 1024 * 1024;
const FORMAT = 'within-reason-desktop-v1';

function releaseVersion(value) {
  // Accept only the release conventions used by this app, including beta -> stable.
  const match = typeof value === 'string' &&
    /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-beta\.([1-9]\d{0,8}))?$/.exec(value);
  if (!match) throw Error('Invalid release version');
  return match.slice(1).map(n => n === undefined ? Infinity : Number(n));
}

function newer(version, installed) {
  const a = releaseVersion(version);
  const b = releaseVersion(installed);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function https(input) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw Error('Expected an HTTPS URL');
  }
  return url.href;
}

function publicKey(encoded) {
  const key = createPublicKey({ key: Buffer.from(encoded, 'base64'), type: 'spki', format: 'der' });
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Invalid update key');
  return key;
}

function readManifest(envelope, key, platform, current) {
  const { payload, signature } = JSON.parse(envelope);
  const bytes = Buffer.from(payload, 'base64');
  if (!verify(null, bytes, key, Buffer.from(signature, 'base64'))) throw Error('Invalid signature');
  const { format, version, expires, files } = JSON.parse(bytes);
  if (format !== FORMAT || !Number.isSafeInteger(expires) || expires <= Date.now()) {
    throw Error('Wrong or expired feed');
  }
  if (!newer(version, current)) return null;
  const { url, size, sha256 } = files[platform + '-x64'];
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_INSTALLER ||
      typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw Error('Invalid installer metadata');
  return { version, expires, url: https(url), size, sha256 };
}

// Verify both the original download and the cached file at handoff.
async function* verified(source, file, onProgress) {
  let size = 0;
  let lastPercent = -1;
  const digest = createHash('sha256');
  for await (const chunk of source) {
    size += chunk.length;
    if (size > file.size) throw Error('Download exceeds signed size');
    digest.update(chunk);
    if (onProgress && file.size > 0) {
      const percent = Math.floor((size * 100) / file.size);
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress(percent);
      }
    }
    yield chunk;
  }
  if (size !== file.size || digest.digest('hex') !== file.sha256) throw Error('Installer mismatch');
}

async function request(url, fetcher, signal) {
  // Public release assets may redirect (for example, GitHub Releases).
  for (let i = 0; i < 6; i++) {
    const response = await fetcher(https(url), { redirect: 'manual', signal, credentials: 'omit' });
    if (response.status === 200 && response.body) return response.body;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
    url = new URL(location, url).href;
  }
  throw Error('Unexpected response');
}

// A single app instance owns this private cache. Keep only the current candidate.
function prune(directory, keep) {
  if (!fs.existsSync(directory)) return;
  for (const name of fs.readdirSync(directory)) {
    if (!/^desktop-[a-f0-9]{64}\.(exe|AppImage)(\.[a-f0-9-]{36}\.part)?$/.test(name)) continue;
    const entry = path.join(directory, name);
    if (entry !== keep) {
      try { fs.unlinkSync(entry); } catch { /* Windows may still have the installer open. */ }
    }
  }
}

async function stage(feed, key, platform, current, directory, fetcher, signal, progress) {
  const stream = await request(feed, fetcher, AbortSignal.any([signal, AbortSignal.timeout(30000)]));
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > 65536) throw Error('Oversized manifest');
    chunks.push(chunk);
  }
  const file = readManifest(Buffer.concat(chunks), key, platform, current);
  if (!file) {
    prune(directory);
    return null;
  }
  progress(file.version, 0);
  const suffix = platform === 'win32' ? '.exe' : '.AppImage';
  const dest = path.join(directory, 'desktop-' + file.sha256 + suffix);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  prune(directory, dest);
  if (fs.existsSync(dest)) {
    try {
      await pipeline(fs.createReadStream(dest), source => verified(source, file), discard, { signal });
      return { ...file, dest };
    } catch {
      signal.throwIfAborted();
      fs.unlinkSync(dest);
    }
  }
  const body = await request(file.url, fetcher, signal);
  const temp = dest + '.' + randomUUID() + '.part';
  try {
    await pipeline(body, source => verified(source, file, percent => progress(file.version, percent)),
      fs.createWriteStream(temp, { flags: 'wx', mode: 0o600 }), { signal });
    fs.renameSync(temp, dest);
    return { ...file, dest };
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

async function discard(stream) {
  for await (const _ of stream) { /* hash only */ }
}

async function handoff(app, platform, image, file, automatic, launch) {
  if (file.expires <= Date.now()) throw Error('Expired metadata');
  if (platform === 'win32') {
    await pipeline(fs.createReadStream(file.dest), source => verified(source, file), discard);
    const child = launch(file.dest, automatic ? ['/S', '--updated'] : [], { stdio: 'ignore', detached: true });
    await once(child, 'spawn');
    child.unref();
  } else {
    // Keep the stable path used by browser links. Stage on the same filesystem
    // so failure before rename leaves the original AppImage intact.
    if (!fs.lstatSync(image).isFile()) throw Error('Expected an AppImage');
    const temp = image + '.' + randomUUID() + '.part';
    const backup = image + '.previous-' + randomUUID();
    try {
      await pipeline(fs.createReadStream(file.dest), source => verified(source, file),
        fs.createWriteStream(temp, { flags: 'wx', mode: 0o755 }));
      fs.linkSync(image, backup);
      try {
        fs.renameSync(temp, image);
      } catch (error) {
        fs.unlinkSync(backup);
        throw error;
      }
      if (automatic) {
        // Only rotate our own last automatic backup. Leave manual backups alone.
        const record = path.join(app.getPath('userData'), 'previous-appimage');
        try {
          const last = fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : '';
          fs.writeFileSync(record, backup, { mode: 0o600 });
          const prefix = image + '.previous-';
          if (last !== backup && last.startsWith(prefix) && /^[a-f0-9-]{36}$/.test(last.slice(prefix.length))) {
            fs.unlinkSync(last);
          }
        } catch { /* Backup housekeeping must not invalidate a successful upgrade. */ }
      }
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

}

function createUpdater({ app, config, busy, onChange = () => {}, platform = process.platform,
  image = process.env.APPIMAGE, fetcher = fetch, launch = spawn }) {
  const root = app.getPath('userData');
  const prefs = path.join(root, 'auto-update');
  const directory = path.join(root, 'desktop-updates');
  let key, feed, timer, active, ready, cancelledByUser = false;
  if (app.isPackaged && process.arch === 'x64' &&
      (platform === 'win32' || (platform === 'linux' && image && path.isAbsolute(image)))) {
    try {
      feed = https(config.updateUrl);
      key = publicKey(config.updateKey);
    } catch { /* Unsigned development builds have no feed. */ }
  }
  let enabled = Boolean(key);
  if (key) {
    try { enabled = fs.readFileSync(prefs, 'utf8') === 'enabled'; }
    catch (error) { enabled = error.code === 'ENOENT'; }
  }
  const onExitPref = path.join(root, 'install-on-exit');
  let installOnExit = Boolean(key);
  if (key) {
    try { installOnExit = fs.readFileSync(onExitPref, 'utf8') === 'enabled'; }
    catch (error) { installOnExit = error.code === 'ENOENT'; }
  }
  let state = {
    installOnExit,
    available: Boolean(key), enabled,
    phase: 'idle', version: '', percent: null,
    message: key ? 'Ready to check for updates.' : 'Updates are unavailable in this build.',
  };
  const status = () => ({ ...state });
  const installing = () => state.phase === 'installing';
  function change(phase, message, version = '', percent = null) {
    state = { ...state, phase, message, version, percent };
    onChange(status());
    return status();
  }
  async function check() {
    if (!key || active || installing()) return status();
    if (busy()) return ready ? status() : change('deferred', 'Check for updates after the game ends.');
    const controller = new AbortController();
    active = controller;
    cancelledByUser = false;
    change('checking', 'Checking for updates…');
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60000)]);
      ready = await stage(feed, key, platform, app.getVersion(), directory, fetcher, signal,
        (version, percent = 0) => change(
          'downloading',
          percent > 0 ? `Downloading Desktop ${version} · ${percent}%` : `Downloading Desktop ${version}…`,
          version,
          percent,
        ));
      if (!ready) return change('current', 'Desktop is up to date.');
      return change('ready', 'Desktop ' + ready.version + ' is ready. Installing will close Desktop.', ready.version, 100);
    } catch {
      ready = null;
      if (controller.signal.aborted) {
        const wasCancel = cancelledByUser;
        cancelledByUser = false;
        return change('idle', wasCancel ? 'Update download cancelled.' : 'Automatic updates are off.');
      }
      return change('error', 'Could not download or verify the update. Please try again later.');
    } finally { active = null; }
  }
  function cancel() {
    if (!active) return status();
    cancelledByUser = true;
    active.abort();
    return status();
  }
  function setInstallOnExit(value) {
    if (!key || typeof value !== 'boolean' || installing()) return status();
    fs.writeFileSync(onExitPref, value ? 'enabled' : 'disabled', { mode: 0o600 });
    state.installOnExit = value;
    return change(state.phase, state.message, state.version, state.percent);
  }
  async function install(automatic = false) {
    if (!ready || state.phase !== 'ready') return status();
    if (busy()) return change('ready', 'Finish the game before installing.', ready.version, 100);
    change('installing', 'Installing Desktop…', ready.version, 100);
    try {
      await handoff(app, platform, image, ready, automatic, launch);
      if (!automatic) app.quit();
      return status();
    } catch {
      ready = null;
      return change('error', 'Installation failed. Check permissions and check for updates again.');
    }
  }
  function enable(value) {
    if (!key || typeof value !== 'boolean' || installing()) return status();
    fs.writeFileSync(prefs, value ? 'enabled' : 'disabled', { mode: 0o600 });
    state.enabled = value;
    if (!value) active?.abort();
    if (value && !ready && !active) return check();
    if (!value && !ready && !active) return change('idle', 'Automatic updates are off.');
    return change(state.phase, state.message, state.version, state.percent);
  }
  function start() {
    if (!key || timer) return;
    let next = 0;
    function tick() {
      if (state.enabled && !busy() && !active && !installing() && Date.now() >= next) {
        next = Date.now() + 6 * 3600000;
        void check();
      }
    }
    timer = setInterval(tick, 60000);
    timer.unref();
    app.once('before-quit', () => { clearInterval(timer); active?.abort(); });
    // Wait until windows have closed, so a cancelled quit cannot install anything.
    app.once('will-quit', event => {
      if (!state.enabled || !state.installOnExit || state.phase !== 'ready' || busy()) return;
      event.preventDefault();
      // Always finish the requested quit, including on verification or filesystem errors.
      void install(true).finally(() => app.quit());
    });
    tick();
  }
  return { start, status, check, cancel, enable, setInstallOnExit, install: () => install(false), installing };
}

module.exports = { createUpdater, readManifest, publicKey, https, releaseVersion, MAX_INSTALLER, FORMAT };
