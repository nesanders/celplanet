import { COAL } from '../render/style';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from '../render/toon';
import { faceMarks, markGeometry, skull, SEAM_COUNT, type Ink, type FaceSpec } from '../game/face';

// Vehicles and people in a cartoon street style: rounded, tapered shapes with exaggerated
// proportions (big wheels and arches, chunky shoes, spiky hair), baked into vertex colours so a
// whole fleet (or crowd) is a handful of instanced draw calls. Parts marked `paint` take their
// colour per instance (car paint, shirts, skin); the rest keep their baked colour (glass, tyres,
// soles, eyes). The screen-space ink pass outlines them all.

export type Part = { g: THREE.BufferGeometry; c: number; paint?: boolean };
export function bake(parts: Part[]): THREE.BufferGeometry {
  const gs = parts.map(({ g, c, paint }) => {
    let n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    if (!n.getAttribute('normal')) n.computeVertexNormals();
    n = n.clone();
    const col = new THREE.Color(c);
    const cnt = n.getAttribute('position').count;
    const arr = new Float32Array(cnt * 3), pm = new Float32Array(cnt);
    for (let i = 0; i < cnt; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; pm[i] = paint === false ? 0 : 1; }
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    n.setAttribute('paint', new THREE.BufferAttribute(pm, 1));
    return n;
  });
  const m = mergeGeometries(gs)!;
  m.computeBoundingSphere();
  return m;
}
export const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** Scale x/z of every vertex by f(y): turns cylinders and capsules into tapered limbs and torsos. */
export function taper(g: THREE.BufferGeometry, f: (y: number) => number, fz?: (y: number) => number) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * f(y)); p.setZ(i, p.getZ(i) * (fz ?? f)(y)); }
  g.computeVertexNormals();
  return g;
}
export const sphere = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, seg = 10) =>
  new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.75))).scale(sx, sy, sz).translate(x, y, z);

