// Airports: runways, taxiways, aprons, stands and jet bridges as the map has them, joined up with a
// table of the world's bigger runways (public/globe/runways.bin, tools/build_airports.py). A square
// mile rarely holds a whole runway, and the map is cut off at its edge; the table has both ends of
// each, so planes know where they're really going, over squares miles from the airport too.

import type { Proj } from './project';
import type { MapData } from './mapdata';
import { bounds, clipLine, clipRing, pointInRing, RingIndex, ringArea, ringCentroid, segDist, type Pts } from './geom';

export interface Runway {
  /** its two ends, on past the square's edge; and the number painted at each (landing over a towards b, then the other way) */
  ax: number; az: number; bx: number; bz: number; na: string; nb: string;
  width: number;
  /** how far the landing threshold is set in from either end */
  da: number; db: number;
  /** grass, gravel or dirt */
  soft: boolean;
  /** at a big airport; one with airline flights */
  large: boolean; busy: boolean;
  /** some of it is in the square; the map has it */
  here: boolean; mapped: boolean;
}
export interface Stand {
  /** the way in, ending where the nose wheel stops; `ang` the way it faces then (three.js yaw: +z towards +x) */
  pts: Pts; ang: number; ref?: string;
  /** mapped as a point: which way it faces is a guess */
  point?: boolean;
}
export interface Taxiway { pts: Pts; width: number; ref?: string; /** painted across an apron, with no edges of its own */ lane: boolean }
export interface Aero {
  runways: Runway[]; taxiways: Taxiway[]; aprons: { outer: Pts; holes: Pts[] }[]; stands: Stand[];
  bridges: Pts[]; gates: [number, number][]; holds: [number, number][]; socks: [number, number][]; pads: { x: number; z: number; r: number }[];
  towers: { x: number; z: number; h: number; r: number }[]; grounds: Pts[];
  /** control towers the map doesn't say are: untyped towers on airport ground */
  maybe: { x: number; z: number; h: number; r: number }[];
  /** the name, and the letters pilots and tickets know it by */
  name?: string; code?: string;
}
export const noAero = (): Aero => ({ runways: [], taxiways: [], aprons: [], stands: [], bridges: [], gates: [], holds: [], socks: [], pads: [], towers: [], grounds: [], maybe: [] });

