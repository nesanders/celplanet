// The monthly refresh of the presets' maps, kept out of git: each one is a release with a single file
// on it (preset-maps.tar.gz: every map that differs from the one committed), and only the newest few
// stay. The committed maps are what's underneath: what the site falls back on, and what new presets add.
//   node tools/preset_maps.mjs apply <dir>   lay an unpacked refresh over public/presets
//   node tools/preset_maps.mjs pack <dir> [last]   gather what differs from what's committed into <dir>;
//                                              prints "changed" if that isn't what's in `last` already
// A map that has been committed again since a refresh was made is newer than it, and is left alone.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), MAPS = 'public/presets';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const named = (f) => /^[\w-]+\.(json|elev)\.gz$/.test(f);
/** the map as committed ('' if it isn't) */
const committed = (f) => {
  try { return sha(execFileSync('git', ['show', `HEAD:${MAPS}/${f}`], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return ''; }
};
const manifest = (dir) => { const f = join(dir, 'manifest.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).maps : {}; };

const [, , what, dir, last] = process.argv;
if (what === 'apply') {
  let n = 0, older = 0;
  for (const [f, m] of Object.entries(manifest(dir))) {
    if (!named(f) || !existsSync(join(dir, f))) continue;
    if (sha(readFileSync(join(dir, f))) !== m.is) throw new Error(`${f} isn't what the list says it is`);
    if (committed(f) !== m.over) { older++; continue; }
    copyFileSync(join(dir, f), join(ROOT, MAPS, f)); n++;
  }
  console.log(`${n} refreshed maps laid over the committed ones${older ? `, ${older} left (committed since)` : ''}`);
} else if (what === 'pack') {
  mkdirSync(dir, { recursive: true });
  const maps = {};
  for (const f of readdirSync(join(ROOT, MAPS)).filter(named).sort()) {
    const is = sha(readFileSync(join(ROOT, MAPS, f))), over = committed(f);
    if (is === over) continue;
    maps[f] = { is, over }; copyFileSync(join(ROOT, MAPS, f), join(dir, f));
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ maps }, null, 1));
  console.error(`${Object.keys(maps).length} maps differ from the committed ones`);
  console.log(JSON.stringify(maps) === JSON.stringify(last ? manifest(last) : {}) ? 'same' : 'changed');
} else { console.error('apply <dir> | pack <dir> [last]'); process.exit(2); }
