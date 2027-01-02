'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, Menu, dialog, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { originOf, isTrustedPage, joinUri, joinMismatchMessage, localArgs, replayArgs } = require('./lib/policy.cjs');
const { binaryPath, run } = require('./lib/launcher.cjs');
const { desktopProducts } = require('./lib/client-compatibility.cjs');
const { enableBrowserLinks, registered, protocolStatus } = require('./lib/protocol.cjs');
const { loadWindowState, saveWindowState } = require('./lib/window-state.cjs');

const lan = require('./lib/lan.cjs');
const { install } = require('./lib/install.cjs');
const { createUpdater } = require('./lib/update.cjs');

const CHROME_HEIGHT = 42;
const BG_COLOR = '#070a0f';
const GUIDE_HASH_RE = /^#guide(?:\/[a-zA-Z0-9._/-]{1,200})?$/;

const home = pathToFileURL(path.join(__dirname, 'index.html')).href;
const settingsURL = pathToFileURL(path.join(__dirname, 'settings.html')).href;
let settingsWindow, guideWindow, guideOrigin = '';
const binary = binaryPath(app.isPackaged, process.resourcesPath, process.platform);
const bundled = require('./server.json');
const defaultOrigin = bundled.origin ? originOf(bundled.origin) : '';
const config = path.join(app.getPath('userData'), 'server.json');
const windowStateFile = path.join(app.getPath('userData'), 'window-state.json');
const desktopPrefsFile = path.join(app.getPath('userData'), 'desktop-prefs.json');

let win, online = null, onlineOrigin = '', lobbyLoaded = false;
let reconnecting = false, reconnectingOrigin = '';
let busy = false, error = '', errorSeq = 0, origin = '';
let minimizeOnLaunch = true;
let lastNormalBounds = null, saveBoundsTimer = null;
const engines = require('./lib/engines.cjs').engineLibrary(binary, app.getPath('userData'));
let updater, transfer = null, installMessage = '', installStatus = null, hostCode = '', pickedBarFolder = '';

function loadDesktopPrefs() {
  try {
    const parsed = JSON.parse(fs.readFileSync(desktopPrefsFile, 'utf8'));
    if (typeof parsed?.minimizeOnLaunch === 'boolean') minimizeOnLaunch = parsed.minimizeOnLaunch;
  } catch { /* Use default preferences when file is missing or unreadable. */ }
}

function saveDesktopPrefs() {
  try {
    fs.writeFileSync(desktopPrefsFile, JSON.stringify({ minimizeOnLaunch }), { mode: 0o600 });
  } catch { /* Ignore transient preference write errors. */ }
}

function setError(message) {
  error = message || '';
  if (error) errorSeq++;
}

function isLobbyVisible() {
  return Boolean(online && win && !win.isDestroyed() && win.contentView.children.includes(online));
}

function library() {
  return run(binary, ['local-list'], '', undefined, engines.active());
}

function details() {
  return {
    ...engines.status(),
    downloading: Boolean(transfer),
    message: installMessage,
    installStatus,
    update: updater.status(),
    busy,
    origin,
    defaultOrigin,
    official: bundled.official,
    error,
    errorSeq,
    registered: registered(app),
    protocol: protocolStatus(app),
    lobbyVisible: isLobbyVisible(),
    lobbyLoaded,
    reconnecting,
    reconnectingOrigin,
    minimizeOnLaunch,
  };
}

function notify() {
  const update = updater.status();
  const item = Menu.getApplicationMenu()?.getMenuItemById('update');
  if (item) {
    item.visible = update.phase === 'ready';
    item.enabled = !busy && !transfer;
    item.label = update.version ? `Update ${update.version} Ready…` : 'Update ready…';
  }
  const snapshot = details();
  for (const target of [win, settingsWindow]) {
    if (target && !target.isDestroyed()) target.webContents.send('desktop:change', snapshot);
  }
}

function available() {
  if (busy || transfer || updater.installing()) throw Error('Finish the current game or installation first.');
}

