'use strict';
const $ = id => document.getElementById(id);
const api = window.desktop;
let saving = false;
let scope;
let state = {engines:[], addresses:[]};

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

function fill(id, items, fallback) {
  const select = $(id);
  const old = select.value;
  select.replaceChildren(...items.map(value => new Option(value, value)));
  if (items.includes(old)) select.value = old;
  if (!items.length && fallback) select.add(new Option(fallback, ''));
}

action('folder', async () => {
  if (await api.folder()) {
    notice('Using the selected BAR installation in Desktop.');
  }
});
action('install', async () => {
  if (!window.confirm('Download a separate engine, game and maps? Allow at least 4 GiB of free space. Existing BAR files will stay untouched.')) return;
  notice('');
  await api.install();
});
action('cancel', api.cancel);
async function select(choice) {
  await api.managed(choice);
}
action('switch', () => select('managed'));
action('useExisting', () => select($('engines').selectedIndex));
action('check', api.check);
action('upgrade', api.upgrade);
$('auto').onchange = () => api.updates($('auto').checked).catch(failure);

$('onExit').onchange = () => api.installOnExit($('onExit').checked).catch(failure);

function registration(registered) {
  $('register').textContent = registered ? 'Desktop enabled' : 'Use Desktop';
  $('register').disabled = registered;
}

action('register', async () => {
  if (!window.confirm('Open Within Reason game links from your browser in Desktop? This replaces your current association and removes the standard lightweight launcher.')) return;
  await api.register();
  const { registered } = await api.status();
  registration(registered);
  notice(registered ? 'Browser links will open in Desktop.' : 'Select Within Reason Desktop as your system handler for within-reason links.');
});

function navigate(page) {
  document.querySelectorAll('article').forEach(item => { item.hidden = item.id !== page; });
  document.querySelectorAll('nav button').forEach(button => {
    if (button.dataset.page === page) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  notice('');
  window.scrollTo(0,0);
}
for (const button of document.querySelectorAll('nav button')) button.onclick = () => navigate(button.dataset.page);
api.onPage(navigate);

function controls() {
  const locked = saving || state.busy || state.downloading || state.update?.phase === 'installing';
  for (const id of ['folder','switch','install','upgrade','browse','target','bar']) $(id).disabled = locked;
  $('scope').disabled = locked || !scope;
  $('import').disabled = locked || !$('bar').value;
  $('useExisting').disabled = locked || !$('engines').value;
  $('check').disabled = locked || ['checking','downloading'].includes(state.update?.phase);
  $('importPanel').hidden = !scope || scope === 'off';
  $('destination').hidden = scope !== 'mode';
  $('hint').textContent = state.busy ? 'Finish the current game before changing profiles.' : ({
    global: 'All game modes share one profile. Switching to separate profiles keeps this one for later.',
    mode: 'Each mode saves independently. LAN games and replay playback use Regular.',
    off: 'Start each game with the active installation’s defaults. Saved profiles stay available when you turn saving back on.',
  })[scope] || '';
}

function update(next) {
  const { managed, selected, engines, index, sources, update: release } = next;
  if (state.index !== index || state.selected !== selected || !state.update ||
      JSON.stringify(state.engines) !== JSON.stringify(engines)) {
    fill('engines', engines, 'No engines detected');
    fill('bar', sources, 'No installation detected');
    if (index >= 0) $('engines').selectedIndex = index;
    $('source').textContent = engines.length ?
      (selected ? 'Within Reason is active. You can switch to a detected engine below.' : 'Active engine · ' + engines[index]) :
      'No existing engine found. Browse to your installation or install the separate engine above.';
  }
  state = next;
  $('progress').hidden = !state.downloading;
  $('activity').textContent = state.message || 'Preparing download…';
  $('result').textContent = state.downloading ? '' : state.message;
  $('install').textContent = managed ? 'Repair installation' : 'Install separate engine';
  $('switch').hidden = !managed || selected;
  $('updateMessage').textContent = release.message;
  $('updates').hidden = !release.available;
  $('auto').checked = release.enabled;
  $('onExit').disabled = !release.enabled;
  $('onExit').checked = release.enabled && release.installOnExit;
  if (release.phase === 'ready' && release.enabled && release.installOnExit) {
    $('updateMessage').textContent = 'Desktop ' + release.version + ' is ready. It will install when you quit after playing.';
  }
  $('upgrade').hidden = release.phase !== 'ready';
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

function copySettings(source) {
  const target = scope === 'global' ? 'global' : $('target').value;
  const label = target === 'global' ? 'Global' : $('target').selectedOptions[0].text;
  if (!window.confirm('Replace the ' + label + ' profile with settings from BAR? Your BAR files will stay unchanged.')) return;
  return save(async () => {
    if (await api.importSettings(source, target)) $('saved').textContent = 'Copied BAR settings to ' + label + '.';
  });
}
action('import', () => copySettings($('bar').value));
action('browse', () => copySettings(null));
api.onChange(update);
api.status().then(initial => {
  $('target').replaceChildren(...initial.profiles.map(({id, label}) => new Option(label, id)));
  $('installed').textContent = 'Installed version · ' + initial.version;
  registration(initial.registered);
  update(initial);
  return api.scope();
}).then(value => {
  $('scope').value = scope = value;
  controls();
}).catch(failure);