type Tags = Record<string, string>;
const metres = (v: string | undefined) => { const n = parseFloat(v ?? ''); return isFinite(n) ? (/'|ft/.test(v!) ? n * 0.3048 : n) : NaN; };
const SOFT = /^(grass|gravel|dirt|ground|earth|unpaved|sand|compacted|fine_gravel|turf|clay|snow|ice)$/;
export const isControl = (t: Tags) => /^(aircraft_control|airport_control|control)$/.test(t['tower:type'] ?? '') || /^(tower|control_tower)$/.test(t.aeroway ?? '') || t.service === 'aircraft_control' || (t.man_made === 'tower' && /control tower|\bATCT?\b/i.test(t.name ?? ''));

/** a runway way as mapped, before it's joined up with the rest of itself */
export interface Strip { pts: Pts; ref?: string; width: number; soft: boolean; /** which ends are the way's own, not where the download was cut */ own: [boolean, boolean] }

/** anything about an airport in this element's tags goes in `a`; true if that's all it was */
export function readAero(a: Aero, strips: Strip[], t: Tags, pts: Pts, closed: boolean, cut: [boolean, boolean], half: number): boolean {
  const k = t.aeroway ?? '', x = pts[0], z = pts[1], inside = Math.abs(x) < half && Math.abs(z) < half;
  if (pts.length === 2) {
    if (!inside) return !!k;
    if (k === 'gate') a.gates.push([x, z]);
    else if (k === 'parking_position') a.stands.push({ pts: [x, z], ang: NaN, ref: t.ref, point: true });
    else if (k === 'holding_position') a.holds.push([x, z]);
    else if (k === 'windsock') a.socks.push([x, z]);
    else if (k === 'helipad') a.pads.push({ x, z, r: 6 });
    return /^(gate|parking_position|holding_position|windsock|helipad|navigationaid|threshold|turn_pad|runway|taxiway)$/.test(k);
  }
  if (k === 'aerodrome' && t.name) { a.name ??= t.name; a.code ??= t.iata; }
  if (!k || t.disused === 'yes' || t.abandoned === 'yes') return false;
  if (k === 'runway' || k === 'stopway') {
    if (closed) { return true; }
    if (k === 'runway') strips.push({ pts, ref: t.ref, width: metres(t.width), soft: SOFT.test(t.surface ?? ''), own: [!cut[0], !cut[1]] });
    return true;
  }
  if (k === 'taxiway' || k === 'taxilane') {
    if (closed && t.area === 'yes') return true;
    const w = metres(t.width);
    for (const p of clipLine(pts, half)) if (p.pts.length >= 4) a.taxiways.push({ pts: p.pts, width: isFinite(w) ? Math.min(60, Math.max(5, w)) : NaN, ref: t.ref, lane: k === 'taxilane' });
    return true;
  }
  if (k === 'parking_position' && !closed) { if (inside && Math.abs(pts[pts.length - 2]) < half && Math.abs(pts[pts.length - 1]) < half) a.stands.push({ pts, ang: NaN, ref: t.ref }); return true; }
  if (k === 'jet_bridge' && !closed) { if (inside) a.bridges.push(pts); return true; }
  if (k === 'holding_position') { if (inside) a.holds.push([(x + pts[pts.length - 2]) / 2, (z + pts[pts.length - 1]) / 2]); return true; }
  return false;
}

/** the closed outlines (as addPolygon sees them): true if that's all it was */
export function readAeroArea(a: Aero, t: Tags, ring: Pts, holes: Pts[]): boolean {
  const k = t.aeroway ?? '';
  if (k === 'aerodrome') { a.grounds.push(ring); if (t.name) { a.name ??= t.name; a.code ??= t.iata; } return true; }
  if (k === 'apron') { a.aprons.push({ outer: ring, holes }); return true; }
  if (k === 'helipad' && !t.building) { const [x, z] = ringCentroid(ring); a.pads.push({ x, z, r: Math.min(14, Math.max(4, Math.sqrt(Math.abs(ringArea(ring)) / Math.PI))) }); return true; }
  return /^(runway|taxiway|taxilane|stopway|parking_position)$/.test(k) && !t.building;
}

/** the table of runways: how many near a place, as the numbers in its records */
export interface Listed { lat1: number; lon1: number; lat2: number; lon2: number; da: number; db: number; width: number; flags: number }
let table: Promise<DataView | null> | null = null;
export async function runwaysNear(lat: number, lon: number, km = 16): Promise<Listed[]> {
  table ??= fetch('globe/runways.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b && b.byteLength % 22 === 0 ? new DataView(b) : null)).catch(() => null);
  const d = await table;
  if (!d) { table = null; return []; } // (offline the first time: ask again for the next square)
  const out: Listed[] = [], n = d.byteLength / 22, dLat = km / 111, dLon = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180)), at = (i: number) => d.getInt32(i * 22, true) / 1e6;
  let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (at(m) < lat - dLat - 0.06) lo = m + 1; else hi = m; }
  for (let i = lo; i < n && at(i) < lat + dLat + 0.06; i++) {
    const o = i * 22, g = (k: number) => d.getInt32(o + k * 4, true) / 1e6, lon1 = g(1), off = (((lon1 - lon) % 360) + 540) % 360 - 180;
    if (Math.abs(off) > dLon + 0.06) continue;
    out.push({ lat1: g(0), lon1, lat2: g(2), lon2: g(3), da: d.getUint16(o + 16, true), db: d.getUint16(o + 18, true), width: d.getUint8(o + 20), flags: d.getUint8(o + 21) });
  }
  return out;
}

const wrap2 = (d: number) => ((((Math.round(d / 10) - 1) % 36) + 36) % 36) + 1;
/** the number at the end you'd land over flying this way: its bearing in tens of degrees */
const numberOf = (dx: number, dz: number) => String(wrap2((Math.atan2(dx, -dz) * 180) / Math.PI)).padStart(2, '0');

