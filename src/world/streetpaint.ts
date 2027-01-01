import * as THREE from 'three';
import type { City } from './city';
import type { Spot } from '../game/graffiti';
import type { DensityMap } from '../sim/density';
import { mulberry32 } from '../core/math';
import { pointInRing } from '../geo/geom';
import { toon } from '../render/toon';
import { uploadUsed } from '../render/instdirty';
import { townAt, paintSheet, type Town, type Cell, type What, type Writer } from '../render/writers';
import type { Clutter, Item } from '../sim/clutter';
import { Grid, Oriented } from './collision';

// Where the town's writers (render/writers.ts) have been: on the backs and sides of buildings, walls that
// stand over the roof next door, the legs and edges of bridges, hoardings, containers, quays, lamp
// posts. What goes up depends on where: a post gets a sticker, a pillar a tag, a long blank wall
// whole pieces, a gable end a mural. Each crew has its own part of town, so the same names keep
// turning up together; some streets are thick with it and some have none. Nothing goes over a spot
// you could paint, or have painted.
//
// All one sheet and one material, in a few merged meshes: small things go when they're far off.

/** something painted: its middle, which way it faces, which way it reads, how big */
export interface Placed { c: THREE.Vector3; n: THREE.Vector3; u: THREE.Vector3; w: number; h: number; cell: Cell; tint?: number; glow?: boolean; big?: boolean; /** a coat to paint over */ under?: boolean }

/** how far it's night, for the paint that glows */
const NIGHT = { value: 0 };

/** the one material: cut out, lit like everything else, some of it glowing after dark */
export function paintMaterial(tex: THREE.Texture, moving = false): THREE.MeshToonMaterial {
  const m = toon(0xffffff, { map: tex, bands: 3, detail: false, vertexColors: !moving, transparent: true });
  m.transparent = false; m.alphaTest = 0.5; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
  const was = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r); s.uniforms.uGlowing = NIGHT;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float aGlow; varying float vGlow;${moving ? '\nattribute vec4 aCell;' : ''}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n vGlow = aGlow;${moving ? '\n vMapUv = mix(aCell.xy, aCell.zw, uv);' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlowing; varying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlowing;');
  };
  m.customProgramCacheKey = () => `street paint${moving ? ' moving' : ''}`;
  return m;
}

/** old paint over old paint: never quite the colour of the wall */
const PATCH = ['#cfc8c0', '#b9b3cf', '#e6dccb', '#a8a3b8', '#d8cbb0', '#c4d0d6', '#dcc4bc'].map((c) => new THREE.Color(c).getHex());
const UP = new THREE.Vector3(0, 1, 0);

/** a stretch of wall to paint: from (x, z) along its reading direction */
interface Face { x: number; z: number; nx: number; nz: number; len: number; top: number; floor: (t: number) => number; plain: boolean; busy: number; off: number }

export class StreetPaint {
  readonly group = new THREE.Group();
  readonly placed: Placed[] = [];
  readonly town: Town;
  cells: Cell[] = []; tex!: THREE.CanvasTexture; mat!: THREE.MeshToonMaterial;
  /** walls left for later: whoever's seen painting (sim/painters.ts) paints these */
  readonly spare: Placed[] = [];
  get world() { return this.city.world; }
  private by = new Map<string, Cell[]>();
  private taken: Grid<Placed>;
  private turf: { x: number; z: number }[];

  constructor(private city: City, private spots: Pick<Spot, 'kind' | 'c' | 'n' | 'u' | 'w' | 'h'>[], private dens: DensityMap, private seed: number, lat: number, lon: number) {
    this.group.name = 'street paint';
    this.town = townAt(lat, lon);
    const r = mulberry32(seed ^ 0x7e1f), H = city.world.half;
    this.turf = [0, 1, 2].map((i) => { const a = (i / 3 + r() * 0.2) * Math.PI * 2; return { x: Math.cos(a) * H * 0.42, z: Math.sin(a) * H * 0.42 }; });
    this.taken = new Grid<Placed>(-H - 1, H * 2 + 2, 24);
  }

  setNight(k: number) { NIGHT.value = k * 0.9; }

  cellsOf(what: What, by?: Writer | null) { return this.by.get(by === undefined ? what : `${what}|${by?.id ?? ''}`) ?? []; }

  /** who paints round here: mostly the crew whose part of town it is */
  writerAt(x: number, z: number, r: () => number): Writer {
    const l = this.town.list, w = l.map((q) => { const t = this.turf[q.id % 3], d = Math.hypot(t.x - x, t.z - z); return 0.06 + Math.exp(-((d / 330) ** 2)) * (q.id < 3 ? 1.4 : 1); });
    let t = r() * w.reduce((a, b) => a + b, 0), i = 0; while (i < 7 && t > w[i]) t -= w[i++];
    return l[i];
  }

