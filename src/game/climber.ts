import * as THREE from 'three';
import { clamp, lerp } from '../core/math';
import { COLORS } from '../config';
import type { CharacterModel } from './character';
import type { Actor, Session } from './session';

// Climbing by hand. A hand that's got hold of the wall stays where it took hold while the rest of you goes
// up past it, and so does a foot; then it lets go and reaches on ahead. Right hand and left foot, left hand
// and right foot. At the top they take hold of the edge, and you push yourself up over it. And when your
// arms have had enough there's a line on the wall to say so, and one hand after the other slips off it.

/** which two go together, and where each is at rest: across (your left's the plus side) and up from the soles, metres */
const LIMBS = [
  { k: 'armL', pair: 0, x: 0.25, y: 1.67 }, { k: 'armR', pair: 1, x: -0.25, y: 1.67 },
  { k: 'legL', pair: 1, x: 0.25, y: 0.42 }, { k: 'legR', pair: 0, x: -0.25, y: 0.42 },
] as const;
/** how far you go from one pull to the next; how far from your middle the wall is; and the reach of a hand over your soles at full stretch */
const PULL = 0.56, WALL = 0.38;
export const STRETCH = 1.95;

const d = new THREE.Vector3(), u = new THREE.Vector3(), f = new THREE.Vector3(), pole = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), goal = new THREE.Vector3();
const M = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), rootQ = new THREE.Quaternion(), e1 = new THREE.Euler();

/** what there is to climb, from where the soles are: how far up its top edge is and how far down its foot; how fast you're going across and up */
export interface Hold { top: number; foot: number; across: number; up: number; /** pushing on up with nothing left in your arms: for how long */ spent: number }

export class Climber {
  private at = LIMBS.map((l) => ({ x: l.x as number, y: l.y as number, z: WALL, fx: 0, fy: 0, fz: WALL }));
  /** which pair's on its way, and how far along */
  private pair = 0; private go = 1; private w = 0;
  private paw = 0;
  /** the last reach that slipped, for whoever wants to make something of it */
  slipped = false;

