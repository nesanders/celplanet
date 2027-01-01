import * as THREE from 'three';
import { nearOnly } from '../render/nearinst';
import { mulberry32 } from '../core/math';
import type { MapData, Road, RoadClass } from '../geo/mapdata';
import { Oriented, type World } from '../world/collision';
import { openGround } from '../world/props';
import { toon } from '../render/toon';

// Traffic lights. OSM marks signalised junctions with highway=traffic_signals nodes, either on the
// junction node itself or on each approach a few metres before it (and a dual carriageway crossing
// is two or four junction nodes close together). Signal nodes are matched to the junctions they
// guard, junctions close together are run as one controller, and each controller cycles two
// phases: the main road's axis, then the cross street. Cars see red and amber as a stop line; the
// heads are drawn on poles at the kerb, facing the traffic they hold.
// The vector-tile fallback carries no signal nodes, so there junctions of two main roads get lights.

export type Light = 'g' | 'a' | 'r';

const MAIN: Partial<Record<RoadClass, boolean>> = { trunk: true, primary: true, secondary: true, tertiary: true };
const AMBER = 3, ALL_RED = 2;

export interface Controller { green: [number, number]; offset: number; axisX: number; axisZ: number; cycle: number }

export interface SignalStop { ctrl: Controller; phase: 0 | 1; back: number }

/** an approach lane as the traffic sim knows it, enough to hang a signal head over it */
export interface ApproachLane { road: Road; endNode: number; p: Float32Array; off: number }

const _lit = new THREE.Color(), DARK = new THREE.Color(0x222026);
const COLS: Record<Light, number> = { r: 0xff3a3a, a: 0xffb31a, g: 0x3dff7a };

export class Signals {
  readonly group = new THREE.Group();
  /** junction node → its controller */
  private at = new Map<number, Controller>();
  private ctrls: Controller[] = [];
  private heads: { ctrl: Controller; phase: 0 | 1; i: number; last: Light | null }[] = [];
  private lamps: THREE.InstancedMesh | null = null;
  private t = 0;
  count = 0;

