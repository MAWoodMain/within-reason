'use strict';
// Both native builds and the web image must agree on the same filenames.
// The caller's workflow run number stays constant when a job is retried.
const fs = require('node:fs');
const file = require.resolve('../package.json');
const pkg = require(file);
const number = Number(process.env.GITHUB_RUN_NUMBER);
if (!Number.isSafeInteger(number) || number < 1 || number >= 999999999) throw Error('Missing release number');
if (!/-beta\.\d+$/.test(pkg.version)) throw Error('Expected a beta release base');
pkg.version = pkg.version.replace(/-beta\.\d+$/, '-beta.' + (number + 1));
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
console.log(pkg.version);
