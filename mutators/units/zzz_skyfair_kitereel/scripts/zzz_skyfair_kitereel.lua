local yaw = piece("yaw")
local pitch = piece("pitch")
local recoil = piece("recoil")
local muzzle = piece("muzzle")
local reel = piece("reel")
local rankband = piece("rankband")
local rankflag = piece("rankflag")
local rankcrest = piece("rankcrest")

local IDLE_PITCH = -0.51

local function FireMotion()
  Signal(4)
  SetSignalMask(4)
  Spin(reel, x_axis, -20, 38)
  Move(recoil, z_axis, -4.4, 52)
  Sleep(100)
  Move(recoil, z_axis, 0, 17)
  Sleep(260)
  StopSpin(reel, x_axis, 18)
end

local function ShowRank()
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

function script.AimFromWeapon1()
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

function script.Create()
  Hide(rankband)
  Hide(rankflag)
  Hide(rankcrest)
  StartThread(ShowRank)
  Turn(pitch, x_axis, IDLE_PITCH)
end

function script.Killed()
  return 0
end