async function provision() {
  available();
  transfer = new AbortController();
  installStatus = { phase: 'preparing', step: 1, totalSteps: 5, percent: 0, message: 'Preparing installation…' };
  installMessage = installStatus.message;
  notify();
  const sevenZip = path.join(path.dirname(binary), process.platform === 'win32' ? '7za.exe' : '7za');
  try {
    await install({
      root: engines.root,
      sevenZip,
      signal: transfer.signal,
      progress: status => {
        if (typeof status === 'string') {
          installMessage = status;
          installStatus = { ...(installStatus || { phase: 'working', step: 1, totalSteps: 5, percent: null }), message: status };
        } else {
          installStatus = status;
          installMessage = status.message;
        }
        notify();
      },
    });
    installStatus = { phase: 'complete', step: 5, totalSteps: 5, percent: 100, message: 'Game and starter maps installed.' };
    installMessage = installStatus.message;
    engines.select('managed');
    hostCode = '';
  } catch (err) {
    const aborted = Boolean(transfer?.signal.aborted);
    installMessage = aborted ? 'Download cancelled.' : 'Install failed. ' + err.message;
    installStatus = {
      phase: aborted ? 'cancelled' : 'error',
      step: installStatus?.step || 1,
      totalSteps: 5,
      percent: null,
      message: installMessage,
    };
  } finally {
    transfer = null;
    notify();
  }
}

const prefs = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true };

function secure(contents, server) {
  const ses = contents.session;
  // Allow lobby and Desktop Home copy buttons, never clipboard reads or external protocol opens.
  const mayWrite = (sender, permission) => permission === 'clipboard-sanitized-write' &&
    sender === contents && contents.isFocused() &&
    (server ? isTrustedPage(contents.getURL(), server) : contents.getURL() === home);
  ses.setPermissionRequestHandler((sender, permission, callback) => callback(mayWrite(sender, permission)));
  ses.setPermissionCheckHandler(mayWrite);
  restrictNavigation(contents, server);
}

