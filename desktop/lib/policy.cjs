'use strict';

function originOf(input) {
  const invalid = new Error('Enter the HTTPS address of your Within Reason server, without a path.');
  if (typeof input !== 'string' || input.length > 2048 || /[\\\s?#@]/.test(input)) throw invalid;
  let url;
  try { url = new URL(input); } catch { throw invalid; }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!/^https?:\/\/[^/]+\/?$/i.test(input) || url.username || url.password ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))) throw invalid;
  return url.origin;
}

function isTrustedPage(input, origin) {
  try {
    const url = new URL(input);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === origin && !url.username && !url.password;
  } catch { return false; }
}

// Reconstruct a canonical URI instead of forwarding arbitrary protocol arguments to Go.
function joinUri(input, origin) {
  if (!origin || typeof input !== 'string' || input.length > 4096 ||
      !/^within-reason:\/\/join\/?\?[^#\s]+$/.test(input)) return null;
  const params = new URL(input).searchParams;
  const room = params.get('room') || '';
  const token = params.get('token') || '';
  if (params.size !== 3 || params.get('server') !== origin ||
      !/^[a-f0-9]{12}$/.test(room) || !/^[a-f0-9]{48}$/.test(token)) return null;
  return 'within-reason://join?' + new URLSearchParams({ server: origin, room, token });
}

function localArgs(options) {
  const { map, side } = options || {};
  if (!['Armada', 'Cortex'].includes(side) || typeof map !== 'string' ||
      !map.trim() || map.length > 512 || /^-|[\x00-\x1f/\\]/.test(map)) {
    throw new Error('Choose an installed map and faction.');
  }
  return ['local-play', '--map', map, '--side', side];
}

module.exports = { originOf, isTrustedPage, joinUri, localArgs };
