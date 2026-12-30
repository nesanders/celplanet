import { stepped } from '../render/style';
import type { Room } from '../world/interiors';
import type { Say } from '../ui/voice';
import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { bounds, pointInRing, ringCentroid } from '../geo/geom';
import { GRADIENT_3, toon } from '../render/toon';
import { nearOnly, type NearInstances } from '../render/nearinst';
import { bake, type Part } from '../sim/meshes';
import type { City } from '../world/city';
import type { BuildingInfo } from '../world/buildings';
import type { Actor, Session } from './session';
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
export interface Ahead { key: string; what: SpotKind; dist: number; dir: number; need: number }

export const CAN_MAX = 10;
/** metres up that a spot pays double and triple from, and what the crown piece pays */
export const HIGH = 12, HIGHER = 35, CROWN_PAYS = 5;
/** and what the big board inside a room pays */
export const ROOM_PAYS = 2;
const COST: Record<SpotKind, number> = { tag: 1, piece: 3, roof: 3 };
const NOTES = 4;

/** what the HUD needs to draw the beat bar during a piece */
export interface Rhythm { notes: { d: number; j: number }[]; label: string; spot: SpotKind }

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

function spriteCanvas(kind: SpotKind, mult = 1) {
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
  if (kind !== 'tag') { g.fillStyle = '#14082b'; g.font = 'bold 18px Bungee, sans-serif'; g.textAlign = 'center'; g.fillText('×3', 0, 44); }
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
  private piece: { spot: Spot; first: number; judged: number[]; bpm: number; clock: 'music' | 'own'; /** beats so far, the music's own count when last looked at, and how long that's stood still */ now: number; heard: number; still: number; ticks: number } | null = null;
  /** busy with a piece */
  get painting() { return !!this.piece; }
  private quick: { spot: Spot; t: number } | null = null;
  private sprayT = 0;
  private time = 0;
  private storeKey = '';
  /** the spots as they were before the extra tags (for saves made then) */
  private legacy: Spot[] = [];

  constructor(private city: City, design: TagDesign, private place: { lat: number; lon: number; name: string; seed: number }, private richness = 1) {
    this.design = design;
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
      return w < 4 ? null : { cx, cz, ux, uz, w };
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
        if (!at) { if (info.garage || hatch(info)) r(); continue; } // (its ramps come out in the middle: the dice go on as if they didn't)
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
    const pin = (k: SpotKind, mult: number) => {
      const id = k + mult; let m = pins.get(id);
      if (!m) pins.set(id, (m = new THREE.SpriteMaterial({ map: spriteCanvas(k, mult), alphaTest: 0.5 })));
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
  private orient(m: THREE.Object3D, s: Spot, lift: number) {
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
    for (const s of this.spots) {
      if (s.tagged || (s.room ?? null) !== inn) continue;
      const tx = s.kind === 'roof' ? s.c.x : s.stand.x, tz = s.kind === 'roof' ? s.c.z : s.stand.z;
      const d = Math.hypot(P.pos.x - tx, P.pos.z - tz);
      if (d > 28 || (best && d >= best.dist) || (s.mult > 1 && Math.abs(P.pos.y - s.stand.y) > 14)) continue;
      const need = Math.max(0, COST[s.kind] - this.held);
      best = { key: need ? 'broke' : s.kind, what: s.kind, dist: d, dir: dirTo(tx, tz), need };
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
    const add = (p: THREE.Vector3, gap: number) => {
      if (Math.abs(p.x) > world.half - 6 || Math.abs(p.z) > world.half - 6) return false;
      if (out.some((o) => o.distanceTo(p) < gap)) return false;
      // (indoors: under the ceiling, where you can jump to it)
      if (world.roomAt(p.x, p.y - 1, p.z)) p.y = Math.min(p.y, world.ceilingAt(p.x, p.z, p.y - 2) - 1.2);
      out.push(p); wh.push(where); return true;
    };
    const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    // on rails and wires: grind through them
    let n = 0;
    for (const rail of shuffle(world.allRails.filter((x) => x.kind !== 'coping' && x.len >= 5))) {
      if (n >= Math.round(30 * this.richness)) break;
      if (add(rail.a.clone().lerp(rail.b, 0.5).add(tmp.set(0, 0.75, 0)), 15)) n++;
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

  private poseCans() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    this.cans.forEach((c, i) => {
      const k = c.away > 0 ? 0 : 1;
      q.setFromAxisAngle(tmp.set(0, 1, 0), this.time * 2.4 + i);
      p.copy(c.pos); p.y += Math.sin(this.time * 2.2 + i) * 0.12;
      m.compose(p, q, s.setScalar(k * 1.25));
      this.canNear.setMatrix(i, m);
    });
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
      const sp = this.spots.find((o) => Math.hypot(home(o).x - x, home(o).z - z) < 3 && o.n.x * g.nx + o.n.y * g.ny + o.n.z * g.nz > 0.8);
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
    const b = this.beat();
    if (b && b.bpm > 0) return { beats: b.beats, bpm: b.bpm, clock: 'music' as const };
    const bpm = 100;
    return { beats: (ses.time * bpm) / 60, bpm, clock: 'own' as const };
  }

  update(dt: number, ses: Session) {
    this.time += dt;
    const P = ses.player, f = ses.frame;
    const sprayPressed = !!f?.pressed.spray;
    // cans
    for (const c of this.cans) {
      if (c.away > 0) { c.away -= dt; continue; }
      if (this.held >= CAN_MAX) continue;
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
    this.poseCans();
    for (const s of this.spots) if (!s.tagged) {
      s.marker.position.y += Math.sin(this.time * 2.5 + s.id) * 0.004;
      s.marker.visible = Math.abs(s.c.y - P.pos.y) < 90 && Math.abs(s.c.x - P.pos.x) < 140 && Math.abs(s.c.z - P.pos.z) < 140;
    }

    if (this.crownObj && this.crown) {
      this.crownObj.rotation.y = this.time * 0.7; this.crownObj.position.y = this.crown.c.y + 6 + Math.sin(this.time * 1.3) * 0.4;
      this.crownBeam!.visible = !this.crown.tagged;
    }
    // a quick tag being sprayed on
    if (this.quick) {
      const q = this.quick;
      q.t += dt;
      this.paint(q.spot, Math.min(1, q.t / 0.55));
      if (q.t < 0.5) this.mist(ses, q.spot, 2);
      if (q.t >= 0.55) this.quick = null;
    }

    if (this.piece) { this.updatePiece(dt, ses, sprayPressed, !!f?.pressed.jump); return; }

    // what's in reach?
    this.near = null;
    let bestD = Infinity;
    const inn = this.roomOf(P.pos);
    for (const s of this.spots) {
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
      const cost = COST[s.kind];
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
      const b = this.beat(), d = b ? b.beats - pc.heard : NaN;
      if (d > 0 && d < 6) { pc.now += d; pc.heard = b!.beats; pc.still = 0; return pc.now; }
      pc.still += dt;
      if (d === 0 && pc.still < 0.25) return pc.now;
      pc.clock = 'own'; pc.ticks = Math.ceil(pc.now + 0.01); dt = Math.min(pc.still, 0.5);
    }
    return (pc.now += (dt * pc.bpm) / 60);
  }

  private startPiece(ses: Session, s: Spot) {
    const b = this.beatNow(ses);
    // the first note lands on the beat after next, so there's a beat of lead-in
    const first = Math.ceil(b.beats + 0.25) + 1;
    this.piece = { spot: s, first, judged: Array(NOTES).fill(-1), bpm: b.bpm, clock: b.clock, now: b.beats, heard: b.beats, still: 0, ticks: Math.ceil(b.beats + 0.25) };
    ses.lock = true;
    this.paint(s, 0);
  }

  private updatePiece(dt: number, ses: Session, press: boolean, cancel: boolean) {
    const pc = this.piece!;
    const s = pc.spot;
    const now = this.count(dt, pc);
    // without music, count it in ourselves
    if (pc.clock === 'own' && now >= pc.ticks) { ses.audio?.fx('tick', pc.ticks >= pc.first ? 0.5 : 0.3, pc.ticks >= pc.first ? 1.5 : 1); pc.ticks++; }
    // slow to a stop facing the wall
    const P = ses.player;
    P.vel.multiplyScalar(Math.exp(-dt * 6));
    if (cancel) {
      // bail out of it: keep the paint
      this.held = Math.min(CAN_MAX, this.held + COST[s.kind]);
      s.art!.removeFromParent(); s.art = null; s.marker.visible = true; this.showBuff(s, s.framed = true);
      this.piece = null; this.rhythm = null; ses.lock = false;
      return;
    }
    const spb = 60 / pc.bpm;
    if (press) {
      this.hiss(ses, 0.55, Math.min(0.4, spb * 0.8));
      this.mist(ses, s, 10);
      // judge the nearest open note
      let k = -1, bd = Infinity;
      for (let i = 0; i < NOTES; i++) { if (pc.judged[i] >= 0) continue; const d = Math.abs(now - (pc.first + i)); if (d < bd) { bd = d; k = i; } }
      if (k >= 0 && bd < 0.5) {
        const sec = bd * spb;
        pc.judged[k] = sec < 0.1 ? 2 : sec < 0.2 ? 1 : 0;
        ses.styleEvent(['MISS', 'OK', 'FRESH!'][pc.judged[k]], 0);
        if (pc.judged[k] === 2) ses.audio?.fx('blipHi', 0.25, 1.5);
      }
    }
    for (let i = 0; i < NOTES; i++) if (pc.judged[i] < 0 && now > pc.first + i + 0.5) pc.judged[i] = 0;
    // the paint goes on with the beat
    this.paint(s, Math.max(0, Math.min(1, (now - (pc.first - 0.6)) / NOTES)));
    if (Math.random() < 0.3) this.mist(ses, s, 1);
    this.rhythm = {
      notes: pc.judged.map((j, i) => ({ d: pc.first + i - now, j })),
      label: now < pc.first - 0.5 ? 'GET READY' : 'SPRAY ON THE BEAT',
      spot: s.kind,
    };
    if (now > pc.first + NOTES - 0.4) {
      const fresh = pc.judged.filter((j) => j === 2).length, ok = pc.judged.filter((j) => j === 1).length;
      const hits = fresh + ok;
      this.piece = null; this.rhythm = null; ses.lock = false;
      if (!hits) {
        // a mess: it gets buffed
        s.art!.removeFromParent(); s.art = null; s.marker.visible = true; this.showBuff(s, s.framed = true);
        this.held = Math.min(CAN_MAX, this.held + COST[s.kind] - 1);
        this.announce('BUFFED', '#ff4d2e', '', 'reply');
        return;
      }
      s.tagged = true;
      this.paint(s, 1);
      const base = s.kind === 'roof' ? 900 : 600;
      const pts = Math.round((base + fresh * 350 + ok * 180) * (fresh === NOTES ? 1.5 : 1) * s.mult);
      const name = s.crown ? 'CROWN PIECE' : fresh === NOTES ? 'BURNER!' : hits >= 3 ? (s.kind === 'roof' ? 'ROOFTOP PIECE' : 'PIECE') : 'THROW-UP';
      P.addTrick(ses, s.mult > 1 && !s.crown ? `${name} ×${s.mult}` : name, pts);
      if (s.crown) { this.announce('CROWNED!', '#ffd400', 'the top of the square is yours', 'win'); ses.audio?.fx('ahh', 0.8, 1.1); }
      ses.camera.punch(0.4);
      ses.puffs.ring(s.c, 14, 3, 0.9, 0.7);
      this.afterTag(ses);
      this.onPiece(s, fresh === NOTES);
      this.onTagged(s);
    }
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
