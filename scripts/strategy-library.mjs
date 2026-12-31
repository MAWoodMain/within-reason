#!/usr/bin/env node
// Machine client for public replay evidence. It has no access to local match archives.
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';

function serverOrigin(env) {
  let url;
  try { url = new URL(env.WITHIN_REASON_URL || 'http://localhost:8453'); }
  catch { throw Error('Invalid strategy library origin.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw Error('Use an HTTPS origin or local loopback server.');
  }
  return url;
}

function filters(args, allowed) {
  const query = new URLSearchParams();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    const value = args[i + 1];
    if (!args[i].startsWith('--') || !allowed.includes(key) || query.has(key) ||
        !value?.trim() || value.startsWith('--')) throw Error(usage);
    if (['offset', 'limit'].includes(key) && (!/^\d+$/.test(value) || !Number.isSafeInteger(+value) ||
        (key === 'limit' && (+value < 1 || +value > 100)))) throw Error(usage);
    query.set(key, value);
  }
  return query;
}

async function strategyFile(file) {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 1024 * 1024) throw Error();
    const value = JSON.parse(await readFile(file, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
    return JSON.stringify(value);
  } catch {
    throw Error('Supply a readable strategy JSON object of at most 1 MiB.');
  }
}

const usage = `Use node scripts/strategy-library.mjs COMMAND

  maps                     List maps and strategy counts
  games [filters]          Search public game summaries
  game ID                  View one summary
  strategies [filters]     Search the strategy library
  strategy ID              View steps and evidence
  analysis ID              Read detailed replay evidence
  save FILE.json           Add a strategy or supply id and revision to update
  export [filters]         Stream matching analyses as private JSONL to stdout
  import FILE.jsonl[.gz]   Upload trusted public PADL evidence

Filters include --map NAME, --strategy ID, --q TEXT and, except for export,
--limit 1-100 and --offset N. Use an HTTPS origin or loopback in WITHIN_REASON_URL.
Analysis, save and export use WITHIN_REASON_STRATEGY_TOKEN.
Only the import operator needs WITHIN_REASON_REPLAY_IMPORT_TOKEN.`;

function endpoint([action, ...args], env) {
  const url = new URL('/api/strategy-library/', serverOrigin(env));
  const [value] = args;
  if (action === 'maps' && !args.length) {
    url.pathname += 'maps';
  } else if (['games', 'strategies', 'export'].includes(action)) {
    const allowed = ['map', 'strategy', 'q'];
    if (action !== 'export') allowed.push('limit', 'offset');
    url.pathname += action;
    url.search = filters(args, allowed).toString();
  } else if (args.length === 1 && ['game', 'strategy', 'analysis'].includes(action) &&
      /^[\w-][\w.:-]{0,127}$/.test(value)) {
    const group = { game: 'games', strategy: 'strategies', analysis: 'analyses' }[action];
    url.pathname += group + '/' + value;
  } else if (args.length === 1 && action === 'import' && /\.jsonl(\.gz)?$/i.test(value)) {
    url.pathname += 'import';
  } else if (args.length === 1 && action === 'save' && /\.json$/i.test(value)) {
    url.pathname += 'strategies';
  } else {
    throw Error(usage);
  }
  return url;
}

function credential(action, env) {
  const name = action === 'import' ? 'WITHIN_REASON_REPLAY_IMPORT_TOKEN' :
    ['analysis', 'save', 'export'].includes(action) ? 'WITHIN_REASON_STRATEGY_TOKEN' : null;
  if (!name) return null;
  const token = env[name]?.trim();
  if (!token || token.length < 32 || /[^!-~]/.test(token)) throw Error('Set ' + name + '.');
  return token;
}

function safeJSON(value, token) {
  const json = JSON.stringify(value);
  if (token && json.includes(token)) throw Error();
  return json;
}

// Preserve backpressure and propagate mid-export connection errors. Consumers
// must check exit status before promoting the output to a tuning snapshot.
async function exportRows(response, token, output) {
  let pending = '';
  for await (const text of response.body.pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))) {
    const lines = (pending + text).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const json = safeJSON(JSON.parse(line), token);
      if (!output.write(json + '\n')) await once(output, 'drain');
    }
  }
  if (pending.trim()) throw Error();
}

export async function strategyLibrary(args, env = process.env, request = fetch, output = process.stdout) {
  const [action, file] = args;
  const url = endpoint(args, env);
  const token = credential(action, env);
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  const options = {
    headers, redirect: 'error', credentials: 'omit',
    signal: AbortSignal.timeout(['export', 'import'].includes(action) ? 300000 : 30000),
  };
  if (action === 'save') {
    options.method = 'POST';
    headers['Content-Type'] = 'application/json';
    options.body = await strategyFile(file);
  }
  if (action === 'import') {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || !info.size) throw Error('Supply a nonempty PADL file.');
    options.method = 'POST';
    headers['Content-Type'] = 'application/x-ndjson';
    if (/\.gz$/i.test(file)) headers['Content-Encoding'] = 'gzip';
    options.duplex = 'half';
    options.body = createReadStream(file);
  }
  let status;
  try {
    const response = await request(url, options);
    status = response.status;
    const expected = action === 'export' ? 'application/x-ndjson' : 'application/json';
    if (!response.ok || response.redirected || response.headers.get('content-type')?.split(';')[0] !== expected) {
      await response.body?.cancel();
      throw Error();
    }
    if (action === 'export') {
      await exportRows(response, token, output);
      return;
    }
    const result = await response.json();
    safeJSON(result, token);
    return result;
  } catch {
    const code = Number.isInteger(status) ? ' (HTTP ' + status + ')' : '';
    throw Error('Strategy library request failed' + code + '. Check access, input and server availability.');
  } finally {
    if (action === 'import') options.body.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--help') console.log(usage);
  else {
    try {
      const result = await strategyLibrary(process.argv.slice(2));
      if (result !== undefined) console.log(JSON.stringify(result));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
