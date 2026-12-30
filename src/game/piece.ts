import { mulberry32 } from '../core/math';

// A piece, as something to play: a few stages in time to the music, the way one's really painted. You
// shake the can (mash), sketch it (flick the way the arrows point), fill it (hold, and let go on the
// beat), outline it (taps, off the beat as often as on) and sign it. Which stages, in what order and to
// what pattern is dealt out for each wall, and the last deal's never dealt again straight after. The
// higher and grander the spot, the more stages and the trickier. Nothing here draws or makes a sound:
// graffiti.ts paints it and hud.ts shows it.

export type StageId = 'shake' | 'sketch' | 'fill' | 'outline' | 'sign';
export type NoteKind = 'tap' | 'hold' | 'dir' | 'shake' | 'big';
/** left, up, right, down */
export type Dir = 0 | 1 | 2 | 3;
export interface Note {
  /** when, in beats from the first one, and for how long (holds, shakes) */
  at: number; len: number; kind: NoteKind; dir: Dir; stage: number;
  /** -1 still to come; 0 missed, 1 all right, 2 fresh */
  j: -1 | 0 | 1 | 2;
  /** a hold under way, and how far out (seconds) it was started; a shake's shakes, and how many it wants */
  on: boolean; off: number; got: number; need: number;
}
export interface Stage { id: StageId; from: number; to: number }
export interface Plan { key: string; stages: Stage[]; notes: Note[]; beats: number }
export interface Hit { note: Note; j: 0 | 1 | 2; /** pushed the wrong way; one shake of many; a hold just begun */ what?: 'wrong' | 'shake' | 'start' }
export interface Hands { press: boolean; down: boolean; dir: Dir | -1 }

/** seconds out that's still fresh, and still all right */
const FRESH = 0.1, OK = 0.2;

const TAPS = [
  [[0, 1, 1.5, 2.5], [0, 0.5, 1.5, 2.5], [0, 1, 2, 2.5, 3], [0, 1, 1.5, 2, 3]],
  [[0, 0.5, 1, 2, 2.5, 3], [0, 0.75, 1.5, 2.5, 3], [0, 1, 1.5, 2, 2.5, 3.5], [0, 0.5, 1.5, 2, 3, 3.5]],
  [[0, 0.5, 1, 1.5, 2.5, 3, 3.5], [0, 0.75, 1.5, 2, 2.75, 3.5], [0, 0.5, 1.25, 2, 2.5, 3.25, 4]],
];
const PUSHES = [[[0, 1, 2], [0, 1, 2, 3]], [[0, 1, 2, 3], [0, 1, 2.5, 3.5], [0, 1.5, 2.5, 3.5]], [[0, 0.75, 1.5, 2.5, 3.25], [0, 1, 1.75, 2.5, 3.5]]];
const HOLDS: [number, number][][][] = [
  [[[0, 2], [3, 1]], [[0, 1.5], [2, 1.5]], [[0, 3]]],
  [[[0, 1], [1.5, 2]], [[0, 2], [2.5, 0.75], [3.75, 0.75]], [[0, 0.75], [1.25, 2.25]]],
  [[[0, 1], [1.5, 1], [3, 1.5]], [[0, 0.75], [1.25, 0.75], [2.5, 2]]],
];
/** the stages a wall can get, by how many there's room for (the signature comes after) */
const DEALS: StageId[][][] = [
  [['sketch', 'outline'], ['shake', 'fill'], ['fill', 'outline'], ['sketch', 'fill'], ['shake', 'outline'], ['outline', 'fill']],
  [['shake', 'fill', 'outline'], ['sketch', 'fill', 'outline'], ['shake', 'sketch', 'outline'], ['sketch', 'fill', 'sketch'], ['fill', 'shake', 'outline']],
  [['shake', 'sketch', 'fill', 'outline'], ['sketch', 'fill', 'shake', 'outline'], ['shake', 'fill', 'sketch', 'outline']],
];

