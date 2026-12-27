import * as THREE from 'three';

// Before a square is first drawn: two things about how its meshes share materials that would have
// three.js look a shader up again (some garbage, and a few dozen microseconds) every time they're drawn.

/**
 * A material that is `m` in everything but which kind of mesh it's for: what isn't set on it is read
 * from `m`, so it follows whatever happens to `m`. The renderer keeps a shader per material, and an
 * instanced, a skinned and a plain mesh each need their own.
 */
function twin(m: THREE.Material): THREE.Material {
  const t = Object.create(m) as THREE.Material & { _listeners?: unknown };
  // (who's to be told when it's let go of is its own business)
  t._listeners = undefined;
  m.addEventListener('dispose', () => t.dispose());
  return t;
}
const twins = new WeakMap<THREE.Material, Map<string, THREE.Material>>();

const kind = (o: THREE.Mesh) => {
  const i = o as THREE.InstancedMesh;
  return i.isInstancedMesh ? (i.instanceColor ? 'instances, coloured' : 'instances') : (o as THREE.SkinnedMesh).isSkinnedMesh ? 'skinned' : '';
};

export function settle(root: THREE.Object3D) {
  const used = new Map<THREE.Material, Set<string>>(), all: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    all.push(m);
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
      // (both sides of something see-through in one go, not the backs and then the fronts: they're flat sheets)
      if (x.transparent && x.side === THREE.DoubleSide) x.forceSinglePass = true;
      let s = used.get(x); if (!s) used.set(x, (s = new Set())); s.add(kind(m));
    }
  });
  const own = (x: THREE.Material, k: string) => {
    if (!k || used.get(x)!.size < 2) return x;
    let t = twins.get(x); if (!t) twins.set(x, (t = new Map()));
    let y = t.get(k); if (!y) t.set(k, (y = twin(x)));
    return y;
  };
  for (const m of all) {
    const k = kind(m); if (!k) continue;
    m.material = Array.isArray(m.material) ? m.material.map((x) => own(x, k)) : own(m.material, k);
  }
}
