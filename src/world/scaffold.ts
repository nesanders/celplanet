import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { World, PolySurface, Rail, Oriented } from './collision';
import type { BuildingInfo } from './buildings';
import type { Batcher } from './batcher';
import type { BillboardRect } from './billboards';
import { RoadIndex, openGround } from './props';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';

// Construction scaffolding on the odd building in a built-up neighbourhood: a tube-and-plank frame
// up one street wall (a facade being cleaned, re-pointed, re-rendered), sometimes wrapped in netting.
// Only on ordinary mid-rise buildings (flats, terraces, stone blocks; not landmarks, glass towers,
// sheds or houses out in the suburbs) and only where the wall looks out over open pavement. Each
// lift is a plank deck you can land on, and each guardrail is a grind rail: a ladder of lines up
// the face to the roof. Some have a rubbish chute down into a skip on the pavement.

/** at most this many per map, and about one in this many of the buildings that could have one */
const MAX = 14, ONE_IN = 45;
/** the frame: inner standards this far off the wall, the outer ones this far, bays and lifts (m) */
const IN = 0.3, OUT = 1.45, BAY = 2.5, LIFT = 2.0, RAIL = 1.0;
const SKIPS = ['#f2b51a', '#2f7fd8', '#e0453a', '#3a8a4a'];
const NETS = ['#2f7fd8', '#3faa5a', '#e9edf2', '#2f7fd8', '#f2f2f2'];

export interface Scaffolds { count: number }

