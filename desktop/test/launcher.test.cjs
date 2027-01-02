'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

// Stub only the process boundary, so these checks also run before packaging.
function withChildProcess(childProcess) {
  const module = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../lib/launcher.cjs'), 'utf8'), {
    require: id => id === 'node:child_process' ? childProcess : require(id),
    module, process,
  });
  return module.exports.run;
}

test('the version query has a time and output limit, returning only public metadata', async () => {
  const execFile = (binary, args, options, done) => {
    assert.equal(binary, 'launcher');
    assert.deepEqual(Array.from(args), ['client-info']);
    assert.equal(options.timeout, 5000);
    assert.equal(options.maxBuffer, 4096);
    done(null, '{"version":"0.5.0","capabilities":["pier-map"],"extra":"private"}\n');
  };
  const result = await withChildProcess({ execFile })('launcher', ['client-info']);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { version:'0.5.0', capabilities:['pier-map'] });
});

test('older, broken or malformed helpers cannot return private output', async () => {
  for (const response of [new Error('private'), 'private', '{}',
    '{"version":"0.5.0","capabilities":["bad id"]}',
    '{"version":"0.5.0\\r\\nprivate","capabilities":[]}']) {
    const run = withChildProcess({
      execFile: (_, args, options, done) => response instanceof Error ? done(response) : done(null, response),
    });
    await assert.rejects(run('launcher', ['client-info']), /^Error: Cannot read the bundled launcher version\.$/);
  }
});

test('only a pre-launch join update signal gives Desktop upgrade instructions', async () => {
  for (const [command, code, started, update] of [
    ['join', 42, false, true], ['join', 1, false, false],
    ['join', 42, true, false], ['local-play', 42, false, false],
  ]) {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
    const run = withChildProcess({ spawn: () => child });
    const result = run('launcher', [command]);
    child.stdout.write('private launcher output\n');
    if (started) child.stdout.write('WR_STARTED\n');
    child.emit('close', code);
    await assert.rejects(result, error => {
      assert.equal(error.message.includes('Settings → Updates & Desktop → Check now'), update);
      assert.equal(error.message.includes('regular web browser'), update);
      assert.equal(error.message.includes('private'), false);
      return true;
    });
  }
});
