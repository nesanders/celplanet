import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import type { Look } from './character';
import type { Graffiti, Wall } from './graffiti';
import type { PhotoQuests } from './photoquest';
import { Mates, WITH_YOU, still } from './mates';
import { CREWS, type Gang, type Gangs, type Rider } from '../sim/gangs';
import { makeName, makeWriters, sprayed, type Town, type Writer } from '../render/writers';
import { bake, box, type Part } from '../sim/meshes';
import { GRADIENT_3, toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { seedFor } from '../geo/seed';
import { esc } from '../core/html';
import { disposeTree } from '../render/dispose';
import type { Mood, Speaker, VoiceName } from '../audio/babble';
import type { Say } from '../ui/voice';

// Getting other skaters to ride with you. Everybody in the crews that cruise the square has a name, and
// will join you if you do something for them first: put their mark up somewhere hard to get to, fetch what
// they've lost, or take their picture with something worth having behind them. Up to three ride with you
// (mates.ts) and some walls want that many hands (graffiti.ts `gate`). In free skate they'll come along
// for the asking, and no wall needs them.

export type Favour = 'mark' | 'things' | 'photo';
/** a mark of theirs you've put up: where it is on Earth */
interface Mark { la: number; lo: number; dy: number; n: [number, number, number]; u: [number, number]; w: number; h: number; k: Wall['kind']; p?: boolean }
/** somebody who's joined: kept with the square (progress.ts) */
export interface Mate { id: string; name: string; crew: string; look: Look; voice: VoiceName; who: number; /** riding with you now */ on: boolean; /** where you met */ at: [number, number]; mark?: Mark; /** what you did for them, if anything */ did?: Favour }
/** a favour you're in the middle of */
export interface Owed { id: string; kind: Favour; /** how far you'd got, of how many; and which wall */ got?: number; of?: number; at?: [number, number] }

interface Thing { one: string; many: string; line: string; parts: () => Part[] }
const cyl = (a: number, b: number, h: number, n = 14) => new THREE.CylinderGeometry(a, b, h, n);
/** what each crew's forever losing */
const THINGS: Record<string, Thing> = {
  'NEON NOMADS': { one: 'TAPE', many: 'TAPES', line: 'Dropped my mixtapes mid-run. Months of work! Help me track them down.', parts: () => [{ g: box(0.62, 0.4, 0.12, 0, 0, 0), c: 0x22e4ff }, { g: box(0.48, 0.16, 0.13, 0, 0.05, 0), c: 0xfffbe0 }, ...[-0.12, 0.12].map((x) => ({ g: cyl(0.06, 0.06, 0.15, 10).rotateX(Math.PI / 2).translate(x, 0.05, 0), c: 0x14082b }))] },
  'SODA RIOT': { one: 'BOTTLE CAP', many: 'BOTTLE CAPS', line: 'My bottle caps went EVERYWHERE! Grab them before somebody else does!', parts: () => [{ g: cyl(0.27, 0.32, 0.12, 12).rotateX(Math.PI / 2), c: 0xff5ac8 }, { g: cyl(0.19, 0.19, 0.14, 12).rotateX(Math.PI / 2), c: 0xfff36a }] },
  'NIGHT BUS': { one: 'TICKET', many: 'TICKETS', line: 'Wind took my ticket stubs. Every ride I ever had. Help me out?', parts: () => [{ g: box(0.34, 0.6, 0.05, 0, 0, 0), c: 0x8c7bff }, { g: box(0.24, 0.1, 0.06, 0, 0.17, 0), c: 0xfffbe0 }, { g: box(0.24, 0.05, 0.06, 0, 0, 0), c: 0xfffbe0 }, { g: box(0.34, 0.03, 0.06, 0, -0.14, 0), c: 0x14082b }] },
  'MANGO SQUAD': { one: 'MANGO', many: 'MANGOES', line: 'Bag ripped at full speed. Mangoes all over town! Save them!', parts: () => [{ g: new THREE.SphereGeometry(0.28, 12, 9).scale(0.9, 1.15, 0.85), c: 0xffb21e }, { g: new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.1, 0.9).translate(0.1, 0.07, 0.06), c: 0xff6a3d }, { g: box(0.2, 0.04, 0.1, 0.1, 0.36, 0), c: 0x18c3a0 }] },
  'CONCRETE KITES': { one: 'KITE', many: 'KITES', line: 'Strings snapped. Kites down all over the block. Bring them home!', parts: () => [{ g: new THREE.OctahedronGeometry(0.38).scale(0.8, 1.1, 0.12), c: 0xb4ff3a }, ...[0, 1, 2].map((i) => ({ g: box(0.16, 0.08, 0.04, (i % 2 ? 1 : -1) * 0.05, -0.5 - i * 0.14, 0), c: [0xff2e88, 0x22e4ff, 0xffd400][i] }))] },
  'PAPER TIGERS': { one: 'PAPER CRANE', many: 'PAPER CRANES', line: 'My paper cranes blew away. I want every last one back. No creases!', parts: () => [{ g: new THREE.ConeGeometry(0.14, 0.5, 4).rotateX(Math.PI / 2), c: 0xff6a3d }, ...[-1, 1].map((e) => ({ g: new THREE.ConeGeometry(0.15, 0.46, 4).scale(1, 1, 0.25).rotateZ(-e * 1.1).translate(e * 0.22, 0.12, 0), c: 0xfffbe0 })), { g: new THREE.ConeGeometry(0.05, 0.3, 4).rotateX(0.5).translate(0, 0.2, 0.24), c: 0xff6a3d }] },
  'BUBBLEGUM BANDITS': { one: 'GUMBALL', many: 'GUMBALLS', line: 'Hit the gumball jackpot and dropped the lot! Help me scoop them up!', parts: () => [{ g: new THREE.SphereGeometry(0.28, 14, 10), c: 0xff3d8b }, { g: new THREE.SphereGeometry(0.07, 8, 6).translate(-0.12, 0.13, 0.2), c: 0xffffff }] },
  'STATIC HEADS': { one: 'BATTERY', many: 'BATTERIES', line: 'Radio’s dead. Batteries all over town. Get me back on the air!', parts: () => [{ g: cyl(0.16, 0.16, 0.5), c: 0x2a2440 }, { g: cyl(0.165, 0.165, 0.16).translate(0, 0.17, 0), c: 0xe8ff4a }, { g: cyl(0.06, 0.06, 0.08, 10).translate(0, 0.29, 0), c: 0xd4d8ea }] },
};
/** what they say: a wall they want marked, a photo they want, asking you along. Each crew has its own way of putting it */
const LINES: Record<string, Record<'mark' | 'photo' | 'free', string>> = {
  'NEON NOMADS': { mark: 'See that blank wall up top? Put our name in lights.', photo: 'We never stay put. Get a shot of me before we roll.', free: 'We’re always moving. Keep up and you’re in.' },
  'SODA RIOT': { mark: 'Shake it! Spray it! Hit that wall way up there!', photo: 'Quick, get my good side! They’re ALL good sides!', free: 'Let’s GO! Ride with us! Come on, come on!' },
  'NIGHT BUS': { mark: 'Put our mark way up there. Somewhere the last bus can see it.', photo: 'One photo before my stop. Make it count.', free: 'Got a spare seat. Hop on.' },
  'MANGO SQUAD': { mark: 'That wall needs some sunshine. Get our mark up there!', photo: 'The light’s perfect. Snap me before it goes!', free: 'You’ve got the juice. Roll with the Squad!' },
  'CONCRETE KITES': { mark: 'We only tag where the air gets thin. Think you can get up there?', photo: 'Big sky, big view, me in front. Take the shot!', free: 'You’ve got air. Fly with us.' },
  'PAPER TIGERS': { mark: 'Show this town our stripes. Highest wall you can reach.', photo: 'Get the pose. Get the view. Make me a legend.', free: 'Not bad. Ready to run with tigers?' },
  'BUBBLEGUM BANDITS': { mark: 'Stick our name up high, where it’ll never scrape off.', photo: 'Wanted poster time! Me in front, scenery behind.', free: 'We could use a getaway skater. You in?' },
  'STATIC HEADS': { mark: 'Signal’s best up high. Put our mark where everyone picks it up.', photo: 'I need a cover shot for the next tape. You’re shooting it.', free: 'Reading you loud and clear. Tune in and ride.' },
};
/** while you're on a job for them */
const BUSY = ['How’s that job going?', 'Clock’s ticking!', 'I’m counting on you!'];

