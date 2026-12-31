import { cast } from '../render/castshadow';
import * as THREE from 'three';
import type { RidingPaint } from '../world/streetpaint';
import { uploadUsed } from '../render/instdirty';
import { toon } from '../render/toon';
import { View } from '../render/view';
import { mulberry32 } from '../core/math';
import type { MapData, Railway } from '../geo/mapdata';
import type { Surface, World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import { bake, box, profile, type Part } from './meshes';

// Trains on the mapped tracks. The map gives tracks in pieces that meet end to end and at points;
// these are strung together into lines, each as straight on as it goes, and the longest get a train
// of the sort that runs there: trams in the street, metros on their viaducts, commuter trains and
// goods trains on the main line. They come in from the edge of the map and leave by the other side
// (or turn round where the track ends), ease off for bends, stop at the mapped stations, and sound
// the horn at anybody on the track. Their roofs can be ridden.

/** height of the rail heads over the line the tracks were laid along (see skatekit.ts) */
const RAIL = 0.26;
/** spacing of a line's points (m) */
const DS = 3;

// ---- rolling stock -------------------------------------------------------------------------

type Kind = 'tram' | 'tramMid' | 'metro' | 'metroMid' | 'train' | 'trainMid' | 'loco' | 'boxcar' | 'tanker' | 'flat' | 'little' | 'littleMid' | 'mono' | 'monoMid';
interface Stock { len: number; wid: number; roof: number; body: THREE.BufferGeometry; glass: THREE.BufferGeometry | null }

const DARK = 0x2a2838, STEEL = 0x6a6680, ROOF = 0xd6d4e2, WHEEL = 0x3a3648, GLASS = 0x33406e;

/** a passenger carriage, its cab end (if it has one) forward */
function carriage(o: { L: number; W: number; H: number; floor: number; cab: number; rake: number; doors: number; band: number; roofGear?: boolean; pan?: boolean }) {
  const { L, W, H, floor, cab, rake } = o, h = L / 2, body: Part[] = [], glass: Part[] = [];
  const sill = floor + (H - floor) * 0.42, head = floor + (H - floor) * 0.8;
  // the shell, seen from the side: square at the back, raked at the cab
  body.push({ g: profile([[-h, floor], [h - 0.1, floor], [h, floor + 0.35], [h, sill - 0.1], [h - rake, H - 0.35], [h - rake - 0.3, H - 0.1], [-h, H - 0.1]], W, 0.1), c: 0xffffff });
  body.push({ g: box(W * 0.84, 0.16, L - rake - 0.8, 0, H - 0.06, -rake / 2), c: ROOF, paint: false });
  // the coloured line along the side, under the windows
  for (const s of [-1, 1]) body.push({ g: box(0.03, 0.26, L - 0.5, s * (W / 2 + 0.005), floor + 0.34, -0.1), c: o.band, paint: false });
  // the windows between the doors
  const n = o.doors, from = -h + 0.6, to = h - rake - (cab ? 1.7 : 0.6), pitch = (to - from) / (n + 1);
  for (const s of [-1, 1]) {
    for (let i = 0; i <= n; i++) {
      const a = from + i * pitch + (i ? 0.75 : 0), b = from + (i + 1) * pitch - (i < n ? 0.75 : 0);
      if (b - a > 0.5) glass.push({ g: box(0.04, head - sill, b - a, s * (W / 2 + 0.01), (sill + head) / 2, (a + b) / 2), c: 0xffffff });
    }
    for (let i = 1; i <= n; i++) {
      const z = from + i * pitch;
      body.push({ g: box(0.03, H - floor - 0.5, 1.3, s * (W / 2 + 0.008), (floor + H - 0.36) / 2, z), c: 0xb9b6cc, paint: false });
      for (const d of [-0.31, 0.31]) glass.push({ g: box(0.04, head - sill + 0.1, 0.44, s * (W / 2 + 0.02), (sill + head) / 2, z + d), c: 0xffffff });
      body.push({ g: box(0.045, H - floor - 0.5, 0.04, s * (W / 2 + 0.01), (floor + H - 0.36) / 2, z), c: DARK, paint: false });
    }
  }
  if (cab) {
    // the windscreen on the rake, a dark surround, lamps under it
    const top = H - 0.5, len = Math.hypot(rake, top - sill), tilt = Math.atan2(rake, top - sill);
    body.push({ g: new THREE.BoxGeometry(W * 0.9, len, 0.05).rotateX(-tilt).translate(0, (sill + top) / 2, h - rake / 2 + 0.0), c: DARK, paint: false });
    glass.push({ g: new THREE.BoxGeometry(W * 0.78, len * 0.78, 0.05).rotateX(-tilt).translate(0, (sill + top) / 2 + 0.02, h - rake / 2 + 0.035), c: 0xffffff });
    for (const s of [-1, 1]) {
      glass.push({ g: box(0.34, 0.2, 0.08, s * (W / 2 - 0.42), floor + 0.62, h + 0.0), c: 0xffffff });
      glass.push({ g: box(0.04, head - sill, 0.8, s * (W / 2 + 0.01), (sill + head) / 2, h - rake - 0.75), c: 0xffffff });
    }
    body.push({ g: box(W * 0.7, 0.28, 0.12, 0, floor + 0.12, h + 0.0), c: DARK, paint: false });
  } else body.push({ g: box(1.2, H - floor - 0.7, 0.7, 0, (H + floor) / 2 - 0.1, h + 0.2), c: DARK, paint: false }); // the way through to the next
  body.push({ g: box(1.2, H - floor - 0.7, 0.4, 0, (H + floor) / 2 - 0.1, -h - 0.1), c: DARK, paint: false });
  under(body, L, W, floor);
  if (o.roofGear) for (const z of [-0.24, 0.12]) body.push({ g: box(W * 0.6, 0.26, 2, 0, H + 0.12, z * L), c: 0xa9a6bc, paint: false });
  if (o.pan) for (const s of [-1, 1]) body.push(
    { g: new THREE.BoxGeometry(0.06, 1.1, 0.06).rotateX(0.75).translate(s * 0.35, H + 0.35, -0.1), c: DARK, paint: false },
    { g: new THREE.BoxGeometry(0.06, 1.1, 0.06).rotateX(-0.75).translate(s * 0.35, H + 1.05, -0.1), c: DARK, paint: false },
    { g: box(0.8, 0.06, 0.12, s * 0.4, H + 1.42, 0.25), c: DARK, paint: false });
  return stock(L, W, H, body, glass);
}

/** bogies, and the boxes slung between them */
function under(body: Part[], L: number, W: number, floor: number, boxes = true) {
  const r = Math.min(0.42, floor * 0.5);
  body.push({ g: box(W * 0.8, Math.max(0.12, floor - 0.55), boxes ? L * 0.42 : L * 0.9, 0, boxes ? (floor + 0.5) / 2 : floor - 0.1, 0), c: DARK, paint: false });
  for (const e of [-1, 1]) {
    body.push({ g: box(W * 0.78, 0.22, 2.6, 0, r + 0.1, e * L * 0.35), c: STEEL, paint: false });
    for (const a of [-0.9, 0.9]) for (const s of [-1, 1]) body.push({ g: new THREE.CylinderGeometry(r, r, 0.14, 12).rotateZ(Math.PI / 2).translate(s * 0.74, r, e * L * 0.35 + a), c: WHEEL, paint: false });
  }
}
const stock = (len: number, wid: number, roof: number, body: Part[], glass: Part[]): Stock => ({ len, wid, roof, body: bake(body), glass: glass.length ? bake(glass) : null });

function goods(kind: 'loco' | 'boxcar' | 'tanker' | 'flat'): Stock {
  const b: Part[] = [], g: Part[] = [], P = (geo: THREE.BufferGeometry, c: number) => b.push({ g: geo, c, paint: false }), paint = (geo: THREE.BufferGeometry) => b.push({ g: geo, c: 0xffffff });
  if (kind === 'loco') {
    const L = 17, W = 2.9;
    P(box(W, 0.3, L, 0, 1.2, 0), DARK);
    paint(profile([[-L / 2 + 0.6, 1.35], [L / 2 - 4.6, 1.35], [L / 2 - 4.6, 3.7], [-L / 2 + 0.9, 3.7], [-L / 2 + 0.6, 3.4]], 2.1, 0.12)); // the long hood
    paint(profile([[L / 2 - 4.7, 1.35], [L / 2 - 2, 1.35], [L / 2 - 2, 3.3], [L / 2 - 2.3, 4.0], [L / 2 - 4.7, 4.0]], W, 0.1)); // the cab
    paint(profile([[L / 2 - 2.1, 1.35], [L / 2 - 0.5, 1.35], [L / 2 - 0.5, 2.3], [L / 2 - 0.9, 2.55], [L / 2 - 2.1, 2.55]], 1.7, 0.1)); // the nose
    g.push({ g: box(W * 0.8, 0.62, 0.05, 0, 3.05, L / 2 - 1.98), c: 0xffffff }, { g: box(0.5, 0.2, 0.08, 0, 2.1, L / 2 - 0.46), c: 0xffffff });
    for (const s of [-1, 1]) g.push({ g: box(0.04, 0.7, 1.5, s * (W / 2 + 0.01), 3.1, L / 2 - 3.3), c: 0xffffff });
    for (const s of [-1, 1]) { P(box(0.05, 0.3, L - 1.4, s * 1.06, 1.75, -0.6), 0xffd23a); P(box(0.05, 0.06, L - 6, s * (W / 2 - 0.05), 2.35, -1.8), 0xf6f6f2); for (let i = 0; i < 6; i++) P(box(0.05, 1, 0.05, s * (W / 2 - 0.05), 1.85, -L / 2 + 1.4 + i * 2), 0xf6f6f2); P(box(0.05, 0.7, 2.4, s * 1.06, 3, -L / 2 + 3), DARK); }
    for (const z of [-4.6, -1.8]) P(new THREE.CylinderGeometry(0.7, 0.7, 0.16, 14).translate(0, 3.76, z), DARK);
    P(box(W, 0.6, 0.12, 0, 0.85, L / 2), 0xffd23a); P(box(W, 0.6, 0.12, 0, 0.85, -L / 2), 0xffd23a);
    under(b, L, W, 1.1, false);
    return stock(L, 2.7, 3.72, b, g);
  }
  if (kind === 'boxcar') {
    const L = 14, W = 2.9;
    paint(box(W, 2.7, L, 0, 2.45, 0)); P(box(W * 0.96, 0.12, L, 0, 3.86, 0), ROOF);
    for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) if (Math.abs(i - 4) > 1) P(box(0.07, 2.6, 0.1, s * (W / 2 + 0.02), 2.45, (i - 4) * 1.6), DARK); paint(box(0.12, 2.5, 3, s * (W / 2 + 0.04), 2.4, 0)); P(box(0.05, 0.1, 6, s * (W / 2 + 0.12), 1.2, 1.5), STEEL); P(box(0.05, 0.5, 0.06, s * (W / 2 + 0.12), 2.3, 1.2), 0xf6f6f2); }
    under(b, L, W, 1.1, false);
    return stock(L, W, 3.92, b, g);
  }
  if (kind === 'tanker') {
    const L = 14, r = 1.4;
    paint(new THREE.CapsuleGeometry(r, L - 1.6 - r * 1.2, 5, 16).rotateX(Math.PI / 2).scale(1, 1, 1).translate(0, 1.1 + r, 0));
    P(new THREE.CylinderGeometry(0.5, 0.55, 0.4, 12).translate(0, 1.1 + r * 2 + 0.1, 0), STEEL);
    for (const z of [-3.6, 0, 3.6]) P(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.14, 16).rotateX(Math.PI / 2).translate(0, 1.1 + r, z), DARK);
    P(box(2.6, 0.2, L, 0, 1.05, 0), DARK);
    under(b, L, 2.8, 1.1, false);
    return stock(L, 1.9, 1.1 + r * 2, b, g);
  }
  const L = 14, W = 2.6;
  P(box(W, 0.25, L, 0, 1.1, 0), DARK);
  // a container each way round, ribbed
  paint(box(2.44, 2.6, 12.2, 0, 2.55, 0));
  for (const s of [-1, 1]) for (let i = 0; i < 20; i++) P(box(0.04, 2.3, 0.1, s * 1.235, 2.55, (i - 9.5) * 0.6), i % 20 === 0 || i === 19 ? DARK : 0xa8a4ba);
  P(box(2.3, 0.05, 12, 0, 3.86, 0), ROOF);
  under(b, L, W, 1.1, false);
  return stock(L, 2.44, 3.88, b, g);
}