  /** is there nothing on this bit of wall: a spot of the player's, a sign, a doorway, other paint? */
  bare(c: THREE.Vector3, n: THREE.Vector3, w: number, h: number, pad = 0.15, ours = true): boolean {
    const ux = n.z, uz = -n.x;
    const hits = (o: { c: THREE.Vector3; n: THREE.Vector3; w: number; h: number }, p: number) => {
      if (Math.abs(o.n.x * n.x + o.n.z * n.z) < 0.5 && Math.abs(o.n.y) < 0.5) { const dx = o.c.x - c.x, dz = o.c.z - c.z; return Math.hypot(dx, dz) < (w + o.w) / 2 * 0.5 && Math.abs(o.c.y - c.y) < (h + o.h) / 2; }
      const dx = o.c.x - c.x, dz = o.c.z - c.z;
      return Math.abs(dx * n.x + dz * n.z) < 0.9 && Math.abs(dx * ux + dz * uz) < (w + o.w) / 2 + p && Math.abs(o.c.y - c.y) < (h + o.h) / 2 + p;
    };
    for (const s of this.spots) if (s.kind !== 'roof' && Math.abs(s.c.x - c.x) + Math.abs(s.c.z - c.z) < w + s.w + 3 && hits(s, 0.7)) return false;
    const R = w / 2 + 6;
    if (ours) for (const o of this.taken.query(c.x - R, c.z - R, c.x + R, c.z + R)) if (!o.under && hits(o, pad)) return false;
    const W = this.city.world, y0 = c.y - h / 2, y1 = c.y + h / 2;
    if (W.facadeClash(c.x, c.z, ux, uz, n.x, n.z, w, 0.3, y0, y1, 0.15) || W.doorwayAt(c.x, c.z, n.x, n.z, w, y0, y1)) return false;
    return !this.city.features.murals.some((m) => Math.hypot(m.x - c.x, m.z - c.z) < (m.w + w) / 2 + 1 && m.nx * n.x + m.nz * n.z > 0.5);
  }

  private put(p: Placed) { this.placed.push(p); const r = p.w / 2; this.taken.add(p, p.c.x - r, p.c.z - r, p.c.x + r, p.c.z + r); return p; }

  *build(size: number): Generator<void, this> {
    const sheet = yield* paintSheet(this.town, this.seed, size);
    this.tex = sheet.tex; this.cells = sheet.cells; this.mat = paintMaterial(this.tex);
    for (const c of this.cells) for (const k of [c.what, `${c.what}|${c.by?.id ?? ''}`]) { let l = this.by.get(k); if (!l) this.by.set(k, l = []); l.push(c); }
    yield* this.walls(); yield* this.bridges(); yield; this.odds(); yield; this.poles(); yield;
    this.merge();
    return this;
  }

  /** how thick the paint is round here, 0 to about 1.6 */
  busyAt(x: number, z: number): number {
    const d = this.dens, h = (i: number, j: number) => mulberry32(this.seed ^ (i * 374761 + j * 668265))(), gx = x / 110, gz = z / 110, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const n = (h(i, j) * (1 - fx) + h(i + 1, j) * fx) * (1 - fz) + (h(i, j + 1) * (1 - fx) + h(i + 1, j + 1) * fx) * fz;
    return Math.min(1, 0.25 + d.far[d.idx(x, z)] * 0.6) * Math.max(0, (n - 0.22) * 2.4);
  }

