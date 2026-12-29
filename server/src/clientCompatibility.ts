import { isDesktopClient, isLauncherVersionOutdated, MANAGED_MAP_CAPABILITIES } from '@within-reason/shared';

export { MIN_RECOMMENDED_LAUNCHER_VERSION, isLauncherVersionOutdated } from '@within-reason/shared';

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
