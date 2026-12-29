import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MANAGED_MAP_CAPABILITIES } from '@within-reason/shared';
import { clientCompatibility } from '../src/clientCompatibility.js';
import { startCustomTestApp } from './fixtures/customRoom.js';

const desktop = 'Mozilla/5.0 Electron/37 WithinReasonDesktop/1';
const maps = 'WithinReasonFeatures/lasttoll-maps';
const profiles = 'WithinReasonFeatures/mode-profiles-v2';
const pier = 'WithinReasonFeatures/pier-map';

it('keeps the native launcher allowlist, versions and map hashes aligned with both server modes', () => {
  const snapshot = new URL('../../launcher/internal/launch/map-capabilities.json', import.meta.url);
  expect(JSON.parse(readFileSync(snapshot, 'utf8'))).toEqual(MANAGED_MAP_CAPABILITIES);
});

it('checks both the helper version and each supported map capability on new clients', () => {
  const ua = `${desktop} ${profiles} ${pier} WithinReasonLauncher/`;
  expect(clientCompatibility(ua + '0.5.0').missingDesktopFeatures).toEqual([expect.stringContaining('mission maps')]);
  expect(clientCompatibility(ua + '0.4.0 ' + maps).missingDesktopFeatures).toEqual([expect.stringContaining('0.5.0')]);
  expect(clientCompatibility(ua + '0.5.0 ' + maps)).toEqual({});
  expect(clientCompatibility(ua + 'unknown ' + maps).missingDesktopFeatures).toHaveLength(2);
});

it('only accepts exact product tokens and ignores unrelated clients', () => {
  for (const ua of [undefined, 'Chrome/122', 'OtherWithinReasonDesktop/1', profiles, 'within-reason-launcher/0.4.0']) {
    expect(clientCompatibility(ua)).toEqual({});
  }
  expect(clientCompatibility(`${desktop} ${maps}-preview ${profiles}`).missingDesktopFeatures)
    .toEqual([expect.stringContaining('mission maps')]);
  expect(clientCompatibility(`${desktop} ${maps} WithinReasonFeatures/new`).missingDesktopFeatures)
    .toEqual([expect.stringContaining('Regular settings')]);
});

it('reports unsupported Desktop features on initial connection without changing authorization', async () => {
  const { baseUrl } = await startCustomTestApp();
  const status = async (ua: string) => {
    const res = await fetch(baseUrl + '/api/auth/status', { headers: { 'User-Agent': ua } });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    return await res.json() as Record<string, unknown>;
  };
  const browser = await status('Mozilla/5.0');
  expect(browser).not.toHaveProperty('missingDesktopFeatures');
  expect(await status(desktop)).toEqual({
    ...browser,
    missingDesktopFeatures: [
      expect.stringContaining('The Forty-First Answer'),
      expect.stringContaining('Scavenger Siege and Last Toll'),
    ],
  });
  expect(await status(`${desktop} ${profiles} ${maps}`)).toEqual(browser);
});
