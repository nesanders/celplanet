import { cast } from '../render/castshadow';
import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import type { AnimInput } from './anim';
import { CharacterModel, type Look } from './character';
import { blobShadowMaterial } from '../render/fx';
import { toon } from '../render/toon';
import { disposeTree, keepAlive } from '../render/dispose';
import { openGround } from '../world/props';
import { mulberry32 } from '../core/math';
import { pointInRing } from '../geo/geom';
import { SKINS, HAIRS, EYES, faceFor } from '../sim/gangs';
import { esc } from '../core/html';
import type { Mood, Speaker, VoiceName } from '../audio/babble';
import { voiced } from '../sim/chatter';
import { drawCamera } from '../ui/mapmarks';
import { CLUES, huntFrom, huntId, huntView, nameOf, type Hunt } from './hunts';

// Photo hunts. Here and there somebody with a camera stands about: skate up to them, hit TRICK, and
// they hand you a photo of a real spot in this square, with no name and no marker. It stays pinned
// to the screen while you look, and so can two more be. Stand about where one was taken, facing the same way, and the
// corners turn green: TRICK takes your own shot, which says what it was, pays, and goes in the album.
// Some of the photos are other players' (hunts.ts): `play` starts one, and `compose` is taking your own.

/** a thing worth a photo */
interface Subject { id: string; what: string; name: string; x: number; y: number; z: number; h: number; r: number; w: number; ring?: number[]; yaw?: number; /** the only way to look at it (a street) */ from?: [number, number] }
/** where a photo's taken from */
interface View { eye: THREE.Vector3; at: THREE.Vector3; fov: number; d: number }
interface Quest { s: Subject; v: View; pic: HTMLCanvasElement; hint: string; asked: boolean; /** another player's */ by?: Hunt; /** somebody who wants to be in it */ sit?: Sitting; /** what was said as it was handed over, and by whom */ line: string; from: Giver | null }
/** somebody standing for their picture: where, and who's to hear how it went (null: never taken) */
export interface Sitting { name: string; at: THREE.Vector3; done: (shot: HTMLCanvasElement | null, place: string) => void }
interface Giver { model: CharacterModel; shadow: THREE.Mesh; icon: THREE.Sprite; x: number; y: number; z: number; yaw: number; on: boolean; rest: number; near: boolean; anim: AnimInput; voice: VoiceName; who: number }

export interface PhotoDone { key: string; name: string; at: string }
export interface PhotoHooks {
  /** a picture from there, now */
  take(eye: THREE.Vector3, at: THREE.Vector3, fov: number, w: number, h: number): HTMLCanvasElement;
  /** what the map calls the part of town at (x, z), if anything */
  area(x: number, z: number): string;
  /** the prompt over the view ('' for none) */
  prompt(html: string): void;
  key(): string;
  onCard(open: boolean): void;
  /** whoever's giving it out has something to say */
  speak?(by: Speaker, mood: Mood): void;
  /** found: your own shot of it */
  found(name: string, shot: HTMLCanvasElement, hinted: boolean, by?: Hunt): void;
  /** the ones players have set in this square, as far as is known */
  others(): Hunt[];
  /** the one just taken: put it up for everyone, or send it to somebody */
  post(h: Hunt): void;
  send(h: Hunt): void;
  /** can it be posted at all (there's a cloud to post it to)? */
  readonly canPost: boolean;
  say(text: string): void;
}

const KEY = 'celplanet.photos', PW = 480, PH = 360;
/** one you're on, wherever it is: it's waiting in its own square */
interface Now { id: string; asked: boolean; by?: Hunt }
interface Kept { done: string[]; album: PhotoDone[]; now: Now[] }
/** photos to look for at once, in one square */
export const HUNTS = 3;
export function readPhotos(): Kept {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { done: Array.isArray(s.done) ? s.done : [], album: Array.isArray(s.album) ? s.album.filter((a: PhotoDone) => a && a.key && a.name) : [], now: (Array.isArray(s.now) ? s.now : [s.now]).filter((n: Now | null) => n && typeof n.id === 'string') };
  } catch { return { done: [], album: [], now: [] }; }
}
export function writePhotos(k: Kept) { try { localStorage.setItem(KEY, JSON.stringify({ ...k, done: k.done.slice(-400), now: k.now.slice(-60) })); } catch { /* private browsing */ } }

const REACH = 3.6;
const LINES = ['Took this round here somewhere. Bet you can’t find it.', 'I’ve forgotten where I was standing. You know these streets.', 'Same spot, same view. Can you get it again?', 'One of my favourites. No, I’m not telling you where.', 'Somebody asked me where this is. I said I’d find out.'];
const WORD: Record<string, string> = {
  statue: 'a statue', bust: 'a bust', sculpture: 'a sculpture', mural: 'a mural', obelisk: 'an obelisk', column: 'a column', cross: 'a cross', monument: 'a monument', carving: 'a carving', crane: 'a tower crane', water_tower: 'a water tower', chimney: 'a chimney',
  lighthouse: 'a lighthouse', cooling: 'a cooling tower', needle: 'the tower', tower: 'a lattice tower', mast: 'a mast', windmill: 'a windmill', falls: 'a waterfall', wheel: 'the big wheel', carousel: 'a carousel', drop: 'a drop tower', swings: 'the swings', ship: 'the pirate ship',
  pendulum: 'the pendulum', cups: 'the teacups', planes: 'the little planes', bumper: 'the bumper cars', street: 'a street corner', building: 'a building',
};
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

