import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Lists every file the built game needs, with a content hash, in dist/precache.json, for the
 * installed app's offline copy (public/sw.js): the service worker fetches only what changed.
 * The WAV samples are listed apart: they're only saved where the browser can't decode the Opus
 * copies. Test fixtures in public/dev stay out.
 */
function precacheManifest(): Plugin {
  let outDir = 'dist';
  return {
    name: 'precache-manifest',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const files: Record<string, string> = {}, wav: Record<string, string> = {};
      let bytes = 0;
      const walk = (dir: string) => {
        for (const f of readdirSync(dir)) {
          const p = join(dir, f), rel = relative(outDir, p).split('\\').join('/');
          if (statSync(p).isDirectory()) { if (rel !== 'dev') walk(p); continue; }
          if (rel === 'sw.js' || rel === 'precache.json' || rel === 'og.jpg' || rel.endsWith('.md') || rel.startsWith('critics') || rel.startsWith('assets/critics')) continue;
          const buf = readFileSync(p), hash = createHash('sha1').update(buf).digest('hex').slice(0, 12);
          if (rel.endsWith('.wav')) wav[rel] = hash;
          else { files[rel] = hash; bytes += buf.length; }
        }
      };
      walk(outDir);
      writeFileSync(join(outDir, 'precache.json'), JSON.stringify({ bytes, files, wav }));
    },
  };
}

// critics.html is the Walkman review page (src/review): it isn't part of the game or its offline copy
export default defineConfig({
  base: './',
  // (which version a performance log is from)
  define: { __BUILD__: JSON.stringify((process.env.GITHUB_SHA ?? 'dev').slice(0, 7)) },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, rollupOptions: { input: { main: 'index.html', critics: 'critics.html' } } },
  plugins: [precacheManifest()],
});
