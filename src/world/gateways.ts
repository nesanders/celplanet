import * as THREE from 'three';
import type { MapData, Road } from '../geo/mapdata';
import type { Gate, World } from './collision';
import { segDist } from '../geo/geom';
import { mulberry32, clamp } from '../core/math';
import { INK_HEX } from '../render/style';
import type { Actor, Session } from '../game/session';

// The ways out. Here and there a street that carries on past the edge of the square goes into a tunnel
// through it. Skate on down that for a while and the next square mile is loaded, with you coming out of
// the other end of it on the same street; turn round any time before and you're back where you were.
// (The tunnel hangs out over the edge. It's a hole in the wall the world ends in: see World.groundAt.)

/** how long one is, metres, how high, and how far along it you've made up your mind */
const LONG = 58, HIGH = 5.8, GONE = 46;
/** how fast you go in one, at most: long enough to read the writing on the wall */
const EASY = 10.5;
/** each side its own paint */
const PAINT: Record<Gate['side'], number> = { NORTH: 0x2fd0ff, EAST: 0xffc400, SOUTH: 0xff3d9a, WEST: 0x7be04a };
const CLASS: Record<string, number> = { trunk: 3, primary: 6, secondary: 6, tertiary: 5, residential: 3, unclassified: 3, living_street: 3, pedestrian: 2, service: 0.5 };
/** as many as this to a side, and this far apart */
const SIDE = 3, GAP = 380;

/** where a street meets the edge: which side it is, and the way out of it */
function rim(x: number, z: number, half: number): { side: Gate['side']; nx: number; nz: number } | null {
  const e = half - 0.6, in_ = half - 34;
  if (Math.abs(x) > e && Math.abs(z) < in_) return x > 0 ? { side: 'EAST', nx: 1, nz: 0 } : { side: 'WEST', nx: -1, nz: 0 };
  if (Math.abs(z) > e && Math.abs(x) < in_) return z > 0 ? { side: 'SOUTH', nx: 0, nz: 1 } : { side: 'NORTH', nx: 0, nz: -1 };
  return null;
}

/** is the way up to it open, and level where they meet? how wide a one there's room for (0: none) */
function roomFor(md: MapData, w: World, x: number, z: number, nx: number, nz: number, want: number, least = 3.4): { hw: number; y: number } | null {
  const ux = -nz, uz = nx, at = (d: number, u: number): [number, number] => [x + nx * d + ux * u, z + nz * d + uz * u], y = w.terrainAt(...at(-0.4, 0));
  for (const r of md.railways) for (let i = 0; i + 3 < r.pts.length; i += 2) if (!r.tunnel && segDist(...at(-4, 0), r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3])[0] < want + 4) return null;
  for (let hw = want; hw >= least; hw -= 0.6) {
    let ok = true;
    for (let d = -15; d <= -0.4 && ok; d += 1.3) for (let u = -hw; u <= hw && ok; u += 0.9) {
      const [px, pz] = at(d, u), t = w.terrainAt(px, pz);
      if (Math.abs(w.groundAt(px, pz, t + 4) - t) > 0.3 || !isNaN(w.waterAt(px, pz)) || w.roomAt(px, t + 0.5, pz, 1) || (d > -2.2 && Math.abs(t - y) > 0.4)) ok = false;
    }
    if (ok) return { hw, y };
  }
  return null;
}