export class PhotoQuests implements Actor {
  readonly group = new THREE.Group();
  readonly givers: Giver[] = [];
  readonly subjects: Subject[] = [];
  /** the ones you're looking for, and which of them's on top */
  readonly quests: Quest[] = []; private at = 0;
  get quest(): Quest | null { return this.quests[this.at] ?? null; }
  get full() { return this.quests.length >= HUNTS; }
  /** lined up with one of them (that one's on top) */
  match = false;
  private rnd: () => number;
  private kept = readPhotos();
  private card: HTMLElement; private pin: HTMLElement; private frame: HTMLElement;
  private open = false; private sel = 0; private openT = 0; private prev = 0;
  private ses: Session | null = null;
  private resumes: Now[] = []; private resumeIn = 0;
  /** framing one for others to find; then the shot itself, in your hand */
  private framing = false;
  private mine: { q: Hunt; pic: HTMLCanvasElement } | null = null;
  private tick = 0;
  private flash = 0;

  constructor(private city: City, hud: HTMLElement, seed: number, private hooks: PhotoHooks) {
    this.group.name = 'photographers';
    this.rnd = mulberry32(seed);
    this.collect();
    const div = (cls: string) => { const e = document.createElement('div'); e.className = cls; hud.appendChild(e); return e; };
    this.frame = div('pqframe'); this.frame.innerHTML = '<i></i><i></i><i></i><i></i>';
    this.pin = div('pqpins');
    this.card = div('pqcard hidden');
    this.pin.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); const b = (e.target as HTMLElement).closest<HTMLElement>('[data-q]'); if (b) this.at = Number(b.dataset.q); this.show(); });
    this.card.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.card.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); if (b) { this.sel = Number(b.dataset.i); this.choose(); } });
    this.resumes = this.kept.now.filter((n) => (n.by ? huntView(city, n.by) : this.subjects.some((s) => s.id === n.id))).slice(-HUNTS);
  }

  dispose() { this.pin.remove(); this.card.remove(); this.frame.remove(); this.hooks.prompt(''); disposeTree(this.group); }

  /** you've already one of theirs */
  private busy(g: Giver) { return this.quests.some((q) => q.from === g); }
  /** the photographers there are to be asked */
  dots() { return this.full ? [] : this.givers.filter((g) => g.on && !this.busy(g)).map((g) => ({ x: g.x, z: g.z })); }

  // ---- what there is to photograph -----------------------------------------------------------

  private collect() {
    const { md, world, features, parks, falls, buildings } = this.city, lim = md.half - 40;
    const add = (what: string, name: string | undefined, x: number, y: number, z: number, h: number, r: number, w: number, more: Partial<Subject> = {}) => {
      if (Math.abs(x) > lim || Math.abs(z) > lim) return;
      this.subjects.push({ id: `${what}@${md.proj.lat(z).toFixed(4)},${md.proj.lon(x).toFixed(4)}`, what, name: name?.trim() || '', x, y, z, h, r, w, ...more });
    };
    for (const k of features.works) if (!/crane|mast|bust|carving/.test(k.what)) add(k.what, k.name, k.x, k.y, k.z, Math.max(2.5, k.h), Math.max(1.5, k.r), /statue|sculpture|mural/.test(k.what) ? (k.name ? 1.6 : 0.7) : 2.4, { yaw: k.yaw });
    for (const s of parks.rides?.sites ?? []) add(s.kind, s.name, s.x, world.terrainAt(s.x, s.z), s.z, /wheel|drop|pendulum/.test(s.kind) ? s.r * 2 : 6, s.r, 2.4);
    for (const f of falls.list) if (f.drop > 3) add('falls', f.name, f.x, f.low, f.z, f.drop, Math.min(25, f.len / 2), 3);
    // buildings with a name, the famous ones above all
    // (one mapped in several pieces is one building: the biggest piece)
    let named = 0;
    const best = new Map<string, number>();
    for (const i of buildings.infos) { const n = i.b.name?.trim(); if (n) best.set(n, Math.max(best.get(n) ?? 0, i.b.area)); }
    for (const i of buildings.infos) {
      const n = i.b.name?.trim(), big = !!i.b.landmark;
      if (!n || (!big && (i.b.area < 60 || i.b.area > 6000 || named > 80)) || i.b.area < best.get(n)!) continue;
      best.set(n, Infinity);
      if (!big) named++;
      add('building', n, i.cx, i.base, i.cz, i.top - i.base, Math.sqrt(i.b.area / Math.PI), big ? 3 : 1, { ring: i.b.outer });
    }
    // and streets: there's always a street
    const roads = md.roads.filter((r) => r.car && r.name && !r.bridge && r.pts.length >= 4);
    for (let k = 0; k < Math.min(40, roads.length); k++) {
      const r = roads[Math.floor(this.rnd() * roads.length)], i = Math.floor(this.rnd() * (r.pts.length / 2 - 1)) * 2, ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < 18) continue;
      const D = Math.min(30, L), ux = (bx - ax) / L, uz = (bz - az) / L, x = ax + ux * D, z = az + uz * D;
      add('street', r.name, x, world.terrainAt(x, z), z, 5, 5, 1, { from: [ax, az] });
    }
  }

  /** somewhere to stand with nothing between you and it */
  private viewOf(s: Subject): View | null {
    // (always the same view of the same thing: a hunt picked up again another day is the same photo)
    let h = 7; for (const ch of s.id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    const rnd = mulberry32(h);
    const { world, props, md } = this.city, tall = s.h * 0.62, fit = Math.max(tall / Math.tan(0.42), (s.r * 1.25) / Math.tan(0.52)), eye = new THREE.Vector3(), at = new THREE.Vector3(s.x, s.y + Math.max(1.4, s.h * 0.5), s.z);
    const clear = (x: number, z: number, y: number) => {
      _a.copy(eye); _b.set(x, y, z);
      const L = _a.distanceTo(_b), end = Math.max(0, L - (s.ring ? 0 : s.r * 0.8 + 0.6)), n = Math.min(40, Math.ceil(end / 2.5));
      for (let i = 1; i <= n; i++) {
        const t = ((i / n) * end) / L; _d.lerpVectors(_a, _b, t);
        if (s.ring && pointInRing(_d.x, _d.z, s.ring)) break;
        if (world.groundAt(_d.x, _d.z, _d.y) > _d.y + 0.2) return false;
      }
      return !props.leaves(_a, _d.lerpVectors(_a, _b, end / L));
    };
    const front = s.yaw !== undefined, a0 = front ? s.yaw! : rnd() * 6.283, tries: [number, number][] = [];
    if (s.from) tries.push(s.from);
    // (from the front, if it has one, or thereabouts; from any side otherwise. Far enough back for all of it, if there's room)
    else for (const k of s.ring ? [1.7, 1.4, 1.15, 0.95] : [1.15, 1.4, 0.95, 1.8]) for (let i = 0; i < 16; i++) {
      if (s.what === 'mural' && i > 5) break;
      const a = a0 + (front ? (i & 1 ? 1 : -1) * Math.ceil(i / 2) * 0.36 + (rnd() - 0.5) * 0.2 : (i / 16) * 6.283), D = Math.min(130, Math.max(s.r + 5, fit * k)); tries.push([s.x + Math.sin(a) * D, s.z + Math.cos(a) * D]);
    }
    for (const [x, z] of tries) {
      if (Math.abs(x) > md.half - 25 || Math.abs(z) > md.half - 25 || !openGround(world, x, z, 1)) continue;
      eye.set(x, world.terrainAt(x, z) + 1.75, z);
      if (!clear(s.x, s.z, s.y + s.h * 0.85) || !clear(s.x, s.z, s.y + Math.max(1, s.h * 0.4))) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      // (most of a building, not a slice of it between two others)
      if (s.ring) { const ox = ((s.z - z) / d) * s.r * 0.5, oz = (-(s.x - x) / d) * s.r * 0.5, y = s.y + s.h * 0.5; if (!clear(s.x + ox, s.z + oz, y) || !clear(s.x - ox, s.z - oz, y)) continue; }
      if (s.from) at.y = eye.y + 1.2;
      return { eye: eye.clone(), at, d, fov: s.from ? 58 : THREE.MathUtils.clamp((2 * Math.atan(Math.max(s.h * 0.72, s.r * (s.ring ? 1.15 : 0.95)) / Math.hypot(d, at.y - eye.y)) * 180) / Math.PI, 28, 74) };
    }
    return null;
  }

  private pick(x: number, z: number): [Subject, View, HTMLCanvasElement] | null {
    const done = new Set([...this.kept.done, ...this.quests.map((q) => q.s.id)]);
    let pool = this.subjects.filter((s) => !done.has(s.id) && Math.hypot(s.x - x, s.z - z) > 90);
    // (all of them found: round again)
    if (!pool.length) pool = this.subjects.filter((s) => Math.hypot(s.x - x, s.z - z) > 90 && !this.quests.some((q) => q.s.id === s.id));
    pool = pool.slice();
    for (let k = 0, shots = 0; k < 40 && shots < 5 && pool.length; k++) {
      // (first what sort of thing, then which one: a city of offices isn't all offices)
      const sort = weigh(SORTS.filter((q) => pool.some((s) => sortOf(s) === q[0])), (q) => q[1], this.rnd())[0], s0 = weigh(pool.filter((s) => sortOf(s) === sort), (s) => s.w, this.rnd()), i = pool.indexOf(s0);
      const [s] = pool.splice(i, 1), v = this.viewOf(s);
      if (!v) continue;
      shots++;
      const pic = this.hooks.take(v.eye, v.at, v.fov, PW, PH);
      if (interesting(pic)) return [s, v, pic];
    }
    return null;
  }

  /** other players' that can be found here and haven't been, nearest last */
  waiting(): Hunt[] {
    const done = new Set([...readPhotos().done, ...this.quests.map((q) => q.s.id)]);
    return this.hooks.others().filter((h) => !done.has(huntId(h)) && huntView(this.city, h));
  }
  /** set off after one of them (the first that makes a picture); false if there's none that does */
  play(list: Hunt[], far?: { x: number; z: number }, from: Giver | null = null): boolean {
    let shots = 0;
    for (const h of list) {
      // (already on it: that one, then)
      const had = this.quests.findIndex((q) => q.s.id === huntId(h)); if (had >= 0) { this.at = had; return true; }
      const v = huntView(this.city, h);
      if (!v || (far && Math.hypot(v.eye.x - far.x, v.eye.z - far.z) < 60)) continue;
      if (shots++ > 3) break;
      const pic = this.hooks.take(v.eye, v.at, v.fov, PW, PH);
      if (far && !interesting(pic)) continue;
      this.begin(this.asSubject(h, v), v, pic, false, h.who || h.id ? `A shot by ${nameOf(h.who)}.` : 'Somebody sent you this.', h, undefined, from);
      return true;
    }
    return false;
  }
  /** is there a hand free for one? */
  get idle() { return !this.full && !this.quests.some((q) => q.sit) && !this.open && !this.framing; }
  /** somebody wants their picture taken with something behind them: `pose` stands them there, if it can */
  portrait(x: number, z: number, name: string, line: string, pose: (v: View) => THREE.Vector3 | null, done: Sitting['done']): boolean {
    if (!this.idle) return false;
    for (let k = 0; k < 4; k++) {
      const got = this.pick(x, z); if (!got) return false;
      const [s, v] = got, at = pose(v); if (!at) continue;
      this.begin(s, v, this.hooks.take(v.eye, this.aim(at, v), 54, PW, PH), true, line, undefined, { name, at, done });
      return true;
    }
    return false;
  }
  /** at them, and up a little to what's behind */
  private aim(at: THREE.Vector3, v: View) { return new THREE.Vector3(at.x, at.y + 1.5 + Math.min(1.1, Math.max(0, v.at.y - at.y) * 0.06), at.z); }
  private asSubject(h: Hunt, v: View): Subject { return { id: huntId(h), what: 'hunt', name: '', x: v.at.x, y: v.at.y, z: v.at.z, h: 3, r: 2, w: 1 }; }

  /** frame a view for others to find */
  compose(on = true) {
    this.framing = on; this.mine = null; this.match = false;
    this.frame.classList.toggle('show', this.framing); this.frame.classList.toggle('mine', this.framing);
    if (!this.framing) this.hooks.prompt('');
  }
  get composing() { return this.framing; }

  // ---- the people ------------------------------------------------------------------------------

  /** how many there are: a couple in a town, four in a big city, nobody where there are no streets */
  populate(at: { x: number; z: number }, urban: number) {
    if (this.subjects.length < 2) return;
    const n = urban < 0.1 ? 1 : urban < 0.7 ? 2 : urban < 1.2 ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const g = this.make();
      if (this.put(g, at.x, at.z, i ? 180 : 35, i ? 760 : 130)) this.givers.push(g); else { this.group.remove(g.model.root, g.shadow, g.icon); disposeTree(g.model.root); }
    }
  }

  private make(): Giver {
    const r = this.rnd, any = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)], coat = any([0xd9a441, 0x4f7f6a, 0x9a4a3a, 0x3f5a8a]);
    const look: Look = {
      skin: any(SKINS), hair: any(HAIRS), jacket: coat, jacketAlt: 0x2a2440, pants: any([0x3a3f55, 0x5a4a3a]), skate: 0xfffbe8, wheel: 0x2a2440, hairStyle: any(['cap', 'beanie', 'bob', 'topknot'] as const), headphones: false, goggles: false,
      number: 36, eyes: any(EYES), brow: 0.1, mouth: 'smirk', build: 0.95 + r() * 0.1, onFoot: true, shirt: 0xfffbe8, dances: ['nod'], ...faceFor(r, 0xffd400, 0.05, 0.3),
    };
    const model = new CharacterModel(look);
    // the camera, on a strap round the neck
    const ink = toon(0x2a2438), g = new THREE.Group(), put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); g.add(q); };
    put(new THREE.BoxGeometry(0.27, 0.17, 0.09), ink, 0, 0, 0); put(new THREE.BoxGeometry(0.28, 0.05, 0.095), toon(0xc9d3e0), 0, 0.07, 0); put(new THREE.BoxGeometry(0.08, 0.05, 0.07), toon(0xc9d3e0), 0, 0.115, 0);
    put(new THREE.CylinderGeometry(0.065, 0.07, 0.1, 14).rotateX(Math.PI / 2), ink, 0, -0.01, 0.08); put(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 14).rotateX(Math.PI / 2), toon(0x8fd8ea), 0, -0.01, 0.133);
    for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.36, 0.012), toon(0xffd400)); b.position.set(s * 0.115, 0.22, -0.015); b.rotation.set(-0.12, 0, s * -0.1); g.add(b); }
    g.position.set(0, 0.16, 0.225); model.torso.add(g);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35).rotateX(-Math.PI / 2), blobShadowMaterial(0.5)); shadow.renderOrder = 1; cast.follow(shadow);
    const icon = new THREE.Sprite(iconMaterial()); icon.scale.setScalar(0.95);
    model.root.visible = shadow.visible = icon.visible = false;
    this.group.add(model.root, shadow, icon);
    return {
      model, shadow, icon, x: 0, y: 0, z: 0, yaw: 0, on: false, rest: 0, near: false, ...voiced(Math.floor(look.build! * 1e6), 'elder'),
      anim: { state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false, spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0 } as AnimInput,
    };
  }

  /** onto a pavement (or beside a path) between lo and hi metres from here, away from the others */
  private put(g: Giver, x: number, z: number, lo: number, hi: number) {
    const { md, world, roads } = this.city, l = md.roads.filter((r) => !r.bridge && r.pts.length >= 4 && r.cls !== 'steps');
    if (!l.length) return false;
    for (let k = 0; k < 500; k++) {
      const r = l[Math.floor(this.rnd() * l.length)], i = Math.floor(this.rnd() * (r.pts.length / 2 - 1)) * 2, t = this.rnd(), ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, L = Math.hypot(dx, dz) || 1, s = this.rnd() < 0.5 ? 1 : -1, off = r.width / 2 + (r.car ? 1.6 : 1);
      const nx = (dz / L) * s, nz = (-dx / L) * s, px = ax + dx * t + nx * off, pz = az + dz * t + nz * off, d = Math.hypot(px - x, pz - z);
      // (nowhere in range: anywhere will do, in the end)
      if (d < lo || (d > hi && k < 350) || Math.abs(px) > md.half - 30 || Math.abs(pz) > md.half - 30) continue;
      if (!openGround(world, px, pz, 0.9) || roads.clearance(px, pz) < 0.8 || world.roomAt(px, world.terrainAt(px, pz) + 0.5, pz, 2)) continue;
      if (this.givers.some((o) => o !== g && o.on && Math.hypot(o.x - px, o.z - pz) < 160)) continue;
      g.x = px; g.z = pz; g.y = world.terrainAt(px, pz); g.yaw = Math.atan2(-nx, -nz); g.on = true;
      g.model.root.position.set(px, g.y, pz); g.model.root.rotation.y = g.yaw;
      g.shadow.position.set(px, g.y + 0.03, pz); g.icon.position.set(px, g.y + 2.75, pz);
      return true;
    }
    return false;
  }

  // ---- every frame -----------------------------------------------------------------------------

  update(dt: number, ses: Session) {
    this.ses = ses;
    const P = ses.player, p = P.pos, f = ses.frame;
    if (this.flash > 0) { this.flash -= dt; if (this.flash <= 0) this.frame.classList.remove('flash'); }
    if (this.resumes.length && ses.time > 1.5 + this.resumeIn) { this.resumeIn += 0.5; this.resume(this.resumes.pop()!); }
    let by: Giver | null = null;
    for (const g of this.givers) {
      // they move on after they've had their photo back
      if (!g.on) { g.rest -= dt; if (g.rest <= 0 && !this.full) { g.rest = 20; this.put(g, p.x, p.z, 150, 600); } continue; }
      const d = Math.hypot(g.x - p.x, g.z - p.z), vis = d < 110, spare = !this.full && !this.busy(g);
      g.model.root.visible = g.shadow.visible = vis;
      g.icon.visible = spare && d < 160;
      if (g.icon.visible) g.icon.position.y = g.y + 2.75 + Math.sin(ses.time * 2.4 + g.x) * 0.08;
      if (!vis) { g.near = false; continue; }
      // turn to whoever's coming, and wave them over
      const want = d < 14 ? Math.atan2(p.x - g.x, p.z - g.z) : g.yaw, cur = g.model.root.rotation.y;
      g.model.root.rotation.y = cur + Math.atan2(Math.sin(want - cur), Math.cos(want - cur)) * Math.min(1, dt * 4);
      if (d < 12 && !g.near) { g.near = true; if (spare) { g.model.animator.trigger('wave', 1); this.hooks.speak?.(g, 'hey'); } } else if (d > 25) g.near = false;
      g.model.update(dt, g.anim);
      if (spare && d < REACH && Math.abs(p.y - g.y) < 1.6) by = g;
    }
    if (this.open) { this.counter(dt, ses); return; }
    const can = !!f && ses.canAct() && !ses.lock && P.grounded && P.state === 'skate';
    const hit = () => { P.ground.stop(); f!.pressed.trick = false; };
    if (this.framing) {
      this.hooks.prompt(`<kbd>${this.hooks.key()}</kbd>TAKE A PHOTO FOR OTHERS TO FIND`);
      if (can && f!.pressed.trick) { hit(); this.shoot(ses); }
      return;
    }
    if (this.quest) { this.look(dt, ses); if (this.match) { if (can && f!.pressed.trick) { hit(); this.snap(ses); } return; } }
    if (by && can) {
      this.hooks.prompt(`<kbd>${this.hooks.key()}</kbd>PHOTO HUNT`);
      if (f!.pressed.trick) { hit(); this.give(by, ses); }
    } else this.hooks.prompt('');
  }

  private give(g: Giver, ses: Session) {
    this.hooks.prompt('');
    // (what other players have left here, more often than not)
    if (this.rnd() < 0.65) {
      const l = this.waiting().sort(() => this.rnd() - 0.5);
      if (l.length && this.play(l, g, g)) { ses.audio?.fx('sfxPop', 0.3, 1.4); this.hooks.speak?.(g, 'tell'); this.show(); return; }
    }
    const got = this.pick(g.x, g.z);
    if (!got) { g.on = false; g.rest = 60; g.model.root.visible = g.shadow.visible = g.icon.visible = false; return; }
    const line = LINES[Math.floor(this.rnd() * LINES.length)];
    ses.audio?.fx('sfxPop', 0.3, 1.4);
    this.hooks.speak?.(g, 'tell');
    this.begin(got[0], got[1], got[2], false, line, undefined, undefined, g);
    this.show();
  }
  private begin(s: Subject, v: View, pic: HTMLCanvasElement, asked: boolean, line: string, by?: Hunt, sit?: Sitting, from: Giver | null = null) {
    // (no hand free, and it came in a link: the oldest goes back in your pocket till you're next here)
    if (this.full) this.end(this.quests.find((q) => !q.sit) ?? this.quests[0]);
    this.compose(false);
    const area = this.hooks.area(v.eye.x, v.eye.z), h = this.city.md.half / 3, ns = v.eye.z < -h ? 'north' : v.eye.z > h ? 'south' : '', ew = v.eye.x < -h ? 'west' : v.eye.x > h ? 'east' : '';
    this.at = this.quests.push({ s, v, pic, asked, by, sit, line, from, hint: sit ? 'They’re on the map. Stand back till you’ve both in view.' : (by?.clue ? `${CLUES[by.clue]} ` : '') + (area ? `Somewhere in ${area}.` : ns || ew ? `Somewhere in the ${ns}${ns && ew ? '-' : ''}${ew} of the map.` : 'Somewhere near the middle of the map.') }) - 1;
    this.match = false;
    if (!sit) this.note(s.id, { id: s.id, asked, ...(by ? { by } : {}) });
    this.pinUp();
  }
  /** what's kept of one: as it is now, or (null) no more */
  private note(id: string, n: Now | null) { this.kept = readPhotos(); this.kept.now = [...this.kept.now.filter((o) => o.id !== id), ...(n ? [n] : [])]; writePhotos(this.kept); }
  /** one you were on when you left */
  private resume(r: Now) {
    if (this.full || this.quests.some((q) => q.s.id === r.id)) return;
    const v0 = r.by && huntView(this.city, r.by), s = v0 ? this.asSubject(r.by!, v0) : this.subjects.find((q) => q.id === r.id)!, v = v0 ?? this.viewOf(s);
    if (v) this.begin(s, v, this.hooks.take(v.eye, v.at, v.fov, PW, PH), r.asked, r.by ? `A shot by ${nameOf(r.by.who)}.` : LINES[0], r.by);
  }

  /** is this the place? */
  private look(dt: number, ses: Session) {
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.12;
    const p = ses.player.pos, dir = ses.camera.cam.getWorldDirection(_d), look = Math.atan2(dir.x, dir.z), was = this.match, had = this.quest;
    const to = (x: number, z: number, a: number) => Math.abs(Math.atan2(Math.sin(Math.atan2(x, z) - a), Math.cos(Math.atan2(x, z) - a)));
    let hit = -1, best = Infinity;
    this.quests.forEach((q, i) => {
      const { v, sit } = q, held = was && q === had; let warm: boolean, on: boolean, off: number;
      if (sit) {
        // (them in front of you, and what they chose behind them)
        const dx = sit.at.x - p.x, dz = sit.at.z - p.z, d = off = Math.hypot(dx, dz);
        on = d > 2.2 && d < (held ? 15 : 13) && Math.abs(p.y - sit.at.y) < 4 && to(dx, dz, look) < (held ? 0.6 : 0.5) && to(v.at.x - p.x, v.at.z - p.z, Math.atan2(dx, dz)) < (held ? 0.62 : 0.52); warm = d < 30;
      } else {
        off = Math.hypot(p.x - v.eye.x, p.z - v.eye.z);
        // (facing it from where you are, not only along the line it was taken on)
        on = off < Math.max(9, v.d * 0.4) * (held ? 1.15 : 1) && to(v.at.x - p.x, v.at.z - p.z, look) < (held ? 0.55 : 0.45) && Math.abs(p.y - v.eye.y) < 12; warm = Math.hypot(p.x - v.at.x, p.z - v.at.z) < v.d * 1.4 + 12;
      }
      this.pin.children[i]?.classList.toggle('warm', warm);
      if (on && (held ? 0 : off) < best) { best = held ? 0 : off; hit = i; }
    });
    this.match = hit >= 0 && ses.canAct();
    if (this.match && this.at !== hit) { this.at = hit; this.top(); }
    if (this.match !== was) { this.frame.classList.toggle('show', this.match); if (this.match) ses.audio?.fx('blipHi', 0.3, 1.2); }
    this.hooks.prompt(this.match ? `<kbd>${this.hooks.key()}</kbd>TAKE THE SHOT` : '');
  }

  private snap(ses: Session) {
    const q = this.quest!, p = ses.player.pos, eye = new THREE.Vector3(p.x, p.y + 1.75, p.z), shot = q.sit ? this.hooks.take(eye, this.aim(q.sit.at, q.v), 54, PW, PH) : this.hooks.take(eye, q.v.at, q.v.fov, PW, PH);
    this.frame.classList.remove('show'); void this.frame.offsetWidth; this.frame.classList.add('flash'); this.flash = 0.6;
    ses.audio?.fx('tick', 0.6, 0.8); ses.audio?.fx('clank', 0.2, 2.2);
    if (q.sit) { const s = q.sit; q.sit = undefined; this.end(q); s.done(shot, q.s.name || (WORD[q.s.what] ?? '')); return; }
    this.note(q.s.id, null); this.kept.done.push(q.s.id); writePhotos(this.kept);
    this.end(q);
    this.hooks.found(q.by ? `${nameOf(q.by.who)}’s photo` : q.s.name || (WORD[q.s.what] ?? 'the place'), shot, q.asked, q.by);
  }
  /** a photo from your own eyes, the way you're looking */
  private shoot(ses: Session) {
    const p = ses.player.pos, eye = new THREE.Vector3(p.x, p.y + 1.75, p.z), dir = ses.camera.cam.getWorldDirection(new THREE.Vector3()), q = huntFrom(this.city, eye, dir, 58), v = huntView(this.city, q);
    const pic = v && this.hooks.take(v.eye, v.at, v.fov, PW, PH);
    ses.audio?.fx('tick', 0.6, 0.8); ses.audio?.fx('clank', 0.2, 2.2);
    if (!pic || !interesting(pic)) { this.hooks.say(v ? 'NOT MUCH IN THAT ONE' : 'NOT FROM HERE'); return; }
    this.compose(false);
    this.mine = { q: { ...q, n: Date.now() }, pic };
    this.show();
  }
  /** no longer on it: whoever gave it to you is off somewhere else */
  private end(q: Quest) {
    const i = this.quests.indexOf(q); if (i < 0) return;
    this.quests.splice(i, 1); if (this.at > i || this.at >= this.quests.length) this.at = Math.max(0, this.at - 1);
    this.match = false; this.hooks.prompt(''); this.frame.classList.remove('show'); this.pinUp();
    const g = q.from, sit = q.sit;
    if (g) { g.on = false; g.rest = 45; g.model.root.visible = g.shadow.visible = g.icon.visible = false; }
    sit?.done(null, '');
  }
  /** nobody's standing for theirs any more */
  endSitting() { const q = this.quests.find((o) => o.sit); if (q) this.end(q); }

  // ---- the photos, in your hand and pinned up ----------------------------------------------------

  private pinUp() {
    this.pin.replaceChildren(...this.quests.map((q, i) => {
      const e = document.createElement('div'), c = document.createElement('canvas'); e.className = 'pqpin'; e.dataset.q = String(i); c.width = 240; c.height = 180; c.getContext('2d')!.drawImage(q.pic, 0, 0, 240, 180);
      e.append(c, Object.assign(document.createElement('span'), { textContent: 'where?' })); return e;
    }));
    this.top();
  }
  /** whichever's on top of the others */
  private top() { const n = this.quests.length; [...this.pin.children].forEach((e, i) => { (e as HTMLElement).dataset.k = String((i - this.at + n) % n); }); }
  private get picks(): [string, () => void][] {
    if (this.mine) {
      const { q } = this.mine, then = (f: () => void) => () => { this.hide(); f(); };
      return [
        ...(this.hooks.canPost ? [['POST FOR EVERYONE', then(() => this.hooks.post(q))] as [string, () => void]] : []), ['SEND TO A FRIEND', then(() => this.hooks.send(q))],
        [`CLUE: ${CLUES[q.clue] ? esc(CLUES[q.clue]) : 'NONE'}`, () => { q.clue = (q.clue + 1) % CLUES.length; this.draw(); }], ['TAKE IT AGAIN', then(() => this.compose())], ['NEVER MIND', then(() => {})],
      ];
    }
    const q = this.quest!;
    return [['GOT IT', () => this.hide()], ...(q.asked ? [] : [['HINT', () => { q.asked = true; this.sel = 0; if (!q.sit) this.note(q.s.id, { id: q.s.id, asked: true, ...(q.by ? { by: q.by } : {}) }); this.draw(); }] as [string, () => void]]),
      ...(this.quests.length > 1 ? [['NEXT PHOTO', () => { this.at = (this.at + 1) % this.quests.length; this.sel = this.picks.findIndex(([t]) => t === 'NEXT PHOTO'); this.top(); this.draw(); }] as [string, () => void]] : []),
      ['GIVE UP', () => { this.hide(); this.note(q.s.id, null); this.end(q); }]];
  }
  /** hold it up for a proper look */
  show() {
    const ses = this.ses;
    if (!(this.quest || this.mine) || !ses || this.open || ses.atCounter) return;
    this.open = true; this.sel = 0; this.openT = 0; this.prev = ses.frame ? ses.frame.moveX || ses.frame.moveY : 0;
    ses.lock = ses.atCounter = true;
    this.hooks.prompt(''); this.frame.classList.remove('show'); this.match = false;
    this.card.classList.remove('hidden'); this.draw(); this.hooks.onCard(true);
  }
  hide() {
    if (!this.open) return;
    this.open = false; this.card.classList.add('hidden'); this.mine = null; this.card.textContent = '';
    if (this.ses) this.ses.lock = this.ses.atCounter = false;
    this.hooks.onCard(false);
  }
  get isOpen() { return this.open; }
  private choose() { if (this.quest || this.mine) this.picks[this.sel]?.[1](); }
  private draw() {
    const m = this.mine, q = m ? { pic: m.pic, asked: false, hint: '', line: '' } : this.quest!, n = this.quests.length;
    this.card.innerHTML = `<div class="pqpol"></div><div class="pqside"><b>${m ? 'YOUR PHOTO' : n > 1 ? `PHOTO ${this.at + 1} OF ${n}` : 'PHOTO HUNT'}</b><p>${m ? 'Can they find where you stood?' : esc(q.line || LINES[0])}</p><small>${m ? `Anyone who gets it can see where it was taken. Your name on it is made up: ${nameOf(m.q.who)}.` : 'Find the place, stand where it was taken, and take it again.'}</small>${q.asked ? `<em>${esc(q.hint)}</em>` : ''}
      <div class="pqbtns">${this.picks.map(([t], i) => `<button data-i="${i}" class="${i === this.sel ? 'sel' : ''}">${t}${t === 'HINT' ? '<i>-2 pts</i>' : ''}</button>`).join('')}</div></div>`;
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; c.getContext('2d')!.drawImage(q.pic, 0, 0);
    this.card.firstElementChild!.append(c, Object.assign(document.createElement('span'), { textContent: 'where?' }));
  }
  private counter(dt: number, ses: Session) {
    const P = ses.player, f = ses.frame;
    this.openT += dt;
    P.vel.x *= Math.exp(-dt * 8); P.vel.z *= Math.exp(-dt * 8);
    if (!f) return;
    const m = Math.abs(f.moveX) > Math.abs(f.listY) ? f.moveX : -f.listY, n = this.picks.length;
    if (Math.abs(m) > 0.6 && Math.abs(this.prev) <= 0.6) { this.sel = (this.sel + Math.sign(m) + n) % n; this.draw(); }
    this.prev = m;
    if (this.openT < 0.3) return;
    if (f.pressed.confirm || f.pressed.trick) this.choose(); else if (f.pressed.back) this.hide();
  }
}

