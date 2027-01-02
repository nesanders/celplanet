import type { MapData, Area, Road } from '../geo/mapdata';
import { pointInRing, bounds, Pts, segDist } from '../geo/geom';
import { mulberry32 } from '../core/math';
import { paintCover, COVER_COLS, type LandCover } from './landcover';

// What the ground is painted with: streets, pavements, parks, markings, for any window of the square. No
// three.js in here, and no page: the sharp tiles round the skater are painted by a worker (groundworker.ts),
// so that a phone's busy moments don't land on the thread the game runs on.

export const PAINT = {
  grass: '#8fd16a', grassDark: '#6dbb55', park: '#7fd35f', wood: '#3f9a52', sand: '#f2dc9a', paving: '#d9d0c2', pavingDark: '#c6bcae',
  asphalt: '#5b607c', asphaltLight: '#656a86', sidewalk: '#ece3d2', curb: '#fffaf0', marking: '#fffbe8', yellow: '#ffd34d',
  parking: '#5a5f7a', plaza: '#efe3cc', pitch: '#5fc45a', school: '#ead7a8', industrial: '#b9b3b8', railway: '#9a8f88',
  water: '#2b7fd6', farmland: '#c9d97a', footway: '#f4e6c8', cycle: '#e0897a', steps: '#f7f0e0', shadow: 'rgba(40,20,90,0.30)',
};

/** something to paint on, on the page or off it */
export function sheet(w = 1, h = 1): HTMLCanvasElement {
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement;
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
/** one colour some way towards another, as light mixes */
function blend(a: string, b: string, t: number): string {
  const at = (s: string, i: number) => { const c = parseInt(s.slice(1 + i * 2, 3 + i * 2), 16) / 255; return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4); };
  return '#' + [0, 1, 2].map((i) => { const x = at(a, i), c = x + (at(b, i) - x) * t, v = c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055; return Math.round(Math.max(0, Math.min(255, v * 255))).toString(16).padStart(2, '0'); }).join('');
}
/** writing on the ground, a hundred high, its middle at nought */
export function letters(g: CanvasRenderingContext2D, str: string, col: string) { g.fillStyle = col; g.font = '100px "Rubik Mono One", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(str, 0, 36); }

/** Paints a square window of the ground (x0..x0+span, z0..z0+span) into a size x size canvas. */
export class GroundPainter {
  readonly c: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly k: number;
  constructor(public x0: number, public z0: number, public span: number, public size: number, canvas?: HTMLCanvasElement) {
    this.c = canvas ?? sheet();
    this.c.width = this.c.height = size;
    this.g = this.c.getContext('2d')!;
    this.k = size / span;
  }
  px(x: number) { return (x - this.x0) * this.k; }
  pz(z: number) { return (z - this.z0) * this.k; }
  /** does a box (grown by m metres) touch the window? */
  sees(b: { minX: number; maxX: number; minZ: number; maxZ: number }, m = 0) {
    return b.maxX + m >= this.x0 && b.minX - m <= this.x0 + this.span && b.maxZ + m >= this.z0 && b.minZ - m <= this.z0 + this.span;
  }
  ring(r: Pts) {
    const g = this.g;
    g.moveTo(this.px(r[0]), this.pz(r[1]));
    for (let i = 2; i < r.length; i += 2) g.lineTo(this.px(r[i]), this.pz(r[i + 1]));
    g.closePath();
  }
  poly(a: { outer: Pts; holes: Pts[] }, fill: string | CanvasPattern) {
    const g = this.g;
    g.beginPath();
    this.ring(a.outer);
    for (const h of a.holes) this.ring(h);
    g.fillStyle = fill;
    g.fill('evenodd');
  }
  line(p: Pts, width: number, color: string | CanvasPattern, dash?: number[], cap: CanvasLineCap = 'round') {
    const g = this.g;
    g.beginPath();
    g.moveTo(this.px(p[0]), this.pz(p[1]));
    for (let i = 2; i < p.length; i += 2) g.lineTo(this.px(p[i]), this.pz(p[i + 1]));
    g.lineWidth = Math.max(1, width * this.k);
    g.strokeStyle = color;
    g.lineCap = cap; g.lineJoin = 'round';
    g.setLineDash(dash ? dash.map((d) => d * this.k) : []);
    g.stroke();
    g.setLineDash([]);
  }
}

/** paving (2), cobbles (3) and gravel (4) as world-anchored fills */
function surfacePatterns(g: CanvasRenderingContext2D, P: GroundPainter, k: number): Record<2 | 3 | 4, CanvasPattern> {
  const at = (p: CanvasPattern, metres: number, px: number) => { p.setTransform(new DOMMatrix().translate(P.px(0), P.pz(0)).scale((metres * k) / px)); return p; };
  // slabs: 0.6 m squares in a warm grey
  const slabs = pattern((c, s) => {
    c.fillStyle = '#d9cfc0'; c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(90,70,60,0.35)'; c.lineWidth = 1.5;
    for (let i = 0; i <= s; i += s / 2) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, s); c.moveTo(0, i); c.lineTo(s, i); c.stroke(); }
  }, 32, g);
  // setts: rows of small stones, every other row offset, dark joints
  const setts = pattern((c, s) => {
    c.fillStyle = '#6a6472'; c.fillRect(0, 0, s, s);
    const rows = 6, w = s / 5;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 6; i++) {
      const x = i * w + (r % 2 ? w / 2 : 0), y = (r * s) / rows;
      c.fillStyle = ['#a49cab', '#968ea0', '#b0a8b4', '#8c8496'][(r * 7 + i * 3 + 8) % 4];
      c.beginPath(); c.roundRect(x + 1, y + 1, w - 2, s / rows - 2, 2.5); c.fill();
    }
  }, 48, g);
  // gravel: flat tan with a scatter of pebbles
  const gravel = pattern((c, s) => {
    c.fillStyle = '#cdb48c'; c.fillRect(0, 0, s, s);
    let h = 7;
    const next = (m: number) => (h = (h * 16807) % 2147483647) % m;
    for (let i = 0; i < 9; i++) { const x = 4 + next(s - 8), y = 4 + next(s - 8), q = 1.6 + next(10) / 6; c.fillStyle = i % 3 ? '#ab9068' : '#e6d4ae'; c.beginPath(); c.ellipse(x, y, q * 1.3, q, next(6), 0, 7); c.fill(); }
  }, 48, g);
  return { 2: at(slabs, 1.2, 32), 3: at(setts, 0.9, 48), 4: at(gravel, 2.2, 48) };
}

