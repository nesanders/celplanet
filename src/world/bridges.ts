import * as THREE from 'three';
import type { MapData, Road, Railway } from '../geo/mapdata';
import { World, Oriented, Rail } from './collision';
import { Batcher } from './batcher';
import { toon } from '../render/toon';
import { cylinderBetween } from './shapes';
import { lineLength } from '../geo/geom';

// Heights for everything that leaves the ground: bridges and flyovers ramp up from where they
// meet ground-level streets, stairs that lead onto a footbridge climb to its deck, and bridges
// over water stay level across it. Decks are one-way solids: you can skate on them or under them.

export interface Elevation {
  /** height of each point of each road (ground roads follow the terrain) */
  roadY: Map<Road, Float32Array>;
  railY: Map<Railway, Float32Array>;
  /** roads drawn as decks rather than painted on the ground */
  decks: Set<Road>;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** shift one end of a height profile to `target`, fading the change out over `dist` metres */
function evenOut(ys: Float32Array, s: number[], end: 0 | 1, target: number, dist: number) {
  const n = ys.length, L = s[n - 1], delta = target - ys[end ? n - 1 : 0];
  for (let i = 0; i < n; i++) ys[i] += delta * (1 - smooth((end ? L - s[i] : s[i]) / Math.min(dist, Math.max(1, L * 0.9))));
}

function cumLen(p: number[]) {
  const s = [0];
  for (let i = 2; i < p.length; i += 2) s.push(s[s.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  return s;
}

/**
 * A street that crosses a river or canal for a few metres without the map calling it a bridge (a
 * crossing over Tokyo's walled-in Shibuya River, a lane over a canal) would dip down the channel
 * wall and through the water. Split it at the banks: the stretch over the water becomes a bridge
 * of its own, with new shared nodes at the cuts so traffic still drives across. Run once the water
 * is carved and before the streets are graded.
 */
export function bridgeCrossings(md: MapData, world: World) {
  let nodeId = 1e14, made = 0;
  const wetAt = (x: number, z: number) => !isNaN(world.waterAt(x, z));
  const out: Road[] = [];
  const bridgeNodes = new Set<number>();
  for (const r of md.roads) if (r.bridge) for (const nd of r.nodes) if (nd) bridgeNodes.add(nd);
  for (const r of md.roads) {
    if (r.bridge || r.cls === 'steps') { out.push(r); continue; }
    // walk it every 2 m: distance along, and which samples are over water
    const p = r.pts, n = p.length / 2, cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
    const L = cum[n - 1];
    if (L < 6) { out.push(r); continue; }
    const pointAt = (d: number): [number, number] => {
      let i = 1; while (i < n - 1 && cum[i] < d) i++;
      const t = (d - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      return [p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t];
    };
    const runs: [number, number][] = [];
    let start = -1;
    for (let d = 0; d <= L + 1e-6; d += 2) {
      const [x, z] = pointAt(Math.min(d, L)), w = wetAt(x, z);
      if (w && start < 0) start = d;
      if (!w && start >= 0) { runs.push([start, d]); start = -1; }
    }
    if (start >= 0) runs.push([start, L]);
    // only crossings: dry on both sides, and short enough to be a bridge rather than a causeway;
    // or a few wet metres at one end, where a mapped bridge stops short of the bank (the river is
    // drawn wider than the bridge): the street carries the bridge on to dry land
    // ...and it has to cross: water up- and downstream of it at the middle (a riverside walk that
    // strays over the edge of the water has the bank on one side)
    const crosses = ([a, b]: [number, number]) => {
      const m = (a + b) / 2, [x, z] = pointAt(m), [x2, z2] = pointAt(Math.min(L, m + 1)), [x1, z1] = pointAt(Math.max(0, m - 1));
      const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      return wetAt(x, z) && wetAt(x + nx * 3, z + nz * 3) && wetAt(x - nx * 3, z - nz * 3);
    };
    const onBridge = (atStart: boolean) => bridgeNodes.has(r.nodes[atStart ? 0 : n - 1] ?? 0);
    const cuts = runs.filter(([a, b]) => (a > 0 && b < L && b - a <= 60 && crosses([a, b])) || ((a === 0) !== (b >= L) && b - a <= 25 && onBridge(a === 0))).map(([a, b]) => [a === 0 ? 0 : Math.max(0.5, a - 4), b >= L ? L : Math.min(L - 0.5, b + 4)] as [number, number]);
    if (!cuts.length) { out.push(r); continue; }
    // the pieces between the cuts, alternating ground and bridge
    const marks: { d: number; bridge: boolean }[] = [];
    for (const [a, b] of cuts) { marks.push({ d: a, bridge: true }, { d: b, bridge: false }); }
    let from = 0, fromNode = r.nodes[0] ?? 0, bridge = false;
    const piece = (d0: number, d1: number, n0: number, n1: number, br: boolean) => {
      if (d1 - d0 < 0.5) return;
      const pts: number[] = [], nodes: number[] = [];
      const [x0, z0] = pointAt(d0); pts.push(x0, z0); nodes.push(n0);
      for (let i = 1; i < n - 1; i++) if (cum[i] > d0 + 0.05 && cum[i] < d1 - 0.05) { pts.push(p[i * 2], p[i * 2 + 1]); nodes.push(r.nodes[i] ?? 0); }
      const [x1, z1] = pointAt(d1); pts.push(x1, z1); nodes.push(n1);
      out.push({ ...r, pts, nodes, bridge: br, layer: br ? Math.max(1, r.layer) : r.layer });
    };
    for (const m of marks) {
      // a cut at the very end of the street keeps that end's own node (it joins the mapped bridge)
      const nn = m.d <= 0 ? r.nodes[0] ?? 0 : m.d >= L ? r.nodes[n - 1] ?? 0 : nodeId++;
      piece(from, m.d, fromNode, nn, bridge);
      from = m.d; fromNode = nn; bridge = m.bridge;
    }
    piece(from, L, fromNode, r.nodes[n - 1] ?? 0, bridge);
    made += cuts.length;
  }
  md.roads.splice(0, md.roads.length, ...out);
  return made;
}

/**
 * A deck lifted clear of the ground all along: points are put in where a rise comes through it, and
 * across a slope it's lifted some, so the uphill side isn't buried (not all the way beside a bank or a
 * wall). Where it meets other ways it stays put, and the lift eases in from there.
 */
function overGround(r: Road, ys: Float32Array, ground: (x: number, z: number) => number, joined: (node: number) => boolean): Float32Array {
  const p = r.pts, n = p.length / 2, s = cumLen(p), W = (r.width + (r.sidewalk ? 3 : 0) + (r.car ? 1 : 0.6)) / 2;
  const fixed: number[] = [], stays = (i: number) => i === 0 || i === n - 1 || (!!r.nodes[i] && joined(r.nodes[i]));
  for (let i = 0; i < n; i++) if (stays(i)) fixed.push(s[i]);
  /** how high it has to be, `d` along, at (x, z) on the way (ux, uz) */
  const need = (x: number, z: number, ux: number, uz: number, d: number) => {
    const c = ground(x, z); let off = Infinity; for (const q of fixed) off = Math.min(off, Math.abs(q - d));
    return Math.max(c, Math.min(c + Math.min(0.5, off * 0.2), Math.max(ground(x - uz * W, z + ux * W), ground(x + uz * W, z - ux * W)))) + 0.04;
  };
  const Y = Float32Array.from(ys), pts: number[] = [], nodes: number[] = [], out: number[] = [];
  let more = false;
  for (let i = 1; i < n - 1; i++) {
    if (stays(i)) continue;
    const dx = p[i * 2 + 2] - p[i * 2 - 2], dz = p[i * 2 + 3] - p[i * 2 - 1], l = Math.hypot(dx, dz) || 1;
    Y[i] = Math.max(Y[i], need(p[i * 2], p[i * 2 + 1], dx / l, dz / l, s[i]));
  }
  for (let i = 0; i < n; i++) {
    pts.push(p[i * 2], p[i * 2 + 1]); nodes.push(r.nodes[i] ?? 0); out.push(Y[i]);
    if (i === n - 1) break;
    const L = s[i + 1] - s[i]; if (L < 1.2) continue;
    const ux = (p[i * 2 + 2] - p[i * 2]) / L, uz = (p[i * 2 + 3] - p[i * 2 + 1]) / L, k = Math.ceil(L / 0.75), at: number[] = [];
    for (let j = 0; j <= k; j++) { const d = (L * j) / k; at.push(need(p[i * 2] + ux * d, p[i * 2 + 1] + uz * d, ux, uz, s[i] + d)); }
    /** the worst place between two points, and then either side of it */
    const split = (a: number, ya: number, b: number, yb: number) => {
      let worst = 0.06, w = -1;
      for (let j = a + 1; j < b; j++) { const under = at[j] - (ya + ((yb - ya) * (j - a)) / (b - a)); if (under > worst) { worst = under; w = j; } }
      if (w < 0) return;
      split(a, ya, w, at[w]);
      const d = (L * w) / k; pts.push(p[i * 2] + ux * d, p[i * 2 + 1] + uz * d); nodes.push(0); out.push(at[w]); more = true;
      split(w, at[w], b, yb);
    };
    split(0, Y[i], k, Y[i + 1]);
  }
  if (!more) return Y;
  // where the ground comes up like a wall (a quay, a bank), a ramp up to it instead of a step: the
  // low side's brought up, as far as the nearest join on that side lets it be
  const m = out.length, S = cumLen(pts), pin = nodes.map((nd, i) => i === 0 || i === m - 1 || (!!nd && joined(nd))), base = out.slice(), G0 = r.car ? 0.2 : r.cls === 'steps' ? 0.9 : 0.42;
  for (let a = 0, b = 1; b < m; b++) {
    if (!pin[b]) continue;
    // (no gentler than the whole way between the joins)
    const G = Math.max(G0, (Math.abs(out[b] - out[a]) / Math.max(0.1, S[b] - S[a])) * 1.15);
    const lift = (i: number, from: number) => { const top = Math.min(out[a] + G * (S[i] - S[a]), out[b] + G * (S[b] - S[i]), base[i] + 4); out[i] = Math.max(out[i], Math.min(top, out[from] - G * Math.abs(S[i] - S[from]))); };
    for (let i = a + 1; i < b; i++) lift(i, i - 1);
    for (let i = b - 1; i > a; i--) lift(i, i + 1);
    a = b;
  }
  r.pts = pts; r.nodes = nodes;
  return Float32Array.from(out);
}

export function elevate(md: MapData, world: World): Elevation {
  const roadY = new Map<Road, Float32Array>();
  const decks = new Set<Road>();
  const ground = (x: number, z: number) => world.terrainAt(x, z);
  // node -> roads touching it
  const at = new Map<number, Road[]>();
  for (const r of md.roads) for (const n of r.nodes) if (n) { let l = at.get(n); if (!l) at.set(n, l = []); if (!l.includes(r)) l.push(r); }
  /** something built over (or right beside) this spot */
  const intoBuilding = (x: number, z: number) => [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([dx, dz]) => world.groundAt(x + dx, z + dz) - world.terrainAt(x + dx, z + dz) > 2.5);
  const endsOf = (r: Road) => [r.nodes[0], r.nodes[r.nodes.length - 1]];
  const anchored = (r: Road, node: number) => !node || (at.get(node) ?? []).some((o) => o !== r && !o.bridge && o.cls !== 'steps');
  // A street mapped inside a water polygon (the polygon swallowed a quay, pier or riverside avenue:
  // Buenos Aires' Costanera) would run along the river bed, under the water. It's a causeway: draw
  // it as a deck over the water, like a bridge.
  for (const r of md.roads) {
    if (r.bridge || r.cls === 'steps') continue;
    const p = r.pts, n = p.length / 2;
    let wetN = 0, len = 0;
    for (let i = 0; i < n; i++) {
      if (!isNaN(world.waterAt(p[i * 2], p[i * 2 + 1]))) wetN++;
      if (i) len += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    }
    // a short piece is a ramp or landing at a bridge's end: those meet the bridge's own deck
    if (n >= 4 && len >= 45 && wetN >= n * 0.5) r.bridge = true;
  }
  // A bridge is often mapped as one straight line bank to bank (Moscow's Bolshoy Moskvoretsky is
  // two points): its heights are worked out per point, so with only the ends to lift it would lie
  // flat on the river. Put a point every few metres along it first (no node: nothing joins there).
  for (const r of md.roads) {
    if (!r.bridge) continue;
    const p = r.pts, pts: number[] = [p[0], p[1]], nodes: number[] = [r.nodes[0] ?? 0];
    for (let i = 2; i < p.length; i += 2) {
      const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), k = Math.ceil(L / 6);
      for (let j = 1; j < k; j++) { pts.push(p[i - 2] + ((p[i] - p[i - 2]) * j) / k, p[i - 1] + ((p[i + 1] - p[i - 1]) * j) / k); nodes.push(0); }
      pts.push(p[i], p[i + 1]); nodes.push(r.nodes[i / 2] ?? 0);
    }
    r.pts = pts; r.nodes = nodes;
  }
  // A sidewalk mapped as its own way is tagged bridge all along a bridge's approach, where the
  // roadway beside it is mapped on the ground (Vasilyevsky Spusk down to the Moskva): left up it
  // would be a walkway hanging in the air for 150 m beside the street. Off the water, a walkway that
  // keeps close beside a ground-level street, running the same way, is on the ground with it.
  {
    const segs: number[] = []; // ax, az, bx, bz, half width
    for (const r of md.roads) {
      if (r.bridge || !r.car) continue;
      for (let i = 2; i < r.pts.length; i += 2) segs.push(r.pts[i - 2], r.pts[i - 1], r.pts[i], r.pts[i + 1], r.width / 2);
    }
    const beside = (x: number, z: number, dx: number, dz: number, w: number) => {
      for (let k = 0; k < segs.length; k += 5) {
        const ax = segs[k], az = segs[k + 1], bx = segs[k + 2], bz = segs[k + 3];
        if (Math.min(ax, bx) > x + 30 || Math.max(ax, bx) < x - 30 || Math.min(az, bz) > z + 30 || Math.max(az, bz) < z - 30) continue;
        const ex = bx - ax, ez = bz - az, el = Math.hypot(ex, ez) || 1;
        if (Math.abs(ex * dx + ez * dz) / el < 0.85) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (el * el)));
        if (Math.hypot(x - ax - ex * t, z - az - ez * t) < segs[k + 4] + w + 10) return true;
      }
      return false;
    };
    for (const r of md.roads) {
      if (!r.bridge || r.car || r.cls === 'steps') continue;
      const p = r.pts, n = p.length / 2;
      let tot = 0, hit = 0, wet = false;
      for (let i = 1; i < n && !wet; i++) {
        const dx = p[i * 2] - p[i * 2 - 2], dz = p[i * 2 + 1] - p[i * 2 - 1], l = Math.hypot(dx, dz) || 1;
        const x = (p[i * 2] + p[i * 2 - 2]) / 2, z = (p[i * 2 + 1] + p[i * 2 - 1]) / 2;
        if (!isNaN(world.waterAt(x, z))) wet = true;
        tot += l;
        if (beside(x, z, dx / l, dz / l, r.width / 2)) hit += l;
      }
      if (!wet && tot > 25 && hit > tot * 0.6) r.bridge = false;
    }
  }
  for (const r of md.roads) {
    const p = r.pts, n = p.length / 2;
    const ys = new Float32Array(n);
    if (!r.bridge) { for (let i = 0; i < n; i++) ys[i] = ground(p[i * 2], p[i * 2 + 1]); roadY.set(r, ys); continue; }
    decks.add(r);
    const s = cumLen(p), L = s[n - 1];
    let wet = false;
    for (let i = 0; i < n && !wet; i++) wet = !isNaN(world.waterAt(p[i * 2], p[i * 2 + 1]));
    for (let i = 0; i < n - 1 && !wet; i++) wet = !isNaN(world.waterAt((p[i * 2] + p[i * 2 + 2]) / 2, (p[i * 2 + 1] + p[i * 2 + 3]) / 2));
    const [na, nb] = endsOf(r);
    // clipped at the square's edge (node 0): keep it elevated
    // an end that meets nothing at all comes down too, unless it runs into a building (a footbridge
    // into a mall's first floor, a ramp into a car park): a deck that stops in mid-air is a map gap
    const loose = (node: number, x: number, z: number) => !(at.get(node) ?? []).some((o) => o !== r) && !intoBuilding(x, z);
    const aAnch = na !== 0 && (anchored(r, na) || loose(na, p[0], p[1])), bAnch = nb !== 0 && (anchored(r, nb) || loose(nb, p[(n - 1) * 2], p[(n - 1) * 2 + 1]));
    let ta = ground(p[0], p[1]), tb = ground(p[(n - 1) * 2], p[(n - 1) * 2 + 1]);
    if (wet) {
      // a bridge's ends sit on the bank's edge, where the cut for the water already slopes away:
      // take each end's height from the street a few metres on (streets meeting it climb to it)
      const bankAt = (k: number, k2: number) => {
        const x = p[k * 2], z = p[k * 2 + 1], dx = x - p[k2 * 2], dz = z - p[k2 * 2 + 1], l = Math.hypot(dx, dz) || 1;
        let h = ground(x, z);
        for (const d of [3, 6]) { const qx = x + (dx / l) * d, qz = z + (dz / l) * d; if (isNaN(world.waterAt(qx, qz))) h = Math.max(h, ground(qx, qz)); }
        return h;
      };
      ta = bankAt(0, 1); tb = bankAt(n - 1, n - 2);
      let wl = -Infinity;
      for (let i = 0; i < n; i++) { const w = world.waterAt(p[i * 2], p[i * 2 + 1]); if (!isNaN(w)) wl = Math.max(wl, w); }
      for (let i = 0; i < n; i++) {
        const t = L > 0 ? s[i] / L : 0;
        ys[i] = Math.max(ta + (tb - ta) * t + 0.3, wl + 2.5);
      }
      // ramp the ends that meet the bank: eased in from the line between the banks, not from the
      // ground under the span (that's the canal bed: a short bridge eased toward it sank midstream)
      for (let i = 0; i < n; i++) {
        const g = ground(p[i * 2], p[i * 2 + 1]);
        const t = L > 0 ? s[i] / L : 0, bank = ta + (tb - ta) * t;
        const fa = aAnch ? smooth(s[i] / 25) : 1, fb = bAnch ? smooth((L - s[i]) / 25) : 1;
        ys[i] = bank + (ys[i] - bank) * Math.min(fa, fb);
        ys[i] = Math.max(ys[i], g + 0.05);
      }
    } else {
      const C = Math.min(18, Math.max(5, 5.8 * Math.max(1, r.layer)));
      const R = Math.min(r.car ? 90 : 30, L * 0.45);
      // too short to come down at a sane grade (a footbridge span mapped in pieces, a flyover cut
      // short): it stays up to its end, and the street it meets climbs to it instead (below)
      const room = R >= C / (r.car ? 0.12 : 0.3);
      const da = aAnch && room, db = bAnch && room;
      for (let i = 0; i < n; i++) {
        const g = ground(p[i * 2], p[i * 2 + 1]);
        const fa = da ? smooth(s[i] / R) : 1, fb = db ? smooth((L - s[i]) / R) : 1;
        ys[i] = g + C * Math.min(fa, fb);
      }
    }
    roadY.set(r, ys);
  }
  // decks that share a node meet at one height too (layers disagree from way to way)
  const deckAt = new Map<number, { r: Road; k: number }[]>();
  for (const r of decks) r.nodes.forEach((nd, k) => { if (!nd) return; let l = deckAt.get(nd); if (!l) deckAt.set(nd, l = []); l.push({ r, k }); });
  for (const [, l] of deckAt) {
    if (l.length < 2) continue;
    const endsHere = l.filter(({ r, k }) => k === 0 || k === r.nodes.length - 1);
    if (!endsHere.length) continue;
    // a deck passing through sets the height; otherwise the ends meet in the middle
    const through = l.find(({ r, k }) => k > 0 && k < r.nodes.length - 1);
    const t = through ? roadY.get(through.r)![through.k] : endsHere.reduce((acc, { r, k }) => acc + roadY.get(r)![k], 0) / endsHere.length;
    for (const { r, k } of endsHere) {
      const ys = roadY.get(r)!;
      if (Math.abs(ys[k] - t) > 0.02 && Math.abs(ys[k] - t) < 12) evenOut(ys, cumLen(r.pts), k === 0 ? 0 : 1, t, r.car ? 50 : 20);
    }
  }
  // and nowhere along the deck network steeper than you could ride: where two decks of different
  // heights meet on a short piece, the lower side is lifted to the grade (never sunk into the ground)
  {
    const idx = new Map<Road, number>(), ys: Float32Array[] = [], list: Road[] = [];
    for (const r of decks) { idx.set(r, list.length); list.push(r); ys.push(roadY.get(r)!); }
    const seg: [number, number, number, number, number][] = []; // road a, i, road b, j, max rise
    list.forEach((r, ri) => {
      const g = r.car ? 0.12 : r.cls === 'steps' ? 0.7 : 0.3;
      for (let i = 1; i < r.pts.length / 2; i++) seg.push([ri, i - 1, ri, i, g * Math.hypot(r.pts[i * 2] - r.pts[i * 2 - 2], r.pts[i * 2 + 1] - r.pts[i * 2 - 1])]);
    });
    for (const [, l] of deckAt) for (let k = 1; k < l.length; k++) seg.push([idx.get(l[0].r)!, l[0].k, idx.get(l[k].r)!, l[k].k, 0]);
    for (let pass = 0, moved = true; pass < 60 && moved; pass++) {
      moved = false;
      for (const [ra, i, rb, j, m] of seg) {
        const A = ys[ra], B = ys[rb];
        if (A[i] - m > B[j] + 0.01) { B[j] = A[i] - m; moved = true; } else if (B[j] - m > A[i] + 0.01) { A[i] = B[j] - m; moved = true; }
      }
    }
  }
  // stairs, paths and streets that end on a raised deck climb to it: stairs all the way along,
  // anything else at a grade you could ride, carrying on along the way ahead when one piece of it
  // is too short to get all the way down
  const lifted = new Set<Road>();
  const climb = (r: Road, from: 0 | 1, deckH: number, done: number, D: number) => {
    const p = r.pts, n = p.length / 2, L = lineLength(p), s = cumLen(p);
    const ys = roadY.get(r)!;
    const steps = r.cls === 'steps';
    for (let i = 0; i < n; i++) {
      const g = ground(p[i * 2], p[i * 2 + 1]);
      const d = done + (from === 1 ? L - s[i] : s[i]);
      const t = steps ? Math.max(0, 1 - d / D) : smooth(1 - d / D);
      ys[i] = Math.max(ys[i], g + (deckH - g) * t);
    }
    lifted.add(r); decks.add(r);
    if (done + L >= D * 0.95) return;
    // the way straight on from the far end
    const far = from === 1 ? 0 : n - 1, nd = r.nodes[far];
    if (!nd) return;
    const dx = p[far * 2] - p[(far === 0 ? 1 : n - 2) * 2], dz = p[far * 2 + 1] - p[(far === 0 ? 1 : n - 2) * 2 + 1];
    let best: Road | null = null, bestEnd: 0 | 1 = 0, bc = 0.5;
    for (const o of at.get(nd) ?? []) {
      if (o === r || o.bridge || lifted.has(o)) continue;
      const on = o.nodes.length - 1, e: 0 | 1 = o.nodes[0] === nd ? 0 : o.nodes[on] === nd ? 1 : 0;
      if (o.nodes[0] !== nd && o.nodes[on] !== nd) continue;
      const q = o.pts, k0 = e ? on : 0, k1 = e ? on - 1 : 1;
      const ex = q[k1 * 2] - q[k0 * 2], ez = q[k1 * 2 + 1] - q[k0 * 2 + 1];
      const cos = (dx * ex + dz * ez) / ((Math.hypot(dx, dz) * Math.hypot(ex, ez)) || 1);
      if (cos > bc) { bc = cos; best = o; bestEnd = e; }
    }
    if (best) climb(best, bestEnd, deckH, done + L, D);
  };
  for (const r of md.roads) {
    if (r.bridge || lifted.has(r)) continue;
    const p = r.pts, n = p.length / 2;
    let hit = -1, deckH = -Infinity;
    endsOf(r).forEach((nd, e) => {
      if (!nd) return;
      for (const o of at.get(nd) ?? []) {
        if (!o.bridge) continue;
        const k = o.nodes.indexOf(nd);
        const oy = roadY.get(o)!;
        if (k >= 0 && oy[k] - ground(p[e ? (n - 1) * 2 : 0], p[e ? (n - 1) * 2 + 1 : 1]) > 0.25 && oy[k] > deckH) { hit = e; deckH = oy[k]; }
      }
    });
    if (hit < 0) continue;
    const g0 = ground(p[hit ? (n - 1) * 2 : 0], p[hit ? (n - 1) * 2 + 1 : 1]);
    // (stairs at a stair's pitch, the whole flight if it's mapped in pieces)
    const D = r.cls === 'steps' ? Math.max(lineLength(p), (deckH - g0) / 0.65) : Math.max(r.car ? 60 : 20, (deckH - g0) / (r.car ? 0.1 : 0.25));
    climb(r, hit as 0 | 1, deckH, 0, D);
  }
  // Every height so far is at a point of the map: a rise between two of them would swallow the way
  // (a footpath up to a bridge went under the grass for metres). Bring it up over the ground.
  // (first the joins that lie part way down a bank: with only decks meeting there, up level with the top)
  {
    const joins = new Map<number, { r: Road; k: number }[]>();
    for (const r of decks) r.nodes.forEach((nd, k) => { if (!nd) return; let l = joins.get(nd); if (!l) joins.set(nd, l = []); l.push({ r, k }); });
    for (const [nd, l] of joins) {
      if ((at.get(nd) ?? []).some((r) => !decks.has(r))) continue;
      const y0 = Math.max(...l.map(({ r, k }) => roadY.get(r)![k])); let y = y0;
      for (const { r, k } of l) for (const e of [k - 1, k + 1]) {
        const p = r.pts; if (e < 0 || e >= p.length / 2) continue;
        const x = p[k * 2], z = p[k * 2 + 1], dx = p[e * 2] - x, dz = p[e * 2 + 1] - z, L = Math.hypot(dx, dz);
        for (const d of [1, 2, 3]) if (d <= L) y = Math.max(y, ground(x + (dx / L) * d, z + (dz / L) * d) + 0.04 - d * 0.1);
      }
      if (y > y0 + 0.2 && y < y0 + 6) for (const { r, k } of l) roadY.get(r)![k] = y;
    }
  }
  for (const r of decks) { const ys = overGround(r, roadY.get(r)!, ground, (nd) => (at.get(nd)?.length ?? 0) > 1); roadY.set(r, ys); }
  const railY = new Map<Railway, Float32Array>();
  for (const rw of md.railways) {
    const p = rw.pts, n = p.length / 2, ys = new Float32Array(n);
    const s = cumLen(p), L = s[n - 1];
    for (let i = 0; i < n; i++) {
      const g = ground(p[i * 2], p[i * 2 + 1]);
      // ramp down only at ends that meet the ground (see mendNetwork); viaducts run on at full height
      const fa = rw.upA ? 1 : smooth(s[i] / 40), fb = rw.upB ? 1 : smooth((L - s[i]) / 40);
      ys[i] = rw.bridge ? g + Math.min(14, 6.5 * Math.max(1, rw.layer)) * Math.min(fa, fb) : g;
    }
    // a short bridge between two stretches of ground-level track (over a street, a stream) is the
    // track carrying straight on: span it level from end to end instead of humping up and down
    if (rw.bridge && !rw.upA && !rw.upB && L < 70) {
      const ta = ground(p[0], p[1]), tb = ground(p[(n - 1) * 2], p[(n - 1) * 2 + 1]);
      for (let i = 0; i < n; i++) ys[i] = Math.max(ta + (tb - ta) * (L > 0 ? s[i] / L : 0), ground(p[i * 2], p[i * 2 + 1]) + 0.05);
    }
    railY.set(rw, ys);
  }
  // where viaducts meet, meet at one height: lift both ends to the higher and ease it in
  const railEnds: { rw: Railway; end: 0 | 1; x: number; z: number }[] = [];
  for (const rw of md.railways) if (rw.bridge) { const p = rw.pts, n = p.length / 2; railEnds.push({ rw, end: 0, x: p[0], z: p[1] }, { rw, end: 1, x: p[(n - 1) * 2], z: p[(n - 1) * 2 + 1] }); }
  for (let i = 0; i < railEnds.length; i++) for (let j = i + 1; j < railEnds.length; j++) {
    const a = railEnds[i], b = railEnds[j];
    if (a.rw === b.rw || Math.hypot(a.x - b.x, a.z - b.z) > 1.2) continue;
    const ya = railY.get(a.rw)!, yb = railY.get(b.rw)!;
    const t = Math.max(ya[a.end ? ya.length - 1 : 0], yb[b.end ? yb.length - 1 : 0]);
    evenOut(ya, cumLen(a.rw.pts), a.end, t, 60);
    evenOut(yb, cumLen(b.rw.pts), b.end, t, 60);
  }
  return { roadY, railY, decks };
}

/** Deck slabs, railings, pillars and collision for every elevated road. */
export function* buildDecks(md: MapData, world: World, el: Elevation, B: Batcher, roadTex: { asphalt: THREE.Material; walk: THREE.Material; stairs: THREE.Material }): Generator<void, void> {
  const side = toon(0xd8d0e8, { bands: 3 });
  const under = toon(0x8a7fa8, { bands: 2 });
  const pillar = toon(0xc8c0dc, { bands: 3 });
  const railMat = toon(0xfff2a8, { rim: 0.3 });
  const postMat = toon(0x6a5a90);
  const up = new THREE.Vector3(0, 1, 0);
  const made: Rail[] = [];
  const deckOf = new Map<Rail, Road>();
  void up;
  const crosses = wayCrossing(md, el);
  for (const r of el.decks) {
    yield;
    const p = r.pts, ys = el.roadY.get(r)!, n = p.length / 2;
    const w = r.width + (r.sidewalk ? 3 : 0) + (r.car ? 1 : 0.6);
    const surf = r.car ? roadTex.asphalt : r.cls === 'steps' ? roadTex.stairs : roadTex.walk;
    const thick = r.car ? 1.3 : 0.6;
    for (let i = 0; i < n - 1; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const ay = ys[i], by = ys[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      // collision: a sloped one-way slab
      const dy = by - ay;
      const slab = new Oriented(ax, az, ang, ay, -0.3, len + 0.3, -w / 2, w / 2, (u) => dy * Math.max(0, Math.min(1, u / len)), r.car ? 'bridge' : 'walkway', false, true);
      slab.under = thick;
      world.add(slab);
      // visual: top, sides, underside (overlap a little at joints)
      const cx = Math.cos(ang), sz = Math.sin(ang);
      const nx = -sz, nz = cx; // across
      const ext = 0.25;
      const A = [ax - cx * ext, az - sz * ext], Bp = [bx + cx * ext, bz + sz * ext];
      const ya = ay - dy * (ext / len), yb = by + dy * (ext / len);
      const top = new THREE.BufferGeometry();
      const v = (x: number, y: number, z: number) => [x, y, z];
      const L0 = v(A[0] + nx * w / 2, ya + 0.02, A[1] + nz * w / 2), R0 = v(A[0] - nx * w / 2, ya + 0.02, A[1] - nz * w / 2);
      const L1 = v(Bp[0] + nx * w / 2, yb + 0.02, Bp[1] + nz * w / 2), R1 = v(Bp[0] - nx * w / 2, yb + 0.02, Bp[1] - nz * w / 2);
      const segLen = len + ext * 2;
      top.setAttribute('position', new THREE.Float32BufferAttribute([...R0, ...L0, ...R1, ...L0, ...L1, ...R1], 3));
      const vs = r.cls === 'steps' ? segLen / 0.3 : segLen / 8;
      top.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, vs, 1, 0, 1, vs, 0, vs], 2));
      top.computeVertexNormals();
      // make sure the top faces up
      if (top.getAttribute('normal').getY(0) < 0) {
        top.setAttribute('position', new THREE.Float32BufferAttribute([...R0, ...R1, ...L0, ...L0, ...R1, ...L1], 3));
        top.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, vs, 1, 0, 1, 0, 0, vs, 1, vs], 2));
        top.computeVertexNormals();
      }
      B.add(top, surf);
      for (const sgn of [1, -1]) {
        const x0 = A[0] + nx * w / 2 * sgn, z0 = A[1] + nz * w / 2 * sgn, x1 = Bp[0] + nx * w / 2 * sgn, z1 = Bp[1] + nz * w / 2 * sgn;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([x0, ya, z0, x1, yb, z1, x0, ya - thick, z0, x1, yb, z1, x1, yb - thick, z1, x0, ya - thick, z0], 3));
        g.computeVertexNormals();
        B.add(g, side, undefined, 0);
        const bg = new THREE.BufferGeometry();
        const ux0 = A[0] + nx * w / 2, uz0 = A[1] + nz * w / 2, ux1 = A[0] - nx * w / 2, uz1 = A[1] - nz * w / 2;
        const vx0 = Bp[0] + nx * w / 2, vz0 = Bp[1] + nz * w / 2, vx1 = Bp[0] - nx * w / 2, vz1 = Bp[1] - nz * w / 2;
        if (sgn > 0) {
          bg.setAttribute('position', new THREE.Float32BufferAttribute([ux0, ya - thick, uz0, ux1, ya - thick, uz1, vx0, yb - thick, vz0, ux1, ya - thick, uz1, vx1, yb - thick, vz1, vx0, yb - thick, vz0], 3));
          bg.computeVertexNormals();
          B.add(bg, under);
        }
      }
      // pillars
      const mid = Math.max(1, Math.floor(len / 26));
      for (let k = 0; k < mid; k++) {
        const t = (k + 0.5) / mid;
        const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ay + dy * t;
        const g0 = world.terrainAt(px, pz);
        if (py - thick - g0 < 2.6 || !isNaN(world.waterAt(px, pz)) && r.car === false) continue;
        const pw = r.car ? Math.min(2.4, w * 0.18) : 0.5;
        B.add(new THREE.BoxGeometry(pw, py - thick - g0 + 0.5, pw), pillar, new THREE.Matrix4().makeRotationY(-ang).setPosition(px, (py - thick + g0) / 2 - 0.25, pz));
        const half = pw / 2 + 0.05;
        world.add(new Oriented(px, pz, ang, g0, -half, half, -half, half, () => py - thick - g0, 'pillar'));
      }
    }
    // railings on both sides, grindable, chained along the deck
    if (r.cls !== 'steps' || lineLength(p) > 2) {
      const H = r.car ? 0.95 : 1.0;
      for (const sgn of [1, -1]) {
        const off = (w / 2 - 0.18) * sgn;
        let prev: THREE.Vector3 | null = null;
        for (let i = 0; i < n; i++) {
          // offset point (average of adjacent segment normals)
          let nx2 = 0, nz2 = 0;
          for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
            if (a < 0 || b >= n) continue;
            const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
            nx2 += -dz / l; nz2 += dx / l;
          }
          const l = Math.hypot(nx2, nz2) || 1;
          const q = new THREE.Vector3(p[i * 2] + (nx2 / l) * off, ys[i] + H, p[i * 2 + 1] + (nz2 / l) * off);
          // only where the deck is up off the ground: a street or path that climbs to a bridge is
          // a plain street until it rises (stairs keep their handrails all the way)
          const raised = r.cls === 'steps' || ys[i] - world.terrainAt(p[i * 2], p[i * 2 + 1]) > 0.9 || (i > 0 && ys[i - 1] - world.terrainAt(p[i * 2 - 2], p[i * 2 - 1]) > 0.9);
          if (!raised) { prev = q; continue; }
          if (prev && prev.distanceTo(q) > 0.3 && world.railHitsWall(prev, q)) { prev = q; continue; } // into a building: leave a gap
          // where another path or street joins the deck, an opening in the railing, not a bar across it
          if (prev && crosses(prev, q, H, r)) { prev = q; continue; }
          if (prev && prev.distanceTo(q) > 0.3) {
            const rail = new Rail(prev, q, r.cls === 'steps' ? 'stair rail' : 'bridge rail');
            world.addRail(rail); made.push(rail); deckOf.set(rail, r);
            B.add(cylinderBetween(prev, q, 0.055, 6), railMat);
            const segs = Math.max(1, Math.round(prev.distanceTo(q) / 2.2));
            for (let k = 0; k <= segs; k++) {
              const pp = new THREE.Vector3().lerpVectors(prev, q, k / segs);
              B.add(cylinderBetween(new THREE.Vector3(pp.x, pp.y - H, pp.z), new THREE.Vector3(pp.x, pp.y - 0.04, pp.z), 0.035, 4), postMat);
            }
            prev = q;
          } else if (!prev) prev = q;
        }
      }
    }
  }
  joinRails(made, world, B, railMat, crosses, deckOf);
}