const MAKE: Record<Kind, () => Stock> = {
  tram: () => carriage({ L: 9.5, W: 2.4, H: 3.3, floor: 0.45, cab: 1, rake: 0.9, doors: 2, band: 0xfffbe8, roofGear: true }),
  tramMid: () => carriage({ L: 8, W: 2.4, H: 3.3, floor: 0.45, cab: 0, rake: 0, doors: 1, band: 0xfffbe8, pan: true }),
  metro: () => carriage({ L: 15, W: 2.8, H: 3.6, floor: 1, cab: 1, rake: 0.35, doors: 3, band: 0x2a2838 }),
  metroMid: () => carriage({ L: 15, W: 2.8, H: 3.6, floor: 1, cab: 0, rake: 0, doors: 3, band: 0x2a2838, roofGear: true }),
  train: () => carriage({ L: 19, W: 2.9, H: 3.8, floor: 1.1, cab: 1, rake: 1.5, doors: 2, band: 0xffd23a }),
  trainMid: () => carriage({ L: 19, W: 2.9, H: 3.8, floor: 1.1, cab: 0, rake: 0, doors: 2, band: 0xffd23a, pan: true }),
  little: () => carriage({ L: 9, W: 2.2, H: 3, floor: 0.8, cab: 1, rake: 0.3, doors: 1, band: 0xfffbe8 }),
  littleMid: () => carriage({ L: 9, W: 2.2, H: 3, floor: 0.8, cab: 0, rake: 0, doors: 1, band: 0xfffbe8 }),
  mono: () => carriage({ L: 11, W: 2.8, H: 3.3, floor: 0.35, cab: 1, rake: 1.7, doors: 1, band: 0xfffbe8 }),
  monoMid: () => carriage({ L: 11, W: 2.8, H: 3.3, floor: 0.35, cab: 0, rake: 0, doors: 2, band: 0xfffbe8 }),
  loco: () => goods('loco'), boxcar: () => goods('boxcar'), tanker: () => goods('tanker'), flat: () => goods('flat'),
};
/** the longest a train of each sort gets, how fast it goes (m/s), and its colours */
const SORTS: Record<string, { end: Kind; mid: Kind; n: number; v: number; brake: number; liveries: number[] }> = {
  tram: { end: 'tram', mid: 'tramMid', n: 3, v: 9, brake: 1.6, liveries: [0x1f9e6a, 0xd8344a, 0xffc62a, 0x2f7fe0, 0xf0a030] },
  light_rail: { end: 'tram', mid: 'tramMid', n: 5, v: 12, brake: 1.4, liveries: [0xe0405a, 0x2f8bff, 0x1f9e6a, 0xf6f6f2] },
  subway: { end: 'metro', mid: 'metroMid', n: 5, v: 14, brake: 1.3, liveries: [0xe6e6f0, 0xffa51a, 0xe0405a, 0x3cd38a, 0x5a8bff] },
  rail: { end: 'train', mid: 'trainMid', n: 6, v: 19, brake: 1.1, liveries: [0x3cb84a, 0x2f7fe0, 0xd8344a, 0xf6f6f2, 0x7a5ad0, 0xff8a2a] },
  narrow_gauge: { end: 'little', mid: 'littleMid', n: 4, v: 8, brake: 1.2, liveries: [0xb8383a, 0x1f7a56, 0xe8a030] },
  monorail: { end: 'mono', mid: 'monoMid', n: 5, v: 13, brake: 1.2, liveries: [0xf6f6f2, 0xffd24a, 0xff7ac0, 0x2fb0ff] },
};
/** the end carriage (or the engine) of a kind of line's train, by itself; the sorts there are */
export const TRAIN_SORTS = [...Object.keys(SORTS), 'goods'];
export function trainModel(sort: string) { const S = SORTS[sort], st = MAKE[S ? S.end : 'loco'](); return { body: st.body, glass: st.glass, colour: S ? S.liveries[0] : 0xd89030 }; }
const GOODS = [0xb8483a, 0x2f7fb8, 0x3a8a5a, 0xd89030, 0x6a6680, 0xe0dccc, 0x8a4a78, 0x24507a];

