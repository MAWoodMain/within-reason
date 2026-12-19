import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@within-reason/shared': path.resolve(rootDir, 'shared/src/types.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['server/tests/**/*.test.ts', 'web/tests/**/*.test.ts'],
  },
});
