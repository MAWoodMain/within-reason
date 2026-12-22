'use strict';
// Keep private keys out of argv, environment variables and the published build.
const fs = require('node:fs');
const { createHash, createPrivateKey, createPublicKey, sign } = require('node:crypto');
const { https, MAX_INSTALLER, FORMAT, releaseVersion } = require('../lib/update.cjs');

async function artifact(filename, endpoint) {
  const file = fs.statSync(filename);
  if (!file.isFile() || !file.size || file.size > MAX_INSTALLER) throw Error('Invalid installer size');
  const digest = createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) digest.update(chunk);
  return { size: file.size, sha256: digest.digest('hex'), url: https(endpoint) };
}

async function main([version, exe, exeUrl, image, imageUrl, ...extra]) {
  const key = createPrivateKey(fs.readFileSync(0));
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519 signing key');
  if (version === '--public-key') {
    console.log(createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64'));
    return;
  }
  releaseVersion(version);
  if (extra.length || !exe?.endsWith('.exe') || !image?.endsWith('.AppImage')) throw Error('Expected Windows and Linux installers');
  const payload = Buffer.from(JSON.stringify({
    version, format: FORMAT, expires: Date.now() + 90 * 86400000,
    files: {
      'win32-x64': await artifact(exe, exeUrl),
      'linux-x64': await artifact(image, imageUrl),
    },
  }));
  console.log(JSON.stringify({
    payload: payload.toString('base64'),
    signature: sign(null, payload, key).toString('base64'),
  }));
}

main(process.argv.slice(2)).catch(() => {
  console.error('Unable to sign. Check the private key on stdin, release version, artifacts and HTTPS addresses.');
  process.exitCode = 1;
});
