'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { windowsVersion, prepareTemplates } = require('../scripts/windows-package.cjs');

test('Windows product and file versions retain the exact beta number', () => {
  assert.equal(windowsVersion('0.2.0-beta.102'), '0.2.0.102');
  assert.equal(windowsVersion('1.2.3'), '1.2.3.0');
  assert.throws(() => windowsVersion('1.2.3-beta.65536'));
  assert.throws(() => windowsVersion('0.2.0-preview.1'));
});

test('both NSIS scripts use native shortcut handling without modifying the installed builder', t => {
  const original = require('app-builder-lib/out/targets/nsis/nsisUtil').nsisTemplatesDir;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-nsis-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  prepareTemplates(original, dir);
  const read = (base, name) => fs.readFileSync(path.join(base, name), 'utf8');
  for (const name of ['include/installer.nsh', 'uninstaller.nsh']) {
    assert.match(read(original, name), /WinShell::/);
    assert.doesNotMatch(read(dir, name), /WinShell::/);
  }
  assert.match(read(dir, 'include/installer.nsh'), /CreateShortCut/);
  assert.match(read(dir, 'uninstaller.nsh'), /Delete "\$oldStartMenuLink"/);
});
