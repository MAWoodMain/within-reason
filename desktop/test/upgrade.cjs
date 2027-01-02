'use strict';
// Two disposable Linux packages, a loopback TLS server and an ephemeral
// signing key. Never use production secrets or the installed application.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { generateKeyPairSync, createHash } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function testUpgrade() {
  assert.equal(process.platform, 'linux');
  const sandbox = path.resolve(__dirname, '../../.test-sandbox');
  fs.mkdirSync(sandbox, { recursive: true });
  // Chromium appends a scoped directory and SingletonSocket to TMPDIR. Leave
  // room for both under Linux's 108-byte socket path limit in nested worktrees.
  const root = fs.mkdtempSync(path.join(sandbox, 'up-'));
  const cert = path.join(root, 'cert.pem');
  const tlsKey = path.join(root, 'key.pem');
  const profile = path.join(root, 'profile');
  fs.mkdirSync(profile);
  execFileSync('openssl', ['req', '-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-out',cert,'-keyout',tlsKey],
    { stdio: 'ignore' });
  const requests = [];
  let manifest, candidate, client;
  const server = https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(tlsKey) }, (req,res) => {
    requests.push(req.url);
    if (req.url === '/desktop/update.json') res.end(manifest);
    else if (req.url === '/linux') fs.createReadStream(candidate).pipe(res);
    else { res.statusCode = 404; res.end(); }
  });
  const config = path.resolve('server.json');
  const previous = fs.existsSync(config) ? fs.readFileSync(config) : null;
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin = 'https://127.0.0.1:' + server.address().port;
    const privateKey = generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'});
    const sign = (...args) => execFileSync(process.execPath, ['scripts/update-sign.cjs', ...args],
      {input:privateKey, encoding:'utf8'}).trim();
    execFileSync(process.execPath, ['prepare.cjs'], {stdio:'inherit',env:{
      ...process.env, DESKTOP_UPDATE_KEY:sign('--public-key'), DESKTOP_DEFAULT_ORIGIN:origin,
      DESKTOP_RELEASE:'true', DESKTOP_UPDATE_URL:'',
    }});
    function build(version) {
      execFileSync('node_modules/.bin/electron-builder', ['--linux','AppImage','--x64','--publish','never',
        '-c.directories.output=' + root, '-c.extraMetadata.version=' + version], {stdio:'inherit'});
      return path.join(root,'Within-Reason-' + version + '-linux-x86_64.AppImage');
    }
    const image = build('0.2.0-beta.2');
    candidate = build('0.2.0-beta.3');
    const exe = path.join(root,'mock.exe');
    fs.writeFileSync(exe,'fixture');
    manifest = sign('0.2.0-beta.3',exe,origin+'/win',candidate,origin+'/linux');
    const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const before = digest(image);
    async function open() {
      client = await _electron.launch({executablePath:image, chromiumSandbox:true, timeout:30000,
        args:['--skip-browser-registration', '--user-data-dir='+profile], env:{...process.env, HOME:root, TMPDIR:root,
          APPIMAGE_EXTRACT_AND_RUN:'1', NODE_EXTRA_CA_CERTS:cert, WITHIN_REASON_BAR_DIR:root}});
      const home = await client.firstWindow();
      await home.waitForSelector('#selectedServer:visible');
      assert.equal(await home.textContent('#selectedServer'), 'Use official server');
      assert.equal(await home.isVisible('#origin'), false);
      const opened = client.waitForEvent('window',{timeout:10000});
      await home.click('#settings');
      const child = await opened;
      await child.click('[data-page=desktop]');
      await child.waitForFunction(() => /ready|up to date|unavailable|could not/i.test(
        document.querySelector('#updateMessage').textContent.replace('Ready to check','Waiting')));
      return child;
    }
    let settings = await open();
    assert.match(await settings.innerText('#updateMessage'),/beta.3 is ready/);
    assert.equal(await client.evaluate(({Menu}) => Menu.getApplicationMenu().getMenuItemById('update').visible),true);
    assert.equal(digest(image),before);
    const exit = client.waitForEvent('close',{timeout:30000});
    assert.equal(await settings.isChecked('#onExit'), true);
    await client.evaluate(({ app }) => { setImmediate(() => app.quit()); });
    await exit;
    client = null;
    assert.equal(digest(image),digest(candidate));
    const backup = fs.readdirSync(root).find(n => n.startsWith(path.basename(image)+'.previous-'));
    assert.equal(digest(path.join(root,backup)),before);
    settings = await open();
    assert.match(await settings.innerText('#installed'),/beta.3/);
    assert.match(await settings.innerText('#updateMessage'),/up to date/);
    assert.deepEqual(requests,['/desktop/update.json','/linux','/desktop/update.json']);
    console.log('Signed AppImage automatic download, upgrade on normal exit, backup and restart passed.');
  } finally {
    if (client) await client.close();
    server.close();
    if (previous) fs.writeFileSync(config, previous);
    else fs.rmSync(config, {force:true});
    fs.rmSync(root, {recursive:true,force:true});
  }
}
testUpgrade().catch(error => { console.error(error); process.exitCode=1; });
