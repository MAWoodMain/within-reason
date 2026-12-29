'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { desktopProducts } = require('../lib/client-compatibility.cjs');
const profiles = require('../../launcher/internal/launch/settings-profiles.json');

test('Desktop only advertises capabilities actually supported by the bundled helper and app', () => {
  const old = { version: '0.4.0', capabilities: ['pier-map'] };
  assert.equal(desktopProducts(old, profiles),
    'WithinReasonDesktop/1 WithinReasonLauncher/0.4.0 WithinReasonFeatures/pier-map');
  const current = { version: '0.5.0', capabilities: [
    'pier-map', 'lasttoll-maps', 'mode-profiles-v2', 'untrusted input', 'a\nheader', 1, 'pier-map',
  ] };
  assert.equal(desktopProducts(current, profiles),
    'WithinReasonDesktop/1 WithinReasonLauncher/0.5.0 WithinReasonFeatures/pier-map WithinReasonFeatures/lasttoll-maps WithinReasonFeatures/mode-profiles-v2');
  assert.doesNotMatch(desktopProducts(current, []), /mode-profiles-v2/);
  assert.equal(desktopProducts(null, profiles), 'WithinReasonDesktop/1 WithinReasonLauncher/unknown');
  assert.equal(desktopProducts({...current, version: 'invalid'}, profiles), desktopProducts(null, profiles));
});
