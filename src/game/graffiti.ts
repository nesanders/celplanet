import { stepped } from '../render/style';
import type { Room } from '../world/interiors';
import type { Say } from '../ui/voice';
import * as THREE from 'three';
import { dampAngle, mulberry32 } from '../core/math';
import { bounds, pointInRing, ringCentroid } from '../geo/geom';
import { GRADIENT_3, toon } from '../render/toon';
import { nearOnly, type NearInstances } from '../render/nearinst';
import { uploadUsed } from '../render/instdirty';
import { bake, type Part } from '../sim/meshes';
import type { City } from '../world/city';
import type { BuildingInfo } from '../world/buildings';
import type { Actor, Session } from './session';
import { deal, PieceGame, type Dir, type NoteKind, type StageId } from './piece';
import { drawTag, fontReady, type TagDesign } from './tagdesign';
import { MONUMENT } from '../render/streetart';
import { openGround } from '../world/props';
import { Oriented } from '../world/collision';

// Paint cans and tag spots. Every square mile gets the same set of spots for everyone, picked
// from its real walls and roofs: blank walls on busy streets take a quick TAG (one can, sprayed
// on the move); big walls and flat roofs take a PIECE (three cans, sprayed to the beat of
// whatever's on the Walkman: four presses, judged on timing). Cans sit on rails, roofs and
// street corners and come back after a while. Paint pays more the higher up it is, and the highest
// roof there's a way up to takes the CROWN PIECE. What you've tagged is saved per square mile.

export type SpotKind = 'tag' | 'piece' | 'roof';

export interface Spot {
  id: number; kind: SpotKind;
  /** centre of the art, its facing, and the direction its text runs */
  c: THREE.Vector3; n: THREE.Vector3; u: THREE.Vector3;
  w: number; h: number;
  /** where it would be if there weren't a doorway there (its saved tag goes by this) */
  was?: THREE.Vector3;
  /** where you stand to spray it */
  stand: THREE.Vector3;
  tagged: boolean;
  /** what it pays, times over: more the higher up it is */
  mult: number;
  /** it's on a plain panel put up over whatever the wall has there (windows, mostly) */
  panel?: boolean;
  /** it's in a room (interiors.ts): only from in there */
  room?: Room;
  /** the one at the top of the square */
  crown?: boolean;
  /** how many skaters you need riding with you to paint it (recruits.ts) */
  crew?: number;
  art: THREE.Mesh | null;
  reveal: { value: number };
  /** its blank frame is showing */
  framed: boolean;
  marker: THREE.Sprite;
}

const home = (s: Spot) => s.was ?? s.c;

/** a tag saved by where it is on Earth (dy: height above the ground in front of it) */
interface GeoTag { la: number; lo: number; dy: number; nx: number; ny: number; nz: number; ux: number; uz: number; w: number; h: number; k: SpotKind; t: number }

type CanSpot = 'room' | 'rail' | 'roof' | 'ground' | 'air' | 'park' | 'steps' | 'water' | 'path';
interface Can { pos: THREE.Vector3; away: number; where: CanSpot; room?: Room | null }
/** what's coming up, for the on-screen helper tips (the HUD words it) */
export interface Ahead { key: string; what: SpotKind; dist: number; dir: number; need: number; /** skaters it still wants with you */ crew: number }
/** somewhere to paint that isn't one of the square's own spots */
export type Wall = Pick<Spot, 'kind' | 'c' | 'n' | 'u' | 'w' | 'h' | 'stand' | 'panel'>;

export const CAN_MAX = 10;
/** metres up that a spot pays double and triple from, and what the crown piece pays */
export const HIGH = 12, HIGHER = 35, CROWN_PAYS = 5;
/** and what the big board inside a room pays */
export const ROOM_PAYS = 2;
const COST: Record<SpotKind, number> = { tag: 1, piece: 3, roof: 3 };

/** what the HUD needs to draw the beat bar during a piece */
export interface Rhythm {
  /** `d`: beats till it's due (under 0: gone by) */
  notes: { d: number; len: number; kind: NoteKind; dir: Dir; j: number; on: boolean; got: number; need: number }[];
  /** the stage it's at, all of them, and how far into the beat it is */
  stage: StageId; stages: StageId[]; at: number; ph: number; soon: boolean;
  /** how the last one went, and how long ago; how many in a row; what it came to, when it's done */
  last: { text: string; j: number; t: number } | null; streak: number; end: { text: string; good: boolean; t: number } | null;
  colours: [string, string]; spot: SpotKind;
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), canM = new THREE.Matrix4();

function spriteCanvas(kind: SpotKind, mult = 1, crew = 0) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const col = kind === 'tag' ? '#ff2e88' : kind === 'piece' ? '#ffd400' : '#1ee3ff';
  // a fat diamond pin with a spray can in it
  g.translate(64, 60);
  g.fillStyle = col; g.strokeStyle = '#14082b'; g.lineWidth = 8; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, -52); g.lineTo(44, -6); g.lineTo(0, 56); g.lineTo(-44, -6); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fffbe0'; g.strokeStyle = '#14082b'; g.lineWidth = 4;
  g.beginPath(); g.roundRect(-13, -18, 26, 40, 5); g.fill(); g.stroke();
  g.fillStyle = '#14082b'; g.fillRect(-6, -28, 12, 10); g.fillRect(-13, -4, 26, 6);
  if (mult > 1) {
    // up high: a gold star for each time over it pays
    for (let k = 0; k < mult; k++) {
      const x = (k - (mult - 1) / 2) * 34, y = mult > 2 && k === 1 ? -50 : -40;
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? 8 : 18; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
      g.closePath(); g.fillStyle = '#ffd400'; g.strokeStyle = '#14082b'; g.lineWidth = 6; g.stroke(); g.fill();
    }
  }
  // it takes more than one: a head for each skater wanted
  for (let k = 0; k < crew; k++) {
    const x = (k - (crew - 1) / 2) * 27, y = 48;
    g.fillStyle = '#b4ff3a'; g.strokeStyle = '#14082b'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(x - 13, y + 17); g.quadraticCurveTo(x, y - 4, x + 13, y + 17); g.closePath(); g.stroke(); g.fill();
    g.beginPath(); g.arc(x, y - 4, 8, 0, 7); g.stroke(); g.fill();
  }
  if (kind !== 'tag' && !crew) { g.fillStyle = '#14082b'; g.font = 'bold 18px Bungee, sans-serif'; g.textAlign = 'center'; g.fillText('×3', 0, 44); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** an open spot: a chalked frame with corner brackets, waiting for your name */
function frameTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  const m = 14, L = 70;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [col, lw] of [['#14082b', 16], ['#fffbe0', 8]] as const) {
    g.strokeStyle = col; g.lineWidth = lw;
    g.beginPath();
    for (const [x, y, dx, dy] of [[m, m, 1, 1], [512 - m, m, -1, 1], [512 - m, 256 - m, -1, -1], [m, 256 - m, 1, -1]]) {
      g.moveTo(x + dx * L, y); g.lineTo(x, y); g.lineTo(x, y + dy * L * 0.7);
    }
    g.stroke();
  }
  g.setLineDash([14, 16]); g.strokeStyle = 'rgba(255,251,224,0.9)'; g.lineWidth = 4;
  g.strokeRect(m + 30, m + 30, 512 - 2 * m - 60, 256 - 2 * m - 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function canGeometry() {
  const P: Part[] = [
    { g: new THREE.CylinderGeometry(0.16, 0.16, 0.5, 14).translate(0, 0.25, 0), c: 0xffffff },
    { g: new THREE.CylinderGeometry(0.165, 0.165, 0.14, 14).translate(0, 0.22, 0), c: 0xfffbe0, paint: false },
    { g: new THREE.SphereGeometry(0.16, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.5, 0), c: 0xe8e6f2, paint: false },
    { g: new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8).translate(0, 0.66, 0), c: 0x302a5c, paint: false },
  ];
  const g = bake(P);
  g.translate(0, -0.35, 0);
  return g;
}

export class Graffiti implements Actor {
  readonly group = new THREE.Group();
  spots: Spot[] = [];
  /** a few hard-to-reach walls nobody's using: for somebody else's mark */
  spare: Wall[] = [];
  /** how many skaters are riding with you */
  mates: () => number = () => 0;
  /** the wall being painted now */
  get wall(): Spot | null { return this.piece?.spot ?? null; }
  cans: Can[] = [];
  held = 3;
  design: TagDesign;
  /** the spot you're close enough to spray, and what pressing SPRAY would do */
  near: Spot | null = null;
  /** something worth a tip coming up (when nothing is in reach) */
  ahead: Ahead | null = null;
  rhythm: Rhythm | null = null;
  /** for the HUD and the pause menu */
  get done() { return this.spots.reduce((n, s) => n + (s.tagged ? 1 : 0), 0); }
  /** beat clock from the Walkman: beats since it started, and the tempo (null when it's off) */
  beat: () => { beats: number; bpm: number } | null = () => null;
  announce: Say = () => {};
  /** a piece (wall or roof) just went up: `burner` when every note was fresh */
  onPiece: (s: Spot, burner: boolean) => void = () => {};
  /** a spot of this square just got tagged by you (a tag, or a finished piece) */
  onTagged: (s: Spot) => void = () => {};

  private texTag: THREE.CanvasTexture;
  private texPiece: THREE.CanvasTexture;
  private canMesh!: THREE.InstancedMesh;
  private canNear!: NearInstances;
  private piece: {
    spot: Spot; game: PieceGame; /** the beat its first note falls on */ first: number; bpm: number; by: number; clock: 'music' | 'own';
    /** beats so far, the music's own count when last looked at, and how long that's stood still */
    now: number; heard: number; still: number; ticks: number;
    /** the painting half done: how much of each coat's on, a flash, and a sweep of light over it at the end */
    work: { uCoat: { value: THREE.Vector3 }; uPop: { value: number }; uSweep: { value: number }; tSketch: { value: THREE.Texture }; tFill: { value: THREE.Texture } };
    /** where the can's pointing on it (-0.5..0.5 each way), which way it was last pushed, and where it's watched from */
    tip: { x: number; y: number }; push: { x: number; y: number }; view?: { eye: THREE.Vector3; at: THREE.Vector3; /** from `at` to the eye, and how much of that */ off: THREE.Vector3; k: number }; stage: number; dir: Dir | -1; idle: boolean;
    last: { text: string; j: number; t: number } | null; hiss: number; end: { text: string; good: boolean; t: number; fresh: boolean } | null;
  } | null = null;
  private paints: THREE.Color[];
  /** the stages of the last one, so the next is something else */
  private lastDeal = '';
  private coats: { sketch: THREE.CanvasTexture; fill: THREE.CanvasTexture } | null = null;
  private hand: THREE.Mesh | null = null;
  /** busy with a piece */
  get painting() { return !!this.piece; }
  private quick: { spot: Spot; t: number } | null = null;
  private sprayT = 0;
  private time = 0;
  private storeKey = '';
  /** the spots as they were before the extra tags (for saves made then) */
  private legacy: Spot[] = [];

