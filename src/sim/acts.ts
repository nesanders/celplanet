import type { Role } from './gatherings';
import { GRIP, type Held } from './handheld';

// What people indoors are up to. Everyone has a few things they do, by what they're there for and
// what sort of room it is: one at a time, for some seconds each, each person in an order of their own.
// This only says where the joints ought to be; the crowd eases them there, so one thing runs into the next.

/** joints to be, as the crowd has them: 0 is the right-hand side of each pair as you face them. arms: shoulder (- forward and up), elbow (- bent), out from the side */
export interface Pose {
  sh: number[]; el: number[]; ab: number[]; th: number[]; kn: number[]; la: number[]; kt: number[];
  arms: boolean[]; legs: boolean; walk: boolean; lean: number; twist: number; sway: number; hx: number; hy: number;
  pitch: number; roll: number; spin: number; lift: number; hipH: number; kind: number; run: boolean;
  /** how quickly they get there */
  rate: number;
  /** what's in each hand (something that takes both is in the first), how far what's held out is tipped (+ nose up) */
  held: (Held | '')[]; tilt: number;
  /** how high what was in the pan is, and how far down the lane the ball's got (less than nothing: neither) */
  toss: number; lane: number;
}
export interface Scene {
  /** what sort of room, what they carry, and which of the ways of doing the part is theirs */
  look: string; carry: string; v: number;
  /** the scene's clock, their own offset on it, how big they are, the beat of the music */
  T: number; act: number; size: number; beat: number;
  /** something's just happened worth a cheer: seconds left */
  buzz: number;
}

const TAU = Math.PI * 2;
const hash = (a: number, b: number) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
const ease = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
/** 0..1..0 over [a, b], with `r` seconds up and down */
const span = (u: number, a: number, b: number, r = 0.35) => Math.min(ease((u - a) / r), ease((b - u) / r));
/** goes jerkily from one place to another, `n` times a second */
const jerk = (t: number, n: number, s: number) => { const k = Math.floor(t * n), f = ease((t * n - k) * 2.5); return (hash(s, k) * (1 - f) + hash(s, k + 1) * f) * 2 - 1; };

let R: Pose, LOOK = '', CARRY = 'none';
const hold = (i: number, k: Held | '') => { R.held[i] = k; };
const arm = (i: number, sh: number, el: number, ab: number) => { R.arms[i] = true; R.sh[i] = sh; R.el[i] = el; R.ab[i] = ab; };
const both = (sh: number, el: number, ab: number) => { arm(0, sh, el, ab); arm(1, sh, el, ab); };
const legs = (a: number, b: number, c: number, d: number) => { R.legs = true; R.th[0] = a; R.kn[0] = b; R.th[1] = c; R.kn[1] = d; };
const clap = (t: number) => both(-1.0, -1.3, -0.5 + Math.abs(Math.sin(t * 8)) * 0.36);

