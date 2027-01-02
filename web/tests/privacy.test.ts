import type { PrivacyStatus } from '@within-reason/shared';
import { afterEach, expect, it, vi } from 'vitest';
import signingPage from '../code-signing.html?raw';
import { publicPrivacy, renderMarkdown, watchPrivacy } from '../src/components/Privacy.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const original = { document: globalThis.document, window: globalThis.window };
afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(globalThis, original);
});

it('renders the small Markdown subset without allowing HTML, image or script injection', () => {
  createFakeDom();
  const view = renderMarkdown([
    '# Policy',
    '- **Email** [Support](mailto:privacy@example.org)',
    '- [More](https://example.org/privacy)',
    '<script>example</script> [x](javascript:void) <img src="remote">',
  ].join('\n'));
  expect(findNodes(view, n => n.tagName === 'LI')).toHaveLength(2);
  expect(findNodes(view, n => n.tagName === 'A').map(a => a.attrs.href)).toEqual([
    'mailto:privacy@example.org', 'https://example.org/privacy',
  ]);
  expect(findNodes(view, n => ['SCRIPT', 'IMG'].includes(n.tagName))).toHaveLength(0);
  expect(collectAllText(view)).toContain('<script>example</script>');
});

it('defers a returning account prompt until the player leaves a match and gates adult acknowledgement', async () => {
  const { root, body } = createFakeDom();
  const create = document.createElement;
  document.createElement = (tag: string) => Object.assign(create(tag), { showModal: vi.fn() });
  let tick: () => Promise<void>;
  Object.assign(root, { dataset: {} });
  Object.assign(window, {
    setInterval: (fn: typeof tick) => { tick = fn; return 1; },
    clearInterval: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  });
  const status: PrivacyStatus = {
    current: { version: 2, digest: 'abc', publishedAt: 1, effectiveAt: 1,
      adultsOnly: true, summary: 'Updated policy', material: true },
    upcoming: null, required: true, accountId: 'player',
  };
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(status)));
  vi.stubGlobal('fetch', fetch);
  let playing = true;
  const stop = watchPrivacy(status, () => create('details'), () => playing, root);
  expect(collectAllText(body)).not.toContain('Updated policy');
  playing = false;
  await tick!();
  expect(collectAllText(body)).toContain('Updated policy');
  const button = findNodes(body, n => n.tagName === 'BUTTON')[0] as unknown as HTMLButtonElement;
  const age = findNodes(body, n => n.tagName === 'INPUT')[0] as unknown as HTMLInputElement;
  expect(button.disabled).toBe(true);
  age.checked = true;
  age.onchange!({} as Event);
  expect(button.disabled).toBe(false);
  await button.onclick!({} as PointerEvent);
  expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/account/privacy');
  expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body))).toEqual({
    version: 2, digest: 'abc', accountId: 'player', adultConfirmed: true,
  });
  expect(collectAllText(body)).not.toContain('Updated policy');
  expect(collectAllText(root)).toContain('Privacy');
  stop();
});

it('connects both public policy pages even before a privacy notice is published', async () => {
  const { root } = createFakeDom();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    current: null, upcoming: null, required: false,
  }))));
  await publicPrivacy(root);
  const main = findNodes(root, n => n.tagName === 'MAIN')[0];
  expect(main?.attrs.id).toBe('main-content');
  expect(main?.attrs.tabindex).toBe('-1');
  expect(document.title).toBe('Privacy & Data Policy · Within Reason');
  const links = findNodes(root, n => n.tagName === 'A');
  expect(links.map(link => link.attrs.href)).toEqual(['/', '/privacy', '/code-signing.html']);
  expect(links.find(link => link.attrs['aria-current'] === 'page')?.attrs.href).toBe('/privacy');
  expect(collectAllText(root)).toContain('No policy has been published.');
  expect(signingPage).toContain('href="/privacy"');
  expect(signingPage).toContain('rel="stylesheet"');
  // The server only permits same-origin stylesheets.
  expect(signingPage).not.toMatch(/<style\b|\sstyle=/i);
});
