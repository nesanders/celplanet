import type * as THREE from 'three';

/**
 * Mark an instanced mesh's matrices (and colours) for upload, but only the instances it draws:
 * flagged plainly, three.js sends the whole buffer every frame, sized for the busiest moment.
 */
export function uploadUsed(m: THREE.InstancedMesh, colours = true) {
  const n = m.count;
  if (n <= 0) return;
  const a = m.instanceMatrix;
  a.clearUpdateRanges(); a.addUpdateRange(0, n * 16); a.needsUpdate = true;
  const c = m.instanceColor;
  if (colours && c) { c.clearUpdateRanges(); c.addUpdateRange(0, n * 3); c.needsUpdate = true; }
}