  constructor(private city: City, design: TagDesign, private place: { lat: number; lon: number; name: string; seed: number }, private richness = 1) {
    this.design = design; this.paints = [design.fill, design.fill2, design.shine].map((c) => new THREE.Color(c));
    this.group.name = 'graffiti';
    this.texTag = new THREE.CanvasTexture(drawTag(design, 'tag', 512, 256, 3));
    this.texPiece = new THREE.CanvasTexture(drawTag(design, 'piece', 1024, 512, 3));
    for (const t of [this.texTag, this.texPiece]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
  }

  /** find the walls and put the cans out, a building at a time (before anything else is asked of it) */
  *build(): Generator<void, this> {
    const { place } = this;
    yield* this.pickSpots();
    yield;
    this.placeCans();
    yield;
    // (v2: the numbering of the walls changed when dense squares got more of them)
    this.storeKey = `celplanet.walls2.${(place.seed >>> 0).toString(16)}`;
    this.load();
    this.loadGeo();
    // (nobody's mark goes where you've painted, this square or the next one over)
    this.spare = this.spare.filter((s) => !this.yours(s));
    const can = canGeometry();
    this.canMesh = new THREE.InstancedMesh(can, toon(0xffffff, { vertexColors: true, paintMask: true, detail: false }), this.cans.length);
    this.canMesh.frustumCulled = false;
    const cols = [0xff2e88, 0xffd400, 0x1ee3ff, 0x5cff6a, 0xff6a00, 0xa75cff];
    const col = new THREE.Color();
    this.cans.forEach((_, i) => this.canMesh.setColorAt(i, col.setHex(cols[i % cols.length])));
    this.group.add(this.canMesh);
    this.canNear = nearOnly(this.canMesh, 160);
    this.poseCans();
    return this;
  }

  // ---- the spots -------------------------------------------------------------

  private *pickSpots(): Generator<void, void> {
    const { world, roads, buildings } = this.city;
    const r = mulberry32(this.place.seed ^ 0x7a6);
    type Cand = { kind: SpotKind; score: number; extra?: boolean; make: () => Omit<Spot, 'id' | 'tagged' | 'mult' | 'art' | 'reveal' | 'framed' | 'marker'> };
    // the extra single-can walls draw from their own dice, so the original walls (and the progress
    // saved against them) come out exactly as before
    const r2 = mulberry32(this.place.seed ^ 0x51a7);
    const cands: Cand[] = [];
    /** where a piece fits in the middle of a flat roof, along its longest edge */
    const hatch = (info: BuildingInfo) => !!info.sig?.includes('|hatch');
    /** roofs with no room among what's standing on them */
    const full = new Set<BuildingInfo>();
    const roofPlace = (info: BuildingInfo, most: number) => {
      const ring = info.b.outer, n = ring.length / 2, [cx, cz] = ringCentroid(ring);
      // (a skybridge passing over doesn't count)
      const under = world.surfaceAt(cx, cz)?.name === 'skybridge' ? info.top + 0.5 : Infinity;
      if (!pointInRing(cx, cz, ring) || Math.abs(world.groundAt(cx, cz, under) - info.top) > 0.3) return null;
      let best = 0, ux = 1, uz = 0;
      for (let e = 0; e < n; e++) { const f = (e + 1) % n, dx = ring[f * 2] - ring[e * 2], dz = ring[f * 2 + 1] - ring[e * 2 + 1], l = Math.hypot(dx, dz); if (l > best) { best = l; ux = dx / l; uz = dz / l; } }
      let w = Math.min(most, Math.sqrt(info.b.area) * 0.6);
      // shrink until the corners sit on the roof
      for (let k = 0; k < 4; k++) {
        if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, c]) => pointInRing(cx + ux * a * w / 2 - uz * c * w / 4, cz + uz * a * w / 2 + ux * c * w / 4, ring))) break;
        w *= 0.75;
      }
      // (nor across a hatch: that's a way in)
      if (hatch(info)) { const [hx, hz, hr] = info.roofItems!, dx = hx - cx, dz = hz - cz; if (Math.abs(dx * ux + dz * uz) < w / 2 + hr && Math.abs(-dx * uz + dz * ux) < w / 4 + hr) return null; }
      if (w < 4) return null;
      // (a hut, a tank or a vent in the way: along or across a bit, or a little smaller, wherever it's clear)
      const clear = (x: number, z: number, w: number) => {
        for (let i = -3; i <= 3; i++) for (let j = -2; j <= 2; j++) {
          const a = (i / 6) * (w + 0.6), c = (j / 4) * (w / 2 + 0.6), px = x + ux * a - uz * c, pz = z + uz * a + ux * c;
          if (!pointInRing(px, pz, ring) || Math.abs(world.groundAt(px, pz, Math.min(under, info.top + 7)) - info.top) > 0.3) return false;
        }
        return true;
      };
      if (clear(cx, cz, w)) return { cx, cz, ux, uz, w };
      for (const k of [1, 0.8, 0.62]) {
        if (w * k < 4) break;
        for (let far = 1.5; far <= 21; far += 1.5) for (let q = 0; q < 12; q++) { const x = cx + Math.cos(q * 0.5236) * far, z = cz + Math.sin(q * 0.5236) * far; if (clear(x, z, w * k)) return { cx: x, cz: z, ux, uz, w: w * k }; }
      }
      full.add(info);
      return null;
    };
    const solid = (x: number, z: number) => { const t = world.terrainAt(x, z); return world.groundAt(x, z, t + 1) - t > 0.5; };
    for (const info of buildings.infos) {
      yield;
      const b = info.b;
      if (info.facade === 'glass' || MONUMENT.has(info.facade) || b.minHeight > 1) continue;
      const height = info.top - info.base;
      // walls: blank stretches facing open, reachable ground near a street
      if (height >= 3.2) {
        const house = info.facade === 'house';
        const ring = b.outer, n = ring.length / 2;
        for (let e = 0; e < n; e++) {
          const f = (e + 1) % n;
          const ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
          const len = Math.hypot(bx - ax, bz - az);
          // (house walls and short stretches: only ever a one-can tag, one of the extras)
          const extra = house || len < 4.5;
          if (len < (extra ? 2.8 : 4.5)) continue;
          const dx = (bx - ax) / len, dz = (bz - az) / len;
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          const out = pointInRing(mx - dz * 0.05, mz + dx * 0.05, ring) ? -1 : 1;
          const nx = -dz * out, nz = dx * out;
          const sx = mx + nx * 2.2, sz = mz + nz * 2.2;
          const ts = world.terrainAt(sx, sz), tw = world.terrainAt(mx + nx * 0.3, mz + nz * 0.3);
          if (Math.abs(ts - tw) > 1.2 || !isNaN(world.waterAt(sx, sz)) || solid(sx, sz) || solid(mx + nx * (extra ? 3.5 : 5), mz + nz * (extra ? 3.5 : 5))) continue;
          if (Math.abs(sx) > world.half - 10 || Math.abs(sz) > world.half - 10) continue;
          const clear = roads.clearance(sx, sz);
          if (clear > 16) continue;
          // a mapped mural is already painted here; the walls round it are an art district
          const murals = this.city.features.murals;
          if (murals.some((m) => Math.hypot(m.x - mx, m.z - mz) < m.w / 2 + 2.5 && m.nx * nx + m.nz * nz > 0.7)) continue;
          const arty = murals.some((m) => Math.hypot(m.x - mx, m.z - mz) < 40);
          const room = info.top - tw - 0.3;
          const bigOk = len >= 9 && room >= 4.4;
          if (extra && room < 2.4) continue;
          const kind: SpotKind = !extra && bigOk && r() < (arty ? 0.8 : 0.45) ? 'piece' : 'tag';
          const score = (extra ? r2() : r()) + (roads.clearance(sx, sz, true) < 10 ? 0.5 : 0) + (kind === 'piece' ? 0.3 : 0) + (arty ? 0.8 : 0);
          // a long wall that went to the original picks can still get a second tag at one end
          cands.push({
            kind, score, extra, make: () => {
              let w = kind === 'piece' ? Math.min(len * 0.85, 8) : Math.min(len * 0.8, 3.4), hh = w / 2;
              const bottom = kind === 'piece' ? 0.5 : 1.3;
              if (bottom + hh > room) { hh = Math.max(1, room - bottom); w = hh * 2; }
              const u = new THREE.Vector3(nz, 0, -nx); // text reads left to right, seen from outside
              return {
                kind, w, h: hh,
                c: new THREE.Vector3(mx + nx * 0.06, tw + bottom + hh / 2, mz + nz * 0.06),
                n: new THREE.Vector3(nx, 0, nz), u,
                stand: new THREE.Vector3(sx, ts, sz),
              };
            },
          });
          if (!extra && len >= 11) {
            const k = r2() < 0.5 ? -1 : 1, off = (len / 2 - 2.4) * k;
            const ex = mx + dx * off, ez = mz + dz * off, esx = ex + nx * 2.2, esz = ez + nz * 2.2;
            if (!solid(esx, esz) && isNaN(world.waterAt(esx, esz)) && Math.abs(world.terrainAt(esx, esz) - tw) < 1.2) {
              const ets = world.terrainAt(esx, esz);
              cands.push({
                kind: 'tag', extra: true, score: r2() + (roads.clearance(esx, esz, true) < 10 ? 0.5 : 0), make: () => {
                  let w = 3.0, hh = 1.5;
                  if (1.3 + hh > room) { hh = Math.max(1, room - 1.3); w = hh * 2; }
                  return { kind: 'tag', w, h: hh, c: new THREE.Vector3(ex + nx * 0.06, tw + 1.3 + hh / 2, ez + nz * 0.06), n: new THREE.Vector3(nx, 0, nz), u: new THREE.Vector3(nz, 0, -nx), stand: new THREE.Vector3(esx, ets, esz) };
                },
              });
            }
          }
        }
      }
      // flat roofs big enough for a piece seen from above
      if (!info.pitched && height >= 5 && height < 45 && b.area >= 220 && !b.holes.length) {
        const at = roofPlace(info, 10);
        if (!at) { if (info.garage || hatch(info) || full.has(info)) r(); continue; } // (its ramps come out in the middle: the dice go on as if they didn't)
        const { cx, cz, ux, uz, w } = at;
        cands.push({
          kind: 'roof', score: r() * 0.8 + 0.4, make: () => ({
            kind: 'roof', w, h: w / 2,
            c: new THREE.Vector3(cx, info.top + 0.03, cz), n: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(ux, 0, uz),
            stand: new THREE.Vector3(cx, info.top, cz),
          }),
        });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    // three times as many in the densest downtowns, where there are the walls and the people to see them
    const m = this.richness;
    const want: Record<SpotKind, number> = { piece: Math.round(10 * m), roof: Math.round(6 * m), tag: Math.round(26 * m) };
    const gap: Record<SpotKind, number> = { piece: 70 / Math.sqrt(m), roof: 90 / Math.sqrt(m), tag: 38 / Math.sqrt(m) };
    const taken: Record<SpotKind, number> = { piece: 0, roof: 0, tag: 0 };
    const chosen: Spot[] = [];
    const add = (s: ReturnType<Cand['make']>) => { const q: Spot = { ...s, id: 0, mult: 1, tagged: false, art: null, reveal: { value: 0 }, framed: true, marker: null as unknown as THREE.Sprite }; chosen.push(q); return q; };
    for (const kind of ['piece', 'roof', 'tag'] as SpotKind[]) {
      for (const cd of cands) {
        if (cd.extra || cd.kind !== kind || taken[kind] >= want[kind]) continue;
        const s = cd.make();
        if (chosen.some((o) => o.c.distanceTo(s.c) < Math.min(gap[kind], gap[o.kind]))) continue;
        taken[kind]++;
        add(s);
      }
    }
    // the original walls' numbering (by position), which saves from before the extras refer to
    this.legacy = chosen.slice().sort((a, b) => a.c.x - b.c.x || a.c.z - b.c.z);
    // then the extra one-can walls, closer together: about twice as many tags in all (any wall,
    // house fronts and short stretches included, but never right beside another spot)
    const wantExtra = Math.round(30 * m), gapExtra = 20 / Math.sqrt(m);
    let extras = 0;
    for (const cd of cands) {
      if (extras >= wantExtra || cd.kind !== 'tag') continue;
      const s = cd.make();
      if (chosen.some((o) => o.c.distanceTo(s.c) < (o.kind === 'tag' ? gapExtra : 12))) continue;
      extras++;
      add(s);
    }
    yield* this.highSpots(chosen, add, roofPlace);
    this.clearDoors(chosen);
    // stable ids: by position, so the same square gives the same numbering
    chosen.sort((a, b) => home(a).x - home(b).x || home(a).z - home(b).z);
    this.roomSpots(add); // (after the rest: their numbers stay as they were)
    const buffMat = new THREE.MeshToonMaterial({ map: frameTexture(), gradientMap: GRADIENT_3, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const pins = new Map<string, THREE.SpriteMaterial>();
    const pin = this.pin = (k: SpotKind, mult: number, crew = 0) => {
      const id = `${k}${mult} ${crew}`; let m = pins.get(id);
      if (!m) pins.set(id, (m = new THREE.SpriteMaterial({ map: spriteCanvas(k, mult, crew), alphaTest: 0.5 })));
      return m;
    };
    chosen.forEach((s, i) => {
      s.id = i;
      s.marker = new THREE.Sprite(pin(s.kind, Math.min(3, s.mult)));
      s.marker.scale.setScalar(s.kind === 'tag' ? 1.3 : 1.8);
      s.marker.position.copy(s.kind === 'roof' ? s.c : s.stand).add(tmp.set(0, s.kind === 'roof' ? 2.5 : 2.9, 0));
      this.group.add(s.marker);
    });
    this.spots = chosen;
    this.buffs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), buffMat, Math.max(1, chosen.length));
    this.buffs.count = chosen.length;
    for (const s of chosen) this.showBuff(s, true);
    this.buffs.computeBoundingSphere();
    this.group.add(this.buffs);
  }

  /** the doorway into a room (interiors.ts) that a picture on a wall would hang across, if any */
  private doorAt(c: THREE.Vector3, n: THREE.Vector3, w: number, h: number) {
    return this.city.world.doorwayAt(c.x, c.z, n.x, n.z, w, c.y - h / 2, c.y + h / 2);
  }

  /** spots where a doorway has been cut move along to the wall beside it, or go if there's no room */
  private clearDoors(chosen: Spot[]) {
    const w = this.city.world;
    if (!w.rooms.length) return;
    for (let i = chosen.length - 1; i >= 0; i--) {
      const s = chosen[i], d = s.kind === 'roof' ? null : this.doorAt(s.c, s.n, s.w, s.h);
      if (!d) continue;
      const tx = s.n.z, tz = -s.n.x, o = (s.c.x - d.x) * tx + (s.c.z - d.z) * tz, reach = (s.w + d.w) / 2 + 0.85 + (d.side ?? 0);
      const segs = w.wallGrid.query(s.c.x - 30, s.c.z - 30, s.c.x + 30, s.c.z + 30).filter((q) => q.name === 'wall' && q.nx * s.n.x + q.nz * s.n.z > 0.98 && Math.abs(q.across(s.c)) < 0.5);
      let to: THREE.Vector3 | null = null;
      for (const g of o >= 0 ? [1, -1] : [-1, 1]) {
        const k = g * reach - o, c = new THREE.Vector3(s.c.x + tx * k, s.c.y, s.c.z + tz * k), sx = s.stand.x + tx * k, sz = s.stand.z + tz * k, t = w.terrainAt(sx, sz);
        if (this.doorAt(c, s.n, s.w, s.h) || Math.abs(t - s.stand.y) > 0.8 || w.groundAt(sx, sz, t + 1) - t > 0.5) continue;
        if (!segs.some((q) => { const a = q.along(c); return a > s.w / 2 + 0.2 && a < q.len - s.w / 2 - 0.2 && q.base < c.y - s.h / 2 + 0.3 && q.top > c.y + s.h / 2; })) continue;
        if (chosen.some((q) => q !== s && q.kind !== 'roof' && q.n.dot(s.n) > 0.9 && q.c.distanceTo(c) < (q.w + s.w) / 2 + 0.6)) continue;
        to = c; s.stand.set(sx, t, sz); break;
      }
      if (!to) { chosen.splice(i, 1); continue; }
      s.was = s.c.clone(); s.c.copy(to);
    }
  }

  /** the boards in the rooms: a few tags in each, and a big piece that pays double */
  private roomSpots(add: (s: Omit<Spot, 'id' | 'tagged' | 'mult' | 'art' | 'reveal' | 'framed' | 'marker'>) => Spot) {
    for (const r of this.city.world.rooms) for (const b of r.boards) {
      const s = add({ kind: b.big ? 'piece' : 'tag', w: b.w, h: b.h, room: r, c: new THREE.Vector3(b.x, b.y, b.z), n: new THREE.Vector3(b.nx, 0, b.nz), u: new THREE.Vector3(b.nz, 0, -b.nx), stand: new THREE.Vector3(b.x + b.nx * 2, b.floor, b.z + b.nz * 2) });
      if (b.big) s.mult = ROOM_PAYS;
    }
  }

  /** how far up a spot is over the street below */
  private heightOf(s: { c: THREE.Vector3; n: THREE.Vector3; stand: THREE.Vector3 }) { return s.stand.y - this.city.world.terrainAt(s.stand.x, s.stand.z); }

  /**
   * Paint up high: about a third of a built-up square's spots go 12 m up or more, on roofs and on
   * the walls that stand over them, first where there's a lift, a line, a wire or warm air to get
   * there by. They pay double, and triple from 35 m. The highest roof there's a way up to gets the
   * crown piece. (They have dice of their own, so the walls below stay where they were.)
   */
  private *highSpots(chosen: Spot[], add: (s: Omit<Spot, 'id' | 'tagged' | 'mult' | 'art' | 'reveal' | 'framed' | 'marker'>) => unknown, roofPlace: (i: BuildingInfo, most: number) => { cx: number; cz: number; ux: number; uz: number; w: number } | null) {
    const { world, buildings, high } = this.city, r = mulberry32(this.place.seed ^ 0x3b1e), UP = new THREE.Vector3(0, 1, 0);
    const over = (i: BuildingInfo) => i.top - world.terrainAt(i.cx, i.cz);
    const byAir = (x: number, z: number, y: number) => high.drafts.list.some((u) => u.y1 > y + 4 && Math.hypot(u.x - x, u.z - z) < 150);
    const roofs = [...high.reach].map((i) => { const b = bounds(i.b.outer); return { i, ...b }; });
    const reach = (x: number, z: number, y: number) => roofs.some((q) => Math.abs(q.i.top - y) < 0.4 && x > q.minX && x < q.maxX && z > q.minZ && z < q.maxZ && pointInRing(x, z, q.i.b.outer));
    type Pick = { kind: SpotKind; score: number; x: number; z: number; make: () => Parameters<typeof add>[0] | null };
    const picks: Pick[] = [];
    const roofSpot = (i: BuildingInfo, most: number) => {
      const p = roofPlace(i, most);
      return p && { kind: 'roof' as const, w: p.w, h: p.w / 2, c: new THREE.Vector3(p.cx, i.top + 0.03, p.cz), n: UP.clone(), u: new THREE.Vector3(p.ux, 0, p.uz), stand: new THREE.Vector3(p.cx, i.top, p.cz) };
    };
    for (const info of buildings.infos) {
      yield;
      const up = over(info);
      if (up < HIGH) continue;
      if (!info.pitched && !info.crowned && info.b.area >= 150 && (up < 175 || high.reach.has(info)) && !info.b.holes.length) {
        const s = r() * 0.9 + (high.reach.has(info) ? 1.2 : byAir(info.cx, info.cz, info.top) ? 0.7 : 0);
        picks.push({ kind: 'roof', score: s, x: info.cx, z: info.cz, make: () => roofSpot(info, 10) });
      }
      // a wall that stands over a roof next to it
      if (up < HIGH + 3 || MONUMENT.has(info.facade)) continue;
      const ring = info.b.outer, n = ring.length / 2;
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], ex = ring[f * 2] - ax, ez = ring[f * 2 + 1] - az, len = Math.hypot(ex, ez);
        if (len < 3.4) continue;
        const dx = ex / len, dz = ez / len, mx = ax + ex / 2, mz = az + ez / 2, out = pointInRing(mx - dz * 0.05, mz + dx * 0.05, ring) ? -1 : 1, nx = -dz * out, nz = dx * out;
        const sx = mx + nx * 2.2, sz = mz + nz * 2.2, g = world.groundAt(sx, sz);
        if (g - world.terrainAt(sx, sz) < HIGH || info.top - g < 2.8 || Math.abs(sx) > world.half - 10 || Math.abs(sz) > world.half - 10) continue;
        if (![[0.4, 0], [4, 0], [2.2, 1.4], [2.2, -1.4]].every(([o, u]) => Math.abs(world.groundAt(mx + nx * o + dx * u, mz + nz * o + dz * u) - g) < 0.15)) continue;
        // it's this building's own wall you'd face, bare
        const room = info.top - g - 0.3, piece = len >= 9 && room >= 4.4 && r() < 0.5, kind: SpotKind = piece ? 'piece' : 'tag';
        let w = piece ? Math.min(len * 0.85, 8) : Math.min(len * 0.8, 3.4), h = w / 2;
        const bottom = piece ? 0.5 : 1.1;
        if (bottom + h > room) { h = room - bottom; w = h * 2; }
        if (h < 0.9 || world.facadeClash(mx, mz, dx, dz, nx, nz, w, 0.3, g + bottom, g + bottom + h, 0.1)) continue;
        const s = r() * 0.9 + (reach(sx, sz, g) ? 1.3 : byAir(sx, sz, g) ? 0.7 : 0);
        picks.push({ kind, score: s, x: mx, z: mz, make: () => ({ kind, w, h, panel: true, c: new THREE.Vector3(mx + nx * 0.14, g + bottom + h / 2, mz + nz * 0.14), n: new THREE.Vector3(nx, 0, nz), u: new THREE.Vector3(nz, 0, -nx), stand: new THREE.Vector3(sx, g, sz) }) });
      }
    }
    picks.sort((a, b) => b.score - a.score);
    const have = chosen.filter((s) => this.heightOf(s) >= HIGH).length, want = Math.round((chosen.length - have) / 2) - have;
    const most: Record<SpotKind, number> = { roof: want * 0.4, piece: want * 0.35, tag: want }, n: Record<SpotKind, number> = { roof: 0, piece: 0, tag: 0 };
    let k = 0;
    for (const p of picks) {
      if (k >= want) break;
      if (n[p.kind] >= most[p.kind]) continue;
      const s = p.make();
      if (!s || chosen.some((o) => o.c.distanceTo(s.c) < (o.kind === 'tag' && s.kind === 'tag' ? 14 : 17))) continue;
      add(s); n[p.kind]++; k++;
    }
    // (what's left over, well clear of all of those; or the roofs of low buildings, where there's nothing high)
    const bare = (s: Wall) => s.kind !== 'roof' || [-0.55, -0.2, 0.2, 0.55].every((a) => [-0.6, 0, 0.6].every((b) => Math.abs(world.groundAt(s.c.x + s.u.x * a * s.w - s.u.z * b * s.h, s.c.z + s.u.z * a * s.w + s.u.x * b * s.h) - s.stand.y) < 0.15));
    const clear = (s: Wall) => bare(s) && chosen.every((o) => o.c.distanceTo(s.c) > 11) && this.spare.every((o) => o.c.distanceTo(s.c) > 30);
    // (somewhere you can climb to: walls first, then roofs, and neither too near the clouds)
    for (const [kind, most] of [['tag', 6], ['roof', 10]] as const) for (const p of picks) { if (this.spare.length >= most) break; if (p.kind !== kind) continue; const s = p.make(); if (s && s.stand.y - world.terrainAt(s.stand.x, s.stand.z) < 42 && clear(s)) this.spare.push(s); }
    for (const i of buildings.infos) { if (this.spare.length >= 10) break; if (i.pitched || i.crowned || i.top - i.base < 3.4 || i.b.area < 90 || i.b.holes.length || MONUMENT.has(i.facade)) continue; const s = roofSpot(i, 4.6); if (s && clear(s)) this.spare.push(s); }
    for (const s of chosen) { const up = this.heightOf(s); s.mult = up >= HIGHER ? 3 : up >= HIGH ? 2 : 1; }
    // the crown: the highest roof with a way up, else the highest a glider could reach
    let crown: Spot | null = null;
    for (const list of [[...high.reach], buildings.infos.filter((i) => !i.pitched && !i.crowned && i.b.area >= 150 && over(i) >= HIGH && byAir(i.cx, i.cz, i.top))]) {
      for (const i of list.sort((a, b) => over(b) - over(a))) {
        if (over(i) < 8) break;
        const was = chosen.find((s) => s.kind === 'roof' && Math.abs(s.c.y - i.top) < 0.4 && pointInRing(s.c.x, s.c.z, i.b.outer));
        if (was) { crown = was; break; }
        const s = roofSpot(i, 14);
        if (s) { add(s); crown = chosen[chosen.length - 1]; break; }
      }
      if (crown) break;
    }
    const on = chosen.filter((s) => s.panel);
    if (on.length) {
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.1), toon(0xffffff, { bands: 3 }), on.length), col = new THREE.Color();
      on.forEach((s, i) => {
        this.orient(this.dummy, s, -0.09); this.dummy.scale.set(s.w * 1.16, s.h * 1.2, 1); this.dummy.updateMatrix(); m.setMatrixAt(i, this.dummy.matrix);
        m.setColorAt(i, col.setHex([0xe8dcc8, 0xb8a8cc, 0xa8c0c0, 0xd8a488][i % 4]));
      });
      m.computeBoundingSphere(); this.group.add(m);
    }
    if (crown) { crown.crown = true; crown.mult = CROWN_PAYS; this.crown = crown; this.raiseCrown(crown); }
  }

  private pin: (k: SpotKind, mult: number, crew?: number) => THREE.SpriteMaterial = () => new THREE.SpriteMaterial();
  /**
   * Walls that take more than one of you: about one in seven of every kind there is (tags on the street and up
   * high, pieces, rooftops), spread over the square and clear of where you start, and the crown, which takes
   * three. Never more than there are to be had here (`cap`), nor anything you've painted already.
   */
  gate(cap: number, start: { x: number; z: number }) {
    const dice = (s: Spot) => mulberry32((this.place.seed ^ Math.imul(Math.round(home(s).x), 73856093) ^ Math.imul(Math.round(home(s).z), 19349663)) >>> 0)();
    const sorts = new Map<string, Spot[]>(), want = new Map<Spot, number>(), far = (s: Spot, o: { x: number; z: number }, d: number) => Math.hypot(s.c.x - o.x, s.c.z - o.z) > d;
    for (const s of this.spots) if (!s.room && !s.crown) { const k = `${s.kind}${s.kind !== 'roof' && s.mult > 1 ? ' high' : ''}`, l = sorts.get(k); if (l) l.push(s); else sorts.set(k, [s]); }
    for (const l of sorts.values()) {
      const n = Math.round(l.length / 7), got: Spot[] = [];
      // (far apart if there's room for that, and nearer if there isn't)
      const order = l.map((s) => ({ s, k: dice(s) })).sort((a, b) => a.k - b.k).map((o) => o.s);
      for (const gap of [90, 45, 15]) for (const s of order) if (got.length < n && !got.includes(s) && far(s, start, 90) && [...want.keys(), ...got].every((o) => far(s, o.c, gap))) got.push(s);
      got.forEach((s, i) => want.set(s, s.kind === 'tag' ? 1 + (i % 3 === 2 ? 1 : 0) : 1 + [0, 1, 0, 2, 1][i % 5]));
    }
    for (const s of this.spots) {
      const n = s.tagged ? 0 : Math.min(cap, s.crown ? 3 : want.get(s) ?? 0);
      if (n === (s.crew ?? 0)) continue;
      s.crew = n || undefined; s.marker.material = this.pin(s.kind, Math.min(3, s.mult), n);
    }
  }
  /** how many more skaters a wall wants than you have with you */
  short(s: Spot) { return Math.max(0, (s.crew ?? 0) - this.mates()); }

  /** the crown piece, and the gold crown turning over it with a light you can see from the street */
  crown: Spot | null = null;
  private crownObj: THREE.Group | null = null;
  private crownBeam: THREE.Mesh | null = null;
  private raiseCrown(s: Spot) {
    const pts: Part[] = [{ g: new THREE.CylinderGeometry(1.7, 1.5, 0.8, 20, 1, true), c: 0xffd400 }, { g: new THREE.TorusGeometry(1.55, 0.14, 6, 24).rotateX(Math.PI / 2).translate(0, -0.4, 0), c: 0xff8a2e }];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2, x = Math.cos(a) * 1.75, z = Math.sin(a) * 1.75;
      pts.push({ g: new THREE.ConeGeometry(0.72, 1.7, 4).scale(1, 1, 0.35).rotateY(-a + Math.PI / 2).translate(x, 1.1, z), c: 0xffd400 }, { g: new THREE.SphereGeometry(0.26, 8, 6).translate(x, 2.05, z), c: [0xff2e88, 0x1ee3ff, 0x5cff6a, 0xff2e88, 0x1ee3ff][k] });
    }
    const o = this.crownObj = new THREE.Group();
    o.add(new THREE.Mesh(bake(pts), toon(0xffffff, { vertexColors: true, detail: false, side: THREE.DoubleSide, emissive: 0x6a4a00, emissiveIntensity: 0.8 })));
    o.position.copy(s.c).add(tmp.set(0, 6, 0)); o.scale.setScalar(1.5);
    const c = document.createElement('canvas'); c.width = 4; c.height = 64;
    const g = c.getContext('2d')!, gr = g.createLinearGradient(0, 64, 0, 0);
    stepped(gr, 'rgba(255,255,255,0.75)', 'rgba(255,255,255,0)', 5);
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
    this.crownBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 90, 14, 1, true).translate(0, 45, 0), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0xffd95a, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    this.crownBeam.position.copy(s.c);
    this.group.add(o, this.crownBeam);
  }

  /** the blank frame on a wall nobody has painted yet (all of them are one mesh) */
  private showBuff(s: Spot, on: boolean) {
    this.orient(this.dummy, s, -0.02);
    this.dummy.scale.set(on ? s.w * 1.08 : 0, on ? s.h * 1.12 : 0, on ? 1 : 0);
    this.dummy.updateMatrix();
    this.buffs.setMatrixAt(s.id, this.dummy.matrix);
    this.buffs.instanceMatrix.needsUpdate = true;
  }
  private dummy = new THREE.Object3D();
  private buffs!: THREE.InstancedMesh;

  /** place a plane on the spot: on the wall facing out, or flat on the roof */
  orient(m: THREE.Object3D, s: Wall, lift: number) {
    m.position.copy(s.c).addScaledVector(s.n, lift + 0.02);
    const z = s.n, x = s.u, y = tmp2.crossVectors(z, x).normalize();
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }

  private artMaterial(s: Spot) {
    const m = new THREE.MeshToonMaterial({ map: s.kind === 'tag' ? this.texTag : this.texPiece, gradientMap: GRADIENT_3, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const u = s.reveal;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uReveal = u;
      sh.fragmentShader = 'uniform float uReveal;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 q = floor(vMapUv * vec2(56.0, 28.0));
          float n = fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453);
          float spray = vMapUv.x + 0.18 * sin(vMapUv.y * 9.0 + uReveal * 6.0) * (1.0 - uReveal);
          if (spray > uReveal * 1.3 - 0.3 * n) discard;
        }`);
    };
    m.customProgramCacheKey = () => 'graffiti-reveal';
    return m;
  }

  private paint(s: Spot, reveal: number) {
    if (!s.art) {
      s.art = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), this.artMaterial(s));
      this.orient(s.art, s, 0.02);
      this.group.add(s.art);
    }
    s.reveal.value = reveal;
    s.marker.visible = false;
    if (s.framed) this.showBuff(s, s.framed = false);
  }

  /** swap in a new design: every tagged spot shows it */
  async setDesign(d: TagDesign) {
    this.design = d;
    await fontReady(d);
    if (this.coats && !this.piece) { this.coats.sketch.dispose(); this.coats.fill.dispose(); this.coats = null; }
    this.paints = [d.fill, d.fill2, d.shine].map((c) => new THREE.Color(c));
    this.texTag.image = drawTag(d, 'tag', 512, 256, 3);
    this.texPiece.image = drawTag(d, 'piece', 1024, 512, 3);
    this.texTag.needsUpdate = this.texPiece.needsUpdate = true;
  }

  private roomOf(p: THREE.Vector3) { const w = this.city.world; return w.rooms.length ? w.roomAt(p.x, p.y + 0.5, p.z) : null; }

  /** the nearest thing worth a tip: an open spot you're heading for, else a can you could grab */
  private lookAhead(P: { pos: THREE.Vector3; facing: number }): Ahead | null {
    const dirTo = (x: number, z: number) => {
      const a = Math.atan2(x - P.pos.x, z - P.pos.z) - P.facing;
      return Math.atan2(Math.sin(a), Math.cos(a));
    };
    let best: Ahead | null = null;
    const inn = this.roomOf(P.pos);
    for (const s of this.round.spots) {
      if (s.tagged || (s.room ?? null) !== inn) continue;
      const tx = s.kind === 'roof' ? s.c.x : s.stand.x, tz = s.kind === 'roof' ? s.c.z : s.stand.z;
      const d = Math.hypot(P.pos.x - tx, P.pos.z - tz);
      if (d > 28 || (best && d >= best.dist) || (s.mult > 1 && Math.abs(P.pos.y - s.stand.y) > 14)) continue;
      const need = Math.max(0, COST[s.kind] - this.held), crew = this.short(s);
      best = { key: crew ? 'crew' : need ? 'broke' : s.kind, what: s.kind, dist: d, dir: dirTo(tx, tz), need, crew };
    }
    // (no tips for the cans: they're easy enough to see, and the banner over every one was noise)
    return best;
  }

  // ---- cans ------------------------------------------------------------------

  private placeCans() {
    const { world, buildings, kit, md } = this.city;
    const r = mulberry32(this.place.seed ^ 0xca5);
    const out: THREE.Vector3[] = [], wh: CanSpot[] = [];
    let where: CanSpot = 'rail';
    // clear of whatever's there (a ramp, a funbox, scaffolding), the turning and bobbing of it and all
    const room = (p: THREE.Vector3) => {
      for (let tries = 0; tries < 3; tries++) {
        let g = -Infinity;
        for (let i = 0; i < 9; i++) { const a = i * Math.PI / 4, q = i ? 0.35 : 0; g = Math.max(g, world.groundAt(p.x + Math.cos(a) * q, p.z + Math.sin(a) * q, p.y + 0.4)); }
        if (g <= p.y - 0.42) return true;
        if (g - p.y > 1.6) return false;
        p.y = g + 0.6;
      }
      return false;
    };
    const add = (p: THREE.Vector3, gap: number) => {
      if (Math.abs(p.x) > world.half - 6 || Math.abs(p.z) > world.half - 6) return false;
      if (out.some((o) => o.distanceTo(p) < gap)) return false;
      // (indoors: under the ceiling, where you can jump to it)
      if (world.roomAt(p.x, p.y - 1, p.z)) p.y = Math.min(p.y, world.ceilingAt(p.x, p.z, p.y - 2) - 1.2);
      if (!room(p)) return false;
      out.push(p); wh.push(where); return true;
    };
    const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    // on rails and wires: grind through them
    let n = 0;
    for (const rail of shuffle(world.allRails.filter((x) => x.kind !== 'coping' && x.len >= 5))) {
      if (n >= Math.round(30 * this.richness)) break;
      // (the middle of it, or if something's in the way there, nearer an end)
      if ([0.5, 0.3, 0.7].some((k) => add(rail.a.clone().lerp(rail.b, k).add(tmp.set(0, 0.75, 0)), 15))) n++;
    }
    // on flat roofs: get up there
    n = 0; where = 'roof';
    for (const info of shuffle(buildings.infos.filter((i) => !i.pitched && i.top - i.base > 4 && i.top - i.base < 40 && i.b.area > 120))) {
      if (n >= Math.round(16 * this.richness)) break;
      const [cx, cz] = ringCentroid(info.b.outer);
      if (!pointInRing(cx, cz, info.b.outer) || Math.abs(world.groundAt(cx, cz) - info.top) > 0.3) continue;
      if (add(new THREE.Vector3(cx, info.top + 0.9, cz), 25)) n++;
    }
    // skate spots and street corners
    where = 'ground';
    for (const s of kit.spots) add(s.clone().add(tmp.set(0, 0.9, 0)), 20);
    n = 0;
    for (const road of shuffle(md.roads.slice())) {
      if (n >= Math.round(22 * this.richness)) break;
      const k = Math.floor(r() * (road.pts.length / 2));
      const x = road.pts[k * 2], z = road.pts[k * 2 + 1];
      if (!isNaN(world.waterAt(x, z))) continue;
      const y = world.groundAt(x, z, world.terrainAt(x, z) + 1);
      if (add(new THREE.Vector3(x, y + 0.9, z), 30)) n++;
    }
    // half as many again, somewhere other than rails, roofs and street corners: up in the air over
    // ramps and spring pads, in parks and plazas, halfway down steps, along the water, on footpaths
    const extra = Math.round(out.length * 0.5);
    const more: [CanSpot, THREE.Vector3][] = [];
    const surf = new Set<Oriented>();
    for (const cell of world.surfaces.cells) for (const sf of cell) if (sf instanceof Oriented && (sf.name === 'kicker' || sf.name === 'qp')) surf.add(sf);
    for (const sf of surf) {
      // kickers throw you forward off the lip; quarter pipes straight up from it
      const lipU = sf.name === 'qp' ? sf.u1 - 0.6 : sf.u1, lip = sf.base + sf.prof(Math.min(lipU, sf.u1 - 0.01), 0);
      if (!isFinite(lip)) continue;
      const [x, z] = sf.name === 'qp' ? sf.toWorld(lipU, 0) : sf.toWorld(sf.u1 + 3, 0);
      if (!isNaN(world.waterAt(x, z))) continue;
      more.push(['air', new THREE.Vector3(x, lip + (sf.name === 'qp' ? 2.6 : 1.9), z)]);
    }
    const ground = (x: number, z: number, lift: number) => new THREE.Vector3(x, world.groundAt(x, z, world.terrainAt(x, z) + 1) + lift, z);
    for (const a of md.areas) {
      if (a.kind !== 'park' && a.kind !== 'plaza' && a.kind !== 'pitch' && a.kind !== 'school') continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < a.outer.length; i += 2) { minX = Math.min(minX, a.outer[i]); maxX = Math.max(maxX, a.outer[i]); minZ = Math.min(minZ, a.outer[i + 1]); maxZ = Math.max(maxZ, a.outer[i + 1]); }
      for (let k = 0; k < 3; k++) {
        const x = minX + r() * (maxX - minX), z = minZ + r() * (maxZ - minZ);
        if (pointInRing(x, z, a.outer) && openGround(world, x, z)) more.push(['park', ground(x, z, 0.9)]);
      }
    }
    for (const road of md.roads) {
      const n2 = road.pts.length / 2;
      if (n2 < 2) continue;
      const k = Math.floor(r() * (n2 - 1)), x = (road.pts[k * 2] + road.pts[k * 2 + 2]) / 2, z = (road.pts[k * 2 + 1] + road.pts[k * 2 + 3]) / 2;
      if (!isNaN(world.waterAt(x, z))) continue;
      if (road.cls === 'steps') more.push(['steps', ground(x, z, 1.3)]);
      else if (road.cls === 'footway' || road.cls === 'path' || road.cls === 'cycleway' || road.cls === 'pedestrian') {
        // beside the water, if there is some just off the path
        const wet = [[6, 0], [-6, 0], [0, 6], [0, -6]].some(([dx, dz]) => !isNaN(world.waterAt(x + dx, z + dz)));
        more.push([wet ? 'water' : 'path', ground(x, z, 0.9)]);
      }
    }
    // take them a kind at a time, round robin, so every kind there is gets its share
    const byKind = new Map<CanSpot, THREE.Vector3[]>();
    for (const [k, p] of shuffle(more)) { if (!byKind.has(k)) byKind.set(k, []); byKind.get(k)!.push(p); }
    const kinds = [...byKind.keys()];
    let added = 0;
    for (let round = 0; added < extra && kinds.some((k) => byKind.get(k)!.length); round++) {
      for (const k of kinds) {
        const list = byKind.get(k)!;
        while (list.length && added < extra) {
          where = k;
          if (add(list.shift()!, 18)) { added++; break; }
        }
      }
    }
    // and up on the roofs there's a way to, for the paint spots there
    const r3 = mulberry32(this.place.seed ^ 0xca9), most = Math.round(12 * this.richness);
    where = 'roof'; n = 0;
    for (const i of [...this.city.high.reach].filter((q) => q.top - q.base >= HIGH).map((i) => ({ i, k: r3() })).sort((a, b) => a.k - b.k)) {
      if (n >= most) break;
      const [cx, cz] = ringCentroid(i.i.b.outer);
      if (Math.abs(world.groundAt(cx + 3, cz) - i.i.top) < 0.3 && add(new THREE.Vector3(cx + 3, i.i.top + 0.9, cz), 14)) n++;
    }
    // a couple in every room
    where = 'room';
    for (const q of world.rooms) for (const c of q.cans) add(new THREE.Vector3(c.x, c.y, c.z), 5);
    this.cans = out.map((pos, i) => ({ pos, away: 0, where: wh[i], room: world.rooms.length ? world.roomAt(pos.x, pos.y - 0.5, pos.z) : null }));
  }

  /** the cans turning where they hang: all of them, or only those near enough to be drawn */
  private poseCans(some: number[] | null = null) {
    const m = canM, e = m.elements, n = some ? some.length : this.cans.length;
    for (let j = 0; j < n; j++) {
      const i = some ? some[j] : j, c = this.cans[i], k = c.away > 0 ? 0 : 1.25, a = this.time * 2.4 + i, cs = Math.cos(a) * k, sn = Math.sin(a) * k;
      e[0] = cs; e[2] = -sn; e[5] = k; e[8] = sn; e[10] = cs; e[12] = c.pos.x; e[13] = c.pos.y + Math.sin(this.time * 2.2 + i) * 0.12; e[14] = c.pos.z;
      this.canNear.setMatrix(i, m, false);
    }
    uploadUsed(this.canMesh, false);
  }
  /** what's round you, looked up again once you've gone a few metres or a little while's passed: the rest of the square's walls and cans needn't be gone through every frame */
  private round = { x: Infinity, y: 0, z: 0, t: 0, spots: [] as Spot[], cans: [] as number[] };
  private about(p: THREE.Vector3) {
    const R = this.round; if (Math.abs(p.x - R.x) + Math.abs(p.z - R.z) < 8 && Math.abs(p.y - R.y) < 8 && this.time - R.t < 1) return R;
    R.x = p.x; R.y = p.y; R.z = p.z; R.t = this.time; R.spots.length = R.cans.length = 0;
    for (const s of this.spots) if (Math.abs(s.c.x - p.x) < 152 && Math.abs(s.c.z - p.z) < 152) R.spots.push(s); else s.marker.visible = false;
    for (let i = 0; i < this.cans.length; i++) { const c = this.cans[i].pos; if (Math.abs(c.x - p.x) < 172 && Math.abs(c.z - p.z) < 172) R.cans.push(i); }
    return R;
  }

  // ---- saving ----------------------------------------------------------------

  /** a fingerprint of where the spots are, so saved progress from a differently-mapped square isn't misapplied */
  private get layout() { return this.spots.map((s) => `${Math.round(home(s).x)},${Math.round(home(s).z)}`).join(';').length + ':' + this.spots.length; }

  private load() {
    try {
      const s = JSON.parse(localStorage.getItem(this.storeKey) ?? 'null');
      if (!s || !Array.isArray(s.tagged)) return;
      const at = (sp: Spot) => `${Math.round(home(sp).x)},${Math.round(home(sp).z)}`;
      let done: Spot[] = [];
      if (Array.isArray(s.at)) {
        // saved by where they are: still right however many spots the square gets
        const by = new Map(this.spots.map((sp) => [at(sp), sp]));
        done = (s.at as string[]).map((k) => by.get(k)).filter((sp): sp is Spot => !!sp);
      } else {
        // an older save, numbered against the spots as they were
        const legacyLayout = this.legacy.map(at).join(';').length + ':' + this.legacy.length;
        const list = s.layout === legacyLayout ? this.legacy : s.layout === this.layout ? this.spots : null;
        if (!list) return;
        done = (s.tagged as number[]).map((id) => list[id]).filter((sp): sp is Spot => !!sp);
      }
      for (const sp of done) { sp.tagged = true; this.paint(sp, 1); }
      if (typeof s.held === 'number') this.held = Math.max(0, Math.min(CAN_MAX, s.held));
    } catch { /* fresh */ }
  }

  // ---- tags kept by where they are on Earth ---------------------------------------
  // A square mile is cut round wherever you picked, so two picks a few streets apart overlap. Every
  // tag also goes into one store by latitude and longitude; a square shows every saved tag inside
  // it, ticking off its own spot when one is on the same wall, and painting the rest where they were.

  private static GEO_KEY = 'celplanet.tags.geo';
  private geoArt: THREE.Mesh[] = [];

  private static readGeo(): GeoTag[] {
    try { const j = JSON.parse(localStorage.getItem(Graffiti.GEO_KEY) ?? 'null'); return Array.isArray(j?.tags) ? j.tags : []; } catch { return []; }
  }

  private geoOf(sp: Spot): GeoTag {
    const { proj } = this.city.md, w = this.city.world;
    const gx = sp.c.x + sp.n.x * 0.6, gz = sp.c.z + sp.n.z * 0.6;
    return {
      la: +proj.lat(home(sp).z).toFixed(7), lo: +proj.lon(home(sp).x).toFixed(7), dy: +(sp.c.y - w.terrainAt(gx, gz)).toFixed(2),
      nx: +sp.n.x.toFixed(3), ny: +sp.n.y.toFixed(3), nz: +sp.n.z.toFixed(3), ux: +sp.u.x.toFixed(3), uz: +sp.u.z.toFixed(3),
      w: +sp.w.toFixed(2), h: +sp.h.toFixed(2), k: sp.kind, t: Date.now(),
    };
  }

  /** this square's spots that are tagged, written into the store (once each) */
  private saveGeo() {
    try {
      const all = Graffiti.readGeo(), { proj } = this.city.md;
      let changed = false;
      for (const sp of this.spots) {
        if (!sp.tagged) continue;
        const dup = all.some((g) => Math.hypot(proj.x(g.lo) - home(sp).x, proj.z(g.la) - home(sp).z) < 1.5 && g.nx * sp.n.x + g.ny * sp.n.y + g.nz * sp.n.z > 0.8);
        if (!dup) { all.push(this.geoOf(sp)); changed = true; }
      }
      if (changed) localStorage.setItem(Graffiti.GEO_KEY, JSON.stringify({ v: 1, tags: all }));
    } catch { /* private mode or full */ }
  }

  private loadGeo() {
    const all = Graffiti.readGeo(), { proj } = this.city.md, w = this.city.world;
    let mine = false;
    for (const g of all) {
      const x = proj.x(g.lo), z = proj.z(g.la);
      if (Math.abs(x) > w.half || Math.abs(z) > w.half) continue;
      // one of this square's own spots on the same wall (or roof): it counts as done here too
      const sp = this.spots.find((o) => Math.hypot(home(o).x - x, home(o).z - z) < (g.k === 'roof' && o.kind === 'roof' && !o.room ? 9 : 3) && o.n.x * g.nx + o.n.y * g.ny + o.n.z * g.nz > 0.8);
      if (sp) {
        if (!sp.tagged) { sp.tagged = true; this.paint(sp, 1); }
        mine = true;
        continue;
      }
      // otherwise it's paint from another square's visit: it stays up where it was sprayed
      const n = new THREE.Vector3(g.nx, g.ny, g.nz), u = new THREE.Vector3(g.ux, 0, g.uz);
      const y = w.terrainAt(x + g.nx * 0.6, z + g.nz * 0.6) + g.dy;
      const ghost = { kind: g.k, c: new THREE.Vector3(x, y, z), n, u, w: g.w, h: g.h } as Spot;
      if (g.k !== 'roof' && this.doorAt(ghost.c, n, g.w, g.h)) continue; // (there's a doorway there now)
      const m = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.h), new THREE.MeshToonMaterial({ map: g.k === 'tag' ? this.texTag : this.texPiece, gradientMap: GRADIENT_3, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      this.orient(m, ghost, 0.02);
      this.group.add(m);
      this.geoArt.push(m);
    }
    // saves from before the store: copy this square's tags into it
    if (!mine && this.spots.some((sp) => sp.tagged)) this.saveGeo();
  }

  /** is any of your paint there, or a wall kept for it? */
  yours(s: Wall) { const hit = (c: THREE.Vector3, w: number) => c.distanceTo(s.c) < (w + s.w) * 0.55 + 0.4; return this.geoArt.some((m) => hit(m.position, (m.geometry as THREE.PlaneGeometry).parameters.width)) || this.spots.some((o) => hit(o.c, o.w)); }
  private save() {
    this.saveGeo();
    try {
      localStorage.setItem(this.storeKey, JSON.stringify({ layout: this.layout, tagged: this.spots.filter((s) => s.tagged).map((s) => s.id), at: this.spots.filter((s) => s.tagged).map((s) => `${Math.round(home(s).x)},${Math.round(home(s).z)}`), held: this.held }));
      const all = JSON.parse(localStorage.getItem('celplanet.walls') ?? '{}');
      all[this.storeKey] = { name: this.place.name, lat: this.place.lat, lon: this.place.lon, done: this.done, total: this.spots.length, t: Date.now() };
      localStorage.setItem('celplanet.walls', JSON.stringify(all));
    } catch { /* private mode */ }
  }

  /** squares you've tagged in, most recent first (for the globe screen) */
  static progress(): { name: string; lat: number; lon: number; done: number; total: number; t: number }[] {
    try { return Object.values(JSON.parse(localStorage.getItem('celplanet.walls') ?? '{}') as Record<string, { name: string; lat: number; lon: number; done: number; total: number; t: number }>).sort((a, b) => b.t - a.t); }
    catch { return []; }
  }

  // ---- play ------------------------------------------------------------------

  /** a can from somewhere else: false if you've all you can carry */
  found() { if (this.held >= CAN_MAX) return false; this.held++; return true; }

  hiss(ses: Session, vol = 0.5, len = 0.25) {
    const a = ses.audio;
    if (!a || !a.ready) return;
    if (!a.bank.spray) {
      // white noise through a fast attack and a long-ish tail: an aerosol hiss
      const sr = a.ctx.sampleRate, b = a.ctx.createBuffer(1, Math.floor(sr * 0.6), sr), d = b.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < d.length; i++) { const t = i / sr; lp += (Math.random() * 2 - 1 - lp) * 0.55; d[i] = lp * Math.min(1, t * 60) * Math.exp(-Math.max(0, t - 0.2) * 9) * 0.7; }
      a.bank.spray = b;
      const r = a.ctx.createBuffer(1, Math.floor(sr * 0.3), sr), q = r.getChannelData(0);
      for (const t0 of [0, 0.09, 0.17]) for (let i = 0; i < sr * 0.03; i++) { const k = Math.floor((t0 * sr)) + i; q[k] += (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.004)) * 0.8; }
      a.bank.rattle = r;
    }
    a.play('spray', a.ctx.currentTime, { gain: vol, rate: 0.9 + Math.random() * 0.2, channel: 'sfx', dur: len, release: 0.06 });
  }

  /** paint flying from your hand to the wall */
  private mist(ses: Session, s: Spot, n: number) {
    const p = ses.player.pos;
    const from = tmp.set(p.x, p.y + 1.3, p.z);
    const cols = [new THREE.Color(this.design.fill), new THREE.Color(this.design.fill2), new THREE.Color(this.design.outline)];
    for (let i = 0; i < n; i++) {
      const to = tmp2.copy(s.c).addScaledVector(s.u, (Math.random() - 0.5) * s.w * 0.8);
      if (s.kind === 'roof') to.x += 0; else to.y += (Math.random() - 0.5) * s.h * 0.7;
      const v = to.sub(from).multiplyScalar(2.6);
      ses.particles.emit(from, v, 0.8, cols[i % 3], 0.4, 0);
    }
  }

  private beatNow(ses: Session) {
    const b = this.beat(), on = !!b && b.bpm > 0, bpm = on ? b.bpm : 100;
    // (a fast tune's counted in half time, a slow one double: nobody can tap between beats at 170 a minute)
    const by = bpm > 128 ? 0.5 : bpm < 66 ? 2 : 1;
    return { beats: (on ? b.beats : (ses.time * bpm) / 60) * by, bpm: bpm * by, by, clock: on ? 'music' as const : 'own' as const };
  }

  update(dt: number, ses: Session) {
    this.time += dt;
    const P = ses.player, f = ses.frame;
    const sprayPressed = !!f?.pressed.spray;
    // cans
    for (const c of this.cans) if (c.away > 0) c.away -= dt;
    const near = this.about(P.pos);
    if (this.held < CAN_MAX) for (const i of near.cans) {
      const c = this.cans[i]; if (c.away > 0) continue;
      if (this.held >= CAN_MAX) break;
      const dx = P.pos.x - c.pos.x, dy = P.pos.y + 0.9 - c.pos.y, dz = P.pos.z - c.pos.z;
      if (dx * dx + dz * dz < 2.6 && Math.abs(dy) < 1.6) {
        c.away = 45;
        this.held++;
        ses.styleEvent(`CAN ${this.held}/${CAN_MAX}`, 0);
        ses.audio?.fx('rattle', 0.7, 1);
        ses.audio?.fx('blipHi', 0.3, 1.3);
        ses.puffs.ring(c.pos, 6, 1.6, 0.4, 0.4);
      }
    }
    this.poseCans(near.cans);
    for (const s of near.spots) if (!s.tagged) {
      s.marker.position.y += Math.sin(this.time * 2.5 + s.id) * 0.004;
      s.marker.visible = !this.piece && Math.abs(s.c.y - P.pos.y) < 90 && Math.abs(s.c.x - P.pos.x) < 140 && Math.abs(s.c.z - P.pos.z) < 140;
    }

    if (this.crownObj && this.crown) {
      this.crownObj.rotation.y = this.time * 0.7; this.crownObj.position.y = this.crown.c.y + 6 + Math.sin(this.time * 1.3) * 0.4;
      this.crownBeam!.visible = !this.crown.tagged && !this.piece; this.crownObj.visible = this.piece?.spot !== this.crown;
    }
    // a quick tag being sprayed on
    if (this.quick) {
      const q = this.quick;
      q.t += dt;
      this.paint(q.spot, Math.min(1, q.t / 0.55));
      if (q.t < 0.5) this.mist(ses, q.spot, 2);
      if (q.t >= 0.55) this.quick = null;
    }

    if (this.piece) { this.updatePiece(dt, ses, !!f?.pressed.jump); return; }

    // what's in reach?
    this.near = null;
    let bestD = Infinity;
    const inn = this.roomOf(P.pos);
    for (const s of near.spots) {
      if (s.tagged || (s.room ?? null) !== inn) continue; // (not through a wall)
      let d: number;
      if (s.kind === 'roof') {
        d = Math.hypot(P.pos.x - s.c.x, P.pos.z - s.c.z);
        if (d > Math.max(4.5, s.w * 0.45) || Math.abs(P.pos.y - s.c.y) > 1.5) continue;
      } else {
        d = Math.hypot(P.pos.x - s.stand.x, P.pos.z - s.stand.z);
        const reach = s.kind === 'tag' ? 4.2 : 3.8;
        if (d > reach || P.pos.y < s.stand.y - 1.5 || P.pos.y > s.c.y + s.h) continue;
      }
      if (d < bestD) { bestD = d; this.near = s; }
    }
    this.ahead = this.near || this.rhythm ? null : this.lookAhead(P);
    if (sprayPressed && ses.canAct()) {
      const s = this.near;
      if (!s) { this.hiss(ses, 0.25, 0.15); return; }
      const cost = COST[s.kind], more = this.short(s);
      if (more) { this.announce(more > 1 ? `${more} MORE SKATERS NEEDED` : 'ONE MORE SKATER NEEDED', '#b4ff3a', 'do a favour for one of the crews out skating', 'reply'); ses.audio?.fx('blipLo', 0.3, 0.8); return; }
      if (this.held < cost) { this.announce('NOT ENOUGH PAINT', '#ff4d2e', '', 'reply'); return; }
      this.held -= cost;
      ses.audio?.fx('rattle', 0.6, 1);
      if (s.kind === 'tag') {
        s.tagged = true;
        this.quick = { spot: s, t: 0 };
        this.hiss(ses, 0.6, 0.5);
        P.addTrick(ses, s.mult > 1 ? `${s.room ? 'INSIDE' : 'HIGH'} TAG ×${s.mult}` : 'TAG', 300 * s.mult);
        this.afterTag(ses);
        this.onTagged(s);
      } else this.startPiece(ses, s);
    }
  }

  /**
   * How far into the piece it is, in beats. The music counts them, for as long as it's going: if it stops (the
   * sound's off, a call comes in, the phone's put the app's audio to sleep) or jumps (the next tune), the piece
   * counts on by itself at the same tempo, or you'd be left standing at the wall.
   */
  private count(dt: number, pc: NonNullable<Graffiti['piece']>) {
    if (pc.clock === 'music') {
      const b = this.beat(), d = b ? b.beats * pc.by - pc.heard : NaN;
      if (d > 0 && d < 6) { pc.now += d; pc.heard += d; pc.still = 0; return pc.now; }
      pc.still += dt;
      if (d === 0 && pc.still < 0.25) return pc.now;
      pc.clock = 'own'; pc.ticks = Math.ceil(pc.now + 0.01); dt = Math.min(pc.still, 0.5);
    }
    return (pc.now += (dt * pc.bpm) / 60);
  }

  /** half a painting: rough lines, a coat of colour and the finished thing, each going on over the last */
  private workMaterial() {
    if (!this.coats) {
      const t = (l: 'sketch' | 'fill') => { const x = new THREE.CanvasTexture(drawTag(this.design, 'piece', 512, 256, 3, l)); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; return x; };
      this.coats = { sketch: t('sketch'), fill: t('fill') };
      // (they go with the square, whether or not one's half painted then)
      this.group.userData.disposables = [{ dispose: () => { this.coats?.sketch.dispose(); this.coats?.fill.dispose(); this.coats = null; } }];
    }
    const u = { uCoat: { value: new THREE.Vector3() }, uPop: { value: 0 }, uSweep: { value: -1 }, tSketch: { value: this.coats.sketch as THREE.Texture }, tFill: { value: this.coats.fill as THREE.Texture } };
    const m = new THREE.MeshToonMaterial({ map: this.texPiece, gradientMap: GRADIENT_3, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.fragmentShader = 'uniform vec3 uCoat; uniform float uPop; uniform float uSweep; uniform sampler2D tSketch; uniform sampler2D tFill;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        {
          vec2 q = floor(vMapUv * vec2(72.0, 36.0));
          float n = fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453), wob = 0.05 * sin(vMapUv.y * 17.0) + 0.03 * sin(vMapUv.y * 41.0 + 2.0);
          // (ragged at the edge of the paint, and nothing left out when it's all on)
          vec3 on = step(vec3(vMapUv.x) + (wob - 0.09 * n) * step(uCoat, vec3(0.999)), uCoat * 1.0001) * step(vec3(0.001), uCoat);
          vec4 c = texture2D(tSketch, vMapUv) * on.x;
          vec4 f = texture2D(tFill, vMapUv); if (on.y * f.a > 0.35) c = f;
          vec4 a = texture2D(map, vMapUv); if (on.z > 0.5) c = a.a > 0.35 ? a : (on.y * f.a > 0.35 && uCoat.z < 0.999 ? f : vec4(0.0));
          diffuseColor *= c;
        }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float band = uSweep < -0.5 ? 0.0 : step(abs(vMapUv.x + vMapUv.y * 0.22 - uSweep), 0.05) + step(abs(vMapUv.x + vMapUv.y * 0.22 - uSweep + 0.1), 0.014);
          totalEmissiveRadiance += diffuseColor.rgb * uPop * 0.55 + vec3(1.0) * min(band, 1.0) * 0.6;`);
    };
    m.customProgramCacheKey = () => 'graffiti-work';
    return { m, u };
  }

  /** a point on a spot's face: across and up it, -0.5 to 0.5 */
  private pointOn(s: Spot, x: number, y: number, out: THREE.Vector3) { return out.copy(s.c).addScaledVector(s.u, x * s.w).addScaledVector(tmp2.crossVectors(s.n, s.u).normalize(), y * s.h); }

  private startPiece(ses: Session, s: Spot) {
    const b = this.beatNow(ses), level = s.crown || s.mult >= 3 ? 2 : s.kind === 'roof' || s.mult > 1 ? 1 : 0;
    const plan = deal((this.place.seed ^ (s.id * 7919) ^ Math.floor(Math.random() * 1e9)) >>> 0, level, 60 / b.bpm, this.lastDeal); this.lastDeal = plan.key;
    // the first note lands a bar's breath in: long enough to read what's wanted
    const first = Math.ceil(b.beats + 0.25) + 2, { m, u } = this.workMaterial();
    this.piece = {
      spot: s, game: new PieceGame(plan, 60 / b.bpm), first, bpm: b.bpm, by: b.by, clock: b.clock, now: b.beats, heard: b.beats, still: 0, ticks: Math.ceil(b.beats + 0.25), work: u,
      tip: { x: -0.42, y: 0 }, push: { x: 0, y: 0 }, stage: -1, dir: -1, idle: false, last: null, hiss: 0, end: null,
    };
    ses.lock = true;
    ses.camera.watch(this.view(ses, this.piece!), this.city.world);
    s.art = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), m); this.orient(s.art, s, 0.02); this.group.add(s.art);
    s.marker.visible = false; if (s.framed) this.showBuff(s, s.framed = false);
    // a can in the hand
    if (!this.hand) { const g = new THREE.CylinderGeometry(0.04, 0.04, 0.19, 8); this.hand = new THREE.Mesh(g, new THREE.MeshToonMaterial({ color: 0xffffff })); this.hand.position.set(0, -0.07, 0.07); }
    (this.hand.material as THREE.MeshToonMaterial).color.set(this.design.fill); ses.player.model.handR.add(this.hand);
    ses.audio?.fx('rattle', 0.7, 1);
  }

  /** hands off the wall: the skater, the camera and the can go back to what they were doing */
  private leavePiece(ses: Session) { this.piece = null; this.rhythm = null; ses.lock = false; ses.player.paint = null; ses.camera.unwatch(this.city.world); this.hand?.removeFromParent(); }
  private wipe(s: Spot) { if (s.art) { s.art.removeFromParent(); s.art.geometry.dispose(); (s.art.material as THREE.Material).dispose(); s.art = null; } s.marker.visible = true; this.showBuff(s, s.framed = true); }

  private updatePiece(dt: number, ses: Session, cancel: boolean) {
    const pc = this.piece!, s = pc.spot, G = pc.game, P = ses.player, f = ses.frame, t = this.count(dt, pc) - pc.first, was = pc.stage;
    // knocked flying, or somehow somewhere else: that's that
    if (cancel && !pc.end || P.state === 'stun' || Math.hypot(P.pos.x - s.c.x, P.pos.z - s.c.z) > s.w + 9) {
      if (!pc.end) { this.held = Math.min(CAN_MAX, this.held + COST[s.kind]); this.wipe(s); } else this.settle(pc);
      this.leavePiece(ses); return;
    }
    // without music, count it in ourselves
    if (pc.clock === 'own' && pc.now >= pc.ticks) { if (!pc.end) ses.audio?.fx('tick', 0.4, pc.ticks % 4 === 0 ? 1.5 : 1); pc.ticks++; }
    if (pc.end) { this.admire(dt, ses, pc, cancel || !!f && (f.pressed.spray || Math.hypot(f.moveX, f.moveY) > 0.6)); return; }

    // which way it's being pushed: once a push (back to the middle, or round to another way, before the next)
    const mx = f?.moveX ?? 0, my = f?.moveY ?? 0, far = Math.max(Math.abs(mx), Math.abs(my)), way: Dir | -1 = f?.pressed.rocket ? 1 : f?.pressed.feet ? 3 : far > 0.55 ? (Math.abs(mx) > Math.abs(my) ? (mx < 0 ? 0 : 2) : my > 0 ? 1 : 3) : -1;
    const dir: Dir | -1 = way >= 0 && way !== pc.dir ? way : -1; if (way >= 0 || far < 0.35) pc.dir = way;
    const press = !!f?.pressed.spray, hits = G.step(t, { press, down: !!f?.down.spray, dir });
    pc.stage = G.stageAt(t); const st = G.plan.stages[pc.stage], u = G.through(pc.stage, t), holding = G.plan.notes.some((n) => n.on);
    if (pc.stage !== was && was >= 0) ses.audio?.fx('rattle', 0.35, 1.2);

    // ---- where the can's pointing: each stage goes about it its own way
    const T = pc.tip; let x = -0.42 + 0.84 * u, y = 0;
    if (st.id === 'sketch') { x += pc.push.x * 0.07; y = pc.push.y * 0.3; }
    else if (st.id === 'fill') { x += Math.sin(t * Math.PI) * 0.09; y = Math.sin(t * Math.PI * 2) * 0.3; }
    else if (st.id === 'outline') { x += Math.cos(t * Math.PI * 2) * 0.03; y = Math.sin(t * Math.PI * 2) * 0.22; }
    else if (st.id === 'shake') { x = T.x; y = 0; }
    else { x = t > st.from - 0.35 ? 0.42 : -0.42; y = -0.3; }
    const ease = 1 - Math.exp(-dt * (st.id === 'sign' ? 7 : 12)); T.x += (x - T.x) * ease; T.y += (y - T.y) * ease; pc.push.x *= Math.exp(-dt * 4); pc.push.y *= Math.exp(-dt * 4);
    // ---- the coats go on with the stages
    const C = pc.work.uCoat.value, head = Math.max(0, Math.min(1, T.x / 0.84 + 0.5)), up = (k: 'x' | 'y' | 'z', v: number) => { C[k] = Math.max(C[k], v); };
    const coat = st.id === 'sketch' ? 'x' : st.id === 'fill' ? 'y' : st.id === 'outline' ? 'z' : null;
    if (coat && t > st.from - 0.3) up(coat, u >= 1 ? 1 : Math.max(0.001, head * 0.98));
    G.plan.stages.forEach((q, i) => { if (i < pc.stage) { if (q.id === 'sketch') up('x', 1); else if (q.id === 'fill') up('y', 1); else if (q.id === 'outline') up('z', 1); } });
    pc.work.uPop.value *= Math.exp(-dt * 7);

    // ---- what came of what was pressed
    for (const h of hits) {
      const n = h.note, at = this.pointOn(s, T.x, T.y, tmp).addScaledVector(s.n, 0.1).clone();
      if (h.what === 'shake') { ses.audio?.fx('rattle', 0.55, 0.9 + n.got * 0.05); P.model.animator.jab(0.5); if (n.got === n.need) { ses.audio?.fx('blipHi', 0.3, 1.4); pc.last = { text: 'MIXED!', j: 2, t: 0 }; } continue; }
      if (h.what === 'start') { this.hiss(ses, 0.6, 0.3); P.model.animator.jab(0.6); continue; }
      const good = h.j > 0; pc.last = { text: h.what === 'wrong' ? 'WRONG WAY' : h.j === 2 ? (G.streak >= 6 && G.streak % 3 === 0 ? 'ON FIRE!' : 'FRESH!') : h.j ? 'OK' : 'MISS', j: h.j, t: 0 };
      if (n.kind === 'dir') { pc.push.x = [-1, 0, 1, 0][n.dir] * (good ? 1 : -0.5); pc.push.y = [0, 1, 0, -1][n.dir] * (good ? 1 : -0.5); }
      P.model.animator.jab(good ? 1 : 0.5, n.kind === 'dir' ? pc.push.x : 0);
      if (good) {
        if (n.kind !== 'shake') this.hiss(ses, 0.55, n.kind === 'big' ? 0.6 : 0.22);
        if (h.j === 2) { ses.audio?.fx('blipHi', 0.24, 1.1 + Math.min(10, G.streak) * 0.07); pc.work.uPop.value = 1; ses.camera.punch(0.08 + Math.min(8, G.streak) * 0.01); }
        ses.particles.burst(at, h.j === 2 ? 12 + Math.min(12, G.streak) : 5, this.paints, 3.4, 0.6, 7);
      } else { ses.audio?.fx('blipLo', 0.3, 0.6); if (n.kind !== 'shake') ses.particles.burst(at, 7, this.paints, 1.2, 0.9, 12); }
      if (n.kind === 'big' && good) { up('x', 1); up('y', 1); }
    }
    if (pc.last) pc.last.t += dt;
    // ---- paint in the air while it's going on
    const going = holding || (st.id === 'outline' && u > 0 && u < 1) || (st.id === 'sketch' && Math.abs(pc.push.x) + Math.abs(pc.push.y) > 0.2);
    if (going && Math.random() < dt * (holding ? 70 : 26)) { P.model.handWorld(tmp); const to = this.pointOn(s, T.x + (Math.random() - 0.5) * 0.06, T.y + (Math.random() - 0.5) * 0.12, new THREE.Vector3()).sub(tmp).multiplyScalar(3.4); ses.particles.emit(tmp, to, 0.7, this.paints[Math.floor(Math.random() * 3)], 0.29, 0); }
    if (holding && (pc.hiss -= dt) <= 0) { pc.hiss = 0.24; this.hiss(ses, 0.42, 0.32); }

    this.stand(dt, ses, pc, st.id === 'sign' ? (t > st.from - 0.35 ? 'sign' : 'wait') : t < st.from - 0.6 && st.id !== 'shake' ? 'wait' : st.id, st.id === 'sign' ? t > st.from - 0.12 : st.id === 'shake' ? press || (f?.down.spray ?? false) : holding || going);
    this.lean(dt, pc, st.id === 'outline' ? 0.9 : st.id === 'shake' ? 0.94 : 1);
    const N = G.plan.notes, ph = t - Math.floor(t);
    this.rhythm = { notes: N.map((n) => ({ d: n.at - t, len: n.len, kind: n.kind, dir: n.dir, j: n.j, on: n.on, got: n.got, need: n.need })), stage: st.id, stages: G.plan.stages.map((q) => q.id), at: pc.stage, ph, soon: t < st.from - 0.2, last: pc.last, streak: G.streak, end: null, colours: [this.design.fill, this.design.fill2], spot: s.kind };
    if (G.over && t > G.plan.beats + 0.2) this.finish(ses, pc);
  }

  /** the skater at the wall: along it with the can, square on to it, in the pose for the part it's at */
  private stand(dt: number, ses: Session, pc: NonNullable<Graffiti['piece']>, at: NonNullable<Session['player']['paint']>['at'], on: boolean) {
    const s = pc.spot, P = ses.player, W = this.city.world, roof = s.kind === 'roof', T = pc.tip, back = at === 'done' || at === 'flop' ? 2.1 : at === 'outline' ? 0.86 : 1.05;
    // (on a roof: along the foot of it, looking down)
    const to = roof ? this.pointOn(s, T.x * 0.75, -0.5, tmp).addScaledVector(tmp2.crossVectors(s.n, s.u).normalize(), -0.55) : this.pointOn(s, back > 2 ? 0 : T.x * 0.86, 0, tmp).addScaledVector(s.n, back);
    let dx = to.x - P.pos.x, dz = to.z - P.pos.z; const d = Math.hypot(dx, dz) || 1, fx = roof ? 0 : -s.n.x, fz = roof ? 0 : -s.n.z;
    // (not off an edge, nor into anything)
    const g = W.groundAt(P.pos.x + (dx / d) * 0.5, P.pos.z + (dz / d) * 0.5, P.pos.y + 0.6); if (d > 0.25 && Math.abs(g - P.pos.y) > 0.7) dx = dz = 0;
    const v = Math.min(3.4, d * 6); P.vel.x += ((dx / d) * v - P.vel.x) * Math.min(1, dt * 12); P.vel.z += ((dz / d) * v - P.vel.z) * Math.min(1, dt * 12);
    const q = this.pointOn(s, T.x, T.y, tmp), yaw = roof ? Math.atan2(q.x - P.pos.x, q.z - P.pos.z) : Math.atan2(fx, fz);
    P.facing = dampAngle(P.facing, yaw, 14, dt);
    // where that is from the shoulder: to the right, and up
    const rx = -Math.cos(P.facing), rz = Math.sin(P.facing);
    P.paint = { at, x: ((q.x - P.pos.x) * rx + (q.z - P.pos.z) * rz) / 0.9, y: roof ? 0 : (q.y - P.pos.y - 1.45) / 0.9, roof, on };
  }

  /**
   * Where to watch it from: off to one side, near enough to fill the picture, with the whole wall in sight and
   * nothing in the way. It's picked as the piece starts and kept to till it's done: the eye's on the can, and
   * the can's what should be moving. The side you came from is best, then the one your spraying arm's on.
   */
  private view(ses: Session, pc: NonNullable<Graffiti['piece']>) {
    const s = pc.spot, W = this.city.world, cam = ses.camera.cam, tan = Math.tan((62 * Math.PI) / 360) * Math.min(cam.aspect, 1.9), roof = s.kind === 'roof', D = Math.max(4.6, Math.min(10, (s.w * 0.5 + 1.3) / tan)), v = tmp2.crossVectors(s.n, s.u).normalize().clone();
    const at = this.pointOn(s, 0, roof ? -0.1 : -0.06, new THREE.Vector3()); at.y -= D * 0.1; // (room for the strip along the bottom)
    const came = Math.sign((cam.position.x - s.c.x) * s.u.x + (cam.position.z - s.c.z) * s.u.z) || 1, arm = Math.sign(s.n.z * s.u.x - s.n.x * s.u.z) || 1;
    const clear = (eye: THREE.Vector3, to: THREE.Vector3) => { for (let i = 1; i <= 12; i++) { const q = i / 12, x = to.x + (eye.x - to.x) * q, y = to.y + (eye.y - to.y) * q, z = to.z + (eye.z - to.z) * q; if (W.groundAt(x, z, y + 0.3) > y - 0.25 || (s.room && W.ceilingAt(x, z, y - 1) < y + 0.25)) return false; } return true; };
    // (a little off the wall: the middle of it, both ends, and whoever's painting it)
    const marks = [[0, 0], [-0.46, 0], [0.46, 0], [0, 0.4]].map(([x, y]) => this.pointOn(s, x, y, new THREE.Vector3()).addScaledVector(s.n, 0.45));
    let best: THREE.Vector3 | null = null, most = -Infinity;
    for (const k of [1, 0.85, 0.7, 0.55]) for (const a of [0.5, -0.5, 0.25, -0.25, 0.8, -0.8, 0]) {
      const eye = at.clone(), d = D * k;
      if (roof) eye.addScaledVector(v, -d * 0.72).addScaledVector(s.n, d * 0.8).addScaledVector(s.u, Math.sin(a) * d * 0.9); else { eye.addScaledVector(s.n, Math.cos(a) * d).addScaledVector(s.u, Math.sin(a) * d); eye.y = Math.max(at.y, s.stand.y + 1.7) + 0.35; }
      // (and a step back from there, for admiring it)
      const room = clear(eye.clone().addScaledVector(tmp.copy(eye).sub(at), 0.08), at);
      const score = (room ? 8 : 0) + marks.reduce((n, m) => n + (clear(eye, m) ? 3 : 0), 0) + k * 6 - Math.abs(Math.abs(a) - 0.5) * 3 + (Math.sign(a) === came ? 1.5 : 0) + (Math.sign(a) === arm ? 1 : 0);
      if (score > most) { most = score; best = eye; }
    }
    return (pc.view = { eye: best!.clone(), at, off: best!.sub(at), k: 1 });
  }
  /** in a little for the close work, and out to look at it: along the same line, and slowly */
  private lean(dt: number, pc: NonNullable<Graffiti['piece']>, k: number) { const V = pc.view!; V.k += (k - V.k) * (1 - Math.exp(-dt * 1.6)); V.eye.copy(V.at).addScaledVector(V.off, V.k); }

  /** the last note's gone: what it came to */
  private finish(ses: Session, pc: NonNullable<Graffiti['piece']>) {
    const s = pc.spot, G = pc.game, q = G.quality, all = G.fresh === G.plan.notes.length, P = ses.player, C = pc.work.uCoat.value;
    if (q < 0.18) {
      // a mess: it gets buffed
      this.held = Math.min(CAN_MAX, this.held + COST[s.kind] - 1); ses.audio?.fx('blipLo', 0.5, 0.45); ses.audio?.fx('ahh', 0.4, 0.7);
      pc.end = { text: 'BUFFED', good: false, t: 0, fresh: false }; return;
    }
    s.tagged = true; C.set(1, 1, 1);
    const long = G.plan.stages.length / 3, base = s.kind === 'roof' ? 900 : 600, pts = Math.round((base + q * 1400 * long) * (all ? 1.5 : 1) * s.mult * (1 + (s.crew ?? 0) * 0.25));
    const name = s.crown ? 'CROWN PIECE' : all ? 'BURNER!' : q >= 0.6 ? (s.kind === 'roof' ? 'ROOFTOP PIECE' : 'PIECE') : 'THROW-UP';
    P.addTrick(ses, s.mult > 1 && !s.crown ? `${name} ×${s.mult}` : name, pts);
    if (s.crown) { this.announce('CROWNED!', '#ffd400', 'the top of the square is yours', 'win'); ses.audio?.fx('ahh', 0.8, 1.1); }
    pc.end = { text: s.crown ? 'CROWNED!' : all ? 'BURNER!' : q >= 0.85 ? 'KILLED IT' : q >= 0.6 ? 'SOLID' : 'ROUGH, BUT IT’S UP', good: true, t: 0, fresh: all };
    pc.work.uPop.value = 1.6; ses.camera.punch(0.45); (all ? [1, 1.26, 1.5, 2] : q >= 0.6 ? [1, 1.26, 1.5] : [1]).forEach((r, i) => setTimeout(() => ses.audio?.fx('ding', 0.32, r), i * 85));
    this.pointOn(s, 0, 0, tmp).addScaledVector(s.n, 0.3); ses.puffs.ring(tmp, 14, 3, 0.9, 0.7); for (const x of all ? [-0.35, 0, 0.35] : [0]) ses.particles.burst(this.pointOn(s, x, 0.1, tmp).addScaledVector(s.n, 0.3), all ? 26 : 16, this.paints, 5.5, 1.1, 7);
    this.afterTag(ses); this.onPiece(s, all); this.onTagged(s);
  }

  /** a step back to look at it: a moment, or till you'd rather be off */
  private admire(dt: number, ses: Session, pc: NonNullable<Graffiti['piece']>, off: boolean) {
    const E = pc.end!, s = pc.spot; E.t += dt; pc.tip.x += (0 - pc.tip.x) * Math.min(1, dt * 5); pc.tip.y += (0 - pc.tip.y) * Math.min(1, dt * 5);
    pc.work.uPop.value *= Math.exp(-dt * 4); if (E.good) pc.work.uSweep.value = E.t * 1.5 - 0.35;
    this.stand(dt, ses, pc, E.good ? 'done' : 'flop', false); this.lean(dt, pc, 1.06);
    if (this.rhythm) { this.rhythm.end = E; this.rhythm.last = null; }
    if (!E.good) { pc.work.uCoat.value.multiplyScalar(Math.exp(-dt * 1.5)); if (Math.random() < dt * 20) ses.particles.emit(this.pointOn(s, Math.random() - 0.5, -0.2, tmp).addScaledVector(s.n, 0.1), tmp2.set(0, -0.6, 0), 0.4, this.paints[0], 0.7, 5); }
    if (E.t > (E.good ? 1.5 : 1.2) || (off && E.t > 0.35)) { if (E.good) this.settle(pc); else this.wipe(s); this.leavePiece(ses); }
  }
  /** done: it's an ordinary painted wall from here on */
  private settle(pc: NonNullable<Graffiti['piece']>) {
    const s = pc.spot; if (!pc.end?.good) { this.wipe(s); return; }
    if (s.art) { s.art.removeFromParent(); s.art.geometry.dispose(); (s.art.material as THREE.Material).dispose(); s.art = null; } this.paint(s, 1);
  }

  private afterTag(ses: Session) {
    const done = this.done, total = this.spots.length;
    this.save();
    if (done === total) {
      ses.comboBanked(5000, ['ALL CITY']);
      this.announce('ALL CITY!', '#ffd400', '', 'win');
      ses.audio?.fx('ahh', 0.8, 1);
    }
  }
}
