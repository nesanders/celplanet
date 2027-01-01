import * as THREE from 'three';
import type { Loose } from '../world/interiors';
import { nearOnly, type NearInstances } from '../render/nearinst';
import type { MapData } from '../geo/mapdata';
import type { RegionId } from '../geo/region';
import { World, Oriented, Rail } from '../world/collision';
import { RoadIndex, openGround } from '../world/props';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { pointInRing, offsetLine, bounds } from '../geo/geom';
import type { Session, Actor } from '../game/session';

// Street clutter: the stuff on a city's pavements, put where it belongs (benches and bins on park
// paths, café chairs outside cafés, vending machines all over Japan, hydrants on American corners,
// market stalls where there are markets) and alive under the wheels. Light things get knocked
// flying and tumble to rest, bins and carts roll away (downhill too), cans crush flat, newspapers
// flutter up, bottles smash. Heavy fixtures are solid; some are grindable (benches, bike racks,
// planters, shelter roofs) and some answer back (hydrants burst, vending machines drop a can).

type Behave = 'fixed' | 'tumble' | 'roll' | 'ball' | 'crush' | 'paper' | 'bottle';
type Mat = 'metal' | 'plastic' | 'wood' | 'paper' | 'glass';
type Fx = 'hydrant' | 'vend' | 'paper' | 'coins' | 'fruit' | 'letters' | 'ring';

/** a few primitives merged into one vertex-coloured geometry, built in metres with y up from the base */
class Shape {
  pos: number[] = []; nor: number[] = []; col: number[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler();
  put(g: THREE.BufferGeometry, col: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const ng = g.index ? g.toNonIndexed() : g;
    this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    ng.applyMatrix4(this.m);
    if (!ng.getAttribute('normal')) ng.computeVertexNormals();
    const p = ng.getAttribute('position'), n = ng.getAttribute('normal'), c = new THREE.Color(col);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
    }
    return this;
  }
  /** box with its base centre at (x, y, z) */
  box(w: number, h: number, d: number, x: number, y: number, z: number, col: THREE.ColorRepresentation, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0);
    return this.put(g, col, x, y, z, rx, ry, rz);
  }
  /** cylinder standing on (x, y, z) */
  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, col: THREE.ColorRepresentation, seg = 8, rx = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(0, h / 2, 0);
    return this.put(g, col, x, y, z, rx, 0, rz);
  }
  /** a wheel / disc on its side, axle along x (ry turns it) centred at (x, y, z) */
  wheel(r: number, w: number, x: number, y: number, z: number, col: THREE.ColorRepresentation, ry = 0) {
    return this.put(new THREE.CylinderGeometry(r, r, w, 10), col, x, y, z, 0, ry, Math.PI / 2);
  }
  ring(r: number, t: number, x: number, y: number, z: number, col: THREE.ColorRepresentation, ry = 0) {
    return this.put(new THREE.TorusGeometry(r, t, 4, 14), col, x, y, z, 0, ry, 0);
  }
  ball(r: number, x: number, y: number, z: number, col: THREE.ColorRepresentation, detail = 0, sy = 1) {
    return this.put(new THREE.IcosahedronGeometry(r, detail), col, x, y, z, 0, 0, 0, 1, sy, 1);
  }
  tube(a: [number, number, number], b: [number, number, number], r: number, col: THREE.ColorRepresentation, seg = 5) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va), len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return this.put(g, col);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingBox();
    return g;
  }
}

interface KindDef {
  id: string;
  behave: Behave;
  mat: Mat;
  /** kg-ish: how hard it is to send flying */
  mass: number;
  shape(s: Shape): void;
  /** tints for the white parts, picked per instance (region-aware ones come from tintFor) */
  tint?: string[];
  label?: string;
  pts?: number;
  /** fixed: what happens when you slam into it */
  fx?: Fx;
  /** fixed: grindable edges in local coordinates */
  rails?: { a: [number, number, number]; b: [number, number, number]; kind: 'rail' | 'coping' }[];
  /** fixed: a deck you can land on but pass under (shelter roofs): [y, u0, u1, v0, v1] */
  deck?: [number, number, number, number, number];
  /** fixed: solid height (default: the top of the shape); 0 = not solid (rails only) */
  solidH?: number;
  /** fixed: solid footprint override [u0, u1, v0, v1] */
  foot?: [number, number, number, number];
  /** fixed: more solid blocks, [u0, u1, v0, v1, height] (a shelter's glass back and end) */
  walls?: [number, number, number, number, number][];
}

const WOOD = '#b98252', DARK = '#3a3644', STEEL = '#9aa2b0', WHITE = '#ffffff';