/** the runways as mapped, and as listed, made one; the taxiways, stands and towers sorted out */
export function settleAero(md: MapData, strips: Strip[], listed: Listed[], proj: Proj) {
  const a = md.aero, half = md.half;
  // the mapped pieces of one runway, end to end: same line, nearly touching
  type Line = { x: number; z: number; ux: number; uz: number; s0: number; s1: number; own0: boolean; own1: boolean; ref?: string; width: number; soft: boolean };
  const lines: Line[] = [];
  for (const s of strips.sort((p, q) => q.pts.length - p.pts.length)) {
    const p = s.pts, n = p.length, dx = p[n - 2] - p[0], dz = p[n - 1] - p[1], L = Math.hypot(dx, dz);
    if (L < 60) continue;
    const l = lines.find((o) => {
      if (Math.abs(o.ux * dx + o.uz * dz) < L * 0.998) return false;
      const off = (x: number, z: number) => Math.abs(-(x - o.x) * o.uz + (z - o.z) * o.ux), at = (x: number, z: number) => (x - o.x) * o.ux + (z - o.z) * o.uz, t0 = at(p[0], p[1]), t1 = at(p[n - 2], p[n - 1]);
      return off(p[0], p[1]) < 12 && off(p[n - 2], p[n - 1]) < 12 && Math.max(t0, t1) > o.s0 - 40 && Math.min(t0, t1) < o.s1 + 40;
    });
    if (!l) { lines.push({ x: p[0], z: p[1], ux: dx / L, uz: dz / L, s0: 0, s1: L, own0: s.own[0], own1: s.own[1], ref: s.ref, width: s.width, soft: s.soft }); continue; }
    const at = (x: number, z: number) => (x - l.x) * l.ux + (z - l.z) * l.uz;
    for (const [t, own] of [[at(p[0], p[1]), s.own[0]], [at(p[n - 2], p[n - 1]), s.own[1]]] as [number, boolean][]) { if (t < l.s0) { l.s0 = t; l.own0 = own; } if (t > l.s1) { l.s1 = t; l.own1 = own; } }
    l.ref ??= s.ref; if (!isFinite(l.width)) l.width = s.width;
  }
  const known = listed.map((r) => ({ ax: proj.x(r.lon1), az: proj.z(r.lat1), bx: proj.x(r.lon2), bz: proj.z(r.lat2), r }));
  const used = new Set<number>();
  for (const l of lines) {
    // the same one in the table: on its line, and overlapping it
    let hit = -1, best = 70;
    known.forEach((k, i) => {
      const dx = k.bx - k.ax, dz = k.bz - k.az, L = Math.hypot(dx, dz); if (used.has(i) || Math.abs(l.ux * dx + l.uz * dz) < L * 0.996) return;
      const off = (x: number, z: number) => Math.abs(-(x - l.x) * l.uz + (z - l.z) * l.ux), at = (x: number, z: number) => (x - l.x) * l.ux + (z - l.z) * l.uz, t0 = at(k.ax, k.az), t1 = at(k.bx, k.bz);
      const m = Math.min(l.s1, Math.max(t0, t1)) - Math.max(l.s0, Math.min(t0, t1)); if (m < (l.s1 - l.s0) * 0.5) return;
      const d = (off(k.ax, k.az) + off(k.bx, k.bz)) / 2; if (d < best) { best = d; hit = i; }
    });
    const k = hit < 0 ? null : known[hit]; let da = 0, db = 0;
    if (k) {
      used.add(hit);
      const at = (x: number, z: number) => (x - l.x) * l.ux + (z - l.z) * l.uz; let t0 = at(k.ax, k.az), t1 = at(k.bx, k.bz); da = k.r.da; db = k.r.db;
      if (t0 > t1) { [t0, t1] = [t1, t0]; [da, db] = [db, da]; }
      // (where the map has an end of its own, that's the better one)
      if (!l.own0) l.s0 = Math.min(l.s0, t0); if (!l.own1) l.s1 = Math.max(l.s1, t1);
    }
    const L = l.s1 - l.s0, soft = l.soft || (!k && L < 500 && !isFinite(l.width));
    const names = (l.ref ?? '').split('/').map((s) => s.trim()), na = numberOf(l.ux, l.uz), nb = numberOf(-l.ux, -l.uz), near = (n: string, d: string) => { const e = Math.abs(parseInt(n) - parseInt(d)); return Math.min(e, 36 - e) <= 3; };
    const nA = names.find((n) => /^\d/.test(n) && near(n, na)) ?? na, nB = names.find((n) => /^\d/.test(n) && near(n, nb)) ?? nb;
    a.runways.push({ ax: l.x + l.ux * l.s0, az: l.z + l.uz * l.s0, bx: l.x + l.ux * l.s1, bz: l.z + l.uz * l.s1, na: nA, nb: nB, width: isFinite(l.width) ? Math.min(80, Math.max(8, l.width)) : k?.r.width ?? (soft ? 20 : L > 1600 ? 45 : 25), da, db, soft, large: !!k && !!(k.r.flags & 1), busy: !!k && !!(k.r.flags & 2), here: true, mapped: true });
  }
  known.forEach((k, i) => {
    if (used.has(i)) return;
    const L = Math.hypot(k.bx - k.ax, k.bz - k.az), ux = (k.bx - k.ax) / L, uz = (k.bz - k.az) / L, here = clipLine([k.ax, k.az, k.bx, k.bz], half).some((p) => p.pts.length >= 4 && Math.hypot(p.pts[0] - p.pts[2], p.pts[1] - p.pts[3]) > 40);
    // (one listed on top of one that's mapped is that one, badly surveyed)
    if (a.runways.some((r) => r.mapped && Math.abs((r.bx - r.ax) * uz - (r.bz - r.az) * ux) < 0.1 * Math.hypot(r.bx - r.ax, r.bz - r.az) && segDist((k.ax + k.bx) / 2, (k.az + k.bz) / 2, r.ax, r.az, r.bx, r.bz)[0] < 100)) return;
    a.runways.push({ ax: k.ax, az: k.az, bx: k.bx, bz: k.bz, na: numberOf(ux, uz), nb: numberOf(-ux, -uz), width: k.r.width, da: k.r.da, db: k.r.db, soft: !!(k.r.flags & 4), large: !!(k.r.flags & 1), busy: !!(k.r.flags & 2), here, mapped: false });
  });
  // a listed runway where the map shows streets or houses on it isn't there (closed since, or misplaced)
  a.runways = a.runways.filter((r) => {
    if (r.mapped || !r.here) return true;
    let over = 0; for (const b of md.buildings) if (b.minHeight < 1 && segDist(...ringCentroid(b.outer), r.ax, r.az, r.bx, r.bz)[0] < r.width / 2 && ++over > 1) return false;
    return !md.areas.some((w) => w.kind === 'water' && [0.3, 0.5, 0.7].some((t) => { const x = r.ax + (r.bx - r.ax) * t, z = r.az + (r.bz - r.az) * t; return pointInRing(x, z, w.outer) && !w.holes.some((h) => pointInRing(x, z, h)); }));
  });
  const here = a.runways.filter((r) => r.here), big = here.some((r) => !r.soft && Math.hypot(r.bx - r.ax, r.bz - r.az) > 1300);
  for (const t of a.taxiways) if (!isFinite(t.width)) t.width = big ? (here.some((r) => r.large) ? 23 : 16) : here.some((r) => !r.soft) ? 9 : 7;
  // the tower: as mapped, or failing that whichever unnamed one stands nearest the planes
  const mid: [number, number] | null = a.stands.length ? [a.stands[0].pts[0], a.stands[0].pts[1]] : a.aprons.length ? ringCentroid(a.aprons[0].outer) : null;
  if (!a.towers.length && a.maybe.length && here.length && mid) a.towers.push(a.maybe.filter((m) => !a.grounds.length || a.grounds.some((g) => pointInRing(m.x, m.z, g))).sort((p, q) => Math.hypot(p.x - mid[0], p.z - mid[1]) - Math.hypot(q.x - mid[0], q.z - mid[1]))[0]);
  a.towers = a.towers.filter(Boolean);
  // the same tower mapped twice, as a point and an outline
  a.towers = a.towers.filter((t, i) => !a.towers.some((o, j) => j < i && Math.hypot(o.x - t.x, o.z - t.z) < 25));
  // grass along the runways and taxiways: an airfield is mostly that, and the map seldom says so
  const strip = (ax: number, az: number, bx: number, bz: number, w: number) => {
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, e = 60; if (!(L > 1)) return;
    const c = clipRing([ax - ux * e - uz * w, az - uz * e + ux * w, ax - ux * e + uz * w, az - uz * e - ux * w, bx + ux * e + uz * w, bz + uz * e - ux * w, bx + ux * e - uz * w, bz + uz * e + ux * w], half);
    if (c.length >= 6 && Math.abs(ringArea(c)) > 200) md.areas.unshift({ kind: 'grass', outer: c, holes: [] });
  };
  for (const r of here) strip(r.ax, r.az, r.bx, r.bz, r.width / 2 + (r.soft ? 14 : 55));
}

