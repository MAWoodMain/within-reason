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

/**
 * Generates self-contained Lua for `modOptions.tweakdefs9` that clones stock BAR
 * UnitDefs into isolated `zzz_td_twr_*` towers and `zzz_td_crp_*` creeps without
 * mutating stock BAR UnitDefs.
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
    '        wd.energycost = 0',
    '        if cfg.rangeOverride then',
    '          wd.range = math.min(tonumber(wd.range) or cfg.rangeOverride, cfg.rangeOverride)',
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
    '  ud.weapons = {}',
    '  ud.weapondefs = {}',
    '  ud.corpse = ""',
    '  ud.featuredefs = nil',
    '  ud.explodeas = "small_unitex"',
    '  ud.selfdestructas = "small_unitex"',
    '  ud.canattack = false',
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
    '  UnitDefs[dstId] = ud',
    'end',
    '',
  ];

  for (const tower of TD_BUILTIN_TOWERS) {
    const isPopup = POPUP_TURRET_SOURCES.has(tower.sourceUnitDef);
    const isSensor = tower.sourceUnitDef === 'armrad';
    const fields = [
      `name = ${luaQuote(tower.name)}`,
      `description = ${luaQuote(tower.description)}`,
      `category = ${luaQuote(tower.category)}`,
      `cost = ${tower.cost}`,
      ...(tower.rangeOverride !== undefined
        ? [`rangeOverride = ${tower.rangeOverride}`]
        : []),
      ...(isPopup ? ['isPopup = true'] : []),
      ...(isSensor ? ['isSensor = true'] : []),
    ];
    lines.push(
      `applyTdTower(${luaQuote(tower.sourceUnitDef)}, ${luaQuote(tower.id)}, { ${fields.join(', ')} })`,
    );
  }

  lines.push('');

  for (const creep of TD_BUILTIN_CREEPS) {
    const isStealth = creep.domains.includes('stealth');
    const fields = [
      `name = ${luaQuote(creep.name)}`,
      `tier = ${creep.tier}`,
      `baseHp = ${creep.baseHp}`,
      `baseSpeed = ${creep.baseSpeed}`,
      `baseBounty = ${creep.baseBounty}`,
      `livesCost = ${creep.livesCost}`,
      ...(isStealth ? ['isStealth = true'] : []),
    ];
    lines.push(
      `applyTdCreep(${luaQuote(creep.sourceUnitDef)}, ${luaQuote(creep.id)}, { ${fields.join(', ')} })`,
    );
  }

  return lines.join('\n');
}
