import { bounds, pointInRing, ringArea, ringCentroid, type Pts } from './geom';
import type { MapData } from './mapdata';

// What the map knows about amusement parks: the grounds, the roller coasters' track (mapped in
// dozens of short pieces, joined here into circuits), water slides, and the rides, each a point or
// an outline with its kind.

/** a theme park's or water park's grounds */
export interface Park { outer: Pts; holes: Pts[]; name?: string; water?: boolean }

/** a stretch of coaster, every point with what its piece of track says about it */
export interface CoasterRun {
  pts: Pts;
  /** layer= (0 on the ground, higher over what it crosses), per point */
  layer: number[];
  /** in a tunnel, or indoors, per point */
  hidden: boolean[];
  /** the station, per point */
  station: boolean[];
  /** comes back to where it started */
  closed: boolean;
  wood?: boolean;
  colour?: string;
  name?: string;
}

/** a slide, a flume or a mountain toboggan, as a line */
export interface SlideLine { pts: Pts; kind: 'slide' | 'flume' | 'toboggan'; name?: string }

export type RideKind = 'wheel' | 'carousel' | 'drop' | 'swings' | 'ship' | 'pendulum' | 'cups' | 'planes' | 'bumper';
export interface Ride {
  kind: RideKind; x: number; z: number;
  /** the site: which way its long side runs, and half its length and width */
  ang: number; hl: number; hw: number;
  name?: string; h?: number;
}

/** what attraction= says, as one of the rides the game builds (null: something else, or a building's business) */
export function rideKind(t: Record<string, string>): RideKind | null {
  const n = (t.name ?? '').toLowerCase();
  switch (t.attraction) {
    case 'big_wheel': case 'ferris_wheel': return 'wheel';
    case 'drop_tower': return 'drop';
    case 'swing_carousel': case 'swinger': return 'swings';
    case 'pirate_ship': return 'ship';
    case 'giant_frisbee': case 'frisbee': case 'pendulum': case 'kamikaze': case 'sky_swing': return 'pendulum';
    case 'bumper_car': case 'bumper_cars': case 'cars': return 'bumper';
    case 'teacup': case 'teacups': return 'cups';
    case 'jet': case 'kiddie_ride': return 'planes';
    // "carousel" gets put on anything that goes round; the ones with horses mostly say so
    case 'carousel': return /space|jet|plane|flug|fly|flight|heli|rocket|baron|whirly|balloon|bird/.test(n) ? 'planes' : /whip|scrambl|spin|twist|cup|tasse|matterhorn/.test(n) ? 'cups' : 'carousel';
    case 'amusement_ride': case 'spin': case 'octopus': return /fly|flight|plane|jet|eagle|fish|bird|rocket/.test(n) ? 'planes' : 'cups';
  }
  return null;
}

/** attraction= values asked of the map server (animals and mazes stay out: there are tens of thousands) */
export const ATTRACTIONS = '^(roller_coaster|big_wheel|ferris_wheel|drop_tower|swing_carousel|swinger|pirate_ship|giant_frisbee|frisbee|pendulum|kamikaze|sky_swing|bumper_cars?|cars|teacups?|jet|kiddie_ride|carousel|amusement_ride|spin|octopus|water_slide|log_flume|river_rafting|dark_ride|haunted_house|summer_toboggan|alpine_coaster)$';

/** one mapped piece of track */
export interface TrackWay { pts: Pts; nodes: number[]; layer: number; hidden: boolean; station: boolean; forward: boolean; wood?: boolean; colour?: string; name?: string }

export function trackWay(t: Record<string, string>, pts: Pts, nodes: number[]): TrackWay {
  const layer = Number(t.layer) || 0;
  return {
    pts, nodes, layer,
    // (a layer below zero alone is only where it dips under another piece, often a metre or two)
    hidden: t.tunnel === 'yes' || t.tunnel === 'building_passage' || /^(yes|building_passage)$/.test(t.covered ?? '') && t['roller_coaster:track'] !== 'station' || t.location === 'underground' || t.indoor === 'yes',
    station: t['roller_coaster:track'] === 'station' || t.roller_coaster === 'station',
    forward: t.oneway === 'yes',
    wood: /wood/.test(`${t.material ?? ''}${t['roller_coaster:type'] ?? ''}${t['track:material'] ?? ''}`) || undefined,
    colour: t.colour, name: t.name,
  };
}

