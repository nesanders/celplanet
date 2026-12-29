import { mulberry32 } from '../core/math';

// Letters as writers draw them: not a font but the strokes of the arm. Every letter is a few lines on
// a grid of eight by eight, and a hand (`Hand`) bends them: how tall, how much they lean and lap, how
// far they stray, whether the curves are round or knocked into corners, which ends get a flick. The
// same strokes, thin, are a marker tag; fat, they're bubbles; squared off, a roller's block letters.

/** s: straight lines, c: a curve pulled by its points, o: the same, closed. Points are column and row, 0 to 8 */
const GLYPH: Record<string, string> = {
  A: 's08 40 88|s25 65', B: 's08 00|c00 50 80 72 64 04|c04 64 84 87 68 08', C: 'c81 70 20 01 04 07 28 78 87', D: 's08 00|c00 50 71 83 85 77 58 08', E: 's80 00 08 88|s04 64',
  F: 's80 00 08|s04 64', G: 'c81 70 20 01 04 07 28 78 87 85|s85 55', H: 's00 08|s80 88|s04 84', I: 's10 18', J: 'c70 74 78 38 08 06', K: 's00 08|s80 04 88', L: 's00 08 78',
  M: 's08 00 45 80 88', N: 's08 00 88 80', O: 'o20 60 82 86 68 28 06 02', P: 's08 00|c00 50 80 82 85 55 05', Q: 'o20 60 82 86 68 28 06 02|s56 89', R: 's08 00|c00 50 80 82 84 54 04|s34 88',
  S: 'c81 70 20 00 03 34 54 85 88 68 18 07', T: 's00 80|s40 48', U: 'c00 04 08 48 88 84 80', V: 's00 48 80', W: 's00 28 43 68 80', X: 's00 88|s80 08', Y: 's00 44 80|s44 48', Z: 's00 80 08 88',
  0: 'o40 70 74 78 48 18 14 10|s62 26', 1: 's02 20 28', 2: 'c02 00 40 80 83 45 08|s08 88', 3: 'c01 20 70 83 34|c34 85 88 48 07', 4: 's68 60 05 85', 5: 's80 10 03|c03 73 84 88 48 07',
  6: 'c70 20 03 07 48 88 84 44 05', 7: 's00 80 38', 8: 'o40 70 72 44 12 10|o44 84 88 48 08 04', 9: 'c84 44 04 00 40 80 84 78 28', '!': 's10 15|s18 18', '&': 'c88 20 40 50 03 08 48 85',
};
const NARROW = 'I1!';

export interface Hand {
  /** width of a letter over its height, lean (radians), how far each laps the one before (parts of its width) */
  wide: number; lean: number; lap: number;
  /** how far points stray, how much letters ride up and down and turn */
  stray: number; bounce: number;
  /** letters fatter at the foot (over 0) or the head (under) */
  foot: number;
  /** curves knocked into corners */
  angular: boolean;
  /** a flick on the ends of the strokes, and an arrow off the last */
  flick: number; arrow: boolean;
  /** the room between letters, in parts of their height (fat letters need more, or they hide each other) */
  gap?: number;
  seed: number;
}
/** one letter, as lines to stroke (or a bit of local script, as text) */
export interface Drawn { lines: { p: number[]; curve: boolean; closed: boolean }[]; text?: string; x: number; y: number; w: number; turn: number }
export interface Word { letters: Drawn[]; w: number; h: number; font: string }