// ---- lines ---------------------------------------------------------------------------------

/** how a line ends: at the edge of the map, at the buffers, or running into another line */
type End = 'edge' | 'stop' | 'join';
export interface Line {
  kind: string;
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** the most each point can be taken at, with the bends after it (either way) in mind */
  lim: Float32Array;
  n: number; len: number;
  loop: boolean;
  ends: [End, End];
  /** where stations come, at the middle of the train */
  stops: number[];
  /** the way trains go (0: either) */
  way: 0 | 1 | -1;
  /** where another line's in the way: here, whose, and there */
  cross: { s: number; o: Line; os: number }[];
}

/** string the pieces of track together */
export function trackLines(md: MapData, tracks: { rw: Railway; P: number[] }[], half: number, left: boolean): Line[] {
  const use = tracks.filter((t) => !t.rw.tunnel && !t.rw.siding && t.P.length >= 6);
  // where they meet: at their ends, or part-way along another
  const cell = new Map<string, [number, number][]>(), K = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  use.forEach(({ P }, t) => { for (let i = 0; i < P.length / 3; i++) { const k = K(P[i * 3], P[i * 3 + 1]); let l = cell.get(k); if (!l) cell.set(k, l = []); l.push([t, i]); } });
  const cuts = use.map(({ P }) => new Set([0, P.length / 3 - 1])), node = new Map<string, number>();
  let nodes = 0;
  const id = (t: number, i: number) => `${t}:${i}`;
  const merge = (a: string, b: string) => { const x = node.get(a), y = node.get(b); if (x === undefined && y === undefined) { node.set(a, nodes); node.set(b, nodes++); } else if (x === undefined) node.set(a, y!); else if (y === undefined) node.set(b, x); else if (x !== y) for (const [k, v] of node) if (v === y) node.set(k, x); };
  use.forEach(({ P }, t) => {
    for (const i of [0, P.length / 3 - 1]) {
      const x = P[i * 3], z = P[i * 3 + 1], y = P[i * 3 + 2];
      for (const dx of [-4, 0, 4]) for (const dz of [-4, 0, 4]) for (const [o, j] of cell.get(K(x + dx, z + dz)) ?? []) {
        if ((o === t && j === i) || Math.hypot(use[o].P[j * 3] - x, use[o].P[j * 3 + 1] - z) > 1.2 || Math.abs(use[o].P[j * 3 + 2] - y) > 2.5) continue;
        cuts[o].add(j); merge(id(t, i), id(o, j));
      }
      if (!node.has(id(t, i))) node.set(id(t, i), nodes++);
    }
  });
  interface Piece { P: number[]; a: number; b: number; len: number; rw: Railway; used: boolean }
  const at = new Map<number, Piece[]>(), pieces: Piece[] = [];
  use.forEach(({ P, rw }, t) => {
    const c = [...cuts[t]].sort((p, q) => p - q);
    for (let k = 0; k + 1 < c.length; k++) {
      const Q = P.slice(c[k] * 3, c[k + 1] * 3 + 3), a = node.get(id(t, c[k])) ?? nodes++, b = node.get(id(t, c[k + 1])) ?? nodes++;
      let len = 0; for (let i = 3; i < Q.length; i += 3) len += Math.hypot(Q[i] - Q[i - 3], Q[i + 1] - Q[i - 2]);
      const e = { P: Q, a, b, len, rw, used: false };
      pieces.push(e); for (const n of [a, b]) { let l = at.get(n); if (!l) at.set(n, l = []); l.push(e); }
    }
  });
  /** heading of a piece as it leaves one of its ends, over the first few metres */
  const lead = (P: number[], end: boolean) => { const n = P.length / 3; let i = end ? n - 1 : 0; const x = P[i * 3], z = P[i * 3 + 1]; while ((end ? i > 0 : i < n - 1) && Math.hypot(P[i * 3] - x, P[i * 3 + 1] - z) < 6) i += end ? -1 : 1; const dx = P[i * 3] - x, dz = P[i * 3 + 1] - z, l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
  const back = (P: number[]) => { const Q: number[] = []; for (let i = P.length - 3; i >= 0; i -= 3) Q.push(P[i], P[i + 1], P[i + 2]); return Q; };
  const family = (k: string) => (k === 'light_rail' ? 'tram' : k);
  const lines: Line[] = [];
  for (const seed of pieces.slice().sort((a, b) => b.len - a.len)) {
    if (seed.used || seed.len < 8) continue;
    seed.used = true;
    let P = seed.P.slice(), a = seed.a, b = seed.b;
    const kinds = new Map([[seed.rw.kind, seed.len]]);
    // on from the end, then (turned round) on from the start
    for (let side = 0; side < 2; side++) {
      for (let k = 0; k < 400 && b !== a; k++) {
        const [dx, dz] = lead(P, true);
        let best: Piece | null = null, bs = 0.8, flip = false;
        for (const e of at.get(b) ?? []) {
          if (e.used || family(e.rw.kind) !== family(seed.rw.kind)) continue;
          for (const f of [false, true]) {
            if ((f ? e.b : e.a) !== b) continue;
            const [ex, ez] = lead(e.P, f), s = -(dx * ex + dz * ez) + (e.rw.name && e.rw.name === seed.rw.name ? 0.05 : 0);
            if (s > bs) { bs = s; best = e; flip = f; }
          }
        }
        if (!best) break;
        best.used = true;
        kinds.set(best.rw.kind, (kinds.get(best.rw.kind) ?? 0) + best.len);
        const Q = flip ? back(best.P) : best.P;
        P = P.concat(Q.slice(3)); b = flip ? best.a : best.b;
      }
      if (b === a) break;
      P = back(P); [a, b] = [b, a];
    }
    let len = 0; for (let i = 3; i < P.length; i += 3) len += Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2]);
    if (len < 140) continue;
    const loop = a === b;
    // even points along it, with the corners eased
    const n = Math.floor(len / DS) + 1, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
    let j = 0, s = 0, seg = Math.hypot(P[3] - P[0], P[4] - P[1]);
    for (let i = 0; i < n; i++) {
      while (i * DS > s + seg && j * 3 + 8 < P.length) { s += seg; j++; seg = Math.hypot(P[j * 3 + 3] - P[j * 3], P[j * 3 + 4] - P[j * 3 + 1]); }
      const u = seg ? Math.min(1, (i * DS - s) / seg) : 0, k = j * 3;
      x[i] = P[k] + (P[k + 3] - P[k]) * u; z[i] = P[k + 1] + (P[k + 4] - P[k + 1]) * u; y[i] = P[k + 2] + (P[k + 5] - P[k + 2]) * u;
    }
    const lim = new Float32Array(n).fill(99);
    for (let i = 3; i < n - 3; i++) {
      const ax = x[i] - x[i - 3], az = z[i] - z[i - 3], bx = x[i + 3] - x[i], bz = z[i + 3] - z[i], t = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
      if (t > 0.01) lim[i] = Math.max(3.5, Math.sqrt((1.5 * DS * 3) / t));
    }
    for (let i = 1; i < n; i++) lim[i] = Math.min(lim[i], Math.sqrt(lim[i - 1] ** 2 + 2 * DS));
    for (let i = n - 2; i >= 0; i--) lim[i] = Math.min(lim[i], Math.sqrt(lim[i + 1] ** 2 + 2 * DS));
    const rim = (i: number) => Math.max(Math.abs(x[i]), Math.abs(z[i])) > half - 12;
    const end = (nd: number, i: number): End => (rim(i) ? 'edge' : (at.get(nd)?.length ?? 0) > 1 ? 'join' : 'stop');
    lines.push({ kind: [...kinds].sort((p, q) => q[1] - p[1])[0][0], x, y, z, lim, n, len: (n - 1) * DS, loop, ends: [end(a, 0), end(b, n - 1)], stops: [], way: 0, cross: [] });
  }
  // stations: the nearest point of the line to each (tram stops stand right beside theirs)
  for (const l of lines) {
    const street = l.kind === 'tram' || l.kind === 'light_rail', found: number[] = [];
    for (const q of md.pois) {
      if (q.kind !== 'station' || (street ? q.sub !== 'tram_stop' && l.kind === 'tram' : q.sub === 'tram_stop')) continue;
      let bd = q.sub === 'tram_stop' ? 14 : 70, bi = -1;
      for (let i = 0; i < l.n; i += 2) { const d = Math.hypot(l.x[i] - q.x, l.z[i] - q.z); if (d < bd) { bd = d; bi = i; } }
      if (bi > 0) found.push(bi * DS);
    }
    for (const s of found.sort((a, b) => a - b)) if (!l.stops.length || s - l.stops[l.stops.length - 1] > 170) l.stops.push(s);
  }
  // a pair of tracks: keep to one side, as the traffic does
  const near = (l: Line, i: number) => { const j = Math.min(l.n - 2, i), dx = l.x[j + 1] - l.x[j], dz = l.z[j + 1] - l.z[j], h = Math.hypot(dx, dz) || 1; return [dx / h, dz / h]; };
  const grid = new Map<string, [Line, number][]>();
  for (const l of lines) for (let i = 0; i < l.n; i++) { const k = K(l.x[i], l.z[i]); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push([l, i]); }
  const about = function* (x: number, z: number) { for (const dx of [-4, 0, 4]) for (const dz of [-4, 0, 4]) yield* grid.get(K(x + dx, z + dz)) ?? []; };
  for (const l of lines) {
    let vote = 0, last = -99;
    for (let i = 2; i < l.n - 2; i += 2) {
      const [dx, dz] = near(l, i), seen = new Set<Line>();
      for (const [o, k] of about(l.x[i], l.z[i])) {
        if (o === l || seen.has(o) || Math.abs(o.y[k] - l.y[i]) > 2.5) continue;
        const rx = o.x[k] - l.x[i], rz = o.z[k] - l.z[i], [ex, ez] = near(o, k), d = Math.hypot(rx, rz);
        if (d > 6.5) continue;
        seen.add(o);
        const par = Math.abs(dx * ex + dz * ez) > 0.95;
        // (z runs south: positive is to the right)
        if (par && d > 2.4) vote += Math.sign(dx * rz - dz * rx);
        else if (d < (par ? 2.4 : 3) && i * DS - last > 12) { l.cross.push({ s: i * DS, o, os: k * DS }); last = i * DS; }
      }
    }
    if (Math.abs(vote) > 6) l.way = (vote > 0) === left ? 1 : -1;
  }
  return lines;
}

