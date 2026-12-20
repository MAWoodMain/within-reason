import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const webDir = path.dirname(fileURLToPath(import.meta.url));

function resolveGitSha(): string {
  const fromEnv = process.env.VITE_GIT_SHA?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  try {
    return execSync('git rev-parse HEAD', {
      cwd: path.resolve(webDir, '..'),
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .trim();
  } catch {
    return 'master';
  }
}

export default defineConfig({
  root: webDir,
  define: {
    __WITHIN_REASON_GIT_SHA__: JSON.stringify(resolveGitSha()),
  },
  resolve: {
    alias: {
      '@within-reason/shared': path.resolve(webDir, '../shared/src/index.ts'),
    },
  },
  build: {
    outDir: path.resolve(webDir, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/downloads': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
});