/** is there an airport to build here at all? */
/** service roads across the aprons and beside the taxiways: lanes marked out for the airport's own trucks */
export function markAirside(a: Aero, roads: { cls: string; car: boolean; bridge: boolean; width: number; pts: Pts; airside?: boolean }[]) {
  if (!hasField(a)) return;
  for (const r of roads) { if (r.cls !== 'service' || r.bridge) continue; let on = 0, n = 0; for (let i = 0; i < r.pts.length; i += 2) { n++; if (onField(a, r.pts[i], r.pts[i + 1], 14)) on++; } if (on >= n * 0.5) { r.airside = true; r.car = false; } }
}

export const hasField = (a: Aero) => a.runways.some((r) => r.here) || a.aprons.length > 0 || a.stands.length > 0 || a.taxiways.length > 0;
/** a point on any runway, taxiway or apron, give or take `m` metres */
export function onField(a: Aero, x: number, z: number, m = 0): boolean {
  for (const r of a.runways) if (r.here && segDist(x, z, r.ax, r.az, r.bx, r.bz)[0] < r.width / 2 + m) return true;
  for (const t of a.taxiways) for (let i = 0; i + 3 < t.pts.length; i += 2) if (segDist(x, z, t.pts[i], t.pts[i + 1], t.pts[i + 2], t.pts[i + 3])[0] < t.width / 2 + m) return true;
  return a.aprons.some((p) => { const b = bounds(p.outer); return x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && pointInRing(x, z, p.outer) && !p.holes.some((h) => pointInRing(x, z, h)); });
}

