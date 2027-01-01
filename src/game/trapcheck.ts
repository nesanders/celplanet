import type * as THREE from 'three';
import { PHYS } from '../config';
import type { Session } from './session';

/**
 * Tiny walled courtyards (a riad's patio, a gap between two blocks) are too small for the city
 * builder's escape-pad search, which samples a 2.5 m grid. So the session also watches the
 * skater: while they're on the ground, a fine flood fill around them checks whether any way out
 * exists (rolling, stepping, jumping up or dropping down). If none does, jump throws them over
 * the lowest wall, and if they just keep pushing around in there it does so on its own.
 */
const N = 96;
const CLIMB = (PHYS.jumpSpeed * PHYS.jumpSpeed) / (2 * PHYS.gravity) - 0.25;

/** straight up past the lowest wall top, then over it to (x, z) */
interface Way { vy: number; top: number; x: number; z: number; /** out of a big yard: only on a jump, never by itself */ big?: boolean; }
type Spot = { x: number; y: number; z: number };
/** a look round, a bit at a time: reading the ground at every point of it at once was a hitch you could feel */
type Search = Generator<undefined, Way | null, void>;

export class TrapCheck {
  private t = 0;
  private at = { x: 1e9, z: 1e9 };
  private way: Way | null = null;
  private search: Search | null = null;
  private stuckT = 0;
  /** a throw under way */
  private go: (Way & { t: number }) | null = null;
  private readonly H = new Float32Array(N * N);
  private readonly seen = new Uint8Array(N * N);
  private readonly q = new Int32Array(N * N);
  /** staying put in a bigger yard than the close look covers: how long, and round where */
  private lingerT = 0;
  private readonly around = { x: 1e9, z: 1e9 };
  /** for tests: how many times it threw the skater out */
  escapes = 0;