  /** call once the model's posed. `h` null: not climbing (the hold's let go of softly) */
  update(dt: number, m: CharacterModel, h: Hold | null) {
    this.slipped = false;
    if (!h) { if (this.w > 0) this.w = Math.max(0, this.w - dt * 9); if (!this.w) { this.go = 1; this.paw = 0; } return; }
    const fresh = this.w === 0; this.w = Math.min(1, this.w + dt * 8);
    const sp = Math.hypot(h.across, h.up), dx = sp > 0.05 ? h.across / sp : 0, dy = sp > 0.05 ? h.up / sp : 0;
    if (fresh) LIMBS.forEach((l, i) => { const p = this.at[i]; p.x = l.x; p.y = Math.min(l.y, h.top); p.z = WALL; });
    // what's holding on goes by as you do
    for (const p of this.at) { p.x -= h.across * dt; p.y -= h.up * dt; p.fx -= h.across * dt; p.fy -= h.up * dt; }
    // the next pull: as far as you've gone, or (stopped half way) to wherever there's something to hold
    if (this.go >= 1 && (sp > 0.25 || this.at.some((p, i) => Math.hypot(p.x - LIMBS[i].x, p.y - Math.min(LIMBS[i].y, h.top)) > PULL * 0.8))) {
      this.go = 0; this.pair = 1 - this.pair;
      this.at.forEach((p, i) => { if (LIMBS[i].pair === this.pair) { p.fx = p.x; p.fy = p.y; p.fz = p.z; } });
    }
    if (this.go < 1) {
      this.go = Math.min(1, this.go + Math.max(sp / PULL, 2.4) * dt);
      // (off quickly, and on with a slap)
      const k = this.go < 0.5 ? 2 * this.go * this.go : 1 - 2 * (1 - this.go) * (1 - this.go), off = Math.sin(this.go * Math.PI);
      this.at.forEach((p, i) => {
        const l = LIMBS[i]; if (l.pair !== this.pair) return;
        const arm = i < 2, tx = l.x + dx * PULL * 0.5;
        let ty = l.y + dy * PULL * 0.5, tz = WALL;
        // the edge: a hand over it, a foot up on it
        if (ty > h.top - 0.06) { ty = h.top + (arm ? 0.03 : 0.16); tz = WALL + (arm ? 0.1 : 0.14); }
        if (!arm) ty = Math.max(ty, h.foot + 0.17);
        p.x = lerp(p.fx, tx, k); p.y = lerp(p.fy, ty, k) + (tz > WALL ? off * 0.14 : 0); p.z = lerp(p.fz, tz, k) - off * (arm ? 0.13 : 0.1);
      });
    }
    // nothing left: one hand up, a moment, and off it comes; then the other
    let high = 0;
    if (h.spent > 0) {
      const was = this.paw; this.paw += dt * 1.7;
      const t = this.paw % 1, i = Math.floor(this.paw) % 2, l = LIMBS[i], p = this.at[i], r = t < 0.28 ? t / 0.28 : t < 0.5 ? 1 : Math.max(0, 1 - ((t - 0.5) / 0.16) ** 2);
      high = (i ? -1 : 1) * r; p.x = l.x * (1 - 0.35 * r); p.y = l.y + (STRETCH - l.y - 0.02) * r; p.z = WALL - (t < 0.28 ? Math.sin((t / 0.28) * Math.PI) * 0.1 : 0);
      if (was % 1 < 0.5 && t >= 0.5) this.slipped = true;
    } else this.paw = 0;

    // ---- the body: hung a little off the wall, hitched up by whichever arm's pulling
    const j = m, pull = Math.sin(this.go * Math.PI), side = this.pair ? -1 : 1, over = clamp(1 - h.top / 1.15, 0, 1), shake = h.spent > 0 ? Math.sin(h.spent * 46) * 0.012 : 0, w = this.w;
    const turn = (o: THREE.Object3D, x: number, y: number, z: number) => { q.setFromEuler(e1.set(x, y, z)); o.quaternion.slerp(q, w); };
    j.body.position.x = lerp(j.body.position.x, -side * 0.035 * pull + shake, w); j.body.position.z = lerp(j.body.position.z, -0.06 + over * 0.1, w); j.body.position.y += w * (-0.03 + 0.05 * pull - (h.spent > 0 ? 0.05 : 0));
    turn(j.body, 0.02, side * 0.1 * pull, -side * 0.05 * pull + shake);
    turn(j.torso, 0.06 + over * 0.55, side * 0.14 * pull + high * 0.1, side * 0.09 * pull + high * 0.13);
    // (up at where you're going, or down; and, done for, a look up and a shake of the head)
    const no = h.spent > 0.5 ? Math.sin(h.spent * 9) * 0.3 * (Math.sin(h.spent * 1.9) > 0 ? 1 : 0) : 0;
    turn(j.head, h.spent > 0 ? (no ? -0.05 : -0.5) : over > 0.3 ? -0.2 : h.up < -0.3 ? 0.35 : -0.42, clamp(-h.across * 0.2, -0.5, 0.5) * -1 + no, 0);

    // ---- and the limbs to their holds
    m.root.updateMatrixWorld(true); m.root.getWorldQuaternion(rootQ);
    for (let i = 0; i < 4; i++) {
      const arm = i < 2, s = i % 2 ? -1 : 1, p = this.at[i];
      const [A, B, E] = arm ? (i ? [m.armR, m.foreR, m.handR] : [m.armL, m.foreL, m.handL]) : i % 2 ? [m.legR, m.shinR, m.footR] : [m.legL, m.shinL, m.footL];
      // (the wrist's a hand's breadth short of it, and the ankle a boot's)
      goal.set(p.x, p.y - (arm ? 0.07 : 0), p.z - (arm ? 0.06 : 0.2)); m.root.localToWorld(goal);
      const over1 = this.reach(A, B, E, goal, pole.set(s * (arm ? 0.75 : 0.85), arm ? -1 : 0.35, arm ? -0.55 : 0.75), arm ? -1 : 1, w);
      if (over1 <= 0) continue;
      // palm flat with the fingers up, the toe of the boot in
      A.parent!.getWorldQuaternion(q2).multiply(A.quaternion).multiply(B.quaternion).invert().multiply(rootQ).multiply(q.setFromEuler(e1.set(arm ? (p.z > WALL + 0.05 ? -1.6 : -2.75) : p.z > WALL + 0.05 ? 0 : -0.4, arm ? 0 : s * 0.3, arm ? -s * 0.15 : 0)));
      E.quaternion.slerp(q2, w * over1);
    }
  }

