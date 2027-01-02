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

function joinTargetHost(input) {
  if (typeof input !== 'string' || input.length > 4096 ||
      !/^within-reason:\/\/join\/?\?[^#\s]+$/.test(input)) return '';
  try {
    const server = new URL(input).searchParams.get('server');
    return server ? new URL(originOf(server)).host : '';
  } catch { return ''; }
}

function joinMismatchMessage(input, origin) {
  const targetHost = joinTargetHost(input);
  const currentHost = origin ? new URL(origin).host : '';
  if (targetHost && currentHost && targetHost !== currentHost) {
    return `This game link is for ${targetHost}, but Desktop is currently connected to ${currentHost}. Switch servers on Desktop Home and try again.`;
  }
  if (targetHost && !currentHost) {
    return `This game link is for ${targetHost}, and Desktop has no server selected. Connect to ${targetHost} on Desktop Home first.`;
  }
  return 'Connect to the matching server in Desktop before using this link.';
}

function localArgs(options) {
  const { map, side } = options || {};
  if (!['Armada', 'Cortex'].includes(side) || typeof map !== 'string' ||
      !map.trim() || map.length > 512 || /^-|[\x00-\x1f/\\]/.test(map)) {
    throw new Error('Choose an installed map and faction.');
  }
  const args = ['local-play', '--map', map, '--side', side];
  const { mode = 'standard', allies = 0, enemies = 1 } = options;
  if (!['standard', 'td'].includes(mode) || !Number.isInteger(allies) || allies < 0 || allies > 3 ||
      !Number.isInteger(enemies) || enemies < 1 || enemies > 4) throw Error('Invalid game settings.');
  if (mode === 'td') return [...args, '--mode', 'td'];
  if (allies || enemies !== 1) args.push('--allies', String(allies), '--enemies', String(enemies));
  return args;
}

function replayArgs(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) throw Error('Choose a local replay.');
  return ['local-replay', '--id', id];
}

module.exports = { originOf, isTrustedPage, joinUri, joinTargetHost, joinMismatchMessage, localArgs, replayArgs };
