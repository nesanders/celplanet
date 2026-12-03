import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from '../render/toon';

// Low-poly vehicles and people, built from boxes and cylinders with baked vertex colours so a whole
// fleet (or crowd) is a handful of instanced draw calls. Painted parts are white in the geometry and
// take their colour per instance; fixed parts (glass, tyres, lights) live in a second mesh.

type Part = { g: THREE.BufferGeometry; c: number };
function bake(parts: Part[]): THREE.BufferGeometry {
  const gs = parts.map(({ g, c }) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    const col = new THREE.Color(c);
    const cnt = n.getAttribute('position').count;
    const arr = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return n;
  });
  const m = mergeGeometries(gs)!;
  m.computeBoundingSphere();
  return m;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
};
const wheel = (r: number, w: number, x: number, z: number) => new THREE.CylinderGeometry(r, r, w, 10).rotateZ(Math.PI / 2).translate(x, r, z);

export interface VehicleType {
  id: string; len: number; wid: number; roof: number; hood: number;
  /** cabin extent along the length (from the centre, forward positive) */
  cab: [number, number];
  paint: THREE.BufferGeometry; fixed: THREE.BufferGeometry;
  palette: number[];
}

const GLASS = 0x2b3a6e, TYRE = 0x1c1828, HEAD = 0xfff4c2, TAIL = 0xff2f4f, TRIM = 0x6a6680;
const CAR_PAL = [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0xd8323c, 0x2f63d8, 0x7a8ca8, 0xffd24a, 0x3cb37a, 0x9a3cff, 0xff8a3c];

function car(id: string, L: number, W: number, H: number, hood: number, cab: [number, number], pal = CAR_PAL, extra: (paint: Part[], fixed: Part[]) => void = () => {}): VehicleType {
  const paint: Part[] = [], fixed: Part[] = [];
  const clear = 0.28, r = 0.32;
  // body: lower tub up to the hood line
  paint.push({ g: box(W, hood - clear, L, 0, (hood + clear) / 2, 0), c: 0xffffff });
  // cabin: glass box with a painted roof slab and pillars
  const cl = cab[1] - cab[0], cz = (cab[0] + cab[1]) / 2;
  fixed.push({ g: box(W * 0.9, H - hood - 0.1, cl * 0.96, 0, hood + (H - hood - 0.1) / 2, cz), c: GLASS });
  paint.push({ g: box(W * 0.94, 0.1, cl, 0, H - 0.05, cz), c: 0xffffff });
  for (const sx of [-1, 1]) {
    paint.push({ g: box(0.08, H - hood, 0.12, sx * W * 0.455, hood + (H - hood) / 2, cab[1] - 0.06), c: 0xffffff });
    paint.push({ g: box(0.08, H - hood, 0.12, sx * W * 0.455, hood + (H - hood) / 2, cab[0] + 0.06), c: 0xffffff });
  }
  // wheels, lights, bumpers
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) fixed.push({ g: wheel(r, 0.26, sx * (W / 2 - 0.12), sz * (L / 2 - 0.75)), c: TYRE });
  for (const sx of [-1, 1]) {
    fixed.push({ g: box(0.32, 0.14, 0.06, sx * (W / 2 - 0.25), hood - 0.14, L / 2 + 0.01), c: HEAD });
    fixed.push({ g: box(0.32, 0.14, 0.06, sx * (W / 2 - 0.25), hood - 0.14, -L / 2 - 0.01), c: TAIL });
  }
  fixed.push({ g: box(W * 1.01, 0.16, 0.12, 0, clear + 0.1, L / 2), c: TRIM });
  fixed.push({ g: box(W * 1.01, 0.16, 0.12, 0, clear + 0.1, -L / 2), c: TRIM });
  extra(paint, fixed);
  return { id, len: L, wid: W, roof: H, hood, cab, paint: bake(paint), fixed: bake(fixed), palette: pal };
}

