import { INK } from '../render/style';
import type { MapData } from '../geo/mapdata';
import type { Terrain } from '../geo/elevation';

// While a square is built, an exploded diagram of it: the layers the city is made of, stacked as
// isometric sheets that appear and fill in as each stage of the build runs (the land, then water
// and green, the streets, the buildings rising, the trees, the skate spots), and at the end fall
// together into one before the game starts.

type Ctx = CanvasRenderingContext2D;
type Item = (g: Ctx) => void;

export type Sheet = 'terrain' | 'water' | 'streets' | 'buildings' | 'trees' | 'skate';
const ORDER: Sheet[] = ['terrain', 'water', 'streets', 'buildings', 'trees', 'skate'];
const LABEL: Record<Sheet, string> = { terrain: 'TERRAIN', water: 'WATER + GREEN', streets: 'STREETS', buildings: 'BUILDINGS', trees: 'TREES', skate: 'SKATE SPOTS' };
const TINT: Record<Sheet, string> = { terrain: '#ffd400', water: '#22e4ff', streets: '#ffffff', buildings: '#ff2e88', trees: '#5cff6a', skate: '#ff6a00' };

interface Layer {
  c: HTMLCanvasElement; g: Ctx;
  items: Item[]; next: number;
  /** 0..1: shown (lifts into place and fades in) */
  on: number; active: boolean;
  /** when the layer was switched on (for its scan line) */
  t0: number;
}

const GREEN = new Set(['park', 'grass', 'wood', 'pitch', 'scrub', 'wetland', 'farmland']);
const AREA_COL: Record<string, string> = {
  water: '#3aa8ff', park: '#4fd17a', grass: '#7fe08a', wood: '#2f9e5a', pitch: '#5ccf6e', scrub: '#8fc46a', wetland: '#5bbfa0', farmland: '#d8d27a',
  sand: '#f4dc8e', plaza: '#e9e0ff', parking: '#b8b2cc', rock: '#a99fb8', snow: '#f4f8ff',
};

