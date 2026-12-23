import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { MagPower } from './magnet';
import type { LadderPower } from './ladder';

// Power-up trade-ins: instead of finding power-ups lying about the square, you earn points by
// tagging (a tag is 1, a piece or a rooftop piece 3; twice or three times that up high) and trade them in at the square's shops
// (src/game/stores.ts: real shops off the map, rooftop stalls and vendor vans, each selling its own
// line). What you trade for is yours in this square from then on (src/game/progress.ts keeps it
// between visits); the pause menu equips and unequips it, and says where each is sold. Turned off (Settings > POWER-UP TRADE-INS, or
// ?trade=0), the square goes back to the scattered MAG and ladder pickups and the glider is always
// there.

export type PowerId = 'glider' | 'radar' | 'ladders' | 'hitch' | 'airdash' | 'superjump' | 'mag' | 'rocket';

export interface PowerDef { id: PowerId; name: string; cost: number; blurb: string; color: string }

/** what each costs, in tagging points; the order they're listed in (115 points for the lot) */
export const POWERS: PowerDef[] = [
  { id: 'glider', name: 'GLIDER', cost: 3, blurb: 'jump again in the air to open a hang glider', color: '#ff2e88' },
  { id: 'radar', name: 'PAINT RADAR', cost: 4, blurb: 'the nearest walls and cans, wherever they are, round the minimap', color: '#c86bff' },
  { id: 'ladders', name: 'LADDERS ×2', cost: 6, blurb: 'a pack of two ladders to put up against walls', color: '#f2b632' },
  { id: 'hitch', name: 'HITCH', cost: 8, blurb: 'trick right behind a moving car to grab on; jump to let go', color: '#ffd400' },
  { id: 'airdash', name: 'AIR DASH', cost: 10, blurb: 'boost in the air for one dash; back when you land', color: '#3dd6ff' },
  { id: 'superjump', name: 'SUPER JUMP', cost: 16, blurb: 'jumps and wall jumps twice as high: 3 charges, 30 s to refill', color: '#7dff5a' },
  { id: 'mag', name: 'MAG SKATES', cost: 28, blurb: '5 s of magnetic wheels that climb walls; recharges over 30 s', color: '#5ff6ff' },
  { id: 'rocket', name: 'ROCKET JUMP', cost: 40, blurb: 'from the ground, 20× as high as a jump; recharges over 30 s', color: '#ff8a3d' },
];
export const POWER_BY_ID = new Map(POWERS.map((p) => [p.id, p]));

/** points for tagging a spot of each kind */
export const TAG_POINTS = { tag: 1, piece: 3, roof: 3 } as const;

export const SUPER_CHARGES = 3;
/** seconds for SUPER JUMP to go from empty to full */
export const SUPER_REFILL = 30;
/** jump height multiple (speed goes with its square root) */
export const SUPER_K = 2;
export const MAG_BURST = 5;
export const MAG_REFILL = 30;
export const ROCKET_K = 20;
export const ROCKET_REFILL = 30;
/** AIR DASH: the horizontal speed it gives at least, and a little lift */
export const DASH_SPEED = 17;
const DASH_LIFT = 3;
/** HITCH: how close behind a car's back bumper you have to be, and where you ride */
const HITCH_REACH = 3.2, HITCH_GAP = 0.75;

const ORANGE = new THREE.Color(0xff8a3d), YELLOW = new THREE.Color(0xffd400), WHITE = new THREE.Color(0xffffff), GREEN = new THREE.Color(0x7dff5a), BLUE = new THREE.Color(0x3dd6ff);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

/** what HITCH needs of a car (the traffic's own records) */
export interface Hitchable {
  /** where it's drawn: the traffic eases this round corners, a little behind the lane position */
  vx: number; vy: number; vz: number; vyaw: number;
  v: number; active: boolean; type: { len: number };
}

export class PowerTrade implements Actor {
  /** points to spend */
  points = 0;
  /** points earned in this square, spent or not */
  earned = 0;
  readonly owned = new Set<PowerId>();
  readonly equipped = new Set<PowerId>();
  /** SUPER JUMP charges (0..3, fractional while refilling) */
  superCharge = SUPER_CHARGES;
  /** MAG and ROCKET charge, 0..1 (1: ready) */
  magCharge = 1;
  rocketCharge = 1;
  /** AIR DASH: unused this time in the air */
  dashReady = true;
  /** the car you're holding on to */
  hitched: Hitchable | null = null;
  private hitchT = 0;
  /** where a power-up is sold nearest you (the shops fill this in), for banners */
  nearestShop: (id: PowerId) => { name: string; d: number } | null = () => null;
  /** the cars HITCH can grab */
  cars: () => Hitchable[] = () => [];
  private el: HTMLElement | null;
  private html = '';
  private bars = document.createElement('div');
  private charges: { id: PowerId; box: HTMLElement; fill: HTMLElement; was: string }[] = [];

