import type * as THREE from 'three';

/**
 * Stop three.js recomputing the matrices of things that never move. Every object's local and world
 * matrix is otherwise rebuilt each frame, which for a city of a few thousand static meshes is a
 * steady slice of a phone's frame. `movers` keep updating (and carry their children with them);
 * anything added to the tree later updates as normal.
 */
export function freezeStatic(root: THREE.Object3D, movers: THREE.Object3D[]): number {
  root.updateMatrixWorld(true);
  const live = new Set(movers);
  let n = 0;
  root.traverse((o) => {
    if (live.has(o)) return;
    o.matrixAutoUpdate = false;
    // a leaf can skip the world pass too (a group still walks its children, for movers and anything
    // added later; a mover's children are still refreshed when it moves)
    if (!o.children.length) o.matrixWorldAutoUpdate = false;
    n++;
  });
  return n;
}
