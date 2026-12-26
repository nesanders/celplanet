import * as THREE from 'three';
import type { Say } from '../ui/voice';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import { pointInRing } from '../geo/geom';

// Things you look at say what they are, and landmarks you skate up to introduce themselves.
//
// Look-at tags: when the camera rests on something with a name (a named building, a station, a
// museum or artwork, a shop or café up close) for half a second, a small inked tag appears over it
// and fades after a few seconds. Arrival cards: skate within a few dozen metres of a named landmark
// and a card slides in under the street name with what it is and how tall.
//
// Both are kept moderate, so a dense old town doesn't chatter at you: one tag at a time, a quiet
// spell after each, nothing named twice within a couple of minutes, never while the camera's
// swinging round, and the arrival cards spaced further apart still.

/** after a tag, this long before the next */
const TAG_GAP = 14;
/** one card every so often at most */
const CARD_GAP = 45;
/** the same thing isn't named again for this long */
const REPEAT = 150;
const DWELL = 0.5;
const SHOW = 3.2;

interface Sight {
  name: string; sub: string;
  x: number; z: number;
  /** height range, for aiming and for where the tag sits */
  base: number; top: number;
  /** rough footprint radius */
  r: number;
  /** furthest it's tagged from */
  far: number;
  landmark: boolean;
  last: number;
  /** its own footprints: reaching one means nothing was in the way */
  rings?: number[][];
}

const KIND_WORDS: Record<string, string> = {
  yes: '', building: '', apartments: 'flats', commercial: 'offices', retail: 'shops', office: 'offices',
  townhall: 'town hall', train_station: 'station', transportation: 'station',
};
const pretty = (s: string) => s.replace(/_/g, ' ');
const metres = (h: number) => (h >= 30 ? `${Math.round(h)} m` : '');

const v = new THREE.Vector3(), fwd = new THREE.Vector3();

export class Sights implements Actor {
  enabled = true;
  private list: Sight[] = [];
  private time = 0;
  private tick = 0;
  private aim: Sight | null = null;
  private aimT = 0;
  private shown: Sight | null = null;
  private showT = 0;
  private nextTag = 4;
  private nextCard = 8;
  private lastYaw = 0;
  private turn = 0;
  private tag: HTMLElement;
  /** somebody else has the floor: no tags over the view meanwhile */
  hush: () => boolean = () => false;

  constructor(private city: City, hudRoot: HTMLElement, private say: Say) {
    this.build();
    this.tag = document.createElement('div');
    this.tag.className = 'sighttag';
    hudRoot.appendChild(this.tag);
  }

  dispose() { this.tag.remove(); }

  private build() {
    const { buildings, md } = this.city;
    // named buildings: parts of one structure share a name, so they're one sight
    const byName = new Map<string, typeof buildings.infos>();
    for (const i of buildings.infos) {
      const n = i.b.name?.trim();
      if (!n) continue;
      let l = byName.get(n);
      if (!l) byName.set(n, l = []);
      l.push(i);
    }
    for (const [name, parts] of byName) {
      let area = 0, x = 0, z = 0, base = Infinity, top = -Infinity, landmark = false, kind = '';
      for (const p of parts) {
        const a = Math.max(1, p.b.area);
        area += a; x += p.cx * a; z += p.cz * a;
        base = Math.min(base, p.base); top = Math.max(top, p.top);
        landmark ||= !!p.b.landmark;
        if (!kind && p.b.kind && p.b.kind !== 'yes') kind = p.b.kind;
      }
      // two far-apart buildings with the same name (two "Block A"s) aren't one sight
      x /= area; z /= area;
      const r = Math.sqrt(area / Math.PI);
      if (parts.some((p) => Math.hypot(p.cx - x, p.cz - z) > r * 3 + 40)) continue;
      const h = top - base;
      const word = KIND_WORDS[kind] ?? pretty(kind);
      const sub = [landmark && !word ? 'landmark' : word, metres(h)].filter(Boolean).join(' · ');
      this.list.push({ name, sub, x, z, base, top, r, far: Math.min(260, 60 + r * 3 + h * 0.8), landmark, last: -Infinity, rings: parts.map((p) => p.b.outer) });
    }
    // waterfalls the map has a name for: once each, by the biggest piece of it
    const falls = new Map<string, City['falls']['list'][number]>();
    for (const f of this.city.falls.list) { const g = f.name && falls.get(f.name); if (f.name && f.drop > 2.5 && (!g || f.drop * f.len > g.drop * g.len)) falls.set(f.name, f); }
    for (const [name, f] of falls) this.list.push({ name, sub: `waterfall · ${metres(f.drop)}`, x: f.x, z: f.z, base: f.low, top: f.low + f.drop, r: Math.min(60, Math.max(4, f.len / 2)), far: 260, landmark: f.drop > 8, last: -Infinity });
    // places with a name that aren't buildings: stations, museums and artworks, shops up close
    for (const p of md.pois) {
      if (!p.name || this.list.some((s) => s.name === p.name && Math.hypot(s.x - p.x, s.z - p.z) < 80)) continue;
      const near = p.kind === 'shop' || p.kind === 'food';
      if (!near && p.kind !== 'tourism' && p.kind !== 'station') continue;
      const y = this.city.world.terrainAt(p.x, p.z);
      this.list.push({ name: p.name, sub: pretty(p.sub ?? p.kind), x: p.x, z: p.z, base: y, top: y + (near ? 4 : 3), r: near ? 2.5 : 3, far: near ? 25 : 70, landmark: false, last: -Infinity });
    }
  }