  /** the sides of buildings */
  private *walls(): Generator<void, void> {
    const { world, roads, buildings } = this.city, T = (x: number, z: number) => world.terrainAt(x, z), scene = this.town.scene;
    const murals: THREE.Vector3[] = []; let mural = 4 + Math.round(8 * (this.dens.richness - 1) / 2) + 2, heaven = 26;
    let count = 0;
    // (round the houses from the middle outwards: where there's a limit, it's where you start that has them)
    for (const info of buildings.infos.slice().sort((a, b) => Math.hypot(a.cx, a.cz) - Math.hypot(b.cx, b.cz))) {
      if (++count % 40 === 0) yield;
      const b = info.b;
      if (info.facade === 'house' || info.facade === 'glass' || b.landmark || b.solid || b.minHeight > 1 || info.pitched && info.facade !== 'shed' || /^(parking|church|mosque|school|hospital|fire|greenhouse|park)$/.test(b.use ?? '') || info.top - info.base < 3.2) continue;
      if (Math.abs(info.cx) > world.half - 12 || Math.abs(info.cz) > world.half - 12) continue;
      const ring = b.outer, n = ring.length / 2, shed = info.facade === 'shed';
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 3.5) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2, out = pointInRing(mx - dz * 0.05, mz + dx * 0.05, ring) ? -1 : 1, nx = -dz * out, nz = dx * out;
        const r = mulberry32(this.seed ^ Math.round(mx * 8) * 73856093 ^ Math.round(mz * 8) * 19349663), dice = r(), who = r();
        const far = (d: number) => { const x = mx + nx * d, z = mz + nz * d; return world.groundAt(x, z) - T(x, z); };
        const near = far(1.6), g = T(mx + nx * 0.6, mz + nz * 0.6), busy = this.busyAt(mx, mz), N = new THREE.Vector3(nx, 0, nz);
        // (from the end where it starts to read)
        const flip = dx * nz + dz * -nx < 0, sx = flip ? bx : ax, sz = flip ? bz : az;
        if (near > 4 && info.top - (g + near) > 3.4 && len >= 5) {
          // over the roof next door: a roller on a pole, to be read from streets away
          const y = g + near; if (heaven <= 0 || dice > 0.16 + busy * 0.3 || far(9) > near + 2) continue;
          const w0 = this.writerAt(mx, mz, r), cell = this.cellsOf(who < 0.75 ? 'roll' : 'piece', w0)[0]; if (!cell) continue;
          let w = Math.min(len * 0.86, 13), h = w / cell.aspect; const room = info.top - y - 0.7; if (h > room) { h = room; w = h * cell.aspect; } if (h < 1.1) continue;
          const c = new THREE.Vector3(mx + nx * 0.05, y + 0.4 + h / 2, mz + nz * 0.05); if (!this.bare(c, N, w + 0.5, h + 0.3)) continue;
          if (!shed && !scene.tall) this.patch(c, N, w * 1.06, h * 1.16, r, true);
          this.put({ c: c.addScaledVector(N, 0.03), n: N, u: new THREE.Vector3(nz, 0, -nx), w, h, cell, big: true, glow: r() < 0.12 }); heaven--; continue;
        }
        if (near > 0.6 || !isNaN(world.waterAt(mx + nx * 2, mz + nz * 2)) || Math.abs(T(mx + nx * 2.5, mz + nz * 2.5) - g) > 1.4) continue;
        const street = roads.clearance(mx + nx * 2, mz + nz * 2, true), front = street < 7 && !shed;
        // a gable end with some air in front of it
        const low = info.shops ? 4.6 : 0.6, tall = info.top - g - low - 0.6;
        if (mural > 0 && len >= 7.5 && tall >= 9 && dice < (front ? 0.05 : 0.22) + busy * 0.12 && far(6) < 2 && far(13) < 5 && murals.every((m) => Math.hypot(m.x - mx, m.z - mz) > 95)) {
          const cell = this.cellsOf('mural')[Math.floor(who * 3) % 3]; let h = Math.min(tall, 19), w = h * cell.aspect; if (w > len * 0.94) { w = len * 0.94; h = w / cell.aspect; }
          const c = new THREE.Vector3(mx + nx * 0.06, g + low + h / 2, mz + nz * 0.06);
          if (h >= 8 && this.bare(c, N, w, h)) { this.put({ c, n: N, u: new THREE.Vector3(nz, 0, -nx), w, h, cell, big: true, glow: who < 0.2 }); murals.push(c); mural--; if (info.shops) continue; }
        }
        // names up at the top of the wall, where the town writes tall
        if (scene.tall && !info.shops && tall > 4 && dice > 0.55 - busy * 0.3) { const cell = this.cellsOf('roll', this.writerAt(mx, mz, r))[0], h = 1.7, w = h * cell.aspect, c = new THREE.Vector3(mx + nx * 0.05, info.top - 1.4, mz + nz * 0.05); if (w < len * 0.95 && this.bare(c, N, w, h)) this.put({ c, n: N, u: new THREE.Vector3(nz, 0, -nx), w, h, cell, big: true }); }
        if (info.shops || (front && dice > busy * 0.35) || street > 40) continue;
        this.cover({ x: sx, z: sz, nx, nz, len, top: info.top - 0.2, floor: (t) => T(sx + nz * t + nx * 0.5, sz - nx * t + nz * 0.5), plain: shed, busy: busy * (shed ? 1.25 : front ? 0.6 : 1), off: 0.05 }, r);
      }
    }
  }

  private patch(c: THREE.Vector3, n: THREE.Vector3, w: number, h: number, r: () => number, big = false, tint?: number) {
    const cells = this.cellsOf('buff'); this.put({ c: c.clone(), n, u: new THREE.Vector3(n.z, 0, -n.x), w, h, cell: cells[Math.floor(r() * cells.length)], tint: tint ?? PATCH[Math.floor(r() * PATCH.length)], big, under: true });
  }

  /** paint along a wall at arm's reach: what fits, more of it where the street's thick with it */
  private cover(f: Face, r: () => number, max = 9) {
    if (f.busy < 0.12) return;
    const { scene } = this.town, N = new THREE.Vector3(f.nx, 0, f.nz), U = new THREE.Vector3(f.nz, 0, -f.nx), up = new Set<Cell>(); let made = 0, from = 0, to = f.len;
    if (!f.plain) {
      // windows: a stretch of the ground floor's been painted out, over and over, and that's what they write on
      const L = Math.min(f.len - 0.3, 5 + r() * 11), s = 0.15 + r() * (f.len - 0.3 - L), g = f.floor(s + L / 2), h = Math.min(3.05, f.top - g - 0.2), c = new THREE.Vector3(f.x + U.x * (s + L / 2) + f.nx * f.off, g + h / 2 - 0.1, f.z + U.z * (s + L / 2) + f.nz * f.off);
      if (L < 2.5 || h < 2.2 || Math.abs(f.floor(s) - f.floor(s + L)) > 0.8 || !this.bare(c, N, L, h)) return;
      this.patch(c, N, L, h + 0.2, r); from = s; to = s + L; f = { ...f, busy: Math.max(0.8, f.busy), top: g + 2.95 };
      // (and a corner of that again, in another colour)
      if (r() < 0.6) { const w = 1.4 + r() * Math.min(3, L * 0.4), k = (r() - 0.5) * (L - w - 0.3); this.patch(c.clone().addScaledVector(U, k).addScaledVector(N, 0.006).setY(g + 1.1 + r() * 0.3), N, w, 1.3 + r() * 0.7, r); }
    }
    for (let t = from + 0.35 + r() * 1.5 / f.busy; t < to - 0.8 && made < max;) {
      const left = to - t - 0.3, floor = f.floor(t + Math.min(1, left / 2)), room = f.top - floor - 0.3, who = this.writerAt(f.x, f.z, r), k = r() * (3.4 + scene.stencil + scene.paste + 1), at = (w: number, y: number) => new THREE.Vector3(f.x + U.x * (t + w / 2) + f.nx * f.off, y, f.z + U.z * (t + w / 2) + f.nz * f.off);
      let what: What = 'tag', w = 1.2 + r() * r() * 1.4, low = 1 + r() * 0.35;
      if (k < 0.9 && left > 3.6 && room > 2) { what = 'piece'; w = Math.min(left, 4.2 + r() * 2.6); low = 0.35; }
      else if (k < 2.1 && left > 1.8) { what = r() < 0.2 ? 'crew' : 'throw'; w = Math.min(left, 1.9 + r() * 1.3); low = 0.5 + r() * 0.4; }
      else if (k > 3.4 && k < 3.4 + scene.stencil) { what = 'stencil'; w = 0.8 + r() * 0.3; low = 0.7; }
      else if (k >= 3.4 + scene.stencil && k < 3.4 + scene.stencil + scene.paste) { what = 'paste'; w = 0.8; low = 0.85; }
      else if (k >= 3.4 + scene.stencil + scene.paste && left > 1.4) { what = 'figure'; w = 1.1 + r() * 0.8; low = 0.25; }
      const pool = what === 'stencil' || what === 'paste' ? this.cellsOf(what) : this.cellsOf(what, who).length ? this.cellsOf(what, who) : this.cellsOf(what); let cell = pool[Math.floor(r() * pool.length)];
      // (nobody puts the same thing up twice on one wall)
      if (up.has(cell)) { const o = this.cellsOf(what).filter((q) => !up.has(q)); if (o.length) cell = o[Math.floor(r() * o.length)]; }
      up.add(cell);
      let h = w / cell.aspect; if (low + h > room) { h = Math.max(0.5, room - low); w = h * cell.aspect; }
      const n = what === 'paste' ? Math.min(1 + Math.floor(r() * 4), Math.floor(left / (w + 0.03))) : 1, wide = n * (w + 0.03), c = at(wide, floor + low + h / 2);
      // (the ground has to stay about level under it)
      if (w > 0.5 && n > 0 && t + wide < to - 0.2 && Math.abs(f.floor(t + wide) - floor) < 0.7 && this.bare(c, N, wide, h)) {
        if (what !== 'crew' && /piece|throw/.test(what) && r() < 0.14 && this.spare.length < 80) {
          const s = { c: c.clone().addScaledVector(N, 0.02), n: N, u: U, w, h, cell, glow: r() < 0.14 }; this.spare.push(s); this.taken.add(s, c.x - w / 2, c.z - w / 2, c.x + w / 2, c.z + w / 2); t += wide + 0.4; made++; continue;
        }
        // now and then over an older one that's been gone over
        const old = r() < 0.22 * f.busy + 0.04; if (f.plain && old) this.patch(c, N, wide * 1.1 + 0.2, h * 1.14 + 0.15, r);
        for (let i = 0; i < n; i++) this.put({ c: at(w, floor + low + h / 2).addScaledVector(U, i * (w + 0.03)).addScaledVector(N, 0.02 + (i % 2) * 0.008), n: N, u: U, w, h, cell: what === 'paste' && r() < 0.4 ? pool[Math.floor(r() * pool.length)] : cell, glow: /piece|throw|figure/.test(what) && r() < 0.14 });
        // somebody didn't care for it
        if ((what === 'throw' || what === 'tag') && r() < 0.13) { const x = this.cellsOf('cross'), q = x[Math.floor(r() * x.length)]; this.put({ c: c.clone().addScaledVector(N, 0.04), n: N, u: U, w: w * 1.05, h: h * 0.7, cell: q }); }
        // a tag in the corner of a piece: whoever helped, or was passing
        else if (what === 'piece' && r() < 0.6 && t + w + 1.1 < to) { const o = this.writerAt(f.x, f.z, r), q = this.cellsOf('tag', o)[0], c2 = at(w, floor + 1).addScaledVector(U, w / 2 + 0.55); if (this.bare(c2, N, 0.9, 0.45, 0)) this.put({ c: c2.addScaledVector(N, 0.03), n: N, u: U, w: 0.9, h: 0.45, cell: q }); }
        made++;
      }
      t += wide + 0.2 + (r() * r() * 3) / Math.max(0.3, f.busy);
    }
  }

  /** the legs of flyovers, and along the edges of them */
  private *bridges(): Generator<void, void> {
    const { world } = this.city; let count = 0;
    const all = world.surfaces.query(-world.half, -world.half, world.half, world.half).filter((s): s is Oriented => s instanceof Oriented);
    this.poleList = all.filter((s) => s.name === 'lamp' || s.name === 'traffic light');
    let edges = 26, legs = 0;
    for (const s of all) {
      if (++count % 400 === 0) yield;
      if (s.name === 'pillar' && s.u1 > 0.55) {
        const g = s.base, tall = s.height(s.cx, s.cz) - g; if (tall < 3 || legs > 150 || !isNaN(world.waterAt(s.cx, s.cz)) || Math.abs(s.cx) > world.half - 6 || Math.abs(s.cz) > world.half - 6) continue;
        const r = mulberry32(this.seed ^ Math.round(s.cx * 8) * 73856093 ^ Math.round(s.cz * 8) * 19349663), half = s.u1 - 0.05;
        for (let k = 0; k < 4; k++) {
          if (r() < 0.3) continue;
          const [px, pz] = s.toWorld(...([[half, 0], [-half, 0], [0, half], [0, -half]][k] as [number, number])), nx = (px - s.cx) / half, nz = (pz - s.cz) / half;
          if (world.groundAt(px + nx * 1.2, pz + nz * 1.2, g + 2) > g + 1) continue;
          this.stack(px, pz, nx, nz, half * 2, g, tall, r); legs++;
        }
      } else if (s.name === 'bridge' && edges > 0 && s.u1 - 0.3 > 9) {
        const len = s.u1 - 0.3, m = len / 2, r = mulberry32(this.seed ^ Math.round(s.cx * 8) * 73856093 ^ Math.round(s.cz * 8) * 19349663); if (r() > 0.3) continue;
        const [mx, mz] = s.toWorld(m, 0), y = s.base + s.prof(m, 0), dy = (s.prof(len, 0) - s.prof(0, 0)) / len; if (y - world.terrainAt(mx, mz) < 4.6 || Math.abs(dy) > 0.07) continue;
        const v = r() < 0.5 ? s.v1 : s.v0, [px, pz] = s.toWorld(m, v), nx = (px - mx) / Math.abs(v), nz = (pz - mz) / Math.abs(v), who = this.writerAt(px, pz, r), cell = r() < 0.6 ? this.cellsOf('roll', who)[0] : this.cellsOf('throw', who)[0], h = 1.08, w = h * cell.aspect;
        // (the edge of the deck has to be in the open there, not up against another)
        if (w > len - 1 || [-0.4, 0, 0.4].some((q) => { const [x, z] = s.toWorld(m + q * w, v); return world.groundAt(x + nx * 0.8, z + nz * 0.8, y + 1) > y - 1.6; })) continue;
        const N = new THREE.Vector3(nx, 0, nz), c = new THREE.Vector3(px + nx * 0.05, y - 0.66, pz + nz * 0.05), along = nz * s.c - nx * s.s > 0 ? 1 : -1;
        if (!this.bare(c, N, w, h)) continue;
        this.put({ c, n: N, u: new THREE.Vector3(nz, dy * along, -nx).normalize(), w, h, cell, big: true, glow: r() < 0.15 }); edges--;
      }
    }
  }

  /** the face of a pillar: a patch or two, a throw-up, tags and stickers at arm's height */
  private stack(px: number, pz: number, nx: number, nz: number, wide: number, g: number, tall: number, r: () => number) {
    const N = new THREE.Vector3(nx, 0, nz), U = new THREE.Vector3(nz, 0, -nx), at = (u: number, y: number, o: number) => new THREE.Vector3(px + nx * (0.03 + o) + U.x * u, g + y, pz + nz * (0.03 + o) + U.z * u), who = this.writerAt(px, pz, r);
    if (r() < 0.45) this.patch(at(0, 1.5, 0), N, wide * 0.94, Math.min(tall - 0.4, 1.4 + r()), r);
    if (wide > 1.2 && r() < 0.6) { const cell = r() < 0.3 ? this.cellsOf('figure', who)[0] : this.cellsOf('throw', who)[r() < 0.5 ? 0 : 1] ?? this.cellsOf('throw')[0]; let w = wide * 0.9, h = w / cell.aspect; if (h > 2.2) { h = 2.2; w = h * cell.aspect; } this.put({ c: at(0, 0.45 + h / 2, 0.015), n: N, u: U, w, h, cell, glow: r() < 0.2 }); if (r() < 0.5) this.tagAt(at(0, 0.7 + h + 0.35, 0.02), N, U, Math.min(1.3, wide * 0.7), r); }
    else for (let i = 0, y = 1; i < 3 && y < Math.min(2.6, tall - 0.4); i++, y += 0.45 + r() * 0.25) if (r() < 0.75) this.tagAt(at((r() - 0.5) * wide * 0.2, y, 0.01 + i * 0.01), N, U, Math.min(1.2, wide * (0.55 + r() * 0.3)), r);
    if (r() < 0.6) this.stick(at((r() - 0.5) * wide * 0.6, 1.2 + r() * 0.8, 0.045), N, U, 0.2, r);
  }
  private tagAt(c: THREE.Vector3, n: THREE.Vector3, u: THREE.Vector3, w: number, r: () => number) { const l = this.cellsOf('tag', this.writerAt(c.x, c.z, r)), cell = l[Math.floor(r() * l.length)]; this.put({ c, n, u, w, h: w / cell.aspect, cell }); }
  private stick(c: THREE.Vector3, n: THREE.Vector3, u: THREE.Vector3, w: number, r: () => number) { const l = this.cellsOf('sticker', this.writerAt(c.x, c.z, r)), cell = l[Math.floor(r() * l.length)], a = (r() - 0.5) * 0.6; this.put({ c, n, u: u.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a)), w, h: w, cell }); }

  /** hoardings, containers, quaysides */
  private odds() {
    const { world } = this.city, H = world.half; let boxes = 130, quays = 14;
    for (const s of world.surfaces.query(-H, -H, H, H)) {
      if (s.name !== 'hoarding' || !(s instanceof Oriented)) continue;
      const r = mulberry32(this.seed ^ Math.round(s.cx * 8) * 73856093 ^ Math.round(s.cz * 8) * 19349663);
      for (const e of [-1, 1]) {
        if (r() < 0.35) continue;
        const [px, pz] = s.toWorld(0, e * 0.05), [cx, cz] = s.toWorld(0, 0), nx = (px - cx) / 0.05, nz = (pz - cz) / 0.05, U = new THREE.Vector3(nz, 0, -nx), hw = s.u1 - 0.1;
        this.cover({ x: cx - U.x * hw, z: cz - U.z * hw, nx, nz, len: hw * 2, top: s.base + 2.2, floor: () => s.base, plain: true, busy: 1, off: 0.055 }, r, 2);
      }
    }
    const segs = world.wallGrid.query(-H, -H, H, H).filter((w) => w.name === 'container' || w.name === 'quay wall' || w.name === 'garage wall').sort((a, b) => Math.hypot(a.ax + a.bx, a.az + a.bz) - Math.hypot(b.ax + b.bx, b.az + b.bz));
    for (const w of segs) {
      const mx = (w.ax + w.bx) / 2, mz = (w.az + w.bz) / 2, r = mulberry32(this.seed ^ Math.round(mx * 8) * 73856093 ^ Math.round(mz * 8) * 19349663 ^ Math.round(w.top * 4));
      const N = new THREE.Vector3(w.nx, 0, w.nz), U = new THREE.Vector3(w.nz, 0, -w.nx), quay = w.name === 'quay wall';
      if (r() > (quay ? 0.3 : 0.4) || w.len < 5 || (quay ? quays : boxes) <= 0) continue;
      const tall = quay ? w.top - Math.max(w.base, world.waterAt(mx + w.nx * 1.5, mz + w.nz * 1.5) || w.base) : Math.min(2.6, w.top - w.base); if (!(tall > 1.5)) continue;
      const cell = this.cellsOf(quay && r() < 0.5 ? 'roll' : r() < 0.6 ? 'piece' : 'throw', this.writerAt(mx, mz, r))[0]; if (!cell) continue;
      let h = Math.min(tall * 0.86, 2.5), W = h * cell.aspect; if (W > w.len - 0.6) { W = w.len - 0.6; h = W / cell.aspect; }
      const s = (r() - 0.5) * (w.len - W - 0.4), c = new THREE.Vector3(mx + U.x * s + w.nx * 0.07, w.top - tall / 2, mz + U.z * s + w.nz * 0.07);
      if (!this.bare(c, N, W, h)) continue;
      this.put({ c, n: N, u: U, w: W, h, cell, big: quay, glow: r() < 0.1 }); if (quay) quays--; else boxes--;
    }
  }

  private poleList: Oriented[] = [];
  /** stickers up the lamp posts and traffic lights */
  private poles() {
    let left = 260; const { world } = this.city;
    for (const s of this.poleList.sort((a, b) => Math.hypot(a.cx, a.cz) - Math.hypot(b.cx, b.cz))) {
      if (left <= 0) break;
      const r = mulberry32(this.seed ^ Math.round(s.cx * 8) * 73856093 ^ Math.round(s.cz * 8) * 19349663); if (r() > 0.2 + this.busyAt(s.cx, s.cz) * 0.5 * this.town.scene.sticker) continue;
      const near = this.city.roads.nearest(s.cx, s.cz, true), g = Math.max(s.base, world.terrainAt(s.cx, s.cz)); let a = (near?.ang ?? 0) + Math.PI / 2;
      for (let i = 0, y = 1.05 + r() * 0.3; i < 1 + Math.floor(r() * 3 * Math.min(1.6, this.town.scene.sticker)); i++, y += 0.24) { a += r() < 0.5 ? Math.PI : 0; const N = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)); this.stick(new THREE.Vector3(s.cx + N.x * 0.125, g + y, s.cz + N.z * 0.125), N, new THREE.Vector3(N.z, 0, -N.x), 0.19, r); left--; }
    }
  }

  /** all of it into a few meshes: a square of town each, the big things apart from the small */
  private merge() {
    const S = 5, H = this.city.world.half, col = new THREE.Color(), b = new Map<string, Placed[]>();
    for (const p of this.placed) { const q = (v: number) => Math.max(0, Math.min(S - 1, Math.floor(((v + H) / (2 * H)) * S))), k = p.big ? `b${Math.floor(q(p.c.x) / 2)},${Math.floor(q(p.c.z) / 2)}` : `s${q(p.c.x)},${q(p.c.z)}`; let l = b.get(k); if (!l) b.set(k, l = []); l.push(p); }
    const small = new THREE.Group(), big = new THREE.Group(); small.name = 'small paint'; big.name = 'big paint';
    for (const [k, l] of b) { const m = new THREE.Mesh(quads(l, col), this.mat); m.name = 'paint'; m.matrixAutoUpdate = false; m.userData.noSun = true; (k[0] === 'b' ? big : small).add(m); }
    this.group.add(small, big); this.city.cull.add(small, true); this.city.cull.add(big, false);
  }
}

