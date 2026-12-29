import type { DiscoveredUnit } from './manifest.js';

const INTEGER_UNITDEF_FIELDS = new Set([
  'metalcost',
  'energycost',
  'buildtime',
  'health',
  'maxdamage',
  'buildcostmetal',
  'buildcostenergy',
]);

export function escapeLuaString(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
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
  return out;
}

export function renderModInfoLua(
  meta: {
    name: string;
    description: string;
    shortName: string;
    version: string;
    mutator: string;
  },
  baseGameType: string,
): string {
  return [
    'return {',
    `    name = "${escapeLuaString(meta.name)}",`,
    `    description = "${escapeLuaString(meta.description)}",`,
    `    shortName = "${escapeLuaString(meta.shortName)}",`,
    `    version = "${escapeLuaString(meta.version)}",`,
    `    mutator = "${escapeLuaString(meta.mutator)}",`,
    '    game = "Beyond All Reason",',
    '    shortGame = "BYAR",',
    '    modtype = 1,',
    '    depend = {',
    `        "${escapeLuaString(baseGameType)}",`,
    '    },',
    '}',
    '',
  ].join('\n');
}

export function renderUnitDefWithModOptions(
  unit: DiscoveredUnit,
  origLua: string,
): string {
  const unitDefOptions = (unit.options ?? []).filter(
    (opt) =>
      opt.effect &&
      (opt.effect.kind === 'unitdef_scale' ||
        opt.effect.kind === 'unitdef_set' ||
        opt.effect.kind === 'weapon_damage_scale' ||
        opt.effect.kind === 'customparam'),
  );
  if (unitDefOptions.length === 0) {
    return origLua;
  }

  const lines: string[] = [
    'local _origDefs = (function(...)',
    origLua.endsWith('\n') ? origLua.slice(0, -1) : origLua,
    'end)(...)',
    `local _ud = _origDefs and _origDefs["${unit.id}"]`,
    'if type(_ud) == "table" then',
    '    local _modOpts = (Spring and Spring.GetModOptions and Spring.GetModOptions()) or {}',
  ];

  for (const opt of unitDefOptions) {
    const modKey = `barcu_${unit.id}_${opt.key}`;
    const effect = opt.effect!;
    lines.push('    do');
    lines.push(`        local _raw = _modOpts["${modKey}"]`);

    if (opt.type === 'number') {
      lines.push('        local _val = tonumber(_raw)');
      lines.push(`        if _val == nil then _val = ${opt.default} end`);
      lines.push(
        `        if _val < ${opt.min} then _val = ${opt.min} elseif _val > ${opt.max} then _val = ${opt.max} end`,
      );
    } else if (opt.type === 'bool') {
      lines.push('        local _val');
      lines.push('        if _raw == nil then');
      lines.push(`            _val = ${opt.default ? 'true' : 'false'}`);
      lines.push('        else');
      lines.push(
        '            _val = (_raw == true or _raw == "1" or _raw == "true" or _raw == 1)',
      );
      lines.push('        end');
    } else {
      lines.push(
        `        local _val = (_raw ~= nil and tostring(_raw)) or "${escapeLuaString(opt.default)}"`,
      );
    }

    if (effect.kind === 'unitdef_scale') {
      for (const field of effect.fields) {
        lines.push(`        if type(_ud["${field}"]) == "number" then`);
        if (INTEGER_UNITDEF_FIELDS.has(field)) {
          lines.push(
            `            _ud["${field}"] = math.max(1, math.floor(_ud["${field}"] * _val + 0.5))`,
          );
        } else {
          lines.push(`            _ud["${field}"] = _ud["${field}"] * _val`);
        }
        lines.push('        end');
      }
    } else if (effect.kind === 'unitdef_set') {
      lines.push(`        _ud["${effect.field}"] = _val`);
    } else if (effect.kind === 'weapon_damage_scale') {
      lines.push('        if type(_ud.weapondefs) == "table" then');
      lines.push('            for _, _wdef in pairs(_ud.weapondefs) do');
      lines.push(
        '                if type(_wdef) == "table" and type(_wdef.damage) == "table" then',
      );
      lines.push(
        '                    for _armorType, _dmg in pairs(_wdef.damage) do',
      );
      lines.push('                        if type(_dmg) == "number" then');
      lines.push(
        '                            _wdef.damage[_armorType] = math.max(1, math.floor(_dmg * _val + 0.5))',
      );
      lines.push('                        end');
      lines.push('                    end');
      lines.push('                end');
      lines.push('            end');
      lines.push('        end');
    } else if (effect.kind === 'customparam') {
      lines.push('        if type(_ud.customparams) ~= "table" then');
      lines.push('            _ud.customparams = {}');
      lines.push('        end');
      lines.push(
        `        _ud.customparams["${effect.param}"] = tostring(_val)`,
      );
    }

    lines.push('    end');
  }

  lines.push('end');
  lines.push('return _origDefs');
  lines.push('');

  return lines.join('\n');
}