// ---- trains ---------------------------------------------------------------------------------

/** a carriage's roof, to stand on */
class RoofTop implements Surface {
  minX = 0; maxX = 0; minZ = 0; maxZ = 0;
  deck = true; name = 'train roof';
  constructor(public c: Coach) {}
  get pose() { return this.c; }
  set() { const c = this.c, r = c.st.len / 2 + 0.6; this.minX = c.x - r; this.maxX = c.x + r; this.minZ = c.z - r; this.maxZ = c.z + r; }
  height(x: number, z: number) {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return -Infinity;
    const c = this.c, dx = x - c.x, dz = z - c.z, s = Math.sin(c.yaw), k = Math.cos(c.yaw), u = dx * s + dz * k, v = dx * k - dz * s;
    // (as far as the next one: you can skate the length of the train)
    if (Math.abs(u) > c.st.len / 2 + 0.35 || Math.abs(v) > c.st.wid / 2) return -Infinity;
    return c.y + c.st.roof + Math.tan(c.pitch) * u;
  }
}

interface Coach {
  kind: Kind; st: Stock; colour: THREE.Color; top: RoofTop;
  /** its middle, back from the front of the train; which way it faces */
  at: number; face: 1 | -1;
  on: boolean; x: number; y: number; z: number; yaw: number; pitch: number;
}
interface Train {
  l: Line; coaches: Coach[]; len: number; vmax: number; brake: number; street: boolean;
  /** the front of the train along the line, and which way it's going */
  s: number; dir: 1 | -1; v: number;
  /** standing (seconds left), and the last stop it made */
  wait: number; last: number;
  hornCd: number; warned: number; passCd: number; clack: number; held: number;
  /** the back of the last carriage, for hanging on to (HITCH) */
  tail: { vx: number; vy: number; vz: number; vyaw: number; v: number; active: boolean; type: { len: number } };
}

