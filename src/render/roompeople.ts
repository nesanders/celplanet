import { INK, LINE, bar, circ, col, curve, ell, g, ink, plate, poly, rect, ring, sh } from './roompaint';

// The people, pets and props of the slices of life (windowscenes.ts), in the same ink and flat
// two-tone as the rooms. Someone is posed by where their hands and feet are: the elbows and knees
// work themselves out. Faces go with the crew's: a few bold marks, now and then a visor, or eyes in
// shadow with only their light showing.

type P = [number, number];
const lit = (c: string) => '!' + c.slice(1);

/** a bent line, inked, in one colour with its far side in shade */
export function line(p: number[], w: number, c: string, o = LINE) {
  const go = (d: number) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i] + d, p[i + 1]); };
  g.lineCap = g.lineJoin = 'round';
  if (o > 0) { go(0); g.strokeStyle = INK; g.lineWidth = w + o * 1.6; g.stroke(); }
  go(0); g.strokeStyle = col(c); g.lineWidth = w; g.stroke();
  if (o > 0 && w > 0.08 && c[0] !== '!') { go(w * 0.29); g.strokeStyle = col(sh(c)); g.lineWidth = w * 0.4; g.stroke(); }
}
/** where a limb of two bones (a, b long) bends on its way from one point to another; side: which way */
function bend(x0: number, y0: number, x1: number, y1: number, a: number, b: number, side: number): [P, P] {
  let dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1e-3;
  const k = Math.min(1, ((a + b) * 0.995) / d); dx *= k; dy *= k; d *= k;
  const t = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))), m = a * t, q = a * Math.sqrt(1 - t * t) * side;
  return [[x0 + (dx / d) * m - (dy / d) * q, y0 + (dy / d) * m + (dx / d) * q], [x0 + dx, y0 + dy]];
}

export interface Who {
  x: number; y?: number;
  /** how tall (m) */
  h?: number;
  skin?: string; hair?: string; top?: string; legs?: string; shoes?: string;
  /** which way the face looks: front, left, right, or away from us */
  face?: 'f' | 'l' | 'r' | 'b';
  /** where the hands and feet are (in the scene, the one on the left first) */
  hands?: [P, P]; feet?: [P, P];
  /** elbows: -1 out and down, 1 the other way */
  elbow?: [number, number];
  sit?: boolean;
  /** how far the hips drop (m), and the body leans (rad, + to the right) */
  dip?: number; lean?: number;
  hairdo?: 'short' | 'long' | 'bun' | 'wild' | 'bald' | 'cap' | 'curly' | 'mohawk' | 'bob';
  dress?: boolean;
  /** a long coat over the top */
  coat?: string;
  mouth?: 'smile' | 'grin' | 'open' | 'shout' | 'flat' | 'sad' | 'o';
  eyes?: 'dot' | 'visor' | 'glow' | 'shut' | 'wide' | 'mad';
  /** the colour of the light they wear: a stripe on the top, the visor, the eyes */
  light?: string;
}

const SKINS = ['#f0c09a', '#8a5638', '#d89a6c', '#6e4230', '#f6d0b0', '#b87850'];
const HAIRS = ['#2a1838', '#d83a7a', '#4a2a20', '#22a4c8', '#e8b03c', '#1c1230', '#8a3ac8'];
const TOPS = ['#ff7a3c', '#22a4c8', '#ffd400', '#5a4ab8', '#ff2e88', '#2f9a6a'];
let castN = 0;
/** whoever turns up unspecified: a mix, but the same people every time a scene is drawn */
export const cast = (n: number) => { castN = n; };

