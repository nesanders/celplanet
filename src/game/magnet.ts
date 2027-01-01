import { stepped } from '../render/style';
import * as THREE from 'three';
import type { Say } from '../ui/voice';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import { mulberry32 } from '../core/math';
import { ringCentroid, pointInRing } from '../geo/geom';
import { openGround } from '../world/props';
import { toon } from '../render/toon';

// MAG traction: a power-up hidden a few places in every square mile (on a roof only a spring pad
// reaches, out along a high wire, tucked into a courtyard far from any street). Pick it up and it
// waits in your pocket; fire it and for half a minute the wheels grip like magnets: steep roofs,
// pyramids and hillsides skate like flat ground, and a wall you skate into is a road straight up.

export const MAG_SECS = 30;
/** how long a picked-up magnet takes to come back */
const RESPAWN = 120;
const G = 18;

const CYAN = new THREE.Color(0x5ff6ff), WHITE = new THREE.Color(0xffffff), VIOLET = new THREE.Color(0xb48cff);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

type Where = 'roof' | 'wire' | 'hidden';
interface Pickup { pos: THREE.Vector3; obj: THREE.Group; beam: THREE.Mesh; away: number; where: Where }

function radialTexture(inner: string, outer: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [a, b, c] of [[0, 0.3, inner], [0.3, 0.62, outer], [0.66, 1, 'rgba(0,0,0,0)']] as const) { gr.addColorStop(a, c); gr.addColorStop(b, c); }
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** opaque at the bottom, gone at the top (a cylinder's v runs bottom to top) */
function fadeTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 64, 0, 0);
  stepped(gr, 'rgba(255,255,255,0.6)', 'rgba(255,255,255,0)', 4);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

export class MagPower implements Actor {
  readonly group = new THREE.Group();
  pickups: Pickup[] = [];
  /** a charge in the pocket, waiting to be fired */
  held = false;
  /** the key (or button) that fires it, for the HUD */
  keyLabel = 'E';
  /** how long a charge runs (power-up trade-ins: short bursts that recharge) */
  fireSecs = MAG_SECS;
  /** told when a charge is fired */
  onFire: () => void = () => {};
  private time = 0;
  private wasOn = false;
  private lastSec = 0;
  // the effect on the skater: a glowing hover disc under the wheels and arcs of current up the legs
  private aura = new THREE.Group();
  private disc: THREE.Mesh;
  private ringMesh: THREE.Mesh;
  private bolts: THREE.LineSegments;
  private shock: THREE.Mesh;
  private shockT = -1;
  private wheels: { mat: THREE.MeshToonMaterial; col: THREE.Color; k: number }[] = [];
  private el: HTMLElement;
  private bar: HTMLElement;
  private label: HTMLElement;

