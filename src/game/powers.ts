import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { MagPower } from './magnet';
import type { LadderPower } from './ladder';

// Power-up trade-ins: instead of finding power-ups lying about the square, you earn points by
// tagging (a tag is 1, a piece or a rooftop piece 3) and trade them in from the pause menu. What you
// trade for lasts as long as you stay in this square, and can be unequipped and equipped again.
// Turned off (Settings > POWER-UP TRADE-INS, or ?trade=0), the square goes back to the scattered
// MAG and ladder pickups and the glider is always there.

export type PowerId = 'glider' | 'ladders' | 'superjump' | 'mag' | 'rocket';

export interface PowerDef { id: PowerId; name: string; cost: number; blurb: string; color: string }

/** what each costs, in tagging points; the order they're listed in */
export const POWERS: PowerDef[] = [
  { id: 'glider', name: 'GLIDER', cost: 3, blurb: 'jump again in the air to open a hang glider', color: '#ff2e88' },
  { id: 'ladders', name: 'LADDERS ×2', cost: 6, blurb: 'a pack of two ladders to put up against walls', color: '#f2b632' },
  { id: 'superjump', name: 'SUPER JUMP', cost: 12, blurb: 'jumps and wall jumps twice as high: 3 charges, 30 s to refill', color: '#7dff5a' },
  { id: 'mag', name: 'MAG SKATES', cost: 20, blurb: '5 s of magnetic wheels that climb walls; recharges over 30 s', color: '#5ff6ff' },
  { id: 'rocket', name: 'ROCKET JUMP', cost: 30, blurb: 'from the ground, 20× as high as a jump; recharges over 30 s', color: '#ff8a3d' },
];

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

const ORANGE = new THREE.Color(0xff8a3d), YELLOW = new THREE.Color(0xffd400), WHITE = new THREE.Color(0xffffff), GREEN = new THREE.Color(0x7dff5a);
const tmp = new THREE.Vector3();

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
  /** key labels for the HUD */
  rocketKey = 'C';
  private el: HTMLElement;
  private html = '';

  constructor(private mag: MagPower, private ladder: LadderPower, hudRoot: HTMLElement, private announce: (text: string, color: string, sub?: string) => void) {
    mag.fireSecs = MAG_BURST;
    mag.onFire = () => { this.magCharge = 0; };
    this.el = document.createElement('div');
    this.el.className = 'powerbox';
    hudRoot.appendChild(this.el);
  }

  dispose() { this.el.remove(); }

  on(id: PowerId) { return this.owned.has(id) && this.equipped.has(id); }
  canAfford(p: PowerDef) { return !this.owned.has(p.id) && this.points >= p.cost; }
  /** the cheapest one not yet traded for */
  get next() { return POWERS.find((p) => !this.owned.has(p.id)) ?? null; }

  /** points for a spot just tagged */
  earn(n: number) {
    const before = this.points;
    this.points += n;
    this.earned += n;
    // a trade-in just came within reach: say so (once per crossing)
    const now = POWERS.filter((p) => !this.owned.has(p.id) && p.cost > before && p.cost <= this.points);
    const top = now[now.length - 1];
    if (top) this.announce(`TRADE-IN: ${top.name}`, top.color, `${this.points} PTS · PAUSE MENU`);
  }

  /** trade points for a power-up (equipped at once); false if it's had or too dear */
  buy(id: PowerId) {
    const p = POWERS.find((x) => x.id === id)!;
    if (!this.canAfford(p)) return false;
    this.points -= p.cost;
    this.owned.add(id);
    this.equipped.add(id);
    if (id === 'ladders') this.ladder.stock = (this.ladder.stock ?? 0) + 2;
    if (id === 'superjump') this.superCharge = SUPER_CHARGES;
    if (id === 'mag') this.magCharge = 1;
    if (id === 'rocket') this.rocketCharge = 1;
    this.announce(p.name, p.color, 'TRADED IN');
    return true;
  }

  /** equip or unequip one that's had */
  toggle(id: PowerId) {
    if (!this.owned.has(id)) return;
    if (this.equipped.has(id)) this.equipped.delete(id); else this.equipped.add(id);
  }

  /** the pause menu: buy it if it isn't had, otherwise equip or unequip it */
  choose(id: PowerId): string | null {
    const p = POWERS.find((x) => x.id === id)!;
    if (this.owned.has(id)) { this.toggle(id); return null; }
    if (this.buy(id)) return null;
    return `${p.cost - this.points} MORE PTS`;
  }

  /** for the pause menu */
  menuValue(p: PowerDef) {
    if (this.owned.has(p.id)) return this.equipped.has(p.id) ? 'ON' : 'OFF';
    return this.points >= p.cost ? `TRADE ${p.cost}` : `${p.cost - this.points} MORE PTS`;
  }

  update(dt: number, ses: Session) {
    const P = ses.player;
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
    const f = ses.frame;
    if (f?.pressed.rocket && this.on('rocket') && ses.canAct()) {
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
    const rising = P.state === 'air' && P.vel.y > 10 && P.airTricks.includes('ROCKET');
    if (rising) for (let i = 0; i < 3; i++) {
      tmp.set((Math.random() - 0.5) * 1.5, -4 - Math.random() * 4, (Math.random() - 0.5) * 1.5);
      ses.particles.emit(P.pos, tmp, 0.8, Math.random() < 0.5 ? ORANGE : YELLOW, 0.5, 3);
    }
    this.drawHud(P.mag);
  }

  private drawHud(magLeft: number) {
    const bar = (k: number, col: string) => `<b><i style="width:${Math.round(Math.max(0, Math.min(1, k)) * 100)}%;background:${col}"></i></b>`;
    const rows: string[] = [`<div class="pts">◆ ${this.points} PTS${this.next ? `<small>NEXT: ${this.next.name} ${this.next.cost}</small>` : ''}</div>`];
    for (const p of POWERS) {
      if (!this.owned.has(p.id)) continue;
      const off = !this.equipped.has(p.id);
      let right = '';
      if (off) right = '<em>OFF</em>';
      else if (p.id === 'ladders') right = `<em>${this.ladder.stock ?? 0} LEFT</em>`;
      else if (p.id === 'superjump') right = Array.from({ length: SUPER_CHARGES }, (_, i) => `<u class="${this.superCharge >= i + 1 ? 'full' : ''}" style="--c:${p.color}"></u>`).join('');
      else if (p.id === 'mag') right = magLeft > 0 ? '<em>ON</em>' : bar(this.magCharge, p.color);
      else if (p.id === 'rocket') right = this.rocketCharge >= 1 ? `<em>${this.rocketKey}</em>` : bar(this.rocketCharge, p.color);
      rows.push(`<div class="pw${off ? ' off' : ''}" style="--c:${p.color}"><span>${p.name.replace(' ×2', '')}</span>${right}</div>`);
    }
    const html = rows.join('');
    if (html !== this.html) { this.html = html; this.el.innerHTML = html; }
  }
}