/** A car-shaped extrusion: a side profile (along z = length, y = height) pushed out across the width. */
export function profile(pts: [number, number][], width: number, bevel = 0.07): THREE.BufferGeometry {
  const s = new THREE.Shape();
  pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, width - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

export interface VehicleType {
  id: string; len: number; wid: number; roof: number; hood: number;
  /** cabin extent along the length (from the centre, forward positive) */
  cab: [number, number];
  paint: THREE.BufferGeometry; fixed: THREE.BufferGeometry;
  palette: number[];
  /** a tail light: how far out from the middle, and how high */
  tail: [number, number];
}

const GLASS = 0x2b3a6e, GLASS_HI = 0x8fb4ff, TYRE = 0x302a5c, HUB = 0xe8e6f2, HEAD = 0xfff4c2, TAIL = 0xff2f4f, TRIM = 0x4a4660, GRILLE = 0x2a2638, PLATE = 0xfffbe8;
// bright, toy-like paint: the street palette of the genre
const CAR_PAL = [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0x2a2838, 0xff3b4e, 0x2f8bff, 0x8fd0ff, 0xffd24a, 0x3cd38a, 0xa75cff, 0xff8a3c, 0xff7ac0];

interface CarSpec {
  L: number; W: number; H: number; hood: number; cab: [number, number];
  /** windscreen and rear-window run (m along the length) */
  ws?: number; rw?: number;
  /** tall box body with a window band (vans with no bonnet, buses) */
  boxy?: boolean;
  r?: number;
}

function car(id: string, sp: CarSpec, pal = CAR_PAL, extra: (paint: Part[], fixed: Part[]) => void = () => {}): VehicleType {
  const { L, W, H, hood, cab } = sp;
  const r = sp.r ?? 0.36, clear = 0.24;
  const ws = sp.ws ?? (H - hood) * 1.1, rw = sp.rw ?? (H - hood) * 0.8;
  const paint: Part[] = [], fixed: Part[] = [];
  const axle = L / 2 - Math.max(0.75, r * 2.1);
  const wheelsZ = [-axle, axle];
  // lower body with wheel arches, rounded nose and tail
  const R = r + 0.09;
  const bodyTop = sp.boxy ? H : hood;
  const pts: [number, number][] = [];
  pts.push([-L / 2 + 0.12, clear]);
  for (const wz of wheelsZ) {
    for (let k = 0; k <= 8; k++) { const a = Math.PI - (k / 8) * Math.PI; pts.push([wz + Math.cos(a) * R, r + Math.sin(a) * R * 0.92]); }
  }
  pts.push([L / 2 - 0.12, clear], [L / 2, clear + 0.16]);
  if (sp.boxy) {
    pts.push([L / 2, bodyTop - 0.35], [L / 2 - 0.12, bodyTop - 0.08], [L / 2 - 0.4, bodyTop], [-L / 2 + 0.3, bodyTop], [-L / 2 + 0.05, bodyTop - 0.12]);
  } else {
    pts.push([L / 2, hood - 0.2], [L / 2 - 0.3, hood], [cab[1] + 0.1, hood + 0.05], [cab[0] - 0.1, hood + 0.05], [-L / 2 + 0.25, hood - 0.02], [-L / 2, hood - 0.22]);
  }
  pts.push([-L / 2, clear + 0.16]);
  paint.push({ g: profile(pts, W, 0.12), c: 0xffffff });
  if (sp.boxy) {
    // a window band all the way round the cabin
    fixed.push({ g: box(W + 0.04, (H - hood) * 0.62, cab[1] - cab[0], 0, hood + (H - hood) * 0.42, (cab[0] + cab[1]) / 2), c: GLASS, paint: false });
    fixed.push({ g: box(W * 0.86, (H - hood) * 0.62, 0.06, 0, hood + (H - hood) * 0.42, L / 2 + 0.005), c: GLASS, paint: false });
    // highlight stripes on the glass
    for (const sx of [-1, 1]) fixed.push({ g: box(0.01, (H - hood) * 0.5, 0.3, sx * (W / 2 + 0.03), hood + (H - hood) * 0.42, cab[1] - 0.6), c: GLASS_HI, paint: false });
  } else {
    // glass greenhouse with raked screens, then a painted roof slab and pillars
    const top = H - 0.1;
    fixed.push({ g: profile([[cab[0], hood + 0.02], [cab[1], hood + 0.02], [cab[1] - ws, top], [cab[0] + rw, top]], W * 0.86, 0.05), c: GLASS, paint: false });
    paint.push({ g: profile([[cab[0] + rw - 0.06, top - 0.02], [cab[1] - ws + 0.06, top - 0.02], [cab[1] - ws - 0.04, H], [cab[0] + rw + 0.06, H]], W * 0.9, 0.05), c: 0xffffff });
    const bz = (cab[0] + rw + cab[1] - ws) / 2;
    for (const sx of [-1, 1]) {
      paint.push({ g: box(0.06, H - hood - 0.08, 0.16, sx * W * 0.43, hood + (H - hood) / 2, bz), c: 0xffffff });
      // a cel highlight on each side window
      fixed.push({ g: box(0.01, (H - hood) * 0.55, 0.12, sx * (W * 0.43 + 0.01), hood + (H - hood) * 0.5, cab[1] - ws * 0.6), c: GLASS_HI, paint: false });
      // wing mirrors
      paint.push({ g: box(0.16, 0.12, 0.1, sx * (W / 2 + 0.06), hood + 0.12, cab[1] - 0.05), c: 0xffffff });
    }
  }
  // big round wheels with bright hubcaps
  for (const sx of [-1, 1]) for (const wz of wheelsZ) {
    fixed.push({ g: new THREE.CylinderGeometry(r, r, 0.3, 16).rotateZ(Math.PI / 2).translate(sx * (W / 2 - 0.16), r, wz), c: TYRE, paint: false });
    fixed.push({ g: new THREE.CylinderGeometry(r * 0.55, r * 0.6, 0.04, 12).rotateZ(Math.PI / 2).translate(sx * (W / 2 - 0.0), r, wz), c: HUB, paint: false });
  }
  // round headlights, tail lights, grille, bumpers, plates
  const ly = sp.boxy ? hood - 0.25 : hood - 0.22;
  for (const sx of [-1, 1]) {
    fixed.push({ g: new THREE.CylinderGeometry(0.15, 0.15, 0.08, 12).rotateX(Math.PI / 2).translate(sx * (W / 2 - 0.3), ly, L / 2 - 0.01), c: HEAD, paint: false });
    fixed.push({ g: box(0.34, 0.16, 0.08, sx * (W / 2 - 0.26), ly + 0.04, -L / 2 + 0.01), c: TAIL, paint: false });
  }
  fixed.push({ g: box(W * 0.36, 0.14, 0.06, 0, ly - 0.02, L / 2 - 0.005), c: GRILLE, paint: false });
  for (const sz of [-1, 1]) {
    fixed.push({ g: new THREE.CapsuleGeometry(0.1, W - 0.2, 3, 8).rotateZ(Math.PI / 2).translate(0, clear + 0.14, sz * (L / 2 - 0.02)), c: TRIM, paint: false });
    fixed.push({ g: box(0.42, 0.12, 0.04, 0, clear + 0.3, sz * (L / 2 + 0.01)), c: PLATE, paint: false });
  }
  // side rubbing strip
  for (const sx of [-1, 1]) fixed.push({ g: box(0.03, 0.08, L * 0.6, sx * (W / 2 + 0.005), clear + 0.42, 0), c: TRIM, paint: false });
  extra(paint, fixed);
  return { id, len: L, wid: W, roof: H, hood, cab, paint: bake(paint), fixed: bake(fixed), palette: pal, tail: [W / 2 - 0.26, ly + 0.04] };
}

const vt = (id: string, L: number, W: number, H: number, hood: number, cab: [number, number], paint: Part[], fixed: Part[], palette: number[], tail: [number, number] = [W / 2 - 0.26, 0.8]): VehicleType =>
  ({ tail, id, len: L, wid: W, roof: H, hood, cab, paint: bake(paint), fixed: bake(fixed), palette });

const SKIN = 0xc98a5a, SHIRT = 0x3a3a58;

/** An auto-rickshaw: one front wheel, a tub body, a canvas canopy on posts, a driver up front. */
function tuktuk(): VehicleType {
  const L = 2.8, W = 1.35, H = 1.9, r = 0.24;
  const paint: Part[] = [], fixed: Part[] = [];
  // tub: a low rounded profile with a raised nose for the dash
  paint.push({ g: profile([[-L / 2, 0.3], [L / 2 - 0.3, 0.3], [L / 2, 0.55], [L / 2 - 0.05, 1.05], [L / 2 - 0.35, 1.05], [L / 2 - 0.55, 0.75], [-L / 2 + 0.1, 0.75], [-L / 2, 0.6]], W, 0.1), c: 0xffffff });
  // canopy roof and its back panel (canvas: painted), posts
  paint.push({ g: profile([[-L / 2 - 0.05, H - 0.14], [L / 2 - 0.15, H - 0.14], [L / 2 - 0.05, H - 0.04], [L / 2 - 0.2, H], [-L / 2, H]], W + 0.08, 0.05), c: 0xffffff });
  fixed.push({ g: box(W - 0.05, H - 0.9, 0.06, 0, (H + 0.75) / 2, -L / 2 + 0.04), c: 0x2a2838, paint: false });
  for (const sx of [-1, 1]) for (const z of [-L / 2 + 0.08, L / 2 - 0.35]) fixed.push({ g: box(0.05, H - 0.8, 0.05, sx * (W / 2 - 0.05), (H + 0.8) / 2, z), c: 0x2a2838, paint: false });
  // little windscreen
  fixed.push({ g: box(W * 0.8, 0.45, 0.04, 0, 1.3, L / 2 - 0.3), c: GLASS, paint: false });
  // wheels: one front, two back
  const wheel = (x: number, z: number) => {
    fixed.push({ g: new THREE.CylinderGeometry(r, r, 0.16, 14).rotateZ(Math.PI / 2).translate(x, r, z), c: TYRE, paint: false });
    fixed.push({ g: new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.18, 10).rotateZ(Math.PI / 2).translate(x, r, z), c: HUB, paint: false });
  };
  wheel(0, L / 2 - 0.35); wheel(-W / 2 + 0.1, -L / 2 + 0.45); wheel(W / 2 - 0.1, -L / 2 + 0.45);
  fixed.push({ g: new THREE.CylinderGeometry(0.13, 0.13, 0.06, 12).rotateX(Math.PI / 2).translate(0, 0.85, L / 2 + 0.01), c: HEAD, paint: false });
  for (const sx of [-1, 1]) fixed.push({ g: box(0.18, 0.1, 0.05, sx * (W / 2 - 0.15), 0.5, -L / 2 - 0.01), c: TAIL, paint: false });
  // seats and the driver
  fixed.push({ g: box(W - 0.2, 0.18, 0.5, 0, 0.85, -0.6), c: 0x4a3a5a, paint: false });
  fixed.push({ g: box(0.42, 0.55, 0.26, 0, 1.15, 0.45), c: SHIRT, paint: false });
  fixed.push({ g: sphere(0.13, 0, 1.55, 0.47), c: SKIN, paint: false });
  return vt('tuktuk', L, W, H, 1.05, [-L / 2, L / 2 - 0.3], paint, fixed, [0x3cd38a, 0xffd24a, 0x3cd38a, 0x2f8bff, 0xffd24a, 0x302a5c], [W / 2 - 0.15, 0.5]);
}