/** something everybody might do, sat or stood */
type Doing = (u: number, t: number, s: number) => void;
const side = (s: number) => (s > 0.5 ? 1 : -1);
const D: Record<string, Doing> = {
  // --- company
  talk: (u, t, s) => { const g = side(s); R.hy = g * 0.7; R.twist = g * 0.16; R.hx = Math.sin(t * 2.7) * 0.07; arm(0, -0.75 - jerk(t, 1.6, s) * 0.3, -1.3 + jerk(t, 1.9, s + 3) * 0.4, 0.22); arm(1, -0.6 + jerk(t, 1.2, s + 5) * 0.2, -1.35 + jerk(t, 1.5, s + 8) * 0.3, 0.2); },
  listen: (u, t, s) => { const g = side(s); R.hy = g * 0.75; R.twist = g * 0.1; R.hx = 0.05 + Math.max(0, Math.sin(t * 5)) * (Math.sin(t * 0.9) > 0.3 ? 0.14 : 0); },
  laugh: (u, t, s) => { const k = span(u, 0.2, 3.4, 0.5), h = Math.sin(t * 17) * k; R.lean = -0.2 * k + h * 0.02; R.hx = -0.32 * k + h * 0.05; R.hy = side(s) * 0.35; both(-0.5 - 0.1 * k, -1.35 - 0.3 * k + h * 0.05, -0.12); },
  whisper: (u, t, s) => { const g = side(s); R.sway = 0.14 * g; R.hy = g * 0.8; R.hx = 0.12; arm(s > 0.5 ? 0 : 1, -1.25, -2.05, 0.05); },
  clap: (u, t) => { clap(t); R.hx = -0.05; },
  cheer: (u, t, s) => { both(-2.6 + Math.sin(t * 9 + s * 6) * 0.22, -0.25, 0.35); R.hx = -0.15; R.lift = Math.max(0, Math.sin(t * 9 + s * 6)) * 0.05; },
  // --- by themselves
  look: (u, t, s) => { R.hy = Math.sin(t * 0.7 + s * 6) * 0.8; R.hx = -0.05; },
  think: (u, t, s) => { arm(0, -0.95, -2.25, -0.12); arm(1, -0.55, -1.5, -0.35); R.hx = 0.12; R.hy = Math.sin(t * 0.4 + s) * 0.25; R.sway = 0.04; },
  phone: (u, t) => { if (CARRY !== 'phone') hold(1, 'mobile'); arm(1, -0.5, -1.9, 0.02); arm(0, -0.62, -1.75 + Math.max(0, Math.sin(t * 7)) * (Math.sin(t * 1.3) > -0.2 ? 0.12 : 0), -0.18); R.hx = 0.46; },
  watch: (u, t) => { const k = span(u, 0.2, 2.2); arm(1, -0.9 * k, -1.75 * k, -0.3 * k); R.hx = 0.45 * k; R.hy = 0.2 * k - (1 - k) * Math.sin(t * 0.8) * 0.7; },
  fold: (u, t, s) => { both(-0.3, -1.72, -0.35); R.hy = Math.sin(t * 0.45 + s * 5) * 0.5; R.sway = 0.05 * side(s); },
  stretch: (u, t) => { const k = span(u, 0.3, 3, 0.7); both(-0.4 - 2.5 * k, -1.2 + 0.95 * k, 0.15 + 0.12 * k); R.lean = -0.2 * k; R.hx = -0.35 * k; },
  yawn: (u, t) => { const k = span(u, 0.3, 2.4, 0.6); arm(0, -0.5 - 0.85 * k, -1.2 - 1.05 * k, 0.1); R.hx = -0.3 * k; R.lean = -0.08 * k; },
  hips: (u, t, s) => { both(0.32, -1.35, 0.72); R.hy = Math.sin(t * 0.5 + s * 4) * 0.6; },
  point: (u, t, s) => { const k = span(u, 0.2, 2.6); arm(0, -0.2 - 1.45 * k, -0.7 + 0.6 * k, 0.15); R.hy = -0.15 * side(s); R.hx = -0.12 * k; R.twist = 0.12 * k; },
  up: (u, t, s) => { R.hx = -0.42; R.hy = Math.sin(t * 0.5 + s * 5) * 0.45; R.lean = -0.06; },
  photo: (u, t) => { const k = span(u, 0.2, 4.6, 0.5); hold(0, 'snap'); both(-0.3 - 0.95 * k, -0.9 - 0.65 * k, 0.1 - 0.28 * k); R.hx = -0.06 * k; R.lean = -0.08 * k; },
  tap: (u, t) => { R.hx = 0.12; R.hy = Math.sin(t * 0.6) * 0.5; both(0.2, -0.35, 0.12); legs(0, 0.03, -0.12 - Math.max(0, Math.sin(t * 9)) * 0.1, 0.12); },
  sigh: (u, t) => { const k = span(u, 0.1, 1.2, 0.5), d = span(u, 1.2, 3.4, 0.6); R.lift = 0.012 * k; R.lean = -0.06 * k + 0.12 * d; R.hx = -0.15 * k + 0.35 * d; both(0.05, -0.15, 0.08 + 0.08 * k); },
  shift: (u, t, s) => { R.sway = Math.sin(t * 0.9 + s * 6) * 0.09; R.hy = Math.sin(t * 0.37 + s * 3) * 0.5; },
  nod: (u, t, s) => { R.hx = Math.max(0, Math.sin(t * 4.5)) * 0.16; arm(0, -0.9, -2.15, -0.1); arm(1, -0.5, -1.5, -0.35); },
  hand: (u, t) => { const k = span(u, 0.2, 3.2); arm(0, -0.1 - 2.75 * k, -0.35 * (1 - k) - 0.12, 0.12); R.hx = -0.08; },
  // --- at a table
  rest: (u, t, s) => { both(-0.55, -0.85, 0.06); R.hy = Math.sin(t * 0.35 + s * 6) * 0.6; },
  eat: (u, t, s) => { // down to the plate, up, and a chew
    hold(0, LOOK !== 'food' ? 'bun' : (t * 0.42 + s) % 1 < 0.27 ? 'forkful' : 'fork');
    const c = (t * 0.42 + s) % 1, k = c < 0.5 ? span(c, 0.08, 0.44, 0.14) : 0, dig = c > 0.8 ? Math.sin(c * 90) * 0.05 : 0;
    arm(0, -0.82 - 0.22 * k + dig, -0.78 - 1.42 * k, 0.05 - 0.12 * k); arm(1, -0.75, -0.95, 0.1); R.lean = 0.16 + 0.05 * k; R.hx = 0.3 - 0.22 * k + (c > 0.44 && c < 0.8 ? Math.sin(t * 13) * 0.025 : 0); R.hy = c > 0.45 && c < 0.8 ? side(s) * 0.3 : 0;
  },
  snack: (u, t, s) => { hold(1, 'tub'); const c = (t * 0.55 + s) % 1, k = span(c, 0.1, 0.5, 0.16); arm(1, -0.62, -1.3, -0.1); arm(0, -0.62 - 0.35 * k, -1.35 - 0.95 * k, -0.08); R.hx = 0.02 + Math.sin(t * 12) * 0.015; },
  sip: (u, t) => { if (CARRY !== 'cup') hold(0, 'glass'); const k = span(u, 0.8, 2.6, 0.5); arm(0, -0.62 - 0.48 * k, -1.25 - 0.98 * k, 0.1); arm(1, -0.6, -1.0, 0.12); R.hx = -0.24 * k; R.hy = (1 - k) * Math.sin(t * 0.5) * 0.4; },
  read: (u, t, s) => { // along the lines, and over the page
    const line = (t * 0.55) % 1, k = span((t + s * 7) % 7, 0, 0.9, 0.3); arm(1, -0.72, -1.3, -0.24); arm(0, -0.72 - 0.2 * k, -1.3 + 0.1 * k, -0.24 - Math.cos(((t + s * 7) % 7) * 3.5) * 0.35 * k); hold(0, LOOK === 'library' || s > 0.6 ? 'book' : 'paper'); R.lean = 0.14; R.hx = 0.46; R.hy = (line - 0.5) * 0.24;
  },
  write: (u, t, s) => { hold(0, 'pen'); if (LOOK === 'depot' || LOOK === 'warehouse') hold(1, 'board'); const line = (t * 0.22 + s) % 1; arm(0, -0.92 + Math.sin(t * 13) * 0.025, -0.9 + Math.sin(t * 17) * 0.05, -0.18 + line * 0.3); arm(1, -0.85, -1.05, -0.05); R.lean = 0.28; R.hx = 0.48; R.hy = (line - 0.5) * -0.2; },
  type: (u, t, s) => { const go = Math.sin(t * 0.9 + s * 6) > -0.6 ? 1 : 0; arm(0, -0.85, -0.85 + Math.sin(t * 15) * 0.05 * go, -0.05 + jerk(t, 3, s) * 0.05); arm(1, -0.85, -0.85 + Math.sin(t * 13 + 2) * 0.05 * go, -0.05 + jerk(t, 3, s + 4) * 0.05); R.lean = 0.12; R.hx = go ? 0.2 : 0.05; R.hy = go * jerk(t, 0.5, s) * 0.15; },
  back: (u, t, s) => { both(-0.3, -1.7, -0.32); R.lean = -0.16; R.hy = Math.sin(t * 0.3 + s * 5) * 0.4; R.hx = 0.05; },
  fore: (u, t, s) => { both(-0.75, -1.15, -0.12); R.lean = 0.42; R.hx = -0.28; R.hy = Math.sin(t * 0.8 + s * 4) * 0.35; },
};