  constructor(private mag: MagPower, private ladder: LadderPower, hudRoot: HTMLElement, private announce: (text: string, color: string, sub?: string) => void) {
    mag.fireSecs = MAG_BURST;
    mag.onFire = () => { this.magCharge = 0; };
    this.el = hudRoot.querySelector('.style .spend');
    // the charges, in a row over the boost bar
    this.bars.className = 'charges';
    (hudRoot.querySelector('.meters') ?? hudRoot).prepend(this.bars);
    for (const [id, label] of [['superjump', 'JUMP'], ['mag', 'MAG'], ['rocket', 'ROCKET']] as const) {
      const box = document.createElement('div'), fill = document.createElement('i'), name = document.createElement('span');
      box.className = `charge ${id}`;
      box.style.setProperty('--c', POWER_BY_ID.get(id)!.color);
      name.textContent = label;
      box.append(fill, name);
      this.bars.appendChild(box);
      this.charges.push({ id, box, fill, was: '' });
    }
  }

  dispose() { if (this.el) this.el.innerHTML = ''; this.bars.remove(); }

  on(id: PowerId) { return this.owned.has(id) && this.equipped.has(id); }
  canAfford(p: PowerDef) { return !this.owned.has(p.id) && this.points >= p.cost; }

  /** something earned, traded or switched on or off: time to save */
  onChange: () => void = () => {};

  /** points for a spot just tagged */
  earn(n: number) {
    const before = this.points;
    this.points += n;
    this.earned += n;
    this.onChange();
    // a trade-in just came within reach: say so, and where it's sold (once per crossing)
    if (this.free) return;
    const now = POWERS.filter((p) => !this.owned.has(p.id) && p.cost > before && p.cost <= this.points);
    const top = now[now.length - 1];
    if (top) {
      const at = this.nearestShop(top.id);
      this.announce(`TRADE-IN: ${top.name}`, top.color, at ? `${this.points} PTS · ${at.name} ${Math.round(at.d)} M` : `${this.points} PTS`);
    }
  }

  /** trade points for a power-up (equipped at once); false if it's had or too dear */
  buy(id: PowerId) {
    const p = POWER_BY_ID.get(id)!;
    if (!this.canAfford(p)) return false;
    this.points -= p.cost;
    this.grant(id);
    this.onChange();
    this.announce(p.name, p.color, 'TRADED IN');
    return true;
  }

  /** free skate: everything, from the start, nothing to earn */
  free = false;
  /** what's been traded for in game mode, kept aside meanwhile */
  private aside: Pick<ReturnType<PowerTrade['pack']>, 'owned' | 'equipped' | 'ladders'> | null = null;
  unlockAll() {
    if (!this.free) this.aside = { owned: [...this.owned], equipped: [...this.equipped], ladders: this.ladder.stock ?? 0 };
    this.free = true;
    for (const p of POWERS) this.grant(p.id);
  }

  private grant(id: PowerId) {
    this.owned.add(id);
    this.equipped.add(id);
    if (id === 'ladders') this.ladder.stock = (this.ladder.stock ?? 0) + 2;
    if (id === 'superjump') this.superCharge = SUPER_CHARGES;
    if (id === 'mag') this.magCharge = 1;
    if (id === 'rocket') this.rocketCharge = 1;
  }

  /** everything earned and traded for, to hand to a rebuilt copy of the same square */
  pack() {
    return {
      points: this.points, earned: this.earned, owned: [...this.owned], equipped: [...this.equipped],
      ladders: (this.ladder.stock ?? 0) + this.ladder.placed.length, superCharge: this.superCharge, magCharge: this.magCharge, rocketCharge: this.rocketCharge,
    };
  }
  /** the same to save: in free skate, the points as they stand and what game mode had */
  toSave() { return this.aside ? { ...this.pack(), ...this.aside } : this.pack(); }
  unpack(p: ReturnType<PowerTrade['pack']>) {
    this.points = p.points; this.earned = p.earned;
    this.owned.clear(); this.equipped.clear();
    for (const id of p.owned) if (POWER_BY_ID.has(id)) this.owned.add(id);
    for (const id of p.equipped) if (this.owned.has(id)) this.equipped.add(id);
    if (this.ladder.stock !== null) this.ladder.stock = p.ladders;
    this.superCharge = p.superCharge; this.magCharge = p.magCharge; this.rocketCharge = p.rocketCharge;
  }

