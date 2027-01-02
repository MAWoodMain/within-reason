'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const id = 'within-reason-desktop-handler.desktop';
const mime = 'x-scheme-handler/within-reason';

function desktopEntry(executable, extract = false) {
  if (!path.isAbsolute(executable) || /[\x00-\x1f"$`\\%=]/.test(executable)) {
    throw new Error('Move the app to a folder without special characters and retry.');
  }
  return [
    '[Desktop Entry]', 'Type=Application', 'Name=Within Reason', 'NoDisplay=true',
    // Generic xdg-mime checks the first word literally, including quotes.
    // Keep a simple executable first while protecting paths containing spaces.
    'Exec=/usr/bin/env "' + executable + '"' + (extract ? ' --appimage-extract-and-run' : '') + ' %u',
    'MimeType=' + mime + ';', '',
  ].join('\n');
}

function currentEntry() {
  const image = process.env.APPIMAGE;
  return desktopEntry(image || process.execPath, image && (process.env.APPIMAGE_EXTRACT_AND_RUN === '1' ||
    !fs.existsSync('/dev/fuse') || process.argv.includes('--appimage-extract-and-run')));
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
    return fs.readFileSync(handler(), 'utf8') === currentEntry() &&
      xdg('query', 'default', mime) === id;
  } catch { return false; }
}

function register(app) {
  if (!app.isPackaged) throw new Error('Install the packaged app to enable browser links.');
  if (process.platform === 'linux') {
    const entry = currentEntry();
    fs.mkdirSync(path.dirname(handler()), { recursive: true });
    fs.writeFileSync(handler(), entry);
    xdg('default', id, mime);
  } else {
    app.setAsDefaultProtocolClient('within-reason');
  }
  if (!registered(app)) throw new Error('Select Within Reason in your system default apps for within-reason links.');
}

// Remember successful migration across updates. A later manual switch back
// to the standalone launcher should survive restarting Desktop.
async function enableBrowserLinks(app, cleanup, manual = false) {
  if (!app.isPackaged) return;
  const marker = path.join(app.getPath('userData'), 'browser-links-v1');
  const executable = process.env.APPIMAGE || process.execPath;
  if (!manual && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === executable) return;
  if (!registered(app)) register(app); // Throws unless the OS confirms the association.
  await cleanup();
  fs.writeFileSync(marker, executable);
}

function protocolStatus(app) {
  const marker = path.join(app.getPath('userData'), 'browser-links-v1');
  return {
    packaged: Boolean(app.isPackaged),
    registered: registered(app),
    migrated: Boolean(app.isPackaged && fs.existsSync(marker)),
    platform: process.platform,
  };
}

module.exports = { desktopEntry, registered, enableBrowserLinks, protocolStatus };