/**
 * Whether a railing from a to b (at H over the deck) would run across a way at the deck's level:
 * a path or street that joins the deck there, which needs an opening rather than a bar.
 */
function wayCrossing(md: MapData, el: Elevation) {
  const CELL = 16, grid = new Map<string, [number, number, number, number, number, number, Road][]>();
  for (const r of md.roads) {
    const ys = el.roadY.get(r);
    if (!ys) continue;
    const p = r.pts;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const s: [number, number, number, number, number, number, Road] = [p[i * 2], p[i * 2 + 1], ys[i], p[i * 2 + 2], p[i * 2 + 3], ys[i + 1], r];
      const x0 = Math.floor(Math.min(s[0], s[3]) / CELL), x1 = Math.floor(Math.max(s[0], s[3]) / CELL);
      const z0 = Math.floor(Math.min(s[1], s[4]) / CELL), z1 = Math.floor(Math.max(s[1], s[4]) / CELL);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) { const k = `${gx},${gz}`; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(s); }
    }
  }
  return (a: THREE.Vector3, b: THREE.Vector3, H: number, self: Road | null, only?: Set<Road>) => {
    const seen = new Set<unknown>();
    const x0 = Math.floor(Math.min(a.x, b.x) / CELL), x1 = Math.floor(Math.max(a.x, b.x) / CELL);
    const z0 = Math.floor(Math.min(a.z, b.z) / CELL), z1 = Math.floor(Math.max(a.z, b.z) / CELL);
    const dx = b.x - a.x, dz = b.z - a.z;
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) for (const s of grid.get(`${gx},${gz}`) ?? []) {
      if (s[6] === self || seen.has(s) || (only && !only.has(s[6]))) continue;
      seen.add(s);
      const ex = s[3] - s[0], ez = s[4] - s[1];
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((s[0] - a.x) * ez - (s[1] - a.z) * ex) / den, u = ((s[0] - a.x) * dz - (s[1] - a.z) * dx) / den;
      // (a way's ends count a little past themselves: a bar across a deck's very end crosses it there)
      const el2 = Math.hypot(ex, ez), ue = 0.6 / Math.max(el2, 1e-6);
      if (t < 0 || t > 1 || u < -ue || u > 1 + ue) continue;
      // at a real angle: a sidewalk mapped alongside the deck grazes the railing's line, it doesn't join
      if (Math.abs(den) / (Math.hypot(dx, dz) * Math.hypot(ex, ez)) < 0.6) continue;
      const wayY = s[2] + (s[5] - s[2]) * u, deckY = a.y + (b.y - a.y) * t - H;
      if (Math.abs(wayY - deckY) < 1.5) return true;
    }
    return false;
  };
}

