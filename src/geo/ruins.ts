import type { Building, MapData } from './mapdata';
import { bounds, minRect, pointInRing, ringArea, ringCentroid, type Pts } from './geom';

// What's left of old places. The map says a good deal about them: which outlines are ruins and often
// what they were (a temple, a stoa, a theatre, a tomb), the plans of walls, single columns, standing
// stones, burial mounds, and the grounds of the site itself. None of it is an ordinary building, so
// it's taken out from among them here, and built by world/venues/ruins.ts.

export type RuinKind =
  /** a lump of masonry, or a wall drawn as its plan */
  | 'mass'
  /** a room or a house: walls round a floor, no roof */
  | 'shell'
  /** only the footings */
  | 'floor'
  | 'temple' | 'stoa' | 'theatre' | 'amphi' | 'arch' | 'tomb' | 'column'
  /** a stepped platform (Mesoamerica's temples and altars) */
  | 'steps'
  /** two long banks with an alley between, for the ball game */
  | 'ballcourt'
  /** a floor with rows of columns over it */
  | 'hall'
  | 'stone' | 'mound';
export type Hand = 'greek' | 'roman' | 'maya' | 'old';
export interface Ruin { kind: RuinKind; outer: Pts; holes: Pts[]; x: number; z: number; area: number; name?: string; hand: Hand; /** metres, if the map says */ h?: number; /** still standing, more or less (0..1) */ whole: number }
/** the grounds of a site */
export interface Site { outer: Pts; holes: Pts[]; area: number; name?: string; /** a park, a field: grass stays on it */ green?: boolean; /** one house or hall in a bigger site */ room?: boolean }

type Tags = Record<string, string>;
const no = (v?: string) => !v || v === 'no';
const num = (v?: string) => { const n = parseFloat(v ?? ''); return isFinite(n) && n > 0 ? n : undefined; };
/** everything the map says it was */
const was = (t: Tags) => `${t.ruins ?? ''} ${t.ruin_type ?? ''} ${t.archaeological_site ?? ''} ${t.historic ?? ''} ${t.building ?? ''} ${t['building:part'] ?? ''} ${t.man_made ?? ''}`.toLowerCase();
const STILL_USED = /^(church|cathedral|chapel|mosque|synagogue|monastery|castle|palace|hotel|museum|apartments|office|retail|commercial|school|university|public|civic|government)$/;

const STOA = /^(stoa|στο[άα]) /i;
/** old enough to be built as what's left of it? (a building in use with a history isn't) */
export function isRuin(t: Tags): boolean {
  if (/^(triumphal_arch|quadrifrons)$/.test(t.building ?? '') || STOA.test(t['name:en'] ?? t.name ?? '') && !no(t.building)) return true;
  if (!no(t.ruins) || t.building === 'ruins' || t.historic === 'ruins' || /^(collapsed)$/.test(t.building ?? '')) return true;
  if (/^(column|pillar|pilar|stone|tomb|temple|stoa|odeon)$/.test(t.historic ?? '') || t.man_made === 'column' || /^(column|pillar|temple)$/.test(t.building ?? '') && !!t.historic) return !t.amenity || t.amenity === 'theatre' || !no(t.ruins);
  return t.historic === 'archaeological_site' && !no(t.building) && !STILL_USED.test(t.building!) && !t.amenity && !t.shop;
}
function handOf(t: Tags, home: Hand): Hand {
  const c = (t['historic:civilization'] ?? '').toLowerCase();
  return /greek|helladic|mycen|minoan|cyclad/.test(c) ? 'greek' : /roman|etrusc|byzant/.test(c) ? 'roman' : /maya|aztec|toltec|zapotec|olmec|teotihuac|mexica|inca/.test(c) ? 'maya' : /prehist|neolith|celt|megalith/.test(c) ? 'old' : home;
}
/** who built the old things hereabouts, where the map doesn't say */
export function homeHand(lat: number, lon: number): Hand {
  if (lon > 19.3 && lon < 29.8 && lat > 34.5 && lat < 41.5) return 'greek';
  if (lat > -25 && lat < 23.5 && lon > -112 && lon < -60) return 'maya';
  return lat > 28 && lat < 50 && lon > -10 && lon < 45 ? 'roman' : 'old';
}

