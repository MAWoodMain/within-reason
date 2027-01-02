'use strict';
const $ = id => document.getElementById(id);
const api = window.desktop;

let saving = false;
let scope;
let state = { engines: [], engineEntries: [], addresses: [] };
let lastAnnouncedKey = '';

function stripIpcPrefix(error) {
  return String(error?.message || error || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function notice(text) {
  $('noticeText').textContent = text || '';
  $('notice').hidden = !text;
}

function statusNotice(text, variant = 'success') {
  const box = $('statusNotice');
  box.className = 'notice notice-' + variant;
  $('statusNoticeText').textContent = text || '';
  box.hidden = !text;
}

function failure(error) {
  notice(stripIpcPrefix(error));
}

function action(id, handler) {
  $(id).onclick = () => Promise.resolve().then(handler).catch(failure);
}

$('noticeDismiss').onclick = () => notice('');
$('statusNoticeDismiss').onclick = () => statusNotice('');

// Themed <dialog> confirmation modal replacing native window.confirm().
function askConfirm({ title, message, pathText = '', confirmLabel = 'Continue' }) {
  const dialog = $('confirmDialog');
  $('confirmTitle').textContent = title;
  $('confirmBody').textContent = message;
  $('confirmPath').textContent = pathText;
  $('confirmPath').hidden = !pathText;
  $('confirmOk').textContent = confirmLabel;

  return new Promise(resolve => {
    const finish = result => {
      $('confirmOk').onclick = null;
      $('confirmCancel').onclick = null;
      dialog.oncancel = null;
      if (dialog.open) dialog.close();
      resolve(result);
    };
    $('confirmOk').onclick = () => finish(true);
    $('confirmCancel').onclick = () => finish(false);
    dialog.oncancel = event => {
      event.preventDefault();
      finish(false);
    };
    dialog.showModal();
  });
}

window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('confirmDialog').open) {
    window.close();
  }
});

function fillSelect(id, items, fallback) {
  const select = $(id);
  const old = select.value;
  select.replaceChildren(...items.map(item =>
    typeof item === 'string'
      ? new Option(item, item)
      : new Option(item.label, item.value)
  ));
  const values = items.map(item => typeof item === 'string' ? item : item.value);
  if (values.includes(old)) select.value = old;
  if (!items.length && fallback) select.add(new Option(fallback, ''));
}

function updateSelectedEnginePath() {
  const idx = $('engines').selectedIndex;
  const entries = state.engineEntries || [];
  const fullPath = entries[idx]?.path || state.engines?.[idx] || '';
  $('enginePath').textContent = fullPath;
}

$('engines').onchange = updateSelectedEnginePath;

action('folder', async () => {
  notice('');
  if (await api.folder()) {
    statusNotice('Using the selected BAR installation in Desktop.', 'success');
  }
});

action('install', async () => {
  const confirmed = await askConfirm({
    title: state.managed ? 'Repair Within Reason engine' : 'Install separate engine',
    message: 'Download a separate engine, game and starter maps? Allow at least 4 GiB of free space. Existing BAR files stay untouched.',
    confirmLabel: state.managed ? 'Repair now' : 'Download & install',
  });
  if (!confirmed) return;
  notice('');
  await api.install();
});

action('cancel', api.cancel);
action('retryInstall', () => api.install());
action('dismissInstall', () => api.clearInstallStatus());

async function selectEngine(choice) {
  notice('');
  await api.managed(choice);
  statusNotice(choice === 'managed' ? 'Switched to the Within Reason engine.' : 'Switched active engine.', 'success');
}

action('switch', () => selectEngine('managed'));
action('useExisting', () => selectEngine($('engines').selectedIndex));
action('check', api.check);
action('cancelUpdate', api.cancelUpdate);
action('upgrade', api.upgrade);

$('auto').onchange = () => api.updates($('auto').checked).catch(failure);
$('onExit').onchange = () => api.installOnExit($('onExit').checked).catch(failure);
$('minimizeOnLaunch').onchange = () => api.minimizeOnLaunch($('minimizeOnLaunch').checked).catch(failure);