/** A step-through scooter with its rider baked on (helmet in the paint colour). */
function scooter(): VehicleType {
  const L = 1.85, W = 0.7, r = 0.24;
  const paint: Part[] = [], fixed: Part[] = [];
  // body: the rear cowl under the seat, the floorboard and the front shield
  paint.push({ g: profile([[-L / 2 + 0.05, 0.4], [-0.15, 0.32], [0.35, 0.32], [0.45, 0.4], [0.6, 1.05], [0.48, 1.1], [0.3, 0.5], [-0.2, 0.5], [-0.25, 0.8], [-L / 2 + 0.1, 0.78]], 0.48, 0.08), c: 0xffffff });
  fixed.push({ g: box(0.34, 0.1, 0.62, 0, 0.84, -0.48), c: 0x302a5c, paint: false }); // seat
  for (const z of [-L / 2 + 0.3, L / 2 - 0.28]) {
    fixed.push({ g: new THREE.CylinderGeometry(r, r, 0.12, 14).rotateZ(Math.PI / 2).translate(0, r, z), c: TYRE, paint: false });
    fixed.push({ g: new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.14, 10).rotateZ(Math.PI / 2).translate(0, r, z), c: HUB, paint: false });
  }
  fixed.push({ g: box(0.06, 0.06, 0.06, 0, 1.1, 0.56).scale(1, 1, 1), c: TRIM, paint: false });
  fixed.push({ g: box(0.7, 0.05, 0.05, 0, 1.18, 0.5), c: TRIM, paint: false }); // handlebars
  fixed.push({ g: new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10).rotateX(Math.PI / 2).translate(0, 1.02, 0.6), c: HEAD, paint: false });
  fixed.push({ g: box(0.12, 0.06, 0.04, 0, 0.82, -L / 2 + 0.06), c: TAIL, paint: false });
  // rider: legs on the floorboard, torso, arms to the bars, helmet
  for (const sx of [-1, 1]) {
    fixed.push({ g: box(0.13, 0.13, 0.5, sx * 0.12, 0.95, -0.2), c: 0x2a3a6a, paint: false });
    fixed.push({ g: box(0.12, 0.45, 0.13, sx * 0.13, 0.65, 0.1), c: 0x2a3a6a, paint: false });
    fixed.push({ g: box(0.1, 0.1, 0.55, sx * 0.24, 1.3, 0.2).rotateX(0.35), c: SHIRT, paint: false });
  }
  fixed.push({ g: box(0.42, 0.6, 0.26, 0, 1.3, -0.35).rotateX(-0.15), c: SHIRT, paint: false });
  paint.push({ g: sphere(0.17, 0, 1.76, -0.3, 1, 1.05, 1.1), c: 0xffffff });
  fixed.push({ g: box(0.24, 0.08, 0.04, 0, 1.74, -0.13), c: GLASS, paint: false }); // visor
  return vt('scooter', L, W, 1.95, 0.85, [-0.8, 0.3], paint, fixed, [0xff3b4e, 0xf6f6f2, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xff7ac0, 0x2a2838], [0.06, 0.82]);
}