function unitHasBuilderOptions(unit: DiscoveredUnit): boolean {
  for (const opt of unit.options ?? []) {
    if (opt.type === 'bool' && opt.effect?.kind === 'builder_group') {
      return true;
    }
    if (
      opt.type === 'list' &&
      opt.items.some((item) => item.builderGroups !== undefined)
    ) {
      return true;
    }
  }
  return false;
}

export function renderBuildOptionsGadgetLua(units: DiscoveredUnit[]): string {
  const unitsWithBuilders = units.filter(
    (u) => u.builders && Object.keys(u.builders).length > 0,
  );

  const lines: string[] = [
    'local gadget = gadget',
    '',
    'function gadget:GetInfo()',
    '    return {',
    '        name = "Within Reason Custom Mutator Build Options",',
    '        desc = "Registers custom mutator units and buildings via GG.DynamicBuildOptions",',
    '        author = "Within Reason Custom Pack",',
    '        date = "2026.12.18",',
    '        license = "GNU GPL, v2 or later",',
    '        layer = 1,',
    '        enabled = true,',
    '    }',
    'end',
    '',
    'if not gadgetHandler:IsSyncedCode() then',
    '    return',
    'end',
    '',
    'function gadget:Initialize()',
    '    if not GG or not GG.DynamicBuildOptions or not GG.DynamicBuildOptions.Add then',
    '        Spring.Log("zzz_mutator_buildoptions", LOG.WARNING, "GG.DynamicBuildOptions.Add unavailable")',
    '        return',
    '    end',
    '    local modOpts = (Spring and Spring.GetModOptions and Spring.GetModOptions()) or {}',
  ];

  for (const unit of unitsWithBuilders) {
    const buildersMap = unit.builders!;
    const groupNames = Object.keys(buildersMap).sort();

    lines.push('    do');
    lines.push(`        local builtDef = UnitDefNames["${unit.id}"]`);
    lines.push('        if builtDef then');
    lines.push('            local groups = {');
    for (const grp of groupNames) {
      const listLiteral = buildersMap[grp]
        .map((b) => `"${b}"`)
        .join(', ');
      lines.push(`                ["${grp}"] = { ${listLiteral} },`);
    }
    lines.push('            }');
    lines.push('            local activeGroups = {}');

    if (!unitHasBuilderOptions(unit)) {
      for (const grp of groupNames) {
        lines.push(`            activeGroups["${grp}"] = true`);
      }
    } else {
      for (const opt of unit.options ?? []) {
        const modKey = `barcu_${unit.id}_${opt.key}`;
        if (opt.type === 'bool' && opt.effect?.kind === 'builder_group') {
          lines.push('            do');
          lines.push(`                local _raw = modOpts["${modKey}"]`);
          lines.push('                local _on');
          lines.push('                if _raw == nil then');
          lines.push(`                    _on = ${opt.default ? 'true' : 'false'}`);
          lines.push('                else');
          lines.push(
            '                    _on = (_raw == true or _raw == "1" or _raw == "true" or _raw == 1)',
          );
          lines.push('                end');
          lines.push('                if _on then');
          lines.push(
            `                    activeGroups["${opt.effect.group}"] = true`,
          );
          lines.push('                end');
          lines.push('            end');
        } else if (
          opt.type === 'list' &&
          opt.items.some((it) => it.builderGroups !== undefined)
        ) {
          lines.push('            do');
          lines.push('                local _listMap = {');
          for (const item of opt.items) {
            const groupsLit = (item.builderGroups ?? [])
              .map((g) => `"${g}"`)
              .join(', ');
            lines.push(`                    ["${item.key}"] = { ${groupsLit} },`);
          }
          lines.push('                }');
          lines.push(`                local _raw = modOpts["${modKey}"]`);
          lines.push(
            `                local _sel = (_raw ~= nil and tostring(_raw)) or "${opt.default}"`,
          );
          lines.push(
            `                local _chosen = _listMap[_sel] or _listMap["${opt.default}"]`,
          );
          lines.push('                if _chosen then');
          lines.push('                    for _, _grp in ipairs(_chosen) do');
          lines.push('                        activeGroups[_grp] = true');
          lines.push('                    end');
          lines.push('                end');
          lines.push('            end');
        }
      }
    }

    const groupOrderLiteral = groupNames.map((g) => `"${g}"`).join(', ');
    lines.push('            local seenBuilders = {}');
    lines.push(
      `            for _, groupName in ipairs({ ${groupOrderLiteral} }) do`,
    );
    lines.push(
      '                if activeGroups[groupName] and groups[groupName] then',
    );
    lines.push(
      '                    for _, builderName in ipairs(groups[groupName]) do',
    );
    lines.push('                        if not seenBuilders[builderName] then');
    lines.push('                            seenBuilders[builderName] = true');
    lines.push(
      '                            local builderDef = UnitDefNames[builderName]',
    );
    lines.push('                            if builderDef then');
    lines.push(
      '                                GG.DynamicBuildOptions.Add(builtDef.id, builderDef.id)',
    );
    lines.push('                            end');
    lines.push('                        end');
    lines.push('                    end');
    lines.push('                end');
    lines.push('            end');
    lines.push('        end');
    lines.push('    end');
  }

  lines.push('end');
  lines.push('');

  return lines.join('\n');
}

