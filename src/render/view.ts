import * as THREE from 'three';

/**
 * What the camera can see, for things three.js can't cull itself: an instanced mesh is one draw
 * call wherever its instances are, so whoever fills it leaves out the ones outside the picture.
 */
export class View {
  private f = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private s = new THREE.Sphere();
  private eye = new THREE.Vector3();
  private slack = 0;
  /**
   * @param slack radians of extra room round the picture: street life is placed before the camera
   * moves for the frame, so it needs a little for how far the camera may turn
   */
  look(cam: THREE.PerspectiveCamera, slack = 0.12) {
    this.slack = slack;
    cam.updateMatrixWorld();
    this.eye.setFromMatrixPosition(cam.matrixWorld);
    this.f.setFromProjectionMatrix(this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    return this;
  }
  /** is any of a ball of radius r round here in the picture? */
  sees(x: number, y: number, z: number, r: number) {
    this.s.center.set(x, y, z);
    this.s.radius = r + this.s.center.distanceTo(this.eye) * this.slack;
    return this.f.intersectsSphere(this.s);
  }
}

interface Item { groupOrder: number; renderOrder: number; z: number; id: number; object: THREE.Object3D; material: THREE.Material & { id?: number } }
/** a mesh kept in order says how near its nearest part is (see nearorder.ts); the rest go by their middle */
const depth = (a: Item): number => { const n = a.object.userData.nearZ as number | undefined; return n === undefined ? +a.z : +n; };
/** set once the walls' depth goes down before anything's painted (gather.ts): what's behind a building isn't painted whatever the order, and like can go with like */
export const ORDER = { walls: false };
const progs = new WeakMap<THREE.Material, number>();
/** which shader it's drawn with, as a number; told by the renderer's own keeping */
let progOf: (m: THREE.Material) => number = () => 0;
export function tellPrograms(r: THREE.WebGLRenderer) {
  progOf = (m) => { let n = progs.get(m); if (n === undefined) { const p = (r.properties.get(m) as { currentProgram?: { id: number } }).currentProgram; if (!p) return 0; progs.set(m, (n = p.id)); } return n; };
}
/** how far off, in doublings of the distance */
const band = (z: number) => Math.floor(-Math.log2(Math.max(1 - z, 1e-7)));
/**
 * Draw order for solid things: nearest first. three.js sorts by material before distance, so a
 * street hidden behind the building in front of you was often shaded in full and then painted over.
 * (Among things about as far off as each other, those of a material go together: changing paint
 * costs more than the little that's then painted over. It halves the changes.)
 */
export function nearestFirst(a: Item, b: Item) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  // (whole numbers back: a fraction would be a bit of garbage for each of thousands of comparisons)
  const p = depth(a), q = depth(b);
  if (ORDER.walls) {
    // (the sky's still last of all)
    const s = p > 0.9999 ? 1 : 0, t = q > 0.9999 ? 1 : 0; if (s !== t) return s - t;
    if (a.material !== b.material) { const x = progOf(a.material), y = progOf(b.material); return x !== y ? x - y : a.material.id! - b.material.id!; }
    return p < q ? -1 : p > q ? 1 : a.id - b.id;
  }
  const i = band(p), j = band(q);
  if (i !== j) return i - j;
  if (a.material !== b.material) return a.material.id! - b.material.id!;
  return p < q ? -1 : p > q ? 1 : a.id - b.id;
}