/** a word in a hand, `h` tall, its middle at the origin */
export function lay(word: string, hand: Hand, h: number, scriptFont = 'sans-serif', measure?: CanvasRenderingContext2D): Word {
  const r = mulberry32(hand.seed ^ (word.length * 7919 + word.charCodeAt(0) * 131)), out: Drawn[] = [], latin = [...word].every((c) => GLYPH[c] || c === ' ' || c === "'"), font = `900 ${h}px ${scriptFont}`;
  if (!latin && measure) {
    measure.font = font; const w = measure.measureText(word).width;
    return { letters: [{ lines: [], text: word, x: 0, y: 0, w, turn: 0 }], w, h, font };
  }
  let x = 0; const gap = hand.gap ?? 0.14;
  const chars = [...word];
  chars.forEach((ch, i) => {
    if (ch === ' ' || ch === "'") { x += h * hand.wide * 0.35; return; }
    // (the same letter comes out the same way twice from the same hand, near enough)
    const own = mulberry32(hand.seed ^ (ch.charCodeAt(0) * 2654435761)), w = h * hand.wide * (NARROW.includes(ch) ? 0.36 : 'MW'.includes(ch) ? 1.25 : 1) * (0.92 + r() * 0.16), k = NARROW.includes(ch) ? 2 : 8;
    const parts = GLYPH[ch].split('|'), lines = parts.map((s, pi) => {
      const pts = s.slice(1).split(' ').map((q) => [+q[0], +q[1]]), p: number[] = [];
      pts.forEach(([a, b], j) => {
        let u = a / k - 0.5, v = b / 8 - 0.5;
        u += (own() - 0.5) * hand.stray; v += (own() - 0.5) * hand.stray * 0.7;
        u *= 1 + hand.foot * v * 1.4;
        // the ends run on a little
        if (hand.flick && s[0] !== 'o' && (j === 0 || j === pts.length - 1) && pts.length > 1) { const q = pts[j ? j - 1 : 1], du = (a - q[0]) / k, dv = (b - q[1]) / 8, l = Math.hypot(du, dv) || 1; u += (du / l) * hand.flick * own(); v += (dv / l) * hand.flick * own(); }
        p.push(u * w - v * h * Math.tan(hand.lean), v * h);
      });
      // an arrow off the last stroke of the word, or the first
      if (hand.arrow && pi === parts.length - 1 && i === chars.length - 1 && s[0] !== 'o') { const n = p.length, dx = p[n - 2] - p[n - 4], dy = p[n - 1] - p[n - 3], l = Math.hypot(dx, dy) || 1, ex = p[n - 2] + (dx / l) * h * 0.26, ey = p[n - 1] + (dy / l) * h * 0.14; p[n - 2] = ex; p[n - 1] = ey; }
      return { p, curve: s[0] !== 's' && !hand.angular, closed: s[0] === 'o' };
    });
    out.push({ lines, x: x + w / 2, y: (r() - 0.5) * hand.bounce * h, w, turn: (r() - 0.5) * hand.bounce * 0.7 });
    x += w * (1 - hand.lap) + h * gap;
  });
  const wide = x - h * gap + (out.length ? out[out.length - 1].w * hand.lap : 0);
  for (const l of out) l.x -= wide / 2;
  return { letters: out, w: wide, h, font };
}

function trace(g: CanvasRenderingContext2D, l: Drawn['lines'][number]) {
  const p = l.p, n = p.length / 2;
  if (!l.curve) { g.moveTo(p[0], p[1]); for (let i = 1; i < n; i++) g.lineTo(p[i * 2], p[i * 2 + 1]); if (l.closed) g.closePath(); return; }
  const mid = (i: number, j: number) => [(p[i * 2] + p[j * 2]) / 2, (p[i * 2 + 1] + p[j * 2 + 1]) / 2] as const;
  if (l.closed) { const [x, y] = mid(n - 1, 0); g.moveTo(x, y); for (let i = 0; i < n; i++) { const [a, b] = mid(i, (i + 1) % n); g.quadraticCurveTo(p[i * 2], p[i * 2 + 1], a, b); } g.closePath(); return; }
  g.moveTo(p[0], p[1]);
  for (let i = 1; i < n - 1; i++) { const [a, b] = i === n - 2 ? [p[n * 2 - 2], p[n * 2 - 1]] : mid(i, i + 1); g.quadraticCurveTo(p[i * 2], p[i * 2 + 1], a, b); }
  if (n === 2) g.lineTo(p[2], p[3]);
}

/** run a letter's strokes at a width, in a colour (the canvas's caps and joins); `dx, dy` shifts it */
export function run(g: CanvasRenderingContext2D, w: Word, l: Drawn, width: number, paint: string | CanvasGradient, dx = 0, dy = 0) {
  g.save(); g.translate(l.x + dx, l.y + dy); g.rotate(l.turn);
  if (l.text) {
    g.font = w.font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = g.strokeStyle = paint;
    if (width > w.h * 0.07) { g.lineWidth = width * 0.5; g.strokeText(l.text, 0, 0); }
    g.fillText(l.text, 0, 0);
  } else { g.strokeStyle = paint; g.lineWidth = width; g.beginPath(); for (const q of l.lines) trace(g, q); g.stroke(); }
  g.restore();
}