  /** `scatter`: hide pickups about the square (off when power-ups are traded for instead) */
  constructor(private city: City, seed: number, hudRoot: HTMLElement, private announce: Say, scatter = true) {
    if (scatter) this.place(seed);
    const magnet = toon(0xff3b4a, { bands: 3});
    const tips = toon(0xe8eef8, { bands: 3});
    // (plain alpha blending: additive glows over a bright sky blow out into odd colours)
    const glowMat = new THREE.MeshBasicMaterial({ map: radialTexture('rgba(220,255,255,0.75)', 'rgba(90,230,255,0.3)'), transparent: true, depthWrite: false });
    const beamMat = new THREE.MeshBasicMaterial({ map: fadeTexture(), color: 0xbffcff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
    const shoe = new THREE.TorusGeometry(0.42, 0.14, 8, 20, Math.PI).rotateZ(Math.PI);
    const tip = new THREE.CylinderGeometry(0.15, 0.15, 0.26, 10);
    for (const p of this.pickups) {
      const o = new THREE.Group();
      o.add(new THREE.Mesh(shoe, magnet));
      for (const sx of [-1, 1]) o.add(new THREE.Mesh(tip, tips).translateX(sx * 0.42).translateY(-0.12));
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), glowMat);
      halo.userData.halo = true;
      o.add(halo);
      o.position.copy(p.pos);
      // a faint shimmer above it, seen from up close only: it's meant to be found, not pointed at
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 12, 10, 1, true).translate(0, 6, 0), beamMat);
      beam.position.copy(p.pos);
      p.obj = o; p.beam = beam;
      this.group.add(o, beam);
    }

    // the aura rides on the skater's root, so on a wall it lies flat against the wall
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(0.85, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: radialTexture('rgba(160,255,255,1)', 'rgba(40,180,255,0.55)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.disc.position.y = 0.04;
    this.ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 40, 1, 0, Math.PI * 1.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xbffcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.ringMesh.position.y = 0.06;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 5 * 2 * 3), 3));
    this.bolts = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: 0xc8ffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.bolts.frustumCulled = false;
    this.aura.add(this.disc, this.ringMesh, this.bolts);
    this.aura.visible = false;
    // the shockwave when it fires
    this.shock = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7ff8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.shock.visible = false;
    this.group.add(this.shock);

    this.el = document.createElement('div');
    this.el.className = 'magslot';
    this.el.innerHTML = '<div class="mlabel"></div><div class="mbar"><i></i></div>';
    this.label = this.el.querySelector('.mlabel')!;
    this.bar = this.el.querySelector('.mbar i')!;
    hudRoot.appendChild(this.el);
  }

  dispose() { this.el.remove(); this.aura.removeFromParent(); }

  // ---- where they hide ---------------------------------------------------------

  private place(seed: number) {
    const { world, buildings, kit, roads, spawn } = this.city;
    const r = mulberry32(seed ^ 0x3a6e7);
    const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const out: { pos: THREE.Vector3; where: Where }[] = [];
    const ok = (p: THREE.Vector3) => Math.abs(p.x) < world.half - 8 && Math.abs(p.z) < world.half - 8
      && Math.hypot(p.x - spawn.x, p.z - spawn.z) > 90 && out.every((o) => o.pos.distanceTo(p) > 170);
    const add = (p: THREE.Vector3, where: Where) => { if (!ok(p)) return false; out.push({ pos: p, where }); return true; };

    // on a flat roof that only a spring pad throws you high enough to reach
    const roof = () => {
      for (const pad of shuffle(kit.pads.slice())) {
        const reach = pad.y + (pad.vy * pad.vy) / (2 * G);
        for (const info of buildings.infos) {
          if (info.pitched || info.top < pad.y + 7 || info.top > reach - 0.5 || info.b.area < 60 || info.b.minHeight > 1) continue;
          if (Math.abs(info.cx - pad.x) > 40 || Math.abs(info.cz - pad.z) > 40) continue;
          const [cx, cz] = ringCentroid(info.b.outer);
          if (!pointInRing(cx, cz, info.b.outer) || Math.abs(world.groundAt(cx, cz) - info.top) > 0.3) continue;
          if (add(new THREE.Vector3(cx, info.top + 1.1, cz), 'roof')) return true;
        }
      }
      return false;
    };
    // out along a wire strung high over the street: grind it to get there
    const wire = () => {
      for (const rail of shuffle(world.allRails.filter((x) => x.kind === 'wire' && x.len > 14))) {
        // a third of the way along (paint cans hang at the middle)
        const m = rail.a.clone().lerp(rail.b, r() < 0.5 ? 0.3 : 0.7);
        if (m.y - world.terrainAt(m.x, m.z) < 6) continue;
        if (add(m.add(tmp.set(0, 0.75, 0)), 'wire')) return true;
      }
      return false;
    };
    // in a courtyard or the back of a park, as far from any street as the square allows
    const hidden = () => {
      let best: THREE.Vector3 | null = null, bestD = 18;
      for (let i = 0; i < 500; i++) {
        const x = (r() - 0.5) * (world.half * 2 - 30), z = (r() - 0.5) * (world.half * 2 - 30);
        if (!openGround(world, x, z, 1.5)) continue;
        const d = roads.clearance(x, z);
        const p = new THREE.Vector3(x, world.terrainAt(x, z) + 1.1, z);
        if (d > bestD && ok(p)) { bestD = d; best = p; }
      }
      return !!best && add(best, 'hidden');
    };
    roof(); wire(); hidden();
    // a square without pads or wires still gets its share
    for (const f of [hidden, roof, wire, hidden]) if (out.length < 3) f();
    this.pickups = out.map((o) => ({ ...o, away: 0, obj: null!, beam: null! }));
  }

  // ---- every frame -------------------------------------------------------------

  update(dt: number, ses: Session) {
    this.time += dt;
    const P = ses.player, f = ses.frame;
    if (!this.aura.parent) P.model.root.add(this.aura);
    if (!this.wheels.length) this.findWheels(ses);

    for (const p of this.pickups) {
      if (p.away > 0) {
        p.away -= dt;
        p.obj.visible = p.beam.visible = false;
        continue;
      }
      const d = Math.hypot(P.pos.x - p.pos.x, P.pos.z - p.pos.z);
      p.obj.visible = d < 260;
      p.beam.visible = d < 70;
      if (!p.obj.visible) continue;
      p.obj.position.y = p.pos.y + Math.sin(this.time * 2 + p.pos.x) * 0.15;
      p.obj.rotation.y = this.time * 1.8;
      // the halo faces the camera
      for (const c of p.obj.children) if (c.userData.halo) c.quaternion.copy(p.obj.quaternion).invert().multiply(ses.camera.cam.quaternion);
      // it crackles when you're close
      if (d < 22 && Math.random() < dt * 2.5) ses.audio?.fx('tick', 0.12, 2.4 + Math.random());
      if (this.held || P.mag > 0) continue;
      const dy = P.pos.y + 0.9 - p.pos.y;
      if (d < 1.8 && Math.abs(dy) < 1.8) {
        p.away = RESPAWN;
        this.held = true;
        this.announce('MAG TRACTION', '#5ff6ff', this.keyLabel);
        ses.audio?.fx('ding', 0.5, 1.5);
        ses.audio?.fx('blipHi', 0.4, 0.8);
        ses.particles.burst(p.pos, 30, [CYAN, WHITE, VIOLET], 6, 0.9, 4);
      }
    }

    if (f?.pressed.power && this.held && P.mag <= 0 && ses.canAct() && !ses.lock && P.state !== 'stun') this.fire(ses);
    this.updateAura(dt, ses);
    this.updateHud(P.mag);
  }

  private fire(ses: Session) {
    const P = ses.player;
    this.held = false;
    P.ignite(ses, this.fireSecs);
    this.lastSec = this.fireSecs;
    this.onFire();
    ses.audio?.fx('sfxJet', 0.6, 0.55);
    ses.audio?.fx('blipHi', 0.45, 0.5);
    ses.audio?.fx('ding', 0.35, 2);
    ses.particles.burst(tmp.copy(P.pos).add(tmp2.set(0, 0.8, 0)), 60, [CYAN, WHITE, VIOLET], 9, 0.9, 3);
    ses.puffs.ring(P.pos, 14, 4, 0.7, 0.6);
    ses.camera.punch(0.6);
    this.shock.position.copy(P.pos).y += 0.1;
    this.shockT = 0;
  }

  /** the skater's wheels (their own glowing meshes on the feet), to light up while it runs */
  private findWheels(ses: Session) {
    const m = ses.player.model;
    for (const foot of [m.footL, m.footR]) foot.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
      if (mat && (o as THREE.Mesh).isMesh && mat.emissive && mat.emissive.getHex() !== 0 && !this.wheels.some((w) => w.mat === mat)) {
        this.wheels.push({ mat, col: mat.emissive.clone(), k: mat.emissiveIntensity });
      }
    });
  }

  private updateAura(dt: number, ses: Session) {
    const P = ses.player, on = P.mag > 0;
    // running out: the glow stutters for the last few seconds
    const ending = on && P.mag < Math.min(4, this.fireSecs * 0.4);
    const flick = ending ? (Math.sin(this.time * (14 + (4 - P.mag) * 6)) > -0.2 ? 1 : 0.25) : 1;
    this.aura.visible = on;
    if (on) {
      const pulse = 0.75 + Math.sin(this.time * 9) * 0.15;
      (this.disc.material as THREE.MeshBasicMaterial).opacity = pulse * flick;
      this.disc.scale.setScalar(1 + Math.sin(this.time * 5) * 0.06);
      this.ringMesh.rotation.y = this.time * 6;
      (this.ringMesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * flick;
      // arcs of current from the disc up the legs, redrawn every frame
      const a = this.bolts.geometry.getAttribute('position') as THREE.BufferAttribute;
      let k = 0;
      for (let b = 0; b < 4; b++) {
        const show = Math.random() < 0.7 * flick;
        let x = (Math.random() - 0.5) * 1.2, y = 0.05, z = (Math.random() - 0.5) * 1.2;
        const tx = (Math.random() - 0.5) * 0.3, ty = 0.4 + Math.random() * 0.9, tz = (Math.random() - 0.5) * 0.3;
        for (let s = 1; s <= 5; s++) {
          const t = s / 5;
          const nx = x + (tx - x) / (6 - s) + (Math.random() - 0.5) * 0.18 * (1 - t);
          const ny = y + (ty - y) / (6 - s);
          const nz = z + (tz - z) / (6 - s) + (Math.random() - 0.5) * 0.18 * (1 - t);
          a.setXYZ(k++, show ? x : 0, show ? y : -50, show ? z : 0);
          a.setXYZ(k++, show ? nx : 0, show ? ny : -50, show ? nz : 0);
          x = nx; y = ny; z = nz;
        }
      }
      a.needsUpdate = true;
      // sparks off the wheels as you go (more when climbing)
      const hs = P.vel.length();
      const rate = P.state === 'climb' ? 40 : hs > 2 ? 18 : 4;
      for (let i = 0; i < 4; i++) if (Math.random() < rate * dt / 4) {
        tmp.set((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2);
        ses.particles.emit(P.pos, tmp, 1.2, Math.random() < 0.5 ? CYAN : WHITE, 0.35, 3);
      }
      // a tick each second as it counts down at the end
      const sec = Math.ceil(P.mag);
      if (ending && sec !== this.lastSec) ses.audio?.fx('blipHi', 0.25, 1.6);
      this.lastSec = sec;
    }
    for (const w of this.wheels) {
      if (on) { w.mat.emissive.copy(CYAN); w.mat.emissiveIntensity = 1.6 * flick; } else { w.mat.emissive.copy(w.col); w.mat.emissiveIntensity = w.k; }
    }
    if (this.wasOn && !on) {
      ses.audio?.fx('whoosh', 0.4, 0.5);
      ses.particles.burst(tmp.copy(P.pos).add(tmp2.set(0, 0.5, 0)), 16, [CYAN, VIOLET], 3, 0.6, 6);
    }
    this.wasOn = on;
    // the shockwave
    if (this.shockT >= 0) {
      this.shockT += dt;
      const t = this.shockT / 0.6;
      this.shock.visible = t < 1;
      this.shock.scale.setScalar(1 + t * 10);
      (this.shock.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      if (t >= 1) this.shockT = -1;
    }
  }

  /** a readout of its own (not needed where there's a charge bar for it: powers.ts) */
  meter = true;
  private hudWas = '';
  private updateHud(mag: number) {
    const on = mag > 0, now = `${this.meter && (on || this.held)} ${on ? mag.toFixed(1) : ''} ${this.held} ${this.keyLabel}`;
    if (now === this.hudWas) return;
    this.hudWas = now;
    this.el.classList.toggle('show', this.meter && (on || this.held));
    this.el.classList.toggle('on', on);
    this.el.classList.toggle('ready', this.held && !on);
    this.el.classList.toggle('ending', on && mag < Math.min(4, this.fireSecs * 0.4));
    this.label.textContent = on ? `MAG ${Math.ceil(mag)}s` : `MAG READY · ${this.keyLabel}`;
    this.bar.style.width = `${on ? (mag / this.fireSecs) * 100 : 100}%`;
  }
}