  /** equip or unequip one that's had */
  toggle(id: PowerId) {
    if (!this.owned.has(id)) return;
    if (this.equipped.has(id)) this.equipped.delete(id); else this.equipped.add(id);
    this.onChange();
  }

  /** for the pause menu */
  menuValue(p: PowerDef) {
    if (this.owned.has(p.id)) return this.equipped.has(p.id) ? 'ON' : 'OFF';
    return this.points >= p.cost ? `${p.cost} PTS ✓` : `${p.cost - this.points} MORE PTS`;
  }

  update(dt: number, ses: Session) {
    const P = ses.player, f = ses.frame;
    // recharging
    this.superCharge = Math.min(SUPER_CHARGES, this.superCharge + (SUPER_CHARGES / SUPER_REFILL) * dt);
    if (P.mag <= 0) this.magCharge = Math.min(1, this.magCharge + dt / MAG_REFILL);
    this.rocketCharge = Math.min(1, this.rocketCharge + dt / ROCKET_REFILL);

    P.canGlide = this.on('glider');
    if (!P.canGlide && P.gliding) P.gliding = false;
    P.jumpScale = (from) => {
      if (!this.on('superjump') || this.superCharge < 1) return 1;
      this.superCharge -= 1;
      // a green burst from the wheels: this one's a super jump
      ses.particles.burst(tmp.copy(P.pos).setY(P.pos.y + 0.2), from === 'wall' ? 12 : 18, [GREEN, WHITE], 4, 0.5, 4);
      ses.audio?.fx('blipHi', 0.3, 1.3);
      return Math.sqrt(SUPER_K);
    };
    this.mag.held = this.on('mag') && this.magCharge >= 1 && P.mag <= 0;
    this.ladder.equipped = this.on('ladders');

    // ROCKET JUMP
    if (f?.pressed.rocket && this.on('rocket') && ses.canAct() && !ses.lock && !this.hitched) {
      if (this.rocketCharge < 1) { this.announce('ROCKET RECHARGING', '#ff8a3d', `${Math.ceil((1 - this.rocketCharge) * ROCKET_REFILL)}s`); ses.audio?.fx('blipLo', 0.3, 0.8); }
      else if (P.rocket(ses, ROCKET_K)) {
        this.rocketCharge = 0;
        ses.audio?.fx('sfxJet', 0.7, 0.45);
        ses.audio?.fx('whoosh', 0.6, 0.6);
        ses.particles.burst(tmp.copy(P.pos).setY(P.pos.y + 0.2), 70, [ORANGE, YELLOW, WHITE], 10, 1.1, 3);
        ses.puffs.ring(P.pos, 18, 5, 0.9, 0.8);
        ses.camera.punch(0.8);
        this.announce('ROCKET JUMP', '#ff8a3d');
      } else { this.announce('FEET ON THE GROUND', '#ff8a3d'); ses.audio?.fx('blipLo', 0.3, 0.8); }
    }
    // a trail of fire on the way up
    if (P.state === 'air' && P.vel.y > 10 && P.airTricks.includes('ROCKET')) for (let i = 0; i < 3; i++) {
      tmp.set((Math.random() - 0.5) * 1.5, -4 - Math.random() * 4, (Math.random() - 0.5) * 1.5);
      ses.particles.emit(P.pos, tmp, 0.8, Math.random() < 0.5 ? ORANGE : YELLOW, 0.5, 3);
    }

    // AIR DASH: boost pressed in the air, once until you touch down
    if (P.state !== 'air') this.dashReady = true;
    if (f?.pressed.boost && this.on('airdash') && this.dashReady && P.state === 'air' && !P.gliding && ses.canAct()) this.dash(ses);

    this.updateHitch(dt, ses);
    this.drawHud(P.mag);
  }

  private dash(ses: Session) {
    const P = ses.player, it = P.intent;
    this.dashReady = false;
    const m = Math.hypot(it.moveX, it.moveZ), hs = Math.hypot(P.vel.x, P.vel.z);
    // where the stick points, else the way you're going, else the way you face
    const dx = m > 0.2 ? it.moveX / m : hs > 1 ? P.vel.x / hs : Math.sin(P.facing);
    const dz = m > 0.2 ? it.moveZ / m : hs > 1 ? P.vel.z / hs : Math.cos(P.facing);
    const sp = Math.max(hs, DASH_SPEED);
    P.vel.x = dx * sp; P.vel.z = dz * sp;
    P.vel.y = Math.max(P.vel.y, DASH_LIFT);
    P.facing = Math.atan2(dx, dz);
    P.airTricks.push('AIR DASH');
    ses.audio?.fx('whoosh', 0.55, 1.3);
    ses.puffs.ring(P.pos, 8, 2.5, 0.5, 0.4);
    ses.particles.burst(tmp.copy(P.pos).setY(P.pos.y + 0.8), 26, [BLUE, WHITE], 6, 0.5, 4);
    ses.camera.punch(0.35);
  }

