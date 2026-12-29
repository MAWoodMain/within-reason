// The Docker build applies the server patches on a detached Recoil tag.
// Its sync string includes git describe and HEAD (see docs/SOURCES.md).
// Only the audited stock, 11-patch and 12-patch v5 packet layouts are supported.
export function supportedCampaignEngine(header: Buffer) {
  const version = header.subarray(24, 280);
  const end = version.indexOf(0);
  return end > 0 && /^2026\.09\.03(?:-(?:11|12)-g[0-9a-f]{7,40} HEAD)?$/.test(
    version.toString('latin1', 0, end),
  );
}
