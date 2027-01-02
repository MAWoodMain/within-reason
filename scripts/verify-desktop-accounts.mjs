// Requires the server/web build and a native unpacked desktop build.
// Exercise real sign-up and session restoration without an external mail provider.
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createServerApp } from '../server/dist/src/index.js';

const { _electron } = createRequire(new URL('../desktop/package.json', import.meta.url))('playwright-core');
const repo = fileURLToPath(new URL('../', import.meta.url));
const sandbox = path.join(repo, '.test-sandbox');
mkdirSync(sandbox, { recursive: true });
const root = mkdtempSync(path.join(sandbox, 'desktop-account-'));
const executablePath = path.join(repo, 'desktop/dist', process.platform === 'win32'
  ? 'win-unpacked/Within Reason Desktop.exe'
  : 'linux-unpacked/within-reason-desktop');

let code;
let clock = Date.now();
const server = createServerApp({
  now: () => clock,
  hostSecret: randomUUID(),
  assetCacheDir: root,
  archiveDir: path.join(root, 'archive'),
  metricsDbPath: ':memory:',
  staticDir: path.join(repo, 'web/dist'),
  accounts: {
    file: path.join(root, 'accounts.sqlite'),
    send: async message => { code = message.text.match(/^\d{6}$/m)?.[0]; },
  },
});

let app;
function launch() {
  return _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + path.join(root, 'profile')],
    chromiumSandbox: true,
    env: { ...process.env, WITHIN_REASON_BAR_DIR: root },
  });
}

function lobby(expression) {
  return app.evaluate(({ BrowserWindow }, source) => {
    const view = BrowserWindow.getAllWindows()[0]?.contentView.children[0];
    return view?.webContents.executeJavaScript(source);
  }, expression);
}

async function waitFor(expression) {
  for (let i = 0; i < 150; i++) {
    if (await lobby(expression)) return;
    await delay(100);
  }
  throw Error('Timed out waiting for lobby state: ' + expression);
}

async function submit(value) {
  assert.ok(value, 'Expected a sign-in field value');
  await lobby('document.querySelector("#account-field").value = ' + JSON.stringify(value) +
    '; document.querySelector("form").requestSubmit()');
}

try {
  server.server.listen(0, '127.0.0.1');
  await once(server.server, 'listening');
  app = await launch();
  const home = await app.firstWindow();
  await home.click('#advancedServer summary');
  await home.fill('#origin', 'http://127.0.0.1:' + server.server.address().port);
  await home.click('#connect');
  await waitFor('!!document.querySelector("input[type=email]")');
  await submit('fixture@example.org');
  await waitFor('!!document.querySelector(".account-code")');
  await submit(code);
  await waitFor('!!document.querySelector("input[type=text]#account-field")');
  await submit('DesktopTester');
  const signedIn = 'document.body.innerText.includes("DesktopTester")';
  await waitFor(signedIn);
  await app.close();
  app = await launch();
  await app.firstWindow();
  await waitFor(signedIn);
  const auth = 'fetch("/api/auth/status").then(r => r.json()).then(s => s.authenticated)';
  assert.equal(await lobby(auth), true);
  assert.equal(await lobby('fetch("/api/account/logout", {method:"POST", headers:{"Content-Type":"application/json"}, body:"{}"}).then(r => r.ok)'), true);
  assert.equal(await lobby(auth), false);
  clock += 61_000;
  // Signing out must survive restart without changing the chosen instance.
  await app.close();
  app = await launch();
  const signedOutHome = await app.firstWindow();
  await signedOutHome.waitForSelector('#selectedServer:visible');
  assert.equal(await signedOutHome.textContent('#selectedServer'), 'Connect to selected server');
  assert.equal(await signedOutHome.innerText('#serverHost'), '127.0.0.1:' + server.server.address().port);
  assert.equal(await signedOutHome.isVisible('#restoreServer'), false);
  await waitFor('!!document.querySelector("input[type=email]")');
  await submit('fixture@example.org');
  await waitFor('!!document.querySelector(".account-code")');
  await submit(code);
  await waitFor(signedIn);
  clock += 61_000;
  const openDeletion = 'document.querySelector(".account-details summary").click(); document.querySelector(".account-options .btn-danger").click()';
  await lobby(openDeletion);
  await waitFor('!!document.querySelector(".account-delete[open]")');
  await lobby('document.querySelector(".delete-actions button").click()');
  await waitFor('!document.querySelector(".account-delete")');
  assert.equal(await lobby(auth), true);
  await lobby(openDeletion);
  await lobby('document.querySelector(".delete-actions button:last-child").click()');
  await waitFor('!!document.querySelector(".account-delete form:not([hidden])")');
  await lobby('document.querySelector(".account-delete input").value = ' + JSON.stringify(code) +
    '; document.querySelector(".account-delete .btn-danger").click()');
  await waitFor('!!document.querySelector("input[type=email]")');
  assert.equal(await lobby(auth), false);
  console.log('Desktop sign-up, session restoration, logout, cancellation and deletion passed.');
} finally {
  await app?.close();
  await server.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