  update(dt: number, s: Session) {
    const p = s.player, pos = p.pos;
    if (this.go) this.carry(dt, s);
    const onFoot = p.grounded && p.state === 'skate';
    if (Math.hypot(pos.x - this.at.x, pos.z - this.at.z) > 6) { this.way = null; this.search = null; this.t = 0; this.stuckT = 0; }
    // hopping about in there doesn't count as getting anywhere
    // (aboard something that's going somewhere there's nothing to get out of)
    if (p.carried) { this.way = null; this.search = null; this.stuckT = 0; this.lingerT = 0; return; }
    if (!onFoot) { if (this.way) this.stuckT += dt; return; }
    this.lingerT += dt;
    if (Math.hypot(pos.x - this.around.x, pos.z - this.around.z) > 60) { this.around.x = pos.x; this.around.z = pos.z; this.lingerT = 0; }
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.8;
      if (!this.search) { this.at = { x: pos.x, z: pos.z }; this.search = this.find(s, pos); }
    }
    if (this.search) { const r = this.search.next(); if (r.done) { this.way = r.value; this.search = null; } }
    if (!this.way) { this.stuckT = 0; return; }
    const it = p.intent;
    const pushing = Math.hypot(it.moveX, it.moveZ) > 0.5;
    this.stuckT = pushing ? this.stuckT + dt : Math.max(0, this.stuckT - dt);
    if (!it.jumpPressed && (this.stuckT < 3 || this.way.big)) return;
    // aim from where they are now, not where the last check ran
    if (Math.hypot(pos.x - this.at.x, pos.z - this.at.z) > 1) { this.at = { x: pos.x, z: pos.z }; this.search = null; this.way = this.now(s, pos); this.t = 0.8; }
    const w = this.way;
    if (!w) return;
    // straight up first: moving sideways before clearing the wall just slams into it
    if (p.launch(s, w.vy, 0, 0, 0, true)) {
      s.sfx('pad', pos);
      s.jolt(0.5);
      this.escapes++;
      this.go = { ...w, t: 0 };
      this.way = null; this.stuckT = 0; this.t = 1.5;
    }
  }

  /** once above the wall, carry the skater across so they come down past it */
  private carry(dt: number, s: Session) {
    const p = s.player, pos = p.pos, go = this.go!;
    go.t += dt;
    if (go.t > 0.15 && (p.grounded || p.state !== 'air')) { this.go = null; return; }
    if (go.t > 4) { this.go = null; return; }
    if (pos.y < go.top + 0.3) return;
    const dx = go.x - pos.x, dz = go.z - pos.z, d = Math.hypot(dx, dz);
    if (d < 0.3) return;
    const G = PHYS.gravity, vy = p.vel.y;
    const t = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * G * (pos.y - go.top - 0.3)))) / G; // until back down to the wall top
    const h = Math.min(20, d / Math.max(0.15, t));
    p.vel.x = (dx / d) * h; p.vel.z = (dz / d) * h;
  }

  /** null if there's a way out on foot; otherwise the throw that clears the lowest wall */
  private *find(s: Session, at: THREE.Vector3): Search {
    const pos = { x: at.x, y: at.y, z: at.z }, near = yield* this.look(s, 0.5, pos);
    if (near !== 'open') return near;
    // a big yard, all walled in, looks open from close by: after a while in one place look
    // further out (coarser), and let a jump at the foot of a wall take you over it
    if (this.lingerT < 12) return null;
    yield;
    const far = yield* this.look(s, 1.25, pos);
    return far !== 'open' && far && Math.hypot(far.x - pos.x, far.z - pos.z) < 26 && far.near < 7 ? { ...far, big: true } : null;
  }

  /** the whole look at once, for when they've just jumped */
  private now(s: Session, at: THREE.Vector3): Way | null { const f = this.find(s, at); for (;;) { const r = f.next(); if (r.done) return r.value; } }

  /** 'open' = there's ground all the way to the edge of the window; null = some other way out (water, a pad) */
  private *look(s: Session, C: number, pos: Spot): Generator<undefined, (Way & { near: number }) | 'open' | null, void> {
    const R = (N * C) / 2;
    const w = s.world, ox = pos.x - R, oz = pos.z - R, yRef = pos.y + 3;
    const g = (x: number, z: number) => w.groundAt(x, z, yRef);
    // cheap first: a straight line out that never climbs more than a jump means not trapped
    for (let r = 0; r < 16; r++) {
      const a = (r / 16) * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
      let prev = pos.y, ok = true;
      for (let d = 0.5; d < R; d += 0.5) {
        const y = g(pos.x + sx * d, pos.z + sz * d);
        if (y - prev > CLIMB) { ok = false; break; }
        prev = y;
      }
      if (ok) return 'open';
    }
    // then a flood fill over a 48 m square
    const { H, seen, q } = this;
    for (let j = 0; j < N; j++) {
      if (j % 8 === 0) yield;
      for (let i = 0; i < N; i++) H[j * N + i] = g(ox + (i + 0.5) * C, oz + (j + 0.5) * C);
    }
    yield;
    seen.fill(0);
    const wall = (b: number, h: number) => H[b] - h > PHYS.stepHeight;
    const slit = (b: number) => {
      const i = b % N, j = (b / N) | 0, h = H[b];
      if (i === 0 || j === 0 || i === N - 1 || j === N - 1) return false;
      return (wall(b - 1, h) && wall(b + 1, h)) || (wall(b - N, h) && wall(b + N, h));
    };
    const ci = Math.min(N - 1, Math.max(0, Math.floor((pos.x - ox) / C))), cj = Math.min(N - 1, Math.max(0, Math.floor((pos.z - oz) / C)));
    let qh = 0, qt = 0;
    q[qt++] = cj * N + ci; seen[cj * N + ci] = 1;
    while (qh < qt) {
      const a = q[qh++], ai = a % N, aj = (a / N) | 0;
      if (ai === 0 || aj === 0 || ai === N - 1 || aj === N - 1) return 'open'; // reached open ground
      for (const b of [a + 1, a - 1, a + N, a - N]) {
        if (seen[b] || H[b] - H[a] > CLIMB) continue;
        // too narrow for a body: a slit between two walls is no way out
        if (C < 0.6 && slit(b)) continue;
        if (!isNaN(w.waterAt(ox + ((b % N) + 0.5) * C, oz + (((b / N) | 0) + 0.5) * C))) return null;
        seen[b] = 1; q[qt++] = b;
      }
    }
    // a launch pad in here already gets you out
    for (const pad of s.city.kit.pads) {
      const i = Math.floor((pad.x - ox) / C), j = Math.floor((pad.z - oz) / C);
      if (i >= 0 && j >= 0 && i < N && j < N && seen[j * N + i]) return null;
    }
    yield;
    // trapped: march 32 rays to the first ground outside the pocket, pick the lowest wall to clear
    let best: { yaw: number; d: number; top: number; near: number } | null = null;
    for (let r = 0; r < 32; r++) {
      const yaw = (r / 32) * Math.PI * 2, sx = Math.sin(yaw), sz = Math.cos(yaw);
      let top = pos.y;
      for (let d = 0.5; d < R - 1; d += 0.5) {
        const x = pos.x + sx * d, z = pos.z + sz * d;
        const i = Math.floor((x - ox) / C), j = Math.floor((z - oz) / C);
        const y = w.groundAt(x, z);
        top = Math.max(top, y);
        if (!seen[j * N + i]) {
          // over the wall (taking in whatever stands on top of it): land a little past its far face
          let ld = d, y2 = y;
          while (ld < R - 1 && ld - d < 12 && (y2 = w.groundAt(pos.x + sx * ld, pos.z + sz * ld)) > top - 0.3) { top = Math.max(top, y2); ld += 0.5; }
          const cost = top - pos.y + d * 0.05;
          if (!best || cost < best.top - pos.y + best.d * 0.05) best = { yaw, d: ld + 1.5, top, near: d };
          break;
        }
      }
    }
    if (!best) return null;
    // high enough to clear the wall with room to drift over it
    const vy = Math.sqrt(2 * PHYS.gravity * (best.top - pos.y + 2.5));
    return { vy, top: best.top, x: pos.x + Math.sin(best.yaw) * best.d, z: pos.z + Math.cos(best.yaw) * best.d, near: best.near };
  }
}
