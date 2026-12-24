import * as THREE from 'three';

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

const plain = THREE.Object3D.prototype.updateMatrixWorld;

/** three.js's own pass over the tree, but for what `placeVisible` leaves out */
function place(o: THREE.Object3D, force: boolean) {
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.matrixWorldAutoUpdate) { if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix); }
    o.matrixWorldNeedsUpdate = false;
    force = true;
  }
  for (const c of o.children) {
    // (told to catch up when it's next seen)
    if (!c.visible) { if (force) c.matrixWorldNeedsUpdate = true; continue; }
    if (c.updateMatrixWorld !== plain) c.updateMatrixWorld(force);
    else if (c.children.length || c.matrixAutoUpdate || c.matrixWorldAutoUpdate) place(c, force);
  }
}

/**
 * Work out each frame only where the things in sight are: two objects in three in a scene are hidden
 * at any moment (skaters round the corner, markers, tricks' effects), limbs and all. Whoever wants a
 * hidden thing's place in the world asks for it (getWorldPosition and the like bring it up to date).
 */
export function placeVisible(scene: THREE.Scene) {
  scene.updateMatrixWorld = function (force = false) { place(this, force); };
}