function restrictNavigation(contents, server) {
  contents.setWindowOpenHandler(({ url }) => {
    // The archive opens diagnostic text files in a separate tab in a browser.
    if (server && isTrustedPage(url, server) &&
        /^\/api\/admin\/matches\/[^/]+\/(log|script)$/.test(new URL(url).pathname)) {
      contents.downloadURL(url);
    }
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', event => event.preventDefault());
  for (const event of ['will-frame-navigate', 'will-redirect']) {
    contents.on(event, details => {
      if (!server || !details.isMainFrame || !isTrustedPage(details.url, server)) details.preventDefault();
    });
  }
}

function sanitizeGuideHash(rawHash) {
  if (typeof rawHash === 'string' && GUIDE_HASH_RE.test(rawHash) && !rawHash.includes('..')) {
    return rawHash;
  }
  return '#guide';
}

function openGuide(rawHash) {
  const hash = sanitizeGuideHash(rawHash);
  if (guideWindow && !guideWindow.isDestroyed()) {
    if (rawHash && hash !== '#guide' && guideOrigin === origin) {
      guideWindow.loadURL(origin + '/?popout=guide' + hash).catch(() => {});
    }
    if (guideWindow.isMinimized()) guideWindow.restore();
    guideWindow.show();
    guideWindow.focus();
    return;
  }

  // No parent: minimizing Desktop for a match must leave the guide visible.
  // Share the server session without installing a preload or replacing the
  // lobby's permission handlers. Only the main process can load a new page.
  if (!online) return;
  const lobby = online.webContents;
  const child = new BrowserWindow({
    width: 1320, height: 900, minWidth: 480, minHeight: 420,
    title: 'Field guide — Within Reason', backgroundColor: BG_COLOR,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { ...prefs, session: lobby.session },
  });
  guideWindow = child;
  guideOrigin = origin;
  child.removeMenu();
  child.on('page-title-updated', event => event.preventDefault());
  child.once('closed', () => {
    guideWindow = undefined;
    guideOrigin = '';
  });
  child.webContents.setUserAgent(lobby.getUserAgent());
  restrictNavigation(child.webContents);
  child.loadURL(origin + '/?popout=guide' + hash).catch(() => {
    if (child.isDestroyed()) return;
    child.destroy();
    dialog.showErrorBox('Field guide', 'Could not open the Field guide. Check your connection and try again.');
  });
}

function closeLobby({ destroyGuide = false } = {}) {
  if (destroyGuide) {
    guideWindow?.destroy();
    guideOrigin = '';
  }
  reconnecting = false;
  reconnectingOrigin = '';
  lobbyLoaded = false;
  onlineOrigin = '';
  if (online) {
    const previous = online;
    online = null;
    if (win && !win.isDestroyed() && win.contentView.children.includes(previous)) {
      win.contentView.removeChildView(previous);
    }
    try { previous.webContents.close(); } catch { /* Already closed. */ }
  }
}

function showHome(message = '', { close = false } = {}) {
  setError(message);
  if (close || reconnecting || !lobbyLoaded) {
    closeLobby({ destroyGuide: false });
  } else if (online && win && !win.isDestroyed() && win.contentView.children.includes(online)) {
    win.contentView.removeChildView(online);
  }
  notify();
  if (win && !win.isDestroyed()) win.webContents.focus();
}

function cancelReconnect() {
  if (!reconnecting) return false;
  closeLobby({ destroyGuide: false });
  notify();
  return true;
}

async function openLobby() {
  if (online && lobbyLoaded && win && !win.isDestroyed()) {
    if (!win.contentView.children.includes(online)) {
      win.contentView.addChildView(online);
    }
    resize();
    online.webContents.focus();
    notify();
    return { ok: true };
  }
  if (reconnecting) return { ok: true, reconnecting: true };
  if (origin) {
    await connect(origin);
    return { ok: true };
  }
  return { ok: false, needsServer: true };
}

function resize() {
  if (!win || win.isDestroyed()) return;
  const [width, height] = win.getContentSize();
  online?.setBounds({ x: 0, y: CHROME_HEIGHT, width, height: Math.max(0, height - CHROME_HEIGHT) });
}

function recordWindowBounds() {
  if (!win || win.isDestroyed()) return;
  if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
    lastNormalBounds = win.getBounds();
  }
  clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => persistWindowState(), 250);
}

function persistWindowState() {
  clearTimeout(saveBoundsTimer);
  if (!win || win.isDestroyed()) return;
  const maximized = win.isMaximized();
  const bounds = (!maximized && !win.isMinimized() && !win.isFullScreen())
    ? win.getBounds()
    : lastNormalBounds;
  if (bounds) saveWindowState(windowStateFile, { ...bounds, maximized });
}

