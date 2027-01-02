// Exercise the built native app with a private profile and a loopback lobby.
// No real account, protocol registration or game process is needed.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { once } = require('node:events');
const { execFileSync } = require('node:child_process');
const { desktopProducts } = require('../lib/client-compatibility.cjs');

const windows = process.platform === 'win32';
const folder = path.resolve(__dirname, '../../.test-sandbox');
const unpacked = path.resolve(__dirname, '../dist', windows ? 'win-unpacked' : 'linux-unpacked');
const executablePath = path.join(unpacked, windows ? 'Within Reason Desktop.exe' : 'within-reason-desktop');
const launcher = path.join(unpacked, 'resources/launcher', 'within-reason-launcher' + (windows ? '.exe' : ''));

// The online lobby is a WebContentsView. Send genuine input to its renderer.
async function clickGuide(app, lobbyID, selector) {
  await app.evaluate(async ({ webContents }, { lobbyID, selector }) => {
    const lobby = webContents.fromId(lobbyID);
    lobby.focus();
    const { x, y } = await lobby.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`
    );
    for (const type of ['mouseDown', 'mouseUp']) {
      lobby.sendInputEvent({ type, x: Math.round(x) + 4, y: Math.round(y) + 4, button: 'left', clickCount: 1 });
    }
  }, { lobbyID, selector });
}

async function smoke() {
  assert.match(execFileSync(launcher, ['version'], {encoding:'utf8'}), /within-reason-launcher/);
  const info = JSON.parse(execFileSync(launcher, ['client-info'], {encoding:'utf8'}));
  const products = desktopProducts(info, require('../../launcher/internal/launch/settings-profiles.json'));
  assert.ok(products.includes('WithinReasonFeatures/mode-profiles-v2'));
  for (const {desktopCapability} of require('../../launcher/internal/launch/map-capabilities.json')) {
    assert.ok(products.includes('WithinReasonFeatures/' + desktopCapability));
  }
  fs.mkdirSync(folder, {recursive:true});
  const profile = fs.mkdtempSync(path.join(folder, 'desktop-'));
  fs.writeFileSync(path.join(profile, 'auto-update'),'disabled');
  let lobbyUA;
  const server = http.createServer((req, res) => {
    if (req.url === '/') lobbyUA = req.headers['user-agent'];
    res.setHeader('Content-Type', 'text/html');
    if (req.url === '/?popout=guide') {
      return res.end(req.headers.cookie?.includes('fixture=active') ? '<b>Signed-in guide</b>' : 'No session');
    }
    res.setHeader('Set-Cookie', 'fixture=active; Max-Age=300; HttpOnly');
    res.end(`<title>Lobby</title><b>Sign in</b>
      <a class="guide-link" href="/#guide" target="_blank"><strong>Field guide</strong></a>
      <a class="room-guide-link" href="/#guide" target="_blank">Field guide ↗</a>`);
  }).listen(0, '127.0.0.1');
  let app;
  try {
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    app = await _electron.launch({
      executablePath, args:['--skip-browser-registration', '--user-data-dir=' + profile], chromiumSandbox:true,
      env:{...process.env, HOME:profile, LOCALAPPDATA:profile, WITHIN_REASON_BAR_DIR:profile}
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    await page.waitForFunction(() => !document.querySelector('#refresh').disabled &&
      !document.querySelector('#library').textContent.includes('Looking'));
    const defaults = await page.evaluate(() => window.desktop.status().then(
      ({defaultOrigin,official}) => ({configured:!!defaultOrigin,official})));
    assert.equal(await page.isVisible('#origin'), !defaults.configured);
    assert.equal(await page.isVisible('#selectedServer'), defaults.configured);
    if (defaults.configured) {
      assert.equal(await page.textContent('#selectedServer'), defaults.official ? 'Use official server' : 'Use default server');
      await page.click('#advancedServer summary');
    }
    await page.fill('#origin', 'http://bad.example');
    await page.click('#connect');
    await page.waitForSelector('#notice:not([hidden])');
    await page.fill('#origin', origin);
    await page.click('#connect');
    await page.waitForFunction(() => document.querySelector('#connect').disabled === false);
    const state = await app.evaluate(async ({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children[0];
      return view.webContents.executeJavaScript(
        '[document.title, typeof window.desktop, typeof window.require, navigator.userAgent, document.cookie]'
      );
    });
    assert.ok(lobbyUA.endsWith(' ' + products));
    assert.deepEqual(state, ['Lobby', 'undefined', 'undefined', lobbyUA, '']);
    const opened = app.waitForEvent('window', {timeout:8000});
    const lobbyID = await app.evaluate(({ BrowserWindow, Menu }) => {
      const id = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.id;
      Menu.getApplicationMenu().items.find(item => item.label === 'Settings').submenu.items[0].click();
      return id;
    });
    const settings = await opened;
    await settings.waitForSelector('#scope:enabled', {timeout:8000});
    await settings.close();
    assert.equal(await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.id), lobbyID);
    const guideOpened = app.waitForEvent('window', {timeout:8000});
    await clickGuide(app, lobbyID, '.guide-link strong');
    const guide = await guideOpened;
    await guide.waitForURL(origin + '/?popout=guide#guide', {timeout:8000});
    assert.equal(await guide.innerText('body'), 'Signed-in guide');
    assert.deepEqual(await guide.evaluate(() => [typeof window.desktop, typeof window.require]), ['undefined', 'undefined']);
    const nativeGuide = await app.browserWindow(guide);
    assert.equal(await nativeGuide.evaluate(win => win.getParentWindow() === null && win.isResizable()), true);

    // Starting a match minimizes only the main window. Reopening from the room
    // should bring the existing guide back with its current selection intact.
    const main = await app.browserWindow(page);
    await main.evaluate(win => win.minimize());
    assert.equal(await nativeGuide.evaluate(win => win.isVisible() && !win.isMinimized()), true);
    await guide.evaluate(() => history.replaceState(null, '', '#guide/armadvsol'));
    await main.evaluate(win => win.restore());
    await nativeGuide.evaluate(win => win.hide());
    await clickGuide(app, lobbyID, '.room-guide-link');
    await guide.waitForFunction(() => !document.hidden, null, {timeout:8000, polling:50});
    assert.equal(await nativeGuide.evaluate(win => win.isVisible()), true);
    assert.equal(guide.url(), origin + '/?popout=guide#guide/armadvsol');
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 2);
    // Switching to Desktop Home keeps the Field guide open.
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[0].click());
    await page.waitForFunction(value => document.querySelector('#serverHost').textContent === value, new URL(origin).host);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 2);
    assert.equal(await page.textContent('#selectedServer'), 'Connect to selected server');
    assert.equal(await page.isVisible('#origin'), false);
    assert.equal(await page.isVisible('#restoreServer'), false);
    await page.click('#advancedServer summary');
    assert.equal(await page.isVisible('#restoreServer'), defaults.configured);
    assert.equal(await page.inputValue('#origin'), origin);
    // An unsaved edit must not redirect the primary button.
    await page.fill('#origin', 'https://unused.example');
    await page.click('#advancedServer summary');
    await page.click('#selectedServer');
    await page.waitForFunction(() => !document.querySelector('#selectedServer').disabled);
    assert.equal(await app.evaluate(({ BrowserWindow }) =>
      new URL(BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.getURL()).origin), origin);
    await app.close();
    app = null;
    await new Promise(resolve => server.close(resolve));
    // Remembering an unreachable server must never block local play.
    app = await _electron.launch({
      executablePath, args:['--skip-browser-registration', '--user-data-dir=' + profile], chromiumSandbox:true,
      env:{...process.env, HOME:profile, LOCALAPPDATA:profile, WITHIN_REASON_BAR_DIR:profile}
    });
    const offline = await app.firstWindow();
    await offline.waitForSelector('#notice:not([hidden])');
    assert.equal(await offline.textContent('#selectedServer'), 'Connect to selected server');
    assert.equal(await offline.innerText('#serverHost'), new URL(origin).host);
    assert.equal(await offline.isVisible('#origin'), false);
    assert.match(await offline.innerText('#notice'), /play offline/);
    console.log('Packaged launcher, local controls, isolated lobby, Field guide and offline recovery passed.');
  } finally {
    server.close();
    if (app) await app.close();
    fs.rmSync(profile, {recursive:true, force:true, maxRetries:3});
  }
}
smoke().catch(error => { console.error(error); process.exitCode = 1; });
