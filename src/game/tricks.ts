// Air tricks: a catalogue of rotations + body poses, per-character styles, and context-aware
// selection. Pressing TRICK in the air picks one: what's possible depends on how much air time is
// left (flips need a big air), the situation (vert, boosting, off a rail, carrying the ball), the
// skater's repertoire, and what they did recently (repeats are rare).

export type AirPose =
  | 'mute' | 'indy' | 'tail' | 'superman' | 'japan' | 'stalefish' | 'rocket' | 'christ' | 'spread'
  | 'daffy' | 'toetouch' | 'kick' | 'heelclick' | 'tuck' | 'layout' | 'ballRound' | 'ballHigh';

/** body rotation: revolutions about the spin (y), flip (x, + = front) and roll (z) axes */
export interface Rot { spin: number; flip: number; roll: number }

export interface TrickDef {
  id: string; name: string; pose: AirPose; rot: Rot;
  /** seconds of air the trick needs (the rotation is paced to fit what's left) */
  minAir: number;
  points: number;
  ball: 'forbid' | 'any' | 'need';
  /** situational weights */
  tags: ('vert' | 'big' | 'hop' | 'boost' | 'rail' | 'grab' | 'flip' | 'spin' | 'flair')[];
}

const R = (spin = 0, flip = 0, roll = 0): Rot => ({ spin, flip, roll });

export const TRICKS: TrickDef[] = [
  // spins (chainable: pressing again while one is finishing adds another 360)
  { id: 'spin', name: '360', pose: 'mute', rot: R(1), minAir: 0.45, points: 90, ball: 'any', tags: ['spin', 'rail'] },
  // grabs and styles: no rotation, quick
  { id: 'mute', name: 'MUTE GRAB', pose: 'mute', rot: R(), minAir: 0.3, points: 60, ball: 'forbid', tags: ['grab', 'hop', 'vert'] },
  { id: 'indy', name: 'INDY', pose: 'indy', rot: R(), minAir: 0.3, points: 60, ball: 'forbid', tags: ['grab', 'hop', 'vert'] },
  { id: 'tail', name: 'TAIL GRAB', pose: 'tail', rot: R(), minAir: 0.35, points: 70, ball: 'forbid', tags: ['grab', 'vert'] },
  { id: 'japan', name: 'JAPAN AIR', pose: 'japan', rot: R(), minAir: 0.4, points: 90, ball: 'forbid', tags: ['grab', 'vert', 'big'] },
  { id: 'stalefish', name: 'STALEFISH', pose: 'stalefish', rot: R(), minAir: 0.4, points: 80, ball: 'forbid', tags: ['grab', 'vert'] },
  { id: 'rocket', name: 'ROCKET AIR', pose: 'rocket', rot: R(), minAir: 0.4, points: 80, ball: 'forbid', tags: ['grab', 'boost', 'big'] },
  { id: 'superman', name: 'SUPERMAN', pose: 'superman', rot: R(), minAir: 0.5, points: 90, ball: 'forbid', tags: ['boost', 'big', 'flair'] },
  { id: 'christ', name: 'CHRIST AIR', pose: 'christ', rot: R(), minAir: 0.45, points: 80, ball: 'forbid', tags: ['big', 'flair', 'vert'] },
  { id: 'spread', name: 'SPREAD EAGLE', pose: 'spread', rot: R(), minAir: 0.4, points: 70, ball: 'forbid', tags: ['big', 'flair'] },
  { id: 'daffy', name: 'DAFFY', pose: 'daffy', rot: R(), minAir: 0.3, points: 60, ball: 'any', tags: ['hop', 'flair'] },
  { id: 'toetouch', name: 'TOE TOUCH', pose: 'toetouch', rot: R(), minAir: 0.35, points: 70, ball: 'forbid', tags: ['hop', 'flair'] },
  { id: 'kick', name: 'LIU KANG', pose: 'kick', rot: R(), minAir: 0.3, points: 70, ball: 'any', tags: ['hop', 'flair'] },
  { id: 'heelclick', name: 'HEEL CLICK', pose: 'heelclick', rot: R(), minAir: 0.25, points: 50, ball: 'any', tags: ['hop'] },
  // inverts and off-axis rotations: big air only
  { id: 'backflip', name: 'BACKFLIP', pose: 'tuck', rot: R(0, -1), minAir: 0.75, points: 220, ball: 'forbid', tags: ['flip', 'big', 'vert'] },
  { id: 'frontflip', name: 'FRONTFLIP', pose: 'tuck', rot: R(0, 1), minAir: 0.75, points: 220, ball: 'forbid', tags: ['flip', 'big'] },
  { id: 'layout', name: 'LAYOUT FLIP', pose: 'layout', rot: R(0, -1), minAir: 0.9, points: 260, ball: 'forbid', tags: ['flip', 'big', 'flair'] },
  { id: 'cork', name: 'CORK 540', pose: 'mute', rot: R(1.5, -0.5), minAir: 0.85, points: 260, ball: 'forbid', tags: ['flip', 'spin', 'big'] },
  { id: 'misty', name: 'MISTY FLIP', pose: 'japan', rot: R(1, 1), minAir: 0.95, points: 300, ball: 'forbid', tags: ['flip', 'spin', 'big', 'vert'] },
  { id: 'barrel', name: 'BARREL ROLL', pose: 'superman', rot: R(0, 0, 1), minAir: 0.7, points: 200, ball: 'forbid', tags: ['flip', 'big', 'boost'] },
  { id: 'airflare', name: 'AIRFLARE', pose: 'spread', rot: R(0, 0, 1), minAir: 0.75, points: 230, ball: 'forbid', tags: ['flip', 'big', 'flair'] },
  // with the ball
  { id: 'aroundworld', name: 'AROUND THE WORLD', pose: 'ballRound', rot: R(), minAir: 0.5, points: 120, ball: 'need', tags: ['flair'] },
  { id: 'skyhook', name: 'SKY HOOK', pose: 'ballHigh', rot: R(0.5), minAir: 0.45, points: 100, ball: 'need', tags: ['big'] },
];
export const trickById = (id: string) => TRICKS.find((t) => t.id === id)!;

