import type { Dance } from './anim';

// Tricks with the wheels on the ground. TRICK while rolling goes round three kinds, a different one
// of each every time: a leg in the air, turned round and skating backwards, a dance on the roll.
// Standing still it's a dance, and the next press is the next one. Each lasts a little while, or as
// long as the button's held; and like a grind it keeps a combo going from one jump to the next.

export type GroundPose = 'onefoot' | 'spiral' | 'duck' | 'star' | 'backwards' | 'moonwalk' | 'backleg' | Dance;
type Kind = 'lift' | 'back' | 'dance';
export interface GroundTrick { id: GroundPose; name: string; kind: Kind; pts: number }

const LIFTS: GroundTrick[] = [
  { id: 'onefoot', name: 'ONE FOOT', kind: 'lift', pts: 25 }, { id: 'spiral', name: 'SPIRAL', kind: 'lift', pts: 35 },
  { id: 'duck', name: 'SHOOT THE DUCK', kind: 'lift', pts: 40 }, { id: 'star', name: 'STAR KICK', kind: 'lift', pts: 30 },
];
const BACKS: GroundTrick[] = [
  { id: 'backwards', name: 'BACKWARDS', kind: 'back', pts: 30 }, { id: 'moonwalk', name: 'MOONWALK', kind: 'back', pts: 35 }, { id: 'backleg', name: 'BACKWARDS ONE FOOT', kind: 'back', pts: 40 },
];
const DANCES: GroundTrick[] = ([
  ['toprock', 'TOP ROCK'], ['runningman', 'RUNNING MAN'], ['wave', 'ARM WAVE'], ['twostep', 'TWO-STEP'], ['hops', 'BUNNY HOP'], ['cheer', 'PUNCH THE SKY'], ['robot', 'ROBOT'],
] as [Dance, string][]).map(([id, name]) => ({ id, name, kind: 'dance', pts: 25 }));
export const GROUND_TRICKS = [...LIFTS, ...BACKS, ...DANCES];

/** how long each goes on by itself (s) */
const LASTS: Record<Kind, number> = { lift: 2.6, back: 5, dance: 4.5 };
/** held this long it counts; the points stop coming after a while; doing the same again this soon is worth nothing (nor is dancing on the spot: that's for the love of it) */
const COUNTS = 0.4, PAYS = 5, STALE = 20, PER_SEC = 15;
/** slower than this you're standing about */
const ROLLING = 2;

export interface GroundState { rolling: number; held: boolean; time: number; /** something else has started: brakes, boost, a jump, a car */ off: boolean }

export class GroundTricks {
  on: GroundTrick | null = null;
  /** how long it's been going, and which side leads (they take turns) */
  t = 0;
  side: 1 | -1 = 1;
  private turn = 0;
  private at: Record<Kind, number> = { lift: 0, back: 0, dance: 0 };
  private done = new Map<string, number>();
  private pays = false;

  /** TRICK pressed: the next one */
  press(speed: number, own: Dance[]) {
    const kind: Kind = speed < ROLLING ? 'dance' : (['lift', 'back', 'dance'] as const)[this.turn++ % 3];
    // (this skater's own dances come first)
    const mine = (g: GroundTrick) => { const k = own.indexOf(g.id as Dance); return k < 0 ? 99 : k; };
    const list = kind === 'lift' ? LIFTS : kind === 'back' ? BACKS : DANCES.slice().sort((a, b) => mine(a) - mine(b));
    this.on = list[this.at[kind]++ % list.length];
    this.t = 0; this.side = -this.side as 1 | -1;
  }

  stop() { this.on = null; }

  /** one frame of it: `score` is given its name and worth the moment it counts, `keep` the points while it lasts */
  update(dt: number, s: GroundState, score: (name: string, pts: number) => void, keep: (pts: number) => void) {
    const g = this.on;
    if (!g) return;
    const was = this.t;
    this.t += dt;
    // standing still a dance goes on till you skate off; the rest need some speed
    const over = s.rolling < 0.8 ? g.kind !== 'dance' : this.t > LASTS[g.kind] && !s.held;
    if (s.off || over) { this.stop(); return; }
    if (was < COUNTS && this.t >= COUNTS) {
      this.pays = s.rolling >= ROLLING && s.time - (this.done.get(g.id) ?? -99) > STALE;
      if (this.pays) this.done.set(g.id, s.time);
      score(g.name, this.pays ? g.pts : 0);
    } else if (this.t >= COUNTS && this.t < PAYS && this.pays) keep(PER_SEC * dt);
  }
}
