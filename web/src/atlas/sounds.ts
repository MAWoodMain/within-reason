import { el } from '../dom.js';
import type { AtlasUnit } from './types.js';
import './sounds.css';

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

  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(icon.namespaceURI, 'path');
  icon.append(path);
  const label = el('span');
  const button = el('button', { attrs: { type: 'button' } }, icon, label);
  const status = el('div', { attrs: { role: 'status' } });
  element.append(button, available.length > 1 ? select : el('span', { text: select.options[0].text }), status);

  let active: HTMLAudioElement | undefined;
  function update() {
    path.setAttribute('d', active ? 'M2 2H14V14H2Z' : 'M3 1L15 8L3 15Z');
    label.textContent = active ? 'Stop' : 'Play sound';
  }
  function stop() {
    if (active) {
      active.onended = active.onerror = null;
      active.pause();
      active.removeAttribute('src');
      active.load();
      active = undefined;
    }
    status.textContent = '';
    update();
  }
  select.onchange = stop;
  button.onclick = () => {
    if (active) return stop();
    status.textContent = '';
    const audio = new Audio(available[select.selectedIndex].url);
    active = audio;
    audio.volume = 0.6;
    update();
    audio.onended = stop;
    function failed() {
      if (audio !== active) return;
      stop();
      status.textContent = 'Sound unavailable. Try again.';
    }
    audio.onerror = failed;
    void audio.play().catch(failed);
  };
  update();
  return { element, dispose: stop };
}