export function vehicleTypes(): VehicleType[] {
  return [
    car('sedan', { L: 4.5, W: 1.8, H: 1.45, hood: 0.92, cab: [-1.3, 1.0] }),
    car('hatch', { L: 3.5, W: 1.6, H: 1.6, hood: 0.9, cab: [-1.6, 0.8], rw: 0.25, r: 0.34 }, [0xf6f6f2, 0xfff1c8, 0x8fd0ff, 0xff9ac8, 0xc9ccd6, 0x6fe0a0, 0xff8a3c, 0xffd24a]),
    // tall boxy kei car: tiny footprint, upright glass
    car('kei', { L: 3.4, W: 1.48, H: 1.78, hood: 0.86, cab: [-1.6, 1.15], ws: 0.32, rw: 0.08, r: 0.3 }, [0xf6f6f2, 0xfff1c8, 0x8fd0ff, 0xff9ac8, 0xc9ccd6, 0x2a2838]),
    car('suv', { L: 4.75, W: 1.92, H: 1.82, hood: 1.12, cab: [-1.95, 0.95], rw: 0.2, r: 0.44 }, CAR_PAL, (p, f) => {
      for (const sx of [-1, 1]) f.push({ g: box(0.05, 0.06, 2.0, sx * 0.72, 1.86, -0.5), c: 0x2a2838, paint: false }); // roof rails
      f.push({ g: new THREE.CylinderGeometry(0.36, 0.36, 0.22, 14).rotateX(Math.PI / 2).translate(0, 0.9, -2.47), c: TYRE, paint: false }); // spare wheel
    }),
    car('pickup', { L: 5.3, W: 1.95, H: 1.86, hood: 1.15, cab: [-0.55, 1.0], ws: 0.5, rw: 0.12, r: 0.44 }, CAR_PAL, (p) => {
      // the bed: side walls and a tailgate above the body line, an open load floor between
      const z0 = -2.65, z1 = -0.6, h0 = 1.13, h1 = 1.5;
      for (const sx of [-1, 1]) p.push({ g: box(0.1, h1 - h0, z1 - z0, sx * 0.9, (h0 + h1) / 2, (z0 + z1) / 2), c: 0xffffff });
      p.push({ g: box(1.9, h1 - h0, 0.1, 0, (h0 + h1) / 2, z0 + 0.05), c: 0xffffff });
      p.push({ g: box(1.9, h1 - h0 + 0.1, 0.1, 0, (h0 + h1) / 2 + 0.05, z1 - 0.05), c: 0xffffff });
    }),
    car('van', { L: 4.9, W: 1.95, H: 2.1, hood: 1.1, cab: [-2.3, 1.7], boxy: true, r: 0.38 }, [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0x2f8bff, 0xffd24a]),
    car('taxi', { L: 4.5, W: 1.78, H: 1.48, hood: 0.92, cab: [-1.25, 1.0] }, [0xffd23a, 0xffd23a, 0x2a2838, 0x3cd38a], (p, f) => {
      f.push({ g: box(0.6, 0.22, 0.26, 0, 1.6, -0.15), c: 0xfffbe8, paint: false });
      for (const sx of [-1, 1]) f.push({ g: box(0.02, 0.18, 2.6, sx * 0.905, 0.62, 0), c: 0x2a2838, paint: false }); // checker band
    }),
    // the London-style cab: tall, upright, rounded, an amber TAXI light
    car('cab', { L: 4.6, W: 1.84, H: 1.8, hood: 0.98, cab: [-1.75, 0.95], ws: 0.42, rw: 0.18, r: 0.38 }, [0x302a5c], (p, f) => {
      f.push({ g: box(0.5, 0.16, 0.2, 0, 1.88, 0.55), c: 0xffb21a, paint: false });
      fixed_grille(f);
    }),
    tuktuk(),
    scooter(),
    car('bus', { L: 11, W: 2.5, H: 3.1, hood: 1.15, cab: [-5.2, 5.2], boxy: true, r: 0.5 }, [0x2fb0ff, 0x3cd38a, 0xff5a5a, 0xf6f6f2], (p, f) => {
      f.push({ g: box(2.54, 0.22, 10.4, 0, 1.0, 0), c: 0xfffbe8, paint: false });
      f.push({ g: box(1.4, 0.3, 0.06, 0, 2.85, 5.51), c: 0x1c1420, paint: false }); // destination board
    }),
  ];
}

