"""Generate the Lua unit scripts for the Skyfair piece hierarchies."""

from roster import Tower, key


RANK = """local function ShowRank()
  local previousRank
  while true do
    local rank = Spring.GetUnitRulesParam(unitID, "td_rank") or 0
    if rank ~= previousRank then
      if rank >= 3 then Show(rankband) else Hide(rankband) end
      if rank >= 6 then Show(rankflag) else Hide(rankflag) end
      if rank >= 10 then Show(rankcrest) else Hide(rankcrest) end
      previousRank = rank
    end
    Sleep(240)
  end
end

"""

AIM = """function script.AimFromWeapon1()
  return pitch
end

function script.QueryWeapon1()
  return muzzle
end

local function RestoreAim()
  Signal(2)
  SetSignalMask(2)
  Sleep(1700)
  Turn(pitch, x_axis, IDLE_PITCH, 1.8)
end

function script.AimWeapon1(heading, elevation)
  Signal(1)
  SetSignalMask(1)
  Turn(yaw, y_axis, heading, 6.2)
  Turn(pitch, x_axis, -elevation, 5.1)
  WaitForTurn(yaw, y_axis)
  WaitForTurn(pitch, x_axis)
  StartThread(RestoreAim)
  return true
end

function script.FireWeapon1()
  Spring.SetUnitRulesParam(unitID, "td_skyfair_fire", Spring.GetGameFrame(), { public = true })
  StartThread(FireMotion)
end

"""

IDLE_PITCH = {
    "springneedle": -0.31, "spoolspinner": -0.14, "confettimortar": -0.84,
    "rivetpress": -0.22, "kitereel": -0.51,
}

RECOIL = {
    "springneedle": """  Move(spring, y_axis, -1.5, 32)
  Move(recoil, z_axis, -3.5, 82)
  Sleep(66)
  Move(spring, y_axis, 0, 18)
  Move(recoil, z_axis, 0, 26)
""",
    "spoolspinner": """  Spin(rotor, y_axis, 22, 42)
  Move(recoil, z_axis, -1.6, 32)
  Sleep(105)
  Move(recoil, z_axis, 0, 18)
  Sleep(300)
  Spin(rotor, y_axis, 1.9, 8)
""",
    "confettimortar": """  Move(recoil, z_axis, -4.95, 45)
  Sleep(125)
  Move(recoil, z_axis, 0, 10)
""",
    "rivetpress": """  Move(recoil, z_axis, -5.2, 75)
  Sleep(82)
  Move(recoil, z_axis, 1.3, 46)
  Sleep(84)
  Move(recoil, z_axis, 0, 9)
""",
    "kitereel": """  Spin(reel, x_axis, -20, 38)
  Move(recoil, z_axis, -4.4, 52)
  Sleep(100)
  Move(recoil, z_axis, 0, 17)
  Sleep(260)
  StopSpin(reel, x_axis, 18)
""",
}


def pieces(root):
    collected = [root.name]
    for child in root.children:
        collected.extend(pieces(child))
    return collected


def tower_script(unit, root):
    names = pieces(root)
    result = []
    for name in ("yaw", "pitch", "recoil", "muzzle", "rotor", "reel",
                 "spring", "lens", "rankband", "rankflag", "rankcrest"):
        if name in names:
            result.append(f'local {name} = piece("{name}")\n')
    result.append("\n")
    ident = key(unit)
    if unit.damage:
        result.append(f"local IDLE_PITCH = {IDLE_PITCH[ident]}\n\n")
        result.append("local function FireMotion()\n  Signal(4)\n  SetSignalMask(4)\n"
                      + RECOIL[ident] + "end\n\n")
        result.append(RANK)
        result.append(AIM)
    result.append("function script.Create()\n")
    if unit.damage:
        result.append("  Hide(rankband)\n  Hide(rankflag)\n  Hide(rankcrest)\n"
                      "  StartThread(ShowRank)\n  Turn(pitch, x_axis, IDLE_PITCH)\n")
        if ident == "spoolspinner":
            result.append("  Spin(rotor, y_axis, 1.9, 12)\n")
    else:
        result.append("  Spin(lens, y_axis, 0.72, 1.4)\n")
    result.append("end\n\nfunction script.Killed()\n  return 0\nend\n")
    return "".join(result)