function renderProtocol(protocol, registeredFlag) {
  const isRegistered = Boolean(protocol ? protocol.registered : registeredFlag);
  const migrated = Boolean(protocol?.migrated);
  const packaged = protocol ? protocol.packaged : true;

  $('register').textContent = isRegistered ? 'Desktop enabled' : 'Use Desktop';
  $('register').disabled = isRegistered || !packaged;

  if (!packaged) {
    $('protocolStatus').textContent = 'Status: Packaged app required to register within-reason:// browser links.';
  } else if (isRegistered) {
    $('protocolStatus').textContent = migrated
      ? 'Status: Active (one-time browser link handoff complete).'
      : 'Status: Active — Desktop handles within-reason:// browser links.';
  } else if (migrated) {
    $('protocolStatus').textContent = 'Status: Inactive — Browser links were handed off once previously and are currently assigned to another handler.';
  } else {
    $('protocolStatus').textContent = 'Status: Not registered — Click Use Desktop to handle within-reason:// browser links.';
  }

  if (protocol?.platform === 'linux') {
    $('protocolRollbackText').textContent =
      'To switch browser links back on Linux, run the lightweight launcher or update xdg-mime default for x-scheme-handler/within-reason. Desktop remembers its one-time handoff and will not overwrite a manual switch back on restart. Your saved game settings remain untouched.';
  } else if (protocol?.platform === 'win32') {
    $('protocolRollbackText').textContent =
      'To switch browser links back on Windows, run the lightweight launcher or open Windows Settings → Apps → Default apps and reassign the within-reason protocol. Desktop remembers its one-time handoff and will not overwrite a manual switch back on restart. Your saved game settings remain untouched.';
  }
}

action('register', async () => {
  const confirmed = await askConfirm({
    title: 'Use Desktop for browser links',
    message: 'Open Within Reason game links from your browser in Desktop? This replaces your current association and removes the standard lightweight launcher. Your game settings stay untouched.',
    confirmLabel: 'Use Desktop',
  });
  if (!confirmed) return;
  notice('');
  await api.register();
  const next = await api.status();
  renderProtocol(next.protocol, next.registered);
  statusNotice(
    next.registered
      ? 'Browser links will open in Desktop.'
      : 'Select Within Reason Desktop as your system handler for within-reason links.',
    next.registered ? 'success' : 'info',
  );
});