const KINDS: KindDef[] = [
  // ---------------------------------------------------------------- knock-overs
  { id: 'cone', behave: 'tumble', mat: 'plastic', mass: 1, label: 'CONE ZONE', pts: 40, shape: (s) => {
    s.box(0.4, 0.04, 0.4, 0, 0, 0, '#d8501a'); s.cyl(0.035, 0.17, 0.68, 0, 0.04, 0, '#ff6a1a', 10); s.cyl(0.085, 0.115, 0.13, 0, 0.33, 0, WHITE, 10);
  } },
  { id: 'trashcan', behave: 'tumble', mat: 'metal', mass: 4, label: 'TRASH TALK', pts: 60, tint: ['#5a8a5e', '#59606e', '#3d5a8a', '#2e2f36'], shape: (s) => {
    s.cyl(0.26, 0.23, 0.84, 0, 0, 0, WHITE, 10); s.cyl(0.28, 0.28, 0.05, 0, 0.84, 0, DARK, 10); s.cyl(0.2, 0.27, 0.1, 0, 0.89, 0, '#6a6e7a', 10);
  } },
  { id: 'aframe', behave: 'tumble', mat: 'wood', mass: 2, label: 'SIGN OFF', pts: 40, tint: ['#ffffff', '#ffd23f', '#9fe0ff'], shape: (s) => {
    for (const sg of [1, -1]) {
      s.box(0.6, 0.9, 0.03, 0, 0, sg * 0.17, WHITE, sg * -0.2);
      s.box(0.48, 0.66, 0.02, 0, 0.12, sg * 0.195, '#2c3b34', sg * -0.2);
      s.box(0.3, 0.05, 0.022, -0.04, 0.6, sg * 0.15, '#f4f0e0', sg * -0.2); s.box(0.36, 0.04, 0.022, 0, 0.45, sg * 0.18, '#ffb0c8', sg * -0.2);
    }
  } },
  { id: 'chair', behave: 'tumble', mat: 'metal', mass: 1.5, label: 'PULL UP A CHAIR', pts: 30, tint: ['#e0453a', '#2f7d5b', '#f2f0ea', '#3a5fa8', '#c8a050'], shape: (s) => {
    s.box(0.42, 0.04, 0.42, 0, 0.44, 0, WHITE);
    for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) s.cyl(0.015, 0.015, 0.44, x, 0, z, DARK, 5);
    s.box(0.42, 0.36, 0.03, 0, 0.5, -0.2, WHITE); s.cyl(0.015, 0.015, 0.4, -0.18, 0.46, -0.2, DARK, 5); s.cyl(0.015, 0.015, 0.4, 0.18, 0.46, -0.2, DARK, 5);
  } },
  { id: 'table', behave: 'tumble', mat: 'metal', mass: 3, label: 'TABLE FLIP', pts: 60, tint: ['#f2f0ea', '#d8d2c4', '#3a3644'], shape: (s) => {
    s.cyl(0.22, 0.24, 0.03, 0, 0, 0, DARK, 10); s.cyl(0.03, 0.03, 0.7, 0, 0.03, 0, DARK, 6); s.cyl(0.36, 0.36, 0.04, 0, 0.72, 0, WHITE, 14);
  } },
  { id: 'crate', behave: 'tumble', mat: 'wood', mass: 3, label: 'CRATE ESCAPE', pts: 40, tint: ['#ffffff', '#ffe0c0', '#ffd0a0'], shape: (s) => {
    s.box(0.5, 0.38, 0.4, 0, 0, 0, WOOD);
    for (const y of [0.04, 0.2]) for (const z of [-1, 1]) s.box(0.52, 0.1, 0.02, 0, y, z * 0.205, '#d6a26a');
    for (const x of [-1, 1]) s.box(0.02, 0.38, 0.42, x * 0.255, 0, 0, '#8a5a34');
    s.ball(0.06, -0.1, 0.4, 0, '#ff8a2a'); s.ball(0.06, 0.05, 0.4, 0.06, '#ff8a2a'); s.ball(0.06, 0.12, 0.4, -0.08, '#ffd23f');
  } },
  { id: 'box', behave: 'tumble', mat: 'paper', mass: 0.6, label: 'BOXED IN', pts: 30, shape: (s) => {
    s.box(0.5, 0.4, 0.44, 0, 0, 0, '#c99a5c'); s.box(0.51, 0.012, 0.09, 0, 0.4, 0, '#e8d4a6'); s.box(0.16, 0.1, 0.005, 0.1, 0.18, 0.222, '#f4f0e6');
  } },
  { id: 'bag', behave: 'tumble', mat: 'plastic', mass: 1.5, label: 'BAG IT', pts: 30, tint: ['#2a2a33', '#2a2a33', '#3a4a6a', '#e8e4d8'], shape: (s) => {
    s.ball(0.3, 0, 0.26, 0, WHITE, 1, 0.85); s.ball(0.08, 0, 0.55, 0, WHITE, 0, 1.4);
  } },
  { id: 'plant', behave: 'tumble', mat: 'wood', mass: 3, label: 'PLANT PUNT', pts: 40, tint: ['#c8643c', '#e8e0d0', '#3a5a8a', '#c8643c'], shape: (s) => {
    s.cyl(0.21, 0.15, 0.36, 0, 0, 0, WHITE, 10); s.cyl(0.19, 0.19, 0.02, 0, 0.34, 0, '#5a3a26', 10);
    s.ball(0.26, 0, 0.62, 0, '#4fae58'); s.ball(0.17, 0.12, 0.8, 0.05, '#6fc860'); s.ball(0.15, -0.1, 0.5, 0.1, '#3f9a50');
  } },
  { id: 'sawhorse', behave: 'tumble', mat: 'wood', mass: 4, label: 'ROADWORK', pts: 60, shape: (s) => {
    for (const x of [-0.5, 0.5]) for (const z of [-1, 1]) s.box(0.05, 0.85, 0.05, x, 0, z * 0.16, '#e8e4d8', z * 0.2);
    for (let i = 0; i < 6; i++) s.box(0.2, 0.22, 0.05, -0.5 + i * 0.2, 0.68, 0, i % 2 ? WHITE : '#ff4a2a');
    s.box(0.12, 0.08, 0.08, -0.5, 0.9, 0, '#ffb020'); s.box(0.12, 0.08, 0.08, 0.5, 0.9, 0, '#ffb020');
  } },
  { id: 'scooter', behave: 'tumble', mat: 'metal', mass: 10, label: 'SCOOTED', pts: 60, tint: ['#7ad84a', '#22c4c4', '#ff5a3a', '#f4f4f4', '#2e2f36'], shape: (s) => {
    s.box(0.82, 0.05, 0.15, 0, 0.1, 0, WHITE); s.wheel(0.1, 0.05, -0.42, 0.1, 0, DARK, Math.PI / 2); s.wheel(0.1, 0.05, 0.42, 0.1, 0, DARK, Math.PI / 2);
    s.tube([0.4, 0.12, 0], [0.46, 1.05, 0], 0.025, WHITE); s.tube([0.46, 1.05, -0.24], [0.46, 1.05, 0.24], 0.02, DARK);
    s.box(0.07, 0.07, 0.07, 0.45, 0.95, 0, DARK); s.tube([-0.1, 0.1, 0.07], [-0.2, 0.02, 0.14], 0.012, DARK);
  } },
  { id: 'bicycle', behave: 'tumble', mat: 'metal', mass: 12, label: 'BIKE LANE', pts: 60, tint: ['#e0453a', '#2f6fd8', '#f2f0ea', '#2e2f36', '#f2b8c8', '#3a8a5e'], shape: (s) => {
    s.ring(0.33, 0.03, -0.52, 0.34, 0, DARK); s.ring(0.33, 0.03, 0.52, 0.34, 0, DARK);
    const bb: [number, number, number] = [0, 0.3, 0], seat: [number, number, number] = [-0.14, 0.78, 0], head: [number, number, number] = [0.4, 0.82, 0];
    s.tube(bb, seat, 0.025, WHITE); s.tube(seat, head, 0.025, WHITE); s.tube(bb, head, 0.028, WHITE);
    s.tube(bb, [-0.52, 0.34, 0], 0.018, WHITE); s.tube(seat, [-0.52, 0.34, 0], 0.018, WHITE); s.tube(head, [0.52, 0.34, 0], 0.022, WHITE);
    s.box(0.24, 0.05, 0.1, -0.16, 0.82, 0, DARK); s.tube([0.38, 0.98, -0.24], [0.38, 0.98, 0.24], 0.018, DARK); s.tube(head, [0.38, 0.98, 0], 0.02, DARK);
    s.box(0.34, 0.12, 0.22, 0.6, 0.78, 0, '#c8a060');
  } },
  // ---------------------------------------------------------------- rollers
  { id: 'wheelie', behave: 'roll', mat: 'plastic', mass: 9, label: 'BIN RUN', pts: 50, tint: ['#2e6a3a', '#2e2f36', '#3a5fa8', '#8a5a34', '#b8bcc8'], shape: (s) => {
    s.box(0.56, 0.92, 0.66, 0, 0.06, 0, WHITE); s.box(0.62, 0.05, 0.72, 0, 0.98, 0.02, WHITE);
    s.box(0.5, 0.04, 0.05, 0, 0.96, -0.36, DARK); s.wheel(0.1, 0.06, -0.24, 0.1, -0.3, DARK); s.wheel(0.1, 0.06, 0.24, 0.1, -0.3, DARK);
  } },
  { id: 'cart', behave: 'roll', mat: 'metal', mass: 12, label: 'CART WHEEL', pts: 60, shape: (s) => {
    const g = '#c4ccd8';
    s.box(0.5, 0.02, 0.84, 0, 0.45, 0, g);
    for (const x of [-0.25, 0.25]) s.box(0.02, 0.48, 0.84, x, 0.46, 0, g);
    s.box(0.5, 0.48, 0.02, 0, 0.46, 0.42, g); s.box(0.5, 0.48, 0.02, 0, 0.46, -0.42, g);
    for (let i = -3; i <= 3; i++) s.box(0.012, 0.46, 0.012, 0, 0.47, i * 0.12, g, 0, 0, 0);
    s.box(0.56, 0.05, 0.05, 0, 1.0, -0.48, '#e0453a');
    for (const x of [-0.22, 0.22]) { s.tube([x, 0.08, 0.38], [x, 0.45, 0.38], 0.015, g); s.tube([x, 0.08, -0.38], [x, 0.94, -0.44], 0.015, g); s.wheel(0.06, 0.04, x, 0.06, 0.38, DARK); s.wheel(0.06, 0.04, x, 0.06, -0.38, DARK); }
    s.box(0.44, 0.02, 0.6, 0, 0.14, 0.02, g);
  } },
  { id: 'ball', behave: 'ball', mat: 'plastic', mass: 0.4, label: 'GOAL!', pts: 80, tint: ['#ff5a3a', '#ffd23f', '#22c4c4', '#ff9ad0', '#f4f4f4'], shape: (s) => {
    s.ball(0.12, 0, 0.12, 0, WHITE, 1); s.ball(0.123, 0, 0.12, 0, '#2a2a33', 0, 0.25);
  } },
  // ---------------------------------------------------------------- roll-overs
  { id: 'can', behave: 'crush', mat: 'metal', mass: 0.1, label: 'CAN CRUSH', pts: 15, tint: ['#e0302a', '#2f6fd8', '#f2f0ea', '#3ab04a', '#ffd23f', '#ff7ab0'], shape: (s) => {
    s.cyl(0.034, 0.034, 0.12, 0, 0, 0, WHITE, 8); s.cyl(0.03, 0.034, 0.012, 0, 0.12, 0, '#c8ccd4', 8);
  } },
  { id: 'bottle', behave: 'bottle', mat: 'glass', mass: 0.3, label: 'BOTTLE ROCKET', pts: 25, tint: ['#3a8a4a', '#8a5a2a', '#9ad4c8'], shape: (s) => {
    s.cyl(0.036, 0.036, 0.19, 0, 0, 0, WHITE, 8); s.cyl(0.013, 0.034, 0.08, 0, 0.19, 0, WHITE, 8); s.cyl(0.015, 0.015, 0.02, 0, 0.27, 0, '#d8c060', 6);
  } },
  { id: 'paper', behave: 'paper', mat: 'paper', mass: 0.1, label: 'HOT OFF THE PRESS', pts: 20, shape: (s) => {
    s.box(0.4, 0.014, 0.29, 0, 0, 0, '#ece8dc'); s.box(0.34, 0.004, 0.05, 0, 0.014, -0.09, '#3a3644');
    s.box(0.15, 0.004, 0.12, -0.09, 0.014, 0.04, '#8a8aa0'); s.box(0.15, 0.004, 0.02, 0.09, 0.014, 0.0, '#8a8aa0'); s.box(0.15, 0.004, 0.02, 0.09, 0.014, 0.06, '#8a8aa0');
  } },
  // ---------------------------------------------------------------- fixtures
  { id: 'mailbox', behave: 'fixed', mat: 'metal', mass: 0, fx: 'letters', label: 'RETURN TO SENDER', pts: 50, shape: (s) => {
    s.box(0.08, 0.6, 0.08, 0, 0, 0, DARK); s.box(0.44, 0.52, 0.4, 0, 0.6, 0, WHITE); s.cyl(0.2, 0.2, 0.44, 0, 1.12, 0, WHITE, 10, 0, Math.PI / 2);
    s.box(0.26, 0.03, 0.02, 0, 0.98, 0.205, DARK); s.box(0.12, 0.08, 0.01, 0, 0.75, 0.205, '#f4f0e0');
  } },
  { id: 'pillarbox', behave: 'fixed', mat: 'metal', mass: 0, fx: 'letters', label: 'RETURN TO SENDER', pts: 50, shape: (s) => {
    s.cyl(0.27, 0.29, 0.1, 0, 0, 0, '#2a2a33', 12); s.cyl(0.25, 0.25, 1.15, 0, 0.1, 0, '#d8261e', 12); s.cyl(0.29, 0.26, 0.1, 0, 1.25, 0, '#d8261e', 12);
    s.ball(0.2, 0, 1.36, 0, '#d8261e', 1, 0.45); s.box(0.24, 0.035, 0.04, 0, 1.0, 0.24, '#2a2a33'); s.box(0.14, 0.1, 0.02, 0, 0.78, 0.25, '#f4f0e0');
  } },
  { id: 'hydrant', behave: 'fixed', mat: 'metal', mass: 0, fx: 'hydrant', label: 'OPEN HYDRANT', pts: 100, shape: (s) => {
    s.cyl(0.17, 0.19, 0.08, 0, 0, 0, WHITE, 10); s.cyl(0.12, 0.13, 0.5, 0, 0.08, 0, WHITE, 10); s.cyl(0.14, 0.14, 0.05, 0, 0.56, 0, WHITE, 10);
    s.cyl(0.03, 0.12, 0.12, 0, 0.6, 0, WHITE, 10); s.cyl(0.03, 0.03, 0.05, 0, 0.71, 0, '#c8ccd4', 6);
    s.wheel(0.05, 0.12, 0.13, 0.42, 0, '#c8ccd4'); s.wheel(0.05, 0.12, -0.13, 0.42, 0, '#c8ccd4'); s.wheel(0.065, 0.1, 0, 0.36, 0.13, '#c8ccd4', Math.PI / 2);
  } },
  { id: 'bikerack', behave: 'fixed', mat: 'metal', mass: 0, solidH: 0, rails: [{ a: [-1.2, 0.8, 0], b: [1.2, 0.8, 0], kind: 'rail' }], shape: (s) => {
    for (let i = 0; i < 4; i++) { const x = -1.2 + i * 0.8; s.tube([x, 0, -0.32], [x, 0.8, 0], 0.025, STEEL); s.tube([x, 0, 0.32], [x, 0.8, 0], 0.025, STEEL); }
    s.tube([-1.22, 0.8, 0], [1.22, 0.8, 0], 0.03, STEEL); s.tube([-1.2, 0.3, 0], [1.2, 0.3, 0], 0.02, STEEL);
  } },
  { id: 'bench', behave: 'fixed', mat: 'wood', mass: 0, solidH: 0.45, foot: [-0.9, 0.9, -0.25, 0.22], rails: [{ a: [-0.92, 0.47, 0.2], b: [0.92, 0.47, 0.2], kind: 'coping' }], shape: (s) => {
    for (const x of [-0.75, 0.75]) { s.box(0.06, 0.43, 0.06, x, 0, 0.15, DARK); s.box(0.06, 0.85, 0.06, x, 0, -0.18, DARK); s.box(0.06, 0.04, 0.44, x, 0.6, -0.02, DARK); }
    for (let i = 0; i < 4; i++) s.box(1.84, 0.035, 0.09, 0, 0.42, -0.15 + i * 0.11, WOOD);
    for (let i = 0; i < 3; i++) s.box(1.84, 0.08, 0.03, 0, 0.55 + i * 0.12, -0.2, WOOD, -0.12);
  } },
  { id: 'vending', behave: 'fixed', mat: 'metal', mass: 0, fx: 'vend', label: 'DRINK BREAK', pts: 50, shape: (s) => {
    s.box(1, 1.82, 0.72, 0, 0, 0, WHITE); s.box(0.8, 0.86, 0.02, -0.04, 0.82, 0.36, '#dcefff');
    const drinks = ['#e0302a', '#2f6fd8', '#ffd23f', '#3ab04a', '#ff8a2a', '#f2f0ea'];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) s.box(0.07, 0.18, 0.04, -0.36 + c * 0.13, 0.88 + r * 0.27, 0.37, drinks[(r * 2 + c) % 6]);
    s.box(0.12, 0.5, 0.02, 0.42, 0.95, 0.365, '#2a2a33'); s.box(0.7, 0.16, 0.04, -0.04, 0.22, 0.36, '#2a2a33'); s.box(1.02, 0.06, 0.74, 0, 1.82, 0, '#c8ccd4');
  } },
  { id: 'phonebooth', behave: 'fixed', mat: 'metal', mass: 0, fx: 'ring', label: 'RING RING', pts: 40, shape: (s) => {
    const red = '#d8261e';
    s.box(1, 0.12, 1, 0, 0, 0, red); s.box(0.96, 2.3, 0.96, 0, 0.12, 0, red);
    for (const [rx, ry, x, z] of [[0, 0, 0, 0.49], [0, Math.PI / 2, 0.49, 0], [0, Math.PI / 2, -0.49, 0], [0, 0, 0, -0.49]] as const) {
      for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) {
        const u = -0.18 + c * 0.36, y = 0.9 + r * 0.32;
        s.box(0.3, 0.26, 0.02, ry ? x : u, y, ry ? u : z, '#e8f4ff', rx, ry);
      }
    }
    s.box(1.04, 0.24, 1.04, 0, 2.42, 0, red); s.box(0.7, 0.12, 1.06, 0, 2.48, 0, '#f4f0e0'); s.ball(0.5, 0, 2.62, 0, red, 1, 0.3);
  } },
  { id: 'bollard', behave: 'fixed', mat: 'metal', mass: 0, shape: (s) => {
    s.cyl(0.1, 0.11, 0.88, 0, 0, 0, '#3a3644', 8); s.cyl(0.103, 0.103, 0.07, 0, 0.7, 0, '#f4f0e0', 8); s.ball(0.1, 0, 0.88, 0, '#3a3644', 0, 0.5);
  } },
  { id: 'meter', behave: 'fixed', mat: 'metal', mass: 0, fx: 'coins', label: 'PAY UP', pts: 40, foot: [-0.08, 0.08, -0.08, 0.08], shape: (s) => {
    s.cyl(0.035, 0.04, 1.08, 0, 0, 0, '#59606e', 6); s.box(0.2, 0.3, 0.16, 0, 1.08, 0, '#9aa2b0'); s.box(0.12, 0.1, 0.01, 0, 1.24, 0.08, '#dcefff'); s.ball(0.1, 0, 1.38, 0, '#9aa2b0', 0, 0.5);
  } },
  { id: 'newsbox', behave: 'fixed', mat: 'metal', mass: 0, fx: 'paper', label: 'EXTRA! EXTRA!', pts: 40, tint: ['#2f6fd8', '#e0302a', '#ffd23f', '#3a8a4a', '#f2f0ea'], shape: (s) => {
    for (const x of [-0.18, 0.18]) for (const z of [-0.16, 0.16]) s.box(0.03, 0.3, 0.03, x, 0, z, DARK);
    s.box(0.48, 0.66, 0.44, 0, 0.3, 0, WHITE); s.box(0.34, 0.26, 0.02, 0, 0.62, 0.22, '#dcefff'); s.box(0.26, 0.12, 0.01, 0, 0.68, 0.232, '#ece8dc'); s.box(0.5, 0.05, 0.46, 0, 0.96, 0, WHITE);
  } },
  { id: 'stall', behave: 'fixed', mat: 'wood', mass: 0, fx: 'fruit', label: 'FRUIT SALAD', pts: 80, solidH: 0.95, foot: [-0.8, 0.8, -0.4, 0.4], tint: ['#ffffff', '#ffe0c0', '#d0f0ff'], shape: (s) => {
    s.box(1.6, 0.84, 0.8, 0, 0.06, 0, WOOD); s.box(1.64, 0.05, 0.84, 0, 0.9, 0, '#8a5a34');
    for (const x of [-0.6, 0.6]) s.wheel(0.12, 0.06, x, 0.12, 0.42, DARK, Math.PI / 2);
    for (const [x, z] of [[-0.78, -0.38], [0.78, -0.38], [-0.78, 0.38], [0.78, 0.38]]) s.cyl(0.02, 0.02, 1.2, x, 0.9, z, DARK, 5);
    for (let i = 0; i < 6; i++) s.box(0.3, 0.04, 1.1, -0.75 + i * 0.3 + 0.15, 2.12, 0.02, i % 2 ? WHITE : '#e0453a', -0.12);
    const fr = ['#ff8a2a', '#ffd23f', '#3ab04a', '#e0302a', '#7a3a8a'];
    for (let i = 0; i < 18; i++) s.ball(0.07, -0.65 + (i % 9) * 0.16, 0.98 + Math.floor(i / 9) * 0.06, (Math.floor(i / 9) - 0.5) * 0.3, fr[(i * 7) % 5]);
  } },
  { id: 'shelter', behave: 'fixed', mat: 'metal', mass: 0, solidH: 0, deck: [2.45, -1.7, 1.7, -0.75, 0.75], walls: [[-1.65, 1.65, -0.76, -0.54, 2.1], [-1.72, -1.48, -0.7, 0.55, 2.1]],
    rails: [{ a: [-1.7, 2.47, 0.75], b: [1.7, 2.47, 0.75], kind: 'coping' }, { a: [-1.7, 2.47, -0.75], b: [1.7, 2.47, -0.75], kind: 'coping' }], shape: (s) => {
      for (const x of [-1.6, 1.6]) for (const z of [-0.65, 0.55]) s.cyl(0.04, 0.04, 2.4, x, 0, z, STEEL, 6);
      s.box(3.4, 0.08, 1.5, 0, 2.4, 0, '#59606e'); s.box(3.2, 1.6, 0.03, 0, 0.5, -0.65, '#cfe6f4'); s.box(1.2, 1.6, 0.03, -1.6, 0.5, -0.05, '#cfe6f4', 0, Math.PI / 2);
      s.box(1.9, 0.05, 0.32, 0.3, 0.45, -0.45, WOOD); s.box(0.06, 0.45, 0.06, -0.5, 0, -0.45, DARK); s.box(0.06, 0.45, 0.06, 1.1, 0, -0.45, DARK);
      s.box(0.9, 1.2, 0.04, 1.0, 0.7, -0.62, '#ffd23f');
    } },
  { id: 'planter', behave: 'fixed', mat: 'wood', mass: 0, solidH: 0.55,
    rails: [{ a: [-0.8, 0.56, 0.4], b: [0.8, 0.56, 0.4], kind: 'coping' }, { a: [-0.8, 0.56, -0.4], b: [0.8, 0.56, -0.4], kind: 'coping' }], shape: (s) => {
      s.box(1.6, 0.55, 0.8, 0, 0, 0, '#cfc6b8'); s.box(1.44, 0.02, 0.64, 0, 0.53, 0, '#5a3a26');
      s.ball(0.3, -0.45, 0.72, 0, '#4fae58'); s.ball(0.34, 0.1, 0.76, 0.05, '#3f9a50'); s.ball(0.26, 0.55, 0.7, -0.05, '#6fc860'); s.ball(0.08, 0.3, 0.9, 0.2, '#ff7ab0'); s.ball(0.08, -0.2, 0.92, -0.15, '#ffd23f');
    } },
  // the telephone company's, or the lights': a cabinet on a plinth, and nobody's idea of a thing to look at
  { id: 'cabinet', behave: 'fixed', mat: 'metal', mass: 0, tint: ['#8fa39a', '#a3a7b4', '#7f9a86', '#c4bfae', '#8d95b8'], rails: [{ a: [-0.52, 1.27, 0.2], b: [0.52, 1.27, 0.2], kind: 'coping' }], shape: (s) => {
    s.box(1.02, 0.1, 0.42, 0, 0, 0, '#7d7a88'); s.box(0.96, 1.1, 0.38, 0, 0.1, 0, WHITE); s.box(1.04, 0.07, 0.46, 0, 1.2, 0, '#d6d4de');
    s.box(0.014, 1.02, 0.01, 0, 0.14, 0.19, DARK); s.box(0.03, 0.14, 0.02, 0.07, 0.62, 0.195, DARK); for (let i = 0; i < 3; i++) s.box(0.24, 0.02, 0.01, -0.28, 0.98 + i * 0.045, 0.19, DARK);
  } },
  // ---------------------------------------------------------------- what's in the rooms (interiors.ts)
  { id: 'pin', behave: 'tumble', mat: 'wood', mass: 0.8, label: 'PIN DOWN', pts: 10, shape: (s) => {
    const at: [number, number][] = [[0.03, 0], [0.06, 0.12], [0.03, 0.25], [0.036, 0.32], [0.014, 0.375]];
    for (let i = 0; i + 1 < at.length; i++) s.cyl(at[i + 1][0], at[i][0], at[i + 1][1] - at[i][1], 0, at[i][1], 0, WHITE, 7);
    s.cyl(0.036, 0.0385, 0.022, 0, 0.225, 0, '#e0302a', 7); s.cyl(0.035, 0.035, 0.016, 0, 0.262, 0, '#e0302a', 7);
  } },
  { id: 'bowlball', behave: 'ball', mat: 'wood', mass: 3, label: 'GUTTERSNIPE', pts: 20, tint: ['#e0302a', '#2f6fd8', '#8a3ad0', '#1fa86a'], shape: (s) => {
    s.ball(0.15, 0, 0.15, 0, WHITE, 1); for (const [x, z] of [[0.03, 0.04], [-0.03, 0.04], [0, -0.03]]) s.box(0.026, 0.01, 0.026, x, 0.29, z, '#1c1828');
  } },
  { id: 'basketball', behave: 'ball', mat: 'plastic', mass: 0.5, label: 'AIR BALL', pts: 30, shape: (s) => {
    s.ball(0.125, 0, 0.125, 0, '#f07a2a', 1); s.ball(0.128, 0, 0.125, 0, '#3a2430', 1, 0.16);
  } },
];
const K = Object.fromEntries(KINDS.map((k, i) => [k.id, i])) as Record<string, number>;