/**
 * Where one deck meets another (a footbridge and its stairs, two pieces of one viaduct) their
 * railings end a metre or three apart, since the decks differ in width and angle: close the gap, so
 * a grind carries on across the join.
 */
function joinRails(rails: Rail[], world: World, B: Batcher, mat: THREE.Material, crosses: (a: THREE.Vector3, b: THREE.Vector3, H: number, self: Road | null, only?: Set<Road>) => boolean, deckOf: Map<Rail, Road>) {
  type End = { r: Rail; p: THREE.Vector3; out: THREE.Vector3 };
  const ends: End[] = [];
  for (const r of rails) ends.push({ r, p: r.a, out: r.dir.clone().negate() }, { r, p: r.b, out: r.dir.clone() });
  const CELL = 4, grid = new Map<string, End[]>();
  const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (const e of ends) { const k = key(e.p.x, e.p.z); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(e); }
  const done = new Set<End>();
  for (const e of ends) {
    if (done.has(e)) continue;
    const cx = Math.floor(e.p.x / CELL), cz = Math.floor(e.p.z / CELL);
    let best: End | null = null, bd = 3.6, touching = false;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const o of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
      if (o.r === e.r) continue;
      const d = Math.hypot(o.p.x - e.p.x, o.p.z - e.p.z);
      if (d < 0.3 && Math.abs(o.p.y - e.p.y) < 1) touching = true;
      if (done.has(o) || d < 0.3 || d >= bd || Math.abs(o.p.y - e.p.y) > 1) continue;
      // each leaves its own way: the gap runs on from this end and back along the other's
      const gx = (o.p.x - e.p.x) / d, gz = (o.p.z - e.p.z) / d;
      if (e.out.x * gx + e.out.z * gz < -0.3 || o.out.x * -gx + o.out.z * -gz < -0.3) continue;
      best = o; bd = d;
    }
    // already touching another rail's end: nothing to close (the next nearest end would be the
    // railing across the walkway, and closing that gap barred the way)
    if (touching) { done.add(e); continue; }
    if (!best) continue;
    done.add(e); done.add(best);
    const a = e.p.clone(), b = best.p.clone();
    // two rail ends either side of one of their own decks (both sides of a deck's end, of a
    // footbridge meeting its stairs side on) are the sides of a way through, not a gap to bar
    const own = new Set([deckOf.get(e.r), deckOf.get(best.r)].filter((d): d is Road => !!d));
    if (world.railHitsWall(a, b) || crosses(a, b, 1.0, null, own)) continue;
    world.addRail(new Rail(a, b, 'bridge rail'));
    B.add(cylinderBetween(a, b, 0.055, 6), mat);
  }
}
