import { el } from '../dom.js';
import type { AtlasUnit } from './types.js';
import './sounds.css';

let savedVolume = 0.6;
let savedMuted = false;

export function soundPlayer(unit: AtlasUnit): { element: HTMLElement; dispose(): void } {
  const element = el('div', { className: 'atlas-sound' });
  const clips = unit.sounds ?? [];
  const supportsOgg = new Audio().canPlayType('audio/ogg; codecs="vorbis"');
  const available = clips.filter(clip => supportsOgg || !clip.url.endsWith('.ogg'));
  if (!available.length) {
    element.append(el('span', { text: clips.length
      ? 'This browser can’t play Ogg audio.'
      : 'No recorded sounds.' }));
    return { element, dispose() {} };
  }

  const select = el('select', { attrs: { 'aria-label': 'Sound effect' } });
  const counts = new Map<string, number>();
  for (const clip of available) {
    const index = (counts.get(clip.name) ?? 0) + 1;
    counts.set(clip.name, index);
    const name = clip.name.replace(/^Select\b/, 'Selection');
    const variant = available.some(c => c !== clip && c.name === clip.name);
    select.append(el('option', { text: variant ? `${name} ${index}` : name }));
  }

  const singleClipName = available.length === 1 ? select.options[0].text : '';
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(icon.namespaceURI, 'path');
  icon.append(path);
  const label = el('span');
  const button = el('button', { attrs: { type: 'button', 'aria-pressed': 'false' } }, icon, label);
  const mute = el('button', {
    className: 'atlas-sound-mute',
    attrs: { type: 'button', 'aria-pressed': String(savedMuted), 'aria-label': savedMuted ? 'Unmute sound' : 'Mute sound' },
    text: savedMuted ? 'Muted' : 'Vol',
  });
  const volume = el('input', {
    className: 'atlas-sound-volume',
    attrs: {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.05',
      value: String(savedMuted ? 0 : savedVolume),
      'aria-label': 'Sound volume',
    },
  });
  const status = el('div', { attrs: { role: 'status' } });
  const singleLabel = el('span', { text: singleClipName, attrs: { 'aria-hidden': 'true' } });
  element.append(
    button,
    available.length > 1 ? select : singleLabel,
    el('div', { className: 'atlas-sound-controls' }, mute, volume),
    status,
  );

  let active: HTMLAudioElement | undefined;
  let state: 'idle' | 'loading' | 'playing' = 'idle';

  function syncVolume() {
    mute.setAttribute('aria-pressed', String(savedMuted));
    mute.setAttribute('aria-label', savedMuted ? 'Unmute sound' : 'Mute sound');
    mute.textContent = savedMuted ? 'Muted' : 'Vol';
    volume.value = String(savedMuted ? 0 : savedVolume);
    if (active) {
      active.muted = savedMuted;
      active.volume = savedVolume;
    }
  }

  function update() {
    const busy = state !== 'idle';
    path.setAttribute('d', busy ? 'M2 2H14V14H2Z' : 'M3 1L15 8L3 15Z');
    label.textContent = state === 'loading' ? 'Loading…' : state === 'playing' ? 'Stop' : 'Play sound';
    button.setAttribute('aria-pressed', String(busy));
    if (singleClipName) {
      button.setAttribute(
        'aria-label',
        state === 'loading'
          ? `Loading ${singleClipName}`
          : state === 'playing'
            ? `Stop ${singleClipName}`
            : `Play ${singleClipName}`,
      );
    }
  }

  function stop() {
    if (active) {
      active.onended = active.onerror = active.onplaying = active.onwaiting = null;
      active.pause();
      active.removeAttribute('src');
      active.load();
      active = undefined;
    }
    state = 'idle';
    status.textContent = '';
    update();
  }

  mute.onclick = () => {
    savedMuted = !savedMuted;
    if (!savedMuted && savedVolume === 0) savedVolume = 0.6;
    syncVolume();
  };
  volume.oninput = () => {
    const next = Math.max(0, Math.min(1, Number(volume.value) || 0));
    savedVolume = next;
    savedMuted = next === 0;
    syncVolume();
  };
  select.onchange = stop;
  button.onclick = () => {
    if (active) return stop();
    status.textContent = '';
    const audio = new Audio(available[select.selectedIndex].url);
    active = audio;
    state = 'loading';
    audio.volume = savedVolume;
    audio.muted = savedMuted;
    update();
    audio.onplaying = () => {
      if (audio !== active) return;
      state = 'playing';
      update();
    };
    audio.onwaiting = () => {
      if (audio !== active) return;
      state = 'loading';
      update();
    };
    audio.onended = stop;
    function failed() {
      if (audio !== active) return;
      stop();
      status.textContent = 'Sound unavailable. Try again.';
    }
    audio.onerror = failed;
    void audio.play().then(() => {
      if (audio === active && state === 'loading') {
        state = 'playing';
        update();
      }
    }).catch(failed);
  };
  syncVolume();
  update();
  return { element, dispose: stop };
}