/** somewhere a train is, or is about to be, for the cars to keep clear of */
export interface TrainSpot { x: number; y: number; z: number; hx: number; hz: number; v: number; /** the train itself, not just the track ahead of it */ body: boolean }
interface CarLike { active: boolean; x: number; y: number; z: number; yaw: number; v: number }

const _e = new THREE.Euler();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _1 = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), XAX = new THREE.Vector3(1, 0, 0), _d = new THREE.Vector3();

export class Trains implements Actor {
  readonly group = new THREE.Group();
  readonly lines: Line[];
  readonly trains: Train[] = [];
  /** the cars about (they're braked for) */
  cars: () => readonly CarLike[] = () => [];
  /** what the traffic has to keep clear of, near the player */
  readonly spots: TrainSpot[] = [];
  private rnd: () => number;
  private stocks = new Map<Kind, { st: Stock; body: THREE.InstancedMesh; glass: THREE.InstancedMesh | null; used: number }>();
  private glass = toon(GLASS, { detail: false, emissive: 0xffd98a, emissiveIntensity: 0 }).clone();
  /** what's been painted on them (world/streetpaint.ts) */
  paint: RidingPaint | null = null;
  private frame = 0;
  private view = new View();
  private pt = { x: 0, y: 0, z: 0 };
  private pt2 = { x: 0, y: 0, z: 0 };
  private half: number;

  constructor(md: MapData, private world: World, tracks: { rw: Railway; P: number[] }[], left: boolean, spawn: { x: number; z: number }, max: number, seed: number) {
    this.group.name = 'trains';
    this.rnd = mulberry32(seed);
    this.half = world.half;
    this.lines = trackLines(md, tracks, world.half, left);
    // the longest lines, those near where you start first
    const worth = (l: Line) => { let d = 1e9; for (let i = 0; i < l.n; i += 8) d = Math.min(d, Math.hypot(l.x[i] - spawn.x, l.z[i] - spawn.z)); return l.len * (0.4 + 200 / (200 + d)); };
    const order = this.lines.map((l) => [l, worth(l)] as const).sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    for (const l of order) { if (this.trains.length >= max) break; const t = this.makeTrain(l); if (t) this.trains.push(t); }
    // and a second on the long ones that only go one way
    for (const t of this.trains.slice()) { if (this.trains.length >= max) break; if (t.l.len < 900 || (!t.l.way && !t.l.loop)) continue; const o = this.makeTrain(t.l, t); if (o) this.trains.push(o); }
    for (const t of this.trains) for (const c of t.coaches) {
      let e = this.stocks.get(c.kind);
      if (!e) this.stocks.set(c.kind, e = { st: c.st, body: null!, glass: null, used: 0 });
      e.used++;
    }
    const mat = toon(0xffffff, { vertexColors: true, detail: false, paintMask: true, bands: 3 });
    for (const [k, e] of this.stocks) {
      const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => { const i = new THREE.InstancedMesh(g, m, e.used); i.name = `train ${k}`; i.frustumCulled = false; i.count = 0; this.group.add(i); return i; };
      e.body = mesh(e.st.body, mat); e.body.setColorAt(0, new THREE.Color(0xffffff));
      if (e.st.glass) e.glass = mesh(e.st.glass, this.glass);
    }
    for (const t of this.trains) for (const c of t.coaches) this.pose(t, c);
  }

