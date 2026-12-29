import { el } from '../dom.js';
import '../lobby-cover.css';

interface LobbyCover {
  art: string;
  kicker: string;
  title: string;
  description: string;
  highlights?: string[];
}

export function lobbyCover({ art, kicker, title, description, highlights }: LobbyCover): HTMLElement {
  return el('article', { className: `lobby-cover cover-${art}` },
    el('div', { className: 'lobby-cover-scene' },
      el('img', { className: 'lobby-cover-art', attrs: { src: `/${art}.webp`, alt: '' } }),
      el('div', { className: 'lobby-cover-copy' },
        el('span', { text: kicker }),
        el('h3', { text: title }),
        el('p', { text: description }),
      ),
    ),
    highlights && el('div', { className: 'lobby-cover-highlights', attrs: { 'aria-label': 'Match highlights' } },
      ...highlights.map(text => el('span', { text })),
    ),
  );
}