/** a cel person; returns where the hands and the head ended up, to hang props on */
export function who(o: Who) {
  const k = castN++, s = (o.h ?? 1.75) / 1.75, y0 = o.y ?? 0, dir = o.face === 'l' ? -1 : o.face === 'r' ? 1 : 0, away = o.face === 'b';
  const skin = o.skin ?? SKINS[(k * 5 + 2) % 6], hair = o.hair ?? HAIRS[(k * 3 + 1) % 7], top = o.top ?? TOPS[(k * 5) % 6], legs = o.legs ?? '#2f3a78', shoes = o.shoes ?? '#f4f0ff', light = o.light ?? '#22e4ff';
  const hx = o.x, hy = y0 + (o.sit ? 0.5 : 0.84) * s - (o.dip ?? 0), a = o.lean ?? 0, ca = Math.cos(a), sa = Math.sin(a);
  /** a point on the body, leaning with it */
  const at = (px: number, py: number): P => [hx + (px * ca + py * sa) * s, hy + (py * ca - px * sa) * s];
  // legs, the far one first
  const feet: [P, P] = o.feet ?? (o.sit ? (dir ? [[hx + dir * 0.4 * s, y0], [hx + dir * 0.52 * s, y0]] : [[hx - 0.17 * s, y0], [hx + 0.17 * s, y0]]) : [[hx - 0.12 * s, y0], [hx + 0.12 * s, y0]]);
  for (const i of [0, 1]) {
    const e = i ? 1 : -1, [fx, fy] = feet[i], jx = hx + e * 0.085 * s;
    const [kn, ft]: [P, P] = o.sit && !o.feet ? [dir ? [fx - dir * 0.02, hy + 0.03 * s] : [hx + e * 0.15 * s, hy - 0.05 * s], [fx, fy + 0.09 * s]] : bend(jx, hy, fx, fy + 0.09 * s, 0.383 * s, 0.383 * s, dir ? dir : -e);
    line([jx, hy, ...kn, ...ft], 0.14 * s, legs);
    const d = dir || e * 0.6;
    g.beginPath(); g.moveTo(ft[0] - d * 0.08 * s, ft[1] + 0.03 * s); g.lineTo(ft[0] + d * 0.08 * s, ft[1] + 0.03 * s); g.quadraticCurveTo(ft[0] + d * 0.2 * s, ft[1] - 0.02 * s, ft[0] + d * 0.19 * s, ft[1] - 0.09 * s); g.lineTo(ft[0] - d * 0.1 * s, ft[1] - 0.09 * s); g.closePath();
    g.fillStyle = col(shoes); g.fill(); ink(LINE * 0.8);
  }
  g.save(); g.translate(hx, hy); g.rotate(-a); g.scale(s, s);
  const O = LINE / s, style = o.hairdo ?? (['short', 'bob', 'mohawk', 'bun', 'curly', 'long'] as const)[(k * 5 + 1) % 6];
  if (style === 'long') { g.beginPath(); g.roundRect(-0.2, 0.36, 0.4, 0.56, [0.18, 0.18, 0.06, 0.06]); g.fillStyle = col(hair); g.fill(); ink(O); }
  if (o.coat) poly([-0.2, 0.48, 0.2, 0.48, 0.29, -0.42, -0.29, -0.42], o.coat, O);
  // the body, narrowing to the waist (or a dress flaring out), its far side in shade
  const body = () => { g.beginPath(); g.moveTo(-0.14, 0.56); g.quadraticCurveTo(-0.24, 0.55, -0.23, 0.42); if (o.dress) { g.lineTo(-0.14, 0.12); g.lineTo(-0.33, -0.32); g.lineTo(0.33, -0.32); g.lineTo(0.14, 0.12); } else { g.lineTo(-0.165, 0.05); g.lineTo(-0.17, -0.06); g.lineTo(0.17, -0.06); g.lineTo(0.165, 0.05); } g.lineTo(0.23, 0.42); g.quadraticCurveTo(0.24, 0.55, 0.14, 0.56); g.closePath(); };
  const bc = o.coat && !away ? o.coat : o.coat ?? top;
  body(); g.fillStyle = col(bc); g.fill();
  g.save(); g.clip(); poly([0.07, 0.7, 0.5, 0.7, 0.5, -0.5, 0.12, -0.5], sh(bc), 0);
  if (o.coat && !away) poly([-0.07, 0.6, 0.07, 0.6, 0.03, -0.1, -0.03, -0.1], top, O * 0.7);
  else if (k % 2 === 0 || o.light) rect(-0.4, 0.3, 0.8, 0.045, lit(light), 0);
  g.restore(); body(); ink(O);
  // the neck and the head
  bar(0, 0.54, 0, 0.62, 0.09, skin, O); const Y = 0.76, r = 0.17;
  if (style === 'wild') { const p: number[] = []; for (let i = 0; i < 20; i++) { const t = (i / 20) * 6.283, q = r * (i % 2 ? 1.25 : 1.85); p.push(Math.cos(t) * q, Y + 0.05 + Math.sin(t) * q * 0.9); } poly(p, hair, O); }
  if (style === 'curly') { for (let i = 0; i < 7; i++) { const t = 3.14 * (i * 0.17 - 0.01); circ(Math.cos(t) * r * 1.08, Y + 0.03 + Math.sin(t) * r * 1.08, 0.085, hair, O); } }
  if (style === 'bun') circ(-dir * 0.12, Y + 0.21, 0.085, hair, O);
  if (style === 'mohawk') poly([-0.05 - dir * 0.13, Y + 0.05, -0.09 - dir * 0.08, Y + 0.3, -0.01, Y + 0.25, 0.04, Y + 0.33, 0.08 + dir * 0.05, Y + 0.24, 0.06 + dir * 0.1, Y + 0.1], hair, O);
  if (!away) for (const e of dir ? [-dir] : [-1, 1]) circ(e * r * 0.98 - dir * 0.04, Y - 0.02, 0.035, skin, O * 0.8);
  ell(0, Y, r, r * 1.08, away ? (style === 'bald' ? skin : hair) : skin, 0);
  g.save(); g.beginPath(); g.ellipse(0, Y, r, r * 1.08, 0, 0, 7); g.clip();
  if (!away) poly([r * 0.45, Y + 0.3, 0.4, Y + 0.3, 0.4, Y - 0.3, 0, Y - 0.3, r * 0.6, Y - 0.05], sh(skin, 0.78), 0);
  g.restore();
  ell(0, Y, r, r * 1.08, skin, 0.0001); g.beginPath(); g.ellipse(0, Y, r, r * 1.08, 0, 0, 7); ink(O);
  if (away) { ell(0, Y, r, r * 1.08, style === 'bald' ? skin : hair, O); if (style === 'long') { g.beginPath(); g.roundRect(-0.19, 0.38, 0.38, 0.5, [0.18, 0.18, 0.06, 0.06]); g.fillStyle = col(hair); g.fill(); ink(O); } }
  else {
    // (the shade again, over the clean fill)
    g.save(); g.beginPath(); g.ellipse(0, Y, r * 0.93, r, 0, 0, 7); g.clip(); poly([r * 0.5, Y + 0.3, 0.4, Y + 0.3, 0.4, Y - 0.3, 0.02, Y - 0.3, r * 0.62, Y - 0.06], sh(skin, 0.78), 0); g.restore();
    const fx = dir * 0.055, eyes = o.eyes ?? (['dot', 'glow', 'dot', 'visor', 'dot'] as const)[(k * 3) % 5], E = dir ? [fx - dir * 0.05, fx + dir * 0.06] : [-0.066, 0.066], ey = Y + 0.005;
    if (eyes === 'visor') { plate(fx - 0.155, ey - 0.035, 0.31, 0.085, lit(light), 0.03, O * 0.8); }
    else if (eyes === 'glow') { rect(fx - 0.135, ey - 0.032, 0.27, 0.075, '#2a1238', 0); for (const x of E) rect(x - 0.032, ey - 0.012, 0.064, 0.036, lit(light), 0); bar(fx + (dir || 1) * 0.1, ey - 0.05, fx + (dir || 1) * 0.07, ey - 0.12, 0.018, lit(light), 0); }
    else for (const [i, x] of E.entries()) {
      const e = i ? 1 : -1;
      if (eyes === 'shut') { g.beginPath(); g.arc(x, ey + 0.012, 0.034, 3.4, 6.0); ink(0.024 / s); }
      else { if (eyes === 'wide') circ(x, ey, 0.05, '#ffffff', O * 0.6); ell(x, ey, 0.021, eyes === 'wide' ? 0.021 : 0.036, INK, 0); }
      const b = eyes === 'mad' ? -0.03 * e : eyes === 'wide' ? 0.045 : 0.012 * e, up = eyes === 'wide' ? 0.03 : 0;
      bar(x - 0.04, ey + 0.075 + up - (eyes === 'mad' ? b : 0), x + 0.04, ey + 0.075 + up + (eyes === 'mad' ? b : 0), 0.024, INK, 0);
    }
    const m = o.mouth ?? 'smile', mx = fx * 1.1, my = Y - 0.088;
    if (m === 'smile') { g.beginPath(); g.arc(mx, my + 0.03, 0.052, 3.6, 5.8); ink(0.026 / s); }
    if (m === 'sad') { g.beginPath(); g.arc(mx, my - 0.045, 0.05, 0.5, 2.64); ink(0.026 / s); }
    if (m === 'flat') bar(mx - 0.045, my, mx + 0.045, my, 0.026, INK, 0);
    if (m === 'o') ell(mx, my - 0.005, 0.03, 0.036, '#6a1230', O * 0.6);
    if (m === 'open' || m === 'shout' || m === 'grin') { const w = m === 'shout' ? 0.075 : 0.062, hh = m === 'shout' ? 0.095 : 0.06; g.beginPath(); g.moveTo(mx - w, my + 0.03); g.lineTo(mx + w, my + 0.03); g.quadraticCurveTo(mx + w * 0.8, my + 0.03 - hh * 1.5, mx, my + 0.03 - hh * 1.5); g.quadraticCurveTo(mx - w * 0.8, my + 0.03 - hh * 1.5, mx - w, my + 0.03); g.closePath(); g.fillStyle = col(m === 'grin' ? '#ffffff' : '#8a1238'); g.fill(); ink(O * 0.7); }
    if (style === 'cap') { g.beginPath(); g.arc(0, Y + 0.045, r * 1.08, 0, 3.1416); g.closePath(); g.fillStyle = col(hair); g.fill(); ink(O); plate(dir < 0 ? -0.32 : dir > 0 ? 0.0 : -0.17, Y + 0.035, dir ? 0.32 : 0.34, 0.055, sh(hair, 0.8), 0.02, O * 0.8); }
    else if (style !== 'bald' && style !== 'mohawk') { // a fringe cut in points, swept one way
      const f = dir || 1;
      g.beginPath(); g.arc(0, Y + 0.012, r * 1.09, 0.12, 3.02); g.lineTo(-f * 0.11, Y + 0.075); g.lineTo(-f * 0.04, Y + 0.12); g.lineTo(f * 0.02, Y + 0.072); g.lineTo(f * 0.09, Y + 0.115); g.closePath(); g.fillStyle = col(hair); g.fill(); ink(O);
      if (style === 'bob') for (const e of [-1, 1]) if (e !== dir) { g.beginPath(); g.roundRect(e * 0.165 - 0.045, Y - 0.15, 0.09, 0.22, 0.04); g.fillStyle = col(hair); g.fill(); ink(O); }
      poly([-0.09, Y + 0.13, -0.02, Y + 0.16, -0.03, Y + 0.135, -0.09, Y + 0.105], sh(hair, 1.6), 0);
    }
  }
  g.restore();
  // arms over the lot, then the hands
  const hands: P[] = [];
  for (const i of [0, 1]) {
    const e = i ? 1 : -1, [sx, sy] = at(e * 0.195, 0.44), t = o.hands?.[i] ?? at(e * 0.27, -0.06);
    const [el, hd] = bend(sx, sy, t[0], t[1], 0.27 * s, 0.27 * s, (o.elbow?.[i] ?? -1) * e);
    line([sx, sy, ...el, ...hd], 0.115 * s, o.coat ?? top);
    circ(hd[0], hd[1], 0.066 * s, skin, LINE * 0.8);
    hands.push(hd);
  }
  return { l: hands[0], r: hands[1], head: at(0, 0.76), s, at };
}

