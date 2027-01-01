import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { fetchCampaignReview } from './live.mjs';

const ref = 'abcd'.repeat(8);
const token = 'deadbeef'.repeat(8);
const config = { WITHIN_REASON_URL: 'https://play.example.com', WITHIN_REASON_CAMPAIGN_REVIEW_TOKEN: token };
const marker = { 'Content-Type': 'application/octet-stream', 'X-WR-Replay': 'censored-campaign-v1' };
const base = '/api/diagnostics/campaign';

function destination(t) {
  const sandbox = resolve(import.meta.dirname, '../../.test-sandbox');
  mkdirSync(sandbox, { recursive: true });
  const root = mkdtempSync(join(sandbox, 'live-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, 'review.sdfz');
}

function demo(extra = '') {
  const header = Buffer.alloc(352);
  header.write('spring demofile');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(352, 20);
  return gzipSync(Buffer.concat([header, Buffer.from(extra)]));
}

test('CLI uses only the authenticated campaign endpoints and saves a private replay once', async t => {
  const data = demo();
  const paths = [];
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.headers.authorization !== 'Bearer ' + token || req.headers.cookie) {
      return res.writeHead(403).end();
    }
    paths.push(req.url);
    if (req.url === base + '/' + ref + '/replay') return res.writeHead(200, marker).end(data);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(req.url === base ? { matches: [{ ref }] } : { mission: 2 }));
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const env = { ...config, WITHIN_REASON_URL: 'http://127.0.0.1:' + server.address().port };
  const cli = async (...args) => {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [join(import.meta.dirname, 'live.mjs'), ...args], { env });
    assert.equal(stderr, '');
    return JSON.parse(stdout);
  };
  const path = destination(t);
  assert.deepEqual(await cli('--list'), { matches: [{ ref }] });
  assert.deepEqual(await cli('--review', ref), { mission: 2 });
  assert.deepEqual(await cli('--orders', ref), { mission: 2 });
  assert.deepEqual(await cli('--replay', ref, path), { bytes: data.length });
  assert.deepEqual(paths, [base, base + '/' + ref, base + '/' + ref + '/orders', base + '/' + ref + '/replay']);
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(readFileSync(path), data);
  await assert.rejects(cli('--replay', ref, path), error =>
    error.code === 1 && !error.stdout && !error.stderr.includes(token) && !error.stderr.includes(path));
  assert.deepEqual(readFileSync(path), data);
});

test('rejects malformed arguments, unsafe origins and absent credentials before fetching', async () => {
  let calls = 0;
  const request = () => { calls++; };
  for (const args of [[], ['--list', ref], ['--review', ref.toUpperCase()], ['--review', ref + '/../admin'],
    ['--replay', ref], ['--replay', ref, 'out.log'], ['--tactics', ref], ['--review', ref, 'extra']]) {
    await assert.rejects(fetchCampaignReview(args, config, request), /Use --list/);
  }
  for (const url of [undefined, 'http://play.example.com', 'ftp://localhost', 'https://user@example.com',
    'https://play.example.com/?token=1', 'https://play.example.com/#fragment', 'https://play.example.com/admin']) {
    await assert.rejects(fetchCampaignReview(['--list'], { ...config, WITHIN_REASON_URL: url }, request));
  }
  for (const value of [undefined, 'short', token + ' bad', token.toUpperCase(), 'a'.repeat(32)]) {
    await assert.rejects(fetchCampaignReview(['--list'], { ...config, WITHIN_REASON_CAMPAIGN_REVIEW_TOKEN: value }, request));
  }
  assert.equal(calls, 0);
});

test('does not expose reflected tokens, redirects, response text or network errors', async () => {
  const hidden = /^Campaign diagnostics unavailable\./;
  for (const response of [
    Response.json({ ref: token }), new Response('{"key":"' + token.replace('d', '\\u0064') + '"}', {
      headers: { 'Content-Type': 'application/json' },
    }),
    new Response('private', { status: 403 }),
    Response.redirect('https://other.example.com'),
    new Response('private', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    await assert.rejects(fetchCampaignReview(['--list'], config, async () => response),
      error => hidden.test(error.message) && !error.message.includes('private') && !error.message.includes(token));
  }
  let options;
  await assert.rejects(fetchCampaignReview(['--review', ref], config, async (url, opts) => {
    options = opts;
    throw Error(url + token);
  }), error => hidden.test(error.message) && !error.message.includes(token));
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.method, 'GET');
});

test('requires a censored binary marker, a valid gzip demo and bounded bytes before writing', async t => {
  const path = destination(t);
  for (const response of [
    new Response(demo(), { headers: { 'Content-Type': 'application/octet-stream' } }),
    new Response(demo(), { headers: { ...marker, 'X-WR-Replay': 'wrong-version' } }),
    new Response(demo(), { headers: { ...marker, 'Content-Type': 'text/plain' } }),
    new Response(demo(), { status: 206, headers: marker }),
    new Response(demo(token), { headers: marker }),
    new Response(gzipSync(Buffer.alloc(352)), { headers: marker }),
    new Response(demo().subarray(0, -1), { headers: marker }),
    new Response(demo(), { headers: { ...marker, 'Content-Length': '16777217' } }),
    new Response(Buffer.alloc(16777217), { headers: marker }),
  ]) {
    await assert.rejects(fetchCampaignReview(['--replay', ref, path], config, async () => response), /unavailable/);
    assert.ok(!existsSync(path));
  }
});

test('lists only explicitly selected modes', async () => {
  for (const mode of ['standard','td','rtd','moba','scav','glasswake','siege','armsrace','lasttoll']) {
    await fetchCampaignReview(['--list', mode], config, async url => {
      assert.equal(url.pathname + url.search, base + '?mode=' + mode);
      return Response.json({matches: []});
    });
  }
  await assert.rejects(fetchCampaignReview(['--list','td&mode=standard'], config), /Use --list/);
});
