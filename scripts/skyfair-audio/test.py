#!/usr/bin/env python3
"""Check exported assets and run the mocked widget test through the system Lua library."""
import ctypes as C
import ctypes.util
from pathlib import Path
import os
import struct
import wave

ROOT = Path(__file__).resolve().parents[2]
os.chdir(ROOT)
common = ROOT / "mutators/tower-defense/sounds/skyfair"
towers = ["springneedle", "spoolspinner", "confettimortar", "rivetpress", "kitereel", "lanternhouse"]
files = [*common.glob("*.wav"), *(
    ROOT / f"mutators/units/zzz_skyfair_{name}/sounds/skyfair/{name}.wav" for name in towers
)]
assert len(files) == 23
hashes = set()
import hashlib
for path in files:
    with wave.open(str(path)) as f:
        assert (f.getnchannels(), f.getsampwidth(), f.getframerate()) == (1, 2, 44100), path
        assert .1 <= f.getnframes()/44100 <= 3, path
        data = f.readframes(f.getnframes())
        samples = struct.unpack("<" + "h"*(len(data)//2), data)
        assert 1000 < max(map(abs, samples)) < 32767, path
        hashes.add(hashlib.sha256(data).digest())
assert len(hashes) == len(files), "Duplicate cue data"

class Info(C.Structure):
    _fields_ = [("frames", C.c_int64), ("samplerate", C.c_int), ("channels", C.c_int),
                ("format", C.c_int), ("sections", C.c_int), ("seekable", C.c_int)]
snd = C.CDLL(ctypes.util.find_library("sndfile"))
snd.sf_open.argtypes = [C.c_char_p, C.c_int, C.POINTER(Info)]
snd.sf_open.restype = C.c_void_p
snd.sf_close.argtypes = [C.c_void_p]
info = Info()
handle = snd.sf_open(str(common / "waterfront.ogg").encode(), 0x10, C.byref(info))
assert handle, "Cannot decode ambience"
assert (info.channels, info.samplerate, info.frames) == (2, 44100, 18*44100)
assert info.format & 0x0FFF0000 == 0x200000
snd.sf_close(handle)

libname = ctypes.util.find_library("lua5.4") or ctypes.util.find_library("lua5.3") or ctypes.util.find_library("lua")
if not libname:
    raise RuntimeError("A system Lua 5.3/5.4 library is required for the widget test")
lua = C.CDLL(libname)
lua.luaL_newstate.restype = C.c_void_p
lua.luaL_openlibs.argtypes = [C.c_void_p]
lua.luaL_loadfilex.argtypes = [C.c_void_p, C.c_char_p, C.c_char_p]
lua.lua_pcallk.argtypes = [C.c_void_p, C.c_int, C.c_int, C.c_int, C.c_ssize_t, C.c_void_p]
lua.lua_tolstring.argtypes = [C.c_void_p, C.c_int, C.POINTER(C.c_size_t)]
lua.lua_tolstring.restype = C.c_char_p
lua.lua_close.argtypes = [C.c_void_p]
state = lua.luaL_newstate()
try:
    lua.luaL_openlibs(state)
    status = lua.luaL_loadfilex(state, b"scripts/skyfair-audio/test_widget.lua", None)
    if not status:
        status = lua.lua_pcallk(state, 0, 0, 0, 0, None)
    if status:
        raise RuntimeError(lua.lua_tolstring(state, -1, None).decode())
finally:
    lua.lua_close(state)
print("Skyfair audio assets passed")
