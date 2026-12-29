import { isDesktopClient, launcherRequirement, MANAGED_MAP_CAPABILITIES } from '@within-reason/shared';

export const MIN_RECOMMENDED_LAUNCHER_VERSION = launcherRequirement().minimum;

function parseSemverTriplet(version: string | null): [number, number, number] | null {
  if (!version) {
    return null;
  }
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isLauncherVersionOutdated(
  version: string | null,
  minVersion = MIN_RECOMMENDED_LAUNCHER_VERSION,
): boolean {
  const parsed = parseSemverTriplet(version);
  const minParsed = parseSemverTriplet(minVersion);
  if (!parsed || !minParsed) {
    return true;
  }
  for (let i = 0; i < 3; i += 1) {
    if (parsed[i] !== minParsed[i]) {
      return parsed[i] < minParsed[i];
    }
  }
  return false;
}

// A server advertises only the capabilities it uses. Earlier Desktop releases
// shipped Whaletail Pier support but reported no helper details. The advisory
// notice must never grant a launch or bypass a campaign access check.
export function clientCompatibility(userAgent = ''): { missingDesktopFeatures?: string[] } {
  if (!isDesktopClient(userAgent)) return {};
  const products = new Set(userAgent.split(/\s+/));
  const version = /(?:^|\s)WithinReasonLauncher\/(\S+)/.exec(userAgent)?.[1];
  const supports = (id: string) => products.has(`WithinReasonFeatures/${id}`);
  const missingDesktopFeatures: string[] = [];
  for (const { desktopCapability, minimum, feature } of MANAGED_MAP_CAPABILITIES) {
    if (version === undefined && desktopCapability === 'pier-map') continue;
    if (!supports(desktopCapability) || (version && isLauncherVersionOutdated(version, minimum))) {
      missingDesktopFeatures.push(`You need launcher ${minimum} or newer for ${feature}.`);
    }
  }
  if (!supports('mode-profiles-v2')) {
    missingDesktopFeatures.push('Scavenger Siege and Last Toll share Regular settings when using separate game profiles.');
  }
  return missingDesktopFeatures.length ? { missingDesktopFeatures } : {};
}
