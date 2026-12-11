import * as THREE from 'three';
import type { City } from '../world/city';
import type { Place } from '../ui/places';
import { openGround } from '../world/props';
import { pointInRing } from '../geo/geom';

// Where a preset starts you, and what you're looking at: stood back from its landmark with a clear
// view of it, facing it, the camera tilted up as far as it takes to fit the thing in. A preset
// without one named looks at the tallest tower in sight instead.

export interface StartView {
  pos: THREE.Vector3;
  facing: number;
  /** camera pitch (negative tilts the view up) */
  pitch: number;
  /** what you're looking at, for the debug hook */
  target?: string;
}

/** how tall the thing at (x, z) is above the ground there, and how far it spreads, from what's built on that spot */
function sizeAt(c: City, x: number, z: number, r: number): { h: number; R: number; rings: number[][] } {
  const g = c.world.terrainAt(x, z);
  let h = 0, R = 4;
  const rings: number[][] = [];
  for (const i of c.buildings.infos) {
    if (Math.abs(i.cx - x) > r + 120 || Math.abs(i.cz - z) > r + 120) continue;
    if (Math.hypot(i.cx - x, i.cz - z) < r || pointInRing(x, z, i.b.outer)) {
      h = Math.max(h, i.top - g);
      rings.push(i.b.outer);
      for (let k = 0; k < i.b.outer.length; k += 2) R = Math.max(R, Math.hypot(i.b.outer[k] - x, i.b.outer[k + 1] - z));
    }
  }
  for (const s of c.md.structures) if (Math.hypot(s.x - x, s.z - z) < r) { h = Math.max(h, s.height); R = Math.max(R, s.radius); }
  for (const p of c.md.pois) if (p.h && Math.hypot(p.x - x, p.z - z) < r) h = Math.max(h, p.h);
  return { h, R: Math.min(R, 160), rings };
}

/** nothing taller than the sight line between the eye and a point partway up the target */
function clearView(c: City, x: number, z: number, eye: number, tx: number, tz: number, ty: number, skip: number, rings: number[][] = []) {
  const w = c.world, L = Math.hypot(tx - x, tz - z), n = Math.ceil(L / 4);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    // reaching the landmark itself means nothing was in the way (or, with no outline, the last stretch)
    if (L * (1 - f) < skip) break;
    if (rings.some((r) => pointInRing(x + (tx - x) * f, z + (tz - z) * f, r))) break;
    if (w.groundAt(x + (tx - x) * f, z + (tz - z) * f) > eye + (ty - eye) * f) return false;
  }
  return true;
}

/** turn a few degrees off it, so the skater (in the middle of the screen) stands beside it, not in
 * front of it; a tower tall enough to rise over their head stays dead ahead */
function aside(h: number, dist: number) {
  return Math.atan2(h, dist) > 0.9 ? 0 : 0.16;
}

/** nothing to squeeze the camera against for a few metres behind the skater */
function roomBehind(c: City, x: number, z: number, y: number, facing: number) {
  for (const d of [2, 4, 6, 8]) if (c.world.groundAt(x - Math.sin(facing) * d, z - Math.cos(facing) * d, y + 6) > y + 1.5) return false;
  return true;
}

function pitchFor(h: number, dist: number) {
  // aim the middle of the screen about halfway up (a tower much taller than it is far just tilts all the way)
  const a = Math.atan2(Math.min(h, dist * 2.5) * 0.5 - 1.5, Math.max(dist, 1));
  return Math.max(-1.05, Math.min(0.2, 0.2 - a * 1.25));
}

