import { TD_BUILTIN_CREEPS, TD_BUILTIN_TOWERS } from '@within-reason/shared';

function luaQuote(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    const code = value.charCodeAt(i);
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\r') {
      out += '\\r';
    } else if (ch === '\t') {
      out += '\\t';
    } else if (code < 0x20 || code === 0x7f) {
      out += `\\${String(code).padStart(3, '0')}`;
    } else {
      out += ch;
    }
  }
  return `"${out}"`;
}

const POPUP_TURRET_SOURCES = new Set(['armpb', 'armamb', 'corvipe']);

const TOWER_WEAPON_TUNING: Readonly<
  Record<
    string,
    {
      readonly dmgMult: number;
      readonly reloadMult: number;
      readonly minWeaponRange?: number;
    }
  >
> = {
  zzz_td_twr_hlt: { dmgMult: 1.85, reloadMult: 0.72 },
  zzz_td_twr_claw: { dmgMult: 1.75, reloadMult: 1.0 },
  zzz_td_twr_guard: { dmgMult: 2.2, reloadMult: 0.65 },
  zzz_td_twr_pun: { dmgMult: 2.5, reloadMult: 0.6 },
  zzz_td_twr_pb: { dmgMult: 1.6, reloadMult: 0.75 },
  zzz_td_twr_vipe: { dmgMult: 1.9, reloadMult: 0.65 },
  zzz_td_twr_anni: { dmgMult: 1.4, reloadMult: 0.45 },
  zzz_td_twr_doom: { dmgMult: 1.95, reloadMult: 0.52, minWeaponRange: 800 },
  zzz_td_twr_flak: { dmgMult: 1.3, reloadMult: 1.0 },
  zzz_td_twr_cir: { dmgMult: 0.96, reloadMult: 1.0 },
  zzz_td_twr_mercury: { dmgMult: 2.0, reloadMult: 0.62 },
};

/**
 * Clone stock BAR UnitDefs into TD towers and creeps via `modOptions.tweakdefs9`.
 * The mode's progression catalog also drives the internal evolved UnitDefs.
 */
