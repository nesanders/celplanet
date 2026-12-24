import * as THREE from 'three';

// A figure is a tree of joints with a rigid piece or two on each, which costs a draw per piece (and
// another for its ink outline). Here every piece drawn the same way is gathered into one skinned
// mesh whose bones are the pieces themselves: each vertex follows exactly one. The tree stays as it
// was, to be posed, hidden and measured as before; only the drawing is shared.

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const NOBIND = new THREE.Matrix4();

class Pieces extends THREE.Skeleton {
  constructor(private parts: THREE.Mesh[], private top: THREE.Object3D) {
    super(parts as unknown as THREE.Bone[], parts.map(() => NOBIND));
  }
  /** each piece's own place in the world, or nowhere while it (or what it's on) is hidden or taken off */
  update() {
    const a = this.boneMatrices as Float32Array;
    for (let i = 0; i < this.parts.length; i++) {
      let o: THREE.Object3D | null = this.parts[i];
      while (o && o !== this.top && o.visible) o = o.parent;
      (o === this.top ? this.parts[i].matrixWorld : HIDDEN).toArray(a, i * 16);
    }
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** what of a piece's shape the drawing uses (it has no texture) */
const drawn = (g: THREE.BufferGeometry) => ['position', 'normal', 'color'].filter((n) => g.getAttribute(n));

/** every attribute of `parts` end to end, with which part each vertex belongs to */
function gather(parts: THREE.Mesh[], ids: number[], names: string[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const m of parts) { const g = m.geometry, c = g.getAttribute('position').count; nv += c; ni += g.index ? g.index.count : c; }
  const out = new THREE.BufferGeometry(), index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const si = new Uint16Array(nv * 4), sw = new Uint8Array(nv * 4);
  for (const n of names) {
    if (n === 'normal') {
      // (a byte each way is plenty for which way a face looks)
      const a = new Int8Array(nv * 4); let at = 0;
      for (const m of parts) { const q = m.geometry.getAttribute(n); for (let i = 0; i < q.count; i++, at += 4) { a[at] = Math.round(q.getX(i) * 127); a[at + 1] = Math.round(q.getY(i) * 127); a[at + 2] = Math.round(q.getZ(i) * 127); } }
      out.setAttribute(n, new THREE.BufferAttribute(a, 4, true));
      continue;
    }
    const size = parts[0].geometry.getAttribute(n).itemSize, a = new Float32Array(nv * size); let at = 0;
    for (const m of parts) { const q = m.geometry.getAttribute(n); for (let i = 0; i < q.count; i++) for (let k = 0; k < size; k++) a[at++] = q.getComponent(i, k); }
    out.setAttribute(n, new THREE.BufferAttribute(a, size));
  }
  let v = 0, w = 0;
  parts.forEach((m, p) => {
    const g = m.geometry, c = g.getAttribute('position').count;
    if (g.index) for (let i = 0; i < g.index.count; i++) index[w++] = g.index.getX(i) + v; else for (let i = 0; i < c; i++) index[w++] = i + v;
    for (let i = 0; i < c; i++, v++) { si[v * 4] = ids[p]; sw[v * 4] = 255; }
  });
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
  return out;
}

/**
 * Draw the rigid pieces under `root` (or only those under `from`, somewhere in it) in as few draws as
 * they have materials. `on` is what the
 * gathered meshes hang from (they're taken off by removing what's returned). Pieces that are
 * see-through, textured or one of a kind are left alone. `radius` (metres, about `root`): how far any
 * piece ever gets from it, to skip the lot when it's out of the picture; none = always drawn.
 */
export function gatherPieces(root: THREE.Object3D, on: THREE.Object3D = root, radius = 0, from: THREE.Object3D[] = [root]): THREE.SkinnedMesh[] {
  const kinds = new Map<string, THREE.Mesh[]>();
  for (const f of from) f.traverse((o) => {
    const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean };
    // (already gathered pieces are on no layer)
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || m.layers.mask === 0 || Array.isArray(m.material)) return;
    const mat = m.material as THREE.MeshBasicMaterial;
    if (mat.transparent || mat.map || m.geometry.groups.length || m.geometry.drawRange.count !== Infinity) return;
    if ((mat as unknown as THREE.ShaderMaterial).isShaderMaterial && m.name !== 'outline') return;
    const key = `${mat.uuid}|${m.renderOrder}|${drawn(m.geometry).join()}`;
    const l = kinds.get(key); if (l) l.push(m); else kinds.set(key, [m]);
  });
  const groups = [...kinds.values()].filter((l) => l.length > 1);
  if (!groups.length) return [];
  // the outlines are children of what they outline, at the same place: they share its bone
  const bones: THREE.Mesh[] = [], id = new Map<THREE.Object3D, number>();
  for (const l of groups) for (const m of l) {
    const own = m.name === 'outline' && (m.parent as THREE.Mesh | null)?.isMesh ? (m.parent as THREE.Mesh) : m;
    if (!id.has(own)) { id.set(own, bones.length); bones.push(own); }
    id.set(m, id.get(own)!);
  }
  const skeleton = new Pieces(bones, root), out: THREE.SkinnedMesh[] = [];
  for (const l of groups) {
    const names = drawn(l[0].geometry);
    const mesh = new THREE.SkinnedMesh(gather(l, l.map((m) => id.get(m)!), names), l[0].material as THREE.Material);
    mesh.bind(skeleton, NOBIND);
    mesh.name = 'pieces'; mesh.renderOrder = l[0].renderOrder;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius || 1e4);
    mesh.frustumCulled = radius > 0;
    (mesh.userData.disposables ??= []).push(skeleton);
    for (const m of l) m.layers.disableAll();
    on.add(mesh); out.push(mesh);
  }
  return out;
}