/** each person's round of doings: which it is now, and how far in. Common ones are listed twice */
function doing(list: readonly string[], c: Scene, len = 5) {
  const own = hash(c.act, 1), L = len * (0.8 + own * 0.6), t = c.T + own * 97, k = Math.floor(t / L);
  let i = Math.floor(hash(c.act, k + 3) * list.length); if (list[i] === list[Math.floor(hash(c.act, k + 2) * list.length)]) i = (i + 1) % list.length;
  D[list[i]](t - k * L, c.T + own * 40, hash(c.act, k + 11));
}

const EAT = ['eat', 'eat', 'eat', 'talk', 'listen', 'laugh', 'rest'], WAIT = ['phone', 'phone', 'talk', 'listen', 'rest', 'look', 'back', 'yawn', 'stretch', 'read'], MATCH = ['fore', 'fore', 'clap', 'talk', 'listen', 'back', 'rest', 'point'];
const SEATED: Record<string, readonly string[]> = {
  food: EAT, depot: EAT, warehouse: EAT, market: EAT, mall: [...EAT, 'phone'], theatre: ['snack', 'snack', 'back', 'rest', 'rest', 'whisper', 'fore'], library: ['read', 'read', 'read', 'write', 'write', 'think', 'stretch', 'look'],
  court: MATCH, skate: MATCH, bowl: MATCH, bowling: [...MATCH, 'snack', 'laugh'], servers: ['type', 'type', 'type', 'think', 'read', 'stretch', 'talk'], club: ['talk', 'laugh', 'listen', 'back', 'rest', 'sip'], garden: ['read', 'back', 'up', 'talk', 'listen', 'rest'],
};
const STOOD: Record<string, readonly string[]> = {
  court: ['clap', 'point', 'hips', 'talk'], skate: ['clap', 'point', 'fold', 'talk', 'laugh', 'listen'], bowl: ['clap', 'point', 'fold', 'talk', 'laugh', 'listen'], bowling: ['clap', 'talk', 'laugh', 'hips', 'listen'], club: ['talk', 'laugh', 'listen', 'shift', 'point'],
};
const CHAT = ['talk', 'talk', 'listen', 'listen', 'laugh', 'point', 'shift', 'fold'], QUEUE = ['phone', 'watch', 'tap', 'fold', 'sigh', 'shift', 'talk', 'look'], GAZE = ['up', 'up', 'think', 'point', 'photo', 'shift', 'look'], TOUR = ['up', 'nod', 'whisper', 'fold', 'hand', 'photo', 'look'];

/** which hands are full of something the crowd holds in its own way */
const FULL: Record<string, readonly number[]> = { bags: [0, 1], parcel: [0, 1], camera: [0, 1], case: [0], cane: [0], cup: [0], phone: [1] };
function hands(c: Scene) { const f = FULL[c.carry]; if (!f) return; for (const i of f) { R.arms[i] = false; R.held[i] = ''; } const k = R.held[0]; if (k && (GRIP[k] === 'two' || GRIP[k] === 'body')) R.held[0] = ''; }

