import * as THREE from 'three';
import { clamp, damp, wrapAngle } from '../core/math';
import type { World } from '../world/collision';
import type { Skater } from './skater';

/** Third-person chase camera with auto-follow, manual orbit and collision against the city. */
const _gaze = new THREE.Vector3();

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
  /** how much of the boom is free of walls, smoothed: pulls in quickly, lets out slowly */
  private frac = 1;
  /** the yaw's own speed: it eases in and out of a turn instead of snapping to a new heading */
  private yawV = 0;
  /** a squeezed boom widens the lens instead (0..1, smoothed) */
  private squeeze = 0;

  /** somewhere to watch from for a while instead (a piece going up) */
  private scene: { eye: THREE.Vector3; at: THREE.Vector3 } | null = null;
  private sceneK = 0; private sEye = new THREE.Vector3(); private sAt = new THREE.Vector3();

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(62, aspect, 0.1, 2600);
  }

  /** go and watch from there. It glides across if there's nothing in the way and it isn't far round; if not
   *  it cuts, rather than swing through the buildings. `view` may be moved a little after: it's followed */
  watch(view: { eye: THREE.Vector3; at: THREE.Vector3 }, world: World) {
    const from = this.cam.position, was = this.cam.getWorldDirection(new THREE.Vector3()), to = view.at.clone().sub(view.eye).normalize();
    this.scene = view; this.sEye.copy(view.eye); this.sAt.copy(view.at);
    this.sceneK = was.dot(to) < -0.1 || from.distanceTo(view.eye) > 16 || !this.open(from, view.eye, world) ? 1 : 0.001;
  }
  /** and back to following, the same way */
  unwatch(world: World) {
    if (!this.scene) return;
    this.scene = null;
    if (!this.open(this.cam.position, this.pos, world) || this.cam.position.distanceTo(this.pos) > 16) this.sceneK = 0;
  }
  /** is there nothing solid between two places? */
  private open(a: THREE.Vector3, b: THREE.Vector3, world: World) {
    const n = Math.max(3, Math.ceil(a.distanceTo(b) / 0.8));
    for (let i = 1; i <= n; i++) { const t = i / n, y = a.y + (b.y - a.y) * t; if (world.groundAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, y + 0.3) > y - 0.2) return false; }
    return true;
  }

  punch(amount: number) { this.punchV = Math.max(this.punchV, amount); }
  shake(amp: number, t = 0.3) { this.shakeAmp = Math.max(this.shakeAmp, amp); this.shakeT = Math.max(this.shakeT, t); }

  /** start out looking this way: the pitch held a few seconds before the follow takes over */
  setView(pitch: number, hold = 5) {
    this.pitch = pitch;
    this.manualT = pitch < -0.25 ? -hold + 4 : -hold + 0.9;
  }

  snapBehind(s: Skater) {
    this.yaw = s.facing;
    this.manualT = 99;
    this.pos.set(0, 0, 0);
    this.look.set(NaN, 0, 0);
    this.frac = 1; this.yawV = 0; this.squeeze = 0;
  }

  update(dt: number, s: Skater, world: World, camX: number, camY: number, reset: boolean) {
    if (Math.abs(camX) + Math.abs(camY) > 1e-4) {
      this.yaw -= camX;
      this.pitch = clamp(this.pitch + camY, -1.25, 1.2);
      this.manualT = 0; this.yawV = 0;
    } else this.manualT += dt;
    if (reset) { this.yaw = s.facing; this.manualT = 99; this.yawV = 0; }

    // (jumping about on a train or a boat, the view goes by your own speed, not its)
    const vx = s.vel.x - s.lent.x, vz = s.vel.z - s.lent.z, hs = Math.hypot(vx, vz);
    // gazing up while rolling slowly: hold the view a while longer before swinging back behind
    if (this.manualT > (this.pitch < -0.25 && hs < 4 ? 4 : 0.9)) {
      let heading = hs > 1.5 ? Math.atan2(vx, vz) : this.yaw;
      if (s.state === 'grind' || s.state === 'wall' || s.state === 'climb') heading = s.facing;
      if (s.state === 'air' && s.vertAir) heading = this.yaw;
      if (s.state === 'air' && hs < 3) heading = this.yaw; // straight up off a spring pad: hold still
      // a critically damped spring on the yaw: it picks up speed into a turn and settles out of it,
      // so a glancing bounce off a wall or a wobble in the heading doesn't jerk the view round
      const w = s.state === 'grind' ? 5 : hs > 6 ? 3.6 : 2.2;
      const err = wrapAngle(heading - this.yaw);
      const h = Math.min(dt, 0.05);
      this.yawV += (w * w * err - 2 * w * this.yawV) * h;
      this.yaw += this.yawV * h;
      // look down a little more when high up, so the street below stays in view
      const high = clamp((s.pos.y - world.groundAt(s.pos.x, s.pos.z, s.pos.y)) / 30, 0, 1);
      // on a facade: level with the climber, looking at the wall going by
      // (in a lift: level, at the view)
      this.pitch = this.lift ? damp(this.pitch, -0.04, 4, dt) : damp(this.pitch, s.state === 'climb' ? 0.08 : 0.2 + high * 0.35, s.state === 'climb' ? 3 : 1.5, dt);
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
    const fx = this.look.x - Math.sin(this.yaw) * cp * dist;
    const fz = this.look.z - Math.cos(this.yaw) * cp * dist;
    const fy = this.look.y + sp * dist + 0.6;
    // how far out the boom can go before it meets something: march out, then narrow it down, so
    // the length changes smoothly as a wall slides in (not in twelfths)
    // indoors there's a ceiling to stay under too, and a lintel over every doorway; and a balcony
    // is a floor to a lens above it and a ceiling to one below (feet would step up onto it)
    const room = world.rooms.length ? world.roomAt(s.pos.x, s.pos.y, s.pos.z, 9) : null;
    const blocked = (t: number) => {
      const x = this.look.x + (fx - this.look.x) * t, y = this.look.y + (fy - this.look.y) * t, z = this.look.z + (fz - this.look.z) * t;
      if (room) return world.groundAt(x, z, y - 1.2) > y - 0.35 || y + 0.25 > world.ceilingAt(x, z, y - 1.2);
      return world.groundAt(x, z, y + 0.3) > y - 0.35;
    };
    let free = 1;
    const steps = 16;
    for (let i = 1; i <= steps; i++) {
      if (!blocked(i / steps)) continue;
      let lo = (i - 1) / steps, hi = i / steps;
      for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (blocked(m)) hi = m; else lo = m; }
      free = Math.max(0.18, lo - 0.4 / Math.max(dist, 1));
      break;
    }
    // pull in briskly, let out gently; but never sit inside a wall waiting for the damping
    if (free < this.frac) { this.frac = damp(this.frac, free, 12, dt); if (blocked(this.frac)) this.frac = free; }
    else this.frac = damp(this.frac, free, 2.2, dt);
    let px = this.look.x + (fx - this.look.x) * this.frac;
    let py = this.look.y + (fy - this.look.y) * this.frac + 0.25 * (1 - this.frac);
    let pz = this.look.z + (fz - this.look.z) * this.frac;
    // (indoors, flat against a wall: what's behind is solid right up to the roof. Closer in, not up.)
    for (let f = this.frac * 0.6; room && world.groundAt(px, pz, py - 1.2) > py + 0.8; f = f > 0.04 ? f * 0.6 : 0) {
      px = this.look.x + (fx - this.look.x) * f; pz = this.look.z + (fz - this.look.z) * f;
      if (f === 0) { px = s.pos.x; pz = s.pos.z; py = this.look.y + 0.5; break; }
    }
    if (!room || world.groundAt(px, pz, py - 1.2) < py + 0.8) py = Math.max(py, world.groundAt(px, pz, room ? py - 1.2 : py) + 0.45);
    // walls squeezed the boom right up against the skater (a narrow slot, a tight corner): widen
    // the lens rather than swinging overhead, and only rise a little, smoothly, where the sky's open
    const boom = Math.hypot(px - s.pos.x, pz - s.pos.z);
    this.squeeze = damp(this.squeeze, clamp((3.2 - boom) / 2.4, 0, 1), boom < 3.2 ? 6 : 2, dt);
    if (this.squeeze > 0.01) {
      const ny = py + this.squeeze * 1.1;
      if (world.groundAt(px, pz, ny + 0.3) < ny - 0.35 && world.groundAt(s.pos.x, s.pos.z, s.pos.y + 4) <= s.pos.y + 0.6) py = ny;
    }
    if (room) py = Math.min(py, world.ceilingAt(px, pz, this.look.y - 1.2) - 0.3);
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
    if (room && world.groundAt(this.pos.x, this.pos.z, this.pos.y - 1.2) > this.pos.y + 0.8) { this.pos.x = px; this.pos.z = pz; } // (no easing through a wall)
    if (room) this.pos.y = Math.min(this.pos.y, world.ceilingAt(this.pos.x, this.pos.z, Math.min(this.look.y, this.pos.y) - 1.2) - 0.2);
    this.lift?.(this.pos);
    this.cam.position.copy(this.pos);

    // (off to one side of a wall to see it painted)
    let gaze = this.look;
    if (this.scene || this.sceneK > 0.001) {
      const S = this.scene;
      if (S) { const k = 1 - Math.exp(-dt * 3.2); this.sEye.lerp(S.eye, k); this.sAt.lerp(S.at, k); }
      this.sceneK = S ? Math.min(1, this.sceneK + dt * 1.9) : Math.max(0, this.sceneK - dt * 2.4);
      const k = this.sceneK * this.sceneK * (3 - 2 * this.sceneK);
      this.cam.position.lerp(this.sEye, k); gaze = _gaze.copy(this.look).lerp(this.sAt, k);
    }

    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * (this.shakeT > 0 ? 1 : 0);
      this.cam.position.x += (Math.random() - 0.5) * a;
      this.cam.position.y += (Math.random() - 0.5) * a;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    this.cam.lookAt(gaze);
    if (tilt > 0) this.cam.rotateX(tilt * (1 - this.sceneK));
    this.punchV = Math.max(0, this.punchV - dt * 4);
    const fov = (62 + this.fovKick * 5 + this.squeeze * 10) * (1 - 0.12 * this.punchV);
    if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov = this.punchV > 0 ? fov : damp(this.cam.fov, fov, 4, dt); this.cam.updateProjectionMatrix(); }
  }

  /** go up or down with whoever's in a lift, without falling behind */
  ride(dy: number) { this.pos.y += dy; this.look.y += dy; }
  /** the lift you're in, if any: it keeps the lens inside with you */
  lift: ((lens: THREE.Vector3) => void) | null = null;

  /** Camera-relative forward/right on the ground plane. */
  basis() {
    const yaw = this.yaw;
    return { fx: Math.sin(yaw), fz: Math.cos(yaw), rx: -Math.cos(yaw), rz: Math.sin(yaw) };
  }
}