export function startView(c: City, place: Place | undefined): StartView | null {
  const w = c.world, roads = c.roads, half = w.half - 25;
  const ok = (x: number, z: number) => Math.abs(x) < half && Math.abs(z) < half && openGround(w, x, z, 1.5) && roads.clearance(x, z, true) > 1;
  if (place?.at) {
    const tx = c.md.proj.x(place.at[1]), tz = c.md.proj.z(place.at[0]);
    if (Math.abs(tx) > w.half || Math.abs(tz) > w.half) return null;
    const sz = sizeAt(c, tx, tz, 30), h = place.h ?? Math.max(8, sz.h);
    const d0 = place.d ?? 90, b0 = ((place.dir ?? 180) * Math.PI) / 180;
    const g0 = w.terrainAt(tx, tz);
    const skip = sz.rings.length ? 3 : sz.R + 3;
    // the named spot first, then round about it, nearer and further; off the street if we can, but a
    // square or a crossing will do
    // not on a quay or at the foot of a wall: the first sweep wants some room on every side (no water
    // within a few strides, no sudden drop), the second takes what it can get
    const roomy = (x: number, z: number) => {
      const y0 = w.groundAt(x, z);
      for (const r of [3, 7]) for (let a = 0; a < 8; a++) {
        const px = x + Math.cos((a * Math.PI) / 4) * r, pz = z + Math.sin((a * Math.PI) / 4) * r;
        if (!isNaN(w.waterAt(px, pz)) || Math.abs(w.groundAt(px, pz) - y0) > 1.2) return false;
      }
      return true;
    };
    for (const sweep of [0, 1]) for (const pass of [0, 1, 2]) for (const k of [1, 0.85, 1.2, 0.7, 1.45, 0.55, 1.8]) for (const db of [0, 8, -8, 16, -16, 25, -25, 35, -35, 50, -50, 70, -70]) {
      const b = b0 + (db * Math.PI) / 180, d = Math.max(d0 * k, (sz.rings.length ? 0 : sz.R) + 15);
      const x = tx + Math.sin(b) * d, z = tz - Math.cos(b) * d;
      if (sweep === 0 && !(Math.abs(x) < half && Math.abs(z) < half && roomy(x, z))) continue;
      if (pass === 0 ? !ok(x, z) : !(Math.abs(x) < half && Math.abs(z) < half && openGround(w, x, z, 1.5))) continue;
      const y = w.groundAt(x, z);
      // room behind for the camera
      if (pass < 2 && !roomBehind(c, x, z, y, Math.atan2(tx - x, tz - z))) continue;
      // see it halfway up, or at least its top (a temple up on a hill); failing all that, the spot
      // nearest the one asked for (ruins in front of ruins still read as the place)
      if (pass < 2 && !clearView(c, x, z, y + 1.6, tx, tz, g0 + h * 0.5, skip, sz.rings) && !clearView(c, x, z, y + 1.6, tx, tz, g0 + h * 0.95, skip, sz.rings)) continue;
      return { pos: new THREE.Vector3(x, y, z), facing: Math.atan2(tx - x, tz - z) + aside(h, d), pitch: pitchFor(h, d - sz.R * 0.5), target: `${place.name} (${Math.round(h)} m at ${Math.round(d)} m)` };
    }
    // nowhere with a clear view: start where we would have, at least facing it
    const s = c.spawn;
    return { pos: s.clone(), facing: Math.atan2(tx - s.x, tz - s.z), pitch: pitchFor(h, Math.hypot(tx - s.x, tz - s.z)), target: `${place.name} (no clear view)` };
  }
  if (!place) return null;
  // no landmark named: the tallest tower you can see from the usual start
  const s0 = c.spawn;
  let best: StartView | null = null, bs = 0;
  const tall = c.buildings.infos.filter((i) => i.top - w.terrainAt(i.cx, i.cz) >= 35);
  // the usual start, or a few steps round it where there's a better view
  for (let k = 0; k < 9; k++) {
    const a = (k / 8) * Math.PI * 2, r = k ? 18 : 0;
    const x = s0.x + Math.cos(a) * r, z = s0.z + Math.sin(a) * r;
    if (k && !ok(x, z)) continue;
    const y = w.groundAt(x, z);
    for (const i of tall) {
      const d = Math.hypot(i.cx - x, i.cz - z), h = i.top - w.terrainAt(i.cx, i.cz);
      if (d < Math.max(60, h * 0.6) || d > 420) continue;
      // tall and near beats taller and further; the usual start a little ahead of moving
      const score = (h / Math.sqrt(d)) * (k ? 0.92 : 1);
      if (score <= bs) continue;
      const f = Math.atan2(i.cx - x, i.cz - z);
      if (!roomBehind(c, x, z, y, f) || !clearView(c, x, z, y + 1.6, i.cx, i.cz, i.base + h * 0.6, 3, [i.b.outer])) continue;
      bs = score;
      best = { pos: new THREE.Vector3(x, y, z), facing: f + aside(h, d), pitch: Math.max(-0.6, pitchFor(h, d)), target: i.b.name ?? 'tallest' };
    }
  }
  return best;
}