/** How a skater does tricks: repertoire weights, signature, and how they move. */
export interface TrickStyle {
  /** multiplier per trick id (missing = 1) */
  weights: Record<string, number>;
  signature: string;
  /** default grab on plain airs */
  grab: AirPose;
  /** mirrors poses and spin direction (goofy-footed) */
  mirror: boolean;
  /** 0 stiff .. 1 loose: arm and leg flourish amplitude */
  flair: number;
  /** tuck depth multiplier (bruisers tuck tight) */
  tight: number;
  /** rotation speed multiplier */
  rotSpeed: number;
}

export const DEFAULT_STYLE: TrickStyle = { weights: {}, signature: 'spin', grab: 'mute', mirror: false, flair: 0.5, tight: 1, rotSpeed: 1 };

/** crew repertoires (multipliers) */
export const CREW_TRICKS: Record<string, { weights: Record<string, number>; grab: AirPose }> = {
  raiders: { grab: 'indy', weights: { spin: 1.6, airflare: 2.5, heelclick: 2, kick: 1.5, toetouch: 1.4, backflip: 0.7, frontflip: 0.6, rocket: 0.6 } },
  koi: { grab: 'rocket', weights: { cork: 2.5, rocket: 2.2, superman: 2, barrel: 1.6, spin: 1.3, misty: 1.4, christ: 0.5, daffy: 0.6 } },
  foxes: { grab: 'japan', weights: { backflip: 2.4, frontflip: 2, kick: 2.4, daffy: 2, misty: 1.6, layout: 1.4, rocket: 0.5, superman: 0.6 } },
  shutters: { grab: 'stalefish', weights: { stalefish: 2.4, tail: 2.2, indy: 2, japan: 1.6, mute: 1.6, backflip: 0.5, frontflip: 0.4, airflare: 0.4, cork: 0.6 } },
  kites: { grab: 'christ', weights: { christ: 2.6, spread: 2.4, superman: 2, layout: 2, barrel: 1.8, heelclick: 0.5, stalefish: 0.6 } },
  glory: { grab: 'mute', weights: { japan: 2.2, toetouch: 2, mute: 1.8, spin: 1.6, rocket: 1.3, airflare: 0.5, kick: 0.7 } },
};

export interface AirContext {
  /** predicted seconds until landing */
  airLeft: number;
  vert: boolean; boosting: boolean; offRail: boolean; hasBall: boolean;
  /** this air's tricks so far */
  already: string[];
}

/** Pick a trick for this press. `recent` is the skater's last few trick ids (oldest first). */
export function chooseTrick(style: TrickStyle, c: AirContext, recent: string[], rnd = Math.random): TrickDef | null {
  const cands: [TrickDef, number][] = [];
  for (const t of TRICKS) {
    if (t.minAir > c.airLeft) continue;
    if (t.ball === 'need' && !c.hasBall) continue;
    if (t.ball === 'forbid' && c.hasBall) continue;
    if (c.already.includes(t.id) && t.id !== 'spin') continue;
    // only one rotation trick per air (spins chain on their own)
    if (c.already.some((id) => { const d = trickById(id); return d.rot.flip || d.rot.roll; }) && (t.rot.flip || t.rot.roll)) continue;
    let w = style.weights[t.id] ?? 1;
    if (t.id === style.signature) w *= 3;
    const tag = (k: TrickDef['tags'][number]) => t.tags.includes(k);
    if (c.vert) w *= tag('vert') ? 2.2 : tag('hop') ? 0.4 : 1;
    if (c.boosting) w *= tag('boost') ? 2.5 : 1;
    if (c.offRail) w *= tag('rail') || tag('spin') ? 2.5 : 0.8;
    if (c.airLeft > 1.0) w *= tag('big') || tag('flip') ? 1.8 : tag('hop') ? 0.5 : 1;
    else if (c.airLeft < 0.6) w *= tag('hop') ? 2 : 0.6;
    // variety: what you just did is much less likely, the one before a bit less
    const ri = recent.lastIndexOf(t.id);
    if (ri >= 0) w *= ri === recent.length - 1 ? 0.08 : ri === recent.length - 2 ? 0.3 : 0.6;
    if (w > 0) cands.push([t, w]);
  }
  if (!cands.length) return null;
  let r = rnd() * cands.reduce((s, [, w]) => s + w, 0);
  for (const [t, w] of cands) { if ((r -= w) <= 0) return t; }
  return cands[cands.length - 1][0];
}
