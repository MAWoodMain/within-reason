'use strict';
const os = require('node:os');
const { isIPv4 } = require('node:net');
const { randomBytes } = require('node:crypto');

function privateAddress(address) {
  return typeof address === 'string' && isIPv4(address) &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address);
}

function addresses(netInterfaces = os.networkInterfaces()) {
  const seen = new Set();
  const result = [];
  for (const [interfaceName, entries] of Object.entries(netInterfaces || {})) {
    for (const item of entries || []) {
      if (item && !item.internal && privateAddress(item.address) && !seen.has(item.address)) {
        seen.add(item.address);
        result.push({ interfaceName, address: item.address });
      }
    }
  }
  return result;
}

function invite({address, map, side}, catalog, interfaces = addresses()) {
  const allowed = interfaces.map(item => typeof item === 'string' ? item : item?.address);
  if (!allowed.includes(address) || !privateAddress(address) || !catalog.maps.includes(map) ||
      !['Cortex','Armada'].includes(side)) throw Error('Select your LAN address, faction and an installed map.');
  const data = { address, map, side, password: randomBytes(16).toString('hex'),
    game: catalog.game, engine: catalog.engine };
  return 'WR1-' + Buffer.from(JSON.stringify(data)).toString('base64url');
}

function safeField(value, maxLen) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLen && !/[\x00-\x1f\x7f]/.test(value);
}

function parseInvite(code, catalog) {
  const invalid = Error('Paste a complete Within Reason LAN invite.');
  if (typeof code !== 'string' || !/^WR1-[a-zA-Z0-9_-]{1,4096}$/.test(code)) throw invalid;
  let data;
  try { data = JSON.parse(Buffer.from(code.slice(4), 'base64url').toString('utf8')); }
  catch { throw invalid; }
  if (!data || !privateAddress(data.address) || typeof data.password !== 'string' ||
      !/^[a-f0-9]{32}$/.test(data.password) || !['Cortex','Armada'].includes(data.side) ||
      !safeField(data.engine, 128) || !safeField(data.game, 256) || !safeField(data.map, 512)) throw invalid;
  const mismatches = [];
  if (data.engine !== catalog.engine) {
    mismatches.push(`engine mismatch (host uses ${data.engine}, you have ${catalog.engine})`);
  }
  if (data.game !== catalog.game) {
    mismatches.push(`game version mismatch (host uses ${data.game}, you have ${catalog.game})`);
  }
  if (!catalog.maps.includes(data.map)) {
    mismatches.push(`missing map "${data.map}"`);
  }
  if (mismatches.length) {
    throw Error('Cannot join LAN duel: ' + mismatches.join('; ') + '.');
  }
  const {address, map, side, password, game, engine} = data;
  return {address, map, side, password, game, engine};
}
module.exports = {addresses, invite, parseInvite};