/** region-appropriate colours for the things that differ around the world */
function tintFor(id: string, region: RegionId, lat: number, lon: number, r: () => number): string | undefined {
  switch (id) {
    case 'mailbox':
      if (region === 'na') return '#2a4fa8';
      if (region === 'nordic') return lon > 20 ? '#f2c230' : '#d8261e';
      if (region === 'eu' || region === 'med') return lon < -1 && lat < 44 ? '#f2c230' : lat > 44 && lon > 5 && lon < 17 ? '#f2c230' : lon < 8 ? '#f2c230' : '#d8261e';
      if (region === 'east_asia' && lon > 119 && lon < 123 && lat > 21 && lat < 26) return r() < 0.5 ? '#2f7d5b' : '#d8261e';
      return '#d8261e';
    case 'hydrant':
      if (region === 'na') return r() < 0.7 ? '#e0302a' : '#f2c230';
      if (region === 'japan' || region === 'east_asia') return '#e0302a';
      if (region === 'oceania') return '#f2c230';
      return r() < 0.5 ? '#e0302a' : '#c8ccd4';
    case 'vending':
      return ['#f2f0ea', '#e0302a', '#2f6fd8', '#f2f0ea', '#3a8a4a'][Math.floor(r() * 5)];
    default: return undefined;
  }
}

