import * as THREE from 'three';
import { wrapAngle } from '../core/math';
import type { Pose, World } from '../world/collision';
import type { Session } from './session';

// What moves takes you with it: car and train roofs, boats, roundabouts, carousels, teacups, the
// big wheel. A surface that moves says where it is (its pose); whoever's standing on it is moved
// and turned as it is. Jump and you keep its speed, so you come down where you'd have stood; land
// on something going by and you fall in with it.

/** what getting on each is worth */
const RIDE: Record<string, [string, number]> = {
  'car roof': ['CAR SURF', 150], 'train roof': ['TRAIN SURF', 250], boat: ['BOAT HOP', 200], 'plane wing': ['WING SURF', 300], 'plane roof': ['PLANE RIDER', 300], roundabout: ['ROUNDABOUT', 50],
  carousel: ['CAROUSEL', 100], teacups: ['TEACUPS', 100], 'drop tower': ['DROP TOWER', 300], 'big wheel': ['WHEEL RIDER', 300],
};
/** further than this in one frame isn't moving, it's being put somewhere else */
const LEAP = 4;

export class Carry {
  /** what you're standing on, if it moves */
  on: Pose | null = null;
  private name = '';
  private x = 0; private y = 0; private z = 0; private yaw = 0;
  /** how fast the spot you were standing on was going, and whether you were on one last frame */
  private v = new THREE.Vector3();
  private was = false;
  private last: Pose | null = null;
  private lastAt = -99;

  /** before anything moves: what are you on, and where is it? */
  begin(s: Session, world: World) {
    const p = s.player;
    this.on = null;
    if (!p.grounded || (p.state !== 'skate' && p.state !== 'stun')) return;
    const f = world.surfaceAt(p.pos.x, p.pos.z, p.pos.y + 0.1);
    if (!f?.pose || f.height(p.pos.x, p.pos.z) < p.pos.y - 0.5) return;
    const o = this.on = f.pose;
    this.name = f.name ?? '';
    this.x = o.x; this.y = o.y; this.z = o.z; this.yaw = o.yaw;
  }

  /** after it has: go with it */
  end(dt: number, s: Session, world: World) {
    const p = s.player, o = this.on;
    p.carried = !!o;
    if (!o) {
      // off it into the air: its speed comes along
      if (this.was && !p.grounded && p.state !== 'grind') { p.lent.set(this.v.x, 0, this.v.z); p.vel.add(p.lent); if (p.vel.y > 1) p.vel.y += Math.max(0, this.v.y) * 0.8; }
      else if (p.grounded || p.state === 'grind' || p.state === 'climb' || p.state === 'wall') p.lent.set(0, 0, 0);
      this.was = false;
      return;
    }
    const turn = wrapAngle(o.yaw - this.yaw), dx = p.pos.x - this.x, dz = p.pos.z - this.z, c = Math.cos(turn), n = Math.sin(turn);
    const mx = o.x + dx * c + dz * n - p.pos.x, mz = o.z - dx * n + dz * c - p.pos.z, my = o.y - this.y;
    this.v.set(0, 0, 0);
    if (Math.hypot(mx, mz) < LEAP && Math.abs(my) < LEAP && Math.abs(turn) < 0.8) {
      const nx = p.pos.x + mx, nz = p.pos.z + mz, ny = p.pos.y + my;
      p.pos.y = ny;
      // (a wall or a low bridge in the way: it slides on from under you)
      if (world.groundAt(nx, nz, ny + 0.1) - ny < 0.6 && world.ceilingAt(nx, nz, ny + 0.1) - ny > 0.9) {
        p.pos.x = nx; p.pos.z = nz;
        this.v.set(mx, my, mz).divideScalar(Math.max(dt, 1e-3));
      }
      if (turn) {
        const { x, z } = p.vel;
        p.vel.x = x * c + z * n; p.vel.z = z * c - x * n;
        p.facing = wrapAngle(p.facing + turn);
        // (the view swings with a boat or a bus, but doesn't spin with a roundabout)
        if (!o.spin) s.camera.yaw = wrapAngle(s.camera.yaw + turn);
      }
    }
    if (!this.was) {
      // back where you jumped from: give back what it lent you, and your own speed is what's left.
      // Newly on: whatever speed you share with it is spent (and you never slide off the back)
      const V = Math.hypot(this.v.x, this.v.z);
      if (p.lent.lengthSq() > 0 && this.last === o) p.vel.sub(p.lent);
      else if (!o.spin && V > 0.1) {
        const ux = this.v.x / V, uz = this.v.z / V, k = Math.min(V, Math.max(0, p.vel.x * ux + p.vel.z * uz));
        p.vel.x -= ux * k; p.vel.z -= uz * k;
      }
      p.lent.set(0, 0, 0);
      const r = RIDE[this.name];
      if (r && (this.last !== o || s.time - this.lastAt > 6)) p.addTrick(s, r[0], r[1]);
    }
    this.was = true; this.last = o; this.lastAt = s.time;
  }
}
