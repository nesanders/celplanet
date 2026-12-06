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

/** how tall the thing at (x, z) is above the ground there, from what's built on that spot */
function heightAt(c: City, x: number, z: number, r: number): number {
  const g = c.world.terrainAt(x, z);
  let h = 0;
  for (const i of c.buildings.infos) {
    if (Math.abs(i.cx - x) > r + 60 || Math.abs(i.cz - z) > r + 60) continue;
    if (Math.hypot(i.cx - x, i.cz - z) < r || pointInRing(x, z, i.b.outer)) h = Math.max(h, i.top - g);
  }
  for (const s of c.md.structures) if (Math.hypot(s.x - x, s.z - z) < r) h = Math.max(h, s.height);
  for (const p of c.md.pois) if (p.h && Math.hypot(p.x - x, p.z - z) < r) h = Math.max(h, p.h);
  return h;
}

/** nothing taller than the sight line between the eye and a point partway up the target */
function clearView(c: City, x: number, z: number, eye: number, tx: number, tz: number, ty: number, skip: number) {
  const w = c.world, L = Math.hypot(tx - x, tz - z), n = Math.ceil(L / 4);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    // the last stretch is the landmark itself (its plinth, its own courtyard walls)
    if (L * (1 - f) < skip) break;
    if (w.groundAt(x + (tx - x) * f, z + (tz - z) * f) > eye + (ty - eye) * f) return false;
  }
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
    const h = place.h ?? Math.max(8, heightAt(c, tx, tz, 30));
    const d0 = place.d ?? 90, b0 = ((place.dir ?? 180) * Math.PI) / 180;
    const ty = w.terrainAt(tx, tz) + h * 0.5;
    // the named spot first, then round about it, nearer and further
    for (const k of [1, 0.85, 1.2, 0.7, 1.45, 0.55, 1.8]) for (const db of [0, 8, -8, 16, -16, 25, -25, 35, -35, 50, -50, 70, -70]) {
      const b = b0 + (db * Math.PI) / 180, d = d0 * k;
      const x = tx + Math.sin(b) * d, z = tz - Math.cos(b) * d;
      if (!ok(x, z)) continue;
      const y = w.groundAt(x, z);
      if (!clearView(c, x, z, y + 1.6, tx, tz, ty, Math.max(12, d * 0.12))) continue;
      return { pos: new THREE.Vector3(x, y, z), facing: Math.atan2(tx - x, tz - z), pitch: pitchFor(h, d), target: place.name };
    }
    // nowhere with a clear view: start where we would have, at least facing it
    const s = c.spawn;
    return { pos: s.clone(), facing: Math.atan2(tx - s.x, tz - s.z), pitch: pitchFor(h, Math.hypot(tx - s.x, tz - s.z)), target: place.name };
  }
  if (!place) return null;
  // no landmark named: the tallest tower you can see from the usual start
  const s = c.spawn;
  let best: StartView | null = null, bs = 0;
  for (const i of c.buildings.infos) {
    const d = Math.hypot(i.cx - s.x, i.cz - s.z), h = i.top - w.terrainAt(i.cx, i.cz);
    if (h < 35 || d < 40 || d > 420) continue;
    // tall and near beats taller and further
    const score = h / Math.sqrt(d);
    if (score <= bs || !clearView(c, s.x, s.z, s.y + 1.6, i.cx, i.cz, i.base + h * 0.6, Math.sqrt(i.b.area) * 0.7)) continue;
    bs = score;
    best = { pos: s.clone(), facing: Math.atan2(i.cx - s.x, i.cz - s.z), pitch: pitchFor(h, d), target: i.b.name ?? 'tallest' };
  }
  return best;
}