/** how common each kind is per region (multipliers on the base rates; missing = 1) */
const REGION_MIX: Partial<Record<RegionId, Partial<Record<string, number>>>> = {
  na: { hydrant: 1.8, newsbox: 3, meter: 2.5, wheelie: 0.5, scooter: 1.2, mailbox: 0.6, vending: 0.2, stall: 0.3, bicycle: 0.5, bag: 1.6 },
  latam: { stall: 3, hydrant: 0.5, vending: 0.1, newsbox: 0.2, meter: 0.3, scooter: 0.4, bicycle: 0.7, bag: 1.4 },
  uk: { pillarbox: 1, phonebooth: 1, wheelie: 2, meter: 0.8, hydrant: 0, newsbox: 0.2, vending: 0.1, stall: 0.5, scooter: 0.8 },
  nordic: { bicycle: 3, scooter: 1.5, hydrant: 0.3, newsbox: 0.1, vending: 0.2, stall: 0.3, meter: 0.6 },
  eu: { bicycle: 2, scooter: 1.6, hydrant: 0.4, newsbox: 0.1, vending: 0.3, stall: 0.6, meter: 1, chair: 1.4 },
  med: { scooter: 1.4, hydrant: 0.3, newsbox: 0.2, vending: 0.2, stall: 1.2, meter: 0.8, chair: 1.8, plant: 1.5 },
  mena: { stall: 3, hydrant: 0.3, newsbox: 0.1, vending: 0.2, meter: 0.2, scooter: 0.3, bicycle: 0.4, crate: 1.6 },
  africa: { stall: 3.5, hydrant: 0.2, newsbox: 0.1, vending: 0.1, meter: 0.1, scooter: 0.1, bicycle: 0.6, crate: 2, box: 1.5 },
  south_asia: { stall: 3.5, hydrant: 0.1, newsbox: 0.1, vending: 0.1, meter: 0.1, scooter: 0.2, bicycle: 1.2, crate: 1.5, bag: 1.3 },
  se_asia: { stall: 3.5, hydrant: 0.4, newsbox: 0.1, vending: 0.6, meter: 0.2, scooter: 0.3, plant: 2, chair: 1.6, wheelie: 0.3 },
  japan: { vending: 3.5, bicycle: 3, hydrant: 0.35, newsbox: 0, meter: 0.4, stall: 0.3, scooter: 0.2, plant: 2.5, cone: 1, bag: 0.4, wheelie: 0.1, chair: 0.3, mailbox: 0.7, trashcan: 0.25, can: 0.4, paper: 0.4, bottle: 0.3 },
  east_asia: { vending: 1.5, bicycle: 1.6, stall: 1.6, newsbox: 0.1, meter: 0.4, scooter: 1.2, plant: 1.5, wheelie: 0.2, chair: 0.6 },
  oceania: { hydrant: 0.6, wheelie: 2, newsbox: 0.4, scooter: 1.4, meter: 1, vending: 0.2, stall: 0.4 },
};

/** ten pins at the end of a lane: how many are down, since when, and when the last one went */
interface Rack { pins: Item[]; down: number; t: number; said: boolean; x: number; z: number }

export interface Item {
  k: number; idx: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  q: THREE.Quaternion; w: THREE.Vector3;
  /** vertical squash (crushed cans) */
  sy: number;
  /** 0 at home, 1 moving, 2 displaced and resting, 3 gone */
  st: number;
  hx: number; hz: number; hy: number;
  home: [number, number, number, number];
  scored: boolean; ground: boolean; slow: number; tipped: boolean;
  /** hit cooldown */
  cd: number;
  dirty: boolean;
  /** how it stands at home, where the ground slopes */
  hq?: THREE.Quaternion;
  /** afloat on a river or lake */
  wet?: boolean;
  /** the ten pins it's one of, and whether it's been counted down yet */
  rack?: Rack; down?: boolean;
}

/** light things bob on the water; metal furniture, plant pots and the like go to the bottom */
const floats = (d: { id: string; mat: Mat }) => d.id !== 'plant' && (d.mat === 'plastic' || d.mat === 'wood' || d.mat === 'paper' || d.id === 'can' || d.id === 'bottle');

interface Fixed { k: number; x: number; y: number; z: number; ang: number; r: number; cd: number; spray: number }

const DOWN = new THREE.Vector3(0, -1, 0), UPW = new THREE.Vector3(0, 1, 0), under = new THREE.Vector3(), v3 = new THREE.Vector3();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
const WATER = [new THREE.Color(0xbfefff), new THREE.Color(0xffffff), new THREE.Color(0x6fd0ff)];
const PAPER = [new THREE.Color(0xf4f0e6), new THREE.Color(0xffffff), new THREE.Color(0xd8d4c8)];
const GLASS = [new THREE.Color(0xdff8e8), new THREE.Color(0x8ad49a), new THREE.Color(0xffffff)];
const COINS = [new THREE.Color(0xffd23f), new THREE.Color(0xfff2a0), new THREE.Color(0xc8ccd4)];
const FRUIT = [new THREE.Color(0xff8a2a), new THREE.Color(0xffd23f), new THREE.Color(0x3ab04a), new THREE.Color(0xe0302a)];
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), mtx = new THREE.Matrix4(), scl = new THREE.Vector3(), nrm = new THREE.Vector3();

export class Clutter implements Actor {
  readonly group = new THREE.Group();
  readonly items: Item[] = [];
  readonly fixed: Fixed[] = [];
  /** the fixtures somebody's just run into, till they've settled: the rest needn't be gone through */
  private struck: Fixed[] = [];
  /** placed count per kind id (tests, stats) */
  readonly counts: Record<string, number> = {};
  private meshes: THREE.InstancedMesh[] = [];
  /** each kind drawn only near the player */
  private near: NearInstances[] = [];
  private grid = new Map<number, number[]>();
  private fgrid = new Map<number, number[]>();
  private active: Item[] = [];
  private displaced = new Set<Item>();
  private occ = new Set<number>();
  private rnd: () => number;
  private resetT = 0;
  private lastSfx = 0;
  private spares: Item[] = [];
  private racks: Rack[] = [];
  private center: THREE.Vector3[] = [];

  constructor(private md: MapData, private world: World, private roads: RoadIndex, region: RegionId, detail: number, seed: number, avoid?: THREE.Vector3, indoors: (Loose & { room: number })[] = []) {
    this.group.name = 'clutter';
    this.rnd = mulberry32(seed);
    const geos = KINDS.map((k) => { const s = new Shape(); k.shape(s); return s.geometry(); });
    // centre each geometry on its bounding box, so it can tumble about its middle
    // (sizes as built, before centring: placement asks for them a lot)
    this.boxes = geos.map((g) => g.boundingBox!.clone());
    for (const g of geos) { const b = g.boundingBox!; const c = new THREE.Vector3(); b.getCenter(c); g.translate(-c.x, -c.y, -c.z); this.center.push(c); g.computeBoundingBox(); }
    const placed: { k: number; x: number; z: number; ang: number; tint?: string; y?: number; rack?: string }[] = [];
    const mix = REGION_MIX[region] ?? {};
    const rate = (id: string) => (mix[id] ?? (id === 'pillarbox' || id === 'phonebooth' ? 0 : 1));
    const lat = md.proj.lat0, lon = md.proj.lon0;
    const R = this.rnd;
    const half = md.half - 2;
    const radius = (k: number) => { const b = geos[k].boundingBox!; return Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2; };
    const occKey = (i: number, j: number) => i * 40009 + j;
    const fits = (k: number, x: number, z: number, ang: number, onRoad = false) => {
      if (Math.abs(x) > half || Math.abs(z) > half) return false;
      if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < 4) return false;
      const rr = radius(k);
      if (!openGround(world, x, z, Math.min(rr, 1.2))) return false;
      if (!onRoad && roads.clearance(x, z, true) < 0.2) return false;
      if (world.normalAt(x, z, nrm, world.terrainAt(x, z) + 0.5).y < 0.93) return false;
      // footprint on a 0.5 m occupancy grid
      const b = geos[k].boundingBox!, c = Math.cos(ang), s = Math.sin(ang);
      const keys: number[] = [];
      for (let u = b.min.x - 0.1; u <= b.max.x + 0.1; u += 0.5) for (let v = b.min.z - 0.1; v <= b.max.z + 0.1; v += 0.5) {
        const px = x + u * c - v * s, pz = z + u * s + v * c, key = occKey(Math.floor(px * 2), Math.floor(pz * 2));
        if (this.occ.has(key)) return false;
        // every bit of it on the pavement, none in the traffic
        if (!onRoad && roads.clearance(px, pz, true) < 0.1) return false;
        keys.push(key);
      }
      for (const key of keys) this.occ.add(key);
      return true;
    };
    const put = (id: string, x: number, z: number, ang: number, onRoad = false) => {
      const k = K[id];
      if (k === undefined || !fits(k, x, z, ang, onRoad)) return false;
      const def = KINDS[k];
      const tint = tintFor(id, region, lat, lon, R) ?? (def.tint ? def.tint[Math.floor(R() * def.tint.length)] : undefined);
      placed.push({ k, x, z, ang, tint });
      return true;
    };
    /** move a point (often inside a building) out to the pavement of its nearest street, facing it */
    const kerb = (x: number, z: number, off = 1.1, car = true) => {
      const n = roads.nearest(x, z, car);
      if (!n || n.d > 40) return null;
      const c = Math.cos(n.ang), s = Math.sin(n.ang), w = n.road.width / 2 + off;
      // foot of the perpendicular onto the centreline, then out to the kerb on the point's side
      const p = n.road.pts;
      let bx = x, bz = z, bd = Infinity;
      for (let i = 0; i < p.length / 2 - 1; i++) {
        const ax = p[i * 2], az = p[i * 2 + 1], dx = p[i * 2 + 2] - ax, dz = p[i * 2 + 3] - az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        const fx = ax + dx * t, fz = az + dz * t, d = Math.hypot(x - fx, z - fz);
        if (d < bd) { bd = d; bx = fx; bz = fz; }
      }
      const vx = -s * n.side, vz = c * n.side;
      // facing the road: local +z toward the street
      return { x: bx + vx * w, z: bz + vz * w, ang: n.ang + (n.side > 0 ? Math.PI : 0), along: n.ang };
    };
    const pick = (table: [string, number][]) => {
      let tot = 0;
      for (const [id, w] of table) tot += w * rate(id);
      let r = R() * tot;
      for (const [id, w] of table) { r -= w * rate(id); if (r <= 0) return id; }
      return null;
    };
    const near = (x: number, z: number, ang: number, du: number, dv: number) => ({ x: x + du * Math.cos(ang) - dv * Math.sin(ang), z: z + du * Math.sin(ang) + dv * Math.cos(ang) });

