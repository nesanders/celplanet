import * as THREE from 'three';
import type { Say } from '../ui/voice';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import type { WallSeg } from '../world/collision';
import { mulberry32 } from '../core/math';
import { ringCentroid, pointInRing } from '../geo/geom';
import { openGround } from '../world/props';
import { toon } from '../render/toon';
import { PolySurface } from '../world/collision';
import { esc } from '../core/html';
import type { Mood, Speaker, VoiceName } from '../audio/babble';
import { voiced } from '../sim/chatter';
import { POWER_BY_ID, POWERS, type PowerId, type PowerTrade } from './powers';

// The square's power-up shops (power-up trade-ins, see powers.ts). Real shops off the map sell what
// fits them: a sports or bike shop the glider, super jump and air dash; a hardware shop ladders; an
// electronics shop MAG skates and the paint radar; an art supply shop the radar too; a garage or a
// petrol station HITCH. ROCKET JUMP is only sold from stalls on flat roofs you need a ladder or a
// super jump to reach. Wherever the map is short of a kind of shop, mod wagons park up and sell
// what's missing, so every power-up is sold in at least three places. Roll up to a shop's glowing
// door and stop to trade.

export type ShopKind = 'sports' | 'hardware' | 'electronics' | 'art' | 'garage' | 'roof' | 'van';

/** a shop's name cut to fit its sign, at a word break */
function shortName(n: string, max = 24) {
  if (n.length <= max) return n;
  const cut = n.slice(0, max + 1).replace(/[\s&,·-]+\S*$/, '').replace(/[\s&,·-]+$/, '');
  return cut.length >= 8 ? cut : n.slice(0, max);
}

interface KindDef { name: string; sells: PowerId[]; col: string; glyph: string; subs?: RegExp }
export const SHOP_KINDS: Record<ShopKind, KindDef> = {
  sports: { name: 'SKATE & SPORT', sells: ['glider', 'airdash', 'superjump'], col: '#ff2e88', glyph: 'S', subs: /^(sports|bicycle|outdoor|skate|shoes|surf|scuba_diving|ski|fishing)$/ },
  hardware: { name: 'HARDWARE', sells: ['ladders'], col: '#f2b632', glyph: 'H', subs: /^(hardware|doityourself|trade|houseware|garden_centre|paint|building_materials|tool_hire|furniture)$/ },
  electronics: { name: 'ELECTRONICS', sells: ['radar', 'mag'], col: '#5ff6ff', glyph: 'E', subs: /^(electronics|mobile_phone|computer|hifi|video_games|camera|radiotechnics|electrical|telecommunication|appliance)$/ },
  art: { name: 'ART SUPPLY', sells: ['radar'], col: '#c86bff', glyph: 'A', subs: /^(art|craft|stationery|frame|copyshop|games|model|hobby)$/ },
  garage: { name: 'GARAGE', sells: ['hitch'], col: '#ffd400', glyph: 'G', subs: /^(car_repair|car|car_parts|tyres|motorcycle|fuel|motorcycle_repair)$/ },
  roof: { name: 'ROOFTOP STALL', sells: ['rocket'], col: '#ff8a3d', glyph: 'R' },
  van: { name: 'MOD WAGON', sells: [], col: '#7dff5a', glyph: 'M' },
};
/** shops of one kind at most, and how far apart */
const PER_KIND = 4, SPACING = 140;
/** every power-up is sold in at least this many places */
export const MIN_SELLERS = 3;
/** how close to the door, and how slow, to open the counter */
const DOOR_R = 2.6, STOP_SPEED = 5.5;

export interface Shop {
  kind: ShopKind; name: string; sells: PowerId[];
  /** the door (where you stand), the way it faces */
  x: number; y: number; z: number; yaw: number;
  /** the shopkeeper's voice */
  voice: VoiceName; who: number;
  obj: THREE.Group; ring: THREE.Mesh; beam: THREE.Mesh;
}

