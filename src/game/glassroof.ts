import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { World } from '../world/collision';
import type { GlassRoof } from '../world/mall';

// The glass roofs of the malls: go through one, either way, and the panes round you break; a while
// after you've gone they're whole again. And the escalators, which carry you along while you stand on them.

/** how far round you the panes go, how long they stay broken, and how clear of them you have to be before they mend */
const REACH = 2, BROKEN = 14, CLEAR = 9;
const SHARDS = [new THREE.Color('#e8fbff'), new THREE.Color('#a8e2f6'), new THREE.Color('#ffffff'), new THREE.Color('#7cc8ec')];
const GONE = new THREE.Matrix4().makeScale(0, 0, 0), _v = new THREE.Vector3(), _m = new THREE.Matrix4();

export class GlassRoofs implements Actor {
  /** how many times you've been through one */
  smashed = 0;
  private roofs: { r: GlassRoof; c: number; s: number; back: Float32Array; busy: boolean }[];
  private was = new THREE.Vector3(NaN, 0, 0);

  constructor(private world: World, private onSmash?: (up: boolean) => void) {
    this.roofs = world.rooms.flatMap((q) => (q.sky ? [{ r: q.sky, c: Math.cos(q.sky.ang), s: Math.sin(q.sky.ang), back: new Float32Array(q.sky.panes.length), busy: false }] : []));
  }

  update(dt: number, s: Session) {
    const p = s.player.pos;
    for (const b of this.world.belts) {
      if (!s.player.grounded || Math.abs(p.x - b.on.cx) > 40 || Math.abs(p.z - b.on.cz) > 40) continue;
      const [u, v] = b.on.local(p.x, p.z);
      if (u < b.on.u0 || u > b.on.u1 || v < b.v0 || v > b.v1 || Math.abs(b.on.height(p.x, p.z) - p.y) > 0.4) continue;
      p.x += b.dx * b.speed * dt; p.z += b.dz * b.speed * dt; p.y = b.on.height(p.x, p.z) > -1e6 ? b.on.height(p.x, p.z) : p.y;
    }
    for (const q of this.roofs) {
      const { r } = q, at = (x: number, z: number): [number, number] => [(x - r.cx) * q.c + (z - r.cz) * q.s, -(x - r.cx) * q.s + (z - r.cz) * q.c];
      const [u, v] = at(p.x, p.z);
      if (Math.abs(u) < r.A && Math.abs(v) < r.B && !isNaN(this.was.x)) {
        // (feet going down through it, head going up)
        const g = r.y + r.rise * (1 - Math.abs(v) / r.B), up = this.was.y + 1.6 < g && p.y + 1.6 >= g, down = this.was.y > g && p.y <= g;
        if ((up || down) && Math.abs(p.y - this.was.y) < 6) this.smash(q, u, v, g, up, s);
      }
      if (!q.busy) continue;
      let left = false, changed = false;
      const near = Math.abs(p.y - r.y) < CLEAR && Math.abs(u) < r.A + CLEAR && Math.abs(v) < r.B + CLEAR;
      for (let i = 0; i < q.back.length; i++) if (q.back[i] > 0) {
        q.back[i] = Math.max(near ? 0.6 : 0, q.back[i] - dt);
        // (each grows back into its frame over the last half second)
        if (q.back[i] < 0.5) { const k = 1 - q.back[i] * 2; r.mesh.setMatrixAt(i, _m.copy(r.panes[i].m).scale(_v.set(k, 1, k))); changed = true; }
        if (q.back[i] > 0) left = true;
      }
      if (changed) r.mesh.instanceMatrix.needsUpdate = true;
      q.busy = left;
    }
    this.was.copy(p);
  }

  private smash(q: GlassRoofs['roofs'][number], u: number, v: number, g: number, up: boolean, s: Session) {
    const { r } = q; let n = 0;
    for (let i = 0; i < r.panes.length; i++) {
      const P = r.panes[i];
      if (q.back[i] > 0.5 || Math.hypot(P.u - u, P.v - v) > REACH) continue;
      q.back[i] = BROKEN + Math.random(); r.mesh.setMatrixAt(i, GONE); n++;
      _v.setFromMatrixPosition(P.m); s.particles.burst(_v, 14, SHARDS, up ? 7 : 5, 1.3, 14);
    }
    if (!n) return;
    r.mesh.instanceMatrix.needsUpdate = true; q.busy = true;
    _v.set(s.player.pos.x, g, s.player.pos.z);
    s.puffs.ring(_v, 12, 3.4, 0.7);
    s.sfx('shatter', _v);
    s.camera.punch(0.7);
    this.smashed++;
    this.onSmash?.(up);
  }
}
