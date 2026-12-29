'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, Menu, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { originOf, isTrustedPage, joinUri, localArgs, replayArgs } = require('./lib/policy.cjs');
const { binaryPath, run } = require('./lib/launcher.cjs');
const { desktopProducts } = require('./lib/client-compatibility.cjs');
const { enableBrowserLinks, registered } = require('./lib/protocol.cjs');

const lan = require('./lib/lan.cjs');
const { install } = require('./lib/install.cjs');
const { createUpdater } = require('./lib/update.cjs');

const home = pathToFileURL(path.join(__dirname, 'index.html')).href;
const settingsURL = pathToFileURL(path.join(__dirname, 'settings.html')).href;
let settingsWindow, guideWindow;
const binary = binaryPath(app.isPackaged, process.resourcesPath, process.platform);
const bundled = require('./server.json');
const defaultOrigin = bundled.origin ? originOf(bundled.origin) : '';
const config = path.join(app.getPath('userData'), 'server.json');
let win, online, busy = false, error = '', origin = '';
let homeGeneration = 0;
const engines = require('./lib/engines.cjs').engineLibrary(binary, app.getPath('userData'));
let updater, transfer, installMessage = '', hostCode = '';
function library() {
  return run(binary, ['local-list'], '', undefined, engines.active());
}
function details() {
  return { ...engines.status(), downloading: Boolean(transfer),
    message: installMessage, update: updater.status(), busy };
}
function notify() {
  const update = updater.status();
  const item = Menu.getApplicationMenu()?.getMenuItemById('update');
  if (item) {
    item.visible = update.phase === 'ready';
    item.enabled = !busy && !transfer;
  }
  for (const target of [win, settingsWindow]) {
    if (target && !target.isDestroyed()) target.webContents.send('desktop:change', details());
  }
}
function available() {
  if (busy || transfer || updater.installing()) throw Error('Finish the current game or installation first.');
}
async function provision() {
  available();
  transfer = new AbortController();
  installMessage = 'Preparing installation…';
  notify();
  const sevenZip = path.join(path.dirname(binary), process.platform === 'win32' ? '7za.exe' : '7za');
  try {
    await install({root:engines.root, sevenZip, signal:transfer.signal, progress: message => {
      installMessage = message;
      notify();
    }});
    installMessage = 'Game and starter maps installed.';
    engines.select('managed');
    hostCode = '';
  } catch (err) {
    installMessage = transfer.signal.aborted ? 'Download cancelled.' : 'Install failed. ' + err.message;
  } finally {
    transfer = null;
    notify();
  }
}
const prefs = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true };