/** the ways out of this square. `enter`: where you're coming in from the one next door: there's one there if it can be helped */
export function gatesOf(md: MapData, world: World, enter?: { x: number; z: number } | null): Gate[] {
  const half = md.half, out: Gate[] = [], cands: { r: Road; x: number; z: number; e: NonNullable<ReturnType<typeof rim>>; s: number }[] = [];
  if (Math.abs(md.proj.lat0) > 83) return out;
  // (streets; and in a place without, whatever there is to walk along)
  const look = (any: boolean) => { for (const r of md.roads) {
    if (r.bridge || r.layer || r.airside || r.closed || (any ? r.cls === 'steps' : !(r.car || r.cls === 'pedestrian') || r.width < 3.4)) continue;
    const P = r.pts, n = P.length;
    for (const [x, z, bx, bz] of [[P[0], P[1], P[2], P[3]], [P[n - 2], P[n - 1], P[n - 4], P[n - 3]]]) {
      const e = rim(x, z, half); if (!e) continue;
      const l = Math.hypot(x - bx, z - bz) || 1, head = ((x - bx) * e.nx + (z - bz) * e.nz) / l;
      if (head < 0.5) continue;
      cands.push({ r, x, z, e, s: (CLASS[r.cls] ?? 1) + Math.min(14, r.width) * 0.22 + (r.name ? 2 : 0) + head * 2 });
    }
  } };
  look(false);
  const put = (x: number, z: number, e: NonNullable<ReturnType<typeof rim>>, wide: number, name: string, entry = false, least = 3.4) => {
    // (square on to the edge, right at it)
    x = e.nx ? e.nx * half : x; z = e.nz ? e.nz * half : z;
    const q = roomFor(md, world, x, z, e.nx, e.nz, clamp(wide / 2 + 1, 3.8, 6.4), least); if (!q) return false;
    out.push({ x, z, nx: e.nx, nz: e.nz, hw: q.hw, y: q.y, len: LONG, high: HIGH, side: e.side, name, entry }); return true;
  };
  if (enter) {
    const ex = clamp(enter.x, -half, half), ez = clamp(enter.z, -half, half), e = rim(Math.abs(ex) > Math.abs(ez) ? Math.sign(ex) * half : ex, Math.abs(ex) > Math.abs(ez) ? ez : Math.sign(ez) * half, half);
    if (e) {
      const near = cands.filter((c) => c.e.side === e.side).map((c) => ({ c, d: Math.hypot(c.x - ex, c.z - ez) })).filter((q) => q.d < 60).sort((a, b) => a.d - b.d);
      if (!near.some(({ c }) => put(c.x, c.z, e, c.r.width, c.r.name ?? '', true)))
        for (let k = 0; k <= 20 && !out.length; k++) { const s = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6; put(ex + (e.nz ? s : 0), ez + (e.nx ? s : 0), e, 8, '', true); }
    }
  }
  const choose = (least?: number) => {
    cands.sort((a, b) => b.s - a.s || a.x - b.x || a.z - b.z);
    for (const c of cands) {
      const mine = out.filter((g) => g.side === c.e.side);
      if (mine.length >= SIDE || mine.some((g) => Math.hypot(g.x - c.x, g.z - c.z) < GAP)) continue;
      put(c.x, c.z, c.e, c.r.width, c.r.name ?? '', false, least);
    }
  };
  choose();
  if (out.length < 2) { cands.length = 0; look(true); choose(2.2); }
  return out;
}

