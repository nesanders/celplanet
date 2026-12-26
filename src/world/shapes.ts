import * as THREE from 'three';

/** an open cylinder as loose triangles (there are thousands of them, each used once): its corners, by thickness and sides */
const TUBES = new Map<string, { p: ArrayLike<number>; n: ArrayLike<number>; uv: Float32Array }>();
export function cylinderBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, radial = 6): THREE.BufferGeometry {
  const len = a.distanceTo(b), key = `${r},${radial}`;
  let t = TUBES.get(key);
  if (!t) {
    const g = new THREE.CylinderGeometry(r, r, 2, radial, 1, true).toNonIndexed();
    TUBES.set(key, (t = { p: g.getAttribute('position').array, n: g.getAttribute('normal').array, uv: g.getAttribute('uv').array as Float32Array }));
  }
  M.compose(MID.addVectors(a, b).multiplyScalar(0.5), Q.setFromUnitVectors(UP, V.subVectors(b, a).normalize()), ONE);
  const e = M.elements, h = Math.fround(len / 2), n = t.p.length, pos = new Float32Array(n), nor = new Float32Array(n);
  N.getNormalMatrix(M);
  for (let i = 0; i < n; i += 3) {
    const x = t.p[i], y = t.p[i + 1] > 0 ? h : -h, z = t.p[i + 2], w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    pos[i] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w; pos[i + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w; pos[i + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
    V.set(t.n[i], t.n[i + 1], t.n[i + 2]).applyNormalMatrix(N);
    nor[i] = V.x; nor[i + 1] = V.y; nor[i + 2] = V.z;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(t.uv, 2));
  g.userData.once = true; // (nobody else has it: whoever merges it needn't take a copy)
  return g;
}
const M = new THREE.Matrix4(), N = new THREE.Matrix3(), Q = new THREE.Quaternion(), MID = new THREE.Vector3(), V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

/** box from a corner-free description: centre, size, yaw */
export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
  return g;
}