/** what gets handed over, by where it is */
const GIVE: Record<string, Held> = { food: 'plate', theatre: 'tub', bowling: 'shoes', games: 'prize', market: 'fruit', mall: 'gift', club: 'glass' };
/** what they do behind a counter: something fetched and handed over, a wipe down, a word */
function serve(c: Scene) {
  const own = hash(c.act, 2), L = 6 + own * 2, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k);
  if (c.look === 'depot') { // sorting: from this side to that
    const q = (t * 0.42) % 1, a = ease(q / 0.2) - ease((q - 0.45) / 0.2), g = q > 0.28 && q < 0.92 ? -1 : 1, down = Math.max(span(q, 0.02, 0.26, 0.1), span(q, 0.5, 0.74, 0.1));
    R.twist = g * 0.75; R.lean = 0.12 + 0.42 * down; R.hx = 0.3; both(-0.75 - 0.35 * down, -1.05 + 0.6 * down, -0.12); if (a < 0) R.lean = 0; if (q > 0.13 && q < 0.63) hold(0, 'carton'); return;
  }
  if (w < 0.38) { // under the counter for it, and across with it
    const down = span(u, 0.3, 1.9, 0.5), out = span(u, 2.3, 4.6, 0.5); R.lean = 0.12 + 0.55 * down + 0.16 * out; R.hx = 0.3 * down + 0.06; R.twist = 0.3 * down;
    if (u > 1.1 && u < 4.2) hold(0, GIVE[LOOK] ?? 'ticket');
    arm(0, -0.65 - 0.2 * down - 0.65 * out, -1.2 + 0.85 * down + 0.85 * out, 0.08); arm(1, -0.6 - 0.35 * down, -1.2 + 0.6 * down, 0.1); if (u > 4.6) D.nod(u, t, own);
  } else if (w < 0.62) { hold(0, 'cloth'); arm(0, -0.95, -0.75, 0.1 + Math.sin(t * 5.5) * 0.3); arm(1, -0.75, -1.0, 0.1); R.lean = 0.28; R.hx = 0.32; R.twist = Math.sin(t * 5.5) * 0.06; } // wiping down
  else if (w < 0.85 || c.look === 'lobby') { if (c.look === 'lobby' && w > 0.8) { arm(1, -1.0, -2.3, 0.18); arm(0, -0.85, -0.9 + Math.sin(t * 15) * 0.04, 0); R.hy = Math.sin(t * 0.6) * 0.5; R.sway = 0.05; } else D.type(u, t, own); }
  else { D.talk(u, t, w); R.hy *= 0.4; }
}

/** in a kitchen: the pan, the knife, the pot */
function cook(c: Scene) {
  const own = hash(c.act, 2), L = 5.5 + own * 2, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k + 1); R.lean = 0.2; R.hx = 0.34; R.rate = 18;
  if (w < 0.35) { const q = (t * 1.1) % 1, f = span(q, 0, 0.35, 0.12), fly = (q - 0.14) / 0.62; hold(0, 'pan'); R.toss = fly > 0 && fly < 1 ? 1.7 * fly * (1 - fly) : 0; R.tilt = 0.45 * f; arm(0, -0.8 - 0.42 * f, -0.95 - 0.3 * f, 0.05); arm(1, -0.75, -1.0, 0.2); R.lean = 0.2 - 0.12 * f; R.hx = 0.3 - 0.25 * f; }
  else if (w < 0.65) { hold(0, 'cleaver'); R.tilt = Math.abs(Math.sin(t * 8.5)) * 0.5 - 0.1; arm(0, -0.85, -1.0 - Math.abs(Math.sin(t * 8.5)) * 0.4, -0.08); arm(1, -0.8, -0.95, -0.18 + (u / L) * 0.12); R.hx = 0.44; }
  else if (w < 0.88) { hold(0, 'ladle'); arm(0, -0.95 + Math.sin(t * 4) * 0.12, -1.05 + Math.cos(t * 4) * 0.14, 0.02 + Math.cos(t * 4) * 0.12); arm(1, 0.25, -1.2, 0.55); }
  else { hold(0, 'cloth'); const f = span(u, 0.2, 1.7, 0.4); arm(0, -0.9 - 0.7 * f, -1.0 - 1.1 * f, 0.15 + Math.sin(t * 5) * 0.12 * f); arm(1, 0.3, -1.3, 0.6); R.hx = 0.3 - 0.4 * f; R.lean = 0.02; }
}

/** at a machine, all in: a game's a dozen seconds or so, and then it's gone well or it hasn't */
function arcade(c: Scene) {
  const own = hash(c.act, 2), L = 12 + own * 7, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, won = hash(c.act, k) < 0.4;
  R.rate = 20;
  if (u > L - 2.2) {
    const q = u - (L - 2.2);
    if (won) { both(-2.75 + Math.sin(q * 11) * 0.2, -0.3, 0.35); R.lift = Math.abs(Math.sin(q * 6.5)) * 0.14; R.hx = -0.25; }
    else { both(-2.0, -2.35, 0.35); R.hx = 0.35 - 0.6 * ease((q - 1) / 0.6); R.lean = -0.05; R.sway = Math.sin(q * 3) * 0.05; }
    return;
  }
  const hot = 0.5 + (0.5 * u) / L, j = jerk(t, 3.4, own), l = jerk(t, 1.1, own + 2);
  arm(1, -0.92 + j * 0.1, -0.92 - jerk(t, 3.4, own + 5) * 0.13, 0.12 + j * 0.13); arm(0, -0.95, -0.95 + Math.abs(Math.sin(t * 16)) * 0.13 * (l > -0.4 ? 1 : 0.2), 0.02 + l * 0.06);
  R.lean = 0.16 + 0.14 * hot + l * 0.05; R.sway = l * 0.11 * hot; R.twist = j * 0.08 * hot; R.hx = 0.16; const b = Math.max(0, Math.sin(t * 6)) * hot * 0.16; legs(-b, b * 2, 0.06, 0.04);
}