  /** two bones to a place, the joint between them out towards `to`; gives back how much of it there was the reach for */
  private reach(A: THREE.Object3D, B: THREE.Object3D, E: THREE.Object3D, at: THREE.Vector3, to: THREE.Vector3, bend: 1 | -1, w: number): number {
    const U = -B.position.y, F = -E.position.y;
    d.copy(at); A.parent!.worldToLocal(d).sub(A.position);
    const far = d.length(), ok = clamp((U + F + 0.3 - far) / 0.22, 0, 1); if (ok <= 0 || far < 1e-3) return 0;
    const L = clamp(far, Math.abs(U - F) + 0.06, (U + F) * 0.995); d.multiplyScalar(1 / far);
    to.addScaledVector(d, -to.dot(d)).normalize();
    const c = clamp((U * U + L * L - F * F) / (2 * U * L), -1, 1), s = Math.sqrt(1 - c * c);
    u.copy(d).multiplyScalar(c).addScaledVector(to, s);
    f.copy(d).multiplyScalar(L).addScaledVector(u, -U).multiplyScalar(1 / F);
    const fu = clamp(f.dot(u), -1, 1);
    Y.copy(u).negate(); Z.copy(f).addScaledVector(u, -fu).normalize().multiplyScalar(-bend); X.crossVectors(Y, Z);
    q.setFromRotationMatrix(M.makeBasis(X, Y, Z)); A.quaternion.slerp(q, w * ok);
    q.setFromEuler(e1.set(bend * Math.acos(fu), 0, 0)); B.quaternion.slerp(q, w * ok);
    return ok;
  }
}

/** the line on the wall: as high as your arms will take you from where you last stood */
export class ReachLine implements Actor {
  readonly mesh: THREE.Mesh;
  private show = 0;
  private near = { value: 0 };
  constructor() {
    const c = document.createElement('canvas'); c.width = 640; c.height = 104;
    const g = c.getContext('2d')!;
    // (white, for the paint to be picked as it's drawn; ink round it. The word's at both ends, clear of your
    // head, and tall, the way it's done on a road: it's nearly always looked up at from underneath)
    const dash = (x: number, w: number, k: number) => { g.beginPath(); g.moveTo(x + 5 - k, 66 + k); g.lineTo(x + 9 - k, 42 - k); g.lineTo(x + w + 4 + k, 38 - k); g.lineTo(x + w + k, 62 + k); g.closePath(); g.fill(); };
    const all = (k: number) => { for (const x of [8, 180, 228, 276, 324, 372, 420, 594]) dash(x, 32, k); };
    g.fillStyle = '#000'; all(5); g.fillStyle = '#fff'; all(0);
    g.font = "italic 900 52px 'Bangers', 'Arial Black', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const x of [112, 524]) { g.save(); g.translate(x, 54); g.scale(1, 1.7); g.strokeStyle = '#000'; g.lineWidth = 9; g.strokeText('MAX', 0, 0); g.fillStyle = '#fff'; g.fillText('MAX', 0, 0); g.restore(); }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
    const mat = new THREE.ShaderMaterial({
      uniforms: { t: { value: t }, near: this.near, ink: { value: new THREE.Color(COLORS.ink) } }, transparent: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D t; uniform float near; uniform vec3 ink; varying vec2 v;
        void main() { vec4 c = texture2D(t, v); if (c.a < 0.5) discard; gl_FragColor = vec4(mix(ink, near > 0.5 ? vec3(1.0, 0.08, 0.12) : vec3(1.0, 0.75, 0.0), step(0.5, c.r)), 1.0);
        #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.81), mat); this.mesh.visible = false; this.mesh.name = 'reach line'; this.mesh.userData.disposables = [t];
  }
  update(dt: number, s: Session) {
    const p = s.player, m = this.mesh, l = p.limit;
    this.show = l ? Math.min(1, this.show + dt * 6) : 0;
    m.visible = this.show > 0; if (!l) return;
    const w = l.wall, along = clamp(w.along(p.pos), Math.min(1.2, w.len / 2), Math.max(w.len / 2, w.len - 1.2)), left = l.y - p.pos.y;
    m.position.set(w.ax + w.dx * along + w.nx * 0.13, l.y + STRETCH, w.az + w.dz * along + w.nz * 0.13); m.rotation.y = Math.atan2(w.nx, w.nz);
    // it turns red on the last stretch; and jumps when you come up against it
    const bump = p.armsSpent > 0 ? 1 + 0.16 * Math.exp(-(p.armsSpent % 0.59) * 9) : 1;
    m.scale.set(this.show * bump, this.show * bump, 1); this.near.value = left < 4 ? 1 : 0;
  }
}
