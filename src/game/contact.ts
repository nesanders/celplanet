import * as THREE from 'three';
import type { World } from '../world/collision';
import type { CharacterModel } from './character';

// Keeping bodies out of the ground: poses are made for flat ground at nobody's particular height, so
// once one's struck, the parts that might touch are looked at and the whole of it's moved up (or down).

const p = new THREE.Vector3(), n = new THREE.Vector3();
const HAND = 0.08, KNEE = 0.12, SEAT = 0.13, BACK = 0.16, HEAD = 0.17;

/**
 * how far the lowest part is off the ground (less than nothing: that far into it), square to the ground.
 * `y`: where the body's stood. `feet`: only them. The model's matrices have to be up to date
 */
export function clearance(m: CharacterModel, w: World, x: number, y: number, z: number, feet: boolean): number {
  let low = Infinity;
  const at = (o: THREE.Object3D, px: number, py: number, pz: number, r: number) => {
    p.set(px, py, pz); o.localToWorld(p);
    const g = w.groundAt(p.x, p.z, y + 0.3), far = Math.hypot(p.x - x, p.z - z);
    let d = p.y - r - g;
    if (d >= low) return;
    // something standing beside you, that a hand's over or against, isn't ground
    if (g - y > 0.25 + far * 0.9) { if (feet || g - y > 1.3 || w.normalAt(p.x, p.z, n, y + 0.3).y > 0.9) return; }
    if (d < 0) d *= w.normalAt(p.x, p.z, n, y + 0.3).y;
    if (d < low) low = d;
  };
  const sole = m.look.onFoot ? -0.17 : -0.248;
  for (const f of [m.footL, m.footR]) { at(f, 0, sole, -0.105, 0); at(f, 0, sole, 0.195, 0); }
  if (feet) return low;
  // (toes and heels, for when they're not flat)
  for (const f of [m.footL, m.footR]) { at(f, 0, sole + 0.13, 0.2, 0.06); at(f, 0, sole + 0.13, -0.09, 0.06); }
  at(m.shinL, 0, 0, 0, KNEE); at(m.shinR, 0, 0, 0, KNEE);
  at(m.handL, 0, -0.04, 0, HAND); at(m.handR, 0, -0.04, 0, HAND); at(m.foreL, 0, 0, 0, HAND); at(m.foreR, 0, 0, 0, HAND);
  at(m.torso, 0, 0, -0.04, SEAT); at(m.torso, 0, 0.35, -0.06, BACK); at(m.head, 0, 0.12, 0, HEAD);
  return low;
}

/** the crews, the writers and whoever's out with a stereo: feet on the ground, whatever they're up to. Call after posing them */
export function plant(m: CharacterModel, w: World, x: number, y: number, z: number, dt: number, air = false) {
  let want = 0;
  if (!air) { m.root.updateMatrixWorld(true); const c = clearance(m, w, x, y, z, true); if (c < Infinity) want = THREE.MathUtils.clamp(-c, -0.12, 0.45); }
  m.contact += (want - m.contact) * Math.min(1, dt * (want > m.contact ? 30 : 10));
  m.root.position.y += m.contact;
}