function pattern(draw: (g: CanvasRenderingContext2D, s: number) => void, s: number, g0: CanvasRenderingContext2D) {
  const c = sheet(s, s);
  draw(c.getContext('2d')!, s);
  return g0.createPattern(c, 'repeat')!;
}

/** what of a map the ground's painted from (this much of it goes to the worker: groundworker.ts) */
export type GroundMap = Pick<MapData, 'half' | 'snow' | 'areas' | 'cliffInk' | 'playPaint' | 'venueInk' | 'waterlines' | 'pois'> & { buildings: Pick<MapData['buildings'][number], 'outer' | 'area' | 'kind' | 'part' | 'height'>[] };
export interface InkOpts { /** paint the buildings' shadows on the ground (there's no real sunlight, sunlight.ts) */ cast?: boolean; sunDir: { x: number; y: number; z: number }; roofOf: (i: number) => number; cover?: LandCover }

const boxCache = new WeakMap<object, { minX: number; maxX: number; minZ: number; maxZ: number }>();
/** downtown cells: 25 m, paved where buildings cover this share of the ground round them */
const URBAN_CELL = 25, URBAN_COVER = 0.3, URBAN_PACKED = 0.5;
export const bbox = (o: object, p: Pts) => { let b = boxCache.get(o); if (!b) boxCache.set(o, b = bounds(p)); return b; };

/**
 * Everything painted on the ground, for any window of it: the whole square once at load (the far
 * texture), and small high-resolution tiles around the skater as they go (see NearGround).
 * Painting is a generator so tiles can be spread over several frames.
 */