const SORTS: [string, number][] = [['work', 5], ['landmark', 3], ['building', 3], ['street', 1.5]];
const sortOf = (s: Subject) => (s.what === 'street' ? 'street' : s.what !== 'building' ? 'work' : s.w > 1 ? 'landmark' : 'building');
function weigh<T>(l: T[], w: (t: T) => number, u: number): T {
  u *= l.reduce((t, q) => t + w(q), 0);
  for (const q of l) if ((u -= w(q)) <= 0) return q;
  return l[l.length - 1];
}

/** is there anything in it? (not a wall in your face, or bare sky) */
function interesting(pic: HTMLCanvasElement) {
  const c = document.createElement('canvas'); c.width = 32; c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(pic, 0, 0, 32, 24);
  const d = g.getImageData(0, 0, 32, 24).data, n = 32 * 24, bins = new Map<number, number>();
  let s = 0, q = 0;
  for (let i = 0; i < n; i++) {
    const [r, a, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], l = r * 0.3 + a * 0.59 + b * 0.11;
    s += l; q += l * l; const k = ((r >> 5) << 6) | ((a >> 5) << 3) | (b >> 5); bins.set(k, (bins.get(k) ?? 0) + 1);
  }
  return Math.sqrt(q / n - (s / n) ** 2) > 24 && bins.size > 14 && Math.max(...bins.values()) < n * 0.5;
}

let iconMat: THREE.SpriteMaterial | null = null;
function iconMaterial() {
  if (iconMat) return iconMat;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.lineWidth = 9; g.strokeStyle = '#14082b'; g.fillStyle = '#ffd400';
  g.beginPath(); g.arc(64, 56, 48, 0, 7); g.moveTo(50, 100); g.lineTo(64, 122); g.lineTo(78, 100); g.stroke(); g.fill();
  drawCamera(g, 64, 57, 2.6);
  const t = keepAlive(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace;
  iconMat = keepAlive(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  return iconMat;
}
