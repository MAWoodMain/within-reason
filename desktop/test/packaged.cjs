// Exercise the built native app with a private profile and a loopback lobby.
// No real account, protocol registration or game process is needed.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { once } = require('node:events');
const { execFileSync } = require('node:child_process');

const windows = process.platform === 'win32';
const folder = path.resolve(__dirname, '../../.test-sandbox');
const unpacked = path.resolve(__dirname, '../dist', windows ? 'win-unpacked' : 'linux-unpacked');
const executablePath = path.join(unpacked, windows ? 'Within Reason Desktop.exe' : 'within-reason-desktop');
const launcher = path.join(unpacked, 'resources/launcher', 'within-reason-launcher' + (windows ? '.exe' : ''));

async function smoke() {
  assert.match(execFileSync(launcher, ['version'], {encoding:'utf8'}), /within-reason-launcher/);
  fs.mkdirSync(folder, {recursive:true});
  const profile = fs.mkdtempSync(path.join(folder, 'desktop-'));
  fs.writeFileSync(path.join(profile, 'auto-update'),'disabled');
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Set-Cookie', 'fixture=active; Max-Age=300; HttpOnly');
    res.end('<title>Lobby</title><b>Sign in</b>');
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
    assert.equal(await page.isVisible('#origin'), false);
    const defaults = await page.evaluate(() => window.desktop.status().then(
      ({defaultOrigin,official}) => ({configured:!!defaultOrigin,official})));
    assert.equal(await page.isVisible('#selectedServer'), defaults.configured);
    if (defaults.configured) {
      assert.equal(await page.innerText('#selectedServer'), defaults.official ? 'Use official server' : 'Use default server');
    }
    await page.click('#advancedServer summary');
    await page.fill('#origin', 'http://bad.example');
    await page.click('#connect');
    await page.waitForSelector('#notice:not([hidden])');
    await page.fill('#origin', origin);
    await page.click('#connect');
    await page.waitForFunction(() => document.querySelector('#connect').disabled === false);
    const state = await app.evaluate(async ({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children[0];
      return view.webContents.executeJavaScript(
        '[document.title, typeof window.desktop, typeof window.require, navigator.userAgent.includes("WithinReasonDesktop/1"), document.cookie]'
      );
    });
    assert.deepEqual(state, ['Lobby', 'undefined', 'undefined', true, '']);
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
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[0].click());
    await page.waitForFunction(value => document.querySelector('#serverHost').textContent === value, new URL(origin).host);
    assert.equal(await page.innerText('#selectedServer'), 'Connect to selected server');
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
    assert.equal(await offline.innerText('#selectedServer'), 'Connect to selected server');
    assert.equal(await offline.innerText('#serverHost'), new URL(origin).host);
    assert.equal(await offline.isVisible('#origin'), false);
    assert.match(await offline.innerText('#notice'), /play offline/);
    console.log('Packaged launcher, local controls, isolated lobby and offline recovery passed.');
  } finally {
    server.close();
    if (app) await app.close();
    fs.rmSync(profile, {recursive:true, force:true, maxRetries:3});
  }
}
smoke().catch(error => { console.error(error); process.exitCode = 1; });