export function ruinOf(t: Tags, ring: Pts, holes: Pts[], home: Hand): Ruin {
  const k = was(t), area = Math.abs(ringArea(ring)), [x, z] = ringCentroid(ring), hand = handOf(t, home), h = num(t.height), named = !!(t.name || t.tourism);
  const r = minRect(ring), thick = area / Math.max(0.1, r.hl + r.hw), solid = area - holes.reduce((s, o) => s + Math.abs(ringArea(o)), 0);
  let kind: RuinKind, whole = 0.3;
  if (/column|pillar|pilar/.test(k) && area < 12) { kind = 'column'; whole = h ? (h > 3 ? 1 : 0) : 0.5; }
  else if (/tumulus|barrow/.test(k)) kind = 'mound';
  else if (/\bstone\b|menhir|megalith/.test(k) || t.natural === 'stone') kind = 'stone';
  else if (/amphitheat/.test(k)) kind = 'amphi';
  else if (/theatre|theater|odeon|bouleut/.test(k) || t.amenity === 'theatre') kind = 'theatre';
  else if (/triumphal_arch|quadrifrons|\barch\b/.test(k) || /^(arco|arch|arc) /i.test(t['name:en'] ?? t.name ?? '') && area < 400) { kind = area > 12 && r.hl > 2.2 ? 'arch' : 'mass'; whole = 1; }
  // (a gateway of columns is built like a small temple)
  else if (/gate/.test(t.ruins ?? '') && hand === 'greek' && area > 60) { kind = 'temple'; whole = 1; }
  else if (/stoa/.test(k) || STOA.test(t['name:en'] ?? t.name ?? '')) { kind = 'stoa'; whole = !no(t.building) ? 1 : 0.35; }
  else if (/temple/.test(k) && area > 40 || /^(temple|tempio|templo|ναός|ναος)\b/i.test(t['name:en'] ?? t.name ?? '') && area > 40) { kind = hand === 'maya' ? 'steps' : 'temple'; whole = !no(t.building) && named && !/crepidoma/.test(k) && !/old|archaic|αρχα/i.test(`${t['name:en'] ?? ''}${t.name ?? ''}`) ? 1 : /crepidoma/.test(k) ? 0 : 0.3; }
  else if (/tomb|mausol/.test(k)) { kind = 'tomb'; whole = 0.7; }
  else if (hand === 'maya' && area > 200 && /pelota|ball ?court|ballgame/i.test(`${t.name ?? ''} ${t['name:en'] ?? ''}`)) kind = 'ballcourt';
  else if (area > 300 && /column|colonnad/i.test(`${t.name ?? ''} ${t['name:en'] ?? ''}`)) kind = 'hall';
  else if (hand === 'maya' && area > 25) kind = area > 4000 && no(t.building) ? 'floor' : 'steps';
  else if (no(t.building) && no(t['building:part'])) kind = area < 14 ? 'mass' : area < 90 && !holes.length ? 'shell' : 'floor';
  // (its plan is the walls themselves, or it's the room they were round)
  else kind = holes.length && solid < area * 0.62 || thick < 2.6 || area < 14 ? 'mass' : 'shell';
  return { kind, outer: ring, holes, x, z, area, name: t.name, hand, h: h && Math.min(h, 60), whole };
}
/** a single point: a column, a stone, a mound */
export function ruinAt(t: Tags, x: number, z: number, home: Hand): Ruin | null {
  const k = was(t), hand = handOf(t, home), ring = (r: number, n = 8) => { const o: Pts = []; for (let i = 0; i < n; i++) o.push(x + Math.cos((i / n) * 6.2832) * r, z - Math.sin((i / n) * 6.2832) * r); return o; };
  const make = (kind: RuinKind, r: number, whole: number): Ruin => ({ kind, outer: ring(r), holes: [], x, z, area: Math.PI * r * r, name: t.name, hand, h: num(t.height), whole });
  const d = num(t.diameter) ?? num(t.width);
  if (t.man_made === 'column' || /^(pillar|pilar|column)$/.test(t.historic ?? '')) return make('column', d ? Math.min(1.2, d / 2) : 0.3, 0.5);
  if (/tumulus|barrow/.test(k)) return make('mound', d ? Math.min(30, d / 2) : 9, 0);
  if (/menhir|standing_stone/.test(`${k} ${t.megalith_type ?? ''}`) || t.natural === 'stone' && t.historic) return make('stone', 0.7, 1);
  return null;
}

