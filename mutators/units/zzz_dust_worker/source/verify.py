"""Offline Lua 5.1 contract tests. Requires lupa in addition to build dependencies."""

from build import rows, units, infantry, vehicle, lib
import json, wave, struct
from sites import stinger, storm
from lupa.lua51 import LuaRuntime


def walk(b):
    yield b
    for c in b.children:
        yield from walk(c)


def widget_test(folders, numbered=False):
    lua = LuaRuntime()
    lua.execute("""
 CMD={MOVE=10,ATTACK=20,STOP=0}
 UnitDefNames={}
 Spring={}
 widgetHandler={}
 selected={}
 plays={}
 now=0
 spectator=false
 function Spring.GetTimer() return now end
 function Spring.DiffTimers(a,b) return a-b end
 function Spring.GetSpectatingState() return spectator end
 function Spring.GetMyPlayerID() return 0 end
 function Spring.GetMyTeamID() return 1 end
 function Spring.GetUnitTeam(u) return u>100 and 2 or 1 end
 function Spring.GetUnitDefID(u) return u%100 end
 function Spring.GetSelectedUnits() return selected end
 function Spring.IsUnitSelected(u) return selected[1]==u end
 function Spring.PlaySoundFile(path,gain,channel)
   assert(channel=='ui' and gain>0)
   table.insert(plays,path)
 end
 function widgetHandler:RemoveWidget(w) w.removed=true end
 """)
    for i, f in enumerate(folders, 1):
        definition = lua.execute((f / "units" / (f.name + ".lua")).read_text())[f.name]
        assert definition.customparams.dustvoice == f.name
        lua.execute(
            'UnitDefNames["%s"]={id=%d,customParams={dustvoice="%s"}}'
            % (f.name, i, f.name)
        )
    if numbered:
        lua.globals().VFS = lua.table_from({
            "FileExists": lambda path: any((folder / path).is_file() for folder in folders)
        })
    active = 0
    for f in folders:
        lua.execute("widget={}")
        lua.execute((f / "luaui/widgets" / (f.name + "_voice.lua")).read_text())
        lua.execute(
            "widget:Initialize(); if not widget.removed then listener=widget end"
        )
        active += not lua.globals().widget.removed
    assert active == 1
    for i, f in enumerate(folders, 1):
        lua.execute("""
  local i=%d
  now=now+2
  plays={}
  selected={i,1}
  spectator=true
  listener:SelectionChanged(selected)
  spectator=false
  listener:SelectionChanged({i+100})
  assert(#plays==0)
  listener:SelectionChanged(selected)
  listener:SelectionChanged(selected)
  assert(#plays==1)
  now=now+2
  assert(listener:CommandNotify(CMD.MOVE,nil,{internal=true})==false)
  listener:UnitCommand(i,i,1,CMD.ATTACK,nil,nil,1,-1,true)
  listener:UnitCommand(i,i,1,CMD.ATTACK,nil,nil,2,2,false)
  assert(#plays==1)
  assert(listener:CommandNotify(CMD.MOVE)==false)
  listener:UnitCommand(i,i,1,CMD.MOVE,nil,nil,1,0,true)
  assert(#plays==2)
  now=now+2
  listener:UnitCommand(i,i,1,CMD.MOVE,nil,nil,1,0,true)
  now=now+2
  listener:SelectionChanged({i})
  assert(#plays==3)
  """ % i)
        plays = lua.globals().plays
        if numbered:
            for j, event in enumerate(("select_1", "ok_1", "ok_2"), 1):
                assert plays[j] == f"sounds/{f.name}_{event}.ogg", (f.name, plays[j])
            continue
        assert plays[3] == plays[2]
        for j, event in enumerate(["select", "ok"], 1):
            file = lua.globals().plays[j]
            assert file == "sounds/" + f.name + "_" + event + ".wav"
            with wave.open(str(f / file)) as audio:
                assert (
                    audio.getnchannels() == 1
                    and audio.getframerate() == 22050
                    and audio.getsampwidth() == 2
                )
                samples = audio.readframes(audio.getnframes())
                assert max(abs(x[0]) for x in struct.iter_unpack("<h", samples)) > 5000


