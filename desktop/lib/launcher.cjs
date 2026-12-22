'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');

function binaryPath(packaged, resources, platform) {
  const ext = platform === 'win32' ? '.exe' : '';
  return packaged
    ? path.join(resources, 'launcher', 'within-reason-launcher' + ext)
    : path.join(__dirname, '../native', platform, 'within-reason-launcher' + ext);
}

// Ignore engine output, including URLs and credentials. Only library discovery
// returns data. Do not put the room token in the child process command line.
function run(binary, args, input = '', started = () => {}, engine) {
  return new Promise((resolve, reject) => {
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
      if (code !== 0) {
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