export interface RecruitHooks {
  take(eye: THREE.Vector3, at: THREE.Vector3, fov: number, w: number, h: number): HTMLCanvasElement;
  prompt(html: string): void;
  key(what: 'trick' | 'spray'): string;
  onCard(open: boolean): void;
  say: Say;
  speak(by: Speaker, mood: Mood): void;
  /** into the album with it */
  keep(shot: HTMLCanvasElement, name: string): void;
  /** somebody's joined, left or been sent home; or a favour's begun or done */
  changed(): void;
  /** for the field guide: they've joined, just now or (`before`) some other time */
  met(m: Mate, before: boolean): void;
}

const REACH = 4.6, PW = 360, PH = 420, FETCH = [3, 4, 5];
const _v = new THREE.Vector3();

export class Recruits implements Actor {
  readonly group = new THREE.Group();
  readonly mates: Mates;
  /** everyone who's joined here */
  readonly crew: Mate[] = [];
  favour: { rider: Rider; gang: Gang; kind: Favour; wall?: Wall; cans?: Graffiti['cans']; got?: number; of?: number; at?: THREE.Vector3; /** for the map */ col: string } | null = null;
  private town: Town; private card: HTMLElement; private open = false; private talk: { r: Rider; g: Gang; kind: Favour | null; line: string; pic: HTMLCanvasElement } | null = null;
  private sel = 0; private openT = 0; private prev = 0; private ses: Session | null = null; private rnd: () => number; private tried: Favour[] = [];
  private owed: Owed | null; private goods: THREE.Mesh[] = []; private geo: THREE.BufferGeometry | null = null; private badge: THREE.Sprite; private board: THREE.Mesh | null = null; private fresh: { m: THREE.Mesh; t: number; w: Wall } | null = null;
  private time = 0; private note = ''; private poser: Rider | null = null;

