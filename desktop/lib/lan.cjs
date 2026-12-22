'use strict';
const os = require('node:os');
const { isIPv4 } = require('node:net');
const { randomBytes } = require('node:crypto');

function privateAddress(address) {
  return typeof address === 'string' && isIPv4(address) &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address);
}

function addresses() {
  return [...new Set(Object.values(os.networkInterfaces()).flat()
    .filter(item => item && !item.internal && privateAddress(item.address))
    .map(item => item.address))];
}

function invite({address, map, side}, catalog, interfaces = addresses()) {
  if (!interfaces.includes(address) || !privateAddress(address) || !catalog.maps.includes(map) ||
      !['Cortex','Armada'].includes(side)) throw Error('Select your LAN address, faction and an installed map.');
  const data = { address, map, side, password: randomBytes(16).toString('hex'),
    game: catalog.game, engine: catalog.engine };
  return 'WR1-' + Buffer.from(JSON.stringify(data)).toString('base64url');
}

function parseInvite(code, catalog) {
  const invalid = Error('Paste a complete Within Reason LAN invite.');
  if (typeof code !== 'string' || !/^WR1-[a-zA-Z0-9_-]{1,4096}$/.test(code)) throw invalid;
  let data;
  try { data = JSON.parse(Buffer.from(code.slice(4), 'base64url').toString('utf8')); }
  catch { throw invalid; }
  if (!data || !privateAddress(data.address) || typeof data.password !== 'string' ||
      !/^[a-f0-9]{32}$/.test(data.password) || !['Cortex','Armada'].includes(data.side)) throw invalid;
  if (data.game !== catalog.game || data.engine !== catalog.engine || !catalog.maps.includes(data.map)) {
    throw Error('You need the same engine, game version and map as the host.');
  }
  const {address, map, side, password, game, engine} = data;
  return {address, map, side, password, game, engine};
}
module.exports = {addresses, invite, parseInvite};
