import { isDesktopClient } from '@within-reason/shared';

// Every published Desktop identifies itself as WithinReasonDesktop/1, regardless
// of release number. Add one WithinReasonFeatures/<id> product token in the app
// for each new native capability and describe the fallback here. Keep these
// advisory checks independent of launch-time validation in the native helper.
const desktopFeatures = new Map([
  ['lasttoll-maps', 'The Forty-First Answer needs a newer launcher to load its mission maps.'],
  ['mode-profiles-v2', 'Scavenger Siege and Last Toll share Regular settings when using separate game profiles.'],
]);

export function clientCompatibility(userAgent = ''): { missingDesktopFeatures?: string[] } {
  if (!isDesktopClient(userAgent)) return {};
  const products = new Set(userAgent.split(/\s+/));
  const missingDesktopFeatures = Array.from(desktopFeatures)
    .filter(([id]) => !products.has(`WithinReasonFeatures/${id}`))
    .map(([, explanation]) => explanation);
  return missingDesktopFeatures.length ? { missingDesktopFeatures } : {};
}
