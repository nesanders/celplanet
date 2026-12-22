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

interface Item { groupOrder: number; renderOrder: number; z: number; id: number; object: THREE.Object3D }
/** a mesh kept in order says how near its nearest part is (see nearorder.ts); the rest go by their middle */
const depth = (a: Item) => (a.object.userData.nearZ as number | undefined) ?? a.z;
/**
 * Draw order for solid things: nearest first. three.js sorts by material before distance, so a
 * street hidden behind the building in front of you was often shaded in full and then painted over.
 */
export function nearestFirst(a: Item, b: Item) {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || depth(a) - depth(b) || a.id - b.id;
}