class Rig:
    def __init__(self, k):
        self.b = lib.PieceMesh("base")
        (
            (infantry if k < 6 else vehicle)(k, self.b)
            if k < 14
            else (stinger if k == 14 else storm)(self.b)
        )
        names = [q.name for q in walk(self.b)]
        assert len(names) == len(set(names))
        folder = units / ("zzz_dust_" + rows[k][0].lower().replace(" ", "_"))
        model = folder / "objects3d" / (folder.name + ".s3o")
        lib.validate_s3o(model)
        data = model.read_bytes()
        assert all(n.encode() + b"\0" in data for n in names)
        self.vm = LuaRuntime()
        self.g = self.vm.globals()
        self.g.names = self.vm.table_from({name: True for name in names})
        self.vm.execute("""
  x_axis,y_axis,z_axis=1,2,3
  unitID=1
  SFX={FALL=1,SMOKE=2,FIRE=4,SHATTER=8}
  COB={INBUILDSTANCE=1}
  Spring={UnitScript={SetUnitValue=function(_,v) stance=v end},
      GetUnitVelocity=function() return 0,0,2,2 end}
  script={}
  time=0
  jobs={}
  hidden={}
  actions={}
  function piece(n) assert(names[n],n) return n end
  function Hide(p) hidden[p]=true end
  function Show(p) hidden[p]=nil end
  function Explode(p,s) assert(names[p]) end
  function WaitForTurn() end
  function SetSignalMask(m) if current then current.mask=m end end
  function Signal(m) for _,v in ipairs(jobs) do if v.mask==m then v.dead=true end end end
  function Sleep(t) coroutine.yield(t) end
  function resume(v,...)
    local parent=current
    current=v
    local ok,delay=coroutine.resume(v.co,...)
    assert(ok,delay)
    current=parent
    v.dead=coroutine.status(v.co)=='dead'
    v.wake=time+(delay or 0)
  end
  function StartThread(f,...)
    local v={co=coroutine.create(f)}
    table.insert(jobs,v)
    resume(v,...)
  end
  function advance(dt)
    time=time+dt
    for _,v in ipairs(jobs) do if not v.dead and v.wake<=time then resume(v) end end
  end
  for _,kind in ipairs({'Turn','Move','Spin','StopSpin'}) do
    _G[kind]=function(p,axis,target,rate)
      assert(names[p] and axis and target)
      table.insert(actions,{kind,p,axis,target,rate})
    end
  end
  """)
        self.vm.execute((folder / "scripts" / (folder.name + ".lua")).read_text())
        self.s = self.g.script
        self.s.Create()


def verify():
    folders = sorted(units.glob("zzz_dust_*"))
    assert len(folders) == len(rows)
    for folder in folders:
        definition = LuaRuntime().execute((folder / "units" / (folder.name + ".lua")).read_text())
        assert definition[folder.name] is not None
    folders = [f for f in folders if (f / "luaui").exists()]
    for f in folders:
        widget_test([f])
    widget_test(folders)
    widget_test(folders[1::2])
    widget_test(folders, numbered=True)
    for name, default in (("stinger_site", "both"), ("scud_storm", "t2")):
        manifest = json.loads((units / ("zzz_dust_" + name) / "unit.json").read_text())
        tier = next(o for o in manifest["options"] if o["key"] == "constructor_tier")
        assert tier["default"] == default
        for key, prefix in (("t1", "c"), ("t2", "ac")):
            expected = {side + prefix + kind for side in ("arm", "cor", "leg")
                        for kind in ("k", "v", "a")}
            assert set(manifest["builders"][key]) == expected | {"zzz_dust_worker"}
    print(
        "PASS: solo, mixed and full pack voice dispatch, spectator, team, cooldown, Ogg, WAV and constructor checks"
    )
    for k, row in enumerate(rows):
        rig = Rig(k)
        g, s = rig.g, rig.s
        if k >= 14:
            assert s.AimWeapon1(0.12, 0.36)
            ports = set()
            for i in range(row[6]):
                ports.add(s.QueryWeapon1())
                s.Shot1()
                g.advance(400)
            assert len(ports) == row[6]
            if k == 15:
                assert len(list(g.hidden.keys())) == 9
                g.advance(75000)
                assert len(list(g.hidden.keys())) == 9
                g.advance(45000)
                assert not list(g.hidden.keys())
            print(row[0], len(ports), "muzzles")
            continue
        s.StartMoving()
        for _ in range(40):
            g.advance(20)
        assert len(g.actions) > 4
        s.StopMoving()
        if k == 0:
            s.StartBuilding(0.35, 0)
            g.advance(500)
            assert g.stance == 1 and s.QueryNanoPiece() == "flare"
            s.StopBuilding()
            assert g.stance == 0
        if row[4]:
            assert s.AimWeapon1(0.5, 0.13)
            assert s.AimFromWeapon1() == "turret"
            ports = set()
            for _ in range(row[6]):
                ports.add(s.QueryWeapon1())
                s.Shot1()
                g.advance(80)
            assert len(ports) == {7: 4, 10: 6}.get(k, 1)
            if k in (10, 11):
                assert len(list(g.hidden.keys())) == row[6]
                g.advance(14000)
                assert not list(g.hidden.keys())
        assert s.Killed() == (0 if k in (4, 12) else 1)
        print(
            row[0],
            len(list(walk(rig.b))),
            "pieces",
            sum(len(p.indices) // 3 for p in walk(rig.b)),
            "triangles",
        )


if __name__ == "__main__":
    verify()
