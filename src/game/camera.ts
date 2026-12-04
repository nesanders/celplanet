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
      if (s.state === 'grind' || s.state === 'wall') heading = s.facing;
      if (s.state === 'air' && s.vertAir) heading = this.yaw;
      if (s.state === 'air' && hs < 3) heading = this.yaw; // straight up off a spring pad: hold still
      const k = s.state === 'grind' ? 4 : hs > 6 ? 2.6 : 1.4;
      this.yaw = dampAngle(this.yaw, heading, k, dt);
      // look down a little more when high up, so the street below stays in view
      const high = clamp((s.pos.y - world.groundAt(s.pos.x, s.pos.z, s.pos.y)) / 30, 0, 1);
      this.pitch = damp(this.pitch, 0.2 + high * 0.35, 1.5, dt);
    }
    this.yaw = wrapAngle(this.yaw);

    const lookY = s.pos.y + 1.45;
    const ahead = 1.2;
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
