import * as THREE from 'three';

// Freeing GPU resources for objects that are thrown away (a finished match's skaters, ball and
// effects; arenas built for an old crew pairing). Shared resources that live for the whole session
// (cached toon/outline materials, gradient and noise textures) are registered with keepAlive().

const keep = new WeakSet<object>();
export const keepAlive = <T extends object>(o: T): T => { keep.add(o); return o; };

function disposeMaterial(m: THREE.Material) {
  if (keep.has(m)) return;
  for (const v of Object.values(m)) {
    if (v && (v as THREE.Texture).isTexture && !keep.has(v)) (v as THREE.Texture).dispose();
  }
  const u = (m as THREE.ShaderMaterial).uniforms;
  if (u) for (const k of Object.keys(u)) { const v = u[k]?.value; if (v && v.isTexture && !keep.has(v)) v.dispose(); }
  m.dispose();
}

/** Dispose every geometry, material and texture under `root` that isn't kept alive. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    for (const d of (o.userData.disposables as { dispose(): void }[] | undefined) ?? []) d.dispose();
    const m = o as THREE.Mesh;
    if (m.geometry && !keep.has(m.geometry)) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) disposeMaterial(x);
  });
}
