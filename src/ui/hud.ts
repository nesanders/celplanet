import { esc } from '../core/html';
import { Voice, type Rank } from './voice';
import type { MapData } from '../geo/mapdata';
import { clipLine } from '../geo/geom';
import type { Session } from '../game/session';
import { CAN_MAX, type Graffiti, type Ahead } from '../game/graffiti';
import { MARK, INK, drawPin, drawCan, drawYou, drawSkater, strokeRoute, drawFlag, drawArrow, drawShop, drawLift, drawDraft, drawRadio, drawDoor, drawPlane, drawBoat, drawTrain, drawPhoto, drawFavour } from './mapmarks';
import { unseen } from '../game/secrets';
import type { Uncover } from '../game/uncover';

/** HELP TIPS setting: 0 always, 1 each kind of tip a few times then quiet, 2 never */
export const HELP_NAMES = ['ON', 'LESS', 'OFF'];

/** map colours, shared with the legend */
// the base map stays calm (muted violets, cream streets) so the markers on top are the only loud things
export const MAP_COLS = {
  ground: '#251a4d', water: '#2f9ee8', park: '#356f55', grass: '#356f55', wood: '#356f55', scrub: '#356f55', wetland: '#356f55', rock: '#4c4766', snow: '#b8c2e0',
  sand: '#7a6c52', pitch: '#356f55', plaza: '#372a66', parking: '#372a66', building: '#5d4aa6', major: '#f2d79a', street: '#e9e2cf', path: 'rgba(233,226,207,0.42)', coaster: '#ff7ac0',
};
export const SPOT_COLS = { tag: MARK.tag, piece: MARK.piece, roof: MARK.roof };
/** the kinds of thing on the street map that can be shown or hidden, and whether they are to begin with */
export const MAP_LAYERS = {
  tag: true, piece: true, roof: true, crown: true, shops: true, flag: true, route: true,
  cans: false, high: false, done: false, skaters: false, radios: false, doors: false, secrets: false, lifts: false, drafts: false, highway: false, lines: false, trains: false, boats: false, planes: false, photos: false, ways: false,
};
/** the ways out, each side of the square in its own paint */
const WAYS: Record<string, string> = { NORTH: '#2fd0ff', EAST: '#ffc400', SOUTH: '#ff3d9a', WEST: '#7be04a' };
/** and the kinds of ground under them */
export const MAP_GROUND = { major: true, street: true, path: true, building: true, park: true, water: true, plaza: true, coaster: true };
export type MapLayer = keyof typeof MAP_LAYERS | keyof typeof MAP_GROUND;
/** half the size of a minimap marker's picture (its pin stands about 50 px tall, from the middle) */
const STAMP = 64;
const groundOf = (kind: string): MapLayer | '' => (kind === 'water' || kind === 'plaza' ? kind : kind === 'parking' ? 'plaza' : /^(park|grass|wood|scrub|wetland|pitch)$/.test(kind) ? 'park' : '');
/** which of them a wall is (each is one only) */
export const wallLayer = (sp: { kind: 'tag' | 'piece' | 'roof'; tagged: boolean; crown?: boolean; mult: number; room?: unknown }): MapLayer => (sp.tagged ? 'done' : sp.crown ? 'crown' : sp.mult > 1 && !sp.room ? 'high' : sp.kind);
/** what else the street map shows: your recorded route and the other skaters (set by the game) */
export interface MapExtras {
  route?: () => number[]; skaters?: () => { x: number; z: number; col: string }[];
  /** skate lines over the roofs: x, z pairs from the start */
  lines?: () => { path: number[]; col: string; name: string }[];
  /** the high route's links, the lifts and the updrafts */
  high?: () => { a: { x: number; z: number }; b: { x: number; z: number }; kind: string }[];
  /** doorways into the rooms you can skate through */
  doors?: () => { x: number; z: number; secret?: boolean }[];
  /** the lines trains run on, and the trains */
  tracks?: () => { x: ArrayLike<number>; z: ArrayLike<number> }[];
  trains?: () => { x: number; z: number }[];
  boats?: () => { x: number; z: number }[];
  /** planes on the ground or low over the square, and the way each points */
  planes?: () => { x: number; z: number; yaw: number }[];
  lifts?: () => { x: number; z: number }[];
  drafts?: () => { x: number; z: number }[];
  /** people carrying boom boxes */
  radios?: () => { x: number; z: number }[];
  /** people with a photo hunt to give */
  photos?: () => { x: number; z: number }[];
  /** ways out into the squares round about */
  ways?: () => { x: number; z: number; nx: number; nz: number; side: string }[];
  /** where a favour's to be done, and the nearest of those */
  favour?: () => { x: number; z: number; col: string }[];
  goal?: (p: { x: number; z: number }) => { x: number; z: number; col: string } | null;
  /** power-up shops (trade-ins) */
  shops?: () => { x: number; z: number; col: string; glyph: string }[];
  /** PAINT RADAR is on: the nearest walls and cans out of the minimap's reach point in from its rim */
  radar?: () => boolean;
}

const el = (tag: string, cls: string, parent?: HTMLElement, html = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
};