/** a mesh of painted things */
export function quads(l: Placed[], col = new THREE.Color()): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], T: number[] = [], C: number[] = [], G: number[] = [], I: number[] = [], v = new THREE.Vector3();
  for (const p of l) {
    const i = P.length / 3, { u0, v0, u1, v1 } = p.cell; v.crossVectors(p.n, p.u).normalize(); col.set(p.tint ?? 0xffffff);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      P.push(p.c.x + (p.u.x * a * p.w + v.x * b * p.h) / 2, p.c.y + (p.u.y * a * p.w + v.y * b * p.h) / 2, p.c.z + (p.u.z * a * p.w + v.z * b * p.h) / 2);
      N.push(p.n.x, p.n.y, p.n.z); T.push(a < 0 ? u0 : u1, b < 0 ? v0 : v1); C.push(col.r, col.g, col.b); G.push(p.glow ? 1 : 0);
    }
    I.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry(), f = (n: string, a: number[], k: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  f('position', P, 3); f('normal', N, 3); f('uv', T, 2); f('color', C, 3); f('aGlow', G, 1); g.setIndex(I); g.computeBoundingSphere();
  return g;
}

/** paint on one side of something that moves: where on it (its own axes: forward is z), how big */
interface Side { m: THREE.Matrix4; cell: Cell; glow: number }

