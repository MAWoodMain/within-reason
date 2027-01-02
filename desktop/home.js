'use strict';
const $ = id => document.getElementById(id);
const api = window.desktop;
const RECOMMEND_STORAGE_KEY = 'wr_dismissed_recommend_engine';

let scanning = true;
let state = { engines: [], engineEntries: [], addresses: [] };
let catalog;
let connecting = false;
let hostingLan = false;
let lastMap;
let lastErrorSeq = 0;
let lastAnnouncedKey = '';
let copyTimer;

function stripIpcPrefix(error) {
  return String(error?.message || error || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function notice(text) {
  $('noticeText').textContent = text || '';
  $('notice').hidden = !text;
}

function statusNotice(text, variant = 'info') {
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

function currentEngineKey() {
  if (state.selected) return 'managed';
  if (state.index >= 0 && state.engines?.[state.index]) return state.engines[state.index];
  return 'none';
}

function isRecommendDismissed() {
  try {
    const saved = JSON.parse(localStorage.getItem(RECOMMEND_STORAGE_KEY) || '[]');
    return Array.isArray(saved) && saved.includes(currentEngineKey());
  } catch { return false; }
}

function dismissRecommend() {
  try {
    const existing = JSON.parse(localStorage.getItem(RECOMMEND_STORAGE_KEY) || '[]');
    const list = Array.isArray(existing) ? existing : [];
    const key = currentEngineKey();
    if (!list.includes(key)) list.push(key);
    localStorage.setItem(RECOMMEND_STORAGE_KEY, JSON.stringify(list.slice(-16)));
  } catch { /* Storage unavailable. */ }
  $('recommend').hidden = true;
}

$('dismissRecommend').onclick = dismissRecommend;

function syncRecommend() {
  $('recommend').hidden = Boolean(state.selected) || $('playPage').hidden || isRecommendDismissed();
}

function navigate(id) {
  document.querySelectorAll('main > section[role="tabpanel"]').forEach(section => {
    section.hidden = section.id !== id;
  });
  document.querySelectorAll('nav.tabs [role="tab"]').forEach(button => {
    const active = button.dataset.page === id;
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  if (id !== 'playPage' && state.reconnecting) {
    void api.cancelReconnect().catch(() => {});
  }
  syncRecommend();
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

for (const id of ['setup', 'engineSetup', 'settings']) {
  action(id, () => api.settings(id === 'settings' ? 'game' : 'engine'));
}
action('chromeUpdate', () => api.settings('desktop'));
action('chromeHome', () => api.openHome());
action('chromeLobby', async () => {
  const result = await api.openLobby();
  if (result?.needsServer) {
    navigate('playPage');
    $('advancedServer').open = true;
    $('origin').focus();
  }
});
action('stayOffline', () => api.cancelReconnect());

function fill(id, items, fallback) {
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

function formatAddressItems(addresses) {
  return (addresses || []).map(item =>
    typeof item === 'string'
      ? { label: item, value: item }
      : { label: `${item.interfaceName} — ${item.address}`, value: item.address }
  );
}

function renderChrome() {
  const inLobby = Boolean(state.lobbyVisible);
  $('chromeHome').setAttribute('aria-pressed', inLobby ? 'false' : 'true');
  $('chromeLobby').setAttribute('aria-pressed', inLobby ? 'true' : 'false');
  const blocked = state.busy || state.downloading || state.update?.phase === 'installing';
  $('chromeLobby').disabled = blocked || connecting;

  const host = state.origin ? new URL(state.origin).host : '';
  $('chromeServer').textContent = state.reconnecting && state.reconnectingOrigin
    ? `Reconnecting: ${new URL(state.reconnectingOrigin).host}`
    : (host || 'Offline');

  const release = state.update;
  const ready = release?.phase === 'ready';
  $('chromeUpdate').hidden = !ready;
  if (ready) {
    $('chromeUpdate').textContent = release.version ? `Update ${release.version} Ready` : 'Update Ready';
  }

  const showReconnect = Boolean(state.reconnecting && !inLobby && state.reconnectingOrigin);
  $('reconnectBanner').hidden = !showReconnect;
  if (showReconnect) {
    $('reconnectHost').textContent = new URL(state.reconnectingOrigin).host;
  }
}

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

  // Throttle screen-reader announcements to phase changes, terminal states, and 25% milestones.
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
  const blocked = state.busy || state.downloading || state.update?.phase === 'installing';
  const locked = blocked || scanning;
  const td = $('mode').value === 'td';
  for (const id of ['selectedServer', 'connect', 'restoreServer', 'origin']) {
    $(id).disabled = blocked || connecting;
  }
  $('play').disabled = locked || !catalog || !$('map').value || (td && !catalog.tdMap);
  $('play').textContent = state.busy ? 'Game in progress…' : td ? 'Start Tower Defense' : 'Start skirmish';
  $('refresh').disabled = locked;
  $('join').disabled = locked || !catalog || !$('guestCode').value.trim();
  $('create').disabled = $('host').disabled = locked || !catalog || !$('address').value;
  $('host').textContent = hostingLan ? 'Hosting…' : 'Start hosting';
  $('copy').disabled = !$('code').value;
  $('replays').querySelectorAll('button').forEach(button => { button.disabled = locked; });
}

function configureServers({ origin, defaultOrigin, official }) {
  const custom = origin && origin !== defaultOrigin;
  const defaultLabel = official ? 'Use official server' : 'Use default server';
  $('destination').hidden = !origin;
  $('serverHost').textContent = origin ? new URL(origin).host : '';
  $('selectedServer').textContent = custom ? 'Connect to selected server' : defaultLabel;
  $('selectedServer').onclick = () => connect($('selectedServer'), origin);
  $('restoreServer').hidden = !custom || !defaultOrigin;
  $('restoreServer').textContent = defaultLabel;
  $('restoreServer').onclick = () => connect($('restoreServer'), defaultOrigin);
  if (document.activeElement !== $('origin')) {
    $('origin').value = custom ? origin : '';
  }
  $('advancedServer').querySelector('summary').textContent = origin ? 'Advanced · Change server' : 'Advanced · Choose a server';
  if (!origin && !defaultOrigin) $('advancedServer').open = true;
}

function update(next) {
  const previous = state;
  state = { ...state, ...next };
  const { selected, engines, index, addresses } = state;

  if (next.origin !== undefined || next.defaultOrigin !== undefined) {
    configureServers(state);
  }
  if (next.error && next.errorSeq && next.errorSeq !== lastErrorSeq) {
    lastErrorSeq = next.errorSeq;
    notice(next.error);
  }

  syncRecommend();
  $('engineHint').textContent = (engines.length ? 'Existing BAR engine detected. ' : '') +
    'A separate Within Reason engine keeps your setup independent of BAR updates.';
  if (next.addresses) fill('address', formatAddressItems(addresses), 'No private network detected');
  renderChrome();
  renderInstallProgress();
  controls();

  if (!scanning && (previous.index !== index || previous.selected !== selected ||
      (previous.downloading && !state.downloading) ||
      JSON.stringify(previous.engines) !== JSON.stringify(engines))) {
    void scan();
  }
}

function mode() {
  const td = $('mode').value === 'td';
  $('teams').hidden = td;
  $('map').disabled = td;
  $('tdHint').hidden = !td;
  $('tdHint').textContent = catalog?.tdMap ? 'Defend Full Metal Plate against incoming waves.' :
    'Tower Defense needs Full Metal Plate 1.7 and NullAI. The separate engine includes both.';
  if (td) {
    if (catalog?.tdMap) $('map').value = catalog.tdMap;
    else $('map').selectedIndex = -1;
  } else if (catalog) $('map').value = catalog.maps.includes(lastMap) ? lastMap : catalog.maps[0];
  controls();
}
$('mode').onchange = mode;
$('map').onchange = () => { lastMap = $('map').value; };
$('guestCode').oninput = controls;

function recordings() {
  const filter = $('filter').value.trim().toLowerCase();
  const items = (catalog?.replays || []).filter(r => r.name.toLowerCase().includes(filter));
  const list = $('replays');
  list.replaceChildren();
  if (!items.length) {
    const message = document.createElement('p');
    message.textContent = filter ? 'No matching replays.' : 'No local recordings found. Play a match first or choose a different installation.';
    list.append(message);
  }
  for (const replay of items) {
    const row = document.createElement('div');
    row.className = 'replay';
    const label = document.createElement('span');
    label.textContent = replay.name;
    const time = document.createElement('time');
    const date = new Date(replay.modified);
    if (!Number.isNaN(date.getTime())) time.dateTime = date.toISOString();
    time.textContent = date.toLocaleString();
    label.append(time);
    const watch = document.createElement('button');
    watch.type = 'button';
    watch.textContent = 'Watch';
    watch.setAttribute('aria-label', 'Watch ' + replay.name);
    watch.onclick = () => api.replay(replay.id).catch(failure);
    row.append(label, watch);
    list.append(row);
  }
  controls();
}
$('filter').oninput = recordings;

function resetInvite() {
  $('share').hidden = true;
  $('create').hidden = false;
  $('code').value = '';
  $('copy').textContent = 'Copy invite';
}
for (const id of ['lanMap', 'lanSide', 'address']) $(id).onchange = resetInvite;

async function scan(rescan = false) {
  scanning = true;
  controls();
  if (!hostingLan) resetInvite();
  try {
    if (rescan) update(await api.scan());
    catalog = await api.library();
    if (!catalog.maps.length) throw Error('Empty library');
    fill('map', catalog.maps);
    fill('lanMap', catalog.maps);
    $('library').textContent = catalog.game + ' · Recoil ' + catalog.engine;
    $('summary').textContent = (state.selected ? 'Within Reason engine' : 'Existing BAR engine') +
      ' · ' + catalog.maps.length + ' maps';
    if (!hostingLan) {
      $('lanStatus').textContent = state.addresses.length ? '' : 'Connect to a private IPv4 network and rescan.';
    }
  } catch (err) {
    catalog = null;
    const detail = stripIpcPrefix(err);
    const empty = detail === 'Empty library';
    $('library').textContent = empty
      ? 'No installed maps found. Install the separate engine or open BAR once to index installed maps.'
      : (detail || 'No playable library found. Install the separate engine or open BAR once to index installed maps.');
    if (!empty && detail && (state.selected || state.engines.length)) {
      notice('Could not load game library: ' + detail);
    }
    $('summary').textContent = 'Game setup required';
    $('lanStatus').textContent = 'Set up a game installation first.';
    fill('lanMap', [], 'No installed maps');
  } finally {
    $('choices').hidden = $('play').hidden = !catalog;
    $('setup').hidden = Boolean(catalog);
    scanning = false;
    recordings();
    mode();
  }
}

action('refresh', () => scan(true));
action('cancel', api.cancel);
action('retryInstall', () => api.install());
action('dismissInstall', () => api.clearInstallStatus());

async function connect(button, server) {
  if (button.disabled || connecting) return;
  connecting = true;
  const label = button.textContent;
  button.textContent = 'Connecting…';
  controls();
  notice('');
  try {
    await api.connect(server);
    $('advancedServer').open = false;
  } catch (error) { failure(error); }
  finally {
    connecting = false;
    button.textContent = label;
    controls();
  }
}

$('customServer').onsubmit = event => {
  event.preventDefault();
  void connect($('connect'), $('origin').value.trim());
};

$('solo').onsubmit = async event => {
  event.preventDefault();
  if ($('play').disabled) return;
  notice('');
  try {
    await api.play({
      map: $('map').value,
      side: $('side').value,
      mode: $('mode').value,
      allies: Number($('allies').value),
      enemies: Number($('enemies').value),
    });
    await scan();
  } catch (error) { failure(error); }
};

action('create', async () => {
  notice('');
  $('code').value = await api.invite({ address: $('address').value, map: $('lanMap').value, side: $('lanSide').value });
  $('share').hidden = false;
  $('create').hidden = true;
  $('copy').textContent = 'Copy invite';
  controls();
});

action('copy', async () => {
  const value = $('code').value;
  if (!value) return;
  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch { /* Fall back to selection copy below. */ }
  }
  if (!copied) {
    $('code').select();
    copied = document.execCommand('copy');
  }
  if (copied) {
    clearTimeout(copyTimer);
    $('copy').textContent = 'Copied!';
    statusNotice('Private invite copied to clipboard.', 'success');
    copyTimer = setTimeout(() => { $('copy').textContent = 'Copy invite'; }, 2000);
  } else {
    $('code').select();
    statusNotice('Press Ctrl+C to copy the selected invite.', 'info');
  }
});

action('host', async () => {
  const code = $('code').value;
  if (!code) return;
  notice('');
  hostingLan = true;
  $('lanStatus').textContent = 'Hosting LAN duel… Keep this invite code handy to share with your friend.';
  controls();
  try {
    await api.lan(code, true);
  } finally {
    hostingLan = false;
    $('lanStatus').textContent = '';
    resetInvite();
    await scan();
  }
});

$('lanJoinForm').onsubmit = async event => {
  event.preventDefault();
  if ($('join').disabled) return;
  notice('');
  $('lanStatus').textContent = 'Joining LAN duel…';
  try {
    await api.lan($('guestCode').value.trim(), false);
    $('lanStatus').textContent = '';
    await scan();
  } catch (error) {
    $('lanStatus').textContent = '';
    failure(error);
  }
};

api.onChange(update);
api.status().then(initial => {
  $('version').textContent = 'Desktop ' + initial.version;
  if (initial.error) {
    lastErrorSeq = initial.errorSeq || 0;
    notice(initial.error);
  }
  update(initial);
  return scan();
}).catch(failure);