FLOAT_ACTIONS = {
    "concertina": '    Move(bellows, z_axis, 1.8 * wave, 16)\n',
    "carousel": '',
    "whistler": '''
    Turn(leftfin, z_axis, -wave * 0.18, 3.8)
    Turn(rightfin, z_axis, wave * 0.18, 3.8)
''',
    "clamp": '''
    Turn(leftclaw, y_axis, wave * 0.35, 2.9)
    Turn(rightclaw, y_axis, -wave * 0.35, 2.9)
''',
    "mistbell": '''
    Turn(bell, x_axis, wave * 0.14, 2.6)
    Turn(clapper, x_axis, -wave * 0.28, 3)
''',
    "skimmer": '''
    Turn(leftfin, z_axis, wave * 0.14, 3)
    Turn(rightfin, z_axis, -wave * 0.14, 3)
    Turn(tail, x_axis, -wave * 0.27, 3)
''',
    "manta": '''
    Turn(leftfin, z_axis, wave * 0.23, 3)
    Turn(rightfin, z_axis, -wave * 0.23, 3)
    Turn(tail, x_axis, -wave * 0.29, 3)
''',
    "drummajor": '''
    Turn(drum, z_axis, wave * 0.065, 1.9)
    Turn(leftmallet, x_axis, -0.31 + wave * 0.48, 6)
    Turn(rightmallet, x_axis, -0.31 - wave * 0.48, 6)
''',
    "grandwhale": '''
    Turn(leftfin, z_axis, wave * 0.17, 2.8)
    Turn(rightfin, z_axis, -wave * 0.17, 2.8)
    Turn(tail, y_axis, wave * 0.2, 2.5)
    Turn(pennants, y_axis, -wave * 0.12, 2.3)
''',
}

WHEEL_RADII = {
    "pip": 2.3, "twinpod": 3.45, "concertina": 4.35, "carousel": 5.7,
    "button": 3.1, "whistler": 2.65, "clamp": 4.8, "mistbell": 3.5,
    "drummajor": 6.45, "grandwhale": 7.5,
}


def float_script(unit, root):
    names = pieces(root)
    ident = key(unit)
    wheels = [name for name in names if name.startswith("wheel")]
    result = []
    for name in ("body", "key", "leftfin", "rightfin", "tail", "canopy", "bellows",
                 "leftclaw", "rightclaw", "bell", "clapper", "drum", "leftmallet",
                 "rightmallet", "pennants"):
        if name in names:
            result.append(f'local {name} = piece("{name}")\n')
    if wheels:
        result.append("local wheels = {" + ", ".join(f'piece("{name}")' for name in wheels) + "}\n")
    result.append("\nlocal function Animate()\n"
                  "  while true do\n"
                  "    local phase = Spring.GetGameFrame() * 0.16 + unitID * 0.47\n"
                  "    local wave = math.sin(phase)\n"
                  "    Move(body, y_axis, wave * 0.55, 4.8)\n")
    if wheels:
        result.append(
            "    local vx, _, vz = Spring.GetUnitVelocity(unitID)\n"
            f"    local spin = math.sqrt((vx or 0)^2 + (vz or 0)^2) * 30 / {WHEEL_RADII[ident]}\n"
            "    for i = 1, #wheels do Spin(wheels[i], x_axis, spin, 30) end\n")
    else:
        result.append("    Turn(body, z_axis, wave * 0.13, 1.4)\n")
    result.append(FLOAT_ACTIONS.get(ident, ""))
    result.append("    Sleep(100)\n  end\nend\n\n"
                  "function script.Create()\n  StartThread(Animate)\n")
    if "key" in names:
        result.append("  Spin(key, z_axis, 2.5, 8)\n")
    if "canopy" in names:
        result.append("  Spin(canopy, y_axis, 1.22, 2.5)\n")
    result.append("end\n\n"
                  "function script.Killed()\n  return 0\nend\n")
    return "".join(result)


def script(unit, root):
    return tower_script(unit, root) if isinstance(unit, Tower) else float_script(unit, root)