  setNight(k: number) { (this.glass as THREE.MeshToonMaterial).emissiveIntensity = k * 0.95; }

  private built = new Map<Kind, Stock>();
  private makeTrain(l: Line, other?: Train): Train | null {
    const S = SORTS[l.kind] ?? SORTS.rail, open = l.loop || (l.ends[0] === 'edge' && l.ends[1] === 'edge');
    const get = (k: Kind) => { let s = this.built.get(k); if (!s) this.built.set(k, s = MAKE[k]()); return s; };
    // goods on the main line now and then, if it can run straight through (the engine's at the front)
    const freight = l.kind === 'rail' && open && l.len > 500 && this.rnd() < (l.stops.length ? 0.35 : 0.7);
    const kinds: Kind[] = [];
    if (freight) { kinds.push('loco'); const n = 5 + Math.floor(this.rnd() * 3); for (let i = 0; i < n; i++) kinds.push((['boxcar', 'tanker', 'flat'] as const)[Math.floor(this.rnd() * 3)]); }
    else {
      const e = get(S.end).len, m = get(S.mid).len;
      // (short enough to get along the line)
      let n = S.n; while (n > 2 && 2 * e + (n - 2) * m > l.len * 0.4) n--;
      if (2 * e > l.len * 0.45) return null;
      for (let i = 0; i < n; i++) kinds.push(i && i < n - 1 ? S.mid : S.end);
    }
    const colour = new THREE.Color(S.liveries[Math.floor(this.rnd() * S.liveries.length)]), coaches: Coach[] = [];
    let at = 0;
    kinds.forEach((k, i) => {
      const st = get(k), c: Coach = { kind: k, st, colour: freight ? new THREE.Color(GOODS[Math.floor(this.rnd() * GOODS.length)]) : colour, top: null!, at: at + st.len / 2, face: i === kinds.length - 1 && !freight ? -1 : 1, on: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, };
      c.top = new RoofTop(c); coaches.push(c); at += st.len + 0.5;
    });
    const dir = l.way || (this.rnd() < 0.5 ? 1 : -1), len = at - 0.5;
    const t: Train = {
      l, coaches, len, vmax: (freight ? 13 : S.v) * (0.92 + this.rnd() * 0.12), brake: S.brake, street: l.kind === 'tram' || l.kind === 'light_rail', s: 0, dir, v: 0, wait: 0, last: -1e9, hornCd: 0, warned: 0, passCd: 0, clack: 0, held: 0,
      tail: { vx: 0, vy: 0, vz: 0, vyaw: 0, v: 0, active: false, type: { len: 0 } },
    };
    if (other) t.s = l.loop ? (other.s + l.len / 2) % l.len : other.s > l.len / 2 ? other.s - l.len / 2 : other.s + l.len / 2;
    else { const [lo, hi] = this.room(t); t.s = lo + (hi - lo) * (0.2 + this.rnd() * 0.6); }
    t.v = t.vmax * 0.6;
    return t;
  }

  /** how far the front of the train may go, either way */
  private room(t: Train): [number, number] {
    const l = t.l, gap = (e: End) => (e === 'edge' ? -t.len - 5 : e === 'join' ? 16 : 3), a = gap(l.ends[0]), b = gap(l.ends[1]);
    // (off the edge the whole train goes; at the buffers the front stops there, and the back has to fit too)
    return t.dir > 0 ? [l.ends[0] === 'edge' ? 0 : a + t.len, l.len - b] : [a, l.len - (l.ends[1] === 'edge' ? 0 : b + t.len)];
  }

  /** a point on the line; false if that's off the end of it */
  private on(l: Line, s: number, out: { x: number; y: number; z: number }) {
    if (l.loop) s = ((s % l.len) + l.len) % l.len;
    const off = s < 0 || s > l.len, i = Math.max(0, Math.min(l.n - 2, Math.floor(s / DS))), u = s / DS - i;
    out.x = l.x[i] + (l.x[i + 1] - l.x[i]) * u; out.z = l.z[i] + (l.z[i + 1] - l.z[i]) * u; out.y = l.y[i] + (l.y[i + 1] - l.y[i]) * Math.min(1, Math.max(0, u)) + RAIL;
    return !off;
  }

  private pose(t: Train, c: Coach) {
    const m = t.s - t.dir * c.at, b = c.st.len * 0.35, f = this.pt, r = this.pt2;
    const a1 = this.on(t.l, m + t.dir * b, f), a2 = this.on(t.l, m - t.dir * b, r);
    c.x = (f.x + r.x) / 2; c.y = (f.y + r.y) / 2; c.z = (f.z + r.z) / 2;
    const lim = this.half - 1;
    c.on = (a1 || a2) && Math.abs(c.x) < lim && Math.abs(c.z) < lim;
    const dx = (f.x - r.x) * c.face, dz = (f.z - r.z) * c.face, d = Math.hypot(dx, dz) || 1;
    c.yaw = Math.atan2(dx, dz); c.pitch = Math.atan2((f.y - r.y) * c.face, d);
  }