/** a faint glowing fence, so the edge of the world reads before you hit it; open where there's a way out */
export function edgeFence(world: World, gates: Gate[]): THREE.Group {
  const grp = new THREE.Group(), half = world.half, hf = world.terrain; grp.name = 'edge';
  const mat = new THREE.MeshBasicMaterial({ color: 0x9ef3ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, fog: true });
  for (const [ax, az, bx, bz] of [[-half, -half, half, -half], [half, -half, half, half], [half, half, -half, half], [-half, half, -half, -half]]) {
    const L = half * 2, ts = Array.from({ length: 81 }, (_, i) => i / 80), dx = (bx - ax) / L, dz = (bz - az) / L;
    const holes = gates.filter((g) => Math.abs((g.x - ax) * dz - (g.z - az) * dx) < 1 && g.nx * dz - g.nz * dx > 0.5).map((g) => { const t = ((g.x - ax) * dx + (g.z - az) * dz) / L, w = (g.hw + 1.1) / L; return [t - w, t + w]; });
    for (const h of holes) ts.push(...h); ts.sort((a, b) => a - b);
    const pos: number[] = [], idx: number[] = [];
    ts.forEach((t, i) => {
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t, top = Math.max(hf.at(x, z), world.waterAt(x, z) || -Infinity);
      pos.push(x, top, z, x, top + 3, z);
      const mid = i + 1 < ts.length ? (t + ts[i + 1]) / 2 : -1;
      if (mid > 0 && !holes.some(([a, b]) => mid > a && mid < b)) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 2; grp.add(m);
  }
  return grp;
}

/** the map you'd come out on: on its way, here, or why not */
export type Ahead = 'wait' | 'ready' | { no: string };
export interface GateHooks {
  /** start fetching what's next door (or say how that's going) */
  ahead(g: Gate): Ahead;
  /** not going after all */
  stay(): void;
  go(g: Gate): void;
  /** a word about the edge, for somebody pushing at it where there's no way out */
  hint(html: string): void;
  sfx(name: string, vol: number, rate: number): void;
}

export class Gateways implements Actor {
  readonly group = new THREE.Group();
  /** the one you've just come in by: it isn't a way out again till you've been out of it */
  came: Gate | null = null;
  private paint = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private box: HTMLElement; private bar: HTMLElement; private head: HTMLElement; private sub: HTMLElement;
  private on: Gate | null = null; private waited = 0; private gone = false; private push = 0; private quiet = 0; private step = 0;
  private meshes: THREE.Object3D[] = [];

  constructor(readonly gates: Gate[], hud: HTMLElement, seed: number, private hooks: GateHooks) {
    this.group.name = 'ways out';
    for (const g of gates) { const o = this.build(g, seed); this.meshes.push(o); this.group.add(o); }
    this.box = document.createElement('div'); this.box.className = 'gwbox hidden'; this.box.innerHTML = '<b></b><div class="gwbar"><i></i></div><small></small>'; hud.appendChild(this.box);
    [this.head, this.bar, this.sub] = ['b', 'i', 'small'].map((q) => this.box.querySelector<HTMLElement>(q)!);
  }
  dispose() { this.box.remove(); }
  setNight(k: number) { this.paint.color.setScalar(1 - 0.38 * k); }

  update(dt: number, s: Session) {
    const P = s.player, p = P.pos, v = P.vel, half = s.world.half, g = this.gates.find((q) => depth(q, p) > 0 && Math.abs(across(q, p)) < q.hw + 0.5) ?? null, d = g ? depth(g, p) : 0;
    this.gates.forEach((q, i) => { this.meshes[i].visible = Math.hypot(q.x - p.x, q.z - p.z) < 420; });
    if (this.came && this.came !== g) this.came = null;
    if (!g) { if (this.on) { this.on = null; this.box.classList.add('hidden'); this.hooks.stay(); } this.edge(dt, s); return; }
    const out = v.x * g.nx + v.z * g.nz, hs = Math.hypot(v.x, v.z);
    // (never flat out)
    if (hs > EASY && P.grounded) { const k = 1 - Math.min(1, dt * 5) * (1 - EASY / hs); v.x *= k; v.z *= k; }
    // just come in by it: nothing said, unless it's back down it again
    if (this.came && (d < 24 || out < 0.5)) return;
    this.came = null;
    if (this.gone) return;
    if (this.on !== g && d > 1.5) { this.on = g; this.waited = 0; this.step = 0; this.box.classList.remove('hidden'); this.box.style.setProperty('--gw', `#${PAINT[g.side].toString(16).padStart(6, '0')}`); this.hooks.sfx('blipHi', 0.3, 0.8); }
    if (this.on !== g) return;
    const k = clamp(d / GONE, 0, 1), a: Ahead = d > 10 ? this.hooks.ahead(g) : 'wait', no = typeof a === 'object' ? a.no : '';
    // a note higher for every quarter of the way
    const q = Math.floor(k * 4); if (q > this.step && out > 0 && !no) this.hooks.sfx('blipHi', 0.24, 0.8 + q * 0.14); this.step = q;
    this.box.classList.toggle('no', !!no);
    this.head.textContent = no ? 'NO WAY THROUGH' : k >= 1 ? 'NEARLY THERE' : `ON TO THE NEXT SQUARE: ${g.side}`;
    this.sub.textContent = no || (k >= 1 ? 'fetching the map · turn round to stay' : 'keep going to cross over · turn round to stay');
    this.bar.style.transform = `scaleX(${no ? 0 : k.toFixed(3)})`;
    if (k < 1) { this.waited = 0; return; }
    if (no) return;
    // the map's still coming: a moment for it, and then the loading screen can do the waiting
    this.waited += dt;
    if (a === 'ready' || this.waited > 5) { this.gone = true; this.box.classList.add('hidden'); this.hooks.go(g); }
    void half;
  }

  /** pushing at the edge where there's no way through: where there is one */
  private edge(dt: number, s: Session) {
    const P = s.player, p = P.pos, h = s.world.half, it = P.intent, ex = Math.abs(p.x) > h - 1.2 ? Math.sign(p.x) : 0, ez = Math.abs(p.z) > h - 1.2 ? Math.sign(p.z) : 0;
    this.quiet -= dt; this.push = it.moveX * ex + it.moveZ * ez > 0.5 ? this.push + dt : 0;
    if (this.push < 0.35 || this.quiet > 0 || !this.gates.length) return;
    this.quiet = 25;
    const g = this.gates.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b)), b = s.camera.basis(), dx = g.x - p.x, dz = g.z - p.z, r = dx * b.rx + dz * b.rz, f = dx * b.fx + dz * b.fz;
    const way = Math.abs(r) > Math.abs(f) ? (r > 0 ? 'to your right' : 'to your left') : f > 0 ? 'ahead' : 'behind you';
    this.hooks.hint(`<b>THE EDGE OF THE SQUARE</b> the nearest way out is ${g.name ? `${esc(g.name)}, ` : ''}${Math.round(Math.hypot(dx, dz) / 10) * 10} m ${way}`);
  }

  // ---- what it looks like ---------------------------------------------------------------------------

  private build(g: Gate, seed: number): THREE.Object3D {
    const pos: number[] = [], col: number[] = [], c = new THREE.Color(), ux = -g.nz, uz = g.nx, hw = g.hw, H = g.high, L = g.len, hue = PAINT[g.side], r = mulberry32((seed ^ Math.round(g.x * 7 + g.z * 13)) >>> 0);
    const V = (u: number, v: number, d: number) => { pos.push(g.x + ux * u + g.nx * d, g.y + v, g.z + uz * u + g.nz * d); col.push(c.r, c.g, c.b); };
    type P3 = [number, number, number];
    const quad = (hex: number, a: P3, b: P3, e: P3, f: P3, k = 1) => { c.setHex(hex).multiplyScalar(k); for (const q of [a, b, e, a, e, f]) V(...q); };
    const box = (hex: number, u0: number, u1: number, v0: number, v1: number, d0: number, d1: number) => {
      quad(hex, [u0, v0, d0], [u1, v0, d0], [u1, v1, d0], [u0, v1, d0]); quad(hex, [u0, v0, d1], [u1, v0, d1], [u1, v1, d1], [u0, v1, d1], 0.6);
      quad(hex, [u0, v0, d0], [u0, v0, d1], [u0, v1, d1], [u0, v1, d0], 0.72); quad(hex, [u1, v0, d0], [u1, v0, d1], [u1, v1, d1], [u1, v1, d0], 0.72);
      quad(hex, [u0, v1, d0], [u1, v1, d0], [u1, v1, d1], [u0, v1, d1], 1.1); quad(hex, [u0, v0, d0], [u1, v0, d0], [u1, v0, d1], [u0, v0, d1], 0.5);
    };
    // ---- the road through it, with arrows the way you're going
    quad(0x3b3566, [-hw, 0.02, -0.5], [hw, 0.02, -0.5], [hw, 0.02, L], [-hw, 0.02, L]);
    for (const s of [-1, 1]) quad(0xfffbe0, [s * (hw - 0.5), 0.035, 0], [s * (hw - 0.25), 0.035, 0], [s * (hw - 0.25), 0.035, L], [s * (hw - 0.5), 0.035, L]);
    for (let d = 4; d < L - 5; d += 6) for (const s of [-1, 1]) quad(hue, [0, 0.04, d + 1.7], [0, 0.04, d + 2.9], [s * 1.5, 0.04, d + 1.2], [s * 1.5, 0.04, d]);
    // ---- its sides: panels, and a slash of paint down each leaning the same way
    for (let i = 0, n = Math.ceil(L / 6.5); i < n; i++) for (const s of [-1, 1]) {
      const d0 = i * 6.5, d1 = Math.min(L, d0 + 6.5), k = s > 0 ? 1 : 0.82;
      quad(i % 2 ? 0x2c2160 : 0x3a2c7c, [s * hw, 0, d0], [s * hw, 0, d1], [s * hw, H, d1], [s * hw, H, d0], k);
      const e = s * (hw - 0.03), lean = 1.9, a = d0 + 1, b = Math.min(L - lean - 0.1, d0 + 2.6);
      if (b > a) { quad(INK_HEX, [e, 0.9, a - 0.14], [e, 0.9, b + 0.14], [e, H - 1.1, b + lean + 0.14], [e, H - 1.1, a + lean - 0.14]); quad(i % 3 === 2 ? 0xfffbe0 : hue, [e * 0.998, 1.05, a], [e * 0.998, 1.05, b], [e * 0.998, H - 1.25, b + lean], [e * 0.998, H - 1.25, a + lean], k); }
      quad(0x1c1446, [e * 0.997, 0, d0], [e * 0.997, 0, d1], [e * 0.997, 0.45, d1], [e * 0.997, 0.45, d0]);
    }
    // ---- overhead: dark, with lights
    quad(0x1a1240, [-hw, H, 0], [hw, H, 0], [hw, H, L], [-hw, H, L]);
    for (let d = 2.5; d < L - 3; d += 6.5) for (const s of [-1, 1]) quad(0xffe68a, [s * hw * 0.42 - 0.35, H - 0.03, d], [s * hw * 0.42 + 0.35, H - 0.03, d], [s * hw * 0.42 + 0.35, H - 0.03, d + 3.6], [s * hw * 0.42 - 0.35, H - 0.03, d + 3.6]);
    // ---- and at the end of it, somewhere else: a sky in flat bands, a sun, and a town nobody's been to yet
    const E = L - 0.05;
    for (const [hex, a, b] of [[0x1f9dff, 0.72, 1], [0x45c4ff, 0.46, 0.72], [0x9be9ff, 0, 0.46]] as const) quad(hex, [-hw, H * a, E], [hw, H * a, E], [hw, H * b, E], [-hw, H * b, E]);
    { const sx = (r() - 0.5) * hw, R = 0.8; c.setHex(0xfff6c8); for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.2832, b = ((i + 1) / 18) * 6.2832; V(sx, H * 0.7, E - 0.03); V(sx + Math.cos(a) * R, H * 0.7 + Math.sin(a) * R, E - 0.03); V(sx + Math.cos(b) * R, H * 0.7 + Math.sin(b) * R, E - 0.03); } }
    for (const [hex, lo, hi, back] of [[0x8f8cf5, 0.3, 0.62, 0.06], [0x5a48c8, 0.16, 0.44, 0.1]] as const) for (let u = -hw; u < hw - 0.05;) { const w = Math.min(hw - u, 0.5 + r() * 1.1), t = H * (lo + r() * (hi - lo)); quad(hex, [u, 0, E - back], [u + w, 0, E - back], [u + w, t, E - back], [u, t, E - back]); u += w; }
    quad(hue, [-hw, 0, E - 0.13], [hw, 0, E - 0.13], [hw, 0.5, E - 0.13], [-hw, 0.5, E - 0.13]);
    // ---- from outside: a box hung off the edge of the world
    for (const s of [-1, 1]) quad(0x54479c, [s * (hw + 0.5), -1, 0.9], [s * (hw + 0.5), -1, L + 0.4], [s * (hw + 0.5), H + 0.6, L + 0.4], [s * (hw + 0.5), H + 0.6, 0.9], s > 0 ? 1 : 0.8);
    quad(0x6a5cb8, [-hw - 0.5, H + 0.6, 0.9], [hw + 0.5, H + 0.6, 0.9], [hw + 0.5, H + 0.6, L + 0.4], [-hw - 0.5, H + 0.6, L + 0.4]); quad(0x2a2058, [-hw - 0.5, -1, 0], [hw + 0.5, -1, 0], [hw + 0.5, -1, L + 0.4], [-hw - 0.5, -1, L + 0.4]); quad(0x3a2f78, [-hw - 0.5, -1, L + 0.4], [hw + 0.5, -1, L + 0.4], [hw + 0.5, H + 0.6, L + 0.4], [-hw - 0.5, H + 0.6, L + 0.4]);
    // ---- the way in: two posts and a lintel in the side's own colour, striped at the foot
    for (const s of [-1, 1]) { const a = s * hw, b = s * (hw + 1.15); box(hue, Math.min(a, b), Math.max(a, b), 0, H + 1.1, 0.02, 1); for (let i = 0; i < 3; i++) quad(INK_HEX, [Math.min(a, b), 0.25 + i * 0.8, -0.01], [Math.max(a, b), 0.55 + i * 0.8, -0.01], [Math.max(a, b), 0.95 + i * 0.8, -0.01], [Math.min(a, b), 0.65 + i * 0.8, -0.01]); }
    box(hue, -hw, hw, H, H + 1.1, 0.02, 1);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeBoundingSphere();
    const o = new THREE.Group(); o.add(new THREE.Mesh(geo, this.paint));
    // ---- the sign
    const wide = hw * 2 + 1.3, tall = 2.1, cv = document.createElement('canvas'); cv.width = 768; cv.height = Math.round((768 * tall) / wide);
    const x = cv.getContext('2d')!, css = `#${hue.toString(16).padStart(6, '0')}`, h = cv.height, text = (g.name || `THE NEXT SQUARE`).toUpperCase();
    x.fillStyle = '#14082b'; x.fillRect(0, 0, 768, h); x.fillStyle = css; x.fillRect(12, 12, 744, h - 24); x.fillStyle = '#14082b'; x.fillRect(20, 20, 728, h - 40);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fffbe0';
    let size = h * 0.42; do { x.font = `${Math.round(size)}px Bungee, "Arial Black", sans-serif`; size *= 0.92; } while (x.measureText(text).width > 660 && size > 16);
    x.fillText(text, 384, h * 0.39); x.fillStyle = css; x.font = `${Math.round(h * 0.17)}px "Rubik Mono One", "Arial Black", sans-serif`; x.fillText(g.name ? `NEXT SQUARE ${g.side}` : g.side, 384, h * 0.74);
    for (const s of [-1, 1]) { const q = 384 + s * 318, e = h * 0.09; x.beginPath(); x.moveTo(q - e, h * 0.74 + e * 0.8); x.lineTo(q, h * 0.74 - e); x.lineTo(q + e, h * 0.74 + e * 0.8); x.closePath(); x.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), new THREE.MeshBasicMaterial({ map: t })); sign.position.set(g.x - g.nx * 0.06, g.y + H + 1.35, g.z - g.nz * 0.06); sign.rotation.y = Math.atan2(-g.nx, -g.nz); o.add(sign);
    o.userData.disposables = [t];
    return o;
  }
}

/** how far out past the edge something is, by this way out; and how far off its middle */
export const depth = (g: Gate, p: { x: number; z: number }) => (p.x - g.x) * g.nx + (p.z - g.z) * g.nz;
export const across = (g: Gate, p: { x: number; z: number }) => -(p.x - g.x) * g.nz + (p.z - g.z) * g.nx;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
