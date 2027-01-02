import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS, PHYS } from '../config';
import { disposeTree } from '../render/dispose';
import { addOutline, toon } from '../render/toon';
import { WallSeg, type World } from '../world/collision';
import type { CharacterModel, Look } from './character';

// Out of the blades. On foot you're a third as fast and jump low, and there are no tricks and no
// power-ups; but anything with a side to it can be climbed, up to five storeys from wherever you last
// stood. The blades themselves come off in your hands and ride on your belt till you want them.

/** walking pace: a third of skating */
export const WALK = (PHYS.maxSpeed * PHYS.cruise) / 3;
/** up off the ground, m/s: about knee height */
export const HOP = 4.7;
/** as far as your arms take you at a time: five storeys */
export const CLIMB_MAX = 16;
/** and this much more, when there's the edge of a roof there to get over: your hands are two metres up already */
export const EDGE = 3;
/** hand over hand, m/s */
export const CLIMB = 2.9;
/** how long it takes to change, seconds; and how far through it the boots change, and the blades leave (or reach) your hands */
export const SWAP = 1.05;
const OFF: [number, number] = [0.36, 0.7], ON: [number, number] = [0.3, 0.64];

/** where the blades are at `u` of the way through a change (1: it's over) */
export function bladesAt(foot: boolean, u: number): { boots: boolean; at: 'boots' | 'hands' | 'belt' } {
  const [a, b] = foot ? OFF : ON;
  return foot ? { boots: u < a, at: u < a ? 'boots' : u < b ? 'hands' : 'belt' } : { boots: u >= b, at: u < a ? 'belt' : u < b ? 'hands' : 'boots' };
}

/** the pair of them, off the boots */
export class Blades {
  readonly pair: THREE.Mesh[] = [];
  constructor(look: Look) {
    const paint = toon(0xffffff, { vertexColors: true, volume: true });
    const part = (g: THREE.BufferGeometry, c: number) => { const q = g.index ? g.toNonIndexed() : g, col = new THREE.Color(c), n = q.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3); q.deleteAttribute('uv'); q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q; };
    for (let k = 0; k < 2; k++) {
      const parts = [part(new THREE.BoxGeometry(0.04, 0.075, 0.38), 0xd8f6ff), part(new THREE.BoxGeometry(0.09, 0.022, 0.3).translate(0, 0.045, 0), COLORS.ink)];
      for (let i = 0; i < 4; i++) parts.push(part(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 9).rotateZ(Math.PI / 2).translate(0, -0.03, -0.15 + i * 0.1), look.wheel));
      const m = new THREE.Mesh(mergeGeometries(parts), paint); addOutline(m, 0.014, COLORS.ink, false);
      m.traverse((o) => { o.frustumCulled = false; }); this.pair.push(m);
    }
  }
  /** on the boots they're part of the model: these are for when they aren't */
  put(m: CharacterModel, at: 'boots' | 'hands' | 'belt') {
    this.pair.forEach((b, k) => {
      const s = k ? -1 : 1; b.removeFromParent(); b.visible = at !== 'boots';
      // (put by, out of sight, so they go when the rest of you does)
      if (at === 'boots') { m.root.add(b); return; }
      if (at === 'hands') { (k ? m.handR : m.handL).add(b); b.position.set(s * 0.01, -0.09, 0.05); b.rotation.set(0.2, 0, 0); }
      else { m.body.add(b); b.position.set(s * 0.225, -0.13, -0.05); b.rotation.set(Math.PI / 2 - 0.12, 0, s * Math.PI / 2, 'YXZ'); }
    });
  }
  dispose() { for (const b of this.pair) { b.removeFromParent(); disposeTree(b); } }
}

const n2 = new THREE.Vector2();
/**
 * Something in front of you that stands higher than a step, as a stretch of wall to climb: a crate, a
 * kerb of a planter, a fence to go over, a wall nobody measured. `mx, mz`: the way you're pushing. No
 * posts, and nothing there's no room to stand up on top of.
 */
export function ledge(w: World, p: THREE.Vector3, mx: number, mz: number): WallSeg | null {
  const l = Math.hypot(mx, mz); if (l < 0.5) return null;
  mx /= l; mz /= l;
  const up = (d: number) => w.groundAt(p.x + mx * d, p.z + mz * d, p.y);
  let d = 0.05; while (d < 0.85 && up(d) - p.y <= PHYS.stepHeight) d += 0.05;
  if (d >= 0.85) return null;
  let x = p.x + mx * d, z = p.z + mz * d;
  // (the edge of the square isn't a wall)
  if (!w.within(x, z)) return null;
  if (!w.wallNormal(x - mx * 0.1, z - mz * 0.1, p.y, n2, 0.4, PHYS.stepHeight)) n2.set(-mx, -mz);
  if (n2.x * mx + n2.y * mz > -0.35) return null;
  const into = (k: number, along = 0) => w.groundAt(x - n2.x * k - n2.y * along, z - n2.y * k + n2.x * along, p.y);
  const top = Math.max(into(0), into(0.06), into(0.12)), on = into(0.45);
  // a fence is no place to stand, but it's there to be gone over; a lamp post isn't
  if (on - p.y <= PHYS.stepHeight) { if (![-0.45, 0.45].every((a) => [0, 0.06, 0.12, -0.06, 0.18, -0.12].some((k) => into(k, a) - p.y > PHYS.stepHeight))) return null; }
  else if (w.ceilingAt(x - n2.x * 0.35, z - n2.y * 0.35, on) - on < 1.3) return null;
  // where you'd hang from it; in a tight corner that's inside whatever's next to it, so there you stay as you are
  const k = 0.38 - ((p.x - x) * n2.x + (p.z - z) * n2.y), hx = p.x + n2.x * k, hz = p.z + n2.y * k;
  if (w.groundAt(hx, hz, p.y) - p.y > PHYS.stepHeight) { x = p.x - n2.x * 0.38; z = p.z - n2.y * 0.38; }
  const tx = -n2.y * 0.7, tz = n2.x * 0.7;
  return new WallSeg(x - tx, z - tz, x + tx, z + tz, p.y - 0.1, Math.max(top, on), -1, 'ledge');
}

/** what you've hold of has gone from in front of you (a van that's driven off, a boat) */
export function letGo(w: World, p: THREE.Vector3, l: WallSeg) {
  if (p.y > l.top - 0.6) return false;
  return ![0.42, 0.55, 0.75].some((d) => w.groundAt(p.x - l.nx * d, p.z - l.nz * d, p.y) - p.y > 0.25);
}