  constructor(private city: City, private gangs: Gangs, private graffiti: Graffiti, private photos: PhotoQuests | null, hud: HTMLElement, private here: { lat: number; lon: number; seed: number }, readonly free: boolean, kept: { crew?: Mate[]; favour?: Owed | null } | null, /** what game mode has here, for free skate to leave as it was */ private aside: { crew?: Mate[]; favour?: Owed | null } | null, private hooks: RecruitHooks) {
    this.group.name = 'recruits'; this.rnd = mulberry32(here.seed ^ 0x3c91); this.mates = new Mates(city.world); this.group.add(this.mates.group);
    this.town = makeWriters(here.lat, here.lon, here.seed);
    // everybody has a name: the town's writers first (it's their crews that skate here), then whoever else
    const r = mulberry32(here.seed ^ 0x51d3), used = new Set(this.town.list.map((w) => w.name));
    for (const g of gangs.gangs) {
      const ours = this.town.list.filter((w) => w.crew.name === g.crew.name);
      g.riders.forEach((q, i) => { let n = ours[i]?.name; for (let k = 0; !n && k < 30; k++) { const t = makeName(r, this.town.loc); if (!used.has(t)) n = t; } q.name = n ?? `${ours[0]?.name ?? 'ZEFO'}`; used.add(q.name); q.id = `${(here.seed >>> 0).toString(36)}:${q.id}`; });
    }
    for (const m of kept?.crew ?? []) this.crew.push({ ...m });
    for (const m of this.crew) {
      // (they're with you now, not out with the others)
      const q = gangs.gangs.flatMap((g) => g.riders).find((o) => o.id === m.id); if (q) gangs.leave(q);
      m.on = m.on && this.mates.count < WITH_YOU;
      if (m.on) this.mates.add(this.rides(m), undefined, q); else if (q) this.scrap(q);
      if (m.mark) this.paintMark(m);
      hooks.met(m, true);
    }
    this.owed = free ? null : kept?.favour ?? null;
    this.card = document.createElement('div'); this.card.className = 'pqcard rccard hidden'; hud.appendChild(this.card);
    this.card.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.card.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); if (b) { this.sel = Number(b.dataset.i); this.choose(); } });
    this.badge = new THREE.Sprite(new THREE.SpriteMaterial({ alphaTest: 0.5, map: badge('#ffffff') })); this.badge.scale.setScalar(2.2); this.badge.visible = false; this.group.add(this.badge);
    graffiti.mates = () => this.mates.count;
    if (!free) graffiti.gate(this.most, city.spawn);
    gangs.maxVisible = 8 - this.mates.count;
  }
  private scrap(r: Rider) { r.model.root.removeFromParent(); r.shadow.removeFromParent(); disposeTree(r.model.root); disposeTree(r.shadow); }
  dispose() { this.card.remove(); this.hooks.prompt(''); }

  /** how many could ever be riding with you here: no wall asks for more */
  get most() { return Math.min(WITH_YOU, this.crew.length + this.gangs.count); }
  private rides(m: Mate) { return { id: m.id, name: m.name, look: m.look, col: CREWS.find((c) => c.name === m.crew)?.css ?? '#ffd400', voice: m.voice, who: m.who }; }
  /** to be kept. (What happens in free skate stays there) */
  save(): { crew?: Mate[]; favour?: Owed | null } {
    if (this.free) return { crew: this.aside?.crew, favour: this.aside?.favour };
    return this.pack();
  }
  /** all of it, free skate's too: for the same square built again */
  pack() { const f = this.favour; return { crew: this.crew.map((m) => ({ ...m })), favour: f ? { id: f.rider.id, kind: f.kind, ...(f.cans ? { got: f.got, of: f.of } : {}), ...(f.wall ? { at: [Math.round(f.wall.c.x), Math.round(f.wall.c.z)] as [number, number] } : {}) } : this.owed }; }
  /** whoever's standing for their picture: the traffic goes round them */
  get posing() { return this.poser; }

  // ---- for the maps and the menu -----------------------------------------------------------------

  /** close enough to put a mark up (for the SPRAY button) */
  atWall = false;
  /** where the favour's to be done */
  marks(): { x: number; z: number; col: string }[] {
    const f = this.favour; if (!f) return [];
    if (f.cans) return f.cans.map((c) => ({ x: c.pos.x, z: c.pos.z, col: f.col }));
    const p = f.wall?.stand ?? f.at; return p ? [{ x: p.x, z: p.z, col: f.col }] : [];
  }
  /** the nearest of them */
  goal(p: { x: number; z: number }) { return this.marks().reduce<{ x: number; z: number; col: string } | null>((a, b) => (!a || Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a), null); }
  /** what it is, in a line */
  get task(): string {
    const f = this.favour; if (!f) return '';
    return f.kind === 'mark' ? `SPRAY ${f.rider.name}’S MARK` : f.kind === 'photo' ? `SNAP ${f.rider.name}’S PHOTO` : `${f.got}/${f.of} ${THINGS[f.gang.crew.name].many} FOR ${f.rider.name}`;
  }
  /** along today, or not: what stopped it, if anything did */
  toggle(id: string): string {
    const m = this.crew.find((q) => q.id === id); if (!m) return '';
    if (m.on) { m.on = false; this.mates.remove(id); } else if (this.mates.count >= WITH_YOU) return `CREW FULL · REST SOMEONE FIRST`; else { m.on = true; this.mates.add(this.rides(m)); }
    this.gangs.maxVisible = 8 - this.mates.count; this.hooks.changed(); return '';
  }
  drop() { const f = this.favour; if (!f) return; if (f.kind === 'photo') this.photos?.endSitting(); else this.clear(); this.hooks.changed(); }

  // ---- joining -------------------------------------------------------------------------------------

  private join(r: Rider, g: Gang, mark?: Mark, did?: Favour) {
    const body = { model: r.model, shadow: r.shadow }, from = { x: r.x, y: r.y, z: r.z, yaw: r.yaw }, P = this.ses!.player.pos;
    this.gangs.leave(r); if (this.poser === r) this.poser = null;
    const m: Mate = { id: r.id, name: r.name, crew: g.crew.name, look: r.look, voice: r.voice, who: r.who, on: this.mates.count < WITH_YOU, at: [this.here.lat, this.here.lon], mark, did };
    this.crew.push(m); this.hooks.met(m, false);
    if (m.on) this.mates.add(this.rides(m), Math.hypot(from.x - P.x, from.z - P.z) < 22 && Math.abs(from.y - P.y) < 2.5 ? from : undefined, body);
    else this.scrap(r);
    this.gangs.maxVisible = 8 - this.mates.count;
    const n = this.mates.count; this.hooks.say(`${r.name} JOINED!`, g.crew.css, m.on ? (this.free ? '' : n < WITH_YOU ? `crew ${n}/${WITH_YOU} · bigger walls unlocked` : 'full crew · go take the crown') : 'crew full · swap in the pause menu', 'win');
    this.ses!.audio?.fx('ahh', 0.5, 1.15); this.hooks.speak({ ...r, x: P.x, y: P.y, z: P.z } as unknown as Speaker, 'cheer'); this.hooks.changed();
  }
  /** it's done: they're yours */
  private done(pts: number, mark?: Mark) { const f = this.favour!; this.clear(); this.ses!.styleTotal += pts; this.join(f.rider, f.gang, mark, f.kind); }
  /** nothing on the go: everything that was out for it's put away */
  private clear() {
    const f = this.favour; this.favour = null; this.owed = null; if (!f) return;
    for (const c of f.cans ?? []) c.away = 20;
    for (const m of this.goods) m.removeFromParent(); this.goods = []; this.geo?.dispose(); this.geo = null;
    this.badge.visible = false; if (this.board) { this.board.removeFromParent(); this.board.geometry.dispose(); this.board = null; }
  }

  // ---- favours -------------------------------------------------------------------------------------

  private can(kind: Favour, p: { x: number; z: number }): boolean {
    return kind === 'mark' ? !!this.wallFor(p) : kind === 'photo' ? !!this.photos?.idle && this.photos.subjects.length > 1 : this.thingsFor(p).length >= 3;
  }
  private wallFor(p: { x: number; z: number }, at?: [number, number]) {
    if (at) { const s = this.graffiti.spare.find((o) => Math.hypot(o.c.x - at[0], o.c.z - at[1]) < 2.5); if (s) return s; }
    const up = this.crew.flatMap((m) => (m.mark ? [this.spotOf(m.mark)] : []));
    const l = this.graffiti.spare.filter((s) => !up.some((o) => o.c.distanceTo(s.c) < 8)).sort((a, b) => Math.hypot(a.c.x - p.x, a.c.z - p.z) - Math.hypot(b.c.x - p.x, b.c.z - p.z));
    return l[Math.min(l.length - 1, Math.floor(this.rnd() * 3))];
  }
  /** they're where cans would be: those keep out of the way meanwhile */
  private thingsFor(p: { x: number; z: number }, n = FETCH[Math.floor(this.rnd() * FETCH.length)]) {
    const out: Graffiti['cans'] = [], l = this.graffiti.cans.filter((c) => c.away <= 0 && !c.room && c.where !== 'water').map((c) => ({ c, d: Math.hypot(c.pos.x - p.x, c.pos.z - p.z) })).filter((o) => o.d > 22 && o.d < 260).map((o) => ({ ...o, k: o.d * 0.006 + this.rnd() })).sort((a, b) => a.k - b.k);
    for (const pass of [1, 2]) for (const { c } of l) { if (out.length >= n) break; if (out.includes(c) || out.some((o) => o.pos.distanceTo(c.pos) < 24) || (pass === 1 && out.some((o) => o.where === c.where))) continue; out.push(c); }
    return out;
  }
  private offer(r: Rider): Favour | null {
    const all: Favour[] = ['mark', 'things', 'photo'], start = (r.who + this.crew.length) % 3, l = [0, 1, 2].map((i) => all[(start + i) % 3]);
    for (const list of [l.filter((k) => !this.tried.includes(k)), l]) { const k = list.find((q) => this.can(q, r)); if (k) { if (list === l) this.tried = []; this.tried.push(k); return k; } }
    return null;
  }
  /** `was`: picking up one you'd started before */
  private begin(r: Rider, g: Gang, kind: Favour, was?: Owed): boolean {
    const quiet = !!was;
    if (this.favour) this.drop();
    const col = g.crew.css; this.badge.material.color.set(col);
    if (kind === 'mark') {
      const wall = this.wallFor(r, was?.at); if (!wall) return false;
      this.favour = { rider: r, gang: g, kind, wall, col };
      // chalked out, on a board if it'd be over windows
      this.board = new THREE.Mesh(new THREE.BoxGeometry(wall.w * 1.14, wall.h * 1.18, 0.08), toon(0xe8dcc8, { bands: 3 })); this.graffiti.orient(this.board, wall, wall.kind === 'roof' ? -0.045 : -0.07); this.group.add(this.board);
    } else if (kind === 'things') {
      const got = Math.min(4, Math.max(0, was?.got ?? 0)), cans = was?.of ? this.thingsFor(r, Math.min(5, Math.max(1, was.of - got))) : this.thingsFor(r); if (cans.length < (was ? 1 : 3)) return false;
      this.favour = { rider: r, gang: g, kind, cans, got, of: cans.length + got, col };
      const geo = this.geo = bake(THINGS[g.crew.name].parts()).scale(1.5, 1.5, 1.5), mat = toon(0xffffff, { vertexColors: true, detail: false });
      for (const c of cans) { c.away = Infinity; const m = new THREE.Mesh(geo, mat); m.position.copy(c.pos); this.goods.push(m); this.group.add(m); }
    } else {
      const ok = this.photos?.portrait(r.x, r.z, r.name, this.line('photo', g), (v) => this.pose(r, v), (shot, place) => {
        const f = this.favour; if (!f || f.kind !== 'photo') return;
        if (!shot) { this.unpose(); this.clear(); this.hooks.changed(); return; }
        this.hooks.keep(shot, `${f.rider.name}${place ? ` and ${place}` : ''}`); this.done(2500);
      });
      if (!ok) { this.unpose(); return false; }
      this.favour = { rider: r, gang: g, kind, at: new THREE.Vector3(r.x, r.y, r.z), col };
      if (!quiet) this.photos!.show();
    }
    this.owed = null; if (!quiet) this.hooks.say(this.task, col, 'marked on your map', 'reply');
    this.hooks.changed(); return true;
  }
  private back: Gang | null = null;
  /** off they go to stand where they want to be taken, out in front of it */
  private pose(r: Rider, v: { eye: THREE.Vector3; at: THREE.Vector3 }): THREE.Vector3 | null {
    const w = this.city.world, a = Math.atan2(v.at.x - v.eye.x, v.at.z - v.eye.z);
    for (const [d, side] of [[4.6, 0.5], [4.6, -0.5], [6, 0], [3.6, 0]]) {
      const x = v.eye.x + Math.sin(a) * d + Math.cos(a) * side, z = v.eye.z + Math.cos(a) * d - Math.sin(a) * side, y = w.groundAt(x, z, v.eye.y - 1);
      if (Math.abs(y - (v.eye.y - 1.75)) > 0.8 || w.inWater(x, z, y) || [0, 1.6, 3.1, 4.7].some((b) => w.groundAt(x + Math.sin(b) * 0.6, z + Math.cos(b) * 0.6, y + 0.8) - y > 0.4)) continue;
      if (this.poser !== r) { this.back = this.gangs.leave(r); this.poser = r; }
      r.x = x; r.y = y; r.z = z; r.yaw = Math.atan2(v.eye.x - x, v.eye.z - z); r.anim = still();
      r.model.root.position.set(x, y, z); r.model.root.rotation.set(0, r.yaw, 0); r.model.root.visible = r.shadow.visible = true; r.shadow.position.set(x, y + 0.03, z); r.model.update(0.016, r.anim);
      return new THREE.Vector3(x, y, z);
    }
    return null;
  }
  private unpose() { const r = this.poser; this.poser = null; if (r && this.back) { r.model.root.visible = r.shadow.visible = false; this.gangs.rejoin(this.back, r); } this.back = null; }

  // ---- their marks -----------------------------------------------------------------------------------

  private writer(name: string, crew: string, at: [number, number]): [Town, Writer] {
    const same = Math.abs(at[0] - this.here.lat) + Math.abs(at[1] - this.here.lon) < 1e-6, town = same ? this.town : makeWriters(at[0], at[1], seedFor(at[0], at[1])), w = town.list.find((q) => q.name === name);
    if (w) return [town, w];
    const like = town.list.find((q) => q.crew.name === crew) ?? town.list[0]; return [town, { ...like, name, short: name, script: undefined }];
  }
  private art(name: string, crew: string, at: [number, number], s: Wall) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const [town, w] = this.writer(name, crew, at);
    sprayed(c.getContext('2d')!, town, w, 'throw', mulberry32(Math.round(s.c.x * 7) ^ 0x1f), 10, 8, 492, 240);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshToonMaterial({ map: t, gradientMap: GRADIENT_3, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.graffiti.orient(m, s, 0.03); this.group.add(m); return m;
  }
  private markOf(s: Wall): Mark {
    const { proj } = this.city.md, w = this.city.world;
    return { la: +proj.lat(s.c.z).toFixed(7), lo: +proj.lon(s.c.x).toFixed(7), dy: +(s.c.y - w.terrainAt(s.c.x + s.n.x * 0.6, s.c.z + s.n.z * 0.6)).toFixed(2), n: [+s.n.x.toFixed(3), +s.n.y.toFixed(3), +s.n.z.toFixed(3)], u: [+s.u.x.toFixed(3), +s.u.z.toFixed(3)], w: +s.w.toFixed(2), h: +s.h.toFixed(2), k: s.kind, p: true };
  }
  private spotOf(k: Mark): Wall {
    const { proj } = this.city.md, x = proj.x(k.lo), z = proj.z(k.la), n = new THREE.Vector3(...k.n), c = new THREE.Vector3(x, this.city.world.terrainAt(x + n.x * 0.6, z + n.z * 0.6) + k.dy, z);
    return { kind: k.k, c, n, u: new THREE.Vector3(k.u[0], 0, k.u[1]), w: k.w, h: k.h, stand: c };
  }
  private paintMark(m: Mate) {
    // (from another square, it may be where one of this one's walls is: yours come first)
    const s = this.spotOf(m.mark!), h = this.city.world.half; if (Math.abs(s.c.x) > h || Math.abs(s.c.z) > h || this.graffiti.yours(s)) return;
    const b = new THREE.Mesh(new THREE.BoxGeometry(s.w * 1.14, s.h * 1.18, 0.08), toon(0xe8dcc8, { bands: 3 })); this.graffiti.orient(b, s, s.kind === 'roof' ? -0.045 : -0.07);
    this.group.add(b); this.art(m.name, m.crew, m.at, s);
  }

  // ---- a word with them -----------------------------------------------------------------------------

  private line(k: 'mark' | 'photo' | 'free', g: Gang) { return LINES[g.crew.name][k]; }
  private portrait(r: Rider) {
    r.model.root.visible = true;
    const a = r.yaw + 0.5, back = this.mates.aside(_v.set(r.x, r.y + 1.2, r.z), 5), eye = new THREE.Vector3(r.x + Math.sin(a) * 2.9, r.y + 1.8, r.z + Math.cos(a) * 2.9), pic = this.hooks.take(eye, new THREE.Vector3(r.x, r.y + 1.5, r.z), 36, PW, PH);
    back(); return pic;
  }
  private meet(r: Rider, g: Gang) {
    const ses = this.ses!; g.hold = true; this.hooks.prompt('');
    const mine = this.favour?.rider === r, kind = mine ? this.favour!.kind : this.free ? null : this.offer(r);
    const line = mine ? BUSY[Math.floor(this.rnd() * BUSY.length)] : this.lineFor(kind, g);
    ses.audio?.fx('sfxPop', 0.3, 1.2); this.hooks.speak(r, 'tell');
    this.talk = { r, g, kind, line, pic: this.portrait(r) }; this.note = '';
    this.open = true; this.sel = 0; this.openT = 0; this.prev = ses.frame ? ses.frame.moveX || ses.frame.listY : 0; ses.lock = ses.atCounter = true;
    this.card.classList.remove('hidden'); this.draw(); this.hooks.onCard(true);
  }
  private lineFor(kind: Favour | null, g: Gang) { return kind === 'things' ? THINGS[g.crew.name].line : this.line(kind ?? 'free', g); }
  private get picks(): [string, () => void][] {
    const t = this.talk!, shut = (f?: () => void) => () => { this.hide(); f?.(); };
    if (this.favour?.rider === t.r) return [['STILL ON IT', shut()], ['ABANDON', shut(() => this.drop())]];
    const ask = () => { const k = this.offer(t.r); t.kind = k; t.line = k ? this.lineFor(k, t.g) : 'All good here. Catch you later!'; this.sel = 0; this.draw(); };
    const go: [string, () => void] = ['ON IT', shut(() => { if (!this.begin(t.r, t.g, t.kind!)) this.hooks.say('NOT HERE', t.g.crew.css, 'no good spot nearby', 'reply'); })];
    return [
      ...(this.free ? [['RIDE WITH ME', this.mates.count >= WITH_YOU ? () => { this.note = 'Crew full. Swap in the pause menu.'; this.draw(); } : shut(() => this.join(t.r, t.g))] as [string, () => void]] : []),
      ...(t.kind ? [go, ['ANYTHING ELSE?', ask] as [string, () => void]] : this.free ? [['GOT A JOB?', ask] as [string, () => void]] : []),
      ['NOT NOW', shut()],
    ];
  }
  private hide() {
    if (!this.open) return;
    this.open = false; this.card.classList.add('hidden'); this.card.textContent = ''; if (this.talk) this.talk.g.hold = false; this.talk = null;
    if (this.ses) this.ses.lock = this.ses.atCounter = false; this.hooks.onCard(false);
  }
  get isOpen() { return this.open; }
  private choose() { const p = this.picks; p[Math.min(this.sel, p.length - 1)]?.[1](); }
  private draw() {
    const t = this.talk!, f = this.favour, what = !t.kind ? '' : t.kind === 'mark' ? 'Spray their mark on a hard-to-reach wall.' : t.kind === 'photo' ? 'Take their photo with the view behind them.' : `Find their ${THINGS[t.g.crew.name].many.toLowerCase()}.`;
    this.card.innerHTML = `<div class="pqpol"></div><div class="pqside"><b style="color:${t.g.crew.css}">${esc(t.r.name)}</b><small>${esc(t.g.crew.name)}</small><p>“${esc(t.line)}”</p>${what ? `<small>${what}${this.free || f?.rider === t.r ? '' : ' Reward: they join your crew.'}</small>` : ''}${this.note ? `<em>${esc(this.note)}</em>` : ''}${f && f.rider !== t.r && t.kind ? `<em>Replaces ${esc(f.rider.name)}’s favor.</em>` : ''}
      <div class="pqbtns">${this.picks.map(([n], i) => `<button data-i="${i}" class="${i === this.sel ? 'sel' : ''}">${n}</button>`).join('')}</div></div>`;
    this.card.firstElementChild!.append(t.pic, Object.assign(document.createElement('span'), { textContent: t.g.crew.motto }));
  }
  private counter(dt: number, ses: Session) {
    const P = ses.player, f = ses.frame; this.openT += dt; P.vel.x *= Math.exp(-dt * 8); P.vel.z *= Math.exp(-dt * 8);
    if (!f) return;
    const m = Math.abs(f.moveX) > Math.abs(f.listY) ? f.moveX : -f.listY, n = this.picks.length;
    if (Math.abs(m) > 0.6 && Math.abs(this.prev) <= 0.6) { this.sel = (this.sel + Math.sign(m) + n) % n; this.draw(); }
    this.prev = m; if (this.openT < 0.3) return;
    if (f.pressed.confirm || f.pressed.trick) this.choose(); else if (f.pressed.back) this.hide();
  }

  // ---- every frame ----------------------------------------------------------------------------------

  update(dt: number, ses: Session) {
    this.ses = ses; this.time += dt;
    const P = ses.player, p = P.pos, f = ses.frame, job = this.graffiti.wall, beat = this.graffiti.rhythm;
    this.mates.update(dt, ses, job && job.crew ? { s: job, on: !!beat && !beat.end && !beat.soon && beat.stage !== 'shake', over: !!beat?.end } : null);
    if (this.fresh) { const q = this.fresh; q.t += dt; const k = Math.min(1, q.t / 0.7); q.m.scale.x = Math.max(0.01, k); q.m.position.copy(q.w.c).addScaledVector(q.w.n, 0.05).addScaledVector(q.w.u, (-q.w.w * (1 - k)) / 2); if (k >= 1) this.fresh = null; }
    // the one you were in the middle of last time
    if (this.owed && ses.time > 2.5 && !this.open && !ses.lock) { const o = this.owed; this.owed = null; for (const g of this.gangs.gangs) { const r = g.riders.find((q) => q.id === o.id); if (r) { this.begin(r, g, o.kind, o); break; } } }
    if (this.open) { this.counter(dt, ses); return; }
    const can = !!f && ses.canAct() && !ses.lock && P.grounded && P.state === 'skate', F = this.favour;
    if (this.poser) { const r = this.poser; r.model.update(dt, r.anim); const d = Math.hypot(r.x - p.x, r.z - p.z); r.model.root.visible = r.shadow.visible = d < 120; if (d < 16) r.yaw += Math.atan2(Math.sin(Math.atan2(p.x - r.x, p.z - r.z) - r.yaw), Math.cos(Math.atan2(p.x - r.x, p.z - r.z) - r.yaw)) * Math.min(1, dt * 4); r.model.root.rotation.y = r.yaw; }
    let asked = ''; this.atWall = false;
    if (F?.wall) {
      const s = F.wall, q = s.stand, d = Math.hypot(p.x - q.x, p.z - q.z);
      this.badge.position.copy(s.c).addScaledVector(s.n, s.kind === 'roof' ? 2.6 : 0.5).y += (s.kind === 'roof' ? 0 : s.h / 2 + 1.5) + Math.sin(this.time * 2.4) * 0.12; this.badge.visible = d > 7 && d < 260;
      if (d < (s.kind === 'roof' ? 4.6 : 4) && p.y > q.y - 1.5 && p.y < s.c.y + s.h + 1 && !this.graffiti.painting) {
        this.atWall = true; asked = `<kbd>${this.hooks.key('spray')}</kbd>${esc(F.rider.name)}’S MARK`;
        if (f?.pressed.spray && ses.canAct()) { f.pressed.spray = false; this.spray(ses, s); return; }
      }
    } else if (F?.cans) {
      F.cans.slice().forEach((c) => {
        const i = F.cans!.indexOf(c), m = this.goods[i]; m.rotation.y = this.time * 1.8 + i; m.position.y = c.pos.y + Math.sin(this.time * 2.4 + i) * 0.1; m.visible = Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 180;
        if ((p.x - c.pos.x) ** 2 + (p.z - c.pos.z) ** 2 > 2.9 || Math.abs(p.y + 0.9 - c.pos.y) > 1.7) return;
        F.cans!.splice(i, 1); this.goods.splice(i, 1); m.removeFromParent(); c.away = 30; F.got!++;
        ses.audio?.fx('blipHi', 0.45, 1 + F.got! * 0.14); ses.audio?.fx('sfxPop', 0.4, 1.3); ses.puffs.ring(c.pos, 8, 1.8, 0.45, 0.4);
        const t = THINGS[F.gang.crew.name]; ses.styleEvent(`${t.one} ${F.got}/${F.of}`, 0);
        if (!F.cans!.length) { this.done(2000); return; }
      });
      if (!this.favour) return;
      const n = F.cans.reduce<Graffiti['cans'][number] | null>((a, c) => (!a || c.pos.distanceToSquared(p) < a.pos.distanceToSquared(p) ? c : a), null);
      if (n) { this.badge.position.copy(n.pos); this.badge.position.y += 1.5; this.badge.visible = n.pos.distanceTo(p) < 220 && n.pos.distanceTo(p) > 6; }
    } else if (F?.at) { this.badge.position.copy(F.at); this.badge.position.y += 2.9 + Math.sin(this.time * 2.4) * 0.08; { const d = this.badge.position.distanceTo(p); this.badge.visible = d > 9 && d < 260; } }
    // somebody from a crew, alongside
    let by: Rider | null = null, of: Gang | null = null, bd = REACH;
    for (const g of this.gangs.gangs) {
      let near = Infinity;
      for (const r of g.riders) { const d = Math.hypot(r.x - p.x, r.z - p.z); if (Math.abs(r.y - p.y) > 1.8) continue; near = Math.min(near, d); if (d < bd && r.hop < 0) { bd = d; by = r; of = g; } }
      g.ease = near < 11;
    }
    if (by && can && !asked && !this.photos?.match && !this.photos?.composing) {
      asked = `<kbd>${this.hooks.key('trick')}</kbd>TALK TO ${esc(by.name)}`;
      if (f!.pressed.trick) { P.ground.stop(); f!.pressed.trick = false; this.meet(by, of!); return; }
    }
    this.hooks.prompt(asked);
  }
  private spray(ses: Session, s: Wall) {
    const F = this.favour!, mark = this.markOf(s), m = this.art(F.rider.name, F.gang.crew.name, [this.here.lat, this.here.lon], s); m.scale.x = 0.01; this.fresh = { m, t: 0, w: s };
    this.board = null; // (it stays up)
    this.hooks.prompt(''); this.graffiti.hiss(ses, 0.6, 0.6); ses.audio?.fx('rattle', 0.6, 1); ses.particles.burst(_v.copy(s.c).addScaledVector(s.n, 0.3), 18, [new THREE.Color(F.col), new THREE.Color(0xffffff)], 2.6, 0.7, 6);
    ses.player.addTrick(ses, `${F.rider.name}’S MARK`, 600); this.done(1500, mark);
  }
}

/** the marker over where a favour's to be done: a speech bubble in the crew's colour */
function badge(col: string) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.lineJoin = 'round'; g.strokeStyle = '#14082b'; g.lineWidth = 9; g.fillStyle = col;
  g.beginPath(); g.roundRect(18, 14, 92, 70, 20); g.stroke(); g.fill(); g.beginPath(); g.moveTo(46, 78); g.lineTo(64, 114); g.lineTo(82, 78); g.closePath(); g.stroke(); g.fill(); g.fillRect(44, 66, 40, 16);
  g.fillStyle = '#14082b'; g.beginPath(); g.moveTo(64, 72); g.bezierCurveTo(30, 48, 42, 24, 64, 38); g.bezierCurveTo(86, 24, 98, 48, 64, 72); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
