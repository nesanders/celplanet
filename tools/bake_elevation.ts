// Bakes each menu preset's topography (src/ui/places.ts) into public/presets/<slug>.elev.gz, so a
// preset plays without the elevation tiles (and offline, once the installed app has saved it).
// The heights are sampled from the same Terrarium tiles, through the same code, as the game.
//   npx -y tsx tools/bake_elevation.ts            bake the presets that have no file yet
//   npx -y tsx tools/bake_elevation.ts --all      rebake every preset
//   npx -y tsx tools/bake_elevation.ts shibuya    (re)bake the named ones
// Behind an HTTPS proxy, run it with NODE_USE_ENV_PROXY=1. Elevation tiles: Mapzen Terrarium on
// AWS Open Data (SRTM, NED, GMTED and others; see https://registry.opendata.aws/terrain-tiles/).
import { existsSync, writeFileSync } from 'node:fs';
import { gzipSync, inflateSync } from 'node:zlib';
import { PLACES } from '../src/ui/places';
import { Proj } from '../src/geo/project';
import { encodeGrid, sampleTerrain, tileUrl, type TileImage } from '../src/geo/elevation';
import { TERRAIN_HALF, TERRAIN_STEP } from '../src/config';

/** a non-interlaced 8-bit RGB or RGBA PNG (what the Terrarium tiles are) as RGBA */
function decodePng(buf: Buffer): TileImage {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let o = 8, w = 0, h = 0, ct = 0;
  const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9];
      if (d[8] !== 8 || (ct !== 2 && ct !== 6) || d[12] !== 0) throw new Error(`unsupported PNG (depth ${d[8]}, colour ${ct}, interlace ${d[12]})`);
    } else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(stride * h), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0, b = y ? px[row - stride + x] : 0, c = x >= bpp && y ? px[row - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[row + x] = v & 255;
    }
  }
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = px[i * bpp]; out[i * 4 + 1] = px[i * bpp + 1]; out[i * 4 + 2] = px[i * bpp + 2]; out[i * 4 + 3] = 255;
  }
  return { width: w, data: out };
}

async function tile(z: number, x: number, y: number): Promise<TileImage> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(tileUrl(z, x, y), { signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return decodePng(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}

const args = process.argv.slice(2), all = args.includes('--all'), only = args.filter((a) => !a.startsWith('--'));
const OUT = new URL('../public/presets/', import.meta.url);
let n = 0, bytes = 0;
const failed: string[] = [];
for (const p of PLACES) {
  const file = new URL(`${p.slug}.elev.gz`, OUT);
  if (!all && (only.length ? !only.includes(p.slug) : existsSync(file))) continue;
  try {
    const h = await sampleTerrain(new Proj(p.lat, p.lon), TERRAIN_HALF, TERRAIN_STEP, tile);
    const side = Math.round(Math.sqrt(h.length));
    const gz = gzipSync(encodeGrid(h, side, TERRAIN_HALF, TERRAIN_STEP), { level: 9 });
    writeFileSync(file, gz);
    n++; bytes += gz.length;
    console.log(`${p.slug}: ${(gz.length / 1024).toFixed(0)} KB`);
  } catch (e) {
    console.log(`${p.slug}: FAILED ${(e as Error).message}`);
    failed.push(p.slug);
  }
}
console.log(`${n} baked, ${(bytes / 1e6).toFixed(2)} MB${failed.length ? `; failed: ${failed.join(' ')}` : ''}`);
if (failed.length) process.exit(1);
