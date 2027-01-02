'use strict';
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');

function binaryPath(packaged, resources, platform) {
  const ext = platform === 'win32' ? '.exe' : '';
  return packaged
    ? path.join(resources, 'launcher', 'within-reason-launcher' + ext)
    : path.join(__dirname, '../native', platform, 'within-reason-launcher' + ext);
}

// Query the bundled helper itself, which can differ from the shell version.
// Bound discovery so older helpers cannot stall a server connection.
function clientInfo(binary) {
  return new Promise((resolve, reject) => {
    execFile(binary, ['client-info'], {
      cwd: path.dirname(binary), windowsHide: true, timeout: 5000,
      killSignal: 'SIGKILL', maxBuffer: 4096, encoding: 'utf8',
    }, (error, stdout) => {
      try {
        if (error) throw error;
        const { version, capabilities } = JSON.parse(stdout);
        if (typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ||
            !Array.isArray(capabilities) || capabilities.length > 64 ||
            !capabilities.every(id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id))) throw Error();
        resolve({ version, capabilities });
      } catch {
        reject(Error('Cannot read the bundled launcher version.'));
      }
    });
  });
}

// Ignore engine output, including URLs and credentials. Do not put the
// room token in the child process command line.
function run(binary, args, input = '', started = () => {}, engine) {
  if (args[0] === 'client-info') return clientInfo(binary);
  return new Promise((resolve, reject) => {
    const settings = args[0] === 'settings';
    const library = args[0] === 'local-list';
    const engines = args[0] === 'local-engines';
    const child = spawn(binary, args, {
      env: engine ? { ...process.env, WITHIN_REASON_BAR_DIR: engine.data,
        WITHIN_REASON_LOCAL_ENGINE: engine.version || '', WITHIN_REASON_ENGINE_BIN: '', BAR_RESUME_ENGINE_BIN: '' } : process.env,
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], cwd: path.dirname(binary),
    });
    child.once('error', () => reject(new Error('Cannot start the bundled launcher. Check your installation.')));
    child.stdin.on('error', () => {}); // Early exit is handled by close below.
    child.stdin.end(input);
    let ready = false;
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (ready) return;
      buffer += chunk;
      if (library || engines) {
        if (buffer.length > 8 * 1024 * 1024) {
          child.kill();
          reject(new Error('Map list too large.'));
        }
      } else if (buffer.includes('WR_STARTED\n')) {
        ready = true;
        started();
      } else {
        buffer = buffer.slice(-10);
      }
    });
    child.once('close', code => {
      if (settings) {
        if (code !== 0) return reject(Error(args.length === 3 ?
          'Could not copy settings. Check that BAR has saved preferences in this installation.' :
          'Could not read or save your settings preference.'));
        if (args.length > 1) return resolve();
        const scope = buffer.trim();
        return ['global','mode','off'].includes(scope) ? resolve(scope) : reject(Error('Invalid settings preference.'));
      }
      if (code !== 0) {
        // The launch descriptor returned HTTP 426. Never display server text or
        // interpret a running engine's process exit status as a client update.
        if (args[0] === 'join' && !ready && code === 42) {
          return reject(Error('This room needs a newer Within Reason Desktop. Open Settings → Updates & Desktop → Check now, install the update, then rejoin. If updates are unavailable in this build, open the server in your regular web browser to download the latest Desktop.'));
        }
        if (args[0] === 'desktop-cleanup') return reject(new Error('Desktop could not remove the lightweight launcher. Close it and restart Desktop.'));
        if (args[0].startsWith('lan-')) return reject(new Error('LAN connection failed. Check the local subnet, game content and UDP port 28452.'));
        if (args[0] === 'local-replay') return reject(new Error('Playback failed. Check the replay and its required engine, game and map.'));
        reject(new Error(args[0] === 'join'
          ? 'Could not complete the match. Check the BAR installation and match status, then try again. See launcher.log for details.'
          : 'Check your BAR data folder and installed game, engine and maps.'));
      } else if (engines) {
        try {
          const list = JSON.parse(buffer);
          if (!Array.isArray(list) || list.some(item => !path.isAbsolute(item.data) ||
              typeof item.version !== 'string' || !item.version)) throw Error();
          resolve(list);
        } catch { reject(Error('Unable to read installed engines.')); }
      } else if (library) {
        try {
          const { engine, game, maps, replays, tdMap } = JSON.parse(buffer);
          if (typeof engine !== 'string' || typeof game !== 'string' ||
              !Array.isArray(maps) || maps.some(name => typeof name !== 'string')) throw new Error();
          resolve({ engine, game, maps, tdMap: maps.includes(tdMap) ? tdMap : '',
            replays: Array.isArray(replays) ? replays.filter(r => r && typeof r.name === 'string' &&
              /^[0-9a-f]{64}$/.test(r.id) && Number.isFinite(Date.parse(r.modified))) : [] });
        } catch { reject(new Error('Could not read installed game content.')); }
      } else resolve();
    });
  });
}

module.exports = { binaryPath, run };