/** `level` 0 a street wall, 1 a roof or somewhere high, 2 the top; `spb` seconds in a beat; `last` the key of the one before */
export function deal(seed: number, level: 0 | 1 | 2, spb: number, last = ''): Plan {
  const r = mulberry32(seed), pick = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)];
  let ids = pick(DEALS[level]); for (let k = 0; k < 12 && ids.join('+') === last; k++) ids = pick(DEALS[level]);
  const stages: Stage[] = [], notes: Note[] = []; let t = 0;
  const note = (at: number, kind: NoteKind, len = 0, dir: Dir = 0, need = 0) => notes.push({ at, len, kind, dir, stage: stages.length, j: -1, on: false, off: 0, got: 0, need });
  for (const id of ids) {
    const from = t; let end = t;
    if (id === 'shake') { const len = [2, 3, 3][level]; note(t, 'shake', len, 0, Math.max(4, Math.round(len * spb * [3.6, 4.2, 4.8][level]))); end = t + len; }
    else if (id === 'sketch') { let d = -1; for (const q of pick(PUSHES[level])) { let n = Math.floor(r() * 4); while (n === d) n = Math.floor(r() * 4); d = n; note(t + q, 'dir', 0, d as Dir); end = t + q; } }
    else if (id === 'fill') for (const [q, len] of pick(HOLDS[level])) { note(t + q, 'hold', len); end = t + q + len; }
    else for (const q of pick(TAPS[level])) { note(t + q, 'tap'); end = t + q; }
    stages.push({ id, from, to: end });
    // a breath, and round to the beat
    t = Math.ceil(end + 0.01) + 1;
  }
  note(t, 'big'); stages.push({ id: 'sign', from: t, to: t });
  return { key: ids.join('+'), stages, notes, beats: t };
}

export class PieceGame {
  streak = 0; best = 0;
  private wasDown = false;
  constructor(readonly plan: Plan, readonly spb: number) {}

  /** the stage it's in at a time (the next one, in the breath between) */
  stageAt(t: number) { const s = this.plan.stages; let i = 0; while (i < s.length - 1 && t > s[i].to + 0.5) i++; return i; }
  /** how far through a stage, 0 to 1 */
  through(i: number, t: number) { const s = this.plan.stages[i]; return s.to - s.from < 0.1 ? (t >= s.from ? 1 : 0) : Math.max(0, Math.min(1, (t - s.from) / (s.to - s.from))); }
  get over() { return this.plan.notes.every((n) => n.j >= 0); }
  get fresh() { return this.plan.notes.reduce((n, q) => n + (q.j === 2 ? 1 : 0), 0); }
  /** 0 nothing right, 1 all of it fresh */
  get quality() { const n = this.plan.notes; return n.reduce((a, q) => a + (q.j === 2 ? 1 : q.j === 1 ? 0.5 : 0), 0) / n.length; }

  private score(n: Note, j: 0 | 1 | 2, out: Hit[], what?: Hit['what']) { n.j = j; n.on = false; this.streak = j ? this.streak + 1 : 0; this.best = Math.max(this.best, this.streak); out.push({ note: n, j, what }); }

  /** a moment later: `t` beats since the first note was due */
  step(t: number, h: Hands): Hit[] {
    const out: Hit[] = [], N = this.plan.notes, spb = this.spb, release = this.wasDown && !h.down && !h.press; this.wasDown = h.down;
    const nearest = (ok: (n: Note) => boolean) => { let best: Note | null = null, bd = 0.5; for (const n of N) if (n.j < 0 && !n.on && ok(n)) { const d = Math.abs(t - n.at); if (d < bd) { bd = d; best = n; } } return best; };
    // (a finger lifted and put back within a frame lets go first)
    for (const n of N) if (n.on && (release || h.press)) {
      const end = n.at + n.len, early = (end - t) * spb;
      this.score(n, early > OK * 1.4 ? ((t - n.at) / n.len > 0.6 ? 1 : 0) : n.off < FRESH * 1.2 && Math.abs(early) < OK ? 2 : 1, out);
    }
    if (h.press) {
      const shake = N.find((n) => n.j < 0 && n.kind === 'shake' && t > n.at - 0.4 && t < n.at + n.len + 0.1);
      if (shake) { shake.got++; out.push({ note: shake, j: 1, what: 'shake' }); }
      else {
        const n = nearest((q) => q.kind === 'tap' || q.kind === 'big' || q.kind === 'hold');
        if (n) {
          const s = Math.abs(t - n.at) * spb;
          if (n.kind === 'hold') { if (s < OK * 1.5) { n.on = true; n.off = s; out.push({ note: n, j: 1, what: 'start' }); } else this.score(n, 0, out); }
          else this.score(n, s < FRESH ? 2 : s < OK ? 1 : 0, out);
        }
      }
    }
    if (h.dir >= 0) {
      const n = nearest((q) => q.kind === 'dir');
      if (n) { const s = Math.abs(t - n.at) * spb; if (n.dir !== h.dir) this.score(n, 0, out, 'wrong'); else this.score(n, s < FRESH * 1.2 ? 2 : s < OK * 1.2 ? 1 : 0, out); }
    }
    for (const n of N) if (n.j < 0) {
      if (n.kind === 'shake') { if (t > n.at + n.len) this.score(n, n.got >= n.need ? 2 : n.got >= n.need / 2 ? 1 : 0, out); }
      // (held on too long: it runs)
      else if (n.on) { if ((t - n.at - n.len) * spb > OK * 1.6) this.score(n, 1, out); }
      else if (t > n.at + 0.5) this.score(n, 0, out);
    }
    return out;
  }
}