/**
 * Join track pieces end to end. Where more than two meet (a switch into the maintenance shed) the
 * straightest one carries on and the other starts a stretch of its own.
 */
export function joinTrack(ways: TrackWay[], half: number): CoasterRun[] {
  const ends = new Map<number, number[]>();
  const put = (n: number, i: number) => { const l = ends.get(n); if (l) l.push(i); else ends.set(n, [i]); };
  ways.forEach((w, i) => { put(w.nodes[0], i); put(w.nodes[w.nodes.length - 1], i); });
  const used = new Uint8Array(ways.length);
  type P = { x: number; z: number; w: TrackWay };
  const along = (w: TrackWay, rev: boolean): P[] => {
    const o: P[] = [];
    for (let k = 0; k < w.pts.length; k += 2) o.push({ x: w.pts[k], z: w.pts[k + 1], w });
    return rev ? o.reverse() : o;
  };
  /** carry on from the end of `chain` (at node `node`) as far as the track goes; returns the last node */
  const grow = (chain: P[], node: number) => {
    for (;;) {
      const a = chain[chain.length - 2], b = chain[chain.length - 1];
      let best = -1, bestDot = -0.2, rev = false;
      for (const i of ends.get(node) ?? []) {
        if (used[i]) continue;
        const w = ways[i], r = w.nodes[0] !== node, p = along(w, r);
        const dx = b.x - a.x, dz = b.z - a.z, ex = p[1].x - p[0].x, ez = p[1].z - p[0].z;
        const dot = (dx * ex + dz * ez) / ((Math.hypot(dx, dz) || 1) * (Math.hypot(ex, ez) || 1));
        if (dot > bestDot) { bestDot = dot; best = i; rev = r; }
      }
      if (best < 0) return node;
      used[best] = 1;
      const w = ways[best];
      for (const q of along(w, rev).slice(1)) chain.push(q);
      node = rev ? w.nodes[0] : w.nodes[w.nodes.length - 1];
    }
  };
  const len = (w: TrackWay) => { let l = 0; for (let k = 2; k < w.pts.length; k += 2) l += Math.hypot(w.pts[k] - w.pts[k - 2], w.pts[k + 1] - w.pts[k - 1]); return l; };
  // the longest pieces first: circuits before the spurs off them
  const order = ways.map((_, i) => i).sort((a, b) => len(ways[b]) - len(ways[a]));
  const runs: CoasterRun[] = [], chains: { c: P[]; loop: boolean }[] = [];
  for (const i of order) {
    if (used[i] || ways[i].pts.length < 4) continue;
    used[i] = 1;
    const w = ways[i], chain = along(w, false);
    const last = grow(chain, w.nodes[w.nodes.length - 1]);
    let first = w.nodes[0];
    if (last !== first) { chain.reverse(); first = grow(chain, w.nodes[0]); chain.reverse(); }
    // trains run the way most of the one-way track points
    let fwd = 0;
    for (let k = 1; k < chain.length; k++) {
      const q = chain[k].w;
      if (!q.forward) continue;
      const at = (p: P) => { for (let j = 0; j < q.pts.length; j += 2) if (q.pts[j] === p.x && q.pts[j + 1] === p.z) return j; return -1; };
      const a = at(chain[k - 1]), b = at(chain[k]);
      if (a >= 0 && b >= 0) fwd += Math.sign(b - a);
    }
    if (fwd < 0) chain.reverse();
    chains.push({ c: chain, loop: last === first });
  }
  // a few metres nobody mapped: two loose ends that point at each other are one track
  /** the way a chain is heading as it leaves by this end */
  const out = (c: P[], tail: boolean) => {
    const e = tail ? c[c.length - 1] : c[0]; let k = 1, q = e;
    while (k < c.length) { q = tail ? c[c.length - 1 - k] : c[k]; if (Math.hypot(e.x - q.x, e.z - q.z) > 2) break; k++; }
    const l = Math.hypot(e.x - q.x, e.z - q.z) || 1;
    return { x: e.x, z: e.z, dx: (e.x - q.x) / l, dz: (e.z - q.z) / l };
  };
  for (let again = true; again;) {
    again = false;
    let best = 9, pick: [number, boolean, number, boolean] | null = null;
    chains.forEach((A, i) => { if (!A.loop) for (const ta of [true, false]) chains.forEach((B, j) => {
      if (B.loop || j < i) return;
      for (const tb of [true, false]) {
        if (i === j && (ta === tb || A.c.length < 12)) continue;
        const a = out(A.c, ta), b = out(B.c, tb), gx = b.x - a.x, gz = b.z - a.z, g = Math.hypot(gx, gz);
        if (g < best && a.dx * b.dx + a.dz * b.dz < -0.4 && (g < 0.5 || (a.dx * gx + a.dz * gz) / g > 0.5 && (b.dx * gx + b.dz * gz) / g < -0.5)) { best = g; pick = [i, ta, j, tb]; }
      }
    }); });
    if (pick) {
      const [i, ta, j, tb] = pick as [number, boolean, number, boolean];
      again = true;
      if (i === j) { chains[i].loop = true; chains[i].c.push(chains[i].c[0]); continue; }
      // (the longer one keeps its direction)
      const A = chains[i], B = chains[j], keepA = A.c.length >= B.c.length;
      const [h, th, o, to] = keepA ? [A.c, ta, B.c, tb] : [B.c, tb, A.c, ta];
      const q = to === th ? o.slice().reverse() : o;
      chains[i] = { c: th ? [...h, ...q] : [...q, ...h], loop: false };
      chains.splice(j, 1);
    }
  }
  for (const { c: chain, loop } of chains) {
    const closed = loop && chain.length > 6;
    const inside = (p: P) => Math.abs(p.x) < half - 4 && Math.abs(p.z) < half - 4;
    // a circuit that leaves the square is what's left of it inside
    let pieces: P[][] = [];
    if (chain.every(inside)) pieces = [chain];
    else { let cur: P[] = []; for (const p of chain) { if (inside(p)) cur.push(p); else { if (cur.length > 1) pieces.push(cur); cur = []; } } if (cur.length > 1) pieces.push(cur); }
    for (const c of pieces) {
      const named = c.find((p) => p.w.name)?.w.name, wood = c.some((p) => p.w.wood) || undefined;
      runs.push({
        pts: c.flatMap((p) => [p.x, p.z]), layer: c.map((p) => p.w.layer), hidden: c.map((p) => p.w.hidden), station: c.map((p) => p.w.station),
        closed: closed && pieces.length === 1 && c === chain, wood, colour: c.find((p) => p.w.colour)?.w.colour, name: named,
      });
    }
  }
  return runs;
}