/** a ball rolled down a lane: weighed up, swung back, let go with a slide, and watched all the way */
function bowler(c: Scene) {
  const own = hash(c.act, 2), L = 10 + own * 3, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, good = hash(c.act, k) < 0.5; R.rate = 15;
  // (the ball: in both hands, in one, and away)
  if (u < 4.02) hold(0, 'ball'); else if (u < 5.9) R.lane = (u - 4.02) * 7.5;
  if (u < 3) { both(-0.95, -1.9, -0.22); R.hx = 0.12; R.lean = 0.08; R.sway = Math.sin(u * 2) * 0.03; }
  else if (u < 3.9) { const q = ease((u - 3) / 0.7); arm(0, -0.95 + 2.0 * q, -1.9 + 1.8 * q, 0.1); arm(1, -0.95 + 0.4 * q, -1.2, 0.5 * q); R.lean = 0.1 + 0.45 * q; R.hx = -0.25; legs(-0.35 * q, 0.55 * q, 0.1, 0.25 * q); }
  else if (u < 6) { const q = ease((u - 3.9) / 0.25), h = 1 - ease((u - 5.2) / 0.7); arm(0, 1.05 - 3.0 * q, -0.1, 0.05); arm(1, 0.35, -0.3, 1.0 * h); R.lean = 0.5 * h; R.hx = -0.35 * h; legs(0.75 * h, 0.5 * h, -0.95 * h, 1.15 * h); R.hipH = h > 0.05 ? c.size * (0.88 - 0.2 * h) : -1; }
  else if (u < 8.2) { if (good) { arm(0, -1.5 + Math.sin(u * 9) * 0.45, -2.0, 0.2); arm(1, 0.2, -0.6, 0.25); R.lift = Math.max(0, Math.sin(u * 9)) * 0.05; R.hx = -0.1; } else { R.sway = 0.2 * (1 - ease((u - 6.8) / 0.5)); both(ease((u - 6.8) / 0.5) * -2.0, ease((u - 6.8) / 0.5) * -2.3, 0.35); R.hx = 0.1; } }
  else D.hips(u, t, own);
}

/** boxes: folded up, taped down, stacked */
function pack(c: Scene) {
  const own = hash(c.act, 2), t = c.T + own * 60, q = (t / 7.5) % 1; R.rate = 13; if (q < 0.78) hold(0, 'carton');
  if (q < 0.25) { const f = Math.sin(q * 25); both(-0.85, -0.85, 0.2 - f * 0.25); R.lean = 0.32; R.hx = 0.35; }
  else if (q < 0.45) { const f = ease((q - 0.25) / 0.18); hold(1, 'tape'); arm(1, -0.95 - 0.35 * f, -1.35 + 0.95 * f, -0.12); arm(0, -0.8, -0.95, 0.0); R.lean = 0.25 + 0.25 * f; R.hx = 0.35; }
  else if (q < 0.8) { const f = span(q, 0.47, 0.78, 0.08); both(-0.75 - 0.35 * f, -0.75 - 0.35 * f, -0.06); R.twist = Math.sin((q - 0.45) * 8.5) * 0.9; R.lean = 0.3 - 0.35 * f; R.hx = 0.15; }
  else D.write(0, t, own);
}

/** a rack that wants looking at */
function rack(c: Scene) {
  const own = hash(c.act, 2), L = 6 + own * 2, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k);
  if (w < 0.35) { hold(1, 'board'); hold(0, 'pen'); arm(1, -0.62, -1.35, -0.25); arm(0, -0.75 + Math.sin(t * 13) * 0.02, -1.25 + Math.sin(t * 9) * 0.05, -0.32); R.hx = Math.sin(t * 0.8) > 0.5 ? -0.12 : 0.36; }
  else if (w < 0.65) { const f = (u / L) * 2; arm(0, -2.1 + f * 0.75, -0.45, 0.02 + Math.sin(t * 2.4) * 0.06); arm(1, -0.5, -1.7, 0.05); R.hx = -0.35 + f * 0.35; }
  else if (w < 0.85) { hold(0, 'driver'); R.tilt = 0.15; R.hipH = 0.42 * c.size; legs(-1.75, 2.2, -0.35, 1.95); both(-1.15 + jerk(t, 2, own) * 0.08, -0.7 + jerk(t, 2.4, own + 2) * 0.12, 0.02); R.lean = 0.25; R.hx = 0.05; }
  else D.think(u, t, own);
}