  /** the speed it can do from here, with everything along the way in mind */
  private target(t: Train, px: number, py: number, pz: number, dt: number) {
    const l = t.l, N = l.n, at = (s: number) => { let i = Math.round(s / DS); if (l.loop) i = ((i % (N - 1)) + N - 1) % (N - 1); return l.lim[Math.max(0, Math.min(N - 1, i))]; };
    let v = t.vmax;
    // bends: the whole train has to be through one before it picks up again
    for (let d = 0; d <= t.len; d += 12) v = Math.min(v, at(t.s - t.dir * d));
    const need = (d: number, a = t.brake) => Math.sqrt(2 * a * Math.max(0, d));
    // the end of the line, or the next station
    if (!l.loop) { const [lo, hi] = this.room(t), e = l.ends[t.dir > 0 ? 1 : 0]; if (e !== 'edge') v = Math.min(v, need((t.dir > 0 ? hi - t.s : t.s - lo) - 0.3)); }
    for (const q of l.stops) {
      let d = (q - t.s) * t.dir + t.len / 2;
      if (l.loop) d = ((d % l.len) + l.len) % l.len;
      if (d > 160 || d < -1 || t.last === q) continue;
      if (d < 0.6) { t.wait = 8 + this.rnd() * 7; t.last = q; return 0; }
      v = Math.min(v, Math.max(0.5, need(d)));
    }
    if (t.last > -1e8) { let d = (t.last - t.s) * t.dir + t.len / 2; if (l.loop) d = ((d + l.len * 1.5) % l.len) - l.len / 2; if (Math.abs(d) > 90) t.last = -1e9; }
    // another train on the same line, or going across it
    for (const o of this.trains) if (o !== t && o.l === l && o.dir === t.dir) {
      let g = (o.s - t.s) * t.dir - o.len; if (l.loop) g = ((g % l.len) + l.len) % l.len;
      if (g > -5 && g < 150) v = Math.min(v, need(g - 25));
    }
    for (const c of l.cross) {
      const d = (c.s - t.s) * t.dir;
      if (d < 4 || d > 70) continue;
      for (const o of this.trains) {
        if (o.l !== c.o) continue;
        const f = (c.os - o.s) * o.dir; // (how far its front has to go to get there)
        if (f > -o.len - 6 && (f < 6 || (f < 45 && o.v > 0.5 && (o.v > t.v || f < d)))) v = Math.min(v, need(d - 8, 2));
      }
    }
    // anything on the track in front: cars, or you
    const reach = Math.min(75, (t.v * t.v) / (2 * 2.2) + 14), p = this.pt, q = this.pt2;
    let clear = Infinity;
    t.hornCd -= dt;
    this.on(l, t.s, p);
    const cars = this.cars(), closeBy = Math.hypot(p.x - px, p.z - pz) < reach + 30;
    for (let d = 2; d < reach; d += 3) {
      if (!this.on(l, t.s + t.dir * d, q)) break;
      const hx = q.x - p.x, hz = q.z - p.z, h = Math.hypot(hx, hz) || 1;
      if (closeBy && Math.abs(py - q.y) < 1.8 && Math.abs((px - q.x) * hz - (pz - q.z) * hx) / h < 1.7 && Math.abs((px - q.x) * hx + (pz - q.z) * hz) / h < 2) { clear = Math.min(clear, d); t.warned = 3; }
      for (const c of cars) if (c.active && Math.abs(c.x - q.x) < 4 && Math.abs(c.z - q.z) < 4 && Math.abs(c.y - q.y) < 2) {
        const a = Math.abs((c.x - q.x) * hz - (c.z - q.z) * hx) / h, al = Math.abs((c.x - q.x) * hx + (c.z - q.z) * hz) / h, along = (Math.sin(c.yaw) * hx + Math.cos(c.yaw) * hz) / h;
        // (one coming the other way in the next lane isn't in the way)
        if (al > 2 || a > (along < -0.5 ? 0.9 : 1.9)) continue;
        if (along > 0.7 && c.v > t.v) continue;
        clear = Math.min(clear, d - 2.5 + (along > 0.7 ? c.v * 1.2 : 0));
      }
      if (clear < Infinity) break;
      p.x = q.x; p.y = q.y; p.z = q.z;
    }
    if (clear < Infinity) { v = Math.min(v, need(clear - 3, 2.2)); t.held += dt; } else t.held = 0;
    return v;
  }

  update(dt: number, ses: Session) {
    const P = ses.player, px = P.pos.x, py = P.pos.y, pz = P.pos.z, dyn = this.world.dynamic;
    this.frame++;
    const spots = this.frame % 5 === 0;
    if (spots) this.spots.length = 0;
    for (const t of this.trains) {
      const l = t.l;
      if (t.wait > 0) { t.wait -= dt; t.v = 0; } else {
        const v = this.target(t, px, py, pz, dt);
        // (away gently, and never quite as sharply as a car)
        t.v = v < t.v ? Math.max(v, t.v - 2.6 * dt) : Math.min(v, t.v + 0.85 * dt);
        t.s += t.v * t.dir * dt;
        if (l.loop) t.s = ((t.s % l.len) + l.len) % l.len;
        else {
          const [lo, hi] = this.room(t), end = t.dir > 0 ? t.s >= hi - 0.35 : t.s <= lo + 0.35;
          if (end && l.ends[t.dir > 0 ? 1 : 0] === 'edge') {
            // gone: the next comes in after a while, from the same side on a line that goes one way
            if (!l.way || (l.ends[0] !== 'edge' || l.ends[1] !== 'edge')) t.dir = -t.dir as 1 | -1;
            t.s = t.dir > 0 ? 0 : l.len; t.v = t.vmax * 0.7; t.wait = 6 + this.rnd() * 16; t.last = -1e9;
          } else if (end && t.v < 0.5) {
            // the end of the line: the driver walks through to the other cab
            t.s -= t.dir * t.len; t.dir = -t.dir as 1 | -1; t.wait = 9 + this.rnd() * 8; t.last = -1e9; t.v = 0;
            t.coaches.reverse(); let at = 0; for (const c of t.coaches) { c.at = at + c.st.len / 2; at += c.st.len + 0.5; c.face = -c.face as 1 | -1; }
          }
        }
      }
      let near = Infinity, by: Coach | null = null;
      for (const c of t.coaches) {
        this.pose(t, c);
        if (!c.on) continue;
        const d = Math.hypot(c.x - px, c.z - pz);
        if (d < near) { near = d; by = c; }
        if (d < c.st.len / 2 + 25) { c.top.set(); dyn.push(c.top); this.touch(t, c, ses); }
      }
      const last = t.coaches[t.coaches.length - 1], q = t.tail;
      q.active = last.on; q.v = t.v; q.vx = last.x; q.vy = last.y - RAIL; q.vz = last.z; q.vyaw = last.yaw + (last.face < 0 ? Math.PI : 0); q.type.len = last.st.len;
      this.noise(t, near, by, ses, dt);
      if (spots && near < 280) this.mark(t);
    }
    this.draw(ses);
  }

