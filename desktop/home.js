'use strict';
const $ = id => document.getElementById(id);
const api = window.desktop;
let scanning = true;
let state = {engines:[], addresses:[]};
let catalog;
let connecting = false;
let lastMap;

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

function failure(error) {
  notice(error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
}

function action(id, handler) {
  $(id).onclick = () => Promise.resolve().then(handler).catch(failure);
}

function navigate(id) {
  document.querySelectorAll('main > section').forEach(section => { section.hidden = section.id !== id; });
  document.querySelectorAll('nav button').forEach(button => {
    if (button.dataset.page === id) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  $('recommend').hidden = id !== 'playPage' || state.selected;
  window.scrollTo(0,0);
}

document.querySelectorAll('nav button').forEach(button => {
  button.onclick = () => navigate(button.dataset.page);
});
for (const id of ['setup','engineSetup']) action(id, () => navigate('settingsPage'));

function fill(id, items, fallback) {
  const select = $(id);
  const old = select.value;
  select.replaceChildren(...items.map(value => new Option(value, value)));
  if (items.includes(old)) select.value = old;
  if (!items.length && fallback) select.add(new Option(fallback, ''));
}

function controls() {
  const blocked = state.busy || state.downloading || state.update?.phase === 'installing';
  const locked = blocked || scanning;
  const td = $('mode').value === 'td';
  $('connect').disabled = blocked || connecting;
  $('play').disabled = locked || !catalog || !$('map').value || (td && !catalog.tdMap);
  $('play').textContent = state.busy ? 'Game in progress…' : td ? 'Start Tower Defense' : 'Start skirmish';
  $('folder').disabled = $('refresh').disabled = $('switch').disabled = $('install').disabled = locked;
  $('useExisting').disabled = locked || !$('engines').value;
  $('join').disabled = locked || !catalog || !$('guestCode').value.trim();
  $('create').disabled = $('host').disabled = locked || !catalog || !$('address').value;
  $('replays').querySelectorAll('button').forEach(button => { button.disabled = locked; });
  $('check').disabled = locked || ['checking','downloading'].includes(state.update?.phase);
  $('upgrade').disabled = locked;
}

function update(next) {
  const previous = state;
  state = {...state,...next};
  const { managed, selected, engines, index, addresses, update: release } = state;
  $('recommend').hidden = selected || $('playPage').hidden;
  $('engineHint').textContent = (engines.length ? 'Existing BAR engine detected. ' : '') +
    'A separate Within Reason engine keeps your setup independent of BAR updates.';
  $('progress').hidden = !state.downloading;
  $('activity').textContent = state.message || 'Preparing download…';
  $('result').textContent = state.downloading ? '' : state.message;
  $('install').textContent = managed ? 'Repair installation' : 'Install separate engine';
  $('switch').hidden = !managed || selected;
  if (previous.index !== index || JSON.stringify(previous.engines) !== JSON.stringify(engines) ||
      previous.selected !== selected || !previous.update) {
    fill('engines', engines, 'No engines detected');
    if (index >= 0) $('engines').selectedIndex = index;
    $('source').textContent = engines.length ?
      (selected ? 'Within Reason is active. You can switch to a detected engine below.' : 'Active engine · ' + engines[index]) :
      'No existing engine found. Browse to your installation or install the separate engine above.';
  }
  if (next.addresses) fill('address', addresses, 'No private network detected');
  $('updateMessage').textContent = release.message;
  $('updates').hidden = !release.available;
  $('auto').checked = release.enabled;
  $('upgrade').hidden = release.phase !== 'ready';
  controls();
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
$('guestCode').oninput = $('engines').onchange = controls;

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
    time.textContent = new Date(replay.modified).toLocaleString();
    label.append(time);
    const watch = document.createElement('button');
    watch.textContent = 'Watch';
    watch.onclick = () => api.replay(replay.id).catch(failure);
    row.append(label,watch);
    list.append(row);
  }
  controls();
}
$('filter').oninput = recordings;

function resetInvite() {
  $('share').hidden = true;
  $('create').hidden = false;
  $('code').value = '';
}
for (const id of ['lanMap','lanSide','address']) $(id).onchange = resetInvite;

async function scan(rescan = false) {
  scanning = true;
  controls();
  resetInvite();
  try {
    if (rescan) update(await api.scan());
    catalog = await api.library();
    if (!catalog.maps.length) throw Error('Empty library');
    fill('map',catalog.maps);
    fill('lanMap',catalog.maps);
    $('library').textContent = catalog.game + ' · Recoil ' + catalog.engine;
    $('summary').textContent = (state.selected ? 'Within Reason engine' : 'Existing BAR engine') +
      ' · ' + catalog.maps.length + ' maps';
    $('lanStatus').textContent = state.addresses.length ? '' : 'Connect to a private IPv4 network and rescan.';
  } catch {
    catalog = null;
    $('library').textContent = 'No playable library found. Install the separate engine or open BAR once to index installed maps.';
    $('summary').textContent = 'Game setup required';
    $('lanStatus').textContent = 'Set up a game installation first.';
    fill('lanMap',[], 'No installed maps');
  } finally {
    $('choices').hidden = $('play').hidden = !catalog;
    $('setup').hidden = Boolean(catalog);
    scanning = false;
    recordings();
    mode();
  }
}

action('refresh', () => scan(true));
action('folder', async () => {
  if (await api.folder()) {
    notice('Using the selected BAR installation in Desktop.');
    await scan();
  }
});
action('install', async () => {
  if (!window.confirm('Download a separate engine, game and maps? Allow at least 4 GiB of free space. Existing BAR files will stay untouched.')) return;
  notice('');
  await api.install();
  await scan();
});
action('cancel', api.cancel);
async function select(choice) {
  await api.managed(choice);
  await scan();
}
action('switch', () => select('managed'));
action('useExisting', () => select($('engines').selectedIndex));
action('check', api.check);
action('upgrade', api.upgrade);
$('auto').onchange = () => api.updates($('auto').checked).catch(failure);

$('online').onsubmit = async event => {
  event.preventDefault();
  connecting = true;
  controls();
  $('connect').textContent = 'Connecting…';
  notice('');
  try { await api.connect($('origin').value.trim()); }
  catch (error) { failure(error); }
  finally {
    connecting = false;
    $('connect').textContent = 'Open lobby';
    controls();
  }
};

$('solo').onsubmit = async event => {
  event.preventDefault();
  if ($('play').disabled) return;
  notice('');
  try {
    await api.play({map:$('map').value, side:$('side').value, mode:$('mode').value,
      allies:Number($('allies').value), enemies:Number($('enemies').value)});
    await scan();
  } catch (error) { failure(error); }
};

action('create', async () => {
  $('code').value = await api.invite({address:$('address').value, map:$('lanMap').value, side:$('lanSide').value});
  $('share').hidden = false;
  $('create').hidden = true;
});
action('copy', () => {
  $('code').select();
  notice(document.execCommand('copy') ? 'Private invite copied.' : 'Press Ctrl+C to copy the selected invite.');
});
action('host', async () => {
  const code = $('code').value;
  resetInvite();
  await api.lan(code, true);
});
action('join', () => api.lan($('guestCode').value.trim(), false));

function registration(registered) {
  $('register').textContent = registered ? 'Desktop enabled' : 'Use Desktop';
  $('register').disabled = registered;
}

action('register', async () => {
  if (!window.confirm('Open Within Reason game links from your browser in Desktop? This replaces your current launcher association.')) return;
  await api.register();
  const { registered } = await api.status();
  registration(registered);
  notice(registered ? 'Browser links will open in Desktop.' : 'Select Within Reason Desktop as your system handler for within-reason links.');
});

api.onChange(update);
api.status().then(initial => {
  $('origin').value = initial.origin;
  $('version').textContent = 'Desktop ' + initial.version;
  notice(initial.error);
  registration(initial.registered);
  update(initial);
  return scan();
}).catch(failure);
