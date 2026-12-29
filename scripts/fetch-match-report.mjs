#!/usr/bin/env node
// Diagnostics-only client. Do not load admin secrets or follow redirects.
import { pathToFileURL } from 'node:url';

const modes = ['td', 'rtd', 'moba', 'standard', 'armsrace', 'scav', 'glasswake', 'siege', 'lasttoll'];
const usage = `Use --summary --mode td, --list --mode moba, --tactics <diagnostic reference>, or --inspect <diagnostic reference>. Modes: ${modes.join(', ')}.`;
export async function fetchDiagnostics(args, env = process.env, request = fetch) {
  const [action, key, mode] = args;
  let path;
  if (['--inspect', '--tactics'].includes(action) && args.length === 2 && /^[a-f0-9]{32}$/.test(key)) {
    path = 'matches/' + key + (action === '--tactics' ? '/tactics' : '');
  } else if (['--summary', '--list'].includes(action) && args.length === 3 &&
      key === '--mode' && modes.includes(mode)) {
    path = (action === '--summary' ? 'summary' : 'matches') + '?mode=' + mode;
  } else throw Error(usage);

  const scope = action === '--summary' ? 'WITHIN_REASON_DIAGNOSTICS_TOKEN' : 'WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN';
  const token = env[scope]?.trim();
  if (!token || token.length < 32 || /\s/.test(token)) throw Error('Set ' + scope + '.');
  let url;
  try { url = new URL(env.WITHIN_REASON_URL || 'http://localhost:8453'); }
  catch { throw Error('Invalid diagnostics origin.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw Error('Use an HTTPS origin or local loopback server.');
  }
  try {
    const response = await request(new URL('/api/diagnostics/' + path, url), {
      headers: { Authorization: 'Bearer ' + token }, redirect: 'error',
      credentials: 'omit', signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (JSON.stringify(data).includes(token)) throw Error();
    return data;
  } catch {
    throw Error('Diagnostics unavailable. Check server settings, access and reference expiry.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--help') console.log(usage);
  else {
    try { console.log(JSON.stringify(await fetchDiagnostics(process.argv.slice(2)), null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