/** trains and vans that have spent a night in the wrong yard: each keeps its paint. One draw call for the lot */
export class RidingPaint {
  readonly mesh: THREE.InstancedMesh;
  private at: THREE.InstancedBufferAttribute; private glow: THREE.InstancedBufferAttribute;
  private of = new WeakMap<object, Side[] | null>(); private n = 0; private m = new THREE.Matrix4(); private r: () => number;
  constructor(private from: StreetPaint, private most: number, seed: number) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4); this.glow = new THREE.InstancedBufferAttribute(new Float32Array(most), 1);
    g.setAttribute('aCell', this.at); g.setAttribute('aGlow', this.glow);
    this.mesh = new THREE.InstancedMesh(g, paintMaterial(from.tex, true), most); this.mesh.name = 'riding paint'; this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.userData.noSun = true;
    this.r = mulberry32(seed ^ 0x33d1);
  }

  /** what's on this one, if anything: `kind` as traffic.ts and trains.ts have it, how wide it is */
  private dress(kind: string, wid: number): Side[] | null {
    const r = this.r, F = this.from, who = () => F.town.list[Math.floor(r() * 8)], out: Side[] = [];
    const add = (s: number, what: What, w: number, y: number, z: number, tall = Infinity, off = 0.03) => {
      const l = F.cellsOf(what, who()), cell = (l.length ? l : F.cellsOf(what))[0]; if (!cell) return; let h = w / cell.aspect; if (h > tall) { h = tall; w = h * cell.aspect; }
      out.push({ cell, glow: r() < 0.12 ? 1 : 0, m: new THREE.Matrix4().makeRotationY((s * Math.PI) / 2).setPosition(s * (wid / 2 + off), y, z).scale(new THREE.Vector3(w, h, 1)) });
    };
    for (const s of [-1, 1]) {
      if (kind === 'boxcar' || kind === 'flat') {
        // (the ribs of a goods wagon stand out a little)
        const o = kind === 'boxcar' ? 0.125 : 0.06; if (r() < 0.22) continue;
        if (r() < 0.6) { add(s, 'piece', 5.4, 2.25, -3.6 + r() * 0.8, 2.2, o); if (r() < 0.7) add(s, r() < 0.5 ? 'throw' : 'piece', 4, 2.2, 3.4, 2, o); } else { add(s, 'throw', 3.6, 2.3, -4 + r() * 2, 2.2, o); if (r() < 0.6) add(s, 'figure', 1.6, 2.35, 1.2 + r(), 2.2, o); if (r() < 0.6) add(s, 'tag', 2, 1.9, 4.6, 2, o); }
      } else if (/^(metro|train|little)(Mid)?$/.test(kind)) {
        // along the bottom under the windows, or now and then the lot, windows and all
        const k = r(), big = kind.startsWith('little') ? 0.7 : 1; if (k > 0.55) continue;
        if (k < 0.24) { add(s, 'piece', 6.3 * big, 2.28 * big, -3.4 * big + r(), 2.6, 0.06); if (r() < 0.55) add(s, r() < 0.5 ? 'piece' : 'figure', 5 * big, 2.25 * big, 3.2 * big, 2.2, 0.06); } else { add(s, 'throw', 3 * big, 1.95 * big, (r() - 0.8) * 5 * big, 1.6, 0.06); if (r() < 0.6) add(s, r() < 0.5 ? 'throw' : 'roll', 3.2 * big, 1.85 * big, (1 + r() * 2) * big, 1.35, 0.06); }
      } else if (kind === 'van') {
        const k = r(); if (k < 0.45) add(s, 'throw', 2.3, 1.3, -0.9, 1.3); else if (k < 0.7) add(s, 'piece', 3.1, 1.3, -0.65, 1.35); else if (k < 0.9) add(s, 'tag', 1.5, 1, -1, 0.75);
      }
    }
    return out.length ? out : null;
  }
  private kinds = new Map<string, number>();
  begin() { this.n = 0; }
  put(body: THREE.Matrix4, who: object, kind: string, wid: number) {
    let l = this.of.get(who);
    // (not every van: about half)
    if (l === undefined) { this.of.set(who, l = kind === 'van' && this.r() > 0.5 ? null : this.dress(kind, wid)); if (l) this.kinds.set(kind, (this.kinds.get(kind) ?? 0) + 1); }
    if (l) for (const q of l) { if (this.n >= this.most) return; this.mesh.setMatrixAt(this.n, this.m.multiplyMatrices(body, q.m)); this.at.setXYZW(this.n, q.cell.u0, q.cell.v0, q.cell.u1, q.cell.v1); this.glow.setX(this.n++, q.glow); }
  }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) { uploadUsed(this.mesh); this.at.needsUpdate = this.glow.needsUpdate = true; } }
}

