import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CONTROL_CHAR_RE } from './manifest.js';
import type { ZipEntryInput } from './zipBuilder.js';

let cachedLuacAvailable: boolean | null = null;
function isLuacAvailable(): boolean {
  if (cachedLuacAvailable !== null) {
    return cachedLuacAvailable;
  }
  try {
    execFileSync('luac', ['-v'], { stdio: 'ignore' });
    cachedLuacAvailable = true;
  } catch {
    cachedLuacAvailable = false;
  }
  return cachedLuacAvailable;
}

export function checkLuaSyntaxWithLuac(luaSource: string): string | null {
  if (!isLuacAvailable()) {
    return null;
  }
  try {
    execFileSync('luac', ['-p', '-'], {
      input: luaSource,
      stdio: ['pipe', 'ignore', 'pipe'],
      encoding: 'utf8',
    });
    return null;
  } catch (err) {
    const stderr =
      err && typeof err === 'object' && 'stderr' in err
        ? String((err as { stderr?: unknown }).stderr ?? '').trim()
        : '';
    return stderr || (err instanceof Error ? err.message : String(err));
  }
}

export function collectPackFiles(packDir: string): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (relPath === 'pack.json' || relPath === 'modinfo.lua') {
        continue;
      }
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        entries.push({
          path: relPath,
          data: fs.readFileSync(fullPath),
        });
      }
    }
  };

  walk(packDir, '');
  return entries;
}

export function collectSafeFeatureFiles(
  featureDir: string,
  featureId: string,
): ZipEntryInput[] {
  let realFeatureDir: string;
  try {
    realFeatureDir = fs.realpathSync(featureDir);
  } catch (err) {
    throw new Error(
      `Cannot resolve feature pack "${featureId}" directory: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const realRootPrefix = realFeatureDir.endsWith(path.sep)
    ? realFeatureDir
    : `${realFeatureDir}${path.sep}`;

  const entries: ZipEntryInput[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    dirEntries.sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );

    for (const entry of dirEntries) {
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.name.startsWith('.')) {
        throw new Error(
          `Hidden file or directory "${relPath}" is not allowed in feature pack "${featureId}"`,
        );
      }
      if (
        entry.name === '..' ||
        entry.name.includes('/') ||
        entry.name.includes('\\') ||
        CONTROL_CHAR_RE.test(entry.name)
      ) {
        throw new Error(
          `Unsafe path "${relPath}" in feature pack "${featureId}"`,
        );
      }
      const lowerRel = relPath.toLowerCase();
      if (lowerRel === 'modinfo.lua' || lowerRel === 'pack.json') {
        throw new Error(
          `Forbidden manifest file "${relPath}" in feature pack "${featureId}"`,
        );
      }

      const fullPath = path.join(currentDir, entry.name);
      let resolvedReal: string;
      let stat: fs.Stats;
      try {
        resolvedReal = fs.realpathSync(fullPath);
        stat = fs.statSync(resolvedReal);
      } catch (err) {
        throw new Error(
          `Broken or unreadable symlink/file "${relPath}" in feature pack "${featureId}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      if (
        resolvedReal !== realFeatureDir &&
        !resolvedReal.startsWith(realRootPrefix)
      ) {
        throw new Error(
          `Symlink "${relPath}" escapes feature pack "${featureId}" directory`,
        );
      }

      if (stat.isDirectory()) {
        walk(fullPath, relPath);
      } else if (stat.isFile()) {
        const data = fs.readFileSync(resolvedReal);
        if (lowerRel.endsWith('.lua')) {
          const luaErr = checkLuaSyntaxWithLuac(data.toString('utf8'));
          if (luaErr) {
            throw new Error(
              `Lua syntax check failed for feature "${featureId}" file "${relPath}": ${luaErr}`,
            );
          }
        }
        entries.push({ path: relPath, data });
      }
    }
  };

  walk(featureDir, '');
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (entries.length === 0) {
    throw new Error(`Feature pack "${featureId}" contains no files`);
  }
  return entries;
}