function navigate(page) {
  document.querySelectorAll('#settingsPage > article[role="tabpanel"]').forEach(item => {
    item.hidden = item.id !== page;
  });
  document.querySelectorAll('nav.tabs [role="tab"]').forEach(button => {
    const active = button.dataset.page === page;
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  notice('');
  statusNotice('');
  window.scrollTo(0, 0);
}

const tabs = [...document.querySelectorAll('nav.tabs [role="tab"]')];
tabs.forEach((button, idx) => {
  button.onclick = () => navigate(button.dataset.page);
  button.addEventListener('keydown', event => {
    let next = -1;
    if (event.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next >= 0) {
      event.preventDefault();
      tabs[next].focus();
      navigate(tabs[next].dataset.page);
    }
  });
});
api.onPage(navigate);

function renderInstallProgress() {
  const status = state.installStatus;
  const box = $('progress');
  const bar = $('installBar');
  const active = Boolean(state.downloading);
  const terminal = Boolean(status && ['complete', 'error', 'cancelled'].includes(status.phase));

  if (!active && !terminal) {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  box.className = status?.phase === 'error'
    ? 'progress-error'
    : status?.phase === 'complete'
      ? 'progress-complete'
      : '';

  const step = status?.step || 1;
  const totalSteps = status?.totalSteps || 5;
  const hasPercent = typeof status?.percent === 'number' && Number.isFinite(status.percent);

  if (active) {
    $('stepLabel').textContent = hasPercent
      ? `Step ${step} of ${totalSteps} · ${status.percent}%`
      : `Step ${step} of ${totalSteps}`;
  } else if (status.phase === 'complete') {
    $('stepLabel').textContent = `Step ${totalSteps} of ${totalSteps} · 100%`;
  } else {
    $('stepLabel').textContent = status.phase === 'cancelled' ? 'Installation cancelled' : 'Installation failed';
  }

  $('activity').textContent = status?.message || state.message || 'Preparing download…';

  if (hasPercent) {
    bar.max = 100;
    bar.value = Math.max(0, Math.min(100, status.percent));
  } else if (active) {
    bar.removeAttribute('value');
  } else {
    bar.max = 100;
    bar.value = status?.phase === 'complete' ? 100 : 0;
  }

  $('cancel').hidden = !active;
  $('retryInstall').hidden = active || status?.phase !== 'error';
  $('dismissInstall').hidden = active;

  const milestone = hasPercent ? Math.floor(status.percent / 25) * 25 : 'indeterminate';
  const announceKey = `${status?.phase || 'working'}:${milestone}`;
  if (announceKey !== lastAnnouncedKey) {
    lastAnnouncedKey = announceKey;
    const label = active && hasPercent && milestone > 0
      ? `${status.message.replace(/\s*·\s*\d+%$/, '')}, ${milestone} percent.`
      : (status?.message || state.message || '');
    $('progressAnnounce').textContent = label;
  }
}

function controls() {
  const locked = saving || state.busy || state.downloading || state.update?.phase === 'installing';
  for (const id of ['folder', 'switch', 'install', 'upgrade', 'browse', 'target', 'bar']) {
    $(id).disabled = locked;
  }
  $('scope').disabled = locked || !scope;
  $('import').disabled = locked || !$('bar').value;
  $('useExisting').disabled = locked || !$('engines').value;
  $('check').disabled = locked || ['checking', 'downloading'].includes(state.update?.phase);
  $('importPanel').hidden = !scope || scope === 'off';
  $('destination').hidden = scope !== 'mode';
  $('hint').textContent = state.busy ? 'Finish the current game before changing profiles.' : ({
    global: 'All game modes share one profile. Switching to separate profiles keeps this one for later.',
    mode: 'Each mode saves independently. LAN games and replay playback use Regular.',
    off: 'Start each game with the active installation’s defaults. Saved profiles stay available when you turn saving back on.',
  })[scope] || '';
}

function update(next) {
  const { managed, selected, engines, engineEntries = [], index, sources, update: release } = next;
  if (state.index !== index || state.selected !== selected || !state.update ||
      JSON.stringify(state.engines) !== JSON.stringify(engines)) {
    const engineItems = engineEntries.length
      ? engineEntries.map(entry => ({ label: entry.label, value: entry.path }))
      : engines.map(p => ({ label: p, value: p }));
    fillSelect('engines', engineItems, 'No engines detected');
    fillSelect('bar', sources, 'No installation detected');
    if (index >= 0) $('engines').selectedIndex = index;

    if (engines.length) {
      if (selected) {
        $('source').textContent = 'Within Reason engine is active. You can switch to a detected BAR engine below.';
        $('sourcePath').textContent = '';
      } else {
        const activeEntry = engineEntries[index];
        $('source').textContent = activeEntry
          ? 'Active engine · ' + activeEntry.label
          : 'Active engine · ' + engines[index];
        $('sourcePath').textContent = activeEntry ? activeEntry.path : (engines[index] || '');
      }
    } else {
      $('source').textContent = 'No existing engine found. Browse to your installation or install the separate engine above.';
      $('sourcePath').textContent = '';
    }
  }

  state = next;
  updateSelectedEnginePath();
  renderInstallProgress();

  $('result').textContent = state.downloading ? '' : state.message;
  $('install').textContent = managed ? 'Repair installation' : 'Install separate engine';
  $('switch').hidden = !managed || selected;

  if (typeof next.minimizeOnLaunch === 'boolean') {
    $('minimizeOnLaunch').checked = next.minimizeOnLaunch;
  }
  renderProtocol(next.protocol, next.registered);

  if (release) {
    $('updateMessage').textContent = release.message;
    $('updates').hidden = !release.available;
    $('auto').checked = release.enabled;
    $('onExit').disabled = !release.enabled;
    $('onExit').checked = release.enabled && release.installOnExit;
    if (release.phase === 'ready' && release.enabled && release.installOnExit) {
      $('updateMessage').textContent = 'Desktop ' + release.version + ' is ready. It will install when you quit after playing.';
    }
    const activeUpdate = release.phase === 'checking' || release.phase === 'downloading';
    $('updateProgressRow').hidden = !activeUpdate;
    if (activeUpdate) {
      if (typeof release.percent === 'number' && Number.isFinite(release.percent)) {
        $('updateBar').max = 100;
        $('updateBar').value = Math.max(0, Math.min(100, release.percent));
      } else {
        $('updateBar').removeAttribute('value');
      }
    }
    $('upgrade').hidden = release.phase !== 'ready';
  }
  controls();
}

async function save(change) {
  saving = true;
  notice('');
  $('saved').textContent = '';
  controls();
  try { await change(); }
  catch (error) { failure(error); }
  finally {
    saving = false;
    $('scope').value = scope;
    controls();
  }
}

$('scope').onchange = () => save(async () => {
  const value = $('scope').value;
  await api.scope(value);
  scope = value;
  $('saved').textContent = 'Saved. This applies from your next game.';
});

async function copyFromSource(source) {
  const target = scope === 'global' ? 'global' : $('target').value;
  const label = target === 'global' ? 'Global' : $('target').selectedOptions[0].text;
  const confirmed = await askConfirm({
    title: 'Replace ' + label + ' profile',
    message: 'Replace the ' + label + ' profile with settings from BAR? Your BAR files stay unchanged.',
    pathText: source || '',
    confirmLabel: 'Copy settings',
  });
  if (!confirmed) return;
  return save(async () => {
    if (await api.importSettings(source, target)) {
      $('saved').textContent = 'Copied BAR settings to ' + label + '.';
    }
  });
}

action('import', () => copyFromSource($('bar').value));
action('browse', async () => {
  notice('');
  const picked = await api.pickBarFolder();
  if (!picked) return;
  await copyFromSource(picked);
});

api.onChange(update);
api.status().then(initial => {
  $('target').replaceChildren(...initial.profiles.map(({ id, label }) => new Option(label, id)));
  $('installed').textContent = 'Installed version · ' + initial.version;
  update(initial);
  return api.scope();
}).then(value => {
  $('scope').value = scope = value;
  controls();
}).catch(failure);
