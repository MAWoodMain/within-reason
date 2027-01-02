// Use inert fixtures, never run a game or alter the user's detected installations.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const sandbox = path.resolve(__dirname, '../../.test-sandbox');
const win = process.platform === 'win32';
const executablePath = path.resolve(__dirname, '../dist',
  win ? 'win-unpacked/Within Reason Desktop.exe' : 'linux-unpacked/within-reason-desktop');

function fixture(base, relative, text = '') {
  const file = path.join(base, relative);
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, text);
}

async function check() {
  fs.mkdirSync(sandbox, {recursive:true});
  const root = fs.mkdtempSync(path.join(sandbox, 'desktop-engines-'));
  const profile = path.join(root, 'profile');
  const managed = path.join(profile, 'managed/build-a');
  const existing = path.join(root, 'Existing BAR/data');
  const env = {...process.env, HOME:root, LOCALAPPDATA:root, WITHIN_REASON_BAR_DIR: existing};
  fixture(profile, 'auto-update','disabled');
  fixture(profile, 'managed/active', 'build-a');
  for (const [base, version] of [[existing,'2026.01.01'], [managed,'2026.09.03']]) {
    const engine = path.join(base, 'engine/recoil_' + version);
    fixture(engine, win ? 'spring.exe' : 'spring');
    fixture(engine,'AI/Skirmish/BARb/stable/AIInfo.lua');
    fixture(engine,'AI/Skirmish/NullAI/0.1/AIInfo.lua');
    fixture(base,'within-reason-library.json',JSON.stringify({
      game:'Beyond All Reason test',maps:['Altair Crossing','Full Metal Plate 1.7']
    }));
    fixture(base,'demos/Example.sdfz','test');
  }
  fixture(existing,'uikeys.txt','BAR fixture');
  let app;
  async function settings(page, button) {
    const opened = app.waitForEvent('window', {timeout:8000});
    await page.click(button);
    const child = await opened;
    child.setDefaultTimeout(8000);
    await child.waitForSelector('#scope:enabled', {state:'attached'});
    return child;
  }
  async function open() {
    app = await _electron.launch({executablePath, args:['--skip-browser-registration', '--user-data-dir=' + profile], env, chromiumSandbox:true});
    const page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    await page.waitForSelector('#play:enabled');
    return page;
  }
  try {
    let page = await open();
    assert.match(await page.innerText('#library'), /2026.01.01/);
    assert.ok(await page.isVisible('#recommend'));
    let child = await settings(page, '#engineSetup');
    await child.waitForSelector('#engine:visible');
    assert.match(await child.innerText('#source'), /Existing BAR/);
    await child.click('#switch');
    await child.click('[data-page=game]');
    await child.selectOption('#scope','mode');
    await child.waitForSelector('#target:visible');
    assert.deepEqual(await child.locator('#target option').allTextContents(),
      require('../../launcher/internal/launch/settings-profiles.json').map(profile => profile.label));
    await child.selectOption('#target','td');
    await child.click('#import');
    await child.waitForSelector('#confirmDialog[open]');
    await child.click('#confirmOk');
    await child.waitForFunction(() => document.querySelector('#saved').textContent.includes('Copied'));
    const dir = path.join(root,win ? 'within-reason' : '.within-reason','settings');
    const profileData = JSON.parse(fs.readFileSync(path.join(dir,'td.json')));
    assert.equal(Buffer.from(profileData['uikeys.txt'],'base64').toString(),'BAR fixture');
    assert.equal(fs.readFileSync(path.join(existing,'uikeys.txt'),'utf8'),'BAR fixture');
    await child.close();
    await page.waitForSelector('#refresh:enabled');
    await page.click('button[data-page=playPage]');
    await page.waitForFunction(() => document.querySelector('#library').innerText.includes('2026.09.03'));
    assert.ok(await page.isHidden('#recommend'));
    await page.selectOption('#mode', 'td');
    assert.equal(await page.inputValue('#map'), 'Full Metal Plate 1.7');
    assert.ok(await page.isEnabled('#play'));
    await page.click('button[data-page=replayPage]');
    assert.match(await page.innerText('#replays'), /Example.sdfz/);
    await page.fill('#filter','nomatch');
    assert.match(await page.innerText('#replays'), /No matching/);
    await app.close();
    page = await open();
    assert.match(await page.innerText('#library'), /2026.09.03/);
    child = await settings(page, '#settings');
    assert.equal(await child.inputValue('#scope'),'mode');
    await child.click('[data-page=engine]');
    await child.click('#useExisting');
    await child.close();
    await page.waitForFunction(() => document.querySelector('#library').textContent.includes('2026.01.01'));
    console.log('Existing engine detection, separate engine selection, restart, TD and replay filtering passed.');
  } finally {
    if (app) await app.close();
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
