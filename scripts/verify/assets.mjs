import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveAssetCacheDir() {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

export function detectNullAiVersion(engineDir) {
  const dir = path.join(engineDir, 'AI', 'Skirmish', 'NullAI');
  if (!fs.existsSync(dir)) return '0.1';
  const versions = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  return versions[0] ?? '0.1';
}

// Keep real directories for AI logs and caches. Only link the immutable files.
export function linkReadOnlyTree(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      linkReadOnlyTree(srcPath, dstPath);
    } else if (!fs.existsSync(dstPath)) {
      fs.symlinkSync(srcPath, dstPath, 'file');
    }
  }
}

// Merge installed and cached assets, preferring installed entries with the same name.
export function linkReadOnlyDataDir(barDataDir, assetCacheDir, runDir, dirName) {
  const src = path.join(barDataDir, dirName);
  const cacheSrc = path.join(assetCacheDir, dirName);
  const dst = path.join(runDir, dirName);

  const hasSrc = fs.existsSync(src);
  const hasDistinctCache =
    path.resolve(cacheSrc) !== path.resolve(src) && fs.existsSync(cacheSrc);

  if (!hasSrc && !hasDistinctCache) {
    return;
  }

  if (hasSrc && !hasDistinctCache) {
    fs.symlinkSync(src, dst, 'dir');
    return;
  }

  fs.mkdirSync(dst, { recursive: true });
  if (hasSrc) {
    for (const entry of fs.readdirSync(src)) {
      fs.symlinkSync(path.join(src, entry), path.join(dst, entry));
    }
  }
  if (hasDistinctCache) {
    for (const entry of fs.readdirSync(cacheSrc)) {
      const target = path.join(dst, entry);
      if (!fs.existsSync(target)) {
        fs.symlinkSync(path.join(cacheSrc, entry), target);
      }
    }
  }
}