/** a chrome radiator grille, upright, for the cab */
function fixed_grille(f: Part[]) { f.push({ g: box(0.7, 0.4, 0.06, 0, 0.72, 2.31), c: 0xd8dae6, paint: false }); }

/** materials for instanced vehicles (no world-space detail: that shader ignores instance matrices) */
export function vehicleMaterials() {
  return {
    paint: toon(0xffffff, { vertexColors: true, detail: false, bands: 3 }),
    fixed: toon(0xffffff, { vertexColors: true, detail: false, paintMask: true }),
  };
}

// ---- people ----------------------------------------------------------------

export interface PersonParts {
  head: THREE.BufferGeometry; hair: THREE.BufferGeometry[]; torso: THREE.BufferGeometry;
  /** shoulder to elbow, elbow to wrist (with cuff), the hand at the wrist */
  upperArm: THREE.BufferGeometry; forearm: THREE.BufferGeometry; hand: THREE.BufferGeometry;
  /** hip to knee, knee to ankle (with the bunched hem), the shoe at the ankle */
  thigh: THREE.BufferGeometry; shin: THREE.BufferGeometry; shoe: THREE.BufferGeometry;
  bag: THREE.BufferGeometry;
}

/** joint offsets of the person rig (metres, before the per-person scale) */
export const RIG = { hip: 0.88, thigh: 0.44, shin: 0.36, shoulderY: 1.38, shoulderX: 0.27, upper: 0.28, fore: 0.26 };