/** In-game overlay: where you are, boost, trick feed, combo, style points and a rotating minimap. */
export class HUD {
  root: HTMLElement;
  private loc: HTMLElement;
  private place: HTMLElement;
  private coords: HTMLElement;
  private district: HTMLElement;
  private boostFill: HTMLElement;
  private tricks: HTMLElement;
  private scoreEl: HTMLElement;
  /** everything there is to say, one thing at a time */
  voice: Voice;
  private map: HTMLCanvasElement;
  private mapBase: HTMLCanvasElement | null = null;
  /** street names for the big map: [text, x, z, angle] in world metres */
  private labels: { text: string; x: number; z: number; a: number; major: boolean }[] = [];
  private half = 804;
  private shownScore = 0;
  private hintT = 0;
  private hintHtml = '';
  private tipHtml = '';
  private paint: HTMLElement;
  private cansEl: HTMLElement;
  private beatBar: HTMLCanvasElement;
  private shownCans = -1;
  private shownDone = -1;
  private shownFor: Graffiti | null = null;
  /** the square's been left: keep nothing of it (a wall of paint knows its city, and the city everything else) */
  forget() { this.graffiti = null; this.shownFor = null; this.md = null; this.fog = null; this.fogMap = null; Object.assign(this.nearby, { of: null, lines: [], high: [], marks: [] }); }
  /** the graffiti layer of the current square */
  graffiti: Graffiti | null = null;
  /** what to call the spray button on the current device */
  sprayKey = 'F';
  jumpKey = 'SPACE';
  /** HELP TIPS level (see HELP_NAMES) */
  helpers = 0;
  /** somebody's asking something of you (a photo hunt): goes before the spray prompt */
  ask = '';
  private helpKey = '';
  private helpSince = 0;
  private helpGone = 0;
  private helpSeen = new Map<string, number>();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud hidden', parent);
    const loc = el('div', 'loc', this.root);
    this.loc = loc;
    this.place = el('div', 'lplace', loc);
    this.coords = el('div', 'lcoord', loc);
    this.district = el('div', 'ldist', loc);
    const style = el('div', 'style', this.root);
    this.scoreEl = el('div', 'score', style, '0');
    // (what there is to spend goes beside the label: game/powers.ts)
    const under = el('div', 'slabel', style);
    el('span', 'spend', under);
    const meters = el('div', 'meters', this.root);
    const bm = el('div', 'meter boost', meters);
    const bt = el('div', 'mtrack', bm);
    this.boostFill = el('div', 'mfill', bt);
    this.tricks = el('div', 'tricks', this.root);
    this.voice = new Voice(this.root);
    this.map = el('canvas', 'minimap', this.root) as HTMLCanvasElement;
    this.map.width = this.map.height = 320;
    this.paint = el('div', 'paint', this.root);
    this.cansEl = el('div', 'cans', this.paint);
    this.beatBar = el('canvas', 'beatbar', this.root) as HTMLCanvasElement;
    this.beatBar.width = 660; this.beatBar.height = 206;
  }

  show(on: boolean) { this.root.classList.toggle('hidden', !on); }

  /** the neighbourhood you're in, under the street name; `tell` brings both up for a few seconds (they rest out of sight) */
  setDistrict(name: string, tell = false) { this.district.textContent = name; if (tell) this.locT = 5; }
  private locT = 0;

  setPlace(name: string, lat: number, lon: number) {
    this.place.textContent = name;
    this.coords.textContent = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
  }

  private md: MapData | null = null;
  /** the open sea, which no mapped area covers, in strips: x0, x1, z0, z1 of each */
  private sea: number[] = [];
  private falls: { pts: number[]; drop: number }[] = [];

  /** water, parks, roads and buildings through a projection (k = pixels per metre) */
  private paintBase(g: CanvasRenderingContext2D, P: (x: number, z: number) => [number, number], k: number, view?: { x0: number; z0: number; x1: number; z1: number }, show: (l: MapLayer | '') => boolean = () => true) {
    const md = this.md!;
    const poly = (r: number[]) => { g.beginPath(); for (let i = 0; i < r.length; i += 2) { const [x, y] = P(r[i], r[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); };
    const line = (p: number[]) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) { const [x, y] = P(p[i], p[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } };
    // skip what's off screen when zoomed in (rings are checked by their first point plus a margin)
    const near = (r: number[]) => {
      if (!view) return true;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
      return x1 >= view.x0 && x0 <= view.x1 && z1 >= view.z0 && z0 <= view.z1;
    };
    if (show('water')) { g.fillStyle = MAP_COLS.water; const q = this.sea; for (let i = 0; i < q.length; i += 4) { const [x0, y0] = P(q[i], q[i + 2]), [x1, y1] = P(q[i + 1], q[i + 3]); g.fillRect(x0, y0, x1 - x0 + 0.6, y1 - y0 + 0.6); } }
    // (water over the parks it lies in)
    for (const wet of [false, true]) for (const a of md.areas) {
      const col = MAP_COLS[a.kind as keyof typeof MAP_COLS];
      if (!col || (a.kind === 'water') !== wet || !show(groundOf(a.kind)) || !near(a.outer)) continue;
      g.fillStyle = col;
      poly(a.outer);
      // (and not over its islands)
      if (wet) for (const r of a.holes) { for (let i = 0; i < r.length; i += 2) { const [x, y] = P(r[i], r[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); }
      g.fill('evenodd');
    }
    g.strokeStyle = MAP_COLS.water; g.lineCap = 'round'; g.lineJoin = 'round';
    if (show('water')) for (const w of md.waterlines) { if (!near(w.pts)) continue; g.lineWidth = Math.max(2, w.width * k); line(w.pts); g.stroke(); }
    // (falls: white across the blue)
    if (show('water') && this.falls.length) { g.strokeStyle = '#ffffff'; for (const f of this.falls) { if (f.drop < 2.5 || !near(f.pts)) continue; g.lineWidth = Math.max(2, 5 * k); line(f.pts); g.stroke(); } g.strokeStyle = MAP_COLS.water; }
    // airports: aprons, taxiways, then the runways with their centre lines
    if (show('plaza')) {
      const a = md.aero;
      g.fillStyle = MAP_COLS.parking; for (const p of a.aprons) if (near(p.outer)) { poly(p.outer); g.fill(); }
      g.strokeStyle = '#4b3d80'; for (const t of a.taxiways) if (near(t.pts)) { g.lineWidth = Math.max(1, t.width * k * 0.7); line(t.pts); g.stroke(); }
      g.lineCap = 'butt';
      for (const r of a.runways) if (r.here) {
        const cut = clipLine([r.ax, r.az, r.bx, r.bz], md.half)[0]?.pts; if (!cut || !near(cut)) continue;
        g.strokeStyle = r.soft ? '#4d7a5c' : '#8d7fc4'; g.lineWidth = Math.max(3, r.width * k); line(cut); g.stroke();
        if (!r.soft) { g.strokeStyle = '#fffbe0'; g.lineWidth = Math.max(0.8, 1.6 * k); g.setLineDash([Math.max(5, 30 * k), Math.max(4, 20 * k)]); line(cut); g.stroke(); g.setLineDash([]); }
      }
      g.lineCap = 'round';
    }
    for (const r of md.roads) {
      const kind = r.car ? (/motorway|trunk|primary|secondary/.test(r.cls) ? 'major' : 'street') : 'path';
      if (!show(kind) || !near(r.pts)) continue;
      g.strokeStyle = MAP_COLS[kind];
      g.lineWidth = Math.max(1.2, r.width * k * (r.car ? 1 : 0.8));
      line(r.pts); g.stroke();
    }
    g.fillStyle = MAP_COLS.building;
    if (show('building')) for (const b of md.buildings) { if (!near(b.outer)) continue; poly(b.outer); g.fill(); }
    // coaster track over the top of everything, as in life, with the rides as dots
    if (show('coaster')) for (const [w, over] of [[4.4, false], [2, true]] as [number, boolean][]) {
      const t = Math.max(1, Math.min(2.2, k * 0.8));
      g.lineWidth = w * t; g.strokeStyle = over ? MAP_COLS.coaster : '#1a0f38';
      for (const c of md.coasters) if (near(c.pts)) { line(c.pts); g.stroke(); }
      g.lineWidth = w * t * 0.7; if (over) g.strokeStyle = MAP_COLS.water;
      for (const s of md.slides) if (near(s.pts)) { line(s.pts); g.stroke(); }
      g.fillStyle = over ? MAP_COLS.coaster : '#1a0f38';
      for (const r of md.rides) { const [x, y] = P(r.x, r.z); g.beginPath(); g.arc(x, y, (over ? 3 : 4.4) * t, 0, 7); g.fill(); }
    }
  }

  /** draw the whole square once: water, parks, roads, buildings */
  setMap(md: MapData, ground?: (x: number, z: number) => number, sea?: { grid: Uint8Array | null; n: number; x0: number; z0: number; step: number }, falls: { pts: number[]; drop: number }[] = []) {
    this.half = md.half;
    this.sea = [];
    this.falls = falls.map((f) => ({ pts: f.pts.filter((_, i) => i % 4 < 2), drop: f.drop }));
    if (sea?.grid) for (let j = 0; j < sea.n; j++) for (let i = 0; i < sea.n; i++) {
      if (!sea.grid[j * sea.n + i]) continue;
      const i0 = i; while (i + 1 < sea.n && sea.grid[j * sea.n + i + 1]) i++;
      const h = sea.step / 2; this.sea.push(sea.x0 + i0 * sea.step - h, sea.x0 + i * sea.step + h, sea.z0 + j * sea.step - h, sea.z0 + j * sea.step + h);
    }
    this.md = md;
    const S = 1024, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const k = S / (md.half * 2);
    g.fillStyle = MAP_COLS.ground; g.fillRect(0, 0, S, S);
    this.paintBase(g, (x, z) => [(x + md.half) * k, (z + md.half) * k], k);
    // bare hills: contour lines are the only map there is
    if (ground && md.roads.length + md.buildings.length < 3) this.contours(g, md.half, S, ground);
    this.mapBase = c;
    // street names: the longest-running names first, each placed on its longest straight stretch
    const byName = new Map<string, { len: number; best: number; x: number; z: number; a: number; major: boolean }>();
    for (const r of md.roads) {
      if (!r.name) continue;
      const e = byName.get(r.name) ?? { len: 0, best: 0, x: 0, z: 0, a: 0, major: false };
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3];
        const l = Math.hypot(bx - ax, bz - az);
        e.len += l;
        if (l > e.best && Math.abs(ax) < md.half * 0.95 && Math.abs(az) < md.half * 0.95) {
          let a = Math.atan2(bz - az, bx - ax);
          if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI; // keep text upright
          Object.assign(e, { best: l, x: (ax + bx) / 2, z: (az + bz) / 2, a });
        }
      }
      e.major ||= r.car && /motorway|trunk|primary|secondary/.test(r.cls);
      byName.set(r.name, e);
    }
    this.labels = [];
    for (const [text, e] of [...byName].sort((a, b) => b[1].len - a[1].len)) {
      if (e.best < 18) continue;
      this.labels.push({ text, x: e.x, z: e.z, a: e.a, major: e.major });
    }
  }

  /** marching squares over the height field, every index line drawn heavier */
  private contours(g: CanvasRenderingContext2D, half: number, S: number, ground: (x: number, z: number) => number) {
    const N = 160, cell = (half * 2) / N, h = new Float32Array((N + 1) * (N + 1));
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const v = ground(-half + i * cell, -half + j * cell);
      h[j * (N + 1) + i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    const steps = [2, 5, 10, 20, 25, 50, 100];
    const step = steps.find((st) => (hi - lo) / st <= 24) ?? 200;
    const px = S / N;
    for (let lv = Math.ceil(lo / step) * step; lv <= hi; lv += step) {
      const index = Math.round(lv / step) % 5 === 0;
      g.strokeStyle = index ? 'rgba(255,240,200,0.55)' : 'rgba(255,240,200,0.25)';
      g.lineWidth = index ? 2.5 : 1.2;
      g.beginPath();
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = h[j * (N + 1) + i], b = h[j * (N + 1) + i + 1], c = h[(j + 1) * (N + 1) + i + 1], d = h[(j + 1) * (N + 1) + i];
        // crossing points on the four edges (top, right, bottom, left)
        const pts: [number, number][] = [];
        const edge = (v0: number, v1: number, x0: number, y0: number, x1: number, y1: number) => {
          if ((v0 < lv) === (v1 < lv)) return;
          const t = (lv - v0) / (v1 - v0);
          pts.push([(x0 + (x1 - x0) * t) * px, (y0 + (y1 - y0) * t) * px]);
        };
        edge(a, b, i, j, i + 1, j); edge(b, c, i + 1, j, i + 1, j + 1); edge(d, c, i, j + 1, i + 1, j + 1); edge(a, d, i, j, i, j + 1);
        for (let k = 0; k + 1 < pts.length; k += 2) { g.moveTo(pts[k][0], pts[k][1]); g.lineTo(pts[k + 1][0], pts[k + 1][1]); }
      }
      g.stroke();
    }
  }

  get mapHalf() { return this.half; }

  // ---- what hasn't been seen yet (GAME mode: game/uncover.ts)
  private fog: Uncover | null = null;
  /** the pencil sketch over the minimap, rubbed out where you've been, and the same as a plain mask for the big map */
  private fogMap: HTMLCanvasElement | null = null;
  private fogMask: HTMLCanvasElement | null = null;
  private fogTmp: HTMLCanvasElement | null = null;
  /** (after setMap) the map still to be uncovered, or null for all of it from the start */
  setFog(u: Uncover | null) {
    this.fog = u; this.fogMap = this.fogMask = this.fogTmp = null;
    if (!u || !this.mapBase) return;
    const S = this.mapBase.width, k = S / (this.half * 2), canvas = (n: number) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
    this.fogMap = canvas(S); this.fogMask = canvas(256);
    this.sketch(this.fogMap.getContext('2d')!, (x, z) => [(x + this.half) * k, (z + this.half) * k], S, 1);
    const m = this.fogMask.getContext('2d')!; m.fillStyle = '#000'; m.fillRect(0, 0, 256, 256);
    // (what was seen before, a pixel a cell, softened by the stretching)
    const c = canvas(u.n), g = c.getContext('2d')!, px = g.createImageData(u.n, u.n);
    for (let i = 0; i < u.cells.length; i++) px.data[i * 4 + 3] = u.cells[i] ? 255 : 0;
    g.putImageData(px, 0, 0);
    for (const o of [this.fogMap, this.fogMask]) { const q = o.getContext('2d')!; q.globalCompositeOperation = 'destination-out'; q.imageSmoothingEnabled = true; q.drawImage(c, 0, 0, o.width, o.width); }
    u.onSee = (x, z, r) => {
      for (const o of [this.fogMap!, this.fogMask!]) {
        const q = o.getContext('2d')!, k = o.width / (this.half * 2), cx = (x + this.half) * k, cy = (z + this.half) * k, R = (r + 8) * k, d = q.createRadialGradient(cx, cy, R * 0.8, cx, cy, R);
        d.addColorStop(0, 'rgba(0,0,0,1)'); d.addColorStop(1, 'rgba(0,0,0,0)');
        q.fillStyle = d; q.beginPath(); q.arc(cx, cy, R, 0, 7); q.fill();
      }
    };
  }
  /** is this bit of the map uncovered? */
  private known(x: number, z: number) { return !this.fog || this.fog.seen(x, z); }
  /** the square as somebody might pencil it from memory: the lie of the streets, the water's edge, nothing else */
  private sketch(g: CanvasRenderingContext2D, P: (x: number, z: number) => [number, number], S: number, f: number) {
    const md = this.md!, path = (p: number[], shut = false) => { for (let i = 0; i < p.length; i += 2) { const [x, y] = P(p[i], p[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } if (shut) g.closePath(); };
    g.fillStyle = '#1b1238'; g.fillRect(0, 0, S, S);
    g.lineJoin = g.lineCap = 'round';
    g.beginPath(); for (const a of md.areas) if (a.kind === 'water') { path(a.outer, true); for (const h of a.holes) path(h, true); }
    g.fillStyle = 'rgba(47,158,232,0.13)'; g.fill('evenodd');
    g.strokeStyle = 'rgba(140,190,255,0.28)'; g.lineWidth = 1.2 * f; g.stroke();
    for (const [car, col, w] of [[false, 'rgba(255,251,224,0.10)', 0.8], [true, 'rgba(255,251,224,0.27)', 1.5]] as const) {
      g.beginPath(); for (const r of md.roads) if (r.car === car) path(r.pts);
      g.strokeStyle = col; g.lineWidth = w * f; g.stroke();
    }
  }

  /**
   * The square, north up, at any zoom (pause menu): streets and their names, tag spots, cans and
   * you. `view` is the centre in world metres and the zoom (1 = the whole square fills the canvas).
   */
  extras: MapExtras = {};
  /** what the street map shows, by kind */
  layers: Record<string, boolean> = { ...MAP_LAYERS, ...MAP_GROUND };
  /** just the one kind, while it's being pointed at in the legend */
  solo: MapLayer | null = null;
  /** where you said you're heading (set on the big map), or null */
  waypoint: { x: number; z: number } | null = null;

  /** the shops on the uncovered part of the map, and always the nearest */
  private shopsKnown(s: Session) {
    const all = this.extras.shops?.() ?? [];
    if (!this.fog || !all.length) return all;
    const p = s.player.pos, d = (o: { x: number; z: number }) => Math.hypot(o.x - p.x, o.z - p.z), next = all.reduce((a, b) => (d(b) < d(a) ? b : a));
    return all.filter((o) => o === next || this.known(o.x, o.z));
  }

  /** draw a marker at a point of the rotated, scaled minimap, the right way up and at screen size */
  private upright(g: CanvasRenderingContext2D, x: number, y: number, yaw: number, u: number, key: string, draw: (g: CanvasRenderingContext2D) => void) {
    // each kind of marker is drawn once, then stamped
    let c = this.stamps.get(key);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = STAMP * 2;
      const q = c.getContext('2d')!; q.translate(STAMP, STAMP); draw(q);
      this.stamps.set(key, c);
    }
    g.save(); g.translate(x, y); g.rotate(Math.PI - yaw); g.scale(u, u); g.drawImage(c, -STAMP, -STAMP); g.restore();
  }
  /** What's near enough for the minimap of the things that stay put: looked through the whole square for
   *  twice a second, not at every frame. (`on`: still there? tagged, picked up...) */
  private near(s: Session) {
    const n = this.nearby, x = s.player.pos.x, z = s.player.pos.z;
    if (n.of === s && s.time >= n.t && s.time < n.t + 0.5 && Math.abs(x - n.x) < 20 && Math.abs(z - n.z) < 20) return n;
    n.of = s; n.t = s.time; n.x = x; n.z = z;
    // (as far as the minimap shows, and as far as you'd get before the next look)
    const R = 360 * 0.6 + 24, by = (px: number, pz: number) => Math.abs(px - x) < R && Math.abs(pz - z) < R, stays = () => true;
    n.lines = (this.extras.lines?.() ?? []).filter((l) => { for (let i = 0; i < l.path.length; i += 2) if (Math.abs(l.path[i] - x) < 260 && Math.abs(l.path[i + 1] - z) < 260) return true; return false; });
    n.high = (this.extras.high?.() ?? []).filter((l) => Math.abs(l.a.x - x) < 260 && Math.abs(l.a.z - z) < 260);
    n.marks.length = 0;
    const put = (key: string, list: { x: number; z: number }[], draw: (g: CanvasRenderingContext2D, x: number, y: number, k: number) => void) => {
      for (const o of list) if (by(o.x, o.z)) n.marks.push({ key, x: o.x, z: o.z, on: stays, draw: (g) => draw(g, 0, 0, 1.35) });
    };
    put('draft', this.extras.drafts?.() ?? [], drawDraft); put('lift', this.extras.lifts?.() ?? [], drawLift); put('door', this.extras.doors?.() ?? [], drawDoor);
    for (const c of this.graffiti?.cans ?? []) if (by(c.pos.x, c.pos.z)) n.marks.push({ key: 'can', x: c.pos.x, z: c.pos.z, on: () => c.away <= 0 && !unseen(c.room), draw: (g) => drawCan(g, 0, 0, 1.15) });
    for (const q of this.graffiti?.spots ?? []) if (!q.tagged && by(q.c.x, q.c.z)) n.marks.push({ key: `pin ${q.kind} ${q.mult} ${q.crew ?? 0}`, x: q.c.x, z: q.c.z, on: () => !q.tagged && !unseen(q.room), draw: (g) => drawPin(g, 0, 0, q.kind === 'tag' ? 1.05 : 1.2, q.kind, false, q.mult) });
    return n;
  }
  private radar: { x: number; z: number; d: number; col: string }[] = [];
  private radarAt = -1;
  private nearby = { of: null as Session | null, t: 0, x: 0, z: 0, lines: [] as ReturnType<NonNullable<MapExtras['lines']>>, high: [] as ReturnType<NonNullable<MapExtras['high']>>, marks: [] as { key: string; x: number; z: number; on: () => boolean; draw: (g: CanvasRenderingContext2D) => void }[] };

  private stamps = (() => {
    const m = new Map<string, HTMLCanvasElement>();
    // (the lettering on them may still be on its way)
    document.fonts?.addEventListener?.('loadingdone', () => m.clear());
    return m;
  })();

  drawBigMap(c: HTMLCanvasElement, s: Session, view = { cx: 0, cz: 0, zoom: 1 }) {
    const W = c.width, g = c.getContext('2d')!;
    if (!this.md) return;
    // on a phone the 1400 px canvas is drawn ~300 px wide: markers and type grow so they don't shrink
    // to specks, but stay a little smaller than on a desktop, or a whole campus disappears under pins
    const css = c.clientWidth || W;
    const k = (W / (this.half * 2)) * view.zoom, f = Math.max(W / 1000, (W / css) * 0.55);
    const P = (x: number, z: number): [number, number] => [(x - view.cx) * k + W / 2, (z - view.cz) * k + W / 2];
    const span = W / 2 / k;
    const vb = { x0: view.cx - span - 20, z0: view.cz - span - 20, x1: view.cx + span + 20, z1: view.cz + span + 20 };
    const inView = (x: number, z: number) => x > vb.x0 && x < vb.x1 && z > vb.z0 && z < vb.z1;
    g.fillStyle = '#140b33'; g.fillRect(0, 0, W, W);
    // the square itself, then everything on it
    const [sx0, sy0] = P(-this.half, -this.half);
    g.fillStyle = MAP_COLS.ground; g.fillRect(sx0, sy0, this.half * 2 * k, this.half * 2 * k);
    // (pointing at a kind of ground shows that alone; at a kind of thing, that alone on the whole map)
    const solo = this.solo, soloGround = !!solo && solo in MAP_GROUND;
    const show = (l: MapLayer) => (solo ? l === solo : this.layers[l]), ground = (l: MapLayer | '') => (soloGround ? l === solo : !l || this.layers[l]);
    this.paintBase(g, P, k, vb, ground);
    // the square's edge: where the world ends
    g.strokeStyle = 'rgba(255,251,224,0.5)'; g.lineWidth = 3 * f; g.setLineDash([14 * f, 10 * f]);
    g.strokeRect(sx0, sy0, this.half * 2 * k, this.half * 2 * k); g.setLineDash([]);
    // street names: denser as you zoom in
    const gap = Math.max(40, 150 / view.zoom);
    const placed: { x: number; z: number }[] = [];
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const l of this.labels) {
      if (placed.length >= 140) break;
      if (!inView(l.x, l.z) || !ground(l.major ? 'major' : 'street')) continue;
      if (placed.some((p) => Math.hypot(p.x - l.x, p.z - l.z) < gap)) continue;
      placed.push(l);
      const [x, y] = P(l.x, l.z);
      g.save(); g.translate(x, y); g.rotate(l.a);
      g.font = `${Math.round((l.major ? 19 : 15) * f)}px "Rubik Mono One", "Arial Black", sans-serif`;
      g.lineWidth = 5 * f; g.strokeStyle = 'rgba(20,11,51,0.9)';
      g.strokeText(l.text.toUpperCase(), 0, 0);
      g.fillStyle = l.major ? '#fff1cc' : 'rgba(255,251,224,0.82)';
      g.fillText(l.text.toUpperCase(), 0, 0);
      g.restore();
    }
    const ms = f * Math.min(1.35, 0.9 + view.zoom * 0.12); // marker scale
    // skate lines: a dashed run in each line's colour, a ringed dot where it starts
    if (show('lines')) for (const ln of this.extras.lines?.() ?? []) {
      const pts: [number, number][] = [];
      for (let i = 0; i < ln.path.length; i += 2) pts.push(P(ln.path[i], ln.path[i + 1]));
      if (pts.length < 2 || !pts.some(([x, y]) => x > -50 && y > -50 && x < g.canvas.width + 50 && y < g.canvas.height + 50)) continue;
      g.lineJoin = g.lineCap = 'round';
      for (const [w, col, dash] of [[7, INK, []], [3.6, ln.col, [10, 7]]] as [number, string, number[]][]) {
        g.strokeStyle = col; g.lineWidth = w * ms; g.setLineDash(dash.map((d) => d * ms));
        g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      }
      g.setLineDash([]);
      const [sx, sy] = pts[0];
      g.fillStyle = ln.col; g.strokeStyle = INK; g.lineWidth = 2.6 * ms;
      g.beginPath(); g.arc(sx, sy, 6.5 * ms, 0, 7); g.fill(); g.stroke();
      if (view.zoom >= 2) {
        g.font = `${Math.round(13 * f)}px "Rubik Mono One", "Arial Black", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom';
        g.lineWidth = 4 * f; g.strokeStyle = INK; g.strokeText(ln.name, sx, sy - 9 * ms); g.fillStyle = ln.col; g.fillText(ln.name, sx, sy - 9 * ms);
      }
    }
    // the lines trains run on, and where the trains are
    if (show('trains')) {
      g.lineJoin = 'round'; g.lineCap = 'butt';
      for (const [w, col, dash] of [[6, INK, []], [3.4, MARK.train, []], [1.5, INK, [5, 5]]] as [number, string, number[]][]) {
        g.strokeStyle = col; g.lineWidth = w * ms; g.setLineDash(dash.map((d) => d * ms));
        for (const l of this.extras.tracks?.() ?? []) { g.beginPath(); for (let i = 0; i < l.x.length; i += 2) { const [x, y] = P(l.x[i], l.z[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
      }
      g.setLineDash([]);
      for (const o of this.extras.trains?.() ?? []) if (inView(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawTrain(g, x, y, ms * 1.25); }
    }
    if (show('boats')) for (const o of this.extras.boats?.() ?? []) if (inView(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawBoat(g, x, y, ms * 1.1); }
    if (show('planes')) for (const o of this.extras.planes?.() ?? []) if (inView(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawPlane(g, x, y, ms * 1.05, Math.PI - o.yaw); }
    // the high route's wires and bridges, the lifts and the updrafts
    if (show('highway')) for (const l of this.extras.high?.() ?? []) {
      const [ax, ay] = P(l.a.x, l.a.z), [bx, by] = P(l.b.x, l.b.z);
      g.lineCap = 'round';
      for (const [w, col] of [[(l.kind === 'bridge' ? 9 : 5.5) * ms, INK], [(l.kind === 'bridge' ? 5 : 2.4) * ms, MARK.high]] as [number, string][]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
    }
    // the part nobody's shown you yet: a sketch over it (and over whatever the map would give away there)
    if (this.fog && this.fogMask) {
      const c = (this.fogTmp ??= document.createElement('canvas')); if (c.width !== W) c.width = c.height = W;
      const q = c.getContext('2d')!; q.clearRect(0, 0, W, W);
      this.sketch(q, P, W, f * 1.3);
      q.globalCompositeOperation = 'destination-in'; q.imageSmoothingEnabled = true; q.drawImage(this.fogMask, sx0, sy0, this.half * 2 * k, this.half * 2 * k); q.globalCompositeOperation = 'source-over';
      g.drawImage(c, 0, 0);
    }
    const inKnown = (x: number, z: number) => inView(x, z) && this.known(x, z);
    if (show('drafts')) for (const o of this.extras.drafts?.() ?? []) if (inKnown(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawDraft(g, x, y, ms * 1.1); }
    for (const o of this.extras.doors?.() ?? []) if (show(o.secret ? 'secrets' : 'doors') && inKnown(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawDoor(g, x, y, ms * 1.1); }
    if (show('lifts')) for (const o of this.extras.lifts?.() ?? []) if (inKnown(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawLift(g, x, y, ms * 1.1); }
    // your route, if you're recording one
    const rt = show('route') ? this.extras.route?.() : null;
    if (rt && rt.length >= 4) {
      let pts: [number, number][] = [];
      for (let i = 0; i <= rt.length; i += 2) {
        if (i === rt.length || Number.isNaN(rt[i])) { strokeRoute(g, pts, ms); pts = []; } else pts.push(P(rt[i], rt[i + 1]));
      }
    }
    // paint cans, then walls: painted ones underneath, open ones drawn top to bottom so pins overlap cleanly
    const gr = this.graffiti;
    if (gr) {
      // zoomed out, cans are dots (there can be a hundred and more); zoomed in, little cans
      const dots = view.zoom < 2.2;
      g.fillStyle = MARK.can; g.strokeStyle = INK; g.lineWidth = 2 * f;
      if (show('cans')) for (const cn of gr.cans) {
        if (cn.away > 0 || unseen(cn.room) || !inKnown(cn.pos.x, cn.pos.z)) continue;
        const [x, y] = P(cn.pos.x, cn.pos.z);
        if (dots) { g.beginPath(); g.arc(x, y, 4.5 * f, 0, 7); g.fill(); g.stroke(); } else drawCan(g, x, y, ms * 0.9);
      }
      const spots = gr.spots.filter((sp) => show(wallLayer(sp)) && inKnown(sp.c.x, sp.c.z) && !unseen(sp.room)).sort((a, b) => (+b.tagged - +a.tagged) || a.c.z - b.c.z);
      for (const sp of spots) { const [x, y] = P(sp.c.x, sp.c.z); drawPin(g, x, y, ms * (sp.tagged ? 0.85 : sp.kind === 'tag' ? 1 : 1.15) * (sp.crown && !sp.tagged ? 1.35 : 1), sp.kind, sp.tagged, sp.mult, sp.tagged ? 0 : sp.crew ?? 0, gr.mates()); }
    }
    // other skaters
    if (show('skaters')) for (const o of this.extras.skaters?.() ?? []) { if (!inKnown(o.x, o.z)) continue; const [x, y] = P(o.x, o.z); drawSkater(g, x, y, ms, o.col); }
    if (show('photos')) for (const o of this.extras.photos?.() ?? []) if (inKnown(o.x, o.z)) { const [x, y] = P(o.x, o.z); drawPhoto(g, x, y, ms * 1.1); }
    if (show('ways')) for (const o of this.extras.ways?.() ?? []) { const [x, y] = P(o.x - o.nx * 14, o.z - o.nz * 14); drawArrow(g, x, y, ms * 2.2, Math.atan2(o.nz, o.nx), WAYS[o.side]); }
    for (const o of this.extras.favour?.() ?? []) { const [x, y] = P(o.x, o.z); drawFavour(g, x, y, ms * 1.25, o.col); }
    if (show('radios')) for (const o of this.extras.radios?.() ?? []) { if (!inKnown(o.x, o.z)) continue; const [x, y] = P(o.x, o.z); drawRadio(g, x, y, ms * 1.1, MARK.radio); }
    if (show('shops')) for (const o of this.shopsKnown(s)) { if (!inView(o.x, o.z)) continue; const [x, y] = P(o.x, o.z); drawShop(g, x, y, ms * 1.15, o.col, o.glyph); }
    // your waypoint, and a dotted line to it
    const p = s.player, [px, py] = P(p.pos.x, p.pos.z);
    const wp = show('flag') ? this.waypoint : null;
    if (wp) {
      const [wx, wy] = P(wp.x, wp.z);
      g.save(); g.strokeStyle = MARK.flag; g.lineWidth = 4 * f; g.setLineDash([4 * f, 10 * f]); g.lineCap = 'round';
      g.beginPath(); g.moveTo(px, py); g.lineTo(wx, wy); g.stroke(); g.restore();
      drawFlag(g, wx, wy, ms * 1.8);
      const d = Math.hypot(wp.x - p.pos.x, wp.z - p.pos.z);
      g.font = `${Math.round(14 * f)}px "Rubik Mono One", sans-serif`; g.textAlign = 'center'; g.lineWidth = 5 * f; g.strokeStyle = INK; g.fillStyle = MARK.flag;
      const t = d >= 1000 ? `${(d / 1000).toFixed(1)} KM` : `${Math.round(d)} M`;
      g.strokeText(t, wx, wy + 18 * ms); g.fillText(t, wx, wy + 18 * ms);
    }
    // you
    drawYou(g, px, py, ms * 1.25, Math.PI - p.facing);
    g.font = `${Math.round(15 * f)}px "Rubik Mono One", sans-serif`; g.textAlign = 'center'; g.lineWidth = 5 * f; g.strokeStyle = INK; g.fillStyle = MARK.you;
    g.strokeText('YOU', px, py - 36 * ms); g.fillText('YOU', px, py - 36 * ms);
    // compass and a scale bar of a round length about a sixth of the map across
    const cx = W - 56 * f, cy = 76 * f;
    g.fillStyle = 'rgba(20,11,51,0.85)'; g.strokeStyle = '#fffbe0'; g.lineWidth = 3 * f;
    g.beginPath(); g.arc(cx, cy, 32 * f, 0, 7); g.fill(); g.stroke();
    g.fillStyle = MARK.tag; g.beginPath(); g.moveTo(cx, cy - 25 * f); g.lineTo(cx + 8 * f, cy); g.lineTo(cx - 8 * f, cy); g.closePath(); g.fill();
    g.fillStyle = '#fffbe0'; g.beginPath(); g.moveTo(cx, cy + 25 * f); g.lineTo(cx + 8 * f, cy); g.lineTo(cx - 8 * f, cy); g.closePath(); g.fill();
    g.font = `${Math.round(17 * f)}px Bungee, sans-serif`; g.fillStyle = '#fffbe0'; g.textBaseline = 'middle';
    g.lineWidth = 5 * f; g.strokeStyle = INK; g.strokeText('N', cx, cy - 46 * f); g.fillText('N', cx, cy - 46 * f);
    const want = (W / 6) / k, metres = [10, 20, 25, 50, 100, 200, 250, 500].reduce((b, m) => (Math.abs(m - want) < Math.abs(b - want) ? m : b), 200);
    const bar = metres * k, bx = 30 * f, by = W - 38 * f;
    g.fillStyle = 'rgba(20,11,51,0.85)'; g.beginPath(); g.roundRect(bx - 12 * f, by - 44 * f, bar + 24 * f, 64 * f, 10 * f); g.fill();
    g.fillStyle = '#fffbe0'; g.fillRect(bx, by, bar / 2, 9 * f); g.fillStyle = MARK.tag; g.fillRect(bx + bar / 2, by, bar / 2, 9 * f);
    g.strokeStyle = INK; g.lineWidth = 2.5 * f; g.strokeRect(bx, by, bar, 9 * f);
    g.font = `${Math.round(17 * f)}px "Rubik Mono One", sans-serif`; g.textAlign = 'left'; g.fillStyle = '#fffbe0';
    g.fillText(`${metres} M`, bx, by - 18 * f);
  }

  /** Contextual tips as you approach tag spots. */
  private updateHelper(a: Ahead | null) {
    const now = performance.now() / 1000;
    if (a && this.helpers === 1 && a.key !== this.helpKey && (this.helpSeen.get(a.key) ?? 0) >= 3) a = null;
    if (!a || this.helpers >= 2) {
      if (this.helpKey && now - this.helpGone > 0.6) { this.tipHtml = ''; this.helpKey = ''; }
      return;
    }
    this.helpGone = now;
    if (a.key !== this.helpKey) {
      // count a showing only when the tip is new (not flickering in and out at the edge of range)
      if (now - this.helpSince > 4) this.helpSeen.set(a.key, (this.helpSeen.get(a.key) ?? 0) + 1);
      this.helpKey = a.key; this.helpSince = now;
    }
    const arrow = Math.abs(a.dir) < 0.5 ? '▲' : Math.abs(a.dir) > 2.4 ? '▼' : a.dir > 0 ? '◀' : '▶';
    this.tipHtml = `<i>${arrow}</i>${a.what === 'tag' ? 'TAG SPOT' : a.what === 'roof' ? 'PIECE SPOT, ON THE ROOF' : 'PIECE SPOT'}<em>${a.crew ? `${a.crew} more skater${a.crew > 1 ? 's' : ''} with you first` : a.need > 0 ? `${a.need} more can${a.need > 1 ? 's' : ''} first` : `${Math.round(a.dist)} m`}</em>`;
  }

  private updatePaint() {
    const gr = this.graffiti;
    this.paint.classList.toggle('hidden', !gr);
    if (!gr) { this.tipHtml = ''; this.voice.stand('prompt', this.ask); this.beatBar.classList.remove('show'); return; }
    this.updateHelper(gr.ahead);
    if (gr.held !== this.shownCans) {
      this.cansEl.innerHTML = `<i class="${gr.held ? 'on' : ''}"></i>${gr.held}`;
      this.cansEl.classList.toggle('full', gr.held >= CAN_MAX);
      if (this.shownCans >= 0 && gr.held > this.shownCans) { this.cansEl.classList.remove('pop'); void this.cansEl.offsetWidth; this.cansEl.classList.add('pop'); }
      this.shownCans = gr.held;
    }
    // how many walls are yours: said when it changes, on the end of the trick that did it
    if (gr.done !== this.shownDone || gr !== this.shownFor) {
      const n = `${gr.done}/${gr.spots.length} walls`;
      if (gr === this.shownFor) { if (this.feedT > 0) this.feed(`${this.tricks.firstElementChild!.innerHTML} <small>${n}</small>`, 2.4); else this.feed(n, 2); }
      this.shownDone = gr.done; this.shownFor = gr;
    }
    // the prompt when a spot is in reach
    const n = gr.near;
    if (this.ask && !gr.rhythm) this.voice.stand('prompt', this.ask);
    else if (n && !gr.rhythm) {
      const cost = n.kind === 'tag' ? 1 : 3, cans = `${cost} can${cost > 1 ? 's' : ''}`, what = n.crown ? 'CROWN PIECE' : n.kind === 'tag' ? 'TAG' : 'PIECE';
      const short = gr.short(n), crew = n.crew ?? 0;
      this.voice.stand('prompt', short ? `${what}<em class="short">needs ${crew} skater${crew > 1 ? 's' : ''} with you${crew > short ? ` · ${crew - short} here` : ''}</em>` : gr.held >= cost
        ? `<kbd>${this.sprayKey}</kbd>${what}<em>${cans}</em>${n.mult > 1 ? `<em class="pays">pays ×${n.mult}</em>` : ''}${crew ? `<em class="pays">+${crew * 2} with the crew</em>` : ''}`
        : `${what}<em class="short">needs ${cans}</em>`);
    } else this.voice.stand('prompt', '');
    // the beat bar while spraying a piece: notes slide in from the right to the line
    const r = gr.rhythm;
    this.beatBar.classList.toggle('show', !!r);
    if (!r) return;
    this.drawBeats(r);
  }

  /**
   * The strip a piece is played on: notes slide in from the right to the ring. A can's a tap, a long bar is
   * held till its end, an arrow's a push that way, a zigzag's a can to shake, the big star's the signature.
   */
  private drawBeats(r: NonNullable<Graffiti['rhythm']>) {
    const c = this.beatBar, g = c.getContext('2d')!, W = c.width, H = c.height, INK = '#14082b', CREAM = '#fffbe0', T = 92, B = 78, Y = T + B / 2, X = 118, PX = 118;
    const [A, A2] = r.colours, font = (n: number) => `${n}px "Rubik Mono One", sans-serif`, key = this.sprayKey, bump = Math.max(0, 1 - r.ph * 3.2);
    const inked = (text: string, x: number, y: number, size: number, col: string, line = 7) => { g.font = font(size); g.lineJoin = 'round'; g.lineWidth = line; g.strokeStyle = INK; g.strokeText(text, x, y); g.fillStyle = col; g.fillText(text, x, y); };
    g.clearRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle';
    if (r.end) {
      // what it came to: stamped across the lot
      const t = r.end.t, k = t < 0.16 ? 2.2 - (t / 0.16) * 1.2 : 1; g.save(); g.translate(W / 2, Y - 8); g.rotate(-0.045); g.scale(k, k); g.globalAlpha = Math.min(1, t / 0.08);
      g.font = font(54); const w = Math.min(W * 0.9, g.measureText(r.end.text).width), q = w / g.measureText(r.end.text).width; g.scale(q, q); inked(r.end.text, 5, 6, 54, INK, 18); inked(r.end.text, 0, 0, 54, r.end.good ? '#ffd400' : '#ff6a5a', 14); g.restore(); return;
    }
    // the stages, the one it's at lit; and what to do in it
    const NAME: Record<string, string> = { shake: 'SHAKE IT', sketch: 'SKETCH', fill: 'FILL', outline: 'OUTLINE', sign: 'SIGN IT' }, HOW: Record<string, string> = { shake: `TAP ${key} FAST`, sketch: 'PUSH THE WAY IT POINTS', fill: `HOLD ${key}, LET GO AT THE END`, outline: `TAP ${key} ON THE BEAT`, sign: `ONE BIG ${key}` };
    const n = r.stages.length, sw = Math.min(118, (W - 40) / n);
    r.stages.forEach((id, i) => { const x = W / 2 + (i - (n - 1) / 2) * sw, on = i === r.at; g.fillStyle = on ? '#ffd400' : i < r.at ? A2 : 'rgba(20,8,43,0.72)'; g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.roundRect(x - sw / 2 + 4, 8 - (on ? 3 : 0), sw - 8, on ? 30 : 24, 7); g.fill(); g.stroke(); g.font = font(on ? 14 : 11); g.fillStyle = on ? INK : i < r.at ? INK : CREAM; g.fillText(NAME[id], x, on ? 21 : 21); });
    inked(HOW[r.stage], W / 2, 62, 19, r.soon && r.ph < 0.5 ? '#ffd400' : CREAM);
    // the strip, jumping a little on the beat
    g.fillStyle = 'rgba(20,8,43,0.88)'; g.strokeStyle = CREAM; g.lineWidth = 5; g.beginPath(); g.roundRect(6, T - bump * 2, W - 12, B + bump * 4, 18); g.fill(); g.stroke();
    g.save(); g.beginPath(); g.roundRect(9, T, W - 18, B, 15); g.clip();
    g.fillStyle = 'rgba(255,251,224,0.14)'; for (let k = -1; k < 6; k++) g.fillRect(X + (k + 1 - r.ph) * PX - 1.5, T, 3, B);
    const col = (j: number, live: string) => (j === 2 ? '#5cff6a' : j === 1 ? '#1ee3ff' : j === 0 ? '#5a4a7a' : live);
    for (let k = r.notes.length - 1; k >= 0; k--) {
      const q = r.notes[k], x = X + q.d * PX, end = x + q.len * PX; if (end < -40 || x > W + 60) continue;
      g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 5;
      if (q.kind === 'hold') {
        // a bar of paint, used up as it's held
        const from = q.on ? Math.max(x, X) : x; g.fillStyle = col(q.j, A); g.beginPath(); g.roundRect(from - 20, Y - 20, Math.max(40, end - from + 40), 40, 20); g.fill(); g.stroke();
        if (q.j < 0) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(from, Y - 11, Math.max(0, end - from), 6); }
        // (where to let go)
        g.fillStyle = CREAM; g.beginPath(); g.arc(end, Y, 11, 0, 7); g.fill(); g.stroke(); if (q.on) { g.strokeStyle = CREAM; g.lineWidth = 4; g.beginPath(); g.arc(X, Y, 36 + Math.random() * 6, 0, 7); g.stroke(); }
      } else if (q.kind === 'shake') {
        const m = Math.max(4, Math.round(q.len * 4)), from = x, fill = Math.min(1, q.got / q.need), zig = (a: number, wide: number, cc: string) => { g.strokeStyle = cc; g.lineWidth = wide; g.beginPath(); for (let i = 0; i <= m * a; i++) g.lineTo(from + (i / m) * (end - from), Y + (i % 2 ? 15 : -15)); g.stroke(); };
        zig(1, 17, INK); zig(1, 8, '#6a5a8a'); if (fill > 0) zig(fill, 8, q.got >= q.need ? '#5cff6a' : '#ffd400');
        if (q.j < 0 && q.d < 0.3) inked(q.got >= q.need ? 'MIXED!' : `${q.need - q.got}`, X, Y + 1, q.got >= q.need ? 16 : 28, '#ffffff', 9);
      } else if (q.kind === 'dir') {
        // an arrow, a colour for each way
        g.save(); g.translate(x, Y); g.rotate([Math.PI, -Math.PI / 2, 0, Math.PI / 2][q.dir]); g.fillStyle = col(q.j, ['#ff2e88', '#ffd400', '#1ee3ff', '#ff8a3d'][q.dir]); g.beginPath(); g.moveTo(-24, -10); g.lineTo(2, -10); g.lineTo(2, -25); g.lineTo(28, 0); g.lineTo(2, 25); g.lineTo(2, 10); g.lineTo(-24, 10); g.closePath(); g.stroke(); g.fill(); g.restore();
      } else if (q.kind === 'big') {
        g.save(); g.translate(x, Y); g.rotate(r.ph * 0.4); g.fillStyle = col(q.j, '#ffd400'); g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, m = (i % 2 ? 21 : 34) + bump * 3; g.lineTo(Math.cos(a) * m, Math.sin(a) * m); } g.closePath(); g.stroke(); g.fill(); g.restore();
      } else {
        g.fillStyle = col(q.j, A2); g.beginPath(); g.arc(x, Y, q.j < 0 ? 23 : 17, 0, 7); g.fill(); g.stroke();
        if (q.j < 0) { g.fillStyle = INK; g.fillRect(x - 6, Y - 9, 12, 19); g.fillRect(x - 3, Y - 15, 6, 6); }
      }
    }
    g.restore();
    // the ring they're for, swelling on the beat; how the last one went over it
    for (const [cc, w] of [[INK, 11], ['#ff2e88', 6]] as const) { g.strokeStyle = cc; g.lineWidth = w; g.beginPath(); g.arc(X, Y, 32 + bump * 4, 0, 7); g.stroke(); }
    const L = r.last; if (L && L.t < 0.6) {
      if (L.j) { g.strokeStyle = L.j === 2 ? '#5cff6a' : '#1ee3ff'; g.globalAlpha = Math.max(0, 1 - L.t * 2.6); g.lineWidth = 8 - L.t * 10 > 1 ? 8 - L.t * 10 : 1; g.beginPath(); g.arc(X, Y, 34 + L.t * 110, 0, 7); g.stroke(); }
      g.globalAlpha = L.t > 0.4 ? 1 - (L.t - 0.4) / 0.2 : 1; g.textAlign = 'left'; inked(L.text, 16, T + B + 22 - Math.min(1, L.t * 9) * 4, 24, L.j === 2 ? '#5cff6a' : L.j ? '#1ee3ff' : '#ff6a5a', 8); g.globalAlpha = 1; g.textAlign = 'center';
    }
    if (r.streak > 2) { g.textAlign = 'right'; inked(`${r.streak} IN A ROW`, W - 16, T + B + 20, 17, '#ffd400'); }
  }

  /** the trick just landed, on one line under the score: the next one takes its place */
  trick(text: string, pts: number) { this.feed(text === 'BAIL!' ? '<u>BAIL</u>' : `${esc(text)}${pts ? ` <b>+${pts}</b>` : ''}`, 1.3); }

  combo(names: string[], pts: number) {
    // a single trick has had its line already: only combos get a second
    if (pts <= 0 || names.length < 2) return;
    const mult = 1 + Math.max(0, names.length - 1) * 0.5;
    this.feed(`${names.length} HITS ×${mult.toFixed(1)} <b class="sum">+${pts}</b>`, 2);
  }

  private feedT = 0;
  private feed(html: string, secs: number) {
    this.tricks.innerHTML = `<div class="trick">${html}</div>`;
    this.tricks.classList.add('show');
    this.feedT = secs;
  }

  announce(text: string, color = '#ffd400', sub = '', rank: Rank = 'news', secs?: number) { this.voice.say(text, color, sub, rank, secs); }

  /** seconds between minimap redraws (0: every frame); phones draw it at 30 Hz */
  mapEvery = 0;
  private mapT = 0;
  private lastBoost = '';
  private lastScore = NaN;

  /** a word of advice, when nothing else is being said */
  hint(html: string, secs = 6) { this.hintHtml = html; this.hintT = secs; }

  update(dt: number, s: Session) {
    const p = s.player;
    const bf = `scaleX(${(p.foot ? p.reach : p.boost).toFixed(3)})`;
    if (bf !== this.lastBoost) { this.boostFill.style.transform = bf; this.lastBoost = bf; }
    this.boostFill.parentElement!.parentElement!.classList.toggle('on', p.boosting || (p.foot && p.state === 'climb'));
    this.boostFill.parentElement!.parentElement!.classList.toggle('spent', p.foot && p.state === 'climb' && p.reach < 0.25);
    const live = s.styleTotal + (p.combo.active ? Math.round(p.combo.points) : 0);
    this.shownScore += (live - this.shownScore) * Math.min(1, dt * 8);
    const sc = Math.round(this.shownScore);
    if (sc !== this.lastScore) { this.scoreEl.textContent = sc < 1e5 ? sc.toLocaleString() : `${Math.floor(sc / 1000).toLocaleString()}K`; this.lastScore = sc; }
    this.scoreEl.parentElement!.classList.toggle('live', p.combo.active);
    this.hintT -= dt; this.feedT -= dt;
    if (this.feedT <= 0) this.tricks.classList.remove('show');
    this.updatePaint();
    this.voice.stand('tip', this.hintT > 0 ? this.hintHtml : this.tipHtml);
    this.voice.update(dt, !!this.graffiti?.rhythm);
    // (the place's name gives way to whatever's being said, and comes back after)
    const loc = this.locT > 0 && !this.voice.showing;
    if (loc) this.locT -= dt;
    this.loc.classList.toggle('show', loc);
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = this.mapEvery; this.drawMinimap(s); }
  }

  /** minimap: ~360 m across, rotated so the camera looks up the screen */
  private drawMinimap(s: Session) {
    const p = s.player;
    const c = this.map, g = c.getContext('2d')!, W = c.width;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#140b33'; g.fillRect(0, 0, W, W);
    if (this.mapBase) {
      const S = this.mapBase.width, k = S / (this.half * 2);
      const span = 360, scale = W / (span * k);
      g.translate(W / 2, W / 2);
      g.rotate(-(Math.PI - s.camera.yaw));
      g.scale(scale, scale);
      g.drawImage(this.mapBase, -(p.pos.x + this.half) * k, -(p.pos.z + this.half) * k);
      // skate lines nearby: dashed in their colours, under the markers
      g.lineJoin = g.lineCap = 'round';
      const near = this.near(s);
      for (const ln of near.lines) {
        const q = ln.path;
        for (const [w, col, dash] of [[6, INK, []], [3, ln.col, [8, 6]]] as [number, string, number[]][]) {
          g.strokeStyle = col; g.lineWidth = w / scale; g.setLineDash(dash.map((d) => d / scale));
          g.beginPath();
          for (let i = 0; i < q.length; i += 2) { const x = (q[i] - p.pos.x) * k, y = (q[i + 1] - p.pos.z) * k; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
          g.stroke();
        }
        g.setLineDash([]);
        g.fillStyle = ln.col; g.strokeStyle = INK; g.lineWidth = 2 / scale;
        g.beginPath(); g.arc((q[0] - p.pos.x) * k, (q[1] - p.pos.z) * k, 5 / scale, 0, 7); g.fill(); g.stroke();
      }
      for (const l of near.high) {
        for (const [w, col] of [[l.kind === 'bridge' ? 9 : 6, INK], [l.kind === 'bridge' ? 5 : 2.6, MARK.high]] as [number, string][]) {
          g.strokeStyle = col; g.lineWidth = w / scale;
          g.beginPath(); g.moveTo((l.a.x - p.pos.x) * k, (l.a.z - p.pos.z) * k); g.lineTo((l.b.x - p.pos.x) * k, (l.b.z - p.pos.z) * k); g.stroke();
        }
      }
      if (this.fogMap) g.drawImage(this.fogMap, -(p.pos.x + this.half) * k, -(p.pos.z + this.half) * k);
      const u = 1 / scale, lim = span * 0.6;
      for (const o of near.marks) {
        if (Math.abs(o.x - p.pos.x) > lim || Math.abs(o.z - p.pos.z) > lim || !o.on() || !this.known(o.x, o.z)) continue;
        this.upright(g, (o.x - p.pos.x) * k, (o.z - p.pos.z) * k, s.camera.yaw, u, o.key, o.draw);
      }
      for (const o of this.extras.skaters?.() ?? []) {
        if (Math.abs(o.x - p.pos.x) > span * 0.6 || Math.abs(o.z - p.pos.z) > span * 0.6 || !this.known(o.x, o.z)) continue;
        this.upright(g, (o.x - p.pos.x) * k, (o.z - p.pos.z) * k, s.camera.yaw, 1 / scale, `skater ${o.col}`, (g) => drawSkater(g, 0, 0, 1.1, o.col));
      }
      for (const o of this.extras.radios?.() ?? []) {
        if (Math.abs(o.x - p.pos.x) > span * 0.6 || Math.abs(o.z - p.pos.z) > span * 0.6 || !this.known(o.x, o.z)) continue;
        this.upright(g, (o.x - p.pos.x) * k, (o.z - p.pos.z) * k, s.camera.yaw, 1 / scale, 'radio', (g) => drawRadio(g, 0, 0, 1.35, MARK.radio));
      }
      for (const o of this.extras.photos?.() ?? []) {
        if (Math.abs(o.x - p.pos.x) > span * 0.6 || Math.abs(o.z - p.pos.z) > span * 0.6 || !this.known(o.x, o.z)) continue;
        this.upright(g, (o.x - p.pos.x) * k, (o.z - p.pos.z) * k, s.camera.yaw, 1 / scale, 'photo', (g) => drawPhoto(g, 0, 0, 1.35));
      }
      // (at the very rim of the square: an arrow out)
      for (const o of this.extras.ways?.() ?? []) { if (Math.abs(o.x - p.pos.x) > span * 0.6 || Math.abs(o.z - p.pos.z) > span * 0.6) continue; g.save(); g.translate((o.x - p.pos.x - o.nx * 8) * k, (o.z - p.pos.z - o.nz * 8) * k); g.scale(1 / scale, 1 / scale); drawArrow(g, 0, 0, 2.4, Math.atan2(o.nz, o.nx), WAYS[o.side]); g.restore(); }
      for (const o of this.shopsKnown(s)) {
        if (Math.abs(o.x - p.pos.x) > span * 0.6 || Math.abs(o.z - p.pos.z) > span * 0.6) continue;
        this.upright(g, (o.x - p.pos.x) * k, (o.z - p.pos.z) * k, s.camera.yaw, 1 / scale, `shop ${o.col} ${o.glyph}`, (g) => drawShop(g, 0, 0, 1.5, o.col, o.glyph));
      }
    }
    g.restore();
    // the waypoint: a flag where it is if it's on the minimap, and an arrow round the rim pointing at it
    const goal = this.extras.goal?.(p.pos), W0 = this.waypoint;
    for (const wp of [goal, W0]) if (wp && this.mapBase) {
      const col = wp === goal ? goal!.col : MARK.flag;
      const span = 360, rot = -(Math.PI - s.camera.yaw), dx = wp.x - p.pos.x, dz = wp.z - p.pos.z;
      const sx = dx * Math.cos(rot) - dz * Math.sin(rot), sy = dx * Math.sin(rot) + dz * Math.cos(rot);
      const px = W / span, d = Math.hypot(dx, dz), R = W / 2 - 10, a = Math.atan2(sy, sx);
      g.save(); g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2); g.clip();
      if (d * px < R - 20) { if (wp === goal) drawFavour(g, W / 2 + sx * px, W / 2 + sy * px, 2, col); else drawFlag(g, W / 2 + sx * px, W / 2 + sy * px, 2.2); }
      g.restore();
      if (wp === goal && d * px < R - 20) continue;
      // pulse a little so it catches the eye
      const pulse = 1 + 0.08 * Math.sin(performance.now() / 160);
      drawArrow(g, W / 2 + Math.cos(a) * R, W / 2 + Math.sin(a) * R, 2.6 * pulse, a, col);
      const t = d >= 1000 ? `${(d / 1000).toFixed(1)}km` : `${Math.round(d)}m`, tr = R - 62;
      g.font = 'bold 30px Bungee, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.lineWidth = 7; g.strokeStyle = INK; g.fillStyle = '#fffbe0';
      g.strokeText(t, W / 2 + Math.cos(a) * tr, W / 2 + Math.sin(a) * tr); g.fillText(t, W / 2 + Math.cos(a) * tr, W / 2 + Math.sin(a) * tr);
    }
    // PAINT RADAR: the nearest open walls and cans beyond the rim, as little markers on it
    const gr2 = this.graffiti;
    if (gr2 && this.extras.radar?.() && this.mapBase) {
      const span = 360, rot = -(Math.PI - s.camera.yaw), R = W / 2 - 14, px = W / span;
      if (s.time < this.radarAt || s.time > this.radarAt + 0.25) {
        this.radarAt = s.time;
        const far: { x: number; z: number; d: number; col: string }[] = [];
        for (const sp of gr2.spots) if (!sp.tagged && !unseen(sp.room)) far.push({ x: sp.c.x, z: sp.c.z, d: Math.hypot(sp.c.x - p.pos.x, sp.c.z - p.pos.z), col: MARK[sp.kind] });
        for (const c of gr2.cans) if (c.away <= 0 && !unseen(c.room)) far.push({ x: c.pos.x, z: c.pos.z, d: Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z), col: MARK.can });
        this.radar = far.filter((o) => o.d * px > R - 6).sort((a, b) => a.d - b.d).slice(0, 8);
      }
      const out = this.radar;
      const pulse = 0.85 + 0.15 * Math.sin(performance.now() / 220);
      for (const o of out) {
        const dx = o.x - p.pos.x, dz = o.z - p.pos.z;
        const sx = dx * Math.cos(rot) - dz * Math.sin(rot), sy = dx * Math.sin(rot) + dz * Math.cos(rot), a = Math.atan2(sy, sx);
        // nearer ones bigger
        const sz = (1.5 - Math.min(0.7, o.d / 1200)) * pulse;
        g.save(); g.translate(W / 2 + Math.cos(a) * R, W / 2 + Math.sin(a) * R); g.rotate(a);
        g.beginPath(); g.moveTo(7 * sz, 0); g.lineTo(-6 * sz, -7 * sz); g.lineTo(-6 * sz, 7 * sz); g.closePath();
        g.fillStyle = o.col; g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke(); g.restore();
      }
    }
    // the edge of the world
    g.strokeStyle = '#14082b'; g.lineWidth = 8; g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2); g.stroke();
    // you
    drawYou(g, W / 2, W / 2, 1.5, -(p.facing - s.camera.yaw), false);
    // north marker
    const na = -Math.PI / 2 + s.camera.yaw - Math.PI, nr = W / 2 - 26;
    g.fillStyle = '#ff2e88'; g.font = 'bold 26px Bungee, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', W / 2 + Math.cos(na) * nr, W / 2 + Math.sin(na) * nr);
  }
}
