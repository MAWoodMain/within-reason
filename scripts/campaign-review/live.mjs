#!/usr/bin/node
// Standalone mode-scoped diagnostics reader. The installer supplies just the
// configured origin and this scope's key. No admin, summary or detail fallback.
import { open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const usage = 'Use --list [MODE], --review REF, --orders REF or --replay REF DEST.sdfz.';
const unavailable = 'Campaign diagnostics unavailable. Check access and reference expiry.';
const limit = 16 * 1024 * 1024;

function endpoint(args) {
  const [action, ref, dest] = args;
  const base = '/api/diagnostics/campaign';
  if (action === '--list' && args.length === 1) return base;
  if (action === '--list' && args.length === 2 && /^(standard|td|moba|rtd|scav|glasswake|siege|armsrace|lasttoll)$/.test(ref)) {
    return base + '?mode=' + ref;
  }
  if (/^[a-f0-9]{32}$/.test(ref)) {
    if (action === '--review' && args.length === 2) return base + '/' + ref;
    if (action === '--orders' && args.length === 2) return base + '/' + ref + '/orders';
    if (action === '--replay' && args.length === 3 && dest.endsWith('.sdfz')) return base + '/' + ref + '/replay';
  }
  throw Error(usage);
}

async function readBounded(response, replay) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const length = response.headers.get('content-length');
  if (response.status !== 200 || response.redirected ||
      type !== (replay ? 'application/octet-stream' : 'application/json') ||
      (replay && response.headers.get('x-wr-replay') !== 'censored-campaign-v1') ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))) {
    await response.body?.cancel();
    throw Error();
  }
  // Fetch may decompress HTTP content. Enforce the cap on actual bytes even
  // when a proxy removes or understates Content-Length.
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > limit) throw Error();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

export async function fetchCampaignReview(args, env = process.env, request = fetch) {
  const path = endpoint(args);
  const replay = args[0] === '--replay';
  const token = env.WITHIN_REASON_CAMPAIGN_REVIEW_TOKEN;
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Set the campaign review credential.');
  let origin;
  try { origin = new URL(env.WITHIN_REASON_URL); }
  catch { throw Error('Invalid campaign diagnostics origin.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if ((origin.protocol !== 'https:' && !(local && origin.protocol === 'http:')) ||
      origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/') {
    throw Error('Use an HTTPS origin or local loopback server.');
  }
  let data;
  let reason = unavailable;
  try {
    const response = await request(new URL(path, origin), {
      method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + token, 'Accept-Encoding': 'identity' },
    });
    if (response.status === 422) {
      const phase = response.headers.get('x-wr-replay-check');
      const check = /^(?:empty|compression|version|layout|header|script|statistics|stream|privacy|size|packet-\d{1,3})$/.test(phase) ? ' (' + phase + ')' : '';
      reason = 'Campaign diagnostics unavailable. Unsupported recording' + check + '.';
    }
    if (response.status === 413) reason = 'Campaign diagnostics unavailable. Recording exceeds size limit.';
    if (response.status === 429) reason = 'Campaign diagnostics unavailable. Retry after the active conversion.';
    if (response.status === 200) reason = 'Campaign diagnostics unavailable. Response validation failed.';
    data = await readBounded(response, replay);
    if (data.includes(token)) throw Error();
    if (!replay) {
      const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
      if (!doc || typeof doc !== 'object' || JSON.stringify(doc).includes(token)) throw Error();
      return doc;
    }
    // Validate the gzip checksum and Recoil header in memory before creating
    // any file. The server is responsible for censoring the recording.
    const header = gunzipSync(data, { maxOutputLength: 64 * 1024 * 1024 });
    if (header.length < 352 || header.subarray(0, 16).toString('latin1') !== 'spring demofile\0' ||
        header.readInt32LE(16) !== 5 || header.readInt32LE(20) !== 352 || header.includes(token)) throw Error();
  } catch {
    // Network, parser and server errors may include private response text.
    throw Error(reason);
  }
  try {
    const file = await open(args[2], 'wx', 0o600);
    try { await file.writeFile(data); } finally { await file.close(); }
    return { bytes: data.length };
  } catch {
    throw Error('Cannot save censored replay. Choose a new writable .sdfz destination.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--help') console.log(usage);
  else {
    try { console.log(JSON.stringify(await fetchCampaignReview(process.argv.slice(2)))); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