/** is this wall an old one by its own account? */
export const oldWall = (t: Tags) => !no(t.ruins) || /^(ruins|archaeological_site|citywalls|city_wall)$/.test(t.historic ?? '') || t.barrier === 'city_wall';

const BIG = 9000;
/**
 * Sort out what's old once everything's been read: ruins taken from among the buildings (but not one
 * drawn in 3D parts, which is built from those), plain buildings and walls on the grounds of a site
 * counted with it, and nothing built twice where the map has both an outline and what's in it.
 */
export function settleRuins(md: MapData, old: Map<Building, Ruin>, walls: Map<object, boolean>) {
  const { sites, ruins } = md.old;
  // the grounds: the smallest that has a place in it says what's there
  sites.sort((a, b) => a.area - b.area);
  const box = sites.map((s) => bounds(s.outer)), on = (x: number, z: number) => sites.find((s, i) => x >= box[i].minX && x <= box[i].maxX && z >= box[i].minZ && z <= box[i].maxZ && pointInRing(x, z, s.outer) && !s.holes.some((h) => pointInRing(x, z, h)));
  sites.forEach((s) => { const [x, z] = ringCentroid(s.outer), up = sites.find((o) => o.area > s.area * 1.5 && pointInRing(x, z, o.outer)); s.room = !!up && s.area < 5000; });
  // (a site that's really a town, or the whole of its old centre, has people living in it)
  const lived = new Map<Site, number>(), stand = new Map<Site, number>();
  const spot = new Map<Building, Site | undefined>();
  for (const b of md.buildings) { if (b.part) continue; const [x, z] = ringCentroid(b.outer), s = on(x, z); spot.set(b, s); if (!s) continue; stand.set(s, (stand.get(s) ?? 0) + 1); if (b.tagged || /^(apartments|house|retail|office|hotel|commercial|residential)$/.test(b.kind ?? '')) lived.set(s, (lived.get(s) ?? 0) + 1); }
  const dead = (s: Site | undefined) => !!s && (lived.get(s) ?? 0) < Math.max(3, (stand.get(s) ?? 0) * 0.3);
  const parts = md.buildings.filter((b) => b.part && !old.has(b)).map((b) => ({ b, c: ringCentroid(b.outer) }));
  const kept: Building[] = [], gone = new Set<Building>(), shows = ruins.filter((r) => /^(theatre|amphi|temple)$/.test(r.kind));
  for (const b of md.buildings) {
    let r = old.get(b);
    const bb = r && bounds(b.outer);
    // built from its parts, if it has any that stand up
    // (a temple stands better as one than as the blocks it's been drawn in: only their height's wanted)
    if (r && !b.part && (r.kind === 'steps' || r.whole >= 1 && (r.kind === 'temple' || r.kind === 'stoa'))) { const own = parts.filter(({ c }) => c[0] > bb!.minX && c[0] < bb!.maxX && c[1] > bb!.minZ && c[1] < bb!.maxZ && pointInRing(c[0], c[1], b.outer)); for (const p of own) { gone.add(p.b); r.h = Math.max(r.h ?? 0, Math.min(40, p.b.height || 0)) || undefined; } }
    else if (r && !b.part && parts.some(({ b: p, c }) => c[0] > bb!.minX && c[0] < bb!.maxX && c[1] > bb!.minZ && c[1] < bb!.maxZ && p.height > 2 && pointInRing(c[0], c[1], b.outer))) r = undefined;
    // a plain outline in among them, with nothing said about it: another of them
    if (!r && !b.part && !b.traced && b.kind === 'yes' && !b.tagged && !b.use && !b.inside && (!b.landmark || !b.name) && dead(spot.get(b)) && !spot.get(b)!.green) {
      const [x, z] = ringCentroid(b.outer); r = ruinOf({ building: 'yes', ...(b.name ? { name: b.name } : {}) }, b.outer, b.holes, md.old.home); r.x = x; r.z = z;
    }
    if (r) ruins.push(r); else if (!(b.traced && dead(spot.get(b)))) kept.push(b);
  }
  // (nor is there a hut in the middle of the seats)
  shows.push(...ruins.filter((r) => /^(theatre|amphi|temple)$/.test(r.kind)));
  md.buildings = kept.filter((b) => { if (gone.has(b)) return false; if (b.part || b.tagged || b.name || b.area > 600) return true; const [x, z] = ringCentroid(b.outer); return !shows.some((r) => r.area > b.area * 3 && pointInRing(x, z, r.outer) && !r.holes.some((h) => pointInRing(x, z, h))); });
  for (const w of md.barriers) {
    if (w.kind === 'city_wall') { const i = (w.pts.length >> 2) * 2, s = on(w.pts[i], w.pts[i + 1]); w.old = 'city'; w.whole = !dead(s) || !!s!.green; continue; }
    if (!/^(wall|retaining_wall|yes)$/.test(w.kind)) continue;
    const n = w.pts.length, i = (n >> 2) * 2, s = on((w.pts[i] + w.pts[(i + 2) % n]) / 2, (w.pts[i + 1] + w.pts[(i + 3) % n]) / 2);
    if (walls.get(w) || dead(s) && !s!.green) w.old = 'wall';
  }
  // an outline with its columns or its walls mapped inside it is only the floor they stand on
  const posts = ruins.filter((r) => r.kind === 'column'), bits = ruins.filter((r) => r.kind === 'mass' || r.kind === 'stone'), lines = md.barriers.filter((w) => w.old);
  for (const r of ruins) {
    if (!/^(temple|stoa|shell|floor|hall|theatre)$/.test(r.kind) || r.area < 20) continue;
    const b = bounds(r.outer), has = (x: number, z: number) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && pointInRing(x, z, r.outer);
    if ((r.kind === 'temple' || r.kind === 'stoa' || r.kind === 'hall') && posts.filter((p) => has(p.x, p.z)).length > 3) r.whole = -1;
    else if (r.kind !== 'temple' && r.kind !== 'stoa' && r.kind !== 'hall' && (bits.filter((p) => p !== r && has(p.x, p.z)).length > 3 || lines.filter((w) => has((w.pts[0] + w.pts[2]) / 2, (w.pts[1] + w.pts[3]) / 2)).length > 2)) r.whole = -1;
    if (r.kind === 'floor' && r.area > BIG) { sites.push({ outer: r.outer, holes: r.holes, area: r.area, name: r.name }); r.whole = -2; }
  }
  // (the same thing mapped twice: the one with a height is kept, or both would stand in one another)
  const seen: Ruin[] = [];
  md.old.ruins = ruins.sort((a, b) => (b.h ? 1 : 0) - (a.h ? 1 : 0)).filter((r) => {
    if (r.whole === -2 || !isFinite(r.x)) return false;
    if (/^(column|stone)$/.test(r.kind)) return true;
    if (seen.some((o) => Math.hypot(o.x - r.x, o.z - r.z) < 1 + Math.sqrt(r.area) * 0.08 && Math.abs(o.area - r.area) < r.area * 0.3)) return false;
    seen.push(r); return true;
  });
}
