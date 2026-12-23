'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

for (const platform of ['linux', 'win32']) {
  test(platform + ' migrates browser links once, only after OS confirmation', async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-protocol-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    let allowed = false, active = false, removed = 0;
    const app = {
      isPackaged: false, getPath: () => home,
      isDefaultProtocolClient: () => active,
      setAsDefaultProtocolClient: () => { active = allowed; },
    };
    const child = {
      execFileSync(command, args) {
        assert.equal(command, 'xdg-mime');
        if (args[0] === 'default') active = allowed;
        return active ? 'within-reason-desktop-handler.desktop' : '';
      },
    };
    // Only the temporary profile uses host paths. The simulated executable
    // must follow the target platform's syntax even on a Windows runner.
    const execPath = platform === 'linux' ? '/opt/Within Reason/Desktop' : 'C:\\Within Reason\\Desktop.exe';
    const context = {
      module: {}, process: { platform, env: { XDG_DATA_HOME: home }, execPath },
      require: name => name === 'node:child_process' ? child : require(name),
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../lib/protocol.cjs'), 'utf8'), context);
    const enable = manual => context.module.exports.enableBrowserLinks(app, async () => {
      assert.equal(active, true);
      removed++;
    }, manual);
    await enable();
    app.isPackaged = true;
    await assert.rejects(enable(), /default apps/);
    assert.equal(removed, 0);
    allowed = true;
    await enable();
    assert.equal(removed, 1);
    active = false;
    await enable();
    assert.equal(active, false);
    assert.equal(removed, 1);
    await enable(true);
    assert.equal(removed, 2);
  });
}