// ---- animals -----------------------------------------------------------------------------------

export function cat(x: number, y: number, c: string, d = 1, f = 0, how: 'sit' | 'walk' | 'loaf' | 'fly' = 'sit') {
  const D = sh(c), eye = '!ffe04a', head = (hx: number, hy: number) => { for (const e of [-1, 1]) poly([hx + e * 0.03, hy + 0.08, hx + e * 0.13, hy + 0.19, hx + e * 0.13, hy + 0.03], c, LINE * 0.8); ell(hx, hy, 0.14, 0.12, c, LINE * 0.8); for (const e of [-0.055, 0.055]) ell(hx + e + d * 0.02, hy + 0.015, 0.022, 0.03, eye, 0); circ(hx + d * 0.02, hy - 0.035, 0.014, INK, 0); };
  if (how === 'sit') { curve([x - d * 0.12, y + 0.07, x - d * 0.4, y + 0.02, x - d * 0.26, y + 0.3, x - d * (f ? 0.42 : 0.28), y + 0.38], 0.05, c, LINE * 0.7); ell(x, y + 0.17, 0.15, 0.19, c, LINE * 0.8); ell(x + 0.06, y + 0.14, 0.06, 0.13, D, 0); head(x + d * 0.03, y + 0.42); }
  else if (how === 'loaf') { ell(x, y + 0.1, 0.24, 0.12, c, LINE * 0.8); ell(x - d * 0.05, y + 0.05, 0.16, 0.045, D, 0); head(x + d * 0.17, y + 0.2 + (f ? 0.015 : 0)); }
  else { const up = how === 'fly' ? 0.1 : 0; for (const [i, lx] of [-0.17, -0.09, 0.1, 0.18].entries()) bar(x + lx, y + 0.18, x + lx + (how === 'fly' ? (lx > 0 ? 0.13 : -0.13) : (i % 2 === f ? 0.05 : -0.04)), y + 0.02 + up * 0.5, 0.05, c, LINE * 0.7); curve([x - d * 0.2, y + 0.24, x - d * 0.36, y + 0.26, x - d * 0.32, y + 0.4, x - d * 0.4, y + (f ? 0.52 : 0.46)], 0.05, c, LINE * 0.7); ell(x, y + 0.22, 0.25, 0.1, c, LINE * 0.8); head(x + d * 0.26, y + 0.33); }
}
/** a dog: sitting up like a person (0), or on its feet (1) */
export function dog(x: number, y: number, c: string, d = 1, f = 0, how = 1) {
  const D = sh(c), head = (hx: number, hy: number) => { ell(hx, hy, 0.17, 0.155, c, LINE * 0.8); ell(hx + d * 0.13, hy - 0.05, 0.11, 0.075, '#f4e0c0', LINE * 0.7); circ(hx + d * 0.22, hy - 0.02, 0.035, INK, 0); ell(hx - d * 0.13, hy - 0.02, 0.06, 0.13, D, LINE * 0.8, d * 0.2); ell(hx + d * 0.03, hy + 0.045, 0.021, 0.032, INK, 0); if (f) ell(hx + d * 0.13, hy - 0.14, 0.035, 0.055, '#ff5a7a', LINE * 0.5); };
  if (how) { for (const [i, lx] of [-0.22, -0.13, 0.13, 0.22].entries()) bar(x + lx, y + 0.3, x + lx + (i % 2 === f ? 0.06 : -0.05), y + 0.04, 0.07, c, LINE * 0.7); curve([x - d * 0.28, y + 0.4, x - d * 0.4, y + 0.45, x - d * 0.42, y + 0.55, x - d * (f ? 0.52 : 0.36), y + 0.64], 0.06, c, LINE * 0.7); ell(x, y + 0.38, 0.31, 0.15, c, LINE * 0.8); ell(x, y + 0.31, 0.22, 0.05, D, 0); head(x + d * 0.34, y + 0.6); }
  else { ell(x, y + 0.34, 0.27, 0.35, c, LINE * 0.8); ell(x, y + 0.28, 0.15, 0.22, '#f4e0c0', 0); bar(x - 0.14, y + 0.08, x - 0.3, y + 0.05, 0.12, c); bar(x + 0.14, y + 0.08, x + 0.3, y + 0.05, 0.12, c); head(x, y + 0.8); }
}