  /**
   * @param junctions node id → position, for nodes where three or more drivable ways meet
   */
  constructor(md: MapData, junctions: Map<number, [number, number]>, roadsAt: Map<number, Road[]>, seed: number) {
    const rnd = mulberry32(seed);
    this.group.name = 'signals';
    const sigs = md.pois.filter((p) => p.kind === 'signals');
    const lit = new Set<number>();
    const ids = [...junctions.keys()];
    if (sigs.length) {
      // each signal node lights the junction nearest to it (within a short approach distance)
      for (const s of sigs) {
        let best = 0, bd = 24;
        for (const id of ids) { const [x, z] = junctions.get(id)!; const d = Math.hypot(x - s.x, z - s.z); if (d < bd) { bd = d; best = id; } }
        if (best) lit.add(best);
      }
    } else {
      for (const id of ids) {
        const mains = new Set((roadsAt.get(id) ?? []).filter((r) => MAIN[r.cls]).map((r) => r.name ?? r.id));
        if (mains.size >= 2) lit.add(id);
      }
    }
    // nodes of one crossing (dual carriageways, offset approaches) share a controller
    const litIds = [...lit];
    const parent = new Map<number, number>(litIds.map((i) => [i, i]));
    const find = (i: number): number => { let p = parent.get(i)!; while (p !== parent.get(p)) p = parent.get(p)!; parent.set(i, p); return p; };
    for (let i = 0; i < litIds.length; i++) for (let j = i + 1; j < litIds.length; j++) {
      const a = junctions.get(litIds[i])!, b = junctions.get(litIds[j])!;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 35) parent.set(find(litIds[i]), find(litIds[j]));
    }
    const byRoot = new Map<number, Controller>();
    for (const id of litIds) {
      const root = find(id);
      let c = byRoot.get(root);
      if (!c) {
        // the main axis: the widest road at the crossing
        const rs = (roadsAt.get(root) ?? []).slice().sort((a, b) => b.width - a.width);
        let ax = 1, az = 0;
        const r = rs[0];
        if (r) {
          const k = r.nodes.indexOf(root), n = r.pts.length / 2;
          const i0 = Math.max(0, Math.min(n - 2, k < 0 ? 0 : k === n - 1 ? k - 1 : k));
          const dx = r.pts[i0 * 2 + 2] - r.pts[i0 * 2], dz = r.pts[i0 * 2 + 3] - r.pts[i0 * 2 + 1], l = Math.hypot(dx, dz) || 1;
          ax = dx / l; az = dz / l;
        }
        const green: [number, number] = [16 + rnd() * 10, 10 + rnd() * 8];
        c = { green, axisX: ax, axisZ: az, cycle: green[0] + green[1] + 2 * (AMBER + ALL_RED), offset: rnd() * 60 };
        byRoot.set(root, c);
        this.ctrls.push(c);
      }
      this.at.set(id, c);
    }
    this.count = this.ctrls.length;
  }

  /** the lights at any of these nodes */
  guard(nodes: number[]): Controller | null { for (const n of nodes) { const c = this.at.get(n); if (c) return c; } return null; }

  /** the stop rule for a lane with heading (hx, hz) that ends at its stop line */
  stopFor(ctrl: Controller, hx: number, hz: number): SignalStop {
    const along = Math.abs(hx * ctrl.axisX + hz * ctrl.axisZ) > Math.SQRT1_2;
    return { ctrl, phase: along ? 0 : 1, back: 0.2 };
  }

  light(ctrl: Controller, phase: 0 | 1): Light {
    let t = (this.t + ctrl.offset) % ctrl.cycle;
    const [g0, g1] = ctrl.green;
    // phase 0: green, amber, all red; then phase 1 the same
    if (phase === 1) t = (t - (g0 + AMBER + ALL_RED) + ctrl.cycle) % ctrl.cycle;
    const g = phase === 0 ? g0 : g1;
    return t < g ? 'g' : t < g + AMBER ? 'a' : 'r';
  }

  /** poles and heads for the approaches, one per road and direction, at the kerb by the stop line */
  buildHeads(world: World, lanes: (ApproachLane & { stop: SignalStop | null; left: boolean })[]) {
    const seen = new Set<string>();
    const spots: { x: number; z: number; y: number; yaw: number; ctrl: Controller; phase: 0 | 1 }[] = [];
    for (const L of lanes) {
      if (!L.stop) continue;
      const n = L.p.length / 3;
      const ex = L.p[(n - 1) * 3], ez = L.p[(n - 1) * 3 + 2], bx = L.p[(n - 2) * 3], bz = L.p[(n - 2) * 3 + 2];
      let hx = ex - bx, hz = ez - bz;
      const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
      const key = `${L.road.id}:${L.endNode}:${Math.round(Math.atan2(hx, hz) * 2)}`;
      if (seen.has(key)) continue;
      // kerb side: right of the traffic where it drives on the right, left where it keeps left
      const sx = L.left ? hz : -hz, sz = L.left ? -hx : hx;
      const edge = Math.max(0.5, L.road.width / 2 - (L.left ? -L.off : L.off)) + 0.9;
      const back = Math.min(L.stop.back, hl * (n - 1));
      const x = ex - hx * back + sx * edge, z = ez - hz * back + sz * edge;
      if (Math.abs(x) > world.half - 2 || Math.abs(z) > world.half - 2 || !openGround(world, x, z, 0.3)) continue;
      seen.add(key);
      spots.push({ x, z, y: world.terrainAt(x, z), yaw: Math.atan2(-hx, -hz), ctrl: L.stop.ctrl, phase: L.stop.phase });
    }
    if (!spots.length) return;
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 3.3, 6); poleGeo.translate(0, 1.65, 0);
    const headGeo = new THREE.BoxGeometry(0.36, 1.0, 0.26); headGeo.translate(0, 3.55, 0);
    const visorGeo = new THREE.BoxGeometry(0.42, 1.08, 0.06); visorGeo.translate(0, 3.55, -0.14);
    const lampGeo = new THREE.CircleGeometry(0.12, 10); // facing +z, toward the traffic
    const poles = new THREE.InstancedMesh(poleGeo, toon(0x3a3550), spots.length);
    const boxes = new THREE.InstancedMesh(headGeo, toon(0x26232f), spots.length);
    const visors = new THREE.InstancedMesh(visorGeo, toon(0x26232f), spots.length);
    const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), spots.length * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    const lm = new THREE.Matrix4(), dark = new THREE.Color(0x222026);
    spots.forEach((s, i) => {
      m.compose(p.set(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw), one);
      poles.setMatrixAt(i, m); boxes.setMatrixAt(i, m); visors.setMatrixAt(i, m);
      for (let k = 0; k < 3; k++) {
        lm.makeTranslation(0, 3.88 - k * 0.33, 0.135);
        lamps.setMatrixAt(i * 3 + k, lm.premultiply(m));
        lamps.setColorAt(i * 3 + k, dark);
      }
      this.heads.push({ ctrl: s.ctrl, phase: s.phase, i, last: null });
      world.add(new Oriented(s.x, s.z, 0, s.y, -0.12, 0.12, -0.12, 0.12, () => 3.3, 'traffic light'));
    });
    for (const im of [poles, boxes, visors, lamps]) { im.computeBoundingSphere(); this.group.add(im); if (im !== lamps) nearOnly(im, 350); }
    this.lamps = lamps;
  }

  private shown = 0;
  update(dt: number) {
    this.t += dt;
    const L = this.lamps;
    // (ten looks a second at what they should be showing is plenty)
    if (!L || (this.shown -= dt) > 0) return;
    this.shown = 0.1;
    let dirty = false;
    for (const h of this.heads) {
      const s = this.light(h.ctrl, h.phase);
      if (s === h.last) continue;
      h.last = s; dirty = true;
      const k = s === 'r' ? 0 : s === 'a' ? 1 : 2;
      for (let j = 0; j < 3; j++) L.setColorAt(h.i * 3 + j, j === k ? _lit.setHex(COLS[s]) : DARK);
    }
    if (dirty && L.instanceColor) L.instanceColor.needsUpdate = true;
  }
}