export function buildScaffolds(md: MapData, world: World, infos: BuildingInfo[], roads: RoadIndex, B: Batcher, seed: number, boards: BillboardRect[] = []): Scaffolds {
  const rnd = mulberry32(seed ^ 0x5caff01d);
  const tube = toon('#b4bac8'), plank = toon('#c8945a'), toe = toon('#f2a52a');
  const chuteA = toon('#ff7a1a', { side: THREE.DoubleSide }), chuteB = toon('#ffc21a', { side: THREE.DoubleSide }), rubble = toon('#8a7a6a');
  const nets = new Map<string, THREE.MeshToonMaterial>();
  const netOf = (c: string) => {
    let m = nets.get(c);
    if (!m) {
      m = toon(c, { transparent: true, side: THREE.DoubleSide, detail: false });
      m.opacity = 0.62; m.depthWrite = false;
      nets.set(c, m);
    }
    return m;
  };

  // who could have one, shuffled
  const cand: number[] = [];
  infos.forEach((info, i) => {
    const b = info.b;
    if (b.landmark || b.solid || b.minHeight > 0.5 || b.use || info.density < 0.3) return;
    if (!(info.facade === 'flats' || info.facade === 'stone' || (info.facade === 'house' && info.density > 0.45))) return;
    const h = info.top - info.base;
    if (h < 7 || h > 42 || b.area < 80 || b.area > 6000) return;
    cand.push(i);
  });
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const want = Math.min(MAX, Math.ceil(cand.length / ONE_IN));

  const placed: { x: number; z: number }[] = [];
  const m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), S = new THREE.Matrix4();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  /** a tube or plank from a to b: `t` thick (up, for a level one), `t2` wide (across, toward `across`) */
  const bar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, mat: THREE.Material, t2 = t, across?: [number, number]) => {
    X.set(bx - ax, by - ay, bz - az);
    const len = X.length();
    if (len < 0.01) return;
    X.divideScalar(len);
    Z.set(across ? across[0] : -X.z, 0, across ? across[1] : X.x);
    if (Z.lengthSq() < 1e-6) Z.set(1, 0, 0);
    Y.crossVectors(Z, X).normalize();
    Z.crossVectors(X, Y).normalize();
    m4.makeBasis(X, Y, Z).multiply(S.makeScale(len, t, t2)).setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    B.add(geo, mat, m4);
  };

  let count = 0;
  for (const i of cand) {
    if (count >= want) break;
    const info = infos[i], ring = info.b.outer, n = ring.length / 2;
    if (placed.some((p) => Math.hypot(p.x - info.cx, p.z - info.cz) < 90)) continue;
    // the longest street wall that has open pavement all along in front of it
    let best: { ax: number; az: number; ux: number; uz: number; nx: number; nz: number; len: number } | null = null;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 7 || (best && len <= best.len)) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      // outward: the side that isn't the building
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = uz, nz = -ux;
      if (!openGround(world, mx + nx * 1, mz + nz * 1)) { nx = -nx; nz = -nz; }
      let ok = true;
      for (let s = 0.08; s <= 0.92 && ok; s += 0.12) for (const o of [0.5, OUT + 0.3, OUT + 1.2]) {
        const x = ax + ux * len * s + nx * o, z = az + uz * len * s + nz * o;
        if (!openGround(world, x, z) || roads.clearance(x, z, true) < 0.2) { ok = false; break; }
      }
      // facing a street (not a courtyard or a back alley): a road straight out within a few metres,
      // over open ground all the way
      if (ok) {
        let street = false;
        for (let o = OUT + 1.5; o <= 16 && !street; o += 1) {
          const x = mx + nx * o, z = mz + nz * o;
          if (!openGround(world, x, z)) break;
          if (roads.clearance(x, z, true) < 0) street = true;
        }
        if (!street) ok = false;
      }
      // (not over a billboard)
      if (ok && boards.some((r) => Math.hypot(r.x - mx, r.z - mz) < r.w / 2 + len / 2 && r.ux * ux + r.uz * uz > 0.9)) ok = false;
      if (ok) best = { ax, az, ux, uz, nx, nz, len };
    }
    if (!best) continue;
    const { ux, uz, nx, nz } = best;
    // the whole wall, or a run of it
    const L = Math.min(best.len - 1, rnd() < 0.6 ? best.len - 1 : best.len * (0.45 + rnd() * 0.4));
    const bays = Math.max(2, Math.round(L / BAY)), bw = L / bays;
    const s0 = 0.5 + rnd() * (best.len - 1 - bays * bw);
    const ox = best.ax + ux * s0, oz = best.az + uz * s0;
    const at = (u: number, o: number): [number, number] => [ox + ux * u + nx * o, oz + uz * u + nz * o];
    // decks level from the highest ground along the front; standards down to the ground at each foot
    let g0 = -Infinity;
    for (let k = 0; k <= bays; k++) for (const o of [IN, OUT]) { const [x, z] = at(k * bw, o); g0 = Math.max(g0, world.terrainAt(x, z)); }
    // up to the eaves (sometimes stopping a few lifts short: the work is on the lower floors)
    const topAll = info.top - 0.6;
    const lifts = Math.max(2, Math.floor((rnd() < 0.75 ? topAll - g0 : (topAll - g0) * (0.5 + rnd() * 0.3)) / LIFT));
    const top = g0 + lifts * LIFT + RAIL + 0.15;

    for (let k = 0; k <= bays; k++) for (const o of [IN, OUT]) {
      const [x, z] = at(k * bw, o);
      bar(x, world.terrainAt(x, z), z, x, top, z, 0.07, tube);
      // base plate
      B.box(0.22, 0.04, 0.22, x, world.terrainAt(x, z) + 0.02, z, tube);
    }
    for (let l = 1; l <= lifts; l++) {
      const y = g0 + l * LIFT;
      const [ia, ib] = [at(0, IN), at(L, IN)], [oa, ob] = [at(0, OUT), at(L, OUT)];
      // ledgers under the deck, inside and out; the guardrail and mid-rail on the outside
      bar(ia[0], y - 0.08, ia[1], ib[0], y - 0.08, ib[1], 0.06, tube);
      bar(oa[0], y - 0.08, oa[1], ob[0], y - 0.08, ob[1], 0.06, tube);
      bar(oa[0], y + RAIL * 0.5, oa[1], ob[0], y + RAIL * 0.5, ob[1], 0.05, tube);
      bar(oa[0], y + RAIL, oa[1], ob[0], y + RAIL, ob[1], 0.06, tube);
      // transoms across at every standard
      for (let k = 0; k <= bays; k++) { const [a, b] = [at(k * bw, IN - 0.15), at(k * bw, OUT + 0.15)]; bar(a[0], y - 0.12, a[1], b[0], y - 0.12, b[1], 0.05, tube); }
      // the boards, and a toe board along the outside
      const [pa, pb] = [at(0, (IN + OUT) / 2), at(L, (IN + OUT) / 2)];
      bar(pa[0], y - 0.02, pa[1], pb[0], y - 0.02, pb[1], 0.05, plank, OUT - IN + 0.1, [nx, nz]);
      const [ta, tb] = [at(0, OUT - 0.04), at(L, OUT - 0.04)];
      bar(ta[0], y + 0.09, ta[1], tb[0], y + 0.09, tb[1], 0.15, toe, 0.03, [nx, nz]);
      world.add(new PolySurface([...at(0, IN - 0.05), ...at(L, IN - 0.05), ...at(L, OUT), ...at(0, OUT)], [], y + 0.03, 'scaffolding', true));
      world.addRail(new Rail(new THREE.Vector3(oa[0], y + RAIL, oa[1]), new THREE.Vector3(ob[0], y + RAIL, ob[1]), 'scaffolding', 'rail'));
      // a zig-zag brace across the outside, every few bays
      for (let k = 0; k + 1 <= bays; k += 3) {
        const [a, b] = l % 2 ? [at(k * bw, OUT + 0.06), at((k + 1) * bw, OUT + 0.06)] : [at((k + 1) * bw, OUT + 0.06), at(k * bw, OUT + 0.06)];
        bar(a[0], y - LIFT, a[1], b[0], y, b[1], 0.05, tube);
      }
    }
    // netting over the outside (on some), from the first lift up
    if (rnd() < 0.45) {
      const y0 = g0 + LIFT + 0.2, y1 = top, [mx, mz] = at(L / 2, OUT + 0.14);
      X.set(ux, 0, uz); Y.set(0, 1, 0); Z.set(nx, 0, nz);
      m4.makeBasis(X, Y, Z).setPosition(mx, (y0 + y1) / 2, mz);
      B.add(new THREE.PlaneGeometry(L + 0.3, y1 - y0), netOf(NETS[Math.floor(rnd() * NETS.length)]), m4);
    }
    // a rubbish chute from the top deck down into a skip on the pavement (on some)
    if (lifts >= 3 && rnd() < 0.55) {
      const su = rnd() < 0.5 ? Math.min(L - 1.9, 1.9) : Math.max(1.9, L - 1.9);
      const sv0 = OUT + 0.35, sv1 = sv0 + 1.8, svm = (sv0 + sv1) / 2;
      let fits = true, sg = -Infinity;
      for (const du of [-1.7, 0, 1.7]) for (const v of [sv0, sv1]) {
        const [x, z] = at(su + du, v);
        if (!openGround(world, x, z) || roads.clearance(x, z, true) < 0.1) fits = false;
        sg = Math.max(sg, world.terrainAt(x, z));
      }
      if (fits) {
        const [sx, sz] = at(su, svm), ang = Math.atan2(uz, ux);
        // the skip: sloped ends, a load of rubble, grindable rims
        const skipM = toon(SKIPS[Math.floor(rnd() * SKIPS.length)]);
        B.box(2.6, 1.2, 1.75, sx, sg + 0.6, sz, skipM, 0, -ang);
        for (const e of [-1, 1]) {
          X.set(ux, 0, uz); Y.set(0, 1, 0); Z.set(nx, 0, nz);
          const ex = sx + ux * e * 1.45, ez = sz + uz * e * 1.45;
          m4.makeBasis(X, Y, Z).multiply(S.makeRotationZ(-e * 0.45)).multiply(new THREE.Matrix4().makeScale(0.12, 1.3, 1.75)).setPosition(ex, sg + 0.62, ez);
          B.add(geo, skipM, m4);
        }
        B.box(2.9, 0.12, 1.6, sx, sg + 1.18, sz, rubble, 0, -ang);
        world.add(new Oriented(sx, sz, ang, sg, -1.45, 1.45, -0.88, 0.88, () => 1.25, 'skip'));
        for (const e of [-0.88, 0.88]) { const [a, b] = [[sx - ux * 1.45 - nx * e, sz - uz * 1.45 - nz * e], [sx + ux * 1.45 - nx * e, sz + uz * 1.45 - nz * e]]; world.addRail(new Rail(new THREE.Vector3(a[0], sg + 1.3, a[1]), new THREE.Vector3(b[0], sg + 1.3, b[1]), 'skip', 'coping')); }
        // the chute: a chain of tapered tubes hung off the top lift, a hopper at its mouth
        const [cx, cz] = at(su, OUT + 0.75), yTop = g0 + lifts * LIFT + 0.7, yBot = sg + 1.5;
        let k = 0;
        for (let y = yTop; y > yBot; y -= 0.85, k++) {
          const h = Math.min(1.0, y - yBot + 0.15);
          m4.makeTranslation(cx, y - h / 2, cz);
          B.add(new THREE.CylinderGeometry(0.36, 0.3, h, 8, 1, true), k % 2 ? chuteA : chuteB, m4);
        }
        m4.makeTranslation(cx, yTop + 0.35, cz);
        B.add(new THREE.CylinderGeometry(0.6, 0.36, 0.7, 8, 1, true), chuteA, m4);
        const [hx, hz] = at(su, OUT);
        bar(hx, yTop + 0.3, hz, cx, yTop + 0.3, cz, 0.06, tube);
        bar(hx, yTop - LIFT * 1.5, hz, cx, yTop - LIFT * 1.5, cz, 0.06, tube);
      }
    }
    placed.push({ x: info.cx, z: info.cz });
    count++;
  }
  return { count };
}