  // ---- HITCH -------------------------------------------------------------------

  /** where you ride: just behind the back bumper of the car as drawn */
  private tail(c: Hitchable): [number, number] {
    const d = c.type.len / 2 + HITCH_GAP;
    return [c.vx - Math.sin(c.vyaw) * d, c.vz - Math.cos(c.vyaw) * d];
  }

  /** a moving car whose back bumper you're right behind */
  private carToGrab(ses: Session): Hitchable | null {
    const P = ses.player;
    let best: Hitchable | null = null, bestD = HITCH_REACH;
    for (const c of this.cars()) {
      if (!c.active || c.v < 1 || Math.abs(c.vy - P.pos.y) > 1.3) continue;
      const [tx, tz] = this.tail(c);
      const d = Math.hypot(P.pos.x - tx, P.pos.z - tz);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  /** the car you could grab now (for the HUD's tip), when HITCH is on */
  grabbable(ses: Session) { return this.on('hitch') && !this.hitched && ses.player.grounded && ses.player.state === 'skate' ? this.carToGrab(ses) : null; }

  private updateHitch(dt: number, ses: Session) {
    const P = ses.player, f = ses.frame;
    if (!this.hitched) {
      if (f?.pressed.trick && this.on('hitch') && ses.canAct() && !ses.lock && P.grounded && P.state === 'skate') {
        const c = this.carToGrab(ses);
        if (c) {
          this.hitched = c; this.hitchT = 0;
          ses.audio?.fx('clank', 0.45, 1.4);
          ses.styleEvent('HITCH', 0);
        }
      }
      return;
    }
    const c = this.hitched;
    const [tx, tz] = this.tail(c), ty = ses.world.groundAt(tx, tz, c.vy + 1);
    // the car was recycled to another street, or you've been put somewhere else (BACK TO START, a
    // respawn): nobody gets dragged across the map
    const apart = Math.hypot(P.pos.x - tx, P.pos.z - tz) > 5 || Math.abs(P.pos.y - ty) > 3;
    // a bump in the road takes the wheels off the ground for a moment; a jump is a jump
    const bump = P.state === 'air' && P.vel.y < 3;
    // let go: jumped (the skater's own jump already took you off the ground), knocked, the car's
    // gone, or HITCH taken off
    const off = apart || !(P.state === 'skate' || bump) || !c.active || !this.on('hitch') || (f?.pressed.trick && this.hitchT > 0.3);
    if (off) {
      this.hitched = null;
      if (this.hitchT > 0.8) P.addTrick(ses, 'HITCH', Math.round(this.hitchT * 45));
      return;
    }
    this.hitchT += dt;
    // ride just behind the back bumper, at the car's speed
    const hx = Math.sin(c.vyaw), hz = Math.cos(c.vyaw);
    P.pos.set(tx, ty, tz);
    P.vel.set(hx * c.v, 0, hz * c.v);
    P.facing = c.vyaw;
    // sparks off the wheels when it's going quick
    if (c.v > 6 && Math.random() < dt * 20) { tmp2.set((Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2); ses.particles.emit(P.pos, tmp2, 0.6, YELLOW, 0.25, 3); }
  }

  /** points to spend, beside the style score (what you own is in the pause menu), and the charges */
  private drawHud(magLeft: number) {
    const html = this.free ? '' : `◆ ${this.points} PTS`;
    if (html !== this.html && this.el) { this.html = html; this.el.innerHTML = html; }
    for (const c of this.charges) {
      const on = this.on(c.id);
      // (MAG runs down while it's on, then fills up again)
      const k = c.id === 'superjump' ? this.superCharge / SUPER_CHARGES : c.id === 'rocket' ? this.rocketCharge : magLeft > 0 ? magLeft / MAG_BURST : this.magCharge;
      const ready = c.id === 'superjump' ? this.superCharge >= 1 : k >= 1 || (c.id === 'mag' && magLeft > 0);
      const now = on ? `${ready} ${Math.max(0, Math.min(1, k)).toFixed(2)}` : '';
      if (now === c.was) continue;
      c.was = now;
      c.box.className = `charge ${c.id}${on ? ' show' : ''}${ready ? ' ready' : ''}`;
      c.fill.style.transform = `scaleX(${now.split(' ')[1] ?? 0})`;
    }
  }
}
