import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { strategyLibrary } from './strategy-library.mjs';

const origin = 'https://play.example.com';
const agent = 'a'.repeat(40);
const operator = 'b'.repeat(40);

async function fixture(t, name, body) {
  await mkdir('.test-sandbox', { recursive: true });
  const dir = await mkdtemp('.test-sandbox/strategy-test-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(dir + '/' + name, body);
  return dir + '/' + name;
}

const env = {
  WITHIN_REASON_URL: origin,
  WITHIN_REASON_STRATEGY_TOKEN: agent,
  WITHIN_REASON_REPLAY_IMPORT_TOKEN: operator,
};

test('public strategy searches encode filters and never send credentials', async () => {
  const result = await strategyLibrary(['games', '--map', 'A & B', '--q', 'bot', '--strategy', 'auto-flea',
    '--limit', '20', '--offset', '10'], env, async (url, options) => {
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/api/strategy-library/games');
    assert.deepEqual(Object.fromEntries(url.searchParams),
      { map: 'A & B', q: 'bot', strategy: 'auto-flea', limit: '20', offset: '10' });
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    return Response.json({ items: [], total: 10 });
  });
  assert.equal(result.total, 10);
});

test('machine evidence, creates and revision checks use only the strategy scope', async t => {
  for (const revision of [null, 2]) {
    const entry = { name: 'Early expansion', description: 'Observed', tags: [], steps: ['Build'],
      evidence: [{ gameId: 'game-1', seat: 0 }], ...(revision ? { id: 'test', revision } : {}) };
    const file = await fixture(t, 'entry.json', JSON.stringify(entry));
    await strategyLibrary(['save', file], env, async (url, options) => {
      assert.equal(url.pathname, '/api/strategy-library/strategies');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer ' + agent);
      assert.deepEqual(JSON.parse(options.body), entry);
      return Response.json(entry);
    });
  }
  await strategyLibrary(['analysis', 'game-1'], env, async (url, options) => {
    assert.equal(url.pathname, '/api/strategy-library/analyses/game-1');
    assert.equal(options.headers.Authorization, 'Bearer ' + agent);
    return Response.json({ id: 'game-1' });
  });
});

test('trusted operators stream PADL, including compressed files, without the agent credential', async t => {
  for (const gzip of [false, true]) {
    const data = Buffer.from('{"kind":"MATCH"}\n');
    const bytes = gzip ? gzipSync(data) : data;
    const file = await fixture(t, gzip ? 'input.jsonl.gz' : 'input.jsonl', bytes);
    await strategyLibrary(['import', file], env, async (url, options) => {
      assert.equal(url.pathname, '/api/strategy-library/import');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer ' + operator);
      assert.equal(options.headers['Content-Type'], 'application/x-ndjson');
      assert.equal(options.headers['Content-Encoding'], gzip ? 'gzip' : undefined);
      const chunks = [];
      for await (const chunk of options.body) chunks.push(chunk);
      assert.deepEqual(Buffer.concat(chunks), bytes);
      return Response.json({ imported: 1 });
    });
  }
});

test('export streams JSONL and rejects interrupted or unsafe rows', async () => {
  const run = async text => {
    let output = '';
    await strategyLibrary(['export', '--map', 'Ravaged'], env, async (url, options) => {
      assert.equal(url.pathname, '/api/strategy-library/export');
      assert.equal(url.searchParams.get('map'), 'Ravaged');
      assert.equal(options.headers.Authorization, 'Bearer ' + agent);
      const stream = new ReadableStream({
        start(controller) {
          const bytes = Buffer.from(text);
          controller.enqueue(bytes.subarray(0, 2));
          controller.enqueue(bytes.subarray(2));
          controller.close();
        },
      });
      return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } });
    }, { write(line) { output += line; return true; } });
    return output;
  };
  const rows = '{"id":"g1"}\n{"id":"g2"}\n';
  assert.equal(await run(rows), rows);
  await assert.rejects(run(rows + '{"id":'), /failed/);
  await assert.rejects(run(JSON.stringify({ echoed: agent }) + '\n'), /failed/);
});

test('invalid scope, unsafe origins and bad CLI input cannot trigger requests', async () => {
  let calls = 0;
  const request = async () => { calls++; };
  for (const args of [['import', 'x.jsonl'], ['save', 'x.json'], ['analysis', 'game'], ['export']]) {
    const partial = { ...env };
    delete partial[args[0] === 'import' ? 'WITHIN_REASON_REPLAY_IMPORT_TOKEN' : 'WITHIN_REASON_STRATEGY_TOKEN'];
    await assert.rejects(strategyLibrary(args, partial, request), /Set WITHIN_REASON_/);
  }
  for (const url of ['http://example.org', 'https://example.org/path', 'https://user@example.org', 'https://example.org?key=x']) {
    await assert.rejects(strategyLibrary(['analysis', 'game'], { ...env, WITHIN_REASON_URL: url }, request), /HTTPS/);
  }
  for (const args of [['game', '..'], ['games', '--q'], ['export', '--limit', '2'], ['strategies', '--limit', '101'],
    ['games', '--map', 'A', '--map', 'B'], ['import', 'replay.sdfz'], ['maps', '--token']]) {
    await assert.rejects(strategyLibrary(args, env, request), /Use node/);
  }
  assert.equal(calls, 0);
});

test('errors and credential echoes are never printed', async () => {
  for (const response of [new Response(agent, { status: 403 }), Response.json({ reflected: agent }),
    Response.redirect('https://example.org')]) {
    await assert.rejects(strategyLibrary(['analysis', 'test'], env, async () => response),
      error => error.message.includes('failed') && !error.message.includes(agent));
  }
});