/** a stall: calling, holding things up, putting them straight */
function stall(c: Scene) {
  const own = hash(c.act, 2), L = 5.5 + own * 2, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k);
  if (c.v === 1) { // goods to put out: down for it, up, and set it straight
    const q = (t * 0.32) % 1, d = span(q, 0.02, 0.42, 0.14), p = span(q, 0.5, 0.92, 0.12); R.lean = 0.12 + 0.62 * d + 0.2 * p; R.hx = 0.35; R.twist = 0.35 * d - 0.25 * p;
    if (q > 0.2 && q < 0.76) hold(0, 'crate');
    both(-0.7 - 0.35 * d - 0.35 * p, -1.15 + 0.75 * d + 0.6 * p, 0.02); if (p > 0.5) R.ab[0] += Math.sin(t * 7) * 0.1; return;
  }
  if (w < 0.3) { const f = Math.max(0, Math.sin(t * 1.9)); arm(1, -1.45 * f - 0.4, -2.0 * f - 0.5, 0.35); arm(0, -1.35, -0.55 - Math.abs(Math.sin(t * 5)) * 0.55, 0.3); R.lean = 0.1 * f; R.hx = -0.18 * f; R.hy = Math.sin(t * 0.8) * 0.6; }
  else if (w < 0.55) { const f = span(u, 0.8, 4.4, 0.6); if (u > 0.5 && u < 4.9) hold(0, LOOK === 'market' ? 'fruit' : 'gift'); arm(0, -0.75 - 0.95 * f, -1.0 + 0.45 * f, 0.12 + Math.sin(t * 4) * 0.08 * f); arm(1, -0.7, -1.1 + Math.sin(t * 4.4) * 0.2, 0.25); R.lean = 0.3 * (1 - f); R.hy = Math.sin(t * 0.9) * 0.4 * f; R.hx = 0.25 * (1 - f); }
  else if (w < 0.8) { const was = c.look; c.look = ''; serve(c); c.look = was; }
  else D.fold(u, t, own);
}

/** showing a party round */
function guide(c: Scene) {
  const own = hash(c.act, 2), L = 5 + own, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k); hold(0, 'flag');
  if (w < 0.4) { const f = span(u, 0.2, 3.8, 0.5); arm(1, -0.3 - 1.3 * f, -0.7 + 0.6 * f, 0.55 * f); arm(0, -0.5, -1.4, 0.05); R.twist = -0.45 * f; R.hy = u % 2.4 < 1.2 ? -0.5 * f : 0.35; }
  else if (w < 0.8) { const o = 0.5 + 0.5 * Math.sin(t * 1.7); both(-0.75 - o * 0.35, -1.25 + o * 0.5, 0.15 + o * 0.4); R.hy = Math.sin(t * 0.7) * 0.6; R.hx = Math.sin(t * 3) * 0.05; }
  else { arm(0, -0.45, -1.7, 0.1); R.hx = Math.max(0, Math.sin(t * 4.5)) * 0.16; }
}

/** looking along the shelves: something off one, turned over, and back it goes (or not that one either) */
function browse(c: Scene) {
  const own = hash(c.act, 2), L = 7 + own * 2, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k);
  if (w < 0.5) {
    const out = span(u, 0.4, 1.7, 0.45), see = span(u, 1.7, 4.9, 0.5), put = span(u, 4.9, 6.3, 0.45), f = Math.max(out, put), high = hash(c.act, k + 7);
    if (u > 1.25 && u < 5.5) hold(0, LOOK === 'library' ? (w < 0.3 && u > 2.2 && u < 4.7 ? 'book' : 'tome') : LOOK === 'market' ? 'fruit' : 'gift');
    arm(0, -0.25 - (0.9 + high * 0.7) * f - 0.55 * see, -0.3 - 0.15 * f - 1.35 * see, 0.06 - 0.12 * see); arm(1, -0.8 * see, -1.55 * see - 0.15, 0.08 - 0.12 * see); R.lean = 0.12 + 0.16 * f; R.hx = 0.2 + 0.28 * see - high * 0.3 * f; R.hy = see * Math.sin(t * 1.4) * 0.12;
  } else if (w < 0.66 && c.look !== 'garage') { R.hipH = 0.4 * c.size; legs(-1.85, 2.35, -0.5, 2.0); arm(0, -1.05 + jerk(t, 1, own) * 0.15, -0.6, 0.05); arm(1, -0.75, -1.1, 0.1); R.lean = 0.28; R.hx = 0.2; }
  else if (w < 0.85) { R.hy = Math.sin(t * 0.9) * 0.55; R.hx = 0.18; R.lean = 0.1; D.think(u, t, own); }
  else { R.hx = 0.2; R.hy = Math.sin(t * 0.8) * 0.6; }
}

/** arms on the rail, watching what goes on below */
function rail(c: Scene) {
  const own = hash(c.act, 2), L = 6 + own * 3, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k), one = own > 0.5;
  R.lean = 0.32; R.hx = 0.22; R.hy = Math.sin(t * 0.45) * 0.6; both(-0.95, -0.75, 0.12); R.sway = Math.sin(t * 0.3) * 0.05;
  // (a foot up behind, or on the bottom rail)
  if (one) legs(0.02, 0.06, own > 0.75 ? -0.42 : 0.12, own > 0.75 ? 0.8 : 0.75 + Math.sin(t * 2) * 0.06);
  if (w < 0.2) { arm(1, -0.95, -2.05, 0.02); R.hx = 0.3; R.hy *= 0.4; }
  else if (w < 0.38) { const f = span(u, 0.2, 3, 0.45); arm(0, -0.95 - 0.3 * f, -0.75 + 0.65 * f, 0.15); R.lean = 0.32 + 0.12 * f; R.hx = 0.34; }
  else if (w < 0.5) { const f = span(u, 0.2, 3, 0.4); arm(0, -0.95 - 1.7 * f, -0.75 + Math.sin(t * 9) * 0.4 * f, 0.3); }
  else if (w < 0.7) { R.lean = 0.05; D.phone(u, t, own); }
  else if (w < 0.85) { R.hy = side(own) * 0.75; R.hx = 0.08; arm(own > 0.5 ? 0 : 1, -0.8 - jerk(t, 1.4, own) * 0.2, -1.2 + jerk(t, 1.7, own) * 0.3, 0.2); }
}