// ---- props -------------------------------------------------------------------------------------

export function heart(x: number, y: number, r: number, c: string, o = LINE * 0.7) { g.beginPath(); g.moveTo(x, y - r); g.bezierCurveTo(x - r * 1.8, y, x - r * 0.8, y + r * 1.25, x, y + r * 0.42); g.bezierCurveTo(x + r * 0.8, y + r * 1.25, x + r * 1.8, y, x, y - r); g.closePath(); g.fillStyle = col(c); g.fill(); ink(o); }
export function star(x: number, y: number, r: number, c: string, n = 5, o = LINE * 0.6, a = 0) { const p: number[] = []; for (let i = 0; i < n * 2; i++) { const t = a + 1.5708 + (i * 3.1416) / n, q = i % 2 ? r * 0.45 : r; p.push(x + Math.cos(t) * q, y + Math.sin(t) * q); } poly(p, c, o); }
/** a note of music (no writing in any of these: a scene may be shown mirrored) */
export function note(x: number, y: number, c: string, s = 1) { line([x + 0.055 * s, y, x + 0.055 * s, y + 0.27 * s, x + 0.17 * s, y + 0.19 * s], 0.035 * s, c, LINE * 0.7); ell(x, y, 0.075 * s, 0.055 * s, c, LINE * 0.6, 0.3); }
/** snoring: zigzags rather than letters */
export function snore(x: number, y: number, s: number, c: string) { line([x - s, y + s, x + s, y + s, x - s, y - s, x + s, y - s], s * 0.42, c, LINE * 0.7); }
export function bolt(p: number[], c: string, w = 0.05) { line(p, w, lit(c), LINE); line(p, w * 0.4, '!ffffff', 0); }
export function flame(x: number, y: number, s: number, f = 0) { const e = f ? 1 : -1; for (const [k, c] of [[1, '!ff5a2c'], [0.66, '!ffb02c'], [0.34, '!fff0b0']] as const) poly([x - 0.42 * s * k, y, x - (0.46 + e * 0.04) * s * k, y + 0.45 * s * k, x - 0.2 * s * k, y + 0.4 * s * k, x - e * 0.1 * s * k, y + 1.15 * s * k, x + 0.16 * s * k, y + 0.5 * s * k, x + (0.4 + e * 0.05) * s * k, y + 0.72 * s * k, x + 0.42 * s * k, y], c, k === 1 ? LINE * Math.min(1, s * 3) : 0); }
export function puff(x: number, y: number, r: number, c = '#f4f0ff') { for (const o of [LINE * 1.6, 0]) for (const [dx, dy, q] of [[-0.7, 0, 0.65], [0, 0.35, 0.8], [0.7, 0, 0.6], [0.1, -0.2, 0.75]]) circ(x + dx * r, y + dy * r, q * r, c, o); }
export function table(x0: number, x1: number, top: number, c: string, cloth?: string) {
  for (const lx of [x0 + 0.12, x1 - 0.12]) bar(lx, 0.02, lx, top, 0.06, '#5a5f80');
  if (cloth) { poly([x0, top, x1, top, x1 + 0.06, top - 0.34, x0 - 0.06, top - 0.34], cloth); poly([x1 - 0.2, top, x1, top, x1 + 0.06, top - 0.34, x1 - 0.14, top - 0.34], sh(cloth), 0); }
  plate(x0 - 0.04, top - 0.06, x1 - x0 + 0.08, 0.1, c, 0.03);
}
export function stool(x: number, c: string, y = 0.42) { bar(x, 0.05, x, y, 0.08, '#8b8fb0'); ell(x, 0.05, 0.2, 0.04, '#8b8fb0', LINE * 0.8); plate(x - 0.22, y - 0.06, 0.44, 0.12, c, 0.05); }
/** a big soft chair seen from the front, w wide about x */
export function armchair(x: number, w: number, c: string, back = 1.2) { plate(x - w / 2 + 0.06, 0.3, w - 0.12, back - 0.3, sh(c, 0.85), 0.14); plate(x - w / 2, 0.08, w, 0.42, c, 0.08); for (const e of [-1, 1]) plate(x + e * w * 0.5 - (e > 0 ? 0.1 : 0.12), 0.08, 0.22, 0.68, sh(c, 1.12), 0.08); }
export function mug(x: number, y: number, c: string, steam = -1) { ring(x + 0.075, y + 0.07, 0.04, 0.025, c, LINE * 0.5); rect(x - 0.06, y, 0.12, 0.14, c, LINE * 0.7); if (steam >= 0) curve([x, y + 0.18, x - 0.06 + steam * 0.12, y + 0.24, x + 0.06 - steam * 0.12, y + 0.3, x, y + 0.38], 0.03, '#f4f0ff', 0); }
export function box(x: number, y: number, w: number, h: number, c = '#d8a060') { plate(x, y, w, h, c, 0.02); rect(x + w * 0.42, y, w * 0.16, h, sh(c, 1.35), 0); }
/** a window onto the night, its frame lit */
export function pane(x: number, y: number, w: number, h: number, c: string, glass: string) { plate(x - 0.08, y - 0.08, w + 0.16, h + 0.16, c, 0.12); rect(x, y, w, h, glass); }
/** round headphones */
export function cans2(x: number, y: number, s: number, c: string) { ring(x, y, 0.2 * s, 0.045 * s, '#f4f0ff', LINE * 0.7, 0.15, 3.0); for (const e of [-1, 1]) ell(x + e * 0.19 * s, y, 0.055 * s, 0.085 * s, c, LINE * 0.8); }
