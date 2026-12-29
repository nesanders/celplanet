import { COAL } from '../render/style';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roundBox as rbox } from '../render/rbox';
import { gatherPieces } from '../render/rig';
import { toon, addOutline } from '../render/toon';
import { COLORS } from '../config';
import type { CharacterModel, Look } from './character';

// The boost, as hardware: a pod strapped to the back of each calf. Boosting swings its fins out,
// runs a thruster bell out of each heel and lights it; energy runs down the legs to the boots. The
// jet is a cartoon one: hard shells of colour round a white core pinched into shock diamonds, its
// length redrawn a dozen times a second rather than sliding about.

const DARK = COAL, STEEL = 0xd8f6ff;
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** past the end and back: how a thing on a spring snaps open */
const snap = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2);
const WHITE = new THREE.Color(0xffffff);

/** the colour a skater's jets burn: the wheels', or the liveliest they have if those are pale */
export function jetColor(L: Look): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 }, c = new THREE.Color();
  for (const x of [L.wheel, L.glow, L.jacketAlt, L.jacket, 0x22e4ff]) {
    if (x === undefined) continue;
    c.set(x).getHSL(hsl);
    if (hsl.s > 0.5 && hsl.l < 0.8 && hsl.l > 0.2) break;
  }
  return c;
}

type Part = [geo: THREE.BufferGeometry, color: THREE.Color | number, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number];

/** several parts as one vertex-coloured geometry */
function weld(parts: Part[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0]) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), n = g.getAttribute('position').count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }))!;
}

/** a surface of revolution running back along -z, from [distance back, radius] pairs; `out` false faces it inwards */
function shell(profile: [number, number][], out: boolean, sides = 8): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([d, r]) => new THREE.Vector2(r, d)), sides).rotateX(-Math.PI / 2);
  // (a lathe drawn upwards faces outwards)
  if (!out) { const ix = g.index!.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
  g.computeVertexNormals();
  return g;
}

/**
 * The jet, a metre long, all solid: the shells round the core are seen from inside (only their far
 * side is drawn), so the core always shows through the middle and nothing needs sorting.
 */
function jetGeometry(color: THREE.Color): THREE.BufferGeometry {
  const plume = (k: number, end: number): [number, number][] => [[0, 0.074 * k], [0.08, 0.125 * k], [0.22, 0.136 * k], [0.45, 0.1 * k], [0.72, 0.05 * k], [end, 0.001]];
  const pale = color.clone().lerp(WHITE, 0.45);
  return weld([
    [shell(plume(1.17, 1.04), false), COLORS.ink],
    [shell(plume(1, 1), false), color],
    [shell(plume(0.66, 0.74), false), pale],
    [shell([[0, 0.034], [0.06, 0.056], [0.17, 0.014], [0.24, 0.046], [0.34, 0.011], [0.4, 0.034], [0.49, 0.008], [0.53, 0.02], [0.6, 0.001]], true, 6), WHITE.clone().multiplyScalar(1.6)],
  ]);
}

/** light in the seams of the legs: bright dashes running down to the boots while the jets burn */
function seamMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone().lerp(WHITE, 0.25).multiplyScalar(1.5) }, uDim: { value: color.clone().multiplyScalar(0.55) }, uFlow: { value: 0 } },
    vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor, uDim; uniform float uFlow; varying float vY; void main() { gl_FragColor = vec4(fract(vY * 5.0 + uFlow) < 0.55 ? uColor : uDim, 1.0); }',
  });
}

interface Leg { pod: THREE.Mesh; fins: THREE.Mesh[]; bell: THREE.Mesh; jet: THREE.Mesh; seams: THREE.Mesh[] }
interface Ring { m: THREE.Mesh; t: number; v: THREE.Vector3 }

const _p = new THREE.Vector3(), _b = new THREE.Vector3();

export class Booster {
  /** rings of light thrown off as the jets catch: they stay where they were left, so they belong to the world */
  readonly rings = new THREE.Group();
  /** 0..1 how far the hardware is out, and how hard it's burning */
  open = 0;
  burn = 0;
  /** the jets lit this frame / went out this frame */
  lit = false; cut = false;
  private legs: Leg[] = [];
  /** the hardware as it's drawn, all in one */
  private pieces: THREE.SkinnedMesh[] = [];
  private ringPool: Ring[] = [];
  private seamMat: THREE.ShaderMaterial | null = null;
  private t = 0;
  private on = false;
  private onT = 0;
  private cough = 0;
  color = new THREE.Color();