/** what stands in a park and isn't dressed for it: hotels, car parks, homes */
const NOT_PARK = /^(hotel|parking|garage|garages|carport|house|detached|semidetached_house|apartments|residential|office|church|chapel|cathedral|mosque|temple|roof|grandstand|stadium|train_station)$/;

/** Sort out the parks once everything is read: nested grounds, and the buildings standing in them. */
export function settleParks(md: MapData) {
  // a resort's outline round its parks, hotels and car parks isn't itself a park
  md.parks = md.parks.filter((p) => {
    const inner = md.parks.filter((q) => q !== p && !q.water && Math.abs(ringArea(q.outer)) < Math.abs(ringArea(p.outer)) * 0.8 && pointInRing(...ringCentroid(q.outer), p.outer));
    return !inner.length || p.water;
  });
  if (md.parks.length) {
    const bb = md.parks.map((p) => bounds(p.outer));
    for (const b of md.buildings) {
      // (a castle or a chapel mapped as one stays what it is)
      if (b.use || b.solid || b.landmark && (/^(castle|church|chapel|temple|palace|monument)$/.test(b.kind) || b.part && /^(castle|gothic)$/.test(b.lstyle ?? '')) || NOT_PARK.test(b.kind) || b.arena || /hotel/.test(b.inside ?? '')) continue;
      const [x, z] = ringCentroid(b.outer);
      if (!md.parks.some((p, i) => x > bb[i].minX && x < bb[i].maxX && z > bb[i].minZ && z < bb[i].maxZ && pointInRing(x, z, p.outer) && !p.holes.some((h) => pointInRing(x, z, h)))) continue;
      b.use = 'park';
      // ("attraction" on a ride's building made it a landmark; in a park everything is one)
      b.landmark = undefined; b.lstyle = undefined;
      // a nameless forty metre "building" is some ride's tower or wheel, not a block of flats
      if (b.height > 28 && !b.name) b.height = 11;
    }
  }
  if (md.parks.length) openWalks(md);
  // the same ride is often a point inside its own outline, or two outlines on one spot
  const rides: Ride[] = [];
  for (const r of md.rides.sort((a, b) => b.hl - a.hl)) if (!rides.some((q) => Math.hypot(q.x - r.x, q.z - r.z) < Math.max(6, q.hl))) rides.push(r);
  md.rides = rides;
}