/** on the beat: eight of one thing, then another */
export function dance(r: Pose, c: Scene) {
  R = r; r.rate = 24;
  const own = hash(c.act, 2), b = c.beat, k = Math.floor((b + own * 8) / 8), way = Math.floor(hash(c.act, k) * 8), p = b * Math.PI, hit = Math.pow(Math.max(0, 1 - (b % 1) * 1.6), 2), s = Math.sin(p), g = Math.sin(p / 2), amp = 0.8 + own * 0.4;
  // (down on every beat, knees soft, whatever else is going on)
  const dip = 0.09 + 0.1 * hit; r.hipH = c.size * (0.88 - dip * 0.55); legs(-dip * 2.6, dip * 5, -dip * 2.6, dip * 5); r.hx = 0.1 * hit;
  switch (way) {
    case 0: r.sway = 0.13 * s * amp; r.twist = 0.18 * s; arm(0, -0.55 - 0.3 * s, -1.5, 0.25); arm(1, -0.55 + 0.3 * s, -1.5, 0.25); r.la[0] = 0.08 + Math.max(0, s) * 0.2; r.la[1] = 0.08 + Math.max(0, -s) * 0.2; break; // side to side
    case 1: arm(0, -2.45 - 0.35 * hit, -0.75 + 0.45 * hit, 0.2); arm(1, -0.35, -1.1, 0.3); r.twist = 0.14 * g; r.hx = -0.1 + 0.16 * hit; break; // a fist at the ceiling
    case 2: both(-0.8, -1.55, 0.25); r.twist = 0.55 * s * amp; r.sway = -0.05 * s; r.hy = 0; r.kt[0] = -0.3 * s; r.kt[1] = 0.3 * s; break; // the twist
    case 3: both(-2.6, -0.45 - 0.25 * s, 0.38); r.sway = 0.12 * g; r.hx = -0.22; break; // hands up
    case 4: { const q = (b % 2) < 1 ? 0 : 1; both(-1.05, -1.25, q ? -0.5 + 0.5 * Math.min(1, (b % 1) * 2.5) : -0.1); r.sway = 0.08 * g; break; } // a clap on two and four
    case 5: { const a = Math.max(0, s), d = Math.max(0, -s); legs(-0.15 - 0.85 * a, 0.3 + 1.0 * a, -0.15 - 0.85 * d, 0.3 + 1.0 * d); arm(0, -0.5 - d * 0.9, -1.35, 0.15); arm(1, -0.5 - a * 0.9, -1.35, 0.15); r.lift = 0.02; r.hipH = c.size * 0.85; break; } // running on the spot
    case 6: { const q = ((b + own * 8) % 8) / 2; r.spin = q < 1 ? TAU * ease(q) : 0; both(-1.1, -0.9, 0.9 - 0.7 * (q < 1 ? span(q, 0.1, 0.9, 0.2) : 0)); r.sway = 0.1 * s; break; } // round once
    default: arm(0, -0.9 + 0.55 * s, -1.75, 0.35); arm(1, -0.9 - 0.55 * s, -1.75, 0.35); r.lean = 0.1 + 0.1 * Math.sin(p + 1); r.sway = 0.06 * g; // shoulders
  }
}

/** behind the decks: one ear in the headphones, a hand on the record, and up it goes */
function dj(c: Scene) {
  const own = hash(c.act, 2), b = c.beat, k = Math.floor(b / 16), w = hash(own, k), hit = Math.pow(Math.max(0, 1 - (b % 1) * 1.6), 2), q = b % 16; R.rate = 22;
  R.hx = 0.2 + 0.14 * hit; R.lean = 0.14; R.sway = Math.sin(b * Math.PI / 2) * 0.05;
  if (q <= 13.5 && w >= 0.25 && w < 0.7) hold(1, 'cans');
  if (q > 13.5 || w < 0.25) { arm(0, -2.5 - 0.3 * hit, -0.5, 0.25); arm(1, -0.9, -0.85, 0.15); R.hx = -0.12 + 0.14 * hit; R.lift = hit * 0.03; return; }
  if (w < 0.7) { arm(1, -1.55, -2.2, 0.55); R.sway -= 0.08; } else arm(1, -0.95, -0.7 + jerk(b, 1, own) * 0.1, 0.25 + jerk(b, 1, own + 2) * 0.12);
  arm(0, -0.98 + Math.sin(b * Math.PI * 4) * 0.12 * (Math.floor(b / 4) % 2), -0.65 + Math.sin(b * Math.PI * 4 + 1) * 0.14 * (Math.floor(b / 4) % 2), 0.12);
}
/** the bar: shaken, poured, slid across */
function bar(c: Scene) {
  const own = hash(c.act, 2), t = c.T + own * 60, q = t % 9;
  if (q < 2.6) { hold(0, 'shaker'); R.rate = 26; const f = Math.sin(t * 19) * 0.16; both(-1.5 + f, -1.6 - f, -0.2); R.hy = 0.3; R.twist = -0.15; }
  else if (q < 5) { const f = span(q, 2.6, 5, 0.5); hold(0, 'bottle'); hold(1, 'glass'); R.tilt = -2.1 * f; arm(0, -0.8 - 0.75 * f, -1.0 - 0.35 * f, 0.02); arm(1, -0.75, -0.95, 0.02); R.hx = 0.35; R.lean = 0.12; }
  else if (q < 6.6) { const f = span(q, 5, 6.6, 0.4); hold(0, 'glass'); arm(0, -0.8 - 0.35 * f, -1.0 + 0.8 * f, 0.1); arm(1, -0.6, -1.0, 0.2); R.lean = 0.14 + 0.2 * f; }
  else D.nod(q, t, own);
}