const WHITE = 0xfaf8ff;

/** the crowd's heads are the skaters', smaller: scale, middle, jaw */
const SKULL = 0.8, SKULL_Y = 0.17, JAW = 0.28;
const PLAIN: FaceSpec = { aug: 'none', seam: 0, brow: 0.15, mouth: 'smirk', lids: 0.12, lash: false, drop: 0 };
const MARK_C: Record<Ink, number> = { ink: COAL, white: 0xf4f0ea, shade: 0xd4b4d8, light: 0xffffff, glow: 0xffffff };
const onHead = (g: THREE.BufferGeometry) => g.scale(SKULL, SKULL, SKULL).translate(0, SKULL_Y, 0);

/**
 * What some of the crowd have had done, worn over a plain face: lit irises and a seam, or (a few)
 * the shadow over the eyes with only the light showing. Drawn unlit, light times the wearer's
 * colour, ink as good as black whatever that is.
 */
export function augmentParts(): { some: THREE.BufferGeometry[]; full: THREE.BufferGeometry[] } {
  const wear = (f: FaceSpec, on: (i: number, k: Ink) => boolean) => {
    const col: number[] = [], pick = faceMarks(f).filter((m, i) => m.k !== 'shade' && on(i, m.k));
    const gs = pick.map((m, i) => { const g = markGeometry([m.p.some(([, y]) => y < -72) ? { ...m, p: m.p.map(([x, y]) => [x, Math.max(-72, y)]) } : m], JAW, 1, (i ? 0.0098 : 0.008) + i * 0.0002), c = m.k === 'light' ? 1 : m.k === 'glow' ? 0.62 : 0.008; for (let j = 0; j < g.getAttribute('position').count; j++) col.push(c, c, c); return g; });
    const g = mergeGeometries(gs)!;
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return onHead(g);
  };
  // (the quieter patterns: the first four are the crew's)
  const some = Array.from({ length: SEAM_COUNT - 4 }, (_, i) => {
    const f = { ...PLAIN, aug: 'some' as const, seam: 4 + i }, first = faceMarks(f).findIndex((m) => m.k === 'light');
    // the light, and the ink the seams are set in (which comes before any light does)
    return wear(f, (n, k) => k === 'light' || k === 'glow' || (k === 'ink' && n < first));
  });
  const full = [0, 1, 3].map((s) => {
    const f = { ...PLAIN, aug: 'full' as const, seam: s }, marks = faceMarks(f), mask = marks.findIndex((m) => m.k === 'ink');
    return wear(f, (n, k) => k === 'light' || k === 'glow' || n === mask);
  });
  return { some, full };
}

/**
 * A lanky ~1.75 m street-style person: small head, long tapered limbs, chunky sneakers.
 * Pivots: head at the neck base, torso at the hips, upper arms at the shoulders, forearms at the
 * elbows, hands at the wrists, thighs at the hips, shins at the knees, shoes at the ankles.
 */