/** whether a tree can grow here: not up through a coaster, a slide or a ride */
export function clearOfRides(md: MapData, ok: (x: number, z: number) => boolean): (x: number, z: number) => boolean {
  if (!md.coasters.length && !md.slides.length && !md.rides.length) return ok;
  const C = 3, taken = new Set<number>(), put = (x: number, z: number) => { const a = Math.floor(x / C), b = Math.floor(z / C); for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) taken.add((a + i) * 10007 + b + k); };
  const line = (p: Pts, skip?: boolean[]) => { for (let k = 0; k + 3 < p.length; k += 2) { if (skip?.[k / 2] && skip[k / 2 + 1]) continue; const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], n = Math.ceil(Math.hypot(dx, dz) / C) || 1; for (let e = 0; e <= n; e++) put(p[k] + dx * e / n, p[k + 1] + dz * e / n); } };
  for (const c of md.coasters) line(c.pts, c.hidden);
  for (const s of md.slides) line(s.pts);
  return (x, z) => !taken.has(Math.floor(x / C) * 10007 + Math.floor(z / C)) && !md.rides.some((r) => (r.x - x) ** 2 + (r.z - z) ** 2 < (rideRoom(r) + 2) ** 2) && ok(x, z);
}
/** how far a ride's ground reaches from its middle */
export const rideRoom = (r: Ride) => (r.hl > 0 ? Math.min(20, Math.max(r.hl, r.hw)) : 9);

/** in a park, a wall or fence with a walk through it has a gap there (the map rarely says "gate") */
function openWalks(md: MapData) {
  const bb = md.parks.map((p) => bounds(p.outer)), near = (x: number, z: number) => bb.some((b) => x > b.minX - 8 && x < b.maxX + 8 && z > b.minZ - 8 && z < b.maxZ + 8);
  const walks: { ax: number; az: number; bx: number; bz: number; w: number }[] = [];
  for (const r of md.roads) if (!r.car && !r.bridge) for (let k = 0; k + 3 < r.pts.length; k += 2) if (near(r.pts[k], r.pts[k + 1])) walks.push({ ax: r.pts[k], az: r.pts[k + 1], bx: r.pts[k + 2], bz: r.pts[k + 3], w: r.width });
  md.barriers = md.barriers.flatMap((b) => {
    const p = b.pts;
    if (!near(p[0], p[1])) return [b];
    const out: Pts[] = []; let cur: Pts = [p[0], p[1]], cut = false;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, l = Math.hypot(dx, dz);
      if (l < 0.01) continue;
      const gaps: [number, number][] = [];
      for (const w of walks) {
        const ex = w.bx - w.ax, ez = w.bz - w.az, den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((w.ax - ax) * ez - (w.az - az) * ex) / den, u = ((w.ax - ax) * dz - (w.az - az) * dx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        // (a walk along the wall, brushing it, isn't going through)
        const across = Math.abs(den) / (l * (Math.hypot(ex, ez) || 1));
        if (across > 0.5) { const h = (w.w / 2 + 1.2) / l; gaps.push([Math.max(0, t - h), Math.min(1, t + h)]); }
      }
      gaps.sort((a, c) => a[0] - c[0]);
      for (const [g0, g1] of gaps) { cut = true; if (g0 > 0.01) cur.push(ax + dx * g0, az + dz * g0); if (cur.length >= 4) out.push(cur); cur = [ax + dx * g1, az + dz * g1]; }
      if (!gaps.length || gaps[gaps.length - 1][1] < 0.99) cur.push(p[k + 2], p[k + 3]);
      else cur = [p[k + 2], p[k + 3]];
    }
    if (!cut) return [b];
    if (cur.length >= 4) out.push(cur);
    return out.map((pts) => ({ ...b, pts }));
  });
}
