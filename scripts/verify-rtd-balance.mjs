// Prefer the local Lua executable. CI images also support liblua via the
// existing Python bridge used for Lua regression tests.
import { execFileSync } from 'node:child_process';
import { runLuaScript } from '../server/dist/tests/luaFixture.js';

const script = 'scripts/rtd-balance.lua';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && !/^[a-z]+$/.test(args[0]))) {
  throw new Error('Expected a single balance experiment name.');
}
try {
  execFileSync('lua', [script, ...args], { stdio: 'inherit' });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  execFileSync('python3', ['-c', [
    'import ctypes as C, ctypes.util, sys',
    'script = sys.argv[1]',
    ...runLuaScript,
  ].join('\n'), `arg = {"${args[0] ?? 'all'}"}; dofile("${script}")`], { stdio: 'inherit' });
}
