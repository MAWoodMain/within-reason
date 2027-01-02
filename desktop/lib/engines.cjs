'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { run } = require('./launcher.cjs');
const { managedPath } = require('./install.cjs');

function engineSourceName(dataPath) {
  const normalized = String(dataPath || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const lower = normalized.toLowerCase();
  if (lower.includes('info.beyondallreason.bar') || lower.includes('/flatpak/')) return 'BAR Flatpak';
  if (lower.includes('beyond all reason') || lower.includes('beyond-all-reason')) return 'BAR';
  const parts = normalized.split('/').filter(Boolean);
  const last = parts.at(-1);
  if (last && last.toLowerCase() === 'data' && parts.length >= 2) return parts.at(-2);
  return last || dataPath;
}

function formatEngineLabel(dataPath, version) {
  return `Recoil ${version} — ${engineSourceName(dataPath)}`;
}

// Keep a desktop-only preference. Legacy launcher settings are discovery hints.
function engineLibrary(binary, userData) {
  const root = path.join(userData,'managed');
  const file = path.join(userData,'engine.json');
  let choice = {}, existing = [];
  try { choice = JSON.parse(fs.readFileSync(file,'utf8')) || {}; } catch {}
  function save(next) {
    fs.writeFileSync(file, JSON.stringify(next), {mode:0o600});
    choice = next;
  }
  function active() {
    if (choice.managed) {
      const data = managedPath(root);
      if (!data) throw Error('Repair the Within Reason engine or select a different installation.');
      return { data };
    }
    return existing.find(e => e.data === choice.data && e.version === choice.version) || existing[0];
  }
  function status() {
    const current = choice.managed ? null : active();
    const engineEntries = existing.map(({ data, version }) => ({
      version,
      data,
      source: engineSourceName(data),
      label: formatEngineLabel(data, version),
      path: path.join(data, 'engine', 'recoil_' + version),
    }));
    return {
      managed: Boolean(managedPath(root)), selected: Boolean(choice.managed),
      sources: [...new Set(existing.map(e => e.data))],
      engines: engineEntries.map(entry => entry.path),
      engineEntries,
      index: current ? existing.indexOf(current) : -1
    };
  }
  async function scan(folder) {
    const found = await run(binary, folder ? ['local-engines',folder] : ['local-engines']);
    if (folder && !found.length) throw Error('Choose a BAR installation, data folder, engine folder or installed recoil_VERSION folder.');
    if (!folder && choice.data && !found.some(e=>e.data===choice.data)) {
      found.push(...await run(binary, ['local-engines',choice.data]));
    }
    if (folder) {
      existing = [...found, ...existing.filter(e => !found.some(f => f.data===e.data && f.version===e.version))];
      select(0);
    } else existing = found;
    return status();
  }
  function select(index) {
    if (index === 'managed' && managedPath(root)) save({...choice, managed:true});
    else if (Number.isInteger(index) && existing[index]) save(existing[index]);
    else throw Error('Rescan or choose an installed engine.');
  }
  return {root, active, status, scan, select};
}
module.exports = { engineLibrary, engineSourceName, formatEngineLabel };
