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
function run(binary, args, input = '', started = () => {}) {
  return new Promise((resolve, reject) => {
    const library = args[0] === 'local-list';
    const child = spawn(binary, args, {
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
      if (library) {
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
        reject(new Error(args[0] === 'join'
          ? 'Could not complete the match. Check the BAR installation and match status, then try again. See launcher.log for details.'
          : 'Check your BAR data folder and installed game, engine and maps.'));
      } else if (library) {
        try {
          const { engine, game, maps } = JSON.parse(buffer);
          if (typeof engine !== 'string' || typeof game !== 'string' ||
              !Array.isArray(maps) || maps.some(name => typeof name !== 'string')) throw new Error();
          resolve({ engine, game, maps });
        } catch { reject(new Error('Could not read installed game content.')); }
      } else resolve();
    });
  });
}

module.exports = { binaryPath, run };