async function connect(input, { auto = false } = {}) {
  available();
  const server = originOf(input);
  if (online && lobbyLoaded && onlineOrigin === server) {
    if (win && !win.isDestroyed()) {
      if (!win.contentView.children.includes(online)) win.contentView.addChildView(online);
      resize();
      online.webContents.focus();
      notify();
    }
    return;
  }
  const serverChanged = Boolean(guideOrigin && guideOrigin !== server);
  if (online) {
    closeLobby({ destroyGuide: serverChanged });
  } else if (serverChanged) {
    guideWindow?.destroy();
    guideOrigin = '';
  }
  // Keep each server's cookies, storage and service workers in its own profile.
  const partition = 'persist:wr-' + createHash('sha256').update(server).digest('hex');
  const view = new WebContentsView({ webPreferences: {
    ...prefs, partition, preload: path.join(__dirname, 'lib/online.cjs'),
  } });
  online = view;
  onlineOrigin = server;
  lobbyLoaded = false;
  if (auto) {
    reconnecting = true;
    reconnectingOrigin = server;
    notify();
  }
  const contents = view.webContents;
  secure(contents, server);
  let initialNavComplete = false;
  const failure = () => {
    if (online === view) {
      showHome('Could not reach the lobby. Check your server address or play offline.', { close: true });
    }
  };
  // Sign-out replaces the lobby document. In-page room changes keep the guide.
  contents.on('did-navigate', () => {
    if (online === view && initialNavComplete) {
      guideWindow?.destroy();
      guideOrigin = '';
    }
  });
  contents.on('render-process-gone', failure);
  contents.on('did-fail-load', (_event, code, _description, _url, main) => {
    if (main && code !== -3) failure();
  });
  const timeout = setTimeout(failure, 20000);
  try {
    const info = await run(binary, ['client-info']).catch(() => null);
    if (online !== view) return;
    contents.setUserAgent(contents.getUserAgent() + ' ' + desktopProducts(info, bundled.profiles));
    let response = 0;
    contents.once('did-navigate', (_event, _url, code) => { response = code; });
    await contents.loadURL(server);
    if (response >= 400) return failure();
    if (online !== view) return;
    if (!isTrustedPage(contents.getURL(), server)) return failure();
    initialNavComplete = true;
    lobbyLoaded = true;
    reconnecting = false;
    reconnectingOrigin = '';
    fs.writeFileSync(config, JSON.stringify({ origin: server }), { mode: 0o600 });
    origin = server;
    setError('');
    if (win && !win.isDestroyed()) {
      win.contentView.addChildView(view);
      resize();
      contents.focus();
    }
    notify();
  } catch { failure(); }
  finally { clearTimeout(timeout); }
}

async function play(args, input) {
  available();
  busy = true;
  notify();
  try {
    win.setProgressBar(2);
    await run(binary, args, input, () => {
      if (!win.isDestroyed()) {
        win.setProgressBar(-1);
        if (minimizeOnLaunch) win.minimize();
      }
    }, engines.active());
  } finally {
    busy = false;
    notify();
    if (!win.isDestroyed()) {
      win.setProgressBar(-1);
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  }
}

async function join(uri) {
  const input = joinUri(uri, origin);
  try {
    if (!input) throw new Error(joinMismatchMessage(uri, origin));
    await play(['join', '--wait', '--stdin'], input);
  } catch (err) {
    if (win && !win.isDestroyed()) dialog.showErrorBox('Within Reason', err.message);
  }
}

function attachSettingsShortcuts(child) {
  child.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = process.platform === 'darwin' ? input.meta : input.control;
    if (!mod || input.alt) return;
    const key = input.key.toLowerCase();
    if (key === 'w') {
      event.preventDefault();
      child.close();
    } else if (key === '0') {
      event.preventDefault();
      child.webContents.setZoomLevel(0);
    } else if (key === '=' || key === '+') {
      event.preventDefault();
      child.webContents.setZoomLevel(Math.min(5, child.webContents.getZoomLevel() + 0.5));
    } else if (key === '-') {
      event.preventDefault();
      child.webContents.setZoomLevel(Math.max(-3, child.webContents.getZoomLevel() - 0.5));
    }
  });
}

async function openSettings(page = 'game') {
  if (!settingsWindow || settingsWindow.isDestroyed()) {
    const child = new BrowserWindow({
      parent: win, width: 720, height: 760, minWidth: 540, minHeight: 480,
      show: false, backgroundColor: BG_COLOR, icon: path.join(__dirname, 'icon.png'),
      webPreferences: { ...prefs, preload: path.join(__dirname, 'preload.cjs') },
    });
    settingsWindow = child;
    child.removeMenu();
    secure(child.webContents);
    attachSettingsShortcuts(child);
    child.once('closed', () => { settingsWindow = undefined; });
    await child.loadURL(settingsURL);
  }
  if (!settingsWindow || settingsWindow.isDestroyed()) return;
  settingsWindow.webContents.send('desktop:page', page);
  settingsWindow.show();
  settingsWindow.focus();
}

async function pickBarFolder() {
  available();
  const { canceled, filePaths } = await dialog.showOpenDialog(settingsWindow || win, {
    title: 'Choose a BAR installation or data folder', properties: ['openDirectory'],
  });
  if (canceled) return null;
  const found = await run(binary, ['local-engines', filePaths[0]]);
  const dir = found[0]?.data;
  if (!dir) throw Error('Choose an installed BAR game or its data folder.');
  pickedBarFolder = dir;
  return dir;
}