export class BuildViz {
  readonly canvas: HTMLCanvasElement;
  private g: Ctx;
  private layers = new Map<Sheet, Layer>();
  private md: MapData | null = null;
  private hy: (x: number, z: number) => number = () => 0;
  private ground: (x: number, z: number) => number = () => 0;
  private raf = 0;
  private running = false;
  private explode = 0;
  private target = 1;
  private fade = 1;
  private t = 0;
  private last = 0;
  private W = 0; private dpr = 1;
  /** pixels per metre, and how far a sheet's canvas reaches above the plate */
  private k = 1; private head = 0;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'buildviz hidden';
    parent.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
  }

  /** something's in front of it: nothing's drawn till there's somebody to see it */
  asleep = false;
  /** a new square: empty sheets, waiting for the map */
  begin() {
    this.stop();
    this.md = null;
    this.layers.clear();
    this.explode = 0; this.target = 1; this.fade = 1; this.t = 0;
    this.layout();
    for (const s of ORDER) {
      const [c, g] = this.sheetCanvas();
      this.layers.set(s, { c, g, items: [], next: 0, on: 0, active: false, t0: 0 });
    }
    this.canvas.classList.remove('hidden');
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      if (!this.asleep) this.tick(Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.canvas.classList.add('hidden');
    this.layers.forEach((l) => { l.c.width = l.c.height = 0; });
    this.layers.clear();
    this.md = null;
    // (these know the lie of the land: a couple of megabytes of it)
    this.hy = this.ground = () => 0;
  }

  private layout() {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    const vw = innerWidth, vh = innerHeight;
    this.canvas.width = Math.round(vw * this.dpr); this.canvas.height = Math.round(vh * this.dpr);
    // the stack: a plate (W wide, W/2 deep), headroom for tall buildings, and the gaps between sheets
    const labelRoom = vw > 700 ? 300 : 24;
    this.W = Math.max(180, Math.min(vw - labelRoom, (vh - this.reserve() - 30) / 1.37, 1100));
    this.head = this.W * 0.22;
  }

  /** room kept clear at the bottom for the loading bar and its message */
  private reserve() { return Math.max(150, innerHeight * 0.12 + 110); }

  private sheetCanvas(): [HTMLCanvasElement, Ctx] {
    const c = document.createElement('canvas');
    c.width = Math.round(this.W * this.dpr); c.height = Math.round((this.W * 0.5 + this.head + 4) * this.dpr);
    const g = c.getContext('2d')!;
    g.scale(this.dpr, this.dpr);
    g.translate(this.W / 2, this.head);
    return [c, g];
  }

  /** world (x, z, height) to a point on a sheet */
  private P(x: number, z: number, y = 0): [number, number] {
    const k = this.k;
    return [(x - z) * 0.5 * k, (x + z) * 0.25 * k + this.W * 0.25 - y * k * 0.62];
  }

  /** the map and the land are in: paint the terrain, queue every other sheet's contents */
  setData(md: MapData, terrain: Terrain) {
    if (!this.running) return;
    this.md = md;
    const half = md.half;
    this.k = this.W / (2 * half);
    const hf = terrain.hf;
    let lo = Infinity, hi = -Infinity;
    for (const v of hf.data) { if (v < lo) lo = v; if (v > hi) hi = v; }
    // the land a little exaggerated, so gentle hills still read
    const ex = Math.min(3, Math.max(1.2, 60 / Math.max(1, hi - lo)));
    this.hy = (x, z) => (hf.at(x, z) - lo) * ex;
    this.ground = (x, z) => hf.at(x, z);
    this.paintTerrain(terrain, lo, hi, ex);
    this.queueAreas(md);
    this.queueStreets(md);
    this.queueBuildings(md);
    this.queueTrees(md);
    this.activate('terrain');
  }

  /** a stage of the build has started: its sheet appears and starts filling in */
  activate(s: Sheet) {
    const l = this.layers.get(s);
    if (!l || l.active) return;
    l.active = true; l.t0 = this.t;
  }

  /** after the build: the rails and the skate spots */
  setSkate(rails: { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number } }[], spots: { x: number; z: number }[]) {
    const l = this.layers.get('skate');
    if (!l || !this.md) return;
    const items: Item[] = [];
    const byDist = rails.slice().sort((a, b) => Math.hypot(a.a.x, a.a.z) - Math.hypot(b.a.x, b.a.z));
    for (let i = 0; i < byDist.length; i += 40) {
      const chunk = byDist.slice(i, i + 40);
      items.push((g) => {
        g.strokeStyle = 'rgba(255,120,30,0.9)'; g.lineWidth = 1.1; g.lineCap = 'round';
        g.beginPath();
        for (const r of chunk) { const [ax, ay] = this.P(r.a.x, r.a.z, this.lift(r.a)); const [bx, by] = this.P(r.b.x, r.b.z, this.lift(r.b)); g.moveTo(ax, ay); g.lineTo(bx, by); }
        g.stroke();
      });
    }
    for (const s of spots) items.push((g) => {
      const [x, y] = this.P(s.x, s.z, this.hy(s.x, s.z));
      g.fillStyle = '#ffd400'; g.strokeStyle = INK; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 4, y - 9); g.arc(x, y - 10, 4, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    });
    l.items = items; l.next = 0;
    this.activate('skate');
  }

  /** draw everything that's left, then let the sheets fall together; resolves when they have */
  finish(): Promise<void> {
    if (!this.running) return Promise.resolve();
    for (const l of this.layers.values()) { l.active = true; }
    return new Promise((res) => {
      const t0 = performance.now();
      const wait = () => {
        if (!this.running) { res(); return; }
        const left = [...this.layers.values()].some((l) => l.next < l.items.length || l.on < 1);
        if (left && performance.now() - t0 < 1800) { requestAnimationFrame(wait); return; }
        this.target = 0;
        setTimeout(res, 650);
      };
      requestAnimationFrame(wait);
    });
  }

  /** a point's height on the sheet: the (exaggerated) ground plus how far it stands above the real ground */
  private lift(p: { x: number; y: number; z: number }) { return this.hy(p.x, p.z) + Math.max(0, p.y - this.ground(p.x, p.z)); }

  // ---------------------------------------------------------------------------

  private paintTerrain(terrain: Terrain, lo: number, hi: number, ex: number) {
    const l = this.layers.get('terrain')!, g = l.g, hf = terrain.hf, half = this.md!.half;
    const n = 48, step = (half * 2) / n;
    const col = (h: number, sea: boolean) => {
      if (sea) return '#2a6fd0';
      const t = (h - lo) / Math.max(1, hi - lo);
      const a = [[0, [120, 200, 120]], [0.45, [214, 205, 140]], [0.8, [190, 150, 110]], [1, [245, 245, 250]]] as [number, number[]][];
      let i = 0; while (i < a.length - 2 && t > a[i + 1][0]) i++;
      const f = Math.max(0, Math.min(1, (t - a[i][0]) / (a[i + 1][0] - a[i][0])));
      return a[i][1].map((c, j) => Math.round(c + (a[i + 1][1][j] - c) * f));
    };
    const at = (x: number, z: number) => hf.at(x, z);
    const raw = terrain.raw;
    const items: Item[] = [];
    // back to front, a row at a time (along x + z)
    for (let d = 0; d < n * 2 - 1; d++) items.push((g) => {
      for (let i = Math.max(0, d - n + 1); i <= Math.min(n - 1, d); i++) {
        const j = d - i;
        const x0 = -half + i * step, z0 = -half + j * step, x1 = x0 + step, z1 = z0 + step;
        const h00 = at(x0, z0), h10 = at(x1, z0), h11 = at(x1, z1), h01 = at(x0, z1);
        const sea = terrain.ok && raw.at(x0 + step / 2, z0 + step / 2) < -0.5;
        const shade = Math.max(-1, Math.min(1, ((h10 - h00) + (h11 - h01)) * 0.5 / step * 3 - ((h01 - h00) + (h11 - h10)) * 0.5 / step * 1.5));
        const c = col((h00 + h11) / 2, sea);
        const rgb = typeof c === 'string' ? c : `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(255, v * (1 - shade * 0.35))))).join(',')})`;
        const Y = (h: number) => (h - lo) * ex;
        const p = [this.P(x0, z0, Y(h00)), this.P(x1, z0, Y(h10)), this.P(x1, z1, Y(h11)), this.P(x0, z1, Y(h01))];
        g.fillStyle = rgb; g.strokeStyle = rgb; g.lineWidth = 0.6;
        g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (let q = 1; q < 4; q++) g.lineTo(p[q][0], p[q][1]); g.closePath(); g.fill(); g.stroke();
      }
    });
    // the two front faces of the slab
    items.push((g) => {
      const N = 32;
      for (const side of [0, 1]) {
        g.beginPath();
        for (let q = 0; q <= N; q++) {
          const s = -half + (q / N) * half * 2;
          const [x, z] = side ? [half, s] : [s, half];
          const [px, py] = this.P(x, z, (at(x, z) - lo) * ex);
          if (q) g.lineTo(px, py); else g.moveTo(px, py);
        }
        const [ex1, ey1] = side ? this.P(half, half, -14) : this.P(half, half, -14);
        const [ex0, ey0] = side ? this.P(half, -half, -14) : this.P(-half, half, -14);
        g.lineTo(ex1, ey1); g.lineTo(ex0, ey0); g.closePath();
        g.fillStyle = side ? '#5a3f8a' : '#7a5aa8'; g.fill();
        g.strokeStyle = INK; g.lineWidth = 1.2; g.stroke();
      }
    });
    l.items = items; l.next = 0;
    void g;
  }

  private ring(g: Ctx, r: number[], lift = 0) {
    for (let i = 0; i < r.length; i += 2) { const [x, y] = this.P(r[i], r[i + 1], this.hy(r[i], r[i + 1]) + lift); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  }

  private queueAreas(md: MapData) {
    const l = this.layers.get('water')!;
    const items: Item[] = [];
    const areas = md.areas.filter((a) => a.kind === 'water' || GREEN.has(a.kind) || a.kind === 'sand' || a.kind === 'plaza');
    // big ones first: the river and the park, then the patches
    const size = (r: number[]) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return (x1 - x0) * (z1 - z0); };
    areas.sort((a, b) => size(b.outer) - size(a.outer));
    for (const a of areas) items.push((g) => {
      g.fillStyle = AREA_COL[a.kind] ?? '#4fd17a';
      g.beginPath(); this.ring(g, a.outer); g.closePath();
      for (const h of a.holes) { this.ring(g, h); g.closePath(); }
      g.fill('evenodd');
      g.strokeStyle = 'rgba(20,8,43,0.35)'; g.lineWidth = 0.6; g.stroke();
    });
    for (const w of md.waterlines) items.push((g) => {
      g.strokeStyle = AREA_COL.water; g.lineCap = 'round'; g.lineJoin = 'round';
      g.lineWidth = Math.max(1, w.width * this.k * 0.7);
      g.beginPath(); this.ring(g, w.pts); g.stroke();
    });
    l.items = items;
  }

  private queueStreets(md: MapData) {
    const l = this.layers.get('streets')!;
    const roads = md.roads.slice().sort((a, b) => {
      const ca = Math.hypot(a.pts[0], a.pts[1]), cb = Math.hypot(b.pts[0], b.pts[1]);
      return ca - cb;
    });
    const items: Item[] = [];
    for (let i = 0; i < roads.length; i += 12) {
      const chunk = roads.slice(i, i + 12);
      items.push((g) => {
        g.lineCap = 'round'; g.lineJoin = 'round';
        for (const pass of [0, 1]) for (const r of chunk) {
          const major = /motorway|trunk|primary|secondary/.test(r.cls);
          const w = Math.max(r.car ? 1.2 : 0.6, r.width * this.k * 0.6);
          g.strokeStyle = pass ? (r.car ? (major ? '#ffd400' : '#ffffff') : '#ffb8e0') : INK;
          g.lineWidth = pass ? w : w + (r.car ? 1.6 : 0.8);
          g.beginPath(); this.ring(g, r.pts, r.bridge ? 6 : 0); g.stroke();
        }
      });
    }
    for (const rw of md.railways) items.push((g) => {
      g.strokeStyle = '#9a8fc0'; g.lineWidth = 1; g.setLineDash([3, 2]);
      g.beginPath(); this.ring(g, rw.pts); g.stroke(); g.setLineDash([]);
    });
    for (const c of md.coasters) items.push((g) => {
      for (const [w, col] of [[2.6, INK], [1.3, '#ff7ac0']] as [number, string][]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); this.ring(g, c.pts, 9); g.stroke(); }
    });
    l.items = items;
  }

  private queueBuildings(md: MapData) {
    const l = this.layers.get('buildings')!;
    const items: Item[] = [];
    // back to front, so nearer blocks paint over farther ones
    const bs = md.buildings.map((b) => {
      let cx = 0, cz = 0; const r = b.outer, n = r.length / 2;
      for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; }
      return { b, cx: cx / n, cz: cz / n };
    }).sort((a, b) => (a.cx + a.cz) - (b.cx + b.cz));
    const COLS = ['#ff9de0', '#ffd6f0', '#c9b8ff', '#ffe3a8', '#b8f0ff'];
    for (let i = 0; i < bs.length; i += 25) {
      const chunk = bs.slice(i, i + 25);
      items.push((g) => {
        for (const { b, cx, cz } of chunk) {
          const base = this.hy(cx, cz), r = b.outer, h0 = base + b.minHeight, h1 = base + b.height;
          const col = COLS[(Math.abs(Math.round(cx * 7 + cz * 13))) % COLS.length];
          // walls that face the viewer (+x or +z), then the roof
          g.lineWidth = 0.5; g.strokeStyle = INK;
          for (let q = 0; q < r.length; q += 2) {
            const ax = r[q], az = r[q + 1], bx = r[(q + 2) % r.length], bz = r[(q + 3) % r.length];
            const nx = bz - az, nz = -(bx - ax);
            const facing = nx + nz; // toward the viewer (+x +z) or away, for either winding
            const [p0x, p0y] = this.P(ax, az, h0), [p1x, p1y] = this.P(bx, bz, h0), [p2x, p2y] = this.P(bx, bz, h1), [p3x, p3y] = this.P(ax, az, h1);
            g.fillStyle = Math.abs(nx) > Math.abs(nz) ? '#8a5ab8' : '#6a3f98';
            if (Math.abs(facing) < 1e-6) continue;
            g.beginPath(); g.moveTo(p0x, p0y); g.lineTo(p1x, p1y); g.lineTo(p2x, p2y); g.lineTo(p3x, p3y); g.closePath(); g.fill(); g.stroke();
          }
          g.fillStyle = col;
          g.beginPath();
          for (let q = 0; q < r.length; q += 2) { const [x, y] = this.P(r[q], r[q + 1], h1); if (q) g.lineTo(x, y); else g.moveTo(x, y); }
          g.closePath(); g.fill(); g.stroke();
        }
      });
    }
    l.items = items;
  }

  private queueTrees(md: MapData) {
    const l = this.layers.get('trees')!;
    const pts: [number, number][] = md.pois.filter((p) => p.kind === 'tree').map((p) => [p.x, p.z]);
    // and a scatter through the woods and parks, as the builder plants them
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (const a of md.areas) {
      if (a.kind !== 'wood' && a.kind !== 'park') continue;
      const r = a.outer; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
      const n = Math.min(120, Math.round(((x1 - x0) * (z1 - z0)) / (a.kind === 'wood' ? 900 : 2500)));
      for (let i = 0; i < n; i++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (inRing(r, x, z)) pts.push([x, z]); }
    }
    pts.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    const items: Item[] = [];
    for (let i = 0; i < pts.length; i += 60) {
      const chunk = pts.slice(i, i + 60);
      items.push((g) => {
        for (const [x, z] of chunk) {
          const [px, py] = this.P(x, z, this.hy(x, z));
          const rr = Math.max(1.6, 4 * this.k * 1.5);
          g.fillStyle = INK; g.fillRect(px - 0.6, py - rr * 1.6, 1.2, rr * 1.6);
          g.fillStyle = '#3fcf6a'; g.strokeStyle = INK; g.lineWidth = 0.7;
          g.beginPath(); g.arc(px, py - rr * 1.8, rr, 0, 7); g.fill(); g.stroke();
        }
      });
    }
    l.items = items;
  }

  // ---------------------------------------------------------------------------

  private tick(dt: number) {
    this.t += dt;
    // fill the active sheets a few items at a time, inside a small time budget
    const t0 = performance.now();
    let budget = this.target === 0 ? 14 : 6;
    for (const s of ORDER) {
      const l = this.layers.get(s)!;
      if (!l.active) continue;
      l.on = Math.min(1, l.on + dt * 2.5);
      while (l.next < l.items.length && performance.now() - t0 < budget) { l.items[l.next++](l.g); }
    }
    if (this.target === 0) budget = 0;
    this.explode += (this.target - this.explode) * Math.min(1, dt * (this.target ? 3 : 7));
    this.draw();
  }

  private draw() {
    const g = this.g, W = this.W, dpr = this.dpr;
    const vw = this.canvas.width / dpr, vh = this.canvas.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, vw, vh);
    // a dark wash over the globe
    const bg = g.createRadialGradient(vw / 2, vh * 0.45, 0, vw / 2, vh * 0.45, Math.max(vw, vh) * 0.7);
    bg.addColorStop(0, 'rgba(36,18,80,0.9)'); bg.addColorStop(1, 'rgba(10,4,26,0.96)');
    g.fillStyle = bg; g.fillRect(0, 0, vw, vh);
    const gap = W * 0.13 * this.explode;
    const stackH = W * 0.5 + this.head + gap * (ORDER.length - 1);
    const left = (vw - W) / 2 - (vw > 700 ? 80 : 0);
    const bottom = Math.max(stackH + 20, vh - this.reserve() - 10);
    ORDER.forEach((s, i) => {
      const l = this.layers.get(s)!;
      const lift = (1 - easeOut(l.on)) * 30;
      const top = bottom - (W * 0.5 + this.head) - i * gap - lift;
      const a = l.on;
      if (a <= 0) {
        // an empty sheet still to come: just its outline
        this.plate(g, left, top, `rgba(255,255,255,${0.18 + 0.12 * Math.sin(this.t * 3 - i * 0.7)})`, null);
        return;
      }
      g.globalAlpha = a;
      this.plate(g, left, top, TINT[s], i === 0 ? null : 'rgba(255,255,255,0.05)');
      g.drawImage(l.c, left, top, W, l.c.height / dpr);
      // the scan line while the sheet fills
      if (l.next < l.items.length && l.items.length) {
        const f = l.next / l.items.length;
        const [ax, ay] = [left + W / 2 + (-0.5 + f) * W * 0.5 - W * 0.25, top + this.head + W * 0.25 * f];
        void ax; void ay;
        g.strokeStyle = TINT[s]; g.lineWidth = 2; g.globalAlpha = a * 0.8;
        const y0 = top + this.head, k = f;
        // a line across the diamond, sweeping from the back corner to the front one
        g.beginPath();
        g.moveTo(left + W * (0.5 - 0.5 * Math.min(1, k * 2) + Math.max(0, k * 2 - 1) * 0.5), y0 + W * 0.25 * Math.min(1, k * 2) + Math.max(0, k * 2 - 1) * W * 0.25);
        g.lineTo(left + W * (0.5 + 0.5 * Math.min(1, k * 2) - Math.max(0, k * 2 - 1) * 0.5), y0 + W * 0.25 * Math.min(1, k * 2) + Math.max(0, k * 2 - 1) * W * 0.25);
        g.stroke();
      }
      g.globalAlpha = 1;
      // its label, off the right-hand corner
      if (this.explode > 0.05) {
        g.globalAlpha = a * Math.min(1, this.explode * 1.5);
        const cx = left + W, cy = top + this.head + W * 0.25;
        const wide = vw > 700;
        g.font = `${wide ? 14 : 10}px "Rubik Mono One", sans-serif`;
        g.textBaseline = 'middle';
        const done = l.items.length > 0 && l.next >= l.items.length;
        const txt = LABEL[s] + (done ? ' ✓' : '');
        if (wide) {
          g.strokeStyle = TINT[s]; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx + 4, cy); g.lineTo(cx + 30, cy); g.stroke();
          g.textAlign = 'left'; g.lineWidth = 4; g.strokeStyle = INK; g.strokeText(txt, cx + 36, cy); g.fillStyle = TINT[s]; g.fillText(txt, cx + 36, cy);
        } else {
          g.textAlign = 'right'; g.lineWidth = 3; g.strokeStyle = INK; g.strokeText(txt, cx - 2, cy - 10); g.fillStyle = TINT[s]; g.fillText(txt, cx - 2, cy - 10);
        }
        g.globalAlpha = 1;
      }
    });
  }

  /** a sheet's diamond outline (and a faint glass fill) */
  private plate(g: Ctx, left: number, top: number, edge: string, fill: string | null) {
    const W = this.W, y0 = top + this.head;
    g.beginPath(); g.moveTo(left + W / 2, y0); g.lineTo(left + W, y0 + W * 0.25); g.lineTo(left + W / 2, y0 + W * 0.5); g.lineTo(left, y0 + W * 0.25); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    g.strokeStyle = edge; g.lineWidth = 1.2; g.setLineDash(fill ? [] : [5, 4]); g.stroke(); g.setLineDash([]);
  }
}

function easeOut(t: number) { return 1 - (1 - t) * (1 - t); }
function inRing(r: number[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
