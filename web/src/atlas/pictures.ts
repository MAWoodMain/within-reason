import { decodeDDS } from './picturesDDS.js';
import type { AtlasUnit } from './types.js';

const tag = 'wr-atlas-picture';

// A roster can have hundreds of pictures. Keep decoded canvases near the
// viewport and release pending requests when a search replaces the list.
if (typeof customElements !== 'undefined' && typeof IntersectionObserver !== 'undefined' && !customElements.get(tag)) {
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const picture = entry.target as AtlasPicture;
      if (entry.isIntersecting && picture.isConnected) void picture.load();
      else picture.release();
    }
  }, { rootMargin: '180px' });

  class AtlasPicture extends HTMLElement {
    private request?: AbortController;

    connectedCallback() {
      if (this.dataset.src) visibility.observe(this);
    }

    disconnectedCallback() {
      visibility.unobserve(this);
      this.release();
    }

    release() {
      if (!this.request) return;
      this.request.abort();
      this.request = undefined;
      this.textContent = this.dataset.initials!;
    }

    async load() {
      if (this.request) return;
      const url = this.dataset.src!;
      this.request = new AbortController();
      const { signal } = this.request;
      try {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error('Picture unavailable');
        const buffer = await response.arrayBuffer();
        if (signal.aborted) return;
        const { data, width, height } = decodeDDS(buffer);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.putImageData(new ImageData(data, width, height), 0, 0);
        this.replaceChildren(canvas);
      } catch {
        // Keep the initials if this installation lacks the requested asset.
        if (!signal.aborted) visibility.unobserve(this);
      }
    }
  }
  customElements.define(tag, AtlasPicture);
}

export function picture(unit: AtlasUnit): HTMLElement {
  const node = document.createElement(tag);
  node.className = 'atlas-picture';
  node.setAttribute('aria-hidden', 'true');
  const initials = (unit.faction[0] + unit.name[0]).toUpperCase();
  node.textContent = initials;
  if (unit.image && /\.dds($|\?)/i.test(unit.image)) {
    node.setAttribute('data-src', unit.image);
    node.setAttribute('data-initials', initials);
  } else if (unit.image) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => { node.textContent = initials; });
    img.src = unit.image;
    node.replaceChildren(img);
  }
  return node;
}