export class GroundInk {
  readonly car: Road[];
  readonly foot: Road[];
  /** the land cover for the whole square, painted once (or brought ready) */
  coverC: CanvasImageSource & { width: number } | null = null;
  /** centres of the 25 m cells that are downtown (see urban()) */
  urbanC: Float32Array | null = null;
  /** how dry it is, 0 to 1 */
  arid = 0;
  /** writing on the ground, ready drawn (a worker hasn't the letters) */
  words: Map<object, { pic: CanvasImageSource; w: number; h: number; x: number; y: number }> | null = null;
  constructor(readonly md: GroundMap, roadsOnGround: Road[], readonly opts: InkOpts) {
    this.arid = opts.cover?.clim.arid ?? 0;
    this.car = roadsOnGround.filter((r) => r.car).sort((a, b) => a.width - b.width);
    this.foot = roadsOnGround.filter((r) => !r.car && !r.airside);
  }

  /**
   * Downtown: where buildings cover a good share of the ground round about, what's between them
   * and the street is paved (Wabash Avenue, Nathan Road, the Dotonbori promenade), not lawn. Lawns
   * and parks the map draws are painted on top as before; leafy streets of houses stay green.
   */
  urban(): Float32Array {
    if (this.urbanC) return this.urbanC;
    const { md } = this, half = md.half, C = URBAN_CELL, G = Math.ceil((half * 2) / C);
    // blocks, and everything (a medina, Lagos Island, a hutong: small buildings packed so tight
    // there's no room left for a garden)
    const cov = new Float32Array(G * G), all = new Float32Array(G * G);
    const ci = (v: number) => Math.max(0, Math.min(G - 1, Math.floor((v + half) / C)));
    for (const b of md.buildings) {
      if (b.part) continue;
      // only blocks count: rows of houses keep their back gardens
      const block = !(/^(house|detached|semidetached_house|terrace|bungalow|garage|garages|shed|hut|cabin|static_caravan)$/.test(b.kind) || (b.height < 11 && b.area < 400));
      // spread over the cells the footprint's box spans, so a big block counts where it stands
      const bb = bbox(b, b.outer), i0 = ci(bb.minX), i1 = ci(bb.maxX), j0 = ci(bb.minZ), j1 = ci(bb.maxZ);
      const share = b.area / ((i1 - i0 + 1) * (j1 - j0 + 1) * C * C);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { all[j * G + i] += share; if (block) cov[j * G + i] += share; }
    }
    const out: number[] = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      // coverage over the 75 m round the cell, the cell itself counting double
      let s = cov[j * G + i], sa = all[j * G + i], w = 1;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= G || jj >= G) continue;
        s += cov[jj * G + ii]; sa += all[jj * G + ii]; w++;
      }
      if (s / w >= URBAN_COVER || sa / w >= URBAN_PACKED) out.push(-half + (i + 0.5) * C, -half + (j + 0.5) * C);
    }
    return (this.urbanC = new Float32Array(out));
  }

  *paint(P: GroundPainter): Generator<void> {
    const { md, opts, car, foot } = this;
    const g = P.g, k = P.k, half = md.half;
    const full = P.span >= half * 2 - 1;
    // base: the land cover (grass, or snow, rock, sand… by altitude, slope and climate)
    if (this.coverC || (opts.cover && !opts.cover.plain)) {
      if (opts.cover && (full || !this.coverC)) { const it = paintCover(g, P.size, half, opts.cover); let r = it.next(); while (!r.done) { if (full) yield; r = it.next(); } this.coverC = r.value; }
      else {
        const from = this.coverC!, N = from.width, s = N / (half * 2);
        g.imageSmoothingEnabled = true;
        g.drawImage(from, (P.x0 + half) * s, (P.z0 + half) * s, P.span * s, P.span * s, 0, 0, P.size, P.size);
      }
    } else {
      g.fillStyle = PAINT.grass;
      g.fillRect(0, 0, P.size, P.size);
      // speckle so big lawns aren't flat (seeded by window, a few per 100 m2)
      const rnd = mulberry32(Math.round(P.x0 * 7 + P.z0 * 131) ^ 0x5eed);
      const n = Math.min(40000, (P.span * P.span) / 72);
      g.globalAlpha = 0.35;
      for (let i = 0; i < n; i++) {
        g.fillStyle = rnd() < 0.5 ? PAINT.grassDark : '#a5dc7c';
        g.fillRect(rnd() * P.size, rnd() * P.size, (0.8 + rnd() * 5) * k, (0.8 + rnd() * 5) * k);
      }
      g.globalAlpha = 1;
    }
    yield;
    // downtown the ground between the buildings is paved
    const paving = md.snow ? '#e3eaf9' : PAINT.paving; g.fillStyle = paving;
    const urb = this.urban(), ur = URBAN_CELL * 0.75;
    for (let i = 0; i < urb.length; i += 2) {
      const x = urb[i], z = urb[i + 1];
      if (x < P.x0 - ur || x > P.x0 + P.span + ur || z < P.z0 - ur || z > P.z0 + P.span + ur) continue;
      g.beginPath(); g.arc(P.px(x), P.pz(z), ur * k, 0, Math.PI * 2); g.fill();
    }
    // paving around every building, as if the plots were paved
    let tick = 0;
    for (const b of md.buildings) {
      if (!P.sees(bbox(b, b.outer), 5)) continue;
      if (full && ++tick % 100 === 0) yield;
      g.beginPath();
      P.ring(b.outer);
      // big buildings sit in paved plots; houses get a narrow path round them and keep their lawns
      g.lineWidth = (b.area < 500 && /^(house|detached|semidetached_house|bungalow|terrace|residential|yes|garage|shed)$/.test(b.kind) ? 2.4 : 9) * k;
      g.strokeStyle = paving; g.lineJoin = 'round';
      g.stroke(); g.fill();
    }
    // plaza slabs: a 1 m grid, anchored to the world so every window agrees
    const tiles = pattern((c, s) => {
      c.fillStyle = PAINT.plaza; c.fillRect(0, 0, s, s);
      c.strokeStyle = 'rgba(120,100,80,0.25)'; c.lineWidth = 1;
      for (let i = 0; i <= s; i += s / 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, s); c.moveTo(0, i); c.lineTo(s, i); c.stroke(); }
    }, 32, g);
    tiles.setTransform(new DOMMatrix().translate(P.px(0), P.pz(0)).scale((4 * k) / 32));
    // what the surface tags say: setts and cobbles, paving slabs, gravel (anchored to the world too)
    const surf = surfacePatterns(g, P, k);
    const order: Area['kind'][] = ['farmland', 'industrial', 'school', 'railway', 'grass', 'scrub', 'wetland', 'park', 'wood', 'sand', 'rock', 'snow', 'pitch', 'parking', 'plaza', 'water'];
    // wild grass and scrub dry out with the climate, parks partly (pitches are watered)
    const arid = this.arid;
    const dry = (wet: string, parched: string, k = 1) => blend(wet, parched, k * Math.min(1, Math.max(0, (arid - 0.15) / 0.45)));
    const fill: Record<Area['kind'], string | CanvasPattern> = {
      farmland: PAINT.farmland, industrial: PAINT.industrial, school: PAINT.school, railway: PAINT.railway, grass: dry('#9bd877', '#d2c47c'), park: dry(PAINT.park, '#bcbc72', 0.75), wood: md.snow ? '#dce7f8' : PAINT.wood,
      sand: PAINT.sand, pitch: PAINT.pitch, parking: PAINT.parking, plaza: tiles, water: PAINT.water,
      rock: COVER_COLS[1][0], snow: COVER_COLS[0][0], scrub: dry('#8fae5a', '#b4ac72'), wetland: '#6fae86',
    };
    for (const kind of order) {
      if (full) yield;
      md.areas.forEach((a, ai) => {
        if (a.kind !== kind) return;
        const b = bbox(a, a.outer);
        if (!P.sees(b, 4)) return;
        P.poly(a, kind === 'plaza' && a.surface && a.surface >= 2 ? surf[a.surface as 2 | 3 | 4] : fill[kind]);
        if (kind === 'pitch') { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = Math.max(1, 0.2 * k); g.beginPath(); P.ring(a.outer); g.stroke(); }
        // dabs are seeded per area, so the far map and the near tiles put them in the same places
        const rnd = mulberry32(ai * 2654435761 + 17);
        if (kind === 'scrub' || kind === 'wetland' || kind === 'rock') {
          // low bushes, reed pools or boulders as little painted dabs
          const n = Math.min(600, ((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 30);
          const tones = kind === 'scrub' ? ['#6d9448', '#a3bf68'] : kind === 'wetland' ? ['#4f9cc4', '#8cc47a'] : [COVER_COLS[1][1], COVER_COLS[1][2]];
          for (let i = 0; i < n; i++) {
            const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
            const t = rnd(), rx = (1 + rnd() * 2) * k, rz = (0.7 + rnd() * 1.4) * k, ro = rnd() * 3;
            if (!pointInRing(x, z, a.outer)) continue;
            g.fillStyle = tones[t < 0.55 ? 0 : 1];
            g.beginPath(); g.ellipse(P.px(x), P.pz(z), rx, rz, ro, 0, Math.PI * 2); g.fill();
          }
        }
        if (kind === 'wood') {
          // painted canopy blobs
          const n = Math.min(400, ((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 40);
          for (let i = 0; i < n; i++) {
            const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
            const t = rnd(), r = (2 + rnd() * 3) * k;
            if (!pointInRing(x, z, a.outer)) continue;
            g.fillStyle = t < 0.5 ? '#2f8044' : '#4fae5e';
            g.beginPath(); g.arc(P.px(x), P.pz(z), r, 0, Math.PI * 2); g.fill();
          }
        }
      });
    }
    // the cliffs beside a waterfall are rock, whatever the map says is at the foot of them
    const rock = md.cliffInk;
    if (rock) for (let i = 0; i < rock.length; i += 2) {
      const x = rock[i], z = rock[i + 1]; if (x < P.x0 - 5 || x > P.x0 + P.span + 5 || z < P.z0 - 5 || z > P.z0 + P.span + 5) continue;
      g.fillStyle = COVER_COLS[1][((x * 0.25) ^ (z * 0.5)) & 1]; g.fillRect(P.px(x - 0.5), P.pz(z - 0.5), 5 * k, 5 * k);
    }
    // playgrounds: soft ground, and a patch under each swing and slide
    for (const a of md.playPaint?.grounds ?? []) if (P.sees(bbox(a, a.outer), 2)) { P.poly(a, a.fill); g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = Math.max(1, 0.24 * k); g.beginPath(); P.ring(a.outer); g.stroke(); }
    for (const q of md.playPaint?.pads ?? []) {
      const R = Math.hypot(q.hu, q.hv);
      if (q.x < P.x0 - R || q.x > P.x0 + P.span + R || q.z < P.z0 - R || q.z > P.z0 + P.span + R) continue;
      g.save(); g.translate(P.px(q.x), P.pz(q.z)); g.rotate(q.ang);
      g.fillStyle = q.fill; g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = Math.max(0.6, 0.12 * k);
      g.beginPath(); g.roundRect(-q.hu * k, -q.hv * k, q.hu * 2 * k, q.hv * 2 * k, Math.min(q.hu, q.hv) * 0.8 * k); g.fill(); g.stroke();
      g.restore();
    }
    // courts, skateparks, pools: marked out as each was laid out
    for (const q of md.venueInk ?? []) {
      if (q.t === 'rows') {
        const r = Math.hypot(q.hu, q.hv); if (!P.sees({ minX: q.x - r, maxX: q.x + r, minZ: q.z - r, maxZ: q.z + r })) continue;
        // (each cut to the outline by hand: a canvas clip that shape and size is far slower)
        const co = Math.cos(q.ang), si = Math.sin(q.ang), C = q.clip, m = C.length, cuts: number[] = [];
        for (let n = Math.floor(q.hv / q.gap), i = -n; i <= n; i++) {
          const v = i * q.gap; cuts.length = 0;
          let xj = C[m - 2] - q.x, zj = C[m - 1] - q.z, dj = -xj * si + zj * co - v;
          for (let e = 0; e < m; e += 2) {
            const xi = C[e] - q.x, zi = C[e + 1] - q.z, d = -xi * si + zi * co - v;
            if (d > 0 !== dj > 0) { const t = d / (d - dj), x = xi + (xj - xi) * t, z = zi + (zj - zi) * t; cuts.push(x * co + z * si); }
            xj = xi; zj = zi; dj = d;
          }
          cuts.sort((a, b) => a - b);
          for (let e = 0; e + 1 < cuts.length; e += 2) {
            const u0 = Math.max(-q.hu, cuts[e]), u1 = Math.min(q.hu, cuts[e + 1]); if (u1 - u0 < 0.05) continue;
            const ax = q.x + u0 * co - v * si, az = q.z + u0 * si + v * co, bx = q.x + u1 * co - v * si, bz = q.z + u1 * si + v * co;
            if (P.sees({ minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) }, 1)) P.line([ax, az, bx, bz], q.w, q.col, undefined, 'butt');
          }
        }
        continue;
      }
      if (q.t === 'text') {
        const r = q.h * (0.6 + q.str.length * 0.5); if (!P.sees({ minX: q.x - r, maxX: q.x + r, minZ: q.z - r, maxZ: q.z + r })) continue;
        g.save(); g.translate(P.px(q.x), P.pz(q.z)); g.rotate(q.ang + Math.PI / 2); g.scale((q.h * k * 0.72) / 72, (q.h * k) / 72);
        const pic = this.words?.get(q); if (pic) g.drawImage(pic.pic, pic.x, pic.y, pic.w, pic.h); else letters(g, q.str, q.col);
        g.restore(); continue;
      }
      const pts = q.t === 'poly' ? q.outer : q.pts;
      if (!P.sees(bbox(q, pts), 3)) continue;
      if (q.clip) { g.save(); g.beginPath(); P.ring(q.clip); g.clip(); }
      if (q.t === 'poly') P.poly({ outer: q.outer, holes: q.holes ?? [] }, q.fill);
      else if (q.closed) { g.strokeStyle = q.col; g.lineWidth = Math.max(0.7, q.w * k); g.lineJoin = 'round'; g.beginPath(); P.ring(q.pts); g.stroke(); } else P.line(q.pts, q.w, q.col, q.dash, q.round ? 'round' : 'butt');
      if (q.clip) g.restore();
    }
    for (const wl of md.waterlines) if (P.sees(bbox(wl, wl.pts), wl.width)) P.line(wl.pts, wl.width, PAINT.water);
    yield;

    // roads: sidewalks under everything, then asphalt, then markings
    const seen = (r: Road, m: number) => P.sees(bbox(r, r.pts), m);
    const carV = car.filter((r) => seen(r, r.width + 7)), footV = foot.filter((r) => seen(r, r.width + 1));
    for (const r of carV) if (r.sidewalk) P.line(r.pts, r.width + 6.2, PAINT.sidewalk);
    for (const r of carV) if (r.sidewalk) P.line(r.pts, r.width + 0.7, PAINT.curb);
    for (const r of footV) {
      const col = md.snow && !/steps|pedestrian/.test(r.cls) ? '#cfdaf0' : r.cls === 'cycleway' ? PAINT.cycle : r.cls === 'steps' ? PAINT.steps : r.cls === 'pedestrian' ? PAINT.plaza : r.cls === 'track' ? PAINT.sand : PAINT.footway;
      P.line(r.pts, r.width, col);
      if (r.cls === 'steps') P.line(r.pts, r.width * 0.9, 'rgba(120,100,80,0.45)', [0.12, 0.28], 'butt');
    }
    for (const r of carV) P.line(r.pts, r.width, r.cls === 'service' ? PAINT.asphaltLight : PAINT.asphalt);
    for (const r of [...footV, ...carV]) if (r.surface && r.surface >= 2 && !(r.surface === 2 && r.car)) P.line(r.pts, r.width * 0.96, surf[r.surface as 2 | 3 | 4]);
    for (const r of carV) {
      if (r.width < 5.5 || r.cls === 'service' || (r.surface ?? 0) >= 3) continue;
      const big = r.cls === 'motorway' || r.cls === 'trunk' || r.cls === 'primary';
      if (r.oneway === 0) P.line(r.pts, 0.18, big ? PAINT.yellow : PAINT.marking, big ? undefined : [3, 3], 'butt');
      else P.line(r.pts, 0.15, PAINT.marking, [3, 4], 'butt');
    }
    // zebra crossings at crossing nodes, across the nearest road
    for (const poi of md.pois) {
      if (poi.kind !== 'crossing') continue;
      if (poi.x < P.x0 - 10 || poi.x > P.x0 + P.span + 10 || poi.z < P.z0 - 10 || poi.z > P.z0 + P.span + 10) continue;
      let best: Road | null = null, bd = 6, ang = 0;
      for (const r of carV) {
        const p = r.pts, rb = bbox(r, p);
        if (poi.x < rb.minX - 6 || poi.x > rb.maxX + 6 || poi.z < rb.minZ - 6 || poi.z > rb.maxZ + 6) continue;
        for (let i = 0; i < p.length / 2 - 1; i++) {
          const [d] = segDist(poi.x, poi.z, p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3]);
          if (d < bd) { bd = d; best = r; ang = Math.atan2(p[i * 2 + 3] - p[i * 2 + 1], p[i * 2 + 2] - p[i * 2]); }
        }
      }
      if (!best) continue;
      g.save();
      g.translate(P.px(poi.x), P.pz(poi.z));
      g.rotate(ang);
      g.fillStyle = PAINT.marking;
      const w = best.width;
      for (let s = -w / 2 + 0.3; s < w / 2 - 0.3; s += 1.0) g.fillRect(-1.6 * k, s * k, 3.2 * k, 0.5 * k);
      g.restore();
    }
    // parking stalls
    for (const a of md.areas) if (a.kind === 'parking' && P.sees(bbox(a, a.outer))) { g.save(); g.beginPath(); P.ring(a.outer); g.clip(); const b = bbox(a, a.outer); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, 0.12 * k); for (let x = b.minX; x < b.maxX; x += 2.6) { g.beginPath(); g.moveTo(P.px(x), P.pz(b.minZ)); g.lineTo(P.px(x), P.pz(b.maxZ)); g.stroke(); } g.restore(); }
    yield;

    // cel cast shadows from the buildings, swept away from the sun
    if (opts.cast !== false) {
    const sd = opts.sunDir;
    const sl = Math.max(0.25, sd.y);
    const ox = (-sd.x / sl), oz = (-sd.z / sl);
    const reach = 90 * Math.max(Math.abs(ox), Math.abs(oz));
    g.fillStyle = PAINT.shadow;
    g.globalCompositeOperation = 'source-over';
    const sh = sheet(P.size, P.size);
    const s2 = sh.getContext('2d')!;
    s2.fillStyle = '#000';
    for (const [i, b] of md.buildings.entries()) {
      if (!P.sees(bbox(b, b.outer), reach)) continue;
      if (full && ++tick % 100 === 0) yield;
      const h = Math.min(opts.roofOf(i), 90);
      const dx = ox * h, dz = oz * h;
      const r = b.outer, n = r.length / 2;
      s2.beginPath();
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n;
        s2.moveTo(P.px(r[e * 2]), P.pz(r[e * 2 + 1]));
        s2.lineTo(P.px(r[f * 2]), P.pz(r[f * 2 + 1]));
        s2.lineTo(P.px(r[f * 2] + dx), P.pz(r[f * 2 + 1] + dz));
        s2.lineTo(P.px(r[e * 2] + dx), P.pz(r[e * 2 + 1] + dz));
        s2.closePath();
      }
      s2.fill('nonzero');
      s2.beginPath();
      for (let e = 0; e < n; e++) { const X = P.px(r[e * 2] + dx), Z = P.pz(r[e * 2 + 1] + dz); if (e) s2.lineTo(X, Z); else s2.moveTo(X, Z); }
      s2.closePath(); s2.fill();
    }
    g.globalAlpha = 0.28;
    g.drawImage(sh, 0, 0);
    g.globalAlpha = 1;
    sh.width = sh.height = 1;
    }
    // a dark contact line hugging each footprint
    g.strokeStyle = 'rgba(30,15,70,0.45)';
    g.lineWidth = Math.max(1, 0.5 * k);
    for (const b of md.buildings) { if (!P.sees(bbox(b, b.outer), 1)) continue; if (full && ++tick % 200 === 0) yield; g.beginPath(); P.ring(b.outer); g.stroke(); }
  }
}
