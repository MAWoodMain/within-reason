import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Python bridge for running fixture code with the installed Lua library.
export const runLuaScript = [
  'libname = ctypes.util.find_library("lua5.4") or ctypes.util.find_library("lua5.3") or ctypes.util.find_library("lua")',
  'assert libname, "liblua not found"',
  'lua = C.CDLL(libname)',
  'lua.luaL_newstate.restype = C.c_void_p',
  'lua.luaL_openlibs.argtypes = [C.c_void_p]',
  'lua.luaL_loadstring.argtypes = [C.c_void_p, C.c_char_p]',
  'lua.lua_pcallk.argtypes = [C.c_void_p, C.c_int, C.c_int, C.c_int, C.c_ssize_t, C.c_void_p]',
  'lua.lua_tolstring.argtypes = [C.c_void_p, C.c_int, C.POINTER(C.c_size_t)]',
  'lua.lua_tolstring.restype = C.c_char_p',
  'lua.lua_close.argtypes = [C.c_void_p]',
  'st = lua.luaL_newstate()',
  'lua.luaL_openlibs(st)',
  'rc = lua.luaL_loadstring(st, script.encode()) or lua.lua_pcallk(st, 0, 0, 0, 0, None)',
  'err = lua.lua_tolstring(st, -1, None).decode() if rc else ""',
  'lua.lua_close(st)',
  'assert rc == 0, err',
];

export function runLuaFixture(script: string): void {
  execFileSync('python3', ['-c', [
    'import ctypes as C, ctypes.util, sys',
    'script = sys.stdin.read()',
    ...runLuaScript,
  ].join('\n')], { cwd: path.resolve(import.meta.dirname, '../..'), input: script });
}