/** the sides of street things there's room to paint: which way it faces (quarter turns from the front), its middle, how much room; `odds` for a busy street */
type Panel = [turn: number, x: number, y: number, z: number, w: number, h: number];
const PANELS: Record<string, { odds: number; at: Panel[]; what: What[] }> = {
  cabinet: { odds: 1, at: [[0, 0, 0.65, 0.2, 0.9, 1.02], [2, 0, 0.65, -0.2, 0.9, 1.02], [1, 0.49, 0.65, 0, 0.34, 0.8], [3, -0.49, 0.65, 0, 0.34, 0.8]], what: ['throw', 'tag', 'figure', 'paste', 'sticker', 'stencil', 'tag', 'throw'] },
  mailbox: { odds: 0.6, at: [[1, 0.23, 0.86, 0, 0.36, 0.44], [3, -0.23, 0.86, 0, 0.36, 0.44], [2, 0, 0.86, -0.21, 0.4, 0.44]], what: ['tag', 'sticker', 'sticker', 'tag'] },
  pillarbox: { odds: 0.5, at: [[2, 0, 0.75, -0.262, 0.18, 0.4], [0, 0, 0.45, 0.262, 0.16, 0.3]], what: ['sticker'] },
  vending: { odds: 0.7, at: [[1, 0.51, 1, 0, 0.64, 1.5], [3, -0.51, 1, 0, 0.64, 1.5], [0, -0.04, 0.55, 0.375, 0.6, 0.2]], what: ['sticker', 'tag', 'sticker', 'throw', 'figure'] },
  newsbox: { odds: 0.75, at: [[1, 0.25, 0.62, 0, 0.4, 0.6], [3, -0.25, 0.62, 0, 0.4, 0.6], [2, 0, 0.62, -0.23, 0.44, 0.6], [0, 0, 0.42, 0.23, 0.4, 0.18]], what: ['tag', 'sticker', 'sticker', 'throw'] },
  phonebooth: { odds: 0.7, at: [[0, 0, 0.5, 0.49, 0.8, 0.5], [1, 0.49, 0.5, 0, 0.8, 0.5], [2, 0, 0.5, -0.49, 0.8, 0.5], [3, -0.49, 0.5, 0, 0.8, 0.5]], what: ['tag', 'sticker', 'throw'] },
  planter: { odds: 0.5, at: [[0, 0, 0.28, 0.41, 1.4, 0.44], [2, 0, 0.28, -0.41, 1.4, 0.44]], what: ['tag', 'throw'] },
  shelter: { odds: 0.7, at: [[2, 0.2, 1.3, -0.675, 2.4, 0.9], [0, -0.6, 1.4, -0.625, 0.9, 0.5]], what: ['tag', 'throw', 'tag'] },
  wheelie: { odds: 0.6, at: [[0, 0, 0.58, 0.34, 0.5, 0.6], [1, 0.29, 0.58, 0, 0.58, 0.6], [3, -0.29, 0.58, 0, 0.58, 0.6]], what: ['tag', 'sticker', 'throw', 'sticker'] },
  trashcan: { odds: 0.5, at: [[0, 0, 0.5, 0.262, 0.17, 0.3], [2, 0, 0.55, -0.262, 0.17, 0.3]], what: ['sticker'] },
};