export function vehicleTypes(): VehicleType[] {
  return [
    car('sedan', 4.5, 1.8, 1.45, 0.92, [-1.25, 0.95]),
    car('hatch', 3.5, 1.55, 1.62, 0.9, [-1.5, 0.75], [0xf6f6f2, 0xfff1c8, 0xb8e8ff, 0xffc2d8, 0xc9ccd6, 0x7fd8a0, 0xff8a3c, 0x2a2838]),
    car('van', 4.9, 1.9, 2.05, 1.05, [-2.3, 1.55], [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0x2f63d8, 0x3a3a48]),
    car('taxi', 4.5, 1.75, 1.48, 0.92, [-1.2, 0.95], [0xffd23a, 0xffd23a, 0x2a2838, 0x3cb37a], (p, f) => {
      f.push({ g: box(0.55, 0.22, 0.28, 0, 1.6, -0.15), c: 0xfffbe8 });
    }),
    car('bus', 11, 2.5, 3.1, 1.2, [-5.3, 5.3], [0x2fb0ff, 0x3cb37a, 0xff5a5a, 0xf6f6f2], (p, f) => {
      f.push({ g: box(2.52, 0.24, 11.02, 0, 1.0, 0), c: 0xfffbe8 });
    }),
  ];
}

/** materials for instanced vehicles (no world-space detail: that shader ignores instance matrices) */
export function vehicleMaterials() {
  return {
    paint: toon(0xffffff, { vertexColors: true, detail: false, rim: 0.25 }),
    fixed: toon(0xffffff, { vertexColors: true, detail: false }),
  };
}

// ---- people ----------------------------------------------------------------

export interface PersonParts {
  head: THREE.BufferGeometry; hair: THREE.BufferGeometry[]; torso: THREE.BufferGeometry; arm: THREE.BufferGeometry; leg: THREE.BufferGeometry;
  bag: THREE.BufferGeometry;
}

/** a chunky ~1.7 m person; limbs hang from their pivots at the origin */
export function personParts(): PersonParts {
  const head = bake([
    { g: new THREE.BoxGeometry(0.27, 0.29, 0.27).translate(0, 0.15, 0), c: 0xffffff },
    { g: box(0.2, 0.03, 0.02, 0, 0.17, 0.14), c: 0x4a3a40 }, // eyes band
  ]);
  const hair = [
    bake([{ g: box(0.3, 0.12, 0.3, 0, 0.29, -0.01), c: 0xffffff }, { g: box(0.3, 0.2, 0.08, 0, 0.18, -0.13), c: 0xffffff }]),
    bake([{ g: box(0.32, 0.1, 0.32, 0, 0.3, 0), c: 0xffffff }, { g: box(0.32, 0.4, 0.1, 0, 0.1, -0.13), c: 0xffffff }]),
    bake([{ g: box(0.3, 0.1, 0.3, 0, 0.32, 0), c: 0xffffff }, { g: box(0.34, 0.04, 0.2, 0, 0.27, 0.16), c: 0xffffff }]), // cap
    bake([{ g: new THREE.SphereGeometry(0.2, 8, 6).translate(0, 0.25, -0.02), c: 0xffffff }]),
  ];
  const torso = bake([
    { g: box(0.42, 0.58, 0.25, 0, 0.29, 0), c: 0xffffff },
    { g: box(0.44, 0.1, 0.27, 0, 0.03, 0), c: 0xd8d8e0 },
  ]);
  const arm = bake([{ g: box(0.11, 0.56, 0.12, 0, -0.26, 0), c: 0xffffff }, { g: box(0.11, 0.1, 0.12, 0, -0.58, 0), c: 0xf2c49b }]);
  const leg = bake([{ g: box(0.15, 0.78, 0.16, 0, -0.39, 0), c: 0xffffff }, { g: box(0.16, 0.1, 0.26, 0, -0.81, 0.04), c: 0x2a2433 }]);
  const bag = bake([{ g: box(0.3, 0.36, 0.14, 0, 0, 0), c: 0xffffff }]);
  return { head, hair, torso, arm, leg, bag };
}

export function personMaterial() { return toon(0xffffff, { vertexColors: true, detail: false, volume: true }); }