    // ---- what the city asked for (cones round road works, a food truck's tables)
    for (const a of md.extraClutter ?? []) put(a.id, a.x, a.z, a.ang, a.onRoad);

    // ---- mapped furniture first: it's where the map says it is
    for (const p of md.pois) {
      const sub = p.sub ?? '';
      if (sub === 'bench' || sub === 'waste_basket' || sub === 'fire_hydrant' || sub === 'bollard' || sub === 'post_box' || sub === 'vending_machine' || sub === 'telephone' || sub === 'bicycle_parking') {
        const n = roads.nearest(p.x, p.z);
        const ang = n ? n.ang + (n.side > 0 ? Math.PI : 0) : R() * 6.28;
        const id = sub === 'bench' ? 'bench' : sub === 'waste_basket' ? 'trashcan' : sub === 'fire_hydrant' ? 'hydrant' : sub === 'bollard' ? 'bollard'
          : sub === 'post_box' ? (region === 'uk' ? 'pillarbox' : 'mailbox') : sub === 'vending_machine' ? 'vending' : sub === 'telephone' ? (region === 'uk' ? 'phonebooth' : '') : 'bikerack';
        if (!id) continue;
        if (!put(id, p.x, p.z, ang)) { const kb = kerb(p.x, p.z, 0.9); if (kb) put(id, kb.x, kb.z, kb.ang); }
        if (id === 'bikerack' && R() < 0.8 * Math.min(1.5, rate('bicycle'))) {
          for (let i = 0; i < 1 + Math.floor(R() * 3); i++) { const o = near(p.x, p.z, ang, -0.8 + i * 0.8, 0.9); put('bicycle', o.x, o.z, ang + Math.PI / 2 + (R() - 0.5) * 0.2); }
        }
        continue;
      }
      if (p.kind === 'food' && R() < 0.3 * detail * Math.min(2, rate('chair'))) {
        // a café terrace on the pavement out front
        const kb = kerb(p.x, p.z, 1.6, true);
        if (!kb) continue;
        for (let t = 0; t < 1 + Math.floor(R() * 2); t++) {
          const o = near(kb.x, kb.z, kb.along, (t - 0.5) * 2.4, 0);
          if (!put('table', o.x, o.z, R() * 6.28)) continue;
          for (const sgn of [1, -1]) { const c = near(o.x, o.z, kb.along, sgn * 0.8, 0); put('chair', c.x, c.z, kb.along + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2) + (R() - 0.5) * 0.5 + Math.PI); }
        }
        if (R() < 0.5) { const o = near(kb.x, kb.z, kb.along, 3.4, 0.2); put('aframe', o.x, o.z, kb.along + Math.PI / 2 + (R() - 0.5) * 0.3); }
        continue;
      }
      if (p.kind === 'shop') {
        const kb = kerb(p.x, p.z, 0.9, true);
        if (!kb) continue;
        if (sub === 'supermarket' || sub === 'convenience' && R() < 0.3) {
          for (let i = 0; i < 2 + Math.floor(R() * 3); i++) { const o = near(kb.x, kb.z, kb.along, (R() - 0.5) * 5, (R() - 0.5) * 1.2); put('cart', o.x, o.z, R() * 6.28); }
          continue;
        }
        const r = R();
        if (r < 0.2 * detail) put('aframe', kb.x, kb.z, kb.along + Math.PI / 2 + (R() - 0.5) * 0.3);
        else if (r < 0.48 * detail) {
          // deliveries: a stack of crates and boxes by the door
          for (let i = 0; i < 2 + Math.floor(R() * 3); i++) { const o = near(kb.x, kb.z, kb.along, (R() - 0.5) * 1.6, (R() - 0.5) * 0.8); put(R() < 0.5 * rate('crate') / (rate('crate') + rate('box')) * 2 ? 'crate' : 'box', o.x, o.z, kb.along + (R() - 0.5) * 0.6); }
        } else if (r < 0.3 * detail + 0.1 * Math.min(2, rate('plant'))) {
          for (const sgn of [1, -1]) { const o = near(kb.x, kb.z, kb.along, sgn * 1.1, -0.2); put('plant', o.x, o.z, R() * 6.28); }
        } else if (r < 0.7 * detail) put('bag', kb.x, kb.z, R() * 6.28);
        continue;
      }
      if (sub === 'marketplace') {
        for (let i = 0; i < 10; i++) { const a = R() * 6.28, d = 2 + R() * 14; put('stall', p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, Math.round(R() * 4) * Math.PI / 2); }
        continue;
      }
      if (sub === 'recycling' || sub === 'waste_disposal') {
        for (let i = 0; i < 3; i++) { const o = near(p.x, p.z, 0, i * 0.75, 0); put('wheelie', o.x, o.z, (R() - 0.5) * 0.3); }
        continue;
      }
      if (p.kind === 'bus' && R() < 0.7) {
        const kb = kerb(p.x, p.z, 1.6, true);
        if (kb && !put('shelter', kb.x, kb.z, kb.ang + Math.PI)) put('bench', kb.x, kb.z, kb.ang + Math.PI);
      }
    }

    // ---- along the pavements: every few metres, something the street might have
    const sideTable = (cls: string, big: boolean): [string, number][] => {
      const resi = /residential|living_street|unclassified/.test(cls);
      return [
        ['hydrant', resi ? 1.2 : 1.4], ['mailbox', 0.3], ['pillarbox', 0.3], ['trashcan', big ? 1 : 0.5], ['wheelie', resi ? 1.2 : 0.2],
        ['meter', big ? 1.2 : 0], ['newsbox', big ? 1.2 : 0.1], ['vending', big ? 0.7 : 0.5], ['phonebooth', big ? 0.2 : 0.05], ['bollard', 0.12],
        ['bench', big ? 0.6 : 0.3], ['bikerack', big ? 0.5 : 0.15], ['scooter', big ? 1.2 : 0.5], ['bicycle', 0.6], ['stall', big ? 1.1 : 0.25],
        ['bag', big ? 0.6 : 0.3], ['box', 0.2], ['plant', resi ? 0.3 : 0.12], ['cone', 0.06], ['sawhorse', 0.05],
        ['can', 1.1], ['bottle', 0.6], ['paper', 0.8], ['ball', resi ? 0.1 : 0],
      ];
    };
    let budget = Math.round(2600 * detail);
    for (const r of md.roads) {
      if (!r.car || r.bridge || /motorway|trunk|service|track/.test(r.cls)) continue;
      const big = /primary|secondary|tertiary/.test(r.cls);
      const table = sideTable(r.cls, big);
      const spacing = (big ? 11 : 17) / detail;
      for (const sgn of [1, -1]) {
        const line = offsetLine(r.pts, sgn * (r.width / 2 + 0.9));
        let acc = R() * spacing;
        for (let i = 0; i < line.length / 2 - 1 && budget > 0; i++) {
          const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
          const len = Math.hypot(bx - ax, bz - az), along = Math.atan2(bz - az, bx - ax);
          while (acc < len && budget > 0) {
            const t = acc / len, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
            acc += spacing * (0.5 + R());
            const id = pick(table);
            if (!id) continue;
            // face the street: +z toward the road, which is on the -sgn side of the offset line
            const ang = along + (sgn > 0 ? Math.PI : 0);
            const def = KINDS[K[id]];
            const yaw = def.behave === 'crush' || def.behave === 'paper' || def.behave === 'bottle' || id === 'ball' || id === 'bag' ? R() * 6.28 : ang + (def.behave === 'fixed' ? 0 : (R() - 0.5) * 0.4);
            // things that come in groups
            const n = id === 'scooter' ? 1 + Math.floor(R() * 3) : id === 'bicycle' ? 1 + Math.floor(R() * 4) : id === 'newsbox' ? 2 + Math.floor(R() * 2) : id === 'bag' ? 1 + Math.floor(R() * 4)
              : id === 'cone' ? 3 + Math.floor(R() * 4) : id === 'wheelie' ? 1 + Math.floor(R() * 2) : id === 'bollard' ? 3 + Math.floor(R() * 3) : id === 'vending' && region === 'japan' ? 1 + Math.floor(R() * 3) : 1;
            const step = id === 'cone' ? 1.6 : id === 'bicycle' ? 0.7 : id === 'bollard' ? 1.4 : id === 'vending' ? 1.05 : id === 'newsbox' ? 0.55 : id === 'bag' ? 0.5 : 0.8;
            const yy0 = id === 'scooter' || id === 'bicycle' ? yaw + Math.PI / 2 : yaw;
            const bb = this.box(K[id]), rel = yy0 - ang;
            const depth = Math.abs((bb.max.x - bb.min.x) / 2 * Math.sin(rel)) + Math.abs((bb.max.z - bb.min.z) / 2 * Math.cos(rel));
            const back = def.behave === 'fixed' || id === 'scooter' || id === 'bicycle' ? Math.max(0, depth - 0.5) : 0;
            for (let j = 0; j < n; j++) {
              const o = near(x, z, along, j * step, id === 'cone' ? -sgn * 1.4 : sgn * back);
              const yy = id === 'bag' ? R() * 6.28 : id === 'scooter' || id === 'bicycle' ? yy0 + (R() - 0.5) * 0.3 : yaw;
              if (put(id, o.x, o.z, yy, id === 'cone')) budget--;
            }
          }
          acc -= len;
        }
      }
    }
    // ---- park paths and pedestrian streets: benches and bins, planters, the odd ball on the grass
    const parks = md.areas.filter((a) => a.kind === 'park' || a.kind === 'grass');
    const inPark = (x: number, z: number) => parks.some((a) => { const b = bounds(a.outer); return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && pointInRing(x, z, a.outer); });
    for (const r of md.roads) {
      if (r.car || r.bridge || !/footway|path|pedestrian/.test(r.cls)) continue;
      const ped = r.cls === 'pedestrian';
      const spacing = (ped ? 14 : 24) / detail;
      let acc = R() * spacing;
      const p = r.pts;
      for (let i = 0; i < p.length / 2 - 1 && budget > 0; i++) {
        const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
        const len = Math.hypot(bx - ax, bz - az), along = Math.atan2(bz - az, bx - ax);
        while (acc < len) {
          const t = acc / len, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
          acc += spacing * (0.6 + R() * 0.8);
          const park = inPark(cx, cz);
          if (!park && !ped && R() < 0.6) continue;
          const sgn = R() < 0.5 ? 1 : -1, off = r.width / 2 + (ped ? -0.6 : 0.7);
          const x = cx - Math.sin(along) * off * sgn, z = cz + Math.cos(along) * off * sgn;
          const ang = along + (sgn > 0 ? Math.PI : 0);
          const id = park ? pick([['bench', 3], ['trashcan', 1.2], ['ball', 0.3], ['can', 0.6], ['paper', 0.5], ['bikerack', 0.2]])
            : pick([['planter', 1.6], ['bench', 1.4], ['trashcan', 1], ['stall', 1.2], ['bollard', 0.5], ['chair', 0.3], ['aframe', 0.6], ['can', 0.6], ['bottle', 0.4], ['paper', 0.6], ['bikerack', 0.5], ['scooter', 0.5], ['bicycle', 0.5], ['vending', 0.4]]);
          if (!id) continue;
          const def = KINDS[K[id]];
          const tx = id === 'ball' ? cx + (R() - 0.5) * 12 : x, tz = id === 'ball' ? cz + (R() - 0.5) * 12 : z;
          if (put(id, tx, tz, def.behave === 'fixed' || id === 'aframe' ? ang : R() * 6.28)) budget--;
        }
        acc -= len;
      }
    }

    // ---- cabinets by the kerb on the bigger streets, dice of their own (the rest stays where it was)
    {
      const q = mulberry32(seed ^ 0x3ab1); let left = 70;
      for (const r of md.roads) {
        if (!r.car || r.bridge || !/primary|secondary|tertiary|residential/.test(r.cls)) continue;
        for (let k = 0, d = 20 + q() * 90; k + 3 < r.pts.length && left > 0; k += 2) {
          const ax = r.pts[k], az = r.pts[k + 1], dx = r.pts[k + 2] - ax, dz = r.pts[k + 3] - az, l = Math.hypot(dx, dz) || 1;
          for (; d < l; d += 80 + q() * 150) { const e = q() < 0.5 ? 1 : -1, o = (r.width / 2 + 1.35) * e, x = ax + (dx * d - dz * o) / l, z = az + (dz * d + dx * o) / l, tint = q(); if (left > 0 && fits(K.cabinet, x, z, Math.atan2(dz, dx) + (e > 0 ? 0 : Math.PI))) { placed.push({ k: K.cabinet, x, z, ang: Math.atan2(dz, dx) + (e > 0 ? 0 : Math.PI), tint: KINDS[K.cabinet].tint![Math.floor(tint * 5)] }); left--; } }
          d -= l;
        }
      }
    }

    // ---- what the rooms have lying about, where they say
    for (const q of indoors) if (K[q.id] !== undefined) placed.push({ k: K[q.id], x: q.x, y: q.y, z: q.z, ang: q.ang, tint: q.tint ?? KINDS[K[q.id]].tint?.[0], rack: q.rack === undefined ? undefined : `${q.room}/${q.rack}` });
    const racks = new Map<string, Rack>();

    // ---- build: an instanced mesh per kind; solid fixtures go into the collision world
    const byKind: number[][] = KINDS.map(() => []);
    placed.forEach((p, i) => byKind[p.k].push(i));
    const mat = toon(0xffffff, { vertexColors: true, detail: false, bands: 3 });
    const col = new THREE.Color();
    for (let k = 0; k < KINDS.length; k++) {
      const list = byKind[k], def = KINDS[k];
      this.counts[def.id] = list.length;
      // a few spare cans for the vending machines to drop
      const spare = def.id === 'can' ? 6 : 0;
      const mesh = new THREE.InstancedMesh(geos[k], mat, Math.max(1, list.length + spare));
      mesh.count = list.length + spare;
      mesh.name = def.id;
      const b = geos[k].boundingBox!, hx = (b.max.x - b.min.x) / 2, hy = (b.max.y - b.min.y) / 2, hz = (b.max.z - b.min.z) / 2;
      list.forEach((pi, idx) => {
        const p = placed[pi], y0 = p.y ?? world.terrainAt(p.x, p.z);
        col.set(p.tint ?? '#ffffff');
        mesh.setColorAt(idx, col);
        if (def.behave === 'fixed') {
          // the geometry was centred on its box: put that centre back where it sits in the item's own frame
          const c = this.center[k], ca = Math.cos(p.ang), sa = Math.sin(p.ang);
          mtx.compose(v1.set(p.x + c.x * ca - c.z * sa, y0 + c.y, p.z + c.x * sa + c.z * ca), qa.setFromAxisAngle(v2.set(0, 1, 0), -p.ang), scl.set(1, 1, 1));
          mesh.setMatrixAt(idx, mtx);
          this.addFixed(k, p.x, y0, p.z, p.ang, [c.x - hx, c.x + hx, c.z - hz, c.z + hz], b.max.y - b.min.y);
          return;
        }
        const it: Item = {
          k, idx, x: p.x, y: y0 + hy, z: p.z, vx: 0, vy: 0, vz: 0,
          q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -p.ang), w: new THREE.Vector3(), sy: 1, st: 0,
          hx, hy, hz, home: [p.x, y0 + hy, p.z, -p.ang], scored: false, ground: true, slow: 0, tipped: false, dirty: true, cd: 0,
        };
        // on a slope it stands with it, all of its underside on the ground
        if (p.y === undefined) {
          world.normalAt(p.x, p.z, nrm, y0 + 0.4);
          if (nrm.y < 0.9995 && nrm.y > 0.8) { it.q.premultiply(qb.setFromUnitVectors(UPW, nrm)); it.hq = it.q.clone(); it.home[1] = it.y = y0 + this.support(it, nrm); }
        }
        this.items.push(it);
        if (p.rack) { let k = racks.get(p.rack); if (!k) { racks.set(p.rack, (k = { pins: [], down: 0, t: 0, said: false, x: p.x, z: p.z })); this.racks.push(k); } k.pins.push(it); it.rack = k; }
        const key = this.cell(p.x, p.z);
        let l = this.grid.get(key);
        if (!l) this.grid.set(key, l = []);
        l.push(this.items.length - 1);
        this.write(it, mesh);
      });
      for (let s = 0; s < spare; s++) {
        const it: Item = { k, idx: list.length + s, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, q: new THREE.Quaternion(), w: new THREE.Vector3(), sy: 1, st: 3, hx, hy, hz, home: [0, -999, 0, 0], scored: true, ground: true, slow: 0, tipped: false, dirty: true, cd: 0 };
        this.spares.push(it);
        mesh.setColorAt(it.idx, col.set(['#e0302a', '#2f6fd8', '#ffd23f', '#3ab04a'][s % 4]));
        this.write(it, mesh);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // bounds: the whole square (things get knocked about)
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, world.terrainAt(0, 0), 0), md.half * 1.5 + 50);
      mesh.frustumCulled = list.length > 0;
      mesh.visible = list.length + spare > 0;
      this.meshes.push(mesh);
      this.group.add(mesh);
      this.near.push(nearOnly(mesh, 130));
    }
  }

  /** told when something's moved, and to where (its paint goes with it) */
  onMove: ((it: Item, m: THREE.Matrix4) => void) | null = null;
  /** everything there is of some kinds: which it is, where it stands (its own axes: x along it, z out of its front, y up from the ground) and, if it can move, the thing itself */
  *all(ids: Set<string>): Generator<{ id: string; m: THREE.Matrix4; it?: Item; c: THREE.Vector3; hy: number }> {
    const Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (const f of this.fixed) { const id = KINDS[f.k].id; if (ids.has(id)) yield { id, m: new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.y, f.z), new THREE.Quaternion().setFromAxisAngle(Y, -f.ang), one), c: new THREE.Vector3(), hy: 0 }; }
    for (const it of this.items) { const id = KINDS[it.k].id; if (ids.has(id) && it.st !== 3) yield { id, it, m: new THREE.Matrix4().compose(new THREE.Vector3(it.x, it.y, it.z), it.q, one), c: this.center[it.k], hy: this.center[it.k].y }; }
  }

  private boxes: THREE.Box3[] = [];
  private box(k: number) { return this.boxes[k]; }

  private cell(x: number, z: number) { return Math.floor(x / 4) * 100003 + Math.floor(z / 4); }

  private addFixed(k: number, x: number, y: number, z: number, ang: number, box: [number, number, number, number], h: number) {
    const def = KINDS[k], c = Math.cos(ang), s = Math.sin(ang);
    const solid = def.solidH ?? h;
    if (solid > 0) {
      const [u0, u1, v0, v1] = def.foot ?? box;
      this.world.add(new Oriented(x, z, ang, y, u0, u1, v0, v1, () => solid, def.id));
    }
    for (const [u0, u1, v0, v1, wh] of def.walls ?? []) this.world.add(new Oriented(x, z, ang, y, u0, u1, v0, v1, () => wh, def.id));
    if (def.deck) {
      const [dy, u0, u1, v0, v1] = def.deck;
      this.world.add(new Oriented(x, z, ang, y, u0, u1, v0, v1, () => dy, def.id, false, true));
    }
    // local (u, y, v) to world: u along (c, s), v along (-s, c); the mesh's local z is v
    const w = (p: [number, number, number]) => new THREE.Vector3(x + p[0] * c - p[2] * s, y + p[1], z + p[0] * s + p[2] * c);
    for (const r of def.rails ?? []) this.world.addRail(new Rail(w(r.a), w(r.b), def.id, r.kind));
    this.fixed.push({ k, x, y, z, ang, r: Math.max(box[1] - box[0], box[3] - box[2]) / 2, cd: 0, spray: 0 });
    const key = this.cell(x, z);
    let l = this.fgrid.get(key);
    if (!l) this.fgrid.set(key, l = []);
    l.push(this.fixed.length - 1);
  }

  private write(it: Item, mesh = this.meshes[it.k]) {
    if (it.st === 3) mtx.makeScale(0, 0, 0).setPosition(0, -999, 0);
    else mtx.compose(v1.set(it.x, it.y, it.z), it.q, scl.set(1, it.sy, 1));
    this.onMove?.(it, mtx);
    const near = this.near[it.k];
    if (near && mesh === near.mesh) near.setMatrix(it.idx, mtx);
    else { mesh.setMatrixAt(it.idx, mtx); mesh.instanceMatrix.needsUpdate = true; }
  }

  /** how far below its centre the lowest corner of the bounding box sits, at the current orientation (`n`: how far over a slope its centre has to be, for none of it to be in it) */
  private support(it: Item, n: THREE.Vector3 = UPW) {
    let m = 0;
    for (let i = 0; i < 8; i++) {
      v1.set(i & 1 ? it.hx : -it.hx, (i & 2 ? it.hy : -it.hy) * it.sy, i & 4 ? it.hz : -it.hz).applyQuaternion(it.q);
      const d = -v1.dot(n); if (d > m) m = d;
    }
    return m / Math.max(0.3, n.y);
  }

  /** bobbing and drifting on the water; false once it has washed up somewhere dry */
  private swim(it: Item, dt: number, ses: Session) {
    const world = this.world, wy = world.waterAt(it.x, it.z), sup = this.support(it);
    if (isNaN(wy) || world.groundAt(it.x, it.z, wy + 0.5) > wy + 0.05) { it.wet = false; return false; }
    // ride low in the water, bobbing, with a lazy rocking
    const target = wy + sup * 0.25 + Math.sin(ses.time * 1.7 + it.idx) * 0.05;
    it.vy += ((target - it.y) * 18 - it.vy * 5) * dt;
    const k = Math.exp(-0.7 * dt);
    it.vx *= k; it.vz *= k;
    // a slow current of its own, so nothing sits dead still
    it.vx += Math.sin(it.idx * 1.3) * 0.15 * dt; it.vz += Math.cos(it.idx * 0.7) * 0.15 * dt;
    const nx = it.x + it.vx * dt, nz = it.z + it.vz * dt;
    // banks and walls turn it round
    if (world.groundAt(nx, nz, wy + 0.5) > wy + 0.05 || isNaN(world.waterAt(nx, nz))) { it.vx *= -0.4; it.vz *= -0.4; }
    else { it.x = nx; it.z = nz; }
    it.y += it.vy * dt;
    it.w.multiplyScalar(Math.exp(-1.5 * dt));
    it.w.x += Math.sin(ses.time * 1.3 + it.idx) * 0.3 * dt; it.w.z += Math.cos(ses.time * 1.1 + it.idx * 2) * 0.3 * dt;
    const wl = it.w.length();
    if (wl > 1e-3) { qa.setFromAxisAngle(v2.copy(it.w).divideScalar(wl), wl * dt); it.q.premultiply(qa).normalize(); }
    return true;
  }

  private sound(ses: Session, mat: Mat, pos: THREE.Vector3, power: number) {
    if (ses.time - this.lastSfx < 0.05) return;
    this.lastSfx = ses.time;
    ses.sfx(mat === 'metal' ? 'hitMetal' : mat === 'plastic' ? 'hitPlastic' : mat === 'wood' ? 'hitWood' : mat === 'paper' ? 'hitPaper' : 'hitGlass', pos, Math.min(1, power));
  }

  private launch(it: Item) {
    if (it.st === 0 || it.st === 2) {
      if (it.st === 0) this.displaced.add(it);
      if (it.rack && !it.down) { it.down = true; it.rack.down++; it.rack.t = 0; }
      it.st = 1;
      this.active.push(it);
    }
    it.ground = false; it.slow = 0;
  }

  /** the skater meets a loose item */
  private hit(it: Item, ses: Session, nx: number, nz: number, vn: number) {
    const P = ses.player, def = KINDS[it.k];
    const sp = Math.hypot(P.vel.x, P.vel.z);
    v1.set(it.x, it.y, it.z);
    if (def.behave === 'crush') {
      if (it.sy > 0.5) {
        it.sy = 0.28; it.vy = 1.4; it.vx = nx * 1.2 + P.vel.x * 0.15; it.vz = nz * 1.2 + P.vel.z * 0.15;
        it.w.set((this.rnd() - 0.5) * 6, (this.rnd() - 0.5) * 10, (this.rnd() - 0.5) * 6);
        this.sound(ses, 'metal', v1, 0.4);
        if (!it.scored) { it.scored = true; P.addTrick(ses, def.label!, def.pts!); }
        this.launch(it);
        return;
      }
    }
    if (def.behave === 'bottle' && sp > 8.5) {
      // smashed
      it.st = 3; it.dirty = true;
      ses.particles.burst(v1, 14, GLASS, 4, 0.6, 12);
      this.sound(ses, 'glass', v1, 1);
      if (!it.scored) { it.scored = true; P.addTrick(ses, 'SMASH', def.pts!); }
      return;
    }
    if (def.behave === 'paper') {
      it.vx = P.vel.x * 0.55 + nx * 1.5; it.vz = P.vel.z * 0.55 + nz * 1.5; it.vy = 2.2 + sp * 0.18;
      it.w.set((this.rnd() - 0.5) * 14, (this.rnd() - 0.5) * 8, (this.rnd() - 0.5) * 14);
      this.sound(ses, 'paper', v1, 0.6);
      if (!it.scored && sp > 4) { it.scored = true; P.addTrick(ses, def.label!, def.pts!); }
      this.launch(it);
      return;
    }
    // knocked: momentum shared by mass, plus a kick upward and a spin
    const m = def.mass, share = Math.max(0.45, Math.min(1.15, 1.25 - m * 0.05));
    it.vx += nx * vn * share + P.vel.x * 0.12;
    it.vz += nz * vn * share + P.vel.z * 0.12;
    it.cd = 0.35;
    const tipping = def.behave === 'tumble' || def.behave === 'bottle' || (def.behave === 'roll' && (it.tipped || vn > 7));
    if (def.behave === 'roll' && vn > 7) it.tipped = true;
    if (tipping) {
      it.vy += Math.min(4.5, 0.8 + vn * 0.22 * share);
      // spin about the horizontal axis across the hit, plus some wobble
      it.w.x += Math.min(14, (nz * vn * 1.2 * share) / Math.max(0.3, it.hy * 2)) + (this.rnd() - 0.5) * 3;
      it.w.z += Math.max(-14, Math.min(14, (-nx * vn * 1.2 * share) / Math.max(0.3, it.hy * 2))) + (this.rnd() - 0.5) * 3;
      it.w.y += (this.rnd() - 0.5) * 6;
    } else if (def.behave === 'ball') {
      it.vy += 1.2 + vn * 0.25;
    } else {
      it.w.y += (this.rnd() - 0.5) * vn * 0.6;
    }
    // the skater loses a little speed to heavier things
    const drag = Math.min(0.25, 0.02 + m * 0.012);
    P.vel.x *= 1 - drag; P.vel.z *= 1 - drag;
    this.sound(ses, def.mat, v1, vn / 10);
    ses.puffs.ring(v2.set(it.x, it.y - it.hy, it.z), 3, 0.8, 0.4, 0.4);
    if (!it.scored && vn > 3) { it.scored = true; P.addTrick(ses, def.label!, def.pts!); }
    this.launch(it);
  }

  private fixedHit(f: Fixed, ses: Session) {
    const def = KINDS[f.k], P = ses.player;
    if (!this.struck.includes(f)) this.struck.push(f);
    f.cd = 6;
    v1.set(f.x, f.y + 1, f.z);
    switch (def.fx) {
      case 'hydrant': f.spray = 5; ses.sfx('spray', v1, 1); break;
      case 'vend': {
        const it = this.spares.find((s) => s.st === 3);
        if (it) {
          const c = Math.cos(f.ang), s = Math.sin(f.ang);
          it.x = f.x - s * 0.5; it.z = f.z + c * 0.5; it.y = f.y + 0.35; it.q.identity(); it.sy = 1;
          it.vx = -s * 1.5; it.vz = c * 1.5; it.vy = 1; it.w.set(3, 0, 2); it.scored = false; it.st = 2; it.home = [it.x, it.y, it.z, 0];
          this.launch(it); this.displaced.add(it);
        }
        ses.sfx('clunk', v1, 1);
        break;
      }
      case 'letters': case 'paper': ses.particles.burst(v1, 18, PAPER, 3.5, 1.6, 3); ses.sfx('hitPaper', v1, 1); break;
      case 'coins': ses.particles.burst(v1.setY(f.y + 1.2), 14, COINS, 3, 0.9, 12); ses.sfx('coins', v1, 1); break;
      case 'fruit': ses.particles.burst(v1.setY(f.y + 1.0), 26, FRUIT, 4.5, 1.2, 14); ses.sfx('hitWood', v1, 1); break;
      case 'ring': ses.sfx('ring', v1, 1); break;
    }
    if (def.label) P.addTrick(ses, def.label, def.pts ?? 30);
  }

  /**
   * Bowling: a ball or a flying pin that touches a standing one sends it over too, all ten down is
   * a strike however you did it, and once you've moved off the machine sets them up again.
   */
  private bowl(dt: number, ses: Session) {
    const P = ses.player.pos;
    for (const R of this.racks) {
      if (Math.abs(R.x - P.x) > 45 || Math.abs(R.z - P.z) > 45) continue;
      if (R.down < R.pins.length) for (const it of this.active) {
        const ball = it.k === K.bowlball || it.k === K.basketball || it.k === K.ball, sp = Math.hypot(it.vx, it.vz);
        if ((!ball && it.rack !== R) || sp < 0.8 || Math.abs(it.x - R.x) > 3 || Math.abs(it.z - R.z) > 3) continue;
        const reach = ball ? it.hx + 0.075 : 0.27;
        for (const q of R.pins) {
          if (q.st !== 0) continue;
          const dx = q.x - it.x, dz = q.z - it.z, d = Math.hypot(dx, dz) || 0.01;
          if (d > reach || Math.abs(q.y - it.y) > 0.5) continue;
          const on = Math.max(0, (it.vx * dx + it.vz * dz) / d); if (on < 0.5) continue;
          const k = on * (ball ? 0.95 : 0.75), a = (this.rnd() - 0.5) * 0.7, nx = (dx * Math.cos(a) - dz * Math.sin(a)) / d, nz = (dx * Math.sin(a) + dz * Math.cos(a)) / d;
          q.vx = nx * k; q.vz = nz * k; q.vy = 0.5 + k * 0.12; q.w.set(nz * k * 3, (this.rnd() - 0.5) * 4, -nx * k * 3); q.scored = true;
          this.sound(ses, 'wood', v1.set(q.x, q.y, q.z), k / 6); this.launch(q);
          const lose = ball && it.k === K.bowlball ? 0.95 : 0.6; it.vx *= lose; it.vz *= lose;
        }
      }
      if (!R.down) continue;
      R.t += dt;
      if (!R.said && R.down === R.pins.length) { R.said = true; ses.player.addTrick(ses, 'STRIKE', 400); ses.sfx('ring', v1.set(R.x, P.y + 1.5, R.z), 0.7); }
      if (R.t > 7 && Math.hypot(R.x - P.x, R.z - P.z) > 3.5) {
        for (const q of R.pins) if (q.st !== 0) this.home(q);
        R.down = 0; R.t = 0; R.said = false;
      }
    }
  }

  /** back where it belongs, as if nothing had happened */
  private home(it: Item) {
    const i = this.active.indexOf(it); if (i >= 0) this.active.splice(i, 1);
    it.x = it.home[0]; it.y = it.home[1]; it.z = it.home[2]; if (it.hq) it.q.copy(it.hq); else it.q.setFromAxisAngle(v2.set(0, 1, 0), it.home[3]);
    it.wet = false; it.sy = 1; it.st = 0; it.scored = false; it.tipped = false; it.vx = it.vy = it.vz = 0; it.w.set(0, 0, 0); it.cd = 0;
    if (it.rack && it.down) { it.down = false; it.rack.down--; }
    this.write(it); this.displaced.delete(it);
  }

  /** which kind an item is (tests and debugging) */
  kindId(it: Item) { return KINDS[it.k].id; }

  update(dt: number, ses: Session) {
    const P = ses.player, px = P.pos.x, py = P.pos.y, pz = P.pos.z;
    const world = this.world;
    // ---- contacts near the skater
    const cx = Math.floor(px / 4), cz = Math.floor(pz / 4);
    const check = (it: Item) => {
      if (it.st === 3 || it.cd > 0) return;
      const def = KINDS[it.k], rr = Math.max(it.hx, it.hz) * (def.behave === 'crush' || def.behave === 'paper' ? 1 : 0.85);
      const dx = it.x - px, dz = it.z - pz, d2 = dx * dx + dz * dz, R = rr + 0.32;
      if (d2 > R * R) return;
      const sup = this.support(it), top = it.y + Math.max(sup, 0.05), bottom = it.y - sup;
      if (def.behave === 'crush' || def.behave === 'paper' || def.behave === 'bottle') { if (py > bottom + 0.45 || py < bottom - 0.6) return; }
      else if (py > top - 0.06 || py + 1.6 < bottom) return; // over it (an ollie clears it) or under it
      const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d;
      const vn = (P.vel.x - it.vx) * nx + (P.vel.z - it.vz) * nz;
      if (vn > 0.9 || (def.behave === 'paper' && Math.hypot(P.vel.x, P.vel.z) > 1.5 && it.vy <= 0 && it.ground)) this.hit(it, ses, nx, nz, Math.max(vn, 0));
      else if (d < R && def.behave !== 'paper') {
        // standing in it: shoulder it gently out of the way
        const push = (R - d) * 4;
        it.vx += nx * push; it.vz += nz * push; this.launch(it);
      }
    };
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) {
      const l = this.grid.get(i * 100003 + j);
      if (l) for (const k of l) { const it = this.items[k]; if (it.st === 0) check(it); }
    }
    for (const it of this.displaced) check(it);

    // ---- fixtures that answer back
    const sp = Math.hypot(P.vel.x, P.vel.z);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) {
      const l = this.fgrid.get(i * 100003 + j);
      if (!l) continue;
      for (const k of l) {
        const f = this.fixed[k];
        if (!KINDS[f.k].fx || f.cd > 0) continue;
        const d = Math.hypot(f.x - px, f.z - pz);
        if (d < f.r + 0.55 && sp > 4 && py < f.y + 1.6 && py > f.y - 0.5) this.fixedHit(f, ses);
      }
    }
    for (let n = this.struck.length - 1; n >= 0; n--) {
      const f = this.struck[n];
      f.cd -= dt;
      if (f.cd <= 0 && f.spray <= 0) this.struck.splice(n, 1);
      if (f.spray > 0) {
        f.spray -= dt;
        // a fountain from the hydrant's side nozzle
        const c = Math.cos(f.ang), s = Math.sin(f.ang);
        for (let n = 0; n < 4; n++) ses.particles.emit(v1.set(f.x - s * 0.15, f.y + 0.45, f.z + c * 0.15), v2.set(-s * 5 + (Math.random() - 0.5), 4 + Math.random() * 3, c * 5 + (Math.random() - 0.5)), 0.6, WATER[n % 3], 0.9, 12);
      }
    }

    if (this.racks.length) this.bowl(dt, ses);

    // ---- physics for whatever is on the move
    const g = 16;
    for (let a = this.active.length - 1; a >= 0; a--) {
      const it = this.active[a], def = KINDS[it.k];
      if (it.cd > 0) it.cd -= dt;
      if (it.st === 3) { this.active.splice(a, 1); this.write(it); continue; }
      if (it.wet && this.swim(it, dt, ses)) { this.write(it); continue; }
      const paper = def.behave === 'paper';
      const rolls = (def.behave === 'roll' && !it.tipped) || def.behave === 'ball';
      it.vy -= (paper ? 4 : g) * dt;
      if (paper) { const k = Math.exp(-2.5 * dt); it.vx *= k; it.vz *= k; if (it.vy < -1.2) it.vy = -1.2; it.vx += Math.sin(ses.time * 3 + it.idx) * dt * 2; }
      const nx = it.x + it.vx * dt, nz = it.z + it.vz * dt;
      const sup = this.support(it);
      const foot = it.y - sup;
      // walls: bounce back off anything much taller than where it stands
      // (it's the front of it that gets there, not the middle)
      const go = Math.hypot(it.vx, it.vz), e = go > 0.2 ? Math.min(0.45, Math.max(Math.min(it.hx, it.hz), 0.05)) : 0;
      const gN = e ? world.groundAt(nx + (it.vx / go) * e, nz + (it.vz / go) * e, foot + 0.3) : world.groundAt(nx, nz, foot + 0.3);
      if (gN - foot > 0.35 + e * 0.8 || Math.abs(nx) > world.half - 0.5 || Math.abs(nz) > world.half - 0.5) {
        const hs = Math.hypot(it.vx, it.vz);
        it.vx *= -0.35; it.vz *= -0.35;
        if (hs > 3) this.sound(ses, def.mat, v1.set(it.x, it.y, it.z), hs / 12);
      } else { it.x = nx; it.z = nz; }
      it.y += it.vy * dt;
      const gy = world.groundAt(it.x, it.z, it.y - sup + 0.3);
      it.ground = false;
      // on a ramp or a hill it's the slope it has to be clear of, not the level
      let rest = sup; under.copy(UPW);
      if (it.y - sup <= gy + 0.5) { world.normalAt(it.x, it.z, under, it.y - sup + 0.3); if (under.y < 0.35) under.copy(UPW); else if (under.y < 0.9995) rest = this.support(it, under); }
      if (it.y - rest <= gy) {
        it.y = gy + rest;
        if (it.vy < -2.5 && !paper) {
          it.vy = -it.vy * (def.behave === 'ball' ? 0.62 : 0.22);
          this.sound(ses, def.mat, v1.set(it.x, it.y, it.z), Math.min(1, -it.vy / 8));
        } else { it.vy = 0; it.ground = true; }
        if (it.ground) {
          const hs = Math.hypot(it.vx, it.vz);
          // rolling things barely slow (and run downhill); sliding things grind to a halt
          const fr = rolls ? (def.behave === 'ball' ? 0.6 : 1.2) : paper ? 12 : 10;
          const k = hs > 0 ? Math.max(0, 1 - (fr * dt) / hs) : 0;
          it.vx *= k; it.vz *= k;
          if (rolls) {
            world.normalAt(it.x, it.z, nrm, it.y);
            if (nrm.y < 0.995) { it.vx += nrm.x * g * 0.8 * dt; it.vz += nrm.z * g * 0.8 * dt; }
          }
          it.w.multiplyScalar(Math.exp(-(rolls ? 2 : 7) * dt));
        }
      }
      // water swallows it
      const wy = world.waterAt(it.x, it.z);
      if (!isNaN(wy) && it.y - sup < wy && floats(def)) {
        if (!it.wet) ses.particles.burst(v1.set(it.x, wy, it.z), 8, WATER, 2.5, 0.6, 10);
        it.wet = true; it.vy *= 0.3; it.vx *= 0.5; it.vz *= 0.5;
      } else if (!isNaN(wy) && it.y - sup < wy) {
        it.st = 3; ses.particles.burst(v1.set(it.x, wy, it.z), 10, WATER, 3, 0.7, 10); this.active.splice(a, 1); this.write(it); continue;
      }
      // orientation: free spin; balls roll; bins and carts swing round to the way they're rolling
      if (def.behave === 'ball') {
        it.w.set(it.vz, 0, -it.vx).divideScalar(Math.max(0.05, it.hy));
      } else if (rolls) {
        const hs = Math.hypot(it.vx, it.vz);
        if (hs > 0.3) {
          const want = Math.atan2(-it.vz, it.vx) + (def.id === 'cart' ? -Math.PI / 2 : Math.PI / 2);
          qa.setFromAxisAngle(v2.set(0, 1, 0), want);
          it.q.slerp(qa, Math.min(1, dt * 2 * Math.min(1, hs / 3)));
        }
      }
      const wl = it.w.length();
      if (wl > 1e-3) { qa.setFromAxisAngle(v2.copy(it.w).divideScalar(wl), wl * dt); it.q.premultiply(qa).normalize(); }
      // settle: once slow on the ground, lie down on the nearest face and stop
      const slow = it.ground && Math.hypot(it.vx, it.vz) < (rolls ? 0.05 : 0.25) && wl < (def.behave === 'ball' ? 0.5 : 1.5);
      if (slow) {
        it.slow += dt;
        // an end of it in the side of a ramp or a step: out it comes
        for (let i = 0; i < 4; i++) {
          v1.set(i & 1 ? it.hx : -it.hx, 0, i & 2 ? it.hz : -it.hz).applyQuaternion(it.q);
          const h = Math.hypot(v1.x, v1.z); if (h < 0.02) continue;
          if (world.groundAt(it.x + v1.x, it.z + v1.z, it.y + 0.3) - gy - Math.max(0, -(v1.x * under.x + v1.z * under.z) / under.y) > 0.06) { const k = Math.min(0.03, h) / h; it.x -= v1.x * k; it.z -= v1.z * k; it.slow = Math.min(it.slow, 0.4); }
        }
        if (!rolls || it.tipped) {
          let best = AXES[0], bd = -2;
          for (const ax of AXES) { const d = -v2.copy(ax).applyQuaternion(it.q).dot(under); if (d > bd) { bd = d; best = ax; } }
          v2.copy(best).applyQuaternion(it.q);
          qb.setFromUnitVectors(v2, v3.copy(under).negate()).multiply(it.q);
          it.q.slerp(qb, Math.min(1, dt * 8));
          it.w.multiplyScalar(0.8);
        }
        if (it.slow > 0.5) {
          it.vx = it.vz = it.vy = 0; it.w.set(0, 0, 0);
          it.y = world.groundAt(it.x, it.z, it.y) + this.support(it, under);
          it.st = 2;
          this.active.splice(a, 1);
        }
      } else it.slow = 0;
      this.write(it);
    }

    // ---- tidy up: things knocked about far from the skater quietly go home
    this.resetT -= dt;
    if (this.resetT <= 0) {
      this.resetT = 2;
      for (const it of this.displaced) {
        if (it.st === 1 && !it.wet) continue;
        if (Math.hypot(it.home[0] - px, it.home[2] - pz) < 110 || Math.hypot(it.x - px, it.z - pz) < 110) continue;
        if (this.spares.includes(it)) { it.st = 3; this.write(it); this.displaced.delete(it); continue; }
        this.home(it);
      }
    }
  }
}