/** what's been put on the street's boxes and bins: stays on them if they're knocked flying. One draw call */
export class ThingPaint {
  readonly mesh: THREE.InstancedMesh;
  readonly count: Record<string, number> = {};
  private of = new Map<Item, { i: number; m: THREE.Matrix4 }[]>(); private m = new THREE.Matrix4();
  constructor(from: StreetPaint, things: Clutter, seed: number) {
    const put: { m: THREE.Matrix4; cell: Cell; it?: Item; l: THREE.Matrix4 }[] = [], P = new THREE.Vector3();
    for (const q of things.all(new Set(Object.keys(PANELS)))) {
      P.setFromMatrixPosition(q.m); const D = PANELS[q.id], r = mulberry32(seed ^ Math.round(P.x * 8) * 73856093 ^ Math.round(P.z * 8) * 19349663), busy = 0.25 + from.busyAt(P.x, P.z); if (r() > D.odds * Math.min(1.1, busy)) continue;
      let any = false;
      for (const [turn, x, y, z, w, h] of D.at) {
        if (r() > 0.45 + 0.3 * busy) continue;
        // a big thing in the middle, or a few stickers wherever
        let what = D.what[Math.floor(r() * D.what.length)]; const n = what === 'sticker' ? 1 + Math.floor(r() * 3 * Math.min(1.5, from.town.scene.sticker)) : 1, by = from.writerAt(P.x, P.z, r);
        for (let k = 0; k < n; k++) {
          const l = from.cellsOf(what, k ? from.writerAt(P.x, P.z, r) : by), pool = l.length ? l : from.cellsOf(what), cell = pool[Math.floor(r() * pool.length)]; if (!cell) continue;
          let W = what === 'sticker' ? Math.min(0.17, w * 0.9) : w * 0.94, H = W / cell.aspect; if (H > h * 0.94) { H = h * 0.94; W = H * cell.aspect; }
          const du = (r() - 0.5) * (w - W), dv = (r() - 0.5) * (h - H), a = (turn * Math.PI) / 2, off = 0.006 + k * 0.004, c = Math.cos(a), s = Math.sin(a);
          // (its own axes: across the panel is x turned by the quarter turns; out of it, z)
          const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationZ(what === 'sticker' ? (r() - 0.5) * 0.7 : 0)).setPosition(x + c * du + s * off - q.c.x, y + dv - q.hy, z - s * du + c * off - q.c.z).scale(new THREE.Vector3(W, H, 1));
          put.push({ m: new THREE.Matrix4().multiplyMatrices(q.m, m), l: m, cell, it: q.it }); any = true;
        }
      }
      if (any) this.count[q.id] = (this.count[q.id] ?? 0) + 1;
    }
    const n = Math.max(1, put.length), g = new THREE.PlaneGeometry(1, 1), at = new Float32Array(n * 4);
    put.forEach((p, i) => at.set([p.cell.u0, p.cell.v0, p.cell.u1, p.cell.v1], i * 4));
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('aGlow', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
    this.mesh = new THREE.InstancedMesh(g, paintMaterial(from.tex, true), n); this.mesh.name = 'paint on things'; this.mesh.count = put.length; this.mesh.visible = put.length > 0; this.mesh.frustumCulled = false; this.mesh.userData.noSun = true;
    put.forEach((p, i) => { this.mesh.setMatrixAt(i, p.m); if (p.it) { let l = this.of.get(p.it); if (!l) this.of.set(p.it, l = []); l.push({ i, m: p.l }); } });
    things.onMove = (it, m) => { const l = this.of.get(it); if (!l) return; for (const q of l) this.mesh.setMatrixAt(q.i, this.m.multiplyMatrices(m, q.m)); this.mesh.instanceMatrix.needsUpdate = true; };
  }
}