/** the airfield as a grid of `cell`-metre squares, for asking quickly: so far out from runways and taxiways, and the aprons */
export function zone(a: Aero, half: number, cell: number, run: number, taxi: number): (x: number, z: number) => boolean {
  const n = Math.ceil((half * 2) / cell), on = new Uint8Array(n * n), c = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + half) / cell)));
  const fill = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, m: number, is: (x: number, z: number) => boolean) => { if (b.maxX + m < -half || b.minX - m > half || b.maxZ + m < -half || b.minZ - m > half) return; for (let j = c(b.minZ - m); j <= c(b.maxZ + m); j++) for (let i = c(b.minX - m); i <= c(b.maxX + m); i++) if (!on[j * n + i] && is((i + 0.5) * cell - half, (j + 0.5) * cell - half)) on[j * n + i] = 1; };
  const line = (p: Pts, w: number) => { for (let i = 0; i + 3 < p.length; i += 2) { const s = p.slice(i, i + 4); fill(bounds(s), w, (x, z) => segDist(x, z, s[0], s[1], s[2], s[3])[0] < w); } };
  for (const r of a.runways) if (r.here) line([r.ax, r.az, r.bx, r.bz], r.width / 2 + run);
  for (const t of a.taxiways) line(t.pts, t.width / 2 + taxi);
  for (const p of a.aprons) { const o = new RingIndex(p.outer), holes = p.holes.map((h) => new RingIndex(h)); fill(bounds(p.outer), 0, (x, z) => o.has(x, z) && !holes.some((h) => h.has(x, z))); }
  return (x, z) => Math.abs(x) < half && Math.abs(z) < half && on[c(z) * n + c(x)] === 1;
}