function secure(contents, server) {
  const ses = contents.session;
  // Allow lobby copy buttons, never clipboard reads or external protocol opens.
  const mayWrite = (sender, permission) => permission === 'clipboard-sanitized-write' &&
    sender === contents && contents.isFocused() && isTrustedPage(contents.getURL(), server);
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

function openGuide() {
  if (guideWindow) {
    if (guideWindow.isMinimized()) guideWindow.restore();
    guideWindow.show();
    guideWindow.focus();
    return;
  }

  // No parent: minimizing Desktop for a match must leave the guide visible.
  // Share the server session without installing a preload or replacing the
  // lobby's permission handlers. Only the main process can load a new page.
  const lobby = online.webContents;
  const child = new BrowserWindow({
    width: 1320, height: 900, minWidth: 480, minHeight: 420,
    title: 'Field guide — Within Reason', backgroundColor: '#101721',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { ...prefs, session: lobby.session },
  });
  guideWindow = child;
  child.removeMenu();
  child.on('page-title-updated', event => event.preventDefault());
  child.once('closed', () => { guideWindow = undefined; });
  child.webContents.setUserAgent(lobby.getUserAgent());
  restrictNavigation(child.webContents);
  child.loadURL(origin + '/?popout=guide#guide').catch(() => {
    if (child.isDestroyed()) return;
    child.destroy();
    dialog.showErrorBox('Field guide', 'Could not open the Field guide. Check your connection and try again.');
  });
}

function closeLobby() {
  guideWindow?.destroy();
  if (online) {
    const previous = online;
    online = null;
    if (win.contentView.children.includes(previous)) win.contentView.removeChildView(previous);
    previous.webContents.close();
  }
}

function showHome(message = '') {
  error = message;
  closeLobby();
  win.webContents.reload();
  win.webContents.focus();
}

function resize() {
  const [width, height] = win.getContentSize();
  online?.setBounds({ x: 0, y: 0, width, height });
}

async function connect(input) {
  available();
  const server = originOf(input);
  if (online) {
    if (win.contentView.children.includes(online)) throw new Error('The lobby is already open.');
    closeLobby(); // An explicit choice supersedes an automatic reconnect.
  }
  // Keep each server's cookies, storage and service workers in its own profile.
  const partition = 'persist:wr-' + createHash('sha256').update(server).digest('hex');
  const view = new WebContentsView({ webPreferences: {
    ...prefs, partition, preload: path.join(__dirname, 'lib/online.cjs'),
  } });
  online = view;
  const contents = view.webContents;
  secure(contents, server);
  const failure = () => {
    if (online === view) showHome('Could not reach the lobby. Check your server address or play offline.');
  };
  // Sign-out replaces the lobby document. In-page room changes keep the guide.
  contents.on('did-navigate', () => {
    if (online === view) guideWindow?.destroy();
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
    fs.writeFileSync(config, JSON.stringify({ origin: server }), { mode: 0o600 });
    origin = server;
    error = '';
    win.contentView.addChildView(view);
    resize();
    contents.focus();
  } catch { failure(); }
  finally { clearTimeout(timeout); }
}

async function play(args, input) {
  available();
  busy = true;
  notify();
  const generation = homeGeneration;
  try {
    win.setProgressBar(2);
    await run(binary, args, input, () => {
      if (!win.isDestroyed()) {
        win.setProgressBar(-1);
        win.minimize();
      }
    }, engines.active());
  } finally {
    busy = false;
    notify();
    if (!win.isDestroyed()) {
      win.setProgressBar(-1);
      win.restore();
      win.focus();
      if (!online && (args[0] === 'join' || generation !== homeGeneration)) showHome();
    }
  }
}

async function join(uri) {
  const input = joinUri(uri, origin);
  try {
    if (!input) throw new Error('Connect to the matching server in Desktop before using this link.');
    await play(['join', '--wait', '--stdin'], input);
  } catch (err) {
    if (!win.isDestroyed()) dialog.showErrorBox('Within Reason', err.message);
  }
}

async function openSettings(page = 'game') {
  if (!settingsWindow) {
    const child = new BrowserWindow({
      parent: win, width: 690, height: 720, minWidth: 540, minHeight: 480,
      show: false, backgroundColor: '#101721', icon: path.join(__dirname, 'icon.png'),
      webPreferences: { ...prefs, preload: path.join(__dirname, 'preload.cjs') },
    });
    settingsWindow = child;
    child.removeMenu();
    secure(child.webContents);
    child.once('closed', () => { settingsWindow = undefined; });
    await child.loadURL(settingsURL);
  }
  if (!settingsWindow) return;
  settingsWindow.webContents.send('desktop:page', page);
  settingsWindow.show();
  settingsWindow.focus();
}

async function importSettings(source, target) {
  available();
  if (target !== 'global' && !bundled.profiles.some(profile => profile.id === target)) throw Error('Invalid profile.');
  let dir;
  if (source === null) {
    const { canceled, filePaths } = await dialog.showOpenDialog(settingsWindow, {
      title: 'Choose a BAR installation or data folder', properties: ['openDirectory'],
    });
    if (canceled) return false;
    const found = await run(binary, ['local-engines', filePaths[0]]);
    dir = found[0]?.data;
  } else if (engines.status().sources.includes(source)) dir = source;
  if (!dir) throw Error('Choose an installed BAR game or its data folder.');
  available();
  await run(binary, ['settings', target, dir]);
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
  local('status', () => ({ origin, defaultOrigin, official: bundled.official, error, registered: registered(app), addresses: lan.addresses(),
    version: app.getVersion(), profiles: bundled.profiles, ...details() }));
  local('settings', openSettings);
  local('scope', value => {
    if (value === undefined) return run(binary, ['settings']);
    available();
    if (!['global','mode','off'].includes(value)) throw Error('Invalid settings scope.');
    return run(binary, ['settings', value]);
  });
  local('importSettings', importSettings);
  local('install', provision);
  local('cancel', () => transfer?.abort());
  local('managed', value => {
    available();
    engines.select(value);
    hostCode = '';
    installMessage = '';
    notify();
  });
  local('updates', enabled => updater.enable(enabled));
  local('installOnExit', enabled => updater.setInstallOnExit(enabled));
  local('check', () => updater.check());
  local('upgrade', () => updater.install());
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
    closeLobby();
    return play([host ? 'lan-host' : 'lan-join'], JSON.stringify(invite));
  });
  local('replay', id => {
    const args = replayArgs(id);
    closeLobby();
    return play(args);
  });
  local('connect', connect);
  local('register', () => setupBrowserLinks(true));
  local('library', library);
  local('scan', async () => {
    available();
    await engines.scan();
    hostCode = '';
    notify();
    return {...details(), addresses:lan.addresses()};
  });
  local('play', options => {
    const args = localArgs(options);
    closeLobby(); // Cancel an automatic reconnect when the user chooses offline play.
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
  const fromLobby = event => online && win.contentView.children.includes(online) &&
    event.sender === online.webContents && event.senderFrame === event.sender.mainFrame &&
    isTrustedPage(event.senderFrame.url, origin);
  ipcMain.on('desktop:guide', event => {
    if (fromLobby(event)) openGuide();
  });
  ipcMain.on('desktop:join', (event, uri) => {
    if (fromLobby(event)) void join(uri);
  });
}

function fromArgs(args) {
  return args.find(arg => arg.startsWith('within-reason:'));
}

function setupBrowserLinks(manual = false) {
  return enableBrowserLinks(app, () => run(binary, ['desktop-cleanup']), manual);
}

async function start() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 840, minHeight: 600,
    backgroundColor: '#101721', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { ...prefs, preload: path.join(__dirname, 'preload.cjs') },
  });
  secure(win.webContents);
  win.webContents.on('did-finish-load', () => homeGeneration++);
  updater = createUpdater({app, config: bundled, busy: () => busy || Boolean(transfer), onChange: notify});
  bind();
  app.once('before-quit', () => transfer?.abort());
  win.on('resize', resize);
  win.on('close', closeLobby);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Within Reason', submenu: [
      { label: 'Desktop Home', accelerator: 'Ctrl+Shift+H', click: () => showHome() },
      { role: 'quit' },
    ] },
    { id: 'update', label: 'Update ready', visible: false, click: () => openSettings('desktop') },
    { label: 'Settings', submenu: [
      { label: 'Game settings…', accelerator: 'CmdOrCtrl+,', click: () => openSettings() },
      { label: 'Installation…', click: () => openSettings('engine') },
      { label: 'Desktop preferences…', click: () => openSettings('desktop') },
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
      error = registered(app) ? 'Browser links enabled. Desktop will retry launcher cleanup on restart.' :
        'To enable browser links, choose Use Desktop in Desktop preferences.';
    });
  }
  await engines.scan().catch(() => { error = 'Engine detection failed. Try Rescan.'; });
  await win.loadURL(home);
  updater.start();
  if (returning && !pending) void connect(origin);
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