  constructor() {
    const geo = new THREE.TorusGeometry(1, 0.045, 4, 28);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }));
      m.visible = false;
      this.rings.add(m);
      this.ringPool.push({ m, t: 1, v: new THREE.Vector3() });
    }
  }

  /** strap it on (to a new model after a change of clothes, say) */
  attach(model: CharacterModel) {
    this.detach();
    const c = this.color.copy(jetColor(model.look)), trim = model.look.jacketAlt;
    const paint = toon(0xffffff, { vertexColors: true, volume: true });
    const basic = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.seamMat = seamMaterial(c);
    const solid = (parts: Part[], to: THREE.Object3D) => { const m = new THREE.Mesh(weld(parts), paint); addOutline(m, 0.014, COLORS.ink, false); to.add(m); return m; };
    for (const r of this.ringPool) (r.m.material as THREE.MeshBasicMaterial).color.copy(c).lerp(WHITE, 0.35).multiplyScalar(1.3);
    for (const [s, leg, shin, foot] of [[1, model.legL, model.shinL, model.footL], [-1, model.legR, model.shinR, model.footR]] as const) {
      const pod = solid([
        [rbox(0.15, 0.19, 0.09, 0.03), DARK, 0, -0.12, -0.15, 0.12],
        [rbox(0.1, 0.07, 0.1, 0.02), trim, 0, -0.055, -0.15, 0.12],
        [rbox(0.03, 0.09, 0.02, 0.008), STEEL, 0, -0.155, -0.198, 0.12],
        [new THREE.TorusGeometry(0.112, 0.018, 4, 10), DARK, 0, -0.13, 0, Math.PI / 2],
      ], shin);
      const fins = [-1, 1].map((d) => {
        // a swept blade, hanging straight down the side of the pod until it's wanted
        const sh = new THREE.Shape([[-0.045, 0.02], [0.045, 0.02], [0.04, -0.16], [-0.02, -0.3]].map(([x, y]) => new THREE.Vector2(x * d, y)));
        const tip = new THREE.Shape([[-0.036, -0.19], [0.032, -0.185], [-0.02, -0.306]].map(([x, y]) => new THREE.Vector2(x * d, y)));
        const f = solid([
          [new THREE.ExtrudeGeometry(sh, { depth: 0.018, bevelEnabled: false }), trim],
          [new THREE.ExtrudeGeometry(tip, { depth: 0.026, bevelEnabled: false }), c, 0, 0, -0.004],
        ], shin);
        f.position.set(d * 0.07, -0.075, -0.17);
        f.userData.d = d;
        return f;
      });
      const bell = solid([
        [new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8).rotateX(Math.PI / 2), DARK, 0, 0, 0.03],
        [shell([[0, 0.05], [0.04, 0.056], [0.12, 0.086]], true), STEEL],
        [shell([[0.01, 0.03], [0.119, 0.078]], false), c],
        [new THREE.TorusGeometry(0.084, 0.012, 4, 10), DARK, 0, 0, -0.118],
      ], foot);
      const jet = new THREE.Mesh(jetGeometry(c), basic);
      foot.add(jet);
      const strip = (to: THREE.Object3D, h: number, x: number, y: number, rz: number) => { const m = new THREE.Mesh(rbox(0.016, h, 0.034, 0.007).applyMatrix4(new THREE.Matrix4().makeRotationZ(rz)).translate(s * x, y, -0.01), this.seamMat!); to.add(m); return m; };
      const seams = [strip(leg, 0.32, 0.094, -0.2, 0), strip(shin, 0.24, 0.116, -0.14, s * 0.14)];
      for (const m of [pod, ...fins, bell, jet, ...seams]) m.traverse((o) => { o.frustumCulled = false; });
      this.legs.push({ pod, fins, bell, jet, seams });
    }
    this.pose();
    this.pieces = gatherPieces(model.root, model.body, 3, this.legs.flatMap((l) => [l.pod, ...l.fins, l.bell, l.jet, ...l.seams]));
  }

  detach() {
    for (const m of this.pieces) { m.removeFromParent(); m.geometry.dispose(); m.skeleton.dispose(); }
    this.pieces = [];
    for (const l of this.legs) for (const m of [l.pod, ...l.fins, l.bell, l.jet, ...l.seams]) {
      m.removeFromParent(); m.geometry.dispose();
      for (const c of m.children) (c as THREE.Mesh).geometry?.dispose();
    }
    if (this.legs[0]) (this.legs[0].jet.material as THREE.Material).dispose();
    this.seamMat?.dispose();
    this.legs = [];
  }

  /** on: thrust asked for; tank: 0..1 what's left; dry: it has just been burnt right out */
  update(dt: number, on: boolean, tank = 1, dry = false) {
    this.t += dt;
    this.lit = this.cut = false;
    if (on && !this.on) { this.lit = this.onT > 0.25 || this.burn < 0.1; this.onT = 0; this.cough = 0; }
    if (!on && this.on) { this.cut = this.onT > 0.15; this.onT = 0; if (dry) this.cough = 0.75; }
    this.on = on;
    this.onT += dt;
    this.cough = Math.max(0, this.cough - dt);
    // out in a tenth of a second; it stays out a moment after, then folds away
    const out = on || this.cough > 0 || this.onT < 0.3;
    this.open = clamp01(this.open + dt * (out ? 9 : -5));
    // the jets catch once the bells are most of the way out, flaring as they do
    const beat = Math.floor(this.t * 14), flick = hash(beat);
    let want = on && this.open > 0.6 ? 1 + 0.55 * Math.max(0, 1 - this.onT / 0.4) : 0;
    if (on && tank < 0.14 && flick < 0.4) want *= 0.3; // running on fumes
    if (this.cough > 0) want = flick < 0.42 ? 0.5 * (this.cough / 0.75) + 0.12 : 0;
    this.burn += (want - this.burn) * Math.min(1, dt * (want > this.burn ? 30 : 18));
    if (this.burn < 0.02) this.burn = 0;
    if (this.seamMat) this.seamMat.uniforms.uFlow.value = (this.t * 4.5) % 1;
    this.pose();
    for (const r of this.ringPool) {
      if (r.t >= 1) { r.m.visible = false; continue; }
      r.t += dt / 0.34;
      const u = Math.min(1, r.t), e = 1 - (1 - u) ** 3;
      r.m.position.addScaledVector(r.v, dt);
      r.m.scale.set(0.15 + e * 0.75, 0.15 + e * 0.75, Math.max(0.01, 1.6 * (1 - u)));
    }
  }

  private pose() {
    const k = snap(this.open), beat = Math.floor(this.t * 14);
    this.legs.forEach((l, i) => {
      // (the outer fin swings right up; the inner one stops short of the other leg)
      for (const f of l.fins) { const d = f.userData.d as number; f.rotation.set(0.12, 0, d * (0.1 + (d > 0 === (i === 0) ? 2.1 : 0.75) * k)); f.visible = this.open > 0; }
      l.bell.visible = this.open > 0.05;
      l.bell.position.set(0, -0.035, -0.02 - 0.125 * k);
      l.jet.visible = this.burn > 0.03;
      const a = hash(beat * 1.7 + i * 31), b = hash(beat * 2.3 + i * 17);
      // toed out a little, so from behind there are two of them
      const out = i ? 0.2 : -0.2;
      l.bell.rotation.y = out * k; l.jet.rotation.y = out;
      l.jet.position.set(-out * 0.17, -0.035, -0.24);
      l.jet.scale.set(0.82 + 0.3 * b, 0.82 + 0.3 * b, 1).multiplyScalar(0.55 + 0.45 * Math.min(1, this.burn));
      l.jet.scale.z = this.burn * (0.72 + 0.4 * a);
      l.jet.rotation.z = b * 0.8;
      for (const m of l.seams) m.visible = this.burn > 0.03;
    });
  }

  /** throw off a ring, facing the way we're going and falling behind */
  ring(vel: THREE.Vector3) {
    const r = this.ringPool.find((x) => x.t >= 1);
    if (!r || !this.legs.length) return;
    this.heel(0, _p); this.heel(1, _b);
    r.m.position.addVectors(_p, _b).multiplyScalar(0.5);
    r.v.copy(vel).multiplyScalar(0.35);
    if (vel.lengthSq() > 0.01) r.m.lookAt(_b.addVectors(r.m.position, vel));
    r.t = 0; r.m.visible = true;
    r.m.scale.setScalar(0.15);
  }

  /** where a jet leaves the boot, in the world */
  heel(i: number, out: THREE.Vector3) { return (this.away ? null : this.legs[i % 2]?.jet.getWorldPosition(out)) ?? out.copy(this.off); }
  away = false;
  /** (with the blades off there are none: wherever the skater is) */
  off = new THREE.Vector3();
}
