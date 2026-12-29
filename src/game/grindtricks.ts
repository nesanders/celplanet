import type { GrindStyle } from './anim';

// Tricks on a rail. TRICK while grinding hops you into the next way of standing on it; pulling back
// takes you low, or upside down; pushing to a side spins you right round and back onto the rail.
// Each counts once a grind (a spin, three times), and more for every one before it.

export interface GrindTrick { id: GrindStyle; name: string; pts: number }
const STAND: GrindTrick[] = [
  { id: 'frontside', name: 'FRONTSIDE', pts: 25 }, { id: 'soul', name: 'SOUL', pts: 30 }, { id: 'royale', name: 'ROYALE', pts: 30 }, { id: 'makio', name: 'MAKIO', pts: 40 }, { id: 'unity', name: 'UNITY', pts: 35 }, { id: 'fishbrain', name: 'FISHBRAIN', pts: 40 },
];
const LOW: GrindTrick[] = [{ id: 'coffin', name: 'COFFIN SLIDE', pts: 45 }, { id: 'superman', name: 'SUPERMAN', pts: 50 }, { id: 'handstand', name: 'HANDSTAND', pts: 65 }];
export const GRIND_TRICKS = [...STAND, ...LOW];
/** how soon after one the next can start (s), and how many spins in a grind are worth anything */
const GAP = 0.26, SPINS = 3;

export class GrindTricks {
  private stand = Math.floor(Math.random() * STAND.length);
  private low = 0;
  private did = new Set<string>();
  private spins = 0; private wait = 0; private n = 0;

  /** onto a rail: how you land on it */
  start(): GrindStyle {
    this.did.clear(); this.spins = this.n = 0; this.wait = GAP;
    this.stand = (this.stand + 1) % 3;
    this.did.add(STAND[this.stand].id);
    return STAND[this.stand].id;
  }
  tick(dt: number) { this.wait -= dt; }

  /** TRICK pressed, with the stick `ahead` (-1 pulling back) and `side`ways: what to do, and what it's worth (0: seen it) */
  press(ahead: number, side: number): { style?: GrindStyle; spin: number; name: string; pts: number } | null {
    if (this.wait > 0) return null;
    this.wait = GAP;
    const more = 1 + 0.25 * Math.min(4, this.n);
    if (Math.abs(side) > 0.6 && Math.abs(side) > Math.abs(ahead)) {
      this.wait = 0.42;
      const pts = this.spins++ < SPINS ? Math.round(45 * more) : 0; if (pts) this.n++;
      return { spin: Math.sign(side), name: 'RAIL 360', pts };
    }
    const g = ahead < -0.5 ? LOW[this.low++ % LOW.length] : STAND[(this.stand = (this.stand + 1) % STAND.length)], fresh = !this.did.has(g.id);
    this.did.add(g.id); const pts = fresh ? Math.round(g.pts * more) : 0; if (fresh) this.n++;
    return { style: g.id, spin: 0, name: g.name, pts };
  }
}
