// Downloads the OpenStreetMap data for each menu preset (src/ui/places.ts) from a public Overpass
// mirror, trims it to the tags the game reads, and writes public/presets/<slug>.json.gz.
//   npx -y tsx tools/fetch_presets.ts            fetch the presets that have no file yet
//   npx -y tsx tools/fetch_presets.ts --all      refetch every preset (the monthly workflow does this)
//   npx -y tsx tools/fetch_presets.ts shibuya    (re)fetch the named ones
//   npx -y tsx tools/fetch_presets.ts --traced   only look again for buildings the map lacks (--all or names too)
// Buildings OpenStreetMap lacks are added from Overture Maps (src/geo/footprints.ts), so the game
// needn't ask for them and the presets still work offline.
// Behind an HTTPS proxy, run it with NODE_USE_ENV_PROXY=1. Requests go one at a time with pauses,
// to be polite to the volunteer servers. A preset that can't be fetched keeps its old file; the
// run carries on and exits with status 1, listing the failures (also in failures.txt when
// PRESET_FAILURES names that file, for the workflow's alert issue).
// Map data © OpenStreetMap contributors, Overture Maps Foundation, ODbL.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PLACES } from '../src/ui/places';
import { FILLED, tracedBuildings } from '../src/geo/footprints';
import { overpassQuery, type OsmData, type OsmElement } from '../src/geo/overpass';

const SERVERS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const KEEP = new Set(('access aeroway amenity area barrier bridge building building:colour building:levels building:material building:min_level ' +
  'building:part colour emergency foot height highway historic indoor junction landuse lanes layer leisure level location man_made ' +
  'min_height motor_vehicle name name:en natural office oneway place public_transport railway religion roof:levels service shop ' +
  'sidewalk sport tourism tunnel type water waterway width surface smoothness lit roof:shape roof:colour roof:height crane:type tower:type ' +
  'leaf_type leaf_cycle wetland artwork_type material roof:material roof:direction roof:orientation memorial tomb ' +
  'brand operator network route building:architecture roller_coaster roller_coaster:track roller_coaster:type attraction covered playground ' +
  'ruins ruin_type archaeological_site megalith_type historic:civilization diameter ' +
  'piste:type piste:difficulty aerialway aerialway:occupancy content resource substance industrial crane:type seamark:harbour:category power voltage generator:source generator:type generator:place plant:source rotor:diameter ' +
  'golf par ref zoo animal species taxon raceway:corner_number geyser:height castle_type defensive_works generator:output:electricity').split(' '));
const OUT = new URL('../public/presets/', import.meta.url);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const pt = (g: { lat: number; lon: number } | null) => (g ? { lat: r6(g.lat), lon: r6(g.lon) } : null);

function trimTags(t?: Record<string, string>) {
  if (!t) return undefined;
  const o: Record<string, string> = {};
  let n = 0;
  // (a runway's or a stand's number is worth keeping; every road's isn't)
  for (const k in t) if (KEEP.has(k) || (t.aeroway && /^(ref|iata)$/.test(k))) { o[k] = t[k]; n++; }
  return n ? o : undefined;
}

function trim(d: OsmData): OsmData {
  const out: OsmElement[] = [];
  for (const e of d.elements) {
    const tags = trimTags(e.tags);
    if (e.type === 'node') { if (tags) out.push({ type: 'node', id: e.id, lat: r6(e.lat), lon: r6(e.lon), tags }); }
    else if (e.type === 'way') out.push({ type: 'way', id: e.id, tags, geometry: e.geometry?.map(pt) });
    else out.push({ type: 'relation', id: e.id, tags, members: (e.members ?? []).map((m) => ({ type: m.type, ref: m.ref, role: m.role, geometry: m.geometry?.map(pt) })) });
  }
  return { elements: out };
}

/** the server that answered last goes first next time */
let last = 0;

async function fetchOne(lat: number, lon: number): Promise<OsmData> {
  const body = new URLSearchParams({ data: overpassQuery(lat, lon) });
  for (let round = 0; round < 3; round++) {
    for (let k = 0; k < SERVERS.length; k++) {
      const i = (last + k) % SERVERS.length, s = SERVERS[i];
      try {
        const r = await fetch(s, { method: 'POST', body, headers: { 'user-agent': 'celplanet-preset-fetcher/1.0 (bundles menu maps for a game)' }, signal: AbortSignal.timeout(120_000) });
        const text = await r.text();
        if (r.ok && text.startsWith('{')) {
          const d = JSON.parse(text) as OsmData;
          // a query that ran out of time still answers 200, with a remark and partial data
          if (Array.isArray(d.elements) && !(d as { remark?: string }).remark) { last = i; return d; }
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
const args = process.argv.slice(2), all = args.includes('--all'), only = args.filter((a) => !a.startsWith('--'));
const justTraced = args.includes('--traced');
const failed: string[] = [];
let changed = 0;
for (const p of PLACES) {
  const file = new URL(`${p.slug}.json.gz`, OUT);
  const had = existsSync(file);
  if (!all && (only.length ? !only.includes(p.slug) : had && !justTraced)) continue;
  console.log(`${p.slug} (${p.lat}, ${p.lon})`);
  try {
    const text = had ? gunzipSync(readFileSync(file)).toString() : '';
    const d: OsmData = justTraced && had ? { elements: (JSON.parse(text) as OsmData).elements.filter((e) => e.tags?.traced !== 'yes') } : trim(await fetchOne(p.lat, p.lon));
    // (left out, the game looks for them itself)
    try {
      const add = await tracedBuildings(p.lat, p.lon, AbortSignal.timeout(60_000));
      for (const e of add) d.elements.push(e);
      d.filled = FILLED;
      console.log(`  ${add.length} buildings the map lacks`);
    } catch (e) { if (justTraced) throw e; console.log(`  no traced buildings: ${(e as Error).message}`); }
    // a stable order, so an unchanged square writes an identical file
    d.elements.sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
    const json = JSON.stringify(d);
    const old = text;
    // a square doesn't lose half its map in a month: a much smaller answer is a broken server
    const oldN = old ? (JSON.parse(old) as OsmData).elements.length : 0;
    if (d.elements.length < oldN * 0.6) throw new Error(`only ${d.elements.length} elements, had ${oldN}`);
    if (json === old) console.log(`  unchanged (${d.elements.length} elements)`);
    else {
      const gz = gzipSync(json, { level: 9 });
      writeFileSync(file, gz);
      changed++;
      console.log(`  ${d.elements.length} elements${oldN ? ` (was ${oldN})` : ''}, ${(gz.length / 1024).toFixed(0)} KB`);
    }
  } catch (e) {
    console.log(`  FAILED: ${(e as Error).message}`);
    failed.push(`${p.slug}: ${(e as Error).message}`);
  }
  await sleep(justTraced ? 300 : 4000);
}
console.log(`${changed} updated, ${failed.length} failed`);
if (process.env.PRESET_FAILURES) writeFileSync(process.env.PRESET_FAILURES, failed.join('\n'));
if (failed.length) process.exit(1);