async function importSettings(source, target) {
  available();
  if (target !== 'global' && !bundled.profiles.some(profile => profile.id === target)) throw Error('Invalid profile.');
  let dir;
  if (source === null) {
    dir = await pickBarFolder();
    if (!dir) return false;
  } else if (engines.status().sources.includes(source) || (pickedBarFolder && source === pickedBarFolder)) {
    dir = source;
  }
  if (!dir) throw Error('Choose an installed BAR game or its data folder.');
  available();
  await run(binary, ['settings', target, dir]);
  if (source === pickedBarFolder) pickedBarFolder = '';
  return true;
}

function local(channel, handler) {
  ipcMain.handle('desktop:' + channel, (event, ...args) => {
    const url = event.sender === win.webContents ? home :
      event.sender === settingsWindow?.webContents ? settingsURL : null;
    if (!url || event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== url)
      throw new Error('Unavailable outside Desktop.');
    return handler(...args);
  });
}

function bind() {
  local('status', () => ({
    addresses: lan.addresses(),
    version: app.getVersion(),
    profiles: bundled.profiles,
    ...details(),
  }));
  local('settings', openSettings);
  local('openHome', () => { showHome(''); });
  local('openLobby', openLobby);
  local('cancelReconnect', cancelReconnect);
  local('scope', value => {
    if (value === undefined) return run(binary, ['settings']);
    available();
    if (!['global','mode','off'].includes(value)) throw Error('Invalid settings scope.');
    return run(binary, ['settings', value]);
  });
  local('pickBarFolder', pickBarFolder);
  local('importSettings', importSettings);
  local('install', provision);
  local('cancel', () => transfer?.abort());
  local('clearInstallStatus', () => {
    if (!transfer) {
      installStatus = null;
      installMessage = '';
      notify();
    }
  });
  local('managed', value => {
    available();
    engines.select(value);
    hostCode = '';
    installMessage = '';
    installStatus = null;
    notify();
  });
  local('updates', enabled => updater.enable(enabled));
  local('installOnExit', enabled => updater.setInstallOnExit(enabled));
  local('check', () => updater.check());
  local('cancelUpdate', () => updater.cancel());
  local('upgrade', () => updater.install());
  local('minimizeOnLaunch', value => {
    if (typeof value !== 'boolean') throw Error('Invalid preference.');
    minimizeOnLaunch = value;
    saveDesktopPrefs();
    notify();
    return minimizeOnLaunch;
  });
  local('invite', async options => {
    available();
    hostCode = lan.invite(options, await library());
    return hostCode;
  });
  local('lan', async (code, host) => {
    available();
    const invite = lan.parseInvite(code, await library());
    if (host && code !== hostCode) throw Error('Create a new invite for this game.');
    if (host) hostCode = '';
    if (reconnecting) cancelReconnect();
    else closeLobby({ destroyGuide: false });
    return play([host ? 'lan-host' : 'lan-join'], JSON.stringify(invite));
  });
  local('replay', id => {
    const args = replayArgs(id);
    if (reconnecting) cancelReconnect();
    else closeLobby({ destroyGuide: false });
    return play(args);
  });
  local('connect', server => connect(server, { auto: false }));
  local('register', async () => {
    await setupBrowserLinks(true);
    notify();
  });
  local('library', library);
  local('scan', async () => {
    available();
    await engines.scan();
    hostCode = '';
    notify();
    return { ...details(), addresses: lan.addresses() };
  });
  local('play', options => {
    const args = localArgs(options);
    if (reconnecting) cancelReconnect();
    else closeLobby({ destroyGuide: false });
    return play(args);
  });
  local('folder', async () => {
    available();
    const { canceled, filePaths } = await dialog.showOpenDialog(settingsWindow || win, {
      title: 'Choose BAR installation or Recoil engine folder', properties: ['openDirectory'],
    });
    if (canceled) return false;
    available();
    await engines.scan(filePaths[0]);
    hostCode = '';
    notify();
    return true;
  });
  const fromLobby = event => online && win && !win.isDestroyed() && win.contentView.children.includes(online) &&
    event.sender === online.webContents && event.senderFrame === event.sender.mainFrame &&
    isTrustedPage(event.senderFrame.url, origin);
  ipcMain.on('desktop:guide', (event, hash) => {
    if (fromLobby(event)) openGuide(hash);
  });
  ipcMain.on('desktop:join', (event, uri) => {
    if (fromLobby(event)) void join(uri);
  });
  ipcMain.on('desktop:open-updates', event => {
    if (fromLobby(event)) void openSettings('desktop');
  });
}