export function buildTdTweakDefs(): string {
  const lines: string[] = [
    'local function copyTable(src, seen)',
    '  if type(src) ~= "table" then return src end',
    '  if seen and seen[src] then return seen[src] end',
    '  local s = seen or {}',
    '  local dst = {}',
    '  s[src] = dst',
    '  for k, v in pairs(src) do',
    '    dst[copyTable(k, s)] = copyTable(v, s)',
    '  end',
    '  return dst',
    'end',
    '',
    'local function applyTdTower(srcId, dstId, cfg)',
    '  local src = UnitDefs[srcId]',
    '  if type(src) ~= "table" then return end',
    '  local ud = copyTable(src)',
    '  ud.name = cfg.name',
    '  ud.description = cfg.description',
    '  ud.metalcost = cfg.cost',
    '  ud.energycost = 0',
    '  ud.energyuse = 0',
    '  ud.energyupkeep = 0',
    '  ud.buildtime = 1',
    '  ud.corpse = ""',
    '  ud.featuredefs = nil',
    '  ud.canreclaim = false',
    '  ud.reclaimable = false',
    '  ud.canselfd = false',
    '  ud.maxslope = 36',
    '  ud.sightdistance = math.max(tonumber(ud.sightdistance) or 400, 600)',
    '  ud.cancloak = false',
    '  ud.initcloaked = false',
    '  ud.cloakcost = nil',
    '  ud.cloakcostmoving = nil',
    '  if cfg.isPopup then',
    '    ud.damagemodifier = 1',
    '  end',
    '  if cfg.isSensor then',
    '    ud.radardistance = 650',
    '    ud.sightdistance = 650',
    '    ud.energyuse = 0',
    '  end',
    '  if type(ud.customparams) ~= "table" then',
    '    ud.customparams = {}',
    '  end',
    '  ud.customparams.td_role = "tower"',
    '  ud.customparams.td_category = cfg.category',
    '  ud.customparams.td_base_cost = tostring(cfg.cost)',
    '  ud.customparams.i18n_en_humanname = cfg.name',
    '  ud.customparams.i18n_en_tooltip = cfg.description',
    '  if cfg.isSensor then',
    '    ud.customparams.td_detector_radius = "650"',
    '  end',
    '  if type(ud.weapondefs) == "table" then',
    '    for _, wd in pairs(ud.weapondefs) do',
    '      if type(wd) == "table" then',
    '        wd.energypershot = 0',
    '        if wd.stockpile then',
    '          wd.stockpile = false',
    '          wd.stockpiletime = nil',
    '        end',
    '        if cfg.minWeaponRange and tonumber(wd.range) and tonumber(wd.range) > 0 then',
    '          wd.range = math.max(tonumber(wd.range), cfg.minWeaponRange)',
    '        end',
    '        if cfg.rangeOverride then',
    '          wd.range = math.min(tonumber(wd.range) or cfg.rangeOverride, cfg.rangeOverride)',
    '        end',
    '        if type(wd.damage) == "table" then',
    '          if cfg.dmgMult and cfg.dmgMult ~= 1 then',
    '            for k, v in pairs(wd.damage) do',
    '              local num = tonumber(v)',
    '              if num and num > 0 then',
    '                wd.damage[k] = math.max(1, math.floor(num * cfg.dmgMult + 0.5))',
    '              end',
    '            end',
    '          end',
    '          if cfg.category == "anti_air" and tonumber(wd.damage.vtol) and tonumber(wd.damage.vtol) > 0 then',
    '            wd.damage.default = wd.damage.vtol',
    '          end',
    '        end',
    '        if cfg.reloadMult and cfg.reloadMult ~= 1 and tonumber(wd.reloadtime) then',
    '          wd.reloadtime = math.max(0.1, tonumber(wd.reloadtime) * cfg.reloadMult)',
    '        end',
    '      end',
    '    end',
    '  end',
    '  UnitDefs[dstId] = ud',
    'end',
    '',
    'local function applyTdCreep(srcId, dstId, cfg)',
    '  local src = UnitDefs[srcId]',
    '  if type(src) ~= "table" then return end',
    '  local ud = copyTable(src)',
    '  ud.name = cfg.name',
    '  if type(ud.weapons) == "table" then',
    '    for _, w in pairs(ud.weapons) do',
    '      if type(w) == "table" then',
    '        w.onlytargetcategory = "NOTARGET"',
    '        w.badtargetcategory = "ALL"',
    '      end',
    '    end',
    '  end',
    '  if type(ud.weapondefs) == "table" then',
    '    for wKey, wd in pairs(ud.weapondefs) do',
    '      if type(wd) == "table" then',
    '        wd.damage = { default = 0 }',
    '        wd.areaofeffect = 0',
    '        wd.impulseboost = 0',
    '        wd.impulsefactor = 0',
    '        wd.craterboost = 0',
    '        wd.cratermult = 0',
    '        wd.paralyzer = false',
    '        wd.energypershot = 0',
    '        wd.range = 1',
    '        local lowKey = string.lower(tostring(wKey))',
    '        if string.find(lowKey, "footstep", 1, true) or string.find(lowKey, "aim", 1, true) or string.find(lowKey, "restore", 1, true) then',
    '          wd.reloadtime = 0.2',
    '        else',
    '          wd.reloadtime = 9999',
    '        end',
    '      end',
    '    end',
    '  end',
    '  ud.corpse = ""',
    '  ud.featuredefs = nil',
    '  ud.explodeas = "small_unitex"',
    '  ud.selfdestructas = "small_unitex"',
    '  ud.canattack = false',
    '  ud.nochasecategory = "ALL"',
    '  ud.canreclaim = false',
    '  ud.reclaimable = false',
    '  ud.canselfd = false',
    '  ud.turninplace = true',
    '  ud.maxdamage = cfg.baseHp',
    '  ud.health = cfg.baseHp',
    '  ud.speed = cfg.baseSpeed',
    '  ud.metalcost = cfg.baseBounty',
    '  ud.energycost = 0',
    '  ud.energyuse = 0',
    '  ud.energyupkeep = 0',
    '  ud.buildtime = 100',
    '  if cfg.isStealth then',
    '    ud.cancloak = true',
    '    ud.initcloaked = true',
    '    ud.stealth = true',
    '    ud.mincloakdistance = 0',
    '    ud.cloakcost = 0',
    '    ud.cloakcostmoving = 0',
    '  else',
    '    ud.cancloak = false',
    '    ud.initcloaked = false',
    '    ud.stealth = false',
    '  end',
    '  if type(ud.customparams) ~= "table" then',
    '    ud.customparams = {}',
    '  end',
    '  ud.customparams.td_role = "creep"',
    '  ud.customparams.td_tier = tostring(cfg.tier)',
    '  ud.customparams.td_bounty = tostring(cfg.baseBounty)',
    '  ud.customparams.td_lives_cost = tostring(cfg.livesCost)',
    '  ud.customparams.i18n_en_humanname = cfg.name',
    '  if cfg.isAir then',
    '    ud.customparams.armordef = "vtol"',
    '  end',
    '  UnitDefs[dstId] = ud',
    'end',
    '',
  ];

  for (const tower of TD_BUILTIN_TOWERS) {
    const isPopup = POPUP_TURRET_SOURCES.has(tower.sourceUnitDef);
    const isSensor = tower.sourceUnitDef === 'armrad';
    const tuning = TOWER_WEAPON_TUNING[tower.id];
    const fields = [
      `name = ${luaQuote(tower.name)}`,
      `description = ${luaQuote(tower.description)}`,
      `category = ${luaQuote(tower.category)}`,
      `cost = ${tower.cost}`,
      ...(tower.rangeOverride !== undefined
        ? [`rangeOverride = ${tower.rangeOverride}`]
        : []),
      ...(tuning
        ? [
            `dmgMult = ${tuning.dmgMult}`,
            `reloadMult = ${tuning.reloadMult}`,
            ...(tuning.minWeaponRange !== undefined
              ? [`minWeaponRange = ${tuning.minWeaponRange}`]
              : []),
          ]
        : []),
      ...(isPopup ? ['isPopup = true'] : []),
      ...(isSensor ? ['isSensor = true'] : []),
    ];
    lines.push(
      `applyTdTower(${luaQuote(tower.sourceUnitDef)}, ${luaQuote(tower.id)}, { ${fields.join(', ')} })`,
    );
  }

  // Clone the tuned weapons and footprint, but never add the evolved variant to
  // build options. Skyfair towers are optional and keep their original Lua rigs.
  lines.push(
    '',
    'local progression = VFS.Include("luarules/configs/zzz_td_progression.lua")',
    'for id, form in pairs(progression.evolutions) do',
    '  local src = UnitDefs[id]',
    '  if src then',
    '    local classic = id:match("^zzz_td_twr_(.+)$")',
    '    local evolved = "zzz_td_evo_" .. (classic or id:match("^zzz_skyfair_(.+)$"))',
    '    local ud = copyTable(src)',
    '    local cp = ud.customparams',
    '    src.customparams.td_evolved_def = evolved',
    '    cp.td_base_tower = id',
    '    ud.name, cp.i18n_en_humanname = form.name, form.name',
    '    ud.description, cp.i18n_en_tooltip = form.description, form.description',
    '    ud.objectname = evolved .. ".s3o"',
    '    ud.buildpic = evolved .. ".png"',
    '    cp.model_author = "Within Reason"',
    '    if classic then',
    '      ud.script = "zzz_td_evolved.lua"',
    '      ud.usepiececollisionvolumes = false',
    '      ud.decoyfor, cp.decoyfor, cp.neutral_when_closed = nil, nil, nil',
    '      cp.normaltex, cp.usebuildinggrounddecal, cp.buildinggrounddecaltype = nil, nil, nil',
    '    end',
    '    UnitDefs[evolved] = ud',
    '  end',
    'end',
  );

  lines.push('');

  for (const creep of TD_BUILTIN_CREEPS) {
    const isStealth = creep.domains.includes('stealth');
    const isAir = creep.domains.includes('air');
    const fields = [
      `name = ${luaQuote(creep.name)}`,
      `tier = ${creep.tier}`,
      `baseHp = ${creep.baseHp}`,
      `baseSpeed = ${creep.baseSpeed}`,
      `baseBounty = ${creep.baseBounty}`,
      `livesCost = ${creep.livesCost}`,
      ...(isStealth ? ['isStealth = true'] : []),
      ...(isAir ? ['isAir = true'] : []),
    ];
    lines.push(
      `applyTdCreep(${luaQuote(creep.sourceUnitDef)}, ${luaQuote(creep.id)}, { ${fields.join(', ')} })`,
    );
  }

  return lines.join('\n');
}
