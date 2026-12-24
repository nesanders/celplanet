import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const made = new Map<string, THREE.BufferGeometry>();

/**
 * A box with its edges taken off. A crowd wears the same few dozen sizes, so each is worked out once
 * and copied. (A plain geometry, too: cloning a RoundedBoxGeometry builds a whole new one first.)
 */
export function roundBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  r = Math.min(r, w / 2, h / 2, d / 2);
  const key = `${w}|${h}|${d}|${r}`;
  let g = made.get(key);
  if (!g) {
    g = new THREE.BufferGeometry().copy(new RoundedBoxGeometry(w, h, d, 1, r));
    if (made.size < 600) made.set(key, g);
  }
  return new THREE.BufferGeometry().copy(g);
}
