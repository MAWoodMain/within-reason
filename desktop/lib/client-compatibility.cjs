'use strict';

// Only public protocol identifiers belong on lobby requests. Do not send local
// paths, machine identifiers, game settings or unvalidated helper output.
function desktopProducts(info, profiles) {
  const product = 'WithinReasonDesktop/1';
  if (!info || typeof info.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(info.version)
      || !Array.isArray(info.capabilities)) return product + ' WithinReasonLauncher/unknown';
  const features = new Set(info.capabilities.filter(id =>
    typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id)));
  if (!['scav', 'lasttoll'].every(id => profiles.some(profile => profile.id === id))) {
    features.delete('mode-profiles-v2');
  }
  return [product, 'WithinReasonLauncher/' + info.version,
    ...Array.from(features, id => 'WithinReasonFeatures/' + id)].join(' ');
}

module.exports = { desktopProducts };
