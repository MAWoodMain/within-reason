import type { CustomGameMode } from './gameModes.js';
import { LAST_TOLL_MAPS } from './lastTollMaps.js';
import { PIER_MAP } from './tdCatalog.js';

/** Product tokens are presentation hints only. Never use them for access checks. */
export function isDesktopClient(userAgent: string): boolean {
  return /(?:^|\s)WithinReasonDesktop\/\d+(?:\.\d+)*(?:\s|$)/.test(userAgent);
}

// Regenerate the native allowlist with scripts/generate-map-capabilities.mjs.
// Existing launchers report only a version. New Desktop builds also advertise
// each capability actually reported by the bundled helper.
export const MANAGED_MAP_CAPABILITIES = [
  {
    id: 'pier', mode: 'td', minimum: '0.4.0', feature: 'Whaletail Pier',
    desktopCapability: 'pier-map', files: [PIER_MAP],
  },
  {
    id: 'lasttoll', mode: 'lasttoll', minimum: '0.5.0', feature: 'The Forty-First Answer mission maps',
    desktopCapability: 'lasttoll-maps', files: LAST_TOLL_MAPS,
  },
] as const;

const basicLauncher = { minimum: '0.3.0', feature: 'full custom unit support' };

/** Supply a mode only when the server provides the map for that match. */
export function launcherRequirement(managedMapMode?: CustomGameMode) {
  if (!managedMapMode) return basicLauncher;
  const requirement = MANAGED_MAP_CAPABILITIES.find(entry => entry.mode === managedMapMode);
  if (!requirement) throw new Error('No launcher requirement for this managed map');
  return requirement;
}

export function launcherFeature(minimum: string) {
  if (minimum === basicLauncher.minimum) return basicLauncher.feature;
  return MANAGED_MAP_CAPABILITIES.find(entry => entry.minimum === minimum)?.feature ?? 'all features in this room';
}
