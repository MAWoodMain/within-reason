'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const id = 'within-reason-desktop-handler.desktop';
const mime = 'x-scheme-handler/within-reason';

function desktopEntry(executable) {
  if (!path.isAbsolute(executable) || /[\x00-\x1f"$`\\%]/.test(executable)) {
    throw new Error('Move the app to a folder without special characters and retry.');
  }
  return [
    '[Desktop Entry]', 'Type=Application', 'Name=Within Reason', 'NoDisplay=true',
    'Exec="' + executable + '" %u', 'MimeType=' + mime + ';', '',
  ].join('\n');
}

function handler() {
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share');
  return path.join(base, 'applications', id);
}

function xdg(...args) {
  return execFileSync('xdg-mime', args, { encoding: 'utf8', timeout: 3000, stdio: ['ignore','pipe','ignore'] }).trim();
}

function registered(app) {
  if (!app.isPackaged) return false;
  if (process.platform !== 'linux') return app.isDefaultProtocolClient('within-reason');
  try {
    return fs.readFileSync(handler(), 'utf8') === desktopEntry(process.env.APPIMAGE || process.execPath) &&
      xdg('query', 'default', mime) === id;
  } catch { return false; }
}

function register(app) {
  if (!app.isPackaged) throw new Error('Install the packaged app to enable browser links.');
  if (process.platform === 'linux') {
    const entry = desktopEntry(process.env.APPIMAGE || process.execPath);
    fs.mkdirSync(path.dirname(handler()), { recursive: true });
    fs.writeFileSync(handler(), entry);
    xdg('default', id, mime);
  } else {
    app.setAsDefaultProtocolClient('within-reason');
  }
  if (!registered(app)) throw new Error('Select Within Reason in your system default apps for within-reason links.');
}

module.exports = { desktopEntry, registered, register };