/** in charge of a game: up and down the side of it, shouting */
function coach(c: Scene) {
  const own = hash(c.act, 2), L = 3.6, t = c.T + own * 60, k = Math.floor(t / L), u = t - k * L, w = hash(c.act, k);
  if (w < 0.3) D.point(u, t, own); else if (w < 0.5) { const f = span(u, 0.1, 2.6); both(-1.5 * f, -2.1 * f - 0.1, 0.2 - 0.25 * f); R.lean = 0.16 * f; R.hx = -0.12 * f; } else if (w < 0.75) clap(t); else D.hips(u, t, own);
  R.hy = Math.sin(t * 0.8) * 0.6;
}

/** everybody at once: something on the screen, or at the net */
function together(c: Scene): boolean {
  const lag = hash(c.act, 5) * 0.5;
  if (c.buzz > 0) { const u = 2.6 - c.buzz - lag; if (u > 0 && c.buzz > lag * 0.6) { const w = hash(c.act, 6); if (w < 0.45) D.cheer(u, c.T, w); else if (w < 0.85) clap(c.T + w); else D.laugh(u, c.T, w); return true; } }
  if (c.look !== 'theatre') return false;
  const L = 17, k = Math.floor(c.T / L), u = c.T - k * L - lag, w = hash(k, 7), h = hash(c.act, k);
  if (u < 0 || u > 3.2 || h > 0.8) return false;
  if (w < 0.5) D.laugh(u, c.T, h); else if (w < 0.75) { const f = span(u, 0, 1.6, 0.12); both(-0.55 - 1.0 * f, -0.85 - 1.3 * f, 0.1); R.lean = -0.16 * f; R.hx = -0.1 * f; R.rate = 20; } else clap(c.T);
  return true;
}

/** fills in `r` for somebody in a room; false if their part has poses of its own that do */
export function indoors(r: Pose, role: Role, c: Scene): boolean {
  R = r; LOOK = c.look; CARRY = c.carry;
  switch (role) {
    case 'diner': {
      if (!together(c)) {
        doing(SEATED[c.look] ?? WAIT, c);
        // (popcorn's kept hold of, and a fork's talked with)
        const own = hash(c.act, 9); if (c.look === 'theatre' && own < 0.45 && !R.held[1]) { hold(1, 'tub'); arm(1, -0.62, -1.3, -0.1); } if (c.look === 'food' && own < 0.75 && !R.held[0] && !R.held[1]) hold(0, 'fork');
      }
      if (c.carry === 'cup') { const k = R.held[0]; if (k && GRIP[k] !== 'body') { hold(0, ''); if (GRIP[k] !== 'two' && !R.held[1]) { hold(1, k); arm(1, R.sh[0], R.el[0], R.ab[0]); } } // (the other hand's for eating with)
        const own = hash(c.act, 4), u = (c.T + own * 30) % (8 + own * 5); if (u < 3.2) D.sip(u, c.T, own); else arm(0, -0.62, -1.25, 0.1); }
      // how they sit: feet apart, one knee over the other, a heel going
      const w = hash(c.act, Math.floor(c.T / 19 + hash(c.act, 8) * 3)), t = c.T + c.act;
      if (w < 0.35 && c.look !== 'food') { legs(-1.45, 1.42, -1.72, 1.2 + Math.sin(t * 2.2) * 0.07); r.la[1] = -0.3; } else if (w < 0.5) { const j = Math.max(0, Math.sin(t * 11)) * 0.05; legs(-1.48 - j, 1.5 + j, -1.42, 1.62); } else if (w < 0.7) legs(-1.4, 1.1, -1.45, 1.3); else legs(-1.48, 1.5, -1.42, 1.58);
      return true;
    }
    case 'clerk': if (c.look === 'club') (c.v === 2 ? dj : bar)(c); else serve(c); return true;
    case 'vendor': {
      if (c.look === 'games') arcade(c); else if (c.look === 'food') (c.v ? cook : serve)(c); else if (c.look === 'bowling') bowler(c);
      else if (c.look === 'servers') rack(c); else if (c.look === 'depot' || c.look === 'warehouse') pack(c); else if (c.look === 'gallery') guide(c); else stall(c);
      return true;
    }
    case 'kibitz': case 'clap': if (!together(c)) doing(STOOD[c.look] ?? CHAT, c); hands(c); return true;
    case 'queuer': doing(QUEUE, c, 4); hands(c); return true;
    case 'gazer': doing(GAZE, c); hands(c); return true;
    case 'listener': doing(TOUR, c); hands(c); return true;
    case 'speaker': coach(c); return true;
    case 'leaner': rail(c); return true;
    case 'browser': browse(c); hands(c); return true;
  }
  return false;
}