  get count() { return this.list.length; }

  update(dt: number, s: Session) {
    this.time += dt;
    const cam = s.camera.cam;
    // a camera swinging round isn't looking at anything
    const yaw = s.camera.yaw;
    let dy = yaw - this.lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.lastYaw = yaw;
    this.turn = this.turn * Math.exp(-dt * 6) + (Math.abs(dy) / Math.max(dt, 1e-3)) * (1 - Math.exp(-dt * 6));
    this.place(cam, dt);
    if (!this.enabled || !s.canAct()) { this.aim = null; return; }

    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.15;
      this.cards(s);
      const now = this.time >= this.nextTag && !this.shown && this.turn < 1.2 && !this.hush() ? this.look(cam, s) : null;
      if (now !== this.aim) { this.aim = now; this.aimT = 0; }
    }
    if (this.aim) {
      this.aimT += dt;
      if (this.aimT >= DWELL) this.showTag(this.aim);
    }
  }

  /** what the middle of the view rests on, if anything worth naming */
  private look(cam: THREE.Camera, s: Session): Sight | null {
    const p = cam.position;
    cam.getWorldDirection(fwd);
    const P = s.player.pos;
    let best: Sight | null = null, bs = 1;
    for (const t of this.list) {
      if (this.time - t.last < REPEAT) continue;
      const dx = t.x - p.x, dz = t.z - p.z, dh = Math.hypot(dx, dz);
      // (distance from the skater, so a pulled-back camera doesn't reach further)
      if (Math.hypot(t.x - P.x, t.z - P.z) - t.r > t.far) continue;
      // aim at the part level with the eye, and higher up (a tall thing shows over what's in front)
      const allow = Math.atan2(t.r * 0.8, dh) + 0.05;
      for (const y of [Math.min(t.top - 1, Math.max(t.base + 1.5, p.y)), t.base + (t.top - t.base) * 0.7]) {
        v.set(dx, y - p.y, dz);
        const d = v.length();
        if (d < 1) continue;
        const along = v.dot(fwd);
        if (along <= 0) continue;
        const score = Math.acos(Math.min(1, along / d)) / allow;
        if (score < bs && this.visible(p, t, y)) { bs = score; best = t; break; }
      }
    }
    return best;
  }

  /** nothing tall in between (sampled along the line of sight) */
  private visible(p: THREE.Vector3, t: Sight, y: number) {
    const w = this.city.world;
    const dx = t.x - p.x, dz = t.z - p.z, L = Math.hypot(dx, dz);
    const end = Math.max(0, L - (t.rings ? 0 : t.r * 0.9));
    const n = Math.min(32, Math.ceil(end / 5));
    for (let i = 1; i < n; i++) {
      const f = (i / n) * (end / L), x = p.x + dx * f, z = p.z + dz * f;
      if (t.rings?.some((r) => pointInRing(x, z, r))) return true;
      if (w.groundAt(x, z) > p.y + (y - p.y) * f + 0.5) return false;
    }
    return true;
  }

  private showTag(t: Sight) {
    this.shown = t; this.showT = 0; t.last = this.time;
    this.aim = null;
    this.nextTag = this.time + SHOW + TAG_GAP;
    this.tag.innerHTML = '';
    const b = document.createElement('b'); b.textContent = t.name;
    this.tag.appendChild(b);
    if (t.sub) { const sm = document.createElement('small'); sm.textContent = t.sub; this.tag.appendChild(sm); }
    this.tag.classList.remove('show'); void this.tag.offsetWidth; this.tag.classList.add('show');
  }

  /** keep the tag over its sight; let it go when time's up or it leaves the view */
  private place(cam: THREE.Camera, dt: number) {
    const t = this.shown;
    if (!t) return;
    this.showT += dt;
    v.set(t.x, Math.min(t.top, cam.position.y + 12) + 0.5, t.z).project(cam);
    const gone = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
    if (gone || this.showT > SHOW || this.hush()) { this.shown = null; this.tag.classList.remove('show'); return; }
    this.tag.style.left = `${((v.x + 1) / 2) * 100}%`;
    // (clear of the row along the top)
    this.tag.style.top = `max(150px, ${((1 - v.y) / 2) * 100}%)`;
  }

  /** a landmark close by introduces itself */
  private cards(s: Session) {
    if (this.time < this.nextCard) return;
    const P = s.player.pos;
    for (const t of this.list) {
      if (!t.landmark || this.time - t.last < REPEAT * 4) continue;
      // big enough to matter: not every chapel and plaque in an old town
      if (t.r < 10 && t.top - t.base < 18) continue;
      if (Math.hypot(t.x - P.x, t.z - P.z) > t.r + 35) continue;
      t.last = this.time;
      this.nextCard = this.time + CARD_GAP;
      this.nextTag = Math.max(this.nextTag, this.time + 5);
      this.say(t.name.toUpperCase(), '#fffbe0', t.sub === 'landmark' ? '' : t.sub, 'chat');
      s.audio?.fx('ding', 0.25, 0.75);
      return;
    }
  }
}