function renderLuaStringArray(items: readonly string[]): string {
  return `{ ${items.map((item) => `"${escapeLuaString(item)}"`).join(', ')} }`;
}

export function renderTdCustomPacksLua(units: DiscoveredUnit[]): string {
  const sorted = [...units].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const towers = sorted.filter((u) => u.td?.role === 'tower');
  const creeps = sorted.filter((u) => u.td?.role === 'creep');

  const lines: string[] = [
    '-- Generated by Within Reason MutatorService for Tower Defense custom packs',
    'return {',
    '    towers = {',
  ];

  for (const unit of towers) {
    if (unit.td?.role !== 'tower') continue;
    const td = unit.td;
    lines.push('        {');
    lines.push(`            id = "${escapeLuaString(unit.id)}",`);
    lines.push(`            name = "${escapeLuaString(unit.name)}",`);
    lines.push(`            description = "${escapeLuaString(unit.description)}",`);
    if (unit.group) {
      lines.push(`            group = "${escapeLuaString(unit.group)}",`);
    }
    lines.push(`            category = "${escapeLuaString(td.category)}",`);
    lines.push(`            cost = ${td.cost},`);
    if (td.footprint) {
      lines.push(
        `            footprint = { ${td.footprint[0]}, ${td.footprint[1]} },`,
      );
    }
    if (td.counters && td.counters.length > 0) {
      lines.push(`            counters = ${renderLuaStringArray(td.counters)},`);
    }
    if (td.levelCostMult !== undefined) {
      lines.push(`            levelCostMult = ${td.levelCostMult},`);
    }
    if (td.sellRefundRatio !== undefined) {
      lines.push(`            sellRefundRatio = ${td.sellRefundRatio},`);
    }
    if (td.packTag) {
      lines.push(`            packTag = "${escapeLuaString(td.packTag)}",`);
    }
    lines.push('        },');
  }

  lines.push('    },');
  lines.push('    creeps = {');

  for (const unit of creeps) {
    if (unit.td?.role !== 'creep') continue;
    const td = unit.td;
    lines.push('        {');
    lines.push(`            id = "${escapeLuaString(unit.id)}",`);
    lines.push(`            name = "${escapeLuaString(unit.name)}",`);
    lines.push(`            description = "${escapeLuaString(unit.description)}",`);
    if (unit.group) {
      lines.push(`            group = "${escapeLuaString(unit.group)}",`);
    }
    lines.push(`            domains = ${renderLuaStringArray(td.domains)},`);
    lines.push(`            tier = ${td.tier},`);
    lines.push(`            hp = ${td.hp},`);
    lines.push(`            speed = ${td.speed},`);
    lines.push(`            bounty = ${td.bounty},`);
    if (td.livesCost !== undefined) {
      lines.push(`            livesCost = ${td.livesCost},`);
    }
    if (td.splitInto) {
      lines.push(
        `            splitInto = { unitId = "${escapeLuaString(td.splitInto.unitId)}", count = ${td.splitInto.count} },`,
      );
    }
    if (td.packTag) {
      lines.push(`            packTag = "${escapeLuaString(td.packTag)}",`);
    }
    lines.push('        },');
  }

  lines.push('    },');
  lines.push('}');
  lines.push('');
  return lines.join('\n');
}