function fromArgs(args) {
  return args.find(arg => arg.startsWith('within-reason:'));
}

function setupBrowserLinks(manual = false) {
  return enableBrowserLinks(app, () => run(binary, ['desktop-cleanup']), manual);
}

async function start() {
  loadDesktopPrefs();
  const initialBounds = loadWindowState(
    windowStateFile,
    rect => screen.getDisplayMatching(rect).workArea,
    { width: 1360, height: 880, minWidth: 840, minHeight: 600 },
  );
  const windowOptions = {
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 840,
    minHeight: 600,
    backgroundColor: BG_COLOR,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { ...prefs, preload: path.join(__dirname, 'preload.cjs') },
  };
  if (Number.isFinite(initialBounds.x) && Number.isFinite(initialBounds.y)) {
    windowOptions.x = initialBounds.x;
    windowOptions.y = initialBounds.y;
  }
  win = new BrowserWindow(windowOptions);
  if (initialBounds.maximized) win.maximize();
  lastNormalBounds = win.getBounds();
  secure(win.webContents);
  updater = createUpdater({ app, config: bundled, busy: () => busy || Boolean(transfer), onChange: notify });
  bind();
  app.once('before-quit', () => transfer?.abort());
  win.on('resize', () => { resize(); recordWindowBounds(); });
  win.on('move', recordWindowBounds);
  win.on('maximize', recordWindowBounds);
  win.on('unmaximize', recordWindowBounds);
  win.on('close', () => {
    persistWindowState();
    closeLobby({ destroyGuide: true });
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Within Reason', submenu: [
      { label: 'Desktop Home', accelerator: 'Ctrl+Shift+H', click: () => showHome() },
      { id: 'update', label: 'Update ready…', visible: false, click: () => openSettings('desktop') },
      { type: 'separator' },
      { role: 'quit' },
    ] },
    { label: 'Settings', submenu: [
      { label: 'Game Settings…', accelerator: 'CmdOrCtrl+,', click: () => openSettings('game') },
      { label: 'Engine & Storage…', click: () => openSettings('engine') },
      { label: 'Updates & Desktop…', click: () => openSettings('desktop') },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' },
    ] },
  ]));
  let returning = false;
  try {
    origin = originOf(JSON.parse(fs.readFileSync(config, 'utf8')).origin);
    returning = true;
  } catch {
    origin = defaultOrigin;
  }
  if (!app.commandLine.hasSwitch('skip-browser-registration')) {
    await setupBrowserLinks().catch(() => {
      setError(registered(app)
        ? 'Browser links enabled. Desktop will retry launcher cleanup on restart.'
        : 'To enable browser links, choose Use Desktop in Settings → Updates & Desktop.');
    });
  }
  await engines.scan().catch(() => { setError('Engine detection failed. Try Rescan.'); });
  await win.loadURL(home);
  updater.start();
  if (returning && !pending) void connect(origin, { auto: true });
  if (pending) void join(pending);
  pending = null;
}

let pending = fromArgs(process.argv);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, args) => {
    const uri = fromArgs(args);
    if (!win) { pending = uri || pending; return; }
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    if (uri) void join(uri);
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch(() => {
    dialog.showErrorBox('Within Reason', 'Desktop could not start. Check your installation.');
    app.quit();
  });
}
