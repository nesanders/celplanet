import { wrapAngle } from '../core/math';
import type { MapData, Road, RoadClass } from '../geo/mapdata';
import type { World } from '../world/collision';
import type { Elevation } from '../world/bridges';
import type { DensityMap } from './density';

// The rideable streets as a network: stretches of road between junctions, for the skaters who cruise
// them (the crews in gangs.ts, the boom boxes in boomboxes.ts).

/** roads a skater would cruise (no motorways, no steps, nothing too rough) */
const RIDE: Partial<Record<RoadClass, number>> = {
  pedestrian: 2.2, living_street: 2, footway: 1.4, cycleway: 1.6, residential: 1.5, unclassified: 1.1, tertiary: 1, secondary: 0.8, primary: 0.6, service: 0.4,
};

export interface Seg {
  road: Road;
  /** x, z pairs, the points' heights and their cumulative length */
  p: number[]; y: number[]; cum: number[]; len: number;
  a: number; b: number;
  /** how far to the right of the line to ride (beside the kerb on a street, middle of a path) */
  off: number;
  /** how much the streets round here draw a crowd */
  busy: number;
}

export interface Place { x: number; y: number; z: number; yaw: number }

export class Streets {
  readonly segs: Seg[] = [];
  private at = new Map<number, Seg[]>();
  /** metres of rideable street in all */
  total = 0;

  constructor(md: MapData, private world: World, el: Elevation, dens: DensityMap) { this.build(md, el, dens); this.total = this.segs.reduce((n, s) => n + s.len, 0); }

  private build(md: MapData, el: Elevation, dens: DensityMap) {
    const roads = md.roads.filter((r) => RIDE[r.cls] !== undefined && r.pts.length >= 4 && (r.surface ?? 0) <= 2);
    const use = new Map<number, number>();
    for (const r of roads) for (const n of r.nodes) if (n) use.set(n, (use.get(n) ?? 0) + 1);
    for (const r of roads) {
      const ys = el.roadY.get(r);
      const N = r.pts.length / 2;
      const cuts = [0];
      for (let i = 1; i < N - 1; i++) if (r.nodes[i] && (use.get(r.nodes[i]) ?? 0) >= 2) cuts.push(i);
      cuts.push(N - 1);
      const off = r.car ? Math.max(0.6, r.width / 2 - 1.3) : Math.min(0.7, r.width / 4);
      for (let c = 0; c < cuts.length - 1; c++) {
        const p: number[] = [], y: number[] = [], cum: number[] = [];
        for (let i = cuts[c]; i <= cuts[c + 1]; i++) {
          const x = r.pts[i * 2], z = r.pts[i * 2 + 1];
          if (p.length) cum.push(cum[cum.length - 1] + Math.hypot(x - p[p.length - 2], z - p[p.length - 1])); else cum.push(0);
          p.push(x, z); y.push(ys ? ys[i] : this.world.terrainAt(x, z));
        }
        const len = cum[cum.length - 1];
        if (len < 3 || this.indoors(p, y, cum)) continue;
        const mx = (p[0] + p[p.length - 2]) / 2, mz = (p[1] + p[p.length - 1]) / 2, k = dens.idx(mx, mz);
        const seg: Seg = { road: r, p, y, cum, len, a: r.nodes[cuts[c]], b: r.nodes[cuts[c + 1]], off, busy: 0.3 + Math.min(3, dens.far[k] + dens.poi[k] * 0.15) * (RIDE[r.cls] ?? 1) };
        this.segs.push(seg);
        for (const n of [seg.a, seg.b]) if (n) { let l = this.at.get(n); if (!l) this.at.set(n, l = []); l.push(seg); }
      }
    }
  }

  /** a path mapped through a building (a station concourse, a mall): no way through on wheels */
  private indoors(p: number[], y: number[], cum: number[]) {
    for (let i = 0; i + 1 < cum.length; i++) {
      const n = Math.max(1, Math.ceil((cum[i + 1] - cum[i]) / 4));
      for (let k = 0; k <= n; k++) {
        const u = k / n, h = y[i] + (y[i + 1] - y[i]) * u;
        if (this.world.groundAt(p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * u, p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * u, h + 1.2) > h + 3) return true;
      }
    }
    return false;
  }

  /** a stretch at random, the busier and longer the likelier (`keep`: how much each one counts, by its start) */
  pick(rnd: () => number, keep: (x: number, z: number) => number) {
    let tot = 0;
    const w = this.segs.map((s) => { const k = keep(s.p[0], s.p[1]) * s.len * s.busy; tot += k; return k; });
    let r = rnd() * tot;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0 && w[i] > 0) return this.segs[i]; }
    return null;
  }

  /** where along a segment, riding in direction dir, s metres from where we came in */
  pos(seg: Seg, dir: 1 | -1, s: number, out: { x: number; y: number; z: number; yaw: number }) {
    const t = dir === 1 ? s : seg.len - s;
    const c = seg.cum;
    let i = 0;
    while (i < c.length - 2 && c[i + 1] < t) i++;
    const u = Math.min(1, Math.max(0, (t - c[i]) / Math.max(1e-6, c[i + 1] - c[i])));
    const ax = seg.p[i * 2], az = seg.p[i * 2 + 1], bx = seg.p[i * 2 + 2], bz = seg.p[i * 2 + 3];
    let dx = (bx - ax) * dir, dz = (bz - az) * dir;
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    // keep to the right: (dx, dz) turned a quarter to the right is (-dz, dx)
    out.x = ax + (bx - ax) * u - dz * seg.off;
    out.z = az + (bz - az) * u + dx * seg.off;
    out.y = seg.y[i] + (seg.y[i + 1] - seg.y[i]) * u;
    out.yaw = Math.atan2(dx, dz);
  }

  /** the way on from the end of a stretch: mostly ahead, and toward the busier streets */
  next(rnd: () => number, g: { seg: Seg; dir: 1 | -1 }): [Seg, 1 | -1] {
    const node = g.dir === 1 ? g.seg.b : g.seg.a;
    const here = { x: 0, y: 0, z: 0, yaw: 0 };
    this.pos(g.seg, g.dir, g.seg.len - 0.01, here);
    const opts = (node ? this.at.get(node) ?? [] : []).filter((s) => s !== g.seg);
    if (!opts.length) return [g.seg, (-g.dir) as 1 | -1];
    let tot = 0;
    const o = { x: 0, y: 0, z: 0, yaw: 0 };
    const w = opts.map((s) => {
      const d: 1 | -1 = s.a === node ? 1 : -1;
      this.pos(s, d, 0.01, o);
      const turn = Math.abs(wrapAngle(o.yaw - here.yaw));
      const k = s.busy * (turn < 0.5 ? 2.5 : turn < 1.9 ? 1 : 0.25);
      tot += k; return k;
    });
    let r = rnd() * tot;
    for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return [opts[i], opts[i].a === node ? 1 : -1]; }
    return [opts[0], opts[0].a === node ? 1 : -1];
  }
}
