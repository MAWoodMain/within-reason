'use strict';
const byId = id => document.getElementById(id);
const api = window.desktop;
let scanning = false;
let playing = false;

function notice(text) {
  byId('notice').textContent = text;
  byId('notice').hidden = !text;
}

function failure(error) {
  notice(error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
}

function controls() {
  byId('play').disabled = playing || scanning || !byId('map').value;
  byId('folder').disabled = byId('refresh').disabled = playing || scanning;
  byId('play').textContent = playing ? 'Game in progress…' : 'Start skirmish';
}

async function scan() {
  if (scanning) return;
  scanning = true;
  controls();
  const map = byId('map');
  const previous = map.value;
  map.replaceChildren();
  byId('choices').hidden = true;
  byId('library').textContent = 'Looking for installed maps…';
  try {
    const { maps, game, engine } = await api.library();
    if (!maps.length) throw Error('Empty library');
    map.replaceChildren(...maps.map(name => new Option(name, name)));
    if (maps.includes(previous)) map.value = previous;
    byId('choices').hidden = false;
    byId('library').textContent = [game, engine].join(' · ');
  } catch {
    byId('library').textContent = 'No playable installation found. Open BAR once with a map and the stable BARb AI installed. Then choose its data folder or rescan.';
  } finally {
    scanning = false;
    controls();
  }
}

byId('refresh').onclick = scan;
byId('folder').onclick = async () => {
  try {
    if (await api.folder()) {
      notice('BAR data folder saved.');
      await scan();
    }
  } catch (error) { failure(error); }
};

byId('online').onsubmit = async event => {
  event.preventDefault();
  const button = byId('connect');
  button.disabled = true;
  button.textContent = 'Connecting…';
  notice('');
  try { await api.connect(byId('origin').value.trim()); }
  catch (error) { failure(error); }
  finally {
    button.disabled = false;
    button.textContent = 'Open lobby';
  }
};

byId('solo').onsubmit = async event => {
  event.preventDefault();
  if (byId('play').disabled) return;
  notice('');
  playing = true;
  controls();
  try { await api.play(byId('map').value, byId('side').value); }
  catch (error) { failure(error); }
  finally { playing = false; controls(); }
};

function registration(registered) {
  byId('register').textContent = registered ? 'Desktop enabled' : 'Use Desktop';
  byId('register').disabled = registered;
}

byId('register').onclick = async () => {
  if (!window.confirm('Open Within Reason game links from your browser in Desktop? This replaces your current launcher association.')) return;
  try {
    await api.register();
    const { registered } = await api.status();
    registration(registered);
    notice(registered ? 'Browser links will open in Desktop.' : 'Select Within Reason Desktop as your system handler for within-reason links.');
  } catch (error) { failure(error); }
};

api.status().then(state => {
  byId('origin').value = state.origin;
  notice(state.error);
  playing = state.busy;
  registration(state.registered);
  return scan();
}).catch(failure);
