import type { MapData } from '../geo/mapdata';
import type { BuildingInfo } from '../world/buildings';

// How busy is each bit of the square mile? OSM has no head counts, so estimate from what's built:
// floor area per hectare (from footprints x storeys), shops/food/stations nearby, and the road
// class. Crowds and traffic are spawned in proportion, so Shibuya heaves and suburbs stay sleepy.

export class DensityMap {
  readonly cell = 50;
  readonly n: number;
  /** floor-area ratio per cell (floor area / land area) */
  readonly far: Float32Array;
  /** points of interest per cell (shops, food, stations count extra) */
  readonly poi: Float32Array;
  /** overall floor-area ratio of the square: how urban the place is */
  readonly urban: number;

  constructor(private md: MapData, infos: BuildingInfo[]) {
    this.n = Math.ceil((md.half * 2) / this.cell);
    const N = this.n * this.n;
    this.far = new Float32Array(N);
    this.poi = new Float32Array(N);
    let total = 0;
    for (const b of infos) {
      const floors = Math.max(1, b.height / 3.2);
      const fa = b.b.area * floors;
      total += fa;
      this.far[this.idx(b.cx, b.cz)] += fa;
    }
    for (let i = 0; i < N; i++) this.far[i] /= this.cell * this.cell;
    for (const p of md.pois) {
      // street furniture (hydrants, bollards, benches…) draws nobody
      const w = p.kind === 'station' ? 12 : p.kind === 'shop' || p.kind === 'food' ? 1 : p.kind === 'bus' ? 2 : p.kind === 'tourism' ? 2 : (p.kind === 'amenity' && !/^(fire_hydrant|bollard|bench|waste_basket|post_box|bicycle_parking|vending_machine|telephone|recycling|waste_disposal)$/.test(p.sub ?? '')) || p.kind === 'office' ? 0.6 : 0;
      if (w) this.poi[this.idx(p.x, p.z)] += w;
    }
    // smear a little so a busy block spills onto the next street
    const blur = (a: Float32Array) => {
      const b = new Float32Array(N);
      for (let z = 0; z < this.n; z++) for (let x = 0; x < this.n; x++) {
        let s = 0, w = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, zz = z + dz;
          if (xx < 0 || zz < 0 || xx >= this.n || zz >= this.n) continue;
          const k = dx === 0 && dz === 0 ? 2 : 1;
          s += a[xx + zz * this.n] * k; w += k;
        }
        b[x + z * this.n] = s / w;
      }
      a.set(b);
    };
    blur(this.far); blur(this.poi);
    this.urban = total / ((md.half * 2) ** 2);
  }

  /** 1 in the sticks to 3 in the densest downtowns: how many more things to find (tag spots, cans, ladders) */
  get richness() { return 1 + 2 * Math.max(0, Math.min(1, (this.urban - 0.6) / 2.4)); }

  idx(x: number, z: number) {
    const n = this.n, h = this.md.half;
    const gx = Math.min(n - 1, Math.max(0, Math.floor((x + h) / this.cell)));
    const gz = Math.min(n - 1, Math.max(0, Math.floor((z + h) / this.cell)));
    return gx + gz * n;
  }

  /** relative foot traffic at a point (≈0.05 empty suburb .. 3+ for a station square) */
  foot(x: number, z: number) {
    const i = this.idx(x, z);
    return 0.05 + Math.min(2.5, this.far[i] * 0.55) + Math.min(3, this.poi[i] * 0.25);
  }

  /** relative vehicle traffic at a point (0.3 .. 1.3) */
  cars(x: number, z: number) {
    const i = this.idx(x, z);
    return 0.3 + Math.min(1, this.far[i] * 0.3);
  }
}
