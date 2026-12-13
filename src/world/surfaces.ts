import type { MapData, Road, SurfaceClass } from '../geo/mapdata';
import { pointInRing, bounds } from '../geo/geom';

// How the ground skates, from the map's surface= and smoothness= tags: a coarse grid over the
// square (2 m cells, a byte each) holding the surface class of the road or plaza there (see
// surfaceClass). The skater reads it under the wheels: fresh asphalt is quick, paving hums, setts
// and cobbles rattle and slow you down, and gravel or grass barely rolls.

export const ROUGH_CELL = 2;

/** speed cap, push and coasting friction for each class (0 = unknown, as it always skated) */
export const SURFACE_FEEL: Record<SurfaceClass, { max: number; accel: number; coast: number }> = {
  0: { max: 1, accel: 1, coast: 1 },
  1: { max: 1.07, accel: 1.05, coast: 0.8 },
  2: { max: 0.95, accel: 1, coast: 1.2 },
  3: { max: 0.7, accel: 0.8, coast: 2.4 },
  4: { max: 0.45, accel: 0.6, coast: 4.5 },
};

export function buildRoughness(md: MapData, ground: Road[]): Uint8Array {
  const half = md.half, n = Math.ceil((half * 2) / ROUGH_CELL);
  const g = new Uint8Array(n * n);
  const cellOf = (v: number) => Math.floor((v + half) / ROUGH_CELL);
  // plazas first, then roads over them (cars' roads last: a cobbled side street crossing a smooth
  // avenue is smooth where they meet)
  for (const a of md.areas) {
    if (!a.surface) continue;
    const b = bounds(a.outer);
    for (let j = Math.max(0, cellOf(b.minZ)); j <= Math.min(n - 1, cellOf(b.maxZ)); j++)
      for (let i = Math.max(0, cellOf(b.minX)); i <= Math.min(n - 1, cellOf(b.maxX)); i++) {
        const x = (i + 0.5) * ROUGH_CELL - half, z = (j + 0.5) * ROUGH_CELL - half;
        if (pointInRing(x, z, a.outer)) g[j * n + i] = a.surface;
      }
  }
  // meadows and scrub drag at the wheels, a marsh barely rolls (plazas and paths over them don't)
  for (const a of md.areas) {
    const k = a.kind === 'grass' || a.kind === 'scrub' || a.kind === 'wood' ? 3 : a.kind === 'wetland' ? 4 : 0;
    if (!k) continue;
    const b = bounds(a.outer);
    for (let j = Math.max(0, cellOf(b.minZ)); j <= Math.min(n - 1, cellOf(b.maxZ)); j++)
      for (let i = Math.max(0, cellOf(b.minX)); i <= Math.min(n - 1, cellOf(b.maxX)); i++) {
        const x = (i + 0.5) * ROUGH_CELL - half, z = (j + 0.5) * ROUGH_CELL - half;
        if (!g[j * n + i] && pointInRing(x, z, a.outer) && !a.holes.some((h) => pointInRing(x, z, h))) g[j * n + i] = k;
      }
  }
  const roads = ground.slice().sort((a, b) => Number(a.car) - Number(b.car));
  for (const r of roads) {
    const p = r.pts, hw = r.width / 2;
    for (let s = 0; s + 3 < p.length; s += 2) {
      const ax = p[s], az = p[s + 1], bx = p[s + 2], bz = p[s + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const i0 = Math.max(0, cellOf(Math.min(ax, bx) - hw)), i1 = Math.min(n - 1, cellOf(Math.max(ax, bx) + hw));
      const j0 = Math.max(0, cellOf(Math.min(az, bz) - hw)), j1 = Math.min(n - 1, cellOf(Math.max(az, bz) + hw));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) * ROUGH_CELL - half, z = (j + 0.5) * ROUGH_CELL - half;
        let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= hw) g[j * n + i] = r.surface ?? 0;
      }
    }
  }
  return g;
}
