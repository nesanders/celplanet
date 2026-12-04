// Downloads the OpenStreetMap data for each menu preset (src/ui/places.ts) from a public Overpass
// mirror, trims it to the tags the game reads, and writes public/presets/<slug>.json.gz.
//   NODE_USE_ENV_PROXY=1 npx -y tsx tools/fetch_presets.ts   (the proxy variable only behind a proxy)
//   npx -y tsx tools/fetch_presets.ts            fetch the presets that have no file yet
//   npx -y tsx tools/fetch_presets.ts shibuya    (re)fetch the named ones
// Requests go one at a time with a pause between them, to be polite to the volunteer servers.
// Map data © OpenStreetMap contributors, ODbL.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { PLACES } from '../src/ui/places';
import { overpassQuery, type OsmData, type OsmElement } from '../src/geo/overpass';

const SERVERS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const KEEP = new Set(('access amenity area barrier bridge building building:colour building:levels building:material building:min_level ' +
  'building:part colour emergency foot height highway historic indoor junction landuse lanes layer leisure level location man_made ' +
  'min_height motor_vehicle name name:en natural office oneway place public_transport railway religion roof:levels service shop ' +
  'sidewalk tourism tunnel type water waterway width').split(' '));
const OUT = new URL('../public/presets/', import.meta.url);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const pt = (g: { lat: number; lon: number } | null) => (g ? { lat: r6(g.lat), lon: r6(g.lon) } : null);

function trimTags(t?: Record<string, string>) {
  if (!t) return undefined;
  const o: Record<string, string> = {};
  let n = 0;
  for (const k in t) if (KEEP.has(k)) { o[k] = t[k]; n++; }
  return n ? o : undefined;
}

function trim(d: OsmData): OsmData {
  const out: OsmElement[] = [];
  for (const e of d.elements) {
    const tags = trimTags(e.tags);
    if (e.type === 'node') { if (tags) out.push({ type: 'node', id: e.id, lat: r6(e.lat), lon: r6(e.lon), tags }); }
    else if (e.type === 'way') out.push({ type: 'way', id: e.id, tags, geometry: e.geometry?.map(pt) });
    else out.push({ type: 'relation', id: e.id, tags, members: e.members.map((m) => ({ type: m.type, ref: m.ref, role: m.role, geometry: m.geometry?.map(pt) })) });
  }
  return { elements: out };
}

async function fetchOne(lat: number, lon: number): Promise<OsmData> {
  const body = new URLSearchParams({ data: overpassQuery(lat, lon) });
  for (let round = 0; round < 3; round++) {
    for (const s of SERVERS) {
      try {
        const r = await fetch(s, { method: 'POST', body, headers: { 'user-agent': 'celplanet-preset-fetcher/1.0 (bundles menu maps for a game)' }, signal: AbortSignal.timeout(120_000) });
        const text = await r.text();
        if (r.ok && text.startsWith('{')) {
          const d = JSON.parse(text) as OsmData;
          // a query that ran out of time still answers 200, with a remark and partial data
          if (Array.isArray(d.elements) && !(d as { remark?: string }).remark) return d;
        }
        console.log(`  ${new URL(s).host}: HTTP ${r.status} ${(/Error<\/strong>: ([^<]{0,80})/.exec(text)?.[1] ?? (text.startsWith('{') ? 'partial answer' : '')).trim()}`);
      } catch (e) { console.log(`  ${new URL(s).host}: ${(e as Error).message}`); }
      await sleep(5000);
    }
    await sleep(30_000);
  }
  throw new Error('no server answered');
}

mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
for (const p of PLACES) {
  const file = new URL(`${p.slug}.json.gz`, OUT);
  if (only.length ? !only.includes(p.slug) : existsSync(file)) continue;
  console.log(`${p.slug} (${p.lat}, ${p.lon})`);
  const d = trim(await fetchOne(p.lat, p.lon));
  const gz = gzipSync(JSON.stringify(d), { level: 9 });
  writeFileSync(file, gz);
  console.log(`  ${d.elements.length} elements, ${(gz.length / 1024).toFixed(0)} KB`);
  await sleep(4000);
}
