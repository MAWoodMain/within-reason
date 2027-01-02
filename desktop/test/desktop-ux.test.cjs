'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { clampBounds, loadWindowState, saveWindowState } = require('../lib/window-state.cjs');
const { formatEngineLabel, engineSourceName } = require('../lib/engines.cjs');
const { protocolStatus } = require('../lib/protocol.cjs');

test('window state clamps off-screen and oversized bounds to display workArea and persists maximized flag', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-winstate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'window-state.json');
  const workArea = { x: 100, y: 50, width: 1280, height: 720 };

  assert.deepEqual(
    clampBounds({ x: -500, y: -200, width: 2000, height: 1500 }, workArea, 840, 600),
    { x: 100, y: 50, width: 1280, height: 720 },
  );
  assert.deepEqual(
    clampBounds({ x: 2000, y: 2000, width: 900, height: 650 }, workArea, 840, 600),
    { x: 480, y: 120, width: 900, height: 650 },
  );
  assert.deepEqual(
    clampBounds({ x: 200, y: 100, width: 400, height: 300 }, workArea, 840, 600),
    { x: 200, y: 100, width: 840, height: 600 },
  );

  // Missing file falls back to defaults.
  assert.deepEqual(loadWindowState(file, () => workArea), { width: 1360, height: 880, maximized: false });

  // Save and reload clamped state with maximized flag.
  saveWindowState(file, { x: 300, y: 80, width: 1100, height: 700, maximized: true });
  assert.deepEqual(
    loadWindowState(file, () => workArea),
    { x: 280, y: 70, width: 1100, height: 700, maximized: true },
  );

  // Corrupt JSON recovers cleanly.
  fs.writeFileSync(file, '{broken');
  assert.deepEqual(loadWindowState(file, () => workArea), { width: 1360, height: 880, maximized: false });
});

test('engine labels format cleanly as Recoil version and source name', () => {
  assert.equal(engineSourceName('/home/user/.var/app/info.beyondallreason.bar/data'), 'BAR Flatpak');
  assert.equal(engineSourceName('C:\\Users\\Player\\AppData\\Local\\Programs\\Beyond-All-Reason\\data'), 'BAR');
  assert.equal(engineSourceName('/mnt/games/Existing BAR/data'), 'Existing BAR');
  assert.equal(
    formatEngineLabel('/home/user/.var/app/info.beyondallreason.bar/data', '2026.09.03'),
    'Recoil 2026.09.03 — BAR Flatpak',
  );
});

test('protocolStatus reports unpackaged and migrated states accurately', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proto-status-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = { isPackaged: false, getPath: () => dir, isDefaultProtocolClient: () => false };
  assert.deepEqual(protocolStatus(app), {
    packaged: false,
    registered: false,
    migrated: false,
    platform: process.platform,
  });
  fs.writeFileSync(path.join(dir, 'browser-links-v1'), '/opt/app');
  app.isPackaged = true;
  const status = protocolStatus(app);
  assert.equal(status.packaged, true);
  assert.equal(status.migrated, true);
});

test('preload exposes navigation, reconnect, install, update cancel, and preferences IPC actions', () => {
  let exposedName, exposedApi;
  const invoked = [];
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8'), {
    require: () => ({
      contextBridge: { exposeInMainWorld: (name, api) => { exposedName = name; exposedApi = api; } },
      ipcRenderer: {
        invoke: (...args) => invoked.push(args),
        on: () => {},
      },
    }),
  });
  assert.equal(exposedName, 'desktop');
  for (const name of ['openHome', 'openLobby', 'cancelReconnect', 'cancelUpdate', 'pickBarFolder', 'minimizeOnLaunch', 'clearInstallStatus']) {
    assert.equal(typeof exposedApi[name], 'function', 'missing preload method: ' + name);
  }
  exposedApi.openHome();
  exposedApi.openLobby();
  exposedApi.cancelReconnect();
  assert.deepEqual(invoked, [['desktop:openHome'], ['desktop:openLobby'], ['desktop:cancelReconnect']]);
});

test('desktop chrome, brand tokens, aligned tab labels, and a11y landmarks are wired consistently', () => {
  const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
  const indexHtml = read('index.html');
  const settingsHtml = read('settings.html');
  const homeCss = read('home.css');
  const mainCjs = read('main.cjs');

  // Persistent 42px chrome bar and matching WebContentsView offset.
  assert.match(indexHtml, /id="desktopChrome"/);
  assert.match(indexHtml, /id="chromeHome"[^>]*>Desktop Home</);
  assert.match(indexHtml, /id="chromeLobby"[^>]*>Online Lobby</);
  assert.match(indexHtml, /id="chromeUpdate"/);
  assert.match(indexHtml, /id="reconnectBanner"/);
  assert.match(indexHtml, /id="stayOffline"/);
  assert.match(indexHtml, /<form id="lanJoinForm"/);
  assert.match(indexHtml, /font-src 'self'/);
  assert.match(mainCjs, /const CHROME_HEIGHT = 42;/);
  assert.match(mainCjs, /y:\s*CHROME_HEIGHT,\s*width,\s*height:\s*Math\.max\(0,\s*height - CHROME_HEIGHT\)/);
  assert.match(mainCjs, /const BG_COLOR = '#070a0f';/);
  assert.doesNotMatch(mainCjs, /win\.webContents\.reload\(\)/);

  // Settings headings, aligned tab names, themed <dialog>, and CSP.
  assert.match(settingsHtml, /<h1>Settings<\/h1>/);
  assert.match(settingsHtml, /font-src 'self'/);
  assert.match(settingsHtml, />Game Settings</);
  assert.match(settingsHtml, />Engine &amp; Storage</);
  assert.match(settingsHtml, />Updates &amp; Desktop</);
  assert.match(settingsHtml, /<dialog id="confirmDialog"/);
  assert.match(settingsHtml, /id="minimizeOnLaunch"/);
  assert.match(settingsHtml, /id="protocolStatus"/);
  assert.match(settingsHtml, /id="cancelUpdate"/);
  assert.match(settingsHtml, /id="progressAnnounce"/);

  // Brand design tokens and accessibility media queries in home.css.
  assert.match(homeCss, /--bg:\s*#070a0f;/);
  assert.match(homeCss, /--accent:\s*#f2a900;/);
  assert.match(homeCss, /32px 32px/);
  assert.match(homeCss, /\.notice-error/);
  assert.match(homeCss, /\.notice-success/);
  assert.match(homeCss, /\.notice-info/);
  assert.match(homeCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(homeCss, /prefers-contrast:\s*more/);
  assert.match(homeCss, /clip-path:\s*var\(--chamfer\)/);
});
