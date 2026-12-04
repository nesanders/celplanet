import * as THREE from 'three';
import { clamp, damp, dampAngle, hLen, wrapAngle } from '../core/math';
import type { World } from '../world/collision';
import type { Skater } from './skater';

/** Third-person chase camera with auto-follow, manual orbit and collision against the city. */
export class ChaseCamera {
  readonly cam: THREE.PerspectiveCamera;
  yaw = 0;
  pitch = 0.2;
  dist = 5.8;
  private manualT = 99;
  private look = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private shakeT = 0;
  private shakeAmp = 0;
  fovKick = 0;
  private punchV = 0;
  /** pull back for a wider view (set from settings) */
  zoom = 1;

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(62, aspect, 0.1, 2600);
  }

  punch(amount: number) { this.punchV = Math.max(this.punchV, amount); }
  shake(amp: number, t = 0.3) { this.shakeAmp = Math.max(this.shakeAmp, amp); this.shakeT = Math.max(this.shakeT, t); }

  snapBehind(s: Skater) {
    this.yaw = s.facing;
    this.manualT = 99;
    this.pos.set(0, 0, 0);
    this.look.set(NaN, 0, 0);
  }

  update(dt: number, s: Skater, world: World, camX: number, camY: number, reset: boolean) {
    if (Math.abs(camX) + Math.abs(camY) > 1e-4) {
      this.yaw -= camX;
      this.pitch = clamp(this.pitch + camY, -1.25, 1.2);
      this.manualT = 0;
    } else this.manualT += dt;
    if (reset) { this.yaw = s.facing; this.manualT = 99; }

    const hs = hLen(s.vel);
    // gazing up while rolling slowly: hold the view a while longer before swinging back behind
    if (this.manualT > (this.pitch < -0.25 && hs < 4 ? 4 : 0.9)) {
      let heading = hs > 1.5 ? Math.atan2(s.vel.x, s.vel.z) : this.yaw;
      if (s.state === 'grind' || s.state === 'wall' || s.state === 'climb') heading = s.facing;
      if (s.state === 'air' && s.vertAir) heading = this.yaw;
      if (s.state === 'air' && hs < 3) heading = this.yaw; // straight up off a spring pad: hold still
      const k = s.state === 'grind' ? 4 : hs > 6 ? 2.6 : 1.4;
      this.yaw = dampAngle(this.yaw, heading, k, dt);
      // look down a little more when high up, so the street below stays in view
      const high = clamp((s.pos.y - world.groundAt(s.pos.x, s.pos.z, s.pos.y)) / 30, 0, 1);
      // on a facade: level with the climber, looking at the wall going by
      this.pitch = damp(this.pitch, s.state === 'climb' ? 0.08 : 0.2 + high * 0.35, s.state === 'climb' ? 3 : 1.5, dt);
    }
    this.yaw = wrapAngle(this.yaw);

    const lookY = s.pos.y + 1.45;
    const ahead = s.state === 'climb' ? -0.2 : 1.2;
    const tx = s.pos.x + Math.sin(this.yaw) * ahead, tz = s.pos.z + Math.cos(this.yaw) * ahead;
    if (!isFinite(this.look.x)) this.look.set(tx, lookY, tz);
    this.look.set(damp(this.look.x, tx, 14, dt), damp(this.look.y, lookY, s.airborne ? 4 : 10, dt), damp(this.look.z, tz, 14, dt));
    // fast vertical moves (spring pads, big drops) shouldn't leave the skater off screen
    if (Math.abs(this.look.y - lookY) > 4) this.look.y = lookY + Math.sign(this.look.y - lookY) * 4;

    const dist = (this.dist + clamp(hs - 8, 0, 12) * 0.08) * this.zoom;
    // below -0.25 the camera can't sink any lower behind the skater, so the rest of the pitch
    // tilts the view up instead: drag the mouse down far enough and you're looking at the skyline
    const orbit = Math.max(this.pitch, -0.25), tilt = orbit - this.pitch;
    const cp = Math.cos(orbit), sp = Math.sin(orbit);
    let px = this.look.x - Math.sin(this.yaw) * cp * dist;
    let pz = this.look.z - Math.cos(this.yaw) * cp * dist;
    let py = this.look.y + sp * dist + 0.6;
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = this.look.x + (px - this.look.x) * t;
      const y = this.look.y + (py - this.look.y) * t;
      const z = this.look.z + (pz - this.look.z) * t;
      if (world.groundAt(x, z, y + 0.3) > y - 0.35) {
        const tt = Math.max(0.18, (i - 1) / steps);
        px = this.look.x + (px - this.look.x) * tt;
        py = this.look.y + (py - this.look.y) * tt + 0.25;
        pz = this.look.z + (pz - this.look.z) * tt;
        break;
      }
    }
    py = Math.max(py, world.groundAt(px, pz, py) + 0.45);
    // walls squeezed the boom right up against the skater (a narrow slot between buildings): if the
    // sky is open overhead, rise above them and look down instead of staring into the back of a head
    const boom = Math.hypot(px - s.pos.x, pz - s.pos.z);
    if (boom < 1.8 && world.groundAt(s.pos.x, s.pos.z, s.pos.y + 5) <= s.pos.y + 0.6) {
      const k = clamp((1.8 - boom) / 1.2, 0, 1);
      const bx = s.pos.x - Math.sin(this.yaw) * 0.6, bz = s.pos.z - Math.cos(this.yaw) * 0.6;
      const free = world.groundAt(bx, bz, s.pos.y + 5) <= s.pos.y + 0.6;
      const lift = this.look.y + 3.6;
      if (lift > py) {
        const nx = free ? px + (bx - px) * k : px, nz = free ? pz + (bz - pz) * k : pz, ny = py + (lift - py) * k;
        if (world.groundAt(nx, nz, ny + 0.3) < ny - 0.35) { px = nx; py = ny; pz = nz; }
      }
    }
    // up a facade (MAG traction): hang back off the wall below the climber, looking up past them
    // (or above, looking down, on the way back down)
    if (s.state === 'climb' && s.wall && this.manualT > 0.9) {
      const w = s.wall, down = s.vel.y < -1 ? -1 : 1;
      px = s.pos.x + w.nx * 3.8 * this.zoom; pz = s.pos.z + w.nz * 3.8 * this.zoom;
      py = Math.max(s.pos.y - down * 3.4 * this.zoom, world.groundAt(px, pz, s.pos.y) + 0.6);
      const lx = s.pos.x + w.nx * 0.7, ly = s.pos.y + down * 2.4, lz = s.pos.z + w.nz * 0.7;
      this.look.set(damp(this.look.x, lx, 8, dt), damp(this.look.y, ly, 8, dt), damp(this.look.z, lz, 8, dt));
    }
    if (this.pos.lengthSq() === 0) this.pos.set(px, py, pz);
    this.pos.set(damp(this.pos.x, px, 18, dt), damp(this.pos.y, py, 10, dt), damp(this.pos.z, pz, 18, dt));
    this.cam.position.copy(this.pos);

    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * (this.shakeT > 0 ? 1 : 0);
      this.cam.position.x += (Math.random() - 0.5) * a;
      this.cam.position.y += (Math.random() - 0.5) * a;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    this.cam.lookAt(this.look);
    if (tilt > 0) this.cam.rotateX(tilt);
    this.punchV = Math.max(0, this.punchV - dt * 4);
    const fov = (62 + this.fovKick * 5) * (1 - 0.12 * this.punchV);
    if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov = this.punchV > 0 ? fov : damp(this.cam.fov, fov, 6, dt); this.cam.updateProjectionMatrix(); }
  }

  /** Camera-relative forward/right on the ground plane. */
  basis() {
    const yaw = this.yaw;
    return { fx: Math.sin(yaw), fz: Math.cos(yaw), rx: -Math.cos(yaw), rz: Math.sin(yaw) };
  }
}