/** a sign board's face: the kind's name on its colour */
function signTexture(k: KindDef) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#14082b'; g.fillRect(0, 0, 512, 128);
  g.fillStyle = k.col; g.fillRect(8, 8, 496, 112);
  g.fillStyle = '#14082b'; g.fillRect(16, 16, 96, 96);
  g.fillStyle = k.col; g.font = 'bold 76px Bungee, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(k.glyph, 64, 68);
  g.fillStyle = '#14082b';
  let size = 52;
  g.font = `bold ${size}px Bungee, "Arial Black", sans-serif`;
  while (g.measureText(k.name).width > 370 && size > 20) { size -= 2; g.font = `bold ${size}px Bungee, "Arial Black", sans-serif`; }
  g.fillText(k.name, 310, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Stores implements Actor {
  readonly group = new THREE.Group();
  shops: Shop[] = [];
  /** the counter open (the skater is held while it is) */
  open: Shop | null = null;
  private sel = 0;
  private time = 0;
  /** you have to step away from a door before it opens again */
  private away: Shop | null = null;
  private prevY = 0;
  private el: HTMLElement;
  private mats = new Map<ShopKind, { sign: THREE.MeshBasicMaterial; body: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }>();

  constructor(private city: City, private powers: PowerTrade, seed: number, hudRoot: HTMLElement, private say: Say,
    /** places a van mustn't cover: cans, walls to paint */
    private avoid: { x: number; z: number }[] = []) {
    this.group.name = 'shops';
    this.place(seed);
    for (const s of this.shops) this.build(s);
    this.el = document.createElement('div');
    this.el.className = 'shoppanel hidden';
    hudRoot.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.sclose')) { this.close(); return; }
      const row = t.closest<HTMLElement>('.srow');
      if (row && this.open) { this.sel = Number(row.dataset.i); this.trade(); }
    });
  }

  /** the counter went up or down (the mouse is let go for it) */
  onCounter: (open: boolean) => void = () => {};
  /** how long it's been up: the press that brought you here doesn't buy anything */
  private openT = 0;
  /** the controls, for the counter's footer (set for the device in use) */
  keys = 'ENTER / SPACE: TRADE · ESC: LEAVE';

  dispose() {
    this.el.remove();
    for (const m of this.mats.values()) { m.sign.map?.dispose(); m.sign.dispose(); m.body.dispose(); m.glow.dispose(); }
  }

  /** the shops selling a power-up, nearest first from (x, z) */
  selling(id: PowerId) { return this.shops.filter((s) => s.sells.includes(id)); }
  nearest(id: PowerId, x: number, z: number, at?: THREE.Vector3) {
    const px = at && at.lengthSq() > 0 ? at.x : x, pz = at && at.lengthSq() > 0 ? at.z : z;
    let best: Shop | null = null, bd = Infinity;
    for (const s of this.selling(id)) { const d = Math.hypot(s.x - px, s.z - pz); if (d < bd) { bd = d; best = s; } }
    return best ? { shop: best, d: bd } : null;
  }
  /** the kinds of shop that sell a power-up, for the pause menu */
  soldAt(id: PowerId) { return [...new Set(this.selling(id).map((s) => SHOP_KINDS[s.kind].name))]; }
  /** for the maps */
  dots() { return this.shops.map((s) => ({ x: s.x, z: s.z, col: SHOP_KINDS[s.kind].col, glyph: SHOP_KINDS[s.kind].glyph })); }

  // ---- where they are ----------------------------------------------------------

  private place(seed: number) {
    const { md, world, spawn } = this.city;
    const r = mulberry32(seed ^ 0x5409);
    const taken: Shop[] = [];
    const clearOf = (x: number, z: number, gap: number) => taken.every((s) => Math.hypot(s.x - x, s.z - z) > gap);
    const add = (kind: ShopKind, name: string, sells: PowerId[], x: number, y: number, z: number, yaw: number) => {
      const s: Shop = { kind, name, sells, x, y, z, yaw, obj: null!, ring: null!, beam: null!, ...voiced(Math.round(x * 31 + z * 17)) };
      taken.push(s);
      return s;
    };
    const lim = world.half - 15;
    // real shops: the door on the wall of the building it's in (or beside), facing the street
    const shuffled = md.pois.filter((p) => (p.kind === 'shop' || p.sub === 'fuel') && Math.abs(p.x) < lim && Math.abs(p.z) < lim)
      .map((p) => ({ p, k: r() })).sort((a, b) => a.k - b.k).map((o) => o.p);
    for (const kind of ['sports', 'hardware', 'electronics', 'art', 'garage'] as ShopKind[]) {
      const def = SHOP_KINDS[kind];
      let n = 0;
      for (const p of shuffled) {
        if (n >= PER_KIND) break;
        if (!def.subs!.test(p.sub ?? '')) continue;
        const door = this.doorFor(p.x, p.z);
        if (!door || !clearOf(door.x, door.z, kind === 'garage' ? SPACING * 0.7 : SPACING)) continue;
        if (Math.hypot(door.x - spawn.x, door.z - spawn.z) < 12) continue;
        add(kind, shortName((p.name ?? def.name).toUpperCase()), def.sells.slice(), door.x, door.y, door.z, door.yaw);
        n++;
      }
    }
    // rooftop stalls for the rocket: flat roofs a ladder (or a super jump) gets you onto
    let roofs = 0;
    const infos = this.city.buildings.infos.map((info) => ({ info, k: r() })).sort((a, b) => a.k - b.k);
    for (const { info } of infos) {
      if (roofs >= MIN_SELLERS) break;
      const h = info.top - info.base;
      if (info.pitched || h < 3.2 || h > 11 || info.b.area < 80 || info.b.minHeight > 1 || info.b.part) continue;
      const [cx, cz] = ringCentroid(info.b.outer);
      if (Math.abs(cx) > lim || Math.abs(cz) > lim || !pointInRing(cx, cz, info.b.outer)) continue;
      if (Math.abs(world.groundAt(cx, cz, info.top + 1) - info.top) > 0.3 || !clearOf(cx, cz, 220)) continue;
      // the stall and the spot in front of it on clear roof: no stair house, tank or edge in the way
      const yaw = r() * Math.PI * 2, fx = Math.sin(yaw), fz = Math.cos(yaw);
      let flat = true;
      for (const v of [-1.2, 0, 0.9, 2, 3]) for (const u of [-1.4, 0, 1.4]) if (Math.abs(world.groundAt(cx + fz * u + fx * v, cz - fx * u + fz * v) - info.top) > 0.3) flat = false;
      if (!flat) continue;
      add('roof', SHOP_KINDS.roof.name, ['rocket'], cx, info.top, cz, yaw);
      roofs++;
    }
    // mod wagons: whatever's sold in fewer than three places
    const short = () => POWERS.map((p) => ({ id: p.id, n: taken.filter((s) => s.sells.includes(p.id)).length })).filter((o) => o.n < MIN_SELLERS);
    for (let tries = 0, gap = 160; short().length && tries < 6000; tries++) {
      if (tries && tries % 800 === 0) gap *= 0.6;
      const x = (r() - 0.5) * lim * 2, z = (r() - 0.5) * lim * 2;
      // at the kerb of a street cars use; where there's hardly one, by any path, then anywhere open
      const car = tries < 2500, d = this.city.roads.clearance(x, z, car);
      if ((d < 1.3 || d > 4.5) && tries < 4500) continue;
      if (!clearOf(x, z, gap) || Math.hypot(x - spawn.x, z - spawn.z) < 14) continue;
      const yaw = this.offRoad(x, z, car);
      if (!this.vanFits(x, z, yaw)) continue;
      add('van', SHOP_KINDS.van.name, short().map((o) => o.id), x, world.terrainAt(x, z), z, yaw);
    }
    this.shops = taken;
  }

  /** the door of the building a shop is in: on the nearest wall, its outside, on open ground */
  private doorFor(px: number, pz: number): { x: number; y: number; z: number; yaw: number } | null {
    const world = this.city.world;
    let best: WallSeg | null = null, bd = 22, bAlong = 0;
    for (const w of world.wallGrid.query(px - 22, pz - 22, px + 22, pz + 22)) {
      if (w.name !== 'wall' || w.len < 2.4 || w.top - w.base < 2.6) continue;
      const along = Math.max(1.1, Math.min(w.len - 1.1, (px - w.ax) * w.dx + (pz - w.az) * w.dz));
      const qx = w.ax + w.dx * along, qz = w.az + w.dz * along;
      const d = Math.hypot(qx - px, qz - pz);
      if (d >= bd) continue;
      const ox = qx + w.nx * 1.2, oz = qz + w.nz * 1.2;
      if (!openGround(world, ox, oz, 0.8) || Math.abs(world.terrainAt(ox, oz) - w.base) > 1.2) continue;
      bd = d; best = w; bAlong = along;
    }
    if (best) {
      const w = best, qx = w.ax + w.dx * bAlong, qz = w.az + w.dz * bAlong;
      const x = qx + w.nx * 0.9, z = qz + w.nz * 0.9;
      return { x, y: world.terrainAt(x, z), z, yaw: Math.atan2(w.nx, w.nz) };
    }
    // no wall: a kiosk where it's mapped, if that's open ground
    if (openGround(world, px, pz, 1.2)) return { x: px, y: world.terrainAt(px, pz), z: pz, yaw: this.offRoad(px, pz) + Math.PI };
    return null;
  }

  /** the way straight off the nearest street: a van facing it is parked along the kerb, its hatch on the pavement side */
  private offRoad(x: number, z: number, car = false) {
    const n = this.city.roads.nearest(x, z, car);
    return n ? Math.atan2(-Math.sin(n.ang) * n.side, Math.cos(n.ang) * n.side) : 0;
  }

  /** room for a van and for the people at its hatch: open level ground, off the street, nothing in the way */
  private vanFits(x: number, z: number, yaw: number) {
    const { world, roads, kit } = this.city;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);   // out of the hatch
    let lo = Infinity, hi = -Infinity;
    for (const v of [-1.1, 0, 1.1, 2.4, 3.6]) for (let u = -2.7; u <= 3.3; u += 1) {
      if (v > 2 && Math.abs(u) > 1.4) continue;
      const px = x + fz * u + fx * v, pz = z - fx * u + fz * v;
      if (Math.abs(px) > world.half - 3 || Math.abs(pz) > world.half - 3 || !openGround(world, px, pz)) return false;
      if (v < 2 && roads.clearance(px, pz, true) < 0) return false;
      const t = world.terrainAt(px, pz);
      lo = Math.min(lo, t); hi = Math.max(hi, t);
    }
    if (hi - lo > 0.7) return false;
    if (this.avoid.some((o) => Math.hypot(o.x - x, o.z - z) < 4.5) || kit.pads.some((p) => Math.hypot(p.x - x, p.z - z) < 6)) return false;
    for (const l of world.railGrid.query(x - 4, z - 4, x + 4, z + 4)) {
      const k = Math.max(0, Math.min(l.len, (x - l.a.x) * l.dir.x + (z - l.a.z) * l.dir.z));
      if (Math.hypot(l.a.x + l.dir.x * k - x, l.a.z + l.dir.z * k - z) < 3.6 && l.a.y + l.dir.y * k < hi + 4) return false;
    }
    return true;
  }

  // ---- what they look like ------------------------------------------------------

  private matsFor(kind: ShopKind) {
    let m = this.mats.get(kind);
    if (!m) {
      const def = SHOP_KINDS[kind];
      m = {
        sign: new THREE.MeshBasicMaterial({ map: signTexture(def) }),
        body: new THREE.MeshBasicMaterial({ color: new THREE.Color(def.col).multiplyScalar(0.85) }),
        glow: new THREE.MeshBasicMaterial({ color: def.col, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
      };
      this.mats.set(kind, m);
    }
    return m;
  }

  private build(s: Shop) {
    const m = this.matsFor(s.kind);
    const o = new THREE.Group();
    o.position.set(s.x, s.y, s.z);
    o.rotation.y = s.yaw;
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); o.add(b); return b; };
    const dark = new THREE.MeshBasicMaterial({ color: 0x14082b });
    const sign = (w: number, y: number, z: number, both = true) => {
      const g = new THREE.PlaneGeometry(w, w / 4);
      const a = new THREE.Mesh(g, m.sign); a.position.set(0, y, z); o.add(a);
      if (both) { const b = new THREE.Mesh(g, m.sign); b.position.set(0, y, z - 0.02); b.rotation.y = Math.PI; o.add(b); }
    };
    if (s.kind === 'van') {
      // a box van parked along the kerb (its length along x, cab at +x), serving hatch open on
      // the pavement side (+z): shaded like the cars, with a stripe, wheels, lights and a menu board
      const def = SHOP_KINDS[s.kind];
      const paint = toon(def.col), white = toon(0xf6f2e8), tyre = toon(0x1c1828), chrome = toon(0xc9ccd6), glass = toon(0x2a3a5a, { rim: 0.6 });
      const tb = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => box(w, h, d, mat, x, y, z);
      // cargo box and cab
      tb(4.0, 2.15, 2.1, paint, -0.4, 1.62, 0);
      tb(1.5, 1.25, 2.0, paint, 2.3, 1.15, 0);
      tb(1.2, 0.5, 1.96, paint, 2.15, 1.98, 0);                                  // cab roof
      const ws = tb(0.08, 0.62, 1.8, glass, 2.86, 1.95, 0); ws.rotation.z = 0.35;   // windscreen
      for (const sz of [-1, 1]) tb(0.9, 0.5, 0.04, glass, 2.15, 1.95, sz * 1.0);    // cab side windows
      tb(4.04, 0.22, 2.14, white, -0.4, 1.1, 0);                                  // a stripe round the box
      tb(0.1, 0.35, 1.7, chrome, 3.06, 0.85, 0);                                  // grille
      for (const sz of [-0.72, 0.72]) tb(0.06, 0.16, 0.3, toon(0xfff6c0, { emissive: 0xfff2a0, emissiveIntensity: 0.8 }), 3.07, 1.05, sz); // headlights
      for (const sz of [-0.85, 0.85]) tb(0.06, 0.28, 0.18, toon(0xff3040, { emissive: 0xff2030, emissiveIntensity: 0.6 }), -2.42, 1.0, sz); // tail lights
      tb(0.18, 0.18, 2.2, tyre, 3.08, 0.55, 0);                                   // bumpers
      tb(0.18, 0.18, 2.2, tyre, -2.45, 0.55, 0);
      tb(5.4, 0.25, 1.9, tyre, 0.3, 0.52, 0);                                     // chassis
      // wheels, with hubcaps
      const wg = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14).rotateX(Math.PI / 2), hg = new THREE.CylinderGeometry(0.2, 0.2, 0.32, 10).rotateX(Math.PI / 2);
      for (const wx of [-1.6, 2.25]) for (const sz of [-1, 1]) {
        const w = new THREE.Mesh(wg, tyre); w.position.set(wx, 0.42, sz * 0.95); o.add(w);
        const h = new THREE.Mesh(hg, chrome); h.position.set(wx, 0.42, sz * 0.95); o.add(h);
      }
      // the serving hatch: a dark opening, a lit inside, a counter with stock on it, the flap propped up
      tb(2.6, 1.0, 0.06, dark, -0.5, 1.85, 1.04);
      tb(2.5, 0.06, 0.9, m.glow, -0.5, 2.3, 0.6);                                 // strip light inside
      tb(2.9, 0.08, 0.45, white, -0.5, 1.32, 1.25);                               // counter
      const stock = [0xff2e88, 0x22e4ff, 0xffd400, 0xb4ff3a, 0xff8a1a, 0xc86bff];
      for (let i = 0; i < 7; i++) tb(0.16, 0.26 + (i % 3) * 0.06, 0.16, toon(stock[i % stock.length]), -1.7 + i * 0.4, 1.5 + (i % 3) * 0.03, 1.2);
      const flap = tb(2.9, 0.07, 1.25, paint, -0.5, 2.62, 1.55); flap.rotation.x = -0.32;
      for (let i = 0; i < 5; i++) { const st = tb(0.56, 0.08, 0.2, i % 2 ? white : paint, -1.62 + i * 0.56, 2.38, 2.17); st.rotation.x = -0.32; } // scalloped edge
      for (const sx of [-1.85, 0.85]) tb(0.05, 1.3, 0.05, chrome, sx, 1.95, 2.05);  // props
      // a string of bulbs along the roof edge and a speaker on top
      for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), m.glow); b.position.set(-2.3 + i * 0.48, 2.72 - Math.abs(Math.sin(i * 1.1)) * 0.06, 1.08); o.add(b); }
      tb(0.5, 0.35, 0.5, tyre, 1.0, 2.88, 0);
      // a chalk menu board on the pavement
      const board = new THREE.Group(); board.position.set(1.9, 0, 2.2); board.rotation.y = -0.5; o.add(board);
      for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.04), dark); p.position.set(0, 0.45, sd * 0.14); p.rotation.x = sd * 0.16; board.add(p); }
      { const h = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.34), paint); h.position.set(0, 0.93, 0); board.add(h); }
      sign(3.2, 3.35, 0);
      // solid, like a parked car: the box, and the lower cab
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      const slab = (u0: number, u1: number, h: number) => this.city.world.add(new PolySurface(
        [[u0, -1.05], [u1, -1.05], [u1, 1.05], [u0, 1.05]].flatMap(([u, v]) => [s.x + fz * u + fx * v, s.z - fx * u + fz * v]), [], s.y + h, 'van'));
      slab(-2.45, 1.6, 2.7); slab(1.6, 3.1, 2.23);
      o.position.set(s.x, s.y, s.z);
      // the door is on the pavement side of the hatch
      s.x += Math.sin(s.yaw) * 2.4; s.z += Math.cos(s.yaw) * 2.4;
    } else if (s.kind === 'roof') {
      // a little stall on the roof: a counter and a striped awning on four poles
      box(2.4, 1.05, 0.8, m.body, 0, 0.52, -0.6);
      for (const [x, z] of [[-1.15, -0.95], [1.15, -0.95], [-1.15, 0.2], [1.15, 0.2]]) box(0.08, 2.3, 0.08, dark, x, 1.15, z);
      for (let i = 0; i < 5; i++) box(0.5, 0.06, 1.5, i % 2 ? dark : m.glow, -1.0 + i * 0.5, 2.32, -0.35);
      sign(2.4, 2.75, -0.35);
      s.x += Math.sin(s.yaw) * 0.9; s.z += Math.cos(s.yaw) * 0.9;
    } else {
      // a glowing doorway on the shop front, with its sign over it and a little awning
      box(1.9, 2.6, 0.12, dark, 0, 1.3, -0.95);
      box(0.14, 2.7, 0.18, m.glow, -1.0, 1.35, -0.9);
      box(0.14, 2.7, 0.18, m.glow, 1.0, 1.35, -0.9);
      box(2.14, 0.14, 0.18, m.glow, 0, 2.7, -0.9);
      box(2.4, 0.08, 1.1, m.body, 0, 2.95, -0.4).rotation.x = -0.18;
      sign(2.6, 3.55, -0.86, false);
    }
    // a pulsing ring where you stop, and a faint beam to find it by
    const ring = new THREE.Mesh(new THREE.RingGeometry(DOOR_R - 0.5, DOOR_R - 0.25, 36).rotateX(-Math.PI / 2), m.glow);
    ring.position.set(s.x, s.y + 0.06, s.z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 26, 10, 1, true).translate(0, 13, 0), m.glow);
    beam.position.set(s.x, s.y, s.z);
    s.obj = o; s.ring = ring; s.beam = beam;
    this.group.add(o, ring, beam);
  }

  // ---- every frame ---------------------------------------------------------------

  update(dt: number, ses: Session) {
    this.time += dt;
    const P = ses.player, f = ses.frame;
    for (const s of this.shops) {
      const d = Math.hypot(P.pos.x - s.x, P.pos.z - s.z);
      s.obj.visible = d < 320;
      s.beam.visible = d > 20 && d < 260;
      s.ring.visible = d < 120;
      s.ring.scale.setScalar(1 + Math.sin(this.time * 3 + s.x) * 0.06);
    }
    if (this.open) { this.counter(dt, ses); return; }
    // walking up to a door
    if (this.away && Math.hypot(P.pos.x - this.away.x, P.pos.z - this.away.z) > DOOR_R + 1.5) this.away = null;
    if (!ses.canAct() || ses.lock || !P.grounded || P.state !== 'skate' || this.powers.hitched) return;
    const hs = Math.hypot(P.vel.x, P.vel.z);
    for (const s of this.shops) {
      if (s === this.away) continue;
      if (Math.hypot(P.pos.x - s.x, P.pos.z - s.z) > DOOR_R || Math.abs(P.pos.y - s.y) > 1.4) continue;
      if (hs > STOP_SPEED) { if (Math.random() < dt * 0.6) this.say(s.name, SHOP_KINDS[s.kind].col, 'slow down to trade'); continue; }
      this.openAt(s, ses);
      break;
    }
    void f;
  }

  private openAt(s: Shop, ses: Session) {
    this.open = s; this.away = s; this.ses = ses; this.openT = 0;
    ses.lock = ses.atCounter = true;
    // turn to face the counter, so the camera sits out on the street rather than in the awning
    ses.player.facing = s.yaw + Math.PI; ses.player.vel.x = ses.player.vel.z = 0;
    ses.camera.yaw = ses.player.facing;
    // start on the first thing you could buy here, else the first not yet had
    const i = s.sells.findIndex((id) => this.powers.canAfford(POWER_BY_ID.get(id)!));
    this.sel = Math.max(0, i >= 0 ? i : s.sells.findIndex((id) => !this.powers.owned.has(id)));
    this.flashT = 0; this.html = ''; this.shown = -1;
    // (a stick still held from skating in doesn't move the selection)
    this.prevY = ses.frame?.moveY ?? 0;
    ses.audio?.fx('ding', 0.4, 1.1);
    this.draw();
    this.el.classList.remove('hidden');
    this.onCounter(true);
    this.onSpeak?.(s, 'hey');
  }

  close() {
    if (!this.open) return;
    this.open = null;
    this.el.classList.add('hidden');
    if (this.ses) this.ses.lock = this.ses.atCounter = false;
    this.onCounter(false);
  }
  private ses: Session | null = null;
  /** the shopkeeper has something to say */
  onSpeak: ((by: Speaker, mood: Mood) => void) | null = null;

  private counter(dt: number, ses: Session) {
    const P = ses.player, f = ses.frame, s = this.open!;
    // knocked away from it, or put somewhere else (BACK TO START)
    if (P.state === 'stun' || Math.hypot(P.pos.x - s.x, P.pos.z - s.z) > DOOR_R + 1.5 || Math.abs(P.pos.y - s.y) > 3) { this.close(); return; }
    this.openT += dt;
    P.vel.x *= Math.exp(-dt * 8); P.vel.z *= Math.exp(-dt * 8);
    if (!f) return;
    const n = s.sells.length;
    // the stick steps through the list (one step per push); back or a pull away leaves
    const y = f.moveY;
    if (y > 0.6 && this.prevY <= 0.6) this.sel = (this.sel - 1 + n) % n;
    if (y < -0.6 && this.prevY >= -0.6) this.sel = (this.sel + 1) % n;
    this.prevY = y;
    if (f.pressed.confirm && this.openT > 0.25) this.trade(ses);
    else if (f.pressed.back) { this.close(); return; }
    this.flashT -= dt;
    this.draw();
  }

  private trade(ses = this.ses) {
    const s = this.open;
    if (!s) return;
    const id = s.sells[this.sel], p = POWER_BY_ID.get(id)!;
    if (this.powers.owned.has(id)) { ses?.audio?.fx('blipLo', 0.25, 0.9); this.flash = 'YOU HAVE IT · PAUSE MENU TO SWITCH OFF'; this.onSpeak?.(s, 'hmm'); }
    else if (this.powers.buy(id)) { ses?.audio?.fx('ding', 0.5, 1.5); ses?.audio?.fx('rattle', 0.4, 1.2); this.flash = `${p.name} · TRADED IN`; this.onSpeak?.(s, 'thanks'); }
    else { ses?.audio?.fx('blipLo', 0.3, 0.8); this.flash = `${p.cost - this.powers.points} MORE PTS: GO TAG SOME WALLS`; this.onSpeak?.(s, 'grumble'); }
    this.flashT = 2.2;
    this.draw();
  }
  private flash = '';
  private flashT = 0;
  private html = '';
  /** the row last scrolled to */
  private shown = -1;

  private draw() {
    const s = this.open;
    if (!s) return;
    const def = SHOP_KINDS[s.kind], pw = this.powers;
    const rows = s.sells.map((id, i) => {
      const p = POWER_BY_ID.get(id)!, had = pw.owned.has(id), can = pw.points >= p.cost;
      const tag = had ? 'OWNED' : `${p.cost} PTS`;
      return `<div class="srow${i === this.sel ? ' sel' : ''}${had ? ' had' : can ? ' can' : ''}" data-i="${i}" style="--c:${p.color}"><span><b>${p.name}</b><small>${p.blurb}</small></span><em>${tag}</em></div>`;
    }).join('');
    const kindLine = s.name === def.name ? '' : `<small>${def.name}</small>`;
    const html = `<div class="shead" style="--c:${def.col}"><span>${esc(s.name)}${kindLine}</span><b class="sclose" role="button" aria-label="Leave">✕</b></div>
      <div class="spts">◆ ${pw.points} PTS</div><div class="slist">${rows}</div><div class="sfoot">${this.flashT > 0 ? this.flash : this.keys}</div>`;
    if (html === this.html) return;
    // (a long list scrolls: it stays where it was, unless the stick or keys moved on to another row)
    const at = this.el.querySelector('.slist')?.scrollTop ?? 0;
    this.html = html; this.el.innerHTML = html;
    const list = this.el.querySelector<HTMLElement>('.slist')!;
    list.scrollTop = this.shown < 0 ? 0 : at;
    if (this.shown !== this.sel) { this.shown = this.sel; list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }
  }
}