export function personParts(coarse = false): PersonParts {
  // coarse, for people far enough off: half the segments, and no features a couple of pixels wide
  const seg = (n: number) => (coarse ? Math.max(5, Math.round(n * 0.5)) : n);
  const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, n = 10) =>
    coarse ? new THREE.SphereGeometry(r, seg(n), 4).scale(sx, sy, sz).translate(x, y, z) : sphere(r, x, y, z, sx, sy, sz, n);
  const cyl = (a: number, b: number, h: number, n: number, rows = 1, open = false) => new THREE.CylinderGeometry(a, b, h, seg(n), rows, open);
  const cap = (r: number, l: number, n: number) => new THREE.CapsuleGeometry(r, l, coarse ? 1 : 3, seg(n));
  const tiny = new Set<Part>();
  const small = (part: Part) => { tiny.add(part); return part; };
  const make = (ps: Part[]) => bake(coarse ? ps.filter((q) => !tiny.has(q)) : ps);
  const fixed = (g: THREE.BufferGeometry, c: number): Part => ({ g, c, paint: false });
  const head = make([
    { g: skull(JAW, 1, coarse ? 8 : 16).scale(SKULL, SKULL, SKULL).translate(0, SKULL_Y, 0), c: 0xffffff },
    { g: cyl(0.05, 0.06, 0.12, 8).translate(0, 0.02, 0), c: 0xffffff }, // neck
    small({ g: ball(0.03, 0.12, 0.17, 0, 0.5, 1, 1, 6), c: 0xffffff }),
    small({ g: ball(0.03, -0.12, 0.17, 0, 0.5, 1, 1, 6), c: 0xffffff }),
    // the face, drawn as the skaters' are (the shade is a darker cut of whatever skin it's on)
    ...(coarse ? [] : faceMarks(PLAIN)).map((m, i): Part => ({ g: onHead(markGeometry([m], JAW, 1, 0.0015 + i * 0.0002)), c: MARK_C[m.k], paint: m.k === 'shade' })),
  ]);
  const cone = (r: number, h: number, x: number, y: number, z: number, rx: number, rz: number) => new THREE.ConeGeometry(r, h, 6).rotateX(rx).rotateZ(rz).translate(x, y, z);
  const hair = [
    // spiky
    make([
      { g: ball(0.14, 0, 0.245, -0.01, 1, 0.7, 1.02, 10), c: 0xffffff },
      ...[[-0.06, 0.4, 0.04, -0.4, 0.5], [0.06, 0.4, 0.04, -0.4, -0.5], [0, 0.42, -0.02, -0.7, 0], [-0.1, 0.33, -0.06, -0.9, 0.9], [0.1, 0.33, -0.06, -0.9, -0.9], [0, 0.33, -0.12, -1.3, 0]].map(([x, y, z, rx, rz]) => ({ g: cone(0.06, 0.22, x, y, z, rx, rz), c: 0xffffff })),
    ]),
    // bob with a fringe
    make([
      { g: ball(0.15, 0, 0.245, -0.01, 1.02, 0.6, 1.02, 12), c: 0xffffff },
      // (open at the front, or there'd be no face)
      { g: new THREE.CylinderGeometry(0.15, 0.17, 0.2, seg(12), 1, true, 0.85, Math.PI * 2 - 1.7).translate(0, 0.14, -0.015), c: 0xffffff },
      { g: box(0.2, 0.045, 0.04, 0, 0.255, 0.115), c: 0xffffff },
    ]),
    // cap, sometimes worn backwards in the crowd's own rotation
    make([
      { g: ball(0.145, 0, 0.245, 0, 1, 0.56, 1, 12), c: 0xffffff },
      { g: cyl(0.11, 0.12, 0.02, 12).scale(1, 1, 1.2).translate(0, 0.24, 0.13), c: 0xffffff },
      small(fixed(ball(0.02, 0, 0.327, 0, 1, 0.6, 1, 6), WHITE)),
    ]),
    // afro
    make([{ g: ball(0.215, 0, 0.32, -0.065, 1, 0.92, 1, 12), c: 0xffffff }]),
    // ponytail
    make([
      { g: ball(0.14, 0, 0.245, -0.01, 1, 0.62, 1.02, 10), c: 0xffffff },
      { g: taper(cap(0.05, 0.22, 8), (y) => 1 - (0.11 - y) * 1.6).rotateX(0.5).translate(0, 0.1, -0.2), c: 0xffffff },
      fixed(ball(0.03, 0, 0.21, -0.15, 1, 1, 0.6, 6), 0xff4f8a),
    ]),
    // beanie with a bobble
    make([
      { g: ball(0.15, 0, 0.25, -0.005, 1, 0.68, 1, 12), c: 0xffffff },
      { g: new THREE.TorusGeometry(0.128, 0.028, 6, 14).rotateX(Math.PI / 2 + 0.12).translate(0, 0.232, -0.005), c: 0xffffff },
      fixed(ball(0.05, 0, 0.36, -0.02), WHITE),
    ]),
    // mohawk
    make([
      { g: ball(0.13, 0, 0.24, -0.01, 0.95, 0.55, 1, 10), c: 0xffffff },
      ...[0.1, 0.03, -0.04, -0.11].map((z, i) => ({ g: cone(0.045, 0.2 - i * 0.02, 0, 0.36 - i * 0.02, z, -0.3 - i * 0.25, 0).scale(0.6, 1, 1.4), c: 0xffffff })),
    ]),
  ];
  // jacket: broad shoulders tapering to the waist, slightly flattened front to back
  const torso = make([
    { g: taper(cyl(0.22, 0.18, 0.5, 10).translate(0, 0.31, 0), (y) => 1 + Math.max(0, y - 0.42) * 0.3, () => 0.68), c: 0xffffff },
    { g: ball(0.22, 0, 0.52, 0, 1.12, 0.42, 0.7, 10), c: 0xffffff },            // shoulder line
    { g: taper(cyl(0.19, 0.2, 0.12, 10).translate(0, 0.04, 0), () => 1, () => 0.72), c: 0xffffff }, // hips (pants colour comes from the legs; this is the jacket hem)
    small(fixed(taper(cyl(0.195, 0.195, 0.035, 10).translate(0, 0.08, 0), () => 1, () => 0.72), WHITE)),    // hem stripe
    small(fixed(new THREE.TorusGeometry(0.07, 0.022, 5, 10).rotateX(Math.PI / 2).translate(0, 0.57, 0), WHITE)),                     // collar
    small(fixed(box(0.02, 0.4, 0.01, 0, 0.32, 0.128), 0xd8d4e8)),                                                                     // zip
  ]);
  // sleeves taper from shoulder to wrist with a white cuff, in two pieces that meet at the elbow
  const upperArm = make([{ g: taper(cap(0.07, 0.22, 8).translate(0, -0.14, 0), (y) => 0.92 + (y + 0.25) * 0.3), c: 0xffffff }]);
  const forearm = make([
    { g: taper(cap(0.062, 0.2, 8).translate(0, -0.12, 0), (y) => 0.85 + (y + 0.25) * 0.3), c: 0xffffff },
    small(fixed(cyl(0.06, 0.06, 0.05, 8).translate(0, -0.23, 0), WHITE)),
  ]);
  const hand = make([{ g: ball(0.052, 0, -0.06, 0.005, 0.9, 1.25, 0.75, 8), c: 0xffffff }]);
  // legs: baggy trousers that flare a little at the ankle and bunch over the shoes
  const thigh = make([{ g: taper(cap(0.095, 0.34, 10).translate(0, -0.21, 0), (y) => 1 - (y + 0.2) * 0.05), c: 0xffffff }]);
  const shin = make([
    { g: taper(cap(0.085, 0.28, 10).translate(0, -0.16, 0), (y) => 0.92 + Math.max(0, -y - 0.2) * 0.5), c: 0xffffff },
    small({ g: new THREE.TorusGeometry(0.075, 0.03, 5, 10).rotateX(Math.PI / 2).translate(0, -0.28, 0.005), c: 0xffffff }),
  ]);
  // chunky sneakers: coloured upper, thick white sole, a toe cap (ankle at the origin)
  const shoe = make([
    { g: ball(0.08, 0, 0, 0.045, 1.05, 0.62, 1.75, 10), c: 0xffffff },
    fixed(box(0.15, 0.05, 0.3, 0, -0.05, 0.045), WHITE),
    fixed(ball(0.074, 0, -0.04, 0.165, 1, 0.45, 0.6, 8), WHITE),
    small(fixed(box(0.155, 0.012, 0.3, 0, -0.026, 0.045), COAL)),
  ]);
  // a backpack with a flap and two straps (sits on the torso's back)
  const bag = make([
    { g: box(0.28, 0.34, 0.13, 0, 0.36, -0.2), c: 0xffffff },
    { g: box(0.29, 0.1, 0.15, 0, 0.5, -0.2), c: 0xffffff },
    small(fixed(box(0.05, 0.3, 0.02, 0.09, 0.38, -0.12), COAL)),
    small(fixed(box(0.05, 0.3, 0.02, -0.09, 0.38, -0.12), COAL)),
  ]);
  return { head, hair, torso, upperArm, forearm, hand, thigh, shin, shoe, bag };
}

export function personMaterial() { return toon(0xffffff, { vertexColors: true, detail: false, volume: true, paintMask: true }); }
