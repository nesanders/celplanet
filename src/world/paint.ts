import * as THREE from 'three';

/**
 * Collects painted (vertex-coloured) shapes and merges them per square of ground, so everything in
 * an amusement park (track, rides, stalls, flags) is one material and one draw call per square.
 */
interface Cell { pos: number[]; nor: number[]; col: number[] }
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
const colours = new Map<number, [number, number, number]>();
function rgb(hex: number): [number, number, number] {
  let v = colours.get(hex);
  // (vertex colours are read as linear)
  if (!v) { const k = new THREE.Color(hex); colours.set(hex, (v = [Math.round(k.r * 255), Math.round(k.g * 255), Math.round(k.b * 255)])); }
  return v;
}

export class Paint {
  private cells = new Map<number, Cell>();
  tris = 0;
  /** everything goes this far from where it's asked for */
  shift?: THREE.Vector3;
  constructor(private size = 0) {}
  private cell(x: number, z: number): Cell {
    const k = this.size ? Math.floor(x / this.size) * 4096 + Math.floor(z / this.size) : 0;
    let v = this.cells.get(k);
    if (!v) this.cells.set(k, (v = { pos: [], nor: [], col: [] }));
    return v;
  }
  private put(q: Cell, p: THREE.Vector3, m: THREE.Vector3, k: [number, number, number]) {
    const s = this.shift; if (s) q.pos.push(p.x + s.x, p.y + s.y, p.z + s.z); else q.pos.push(p.x, p.y, p.z);
    q.nor.push(m.x * 127, m.y * 127, m.z * 127); q.col.push(k[0], k[1], k[2]);
  }
  tri(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, hex: number) {
    n.subVectors(p1, p0).cross(c.subVectors(p2, p0));
    const l = n.length();
    if (l < 1e-9) return;
    n.multiplyScalar(1 / l);
    const q = this.cell(p0.x, p0.z), k = rgb(hex);
    this.put(q, p0, n, k); this.put(q, p1, n, k); this.put(q, p2, n, k);
    this.tris++;
  }
  /** a triangle of something curved, with a normal at each corner */
  smooth(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, n0: THREE.Vector3, n1: THREE.Vector3, n2: THREE.Vector3, hex: number) {
    const q = this.cell(p0.x, p0.z), k = rgb(hex);
    this.put(q, p0, n0, k); this.put(q, p1, n1, k); this.put(q, p2, n2, k);
    this.tris++;
  }
  quad(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, hex: number) { this.tri(p0, p1, p2, hex); this.tri(p0, p2, p3, hex); }
  /** any geometry, painted one colour */
  geo(g: THREE.BufferGeometry, hex: number, m?: THREE.Matrix4) {
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), ix = g.index, count = ix ? ix.count : pos.count, k = rgb(hex);
    g.computeBoundingSphere();
    a.copy(g.boundingSphere!.center); if (m) { a.applyMatrix4(m); nm.getNormalMatrix(m); }
    const q = this.cell(a.x, a.z), flip = !!m && m.determinant() < 0;
    for (let i = 0; i < count; i++) {
      const j = flip ? i - (i % 3) + [0, 2, 1][i % 3] : i, v = ix ? ix.getX(j) : j;
      b.fromBufferAttribute(pos, v); n.fromBufferAttribute(nor, v);
      if (m) { b.applyMatrix4(m); n.applyMatrix3(nm).normalize(); }
      this.put(q, b, n, k);
    }
    this.tris += count / 3;
    g.dispose();
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number, yaw = 0) {
    this.geo(new THREE.BoxGeometry(w, h, d), hex, new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
  }
  /** a bar of `sides` faces from p to q */
  bar(p: THREE.Vector3, q: THREE.Vector3, r: number, hex: number, sides = 4, r1 = r) {
    const l = p.distanceTo(q);
    if (l < 0.02) return;
    const g = new THREE.CylinderGeometry(r1, r, l, sides, 1, true);
    if (sides <= 4) { const f = g.toNonIndexed(); f.computeVertexNormals(); g.dispose(); this.geo(f, hex, along(p, q)); } else this.geo(g, hex, along(p, q));
  }
  /** merge what's been painted; `mat` must read vertex colours */
  build(mat: THREE.Material, detail = false): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const q of this.cells.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
      const count = q.pos.length / 3, nor = new Int8Array(count * 4), col = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { nor[i * 4 + k] = q.nor[i * 3 + k]; col[i * 4 + k] = q.col[i * 3 + k]; }
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
      g.setAttribute('color', new THREE.BufferAttribute(col.fill(255, 0, 0), 4, true));
      for (let i = 0; i < count; i++) col[i * 4 + 3] = 255;
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      if (detail) m.userData.detail = true;
      out.push(m);
    }
    this.cells.clear();
    return out;
  }
}
const up = new THREE.Vector3(0, 1, 0), q0 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
function along(p: THREE.Vector3, q: THREE.Vector3) {
  a.subVectors(q, p).normalize(); q0.setFromUnitVectors(up, a);
  return new THREE.Matrix4().compose(new THREE.Vector3().addVectors(p, q).multiplyScalar(0.5), q0, one);
}
