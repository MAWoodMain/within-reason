import type { CustomGameMode } from './gameModes.js';

/** Product tokens are presentation hints only. Never use them for access checks. */
export function isDesktopClient(userAgent: string): boolean {
  return /(?:^|\s)WithinReasonDesktop\/\d+(?:\.\d+)*(?:\s|$)/.test(userAgent);
}

// The existing launcher handshake transmits only the minimum helper version.
// Keep the corresponding player-facing explanation next to each requirement.
const launcherFeatures = [
  { mode: undefined, minimum: '0.3.0', feature: 'full custom unit support' },
  { mode: 'td', minimum: '0.4.0', feature: 'Whaletail Pier' },
  { mode: 'lasttoll', minimum: '0.5.0', feature: 'The Forty-First Answer mission maps' },
] satisfies { mode?: CustomGameMode; minimum: string; feature: string }[];

/** Supply a mode only when the server provides the map for that match. */
export function launcherRequirement(managedMapMode?: CustomGameMode) {
  return launcherFeatures.find(entry => entry.mode === managedMapMode) ?? launcherFeatures[0];
}

export function launcherFeature(minimum: string) {
  return launcherFeatures.find(entry => entry.minimum === minimum)?.feature ?? 'all features in this room';
}
