import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const webDir = path.dirname(fileURLToPath(import.meta.url));

// CI stages verified native installers in the public tree. For local builds
// also pick up this checkout's matching desktop packages, never unpacked apps.
const version = JSON.parse(fs.readFileSync(path.join(webDir, '../desktop/package.json'), 'utf8')).version;
const installers = (['win-x64.exe', 'linux-x86_64.AppImage'] as const).flatMap(suffix => {
  const name = 'Within-Reason-' + version + '-' + suffix;
  const staged = path.join(webDir, 'public/desktop', name);
  const source = fs.existsSync(staged) ? staged : path.join(webDir, '../desktop/dist', name);
  const stat = fs.lstatSync(source, { throwIfNoEntry: false });
  return stat?.isFile() && stat.size > 0 ? [{ name, source, bytes: stat.size, staged: source === staged }] : [];
});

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

// Publish only media referenced by the field guide. Keep source art, Lua,
// manifests and other pack contents out of the public web tree.
function guideMedia(): import('vite').Plugin {
  const media = new Map<string, string>();
  const dir = path.join(webDir, 'src/atlas/custom');
  const collect = (_key: string, value: unknown) => {
    if (typeof value === 'string' && value.startsWith('/atlas-media/')) {
      const name = value.slice('/atlas-media/'.length);
      if (!/^(zzz_\w+|tower-defense)\/(objects3d|unitpics|unittextures|sounds)\/[\w/-]+\.(s3o|png|jpg|ogg|wav|dds)$/i.test(name)) {
        throw new Error('Unexpected guide asset ' + name);
      }
      const source = name.startsWith('tower-defense/') ? name : 'units/' + name;
      media.set(value, path.join(webDir, '../mutators', source));
    }
    return value;
  };
  for (const file of fs.readdirSync(dir).sort()) {
    if (file.startsWith('zzz_') && file.endsWith('.json')) {
      JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'), collect);
    }
  }
  return {
    name: 'field-guide-media',
    writeBundle({ dir = path.join(webDir, 'dist') }) {
      for (const [url, source] of media) {
        const target = path.join(dir, url);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target);
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const source = media.get(req.url ?? '');
        if (!source) return next();
        const mime: Record<string, string> = {
          '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg',
        };
        res.setHeader('Content-Type', mime[path.extname(source)] ?? 'application/octet-stream');
        fs.createReadStream(source).on('error', next).pipe(res);
      });
    },
  };
}

export default defineConfig({
  root: webDir,
  plugins: [guideMedia(), {
    name: 'within-reason-desktop',
    writeBundle() {
      for (const {name, source, staged} of installers) {
        if (staged) continue;
        const out = path.join(webDir, 'dist/desktop');
        fs.mkdirSync(out, {recursive: true});
        fs.copyFileSync(source, path.join(out, name));
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = installers.find(item => req.url === '/desktop/' + item.name);
        if (!match || req.method !== 'GET') return next();
        res.setHeader('Content-Disposition', 'attachment; filename="' + match.name + '"');
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', match.bytes);
        fs.createReadStream(match.source).on('error', next).pipe(res);
      });
    },
  }],
  define: {
    __DESKTOP_INSTALLERS__: JSON.stringify(installers.map(({name, bytes}) => ({name, bytes}))),
    __WITHIN_REASON_GIT_SHA__: JSON.stringify(resolveGitSha()),
  },
  resolve: {
    alias: {
      '@within-reason/shared': path.resolve(webDir, '../shared/src/index.ts'),
    },
  },
  build: {
    // The app's font-src policy permits same-origin files, not data URLs.
    assetsInlineLimit: file => /\.woff2?$/.test(file) ? false : undefined,
    rollupOptions: {
      input: {
        app: path.resolve(webDir, 'index.html'),
        signing: path.resolve(webDir, 'code-signing.html'),
      },
    },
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