  /** the train against the skater: thrown clear of one that's moving, stopped by one that isn't */
  private touch(t: Train, c: Coach, ses: Session) {
    const P = ses.player, dx = P.pos.x - c.x, dz = P.pos.z - c.z, sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
    const u = dx * sn + dz * cs, v = dx * cs - dz * sn, L = c.st.len / 2 + 0.4, W = Math.max(c.st.wid, 2.2) / 2 + 0.35, dy = P.pos.y - c.y;
    if (dy < -1.2 || dy > c.st.roof - 0.4 || Math.abs(u) > L || Math.abs(v) > W || P.state === 'wall') return;
    const s = Math.sign(v) || 1, front = u * c.face > L - 2.5 && c === t.coaches[0];
    const nx = cs * s, nz = -sn * s; // out to the side
    if (t.v > 2 && front) {
      if (P.stun > 0) { P.pos.x += nx * (W - Math.abs(v)); P.pos.z += nz * (W - Math.abs(v)); return; }
      _d.set(sn * c.face * 0.55 + nx * 0.85, 0, cs * c.face * 0.55 + nz * 0.85).normalize();
      P.knock(ses, _d, Math.min(20, t.v * 0.9 + 6));
      P.pos.x += nx * 0.6; P.pos.z += nz * 0.6;
      ses.sfx('hit', P.pos); ses.camera.shake(0.45, 0.35);
      t.warned = 0;
      return;
    }
    if (P.state === 'grind') P.rail = null;
    if (P.state === 'grind') P.state = 'skate';
    // the side of it, or the end of one that's standing
    if (L - Math.abs(u) < W - Math.abs(v)) { const e = Math.sign(u) || 1, pen = L - Math.abs(u); P.pos.x += sn * e * pen; P.pos.z += cs * e * pen; const vn = (P.vel.x * sn + P.vel.z * cs) * e; if (vn < 0) { P.vel.x -= sn * e * vn; P.vel.z -= cs * e * vn; } }
    else { const pen = W - Math.abs(v); P.pos.x += nx * pen; P.pos.z += nz * pen; const vn = P.vel.x * nx + P.vel.z * nz; if (vn < 0) { P.vel.x -= nx * vn; P.vel.z -= nz * vn; } }
  }

  private noise(t: Train, near: number, by: Coach | null, ses: Session, dt: number) {
    t.passCd -= dt; t.warned -= dt;
    if (!by || near > 90) return;
    _p.set(by.x, by.y + 1, by.z);
    if (t.warned > 2.9 && t.hornCd <= 0) { ses.sfx(t.street ? 'tramBell' : 'trainHorn', _p); t.hornCd = 2.2; }
    if (near > 45 || t.v < 2) return;
    // over the joints: a pair of knocks for each carriage
    t.clack -= t.v * dt;
    if (t.clack <= 0) { t.clack = by.st.len * 0.55; ses.sfx('trainClack', _p, Math.min(1, t.v / 14) * (t.street ? 0.6 : 1)); }
    if (near < by.st.len / 2 + 4 && t.passCd <= 0 && t.v > 5) {
      t.passCd = 12; ses.sfx('trainPass', _p, Math.min(1, t.v / 16));
      // you were on the track in front of it, and now you aren't
      if (t.warned > 0 && ses.player.state !== 'stun' && !ses.player.carried) ses.player.addTrick(ses, 'CLOSE CALL', 250);
    }
  }

  /** where it is and where it's about to be, for the traffic */
  private mark(t: Train) {
    const l = t.l, put = (s: number, body: boolean) => {
      const a = this.pt, b = this.pt2;
      if (!this.on(l, s, a)) return;
      this.on(l, s + t.dir * 2, b);
      const hx = b.x - a.x, hz = b.z - a.z, h = Math.hypot(hx, hz) || 1;
      this.spots.push({ x: a.x, y: a.y - RAIL, z: a.z, hx: hx / h, hz: hz / h, v: t.v, body });
    };
    for (let d = 0; d <= t.len; d += 3) put(t.s - t.dir * d, true);
    if (t.wait > 2.5) return;
    const ahead = Math.min(80, 8 + t.v * 5);
    for (let d = 3; d < ahead; d += 3) put(t.s + t.dir * d, false);
  }

  private draw(ses: Session) {
    const view = this.view.look(ses.camera.cam);
    for (const e of this.stocks.values()) e.used = 0;
    this.paint?.begin();
    cast.begin('trains');
    for (const t of this.trains) for (const c of t.coaches) {
      if (!c.on || !view.sees(c.x, c.y + 2, c.z, c.st.len / 2 + 1.5)) continue;
      const e = this.stocks.get(c.kind)!, i = e.used++;
      _q.setFromAxisAngle(UP, c.yaw); if (c.pitch) _q.multiply(_q2.setFromAxisAngle(XAX, -c.pitch));
      // (a carriage rocks along, each in its own time, more the faster it's going)
      const rock = Math.min(1, t.v / 14); if (rock > 0.02) { const u = t.s * 0.21 + c.at * 0.37; _q.multiply(_q2.setFromEuler(_e.set(Math.sin(u * 1.7) * 0.0022 * rock, 0, (Math.sin(u) * 0.009 + Math.sin(u * 2.3 + 1) * 0.004) * rock))); }
      _m.compose(_p.set(c.x, c.y + Math.abs(Math.sin(t.s * 0.33 + c.at)) * 0.012 * rock, c.z), _q, _1);
      cast.car('trains', _m, c.st.len, c.st.wid, c.st.roof, -c.st.len / 2, c.st.len / 2);
      e.body.setMatrixAt(i, _m); e.body.setColorAt(i, c.colour); e.glass?.setMatrixAt(i, _m);
      this.paint?.put(_m, c, c.kind, c.st.wid);
    }
    this.paint?.end();
    for (const e of this.stocks.values()) for (const m of [e.body, e.glass]) if (m) { m.count = e.used; m.visible = e.used > 0; uploadUsed(m); }
  }
}
