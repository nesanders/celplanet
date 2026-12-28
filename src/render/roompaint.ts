// The drawing kit for what's behind the windows (roomkits.ts, bigart.ts): flat two-tone shapes in
// thick ink, lit strips, screens, holograms, plants, robots and furniture, in metres with y up.
//
// What glows is said by the paint alone: paint is kept under BRIGHT, light ('!rrggbb') is painted at
// full strength, and the wall shader lights up whatever is over the line, so there's no second
// texture for it.

export type G = CanvasRenderingContext2D;
import { INK } from './style';
export { INK };
export const LINE = 0.042;
const BRIGHT = 212;

/** what's being painted on (the callers' curves and clips use it too) */
export let g: G;
export const paintOn = (c: G) => { g = c; };
/** a paint colour, kept under the glow line; '!…' is light, and brought up to full strength */
export function col(c: string): string {
  const lit = c[0] === '!', n = parseInt(c.slice(1), 16);
  let r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
  const m = Math.max(r, gg, b, 1), k = lit ? 255 / m : m > BRIGHT ? BRIGHT / m : 1;
  r *= k; gg *= k; b *= k;
  return `rgb(${Math.round(r)},${Math.round(gg)},${Math.round(b)})`;
}
/** the same colour in shade (k < 1, leaning violet) or in light */
export function sh(c: string, k = 0.72): string {
  if (c[0] === '!') return c;
  const n = parseInt(c.slice(1), 16), f = (v: number, m: number) => Math.max(0, Math.min(255, Math.round(v * m))).toString(16).padStart(2, '0');
  return '#' + f(n >> 16, k * (k < 1 ? 0.96 : 1)) + f((n >> 8) & 255, k * (k < 1 ? 0.9 : 1)) + f(n & 255, k < 1 ? Math.min(1, k * 1.14) : k);
}
export function ink(w = LINE) { if (w <= 0) return; g.strokeStyle = INK; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); }
export function rect(x: number, y: number, w: number, h: number, c: string, o = LINE) { g.beginPath(); g.rect(x, y, w, h); g.fillStyle = col(c); g.fill(); ink(o); }
export function poly(p: number[], c: string, o = LINE) { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fillStyle = col(c); g.fill(); ink(o); }
export function circ(x: number, y: number, r: number, c: string, o = LINE) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = col(c); g.fill(); ink(o); }
export function ell(x: number, y: number, rx: number, ry: number, c: string, o = LINE, rot = 0) { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 7); g.fillStyle = col(c); g.fill(); ink(o); }
export function bar(x1: number, y1: number, x2: number, y2: number, w: number, c: string, o = LINE) {
  g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
  if (o > 0) { g.strokeStyle = INK; g.lineWidth = w + o * 1.6; g.stroke(); }
  g.strokeStyle = col(c); g.lineWidth = w; g.stroke();
}
export function curve(p: number[], w: number, c: string, o = LINE) {
  g.lineCap = 'round'; g.beginPath(); g.moveTo(p[0], p[1]); g.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7]);
  if (o > 0) { g.strokeStyle = INK; g.lineWidth = w + o * 1.6; g.stroke(); }
  g.strokeStyle = col(c); g.lineWidth = w; g.stroke();
}
export function ring(x: number, y: number, r: number, w: number, c: string, o = LINE, a0 = 0, a1 = 7) {
  g.lineCap = 'butt'; g.beginPath(); g.arc(x, y, r, a0, a1);
  if (o > 0) { g.strokeStyle = INK; g.lineWidth = w + o * 1.6; g.stroke(); }
  g.strokeStyle = col(c); g.lineWidth = w; g.stroke();
}
/** a moulded plate: two corners cut, its lower edge and one side in shade, a glint */
export function plate(x: number, y: number, w: number, h: number, c: string, k = 0.09, o = LINE) {
  k = Math.min(k, w * 0.35, h * 0.35);
  const p = [x, y, x + w - k, y, x + w, y + k, x + w, y + h, x + k, y + h, x, y + h - k];
  poly(p, c, 0);
  g.save(); g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.clip();
  const s = Math.min(w, h) * 0.2;
  poly([x + w - s, y + h, x + w - s, y + s, x, y + s, x, y, x + w, y, x + w, y + h], sh(c), 0);
  poly([x + w * 0.12, y + h, x + w * 0.2, y + h, x + w * 0.08, y + h * 0.7, x, y + h * 0.7], sh(c, 1.25), 0);
  g.restore();
  g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); ink(o);
}
/** dots growing toward the bottom (or the top): shade the comic-book way */
export function dots(x: number, y: number, w: number, h: number, c: string, up = false, s = 0.13) {
  g.fillStyle = col(c);
  for (let j = 0, yy = y + s / 2; yy < y + h; yy += s, j++) for (let xx = x + (j % 2 ? s / 2 : s); xx < x + w; xx += s) {
    const k = (yy - y) / h, r = s * 0.42 * (up ? k : 1 - k);
    if (r > 0.012) { g.beginPath(); g.arc(xx, yy, r, 0, 7); g.fill(); }
  }
}
/** the wall's paint, a lighter fall of light down its middle, a skirting */
export function wall(c: string, o: { light?: boolean; skirt?: string } = {}) {
  rect(0, 0, 3, 3.2, c, 0);
  if (o.light !== false) poly([0.55, 3.2, 2.45, 3.2, 2.9, 0, 0.1, 0], sh(c, 1.13), 0);
  rect(-0.1, -0.1, 3.2, 0.26, o.skirt ?? sh(c, 0.55), LINE * 0.8);
}
export function seams(xs: number[], ys: number[], c: string) {
  for (const x of xs) rect(x - 0.012, 0.16, 0.024, 3.1, c, 0);
  for (const y of ys) rect(0, y - 0.012, 3, 0.024, c, 0);
}
/** a strip of light in its channel */
export function tube(x1: number, y1: number, x2: number, y2: number, c: string, w = 0.05) { bar(x1, y1, x2, y2, w, '!' + c.slice(1), LINE * 1.1); }

export type Show = 'bars' | 'wave' | 'map' | 'code' | 'face' | 'sun' | 'rings' | 'game' | 'grid' | 'body' | 'cube';
/** a screen: a dark frame with cut corners, and something bright on it */
export function screen(x: number, y: number, w: number, h: number, a: string, b: string, show: Show, frame = '#2b2050') {
  plate(x - 0.05, y - 0.05, w + 0.1, h + 0.1, frame, 0.08);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const A = '!' + a.slice(1), B = '!' + b.slice(1), D = sh(a, 0.38);
  rect(x, y, w, h, D, 0);
  const u = (k: number) => x + w * k, v = (k: number) => y + h * k, m = Math.min(w, h);
  if (show === 'bars') for (let i = 0; i < 7; i++) rect(u(0.08 + i * 0.125), v(0.12), w * 0.08, h * (0.2 + 0.55 * Math.abs(Math.sin(i * 2.1 + w * 3))), i % 3 ? A : B, 0);
  if (show === 'wave') for (let k = 0; k < 2; k++) { g.beginPath(); for (let i = 0; i <= 24; i++) g.lineTo(u(i / 24), v(0.5 + 0.32 * Math.sin(i * 0.8 + k * 1.7) * Math.sin(i * 0.13 + 0.3))); g.strokeStyle = col(k ? B : A); g.lineWidth = m * 0.09; g.stroke(); }
  if (show === 'map') { for (let i = 1; i < 6; i++) { rect(u(i / 6), y, 0.018, h, A, 0); rect(x, v(i / 6), w, 0.018, A, 0); } poly([u(0.2), v(0.2), u(0.45), v(0.35), u(0.4), v(0.7), u(0.8), v(0.8), u(0.7), v(0.45), u(0.6), v(0.2)], B, 0); circ(u(0.42), v(0.55), m * 0.08, '!ffffff', 0); }
  if (show === 'code') for (let i = 0; i < 7; i++) rect(u(0.08 + (i % 3) * 0.08), v(0.86 - i * 0.125), w * (0.25 + 0.45 * Math.abs(Math.sin(i * 3.7 + h))), h * 0.06, i % 4 === 1 ? B : A, 0);
  if (show === 'face') { rect(x, y, w, h, A, 0); circ(u(0.5), v(0.52), m * 0.3, B, 0); poly([u(0.5) - m * 0.45, y, u(0.5) - m * 0.25, v(0.24), u(0.5) + m * 0.25, v(0.24), u(0.5) + m * 0.45, y], B, 0); rect(u(0.5) - m * 0.24, v(0.55), m * 0.48, m * 0.12, D, 0); }
  if (show === 'sun') { rect(x, y, w, h, A, 0); circ(u(0.5), v(0.42), m * 0.36, B, 0); for (let i = 0; i < 4; i++) rect(x, v(0.12 + i * 0.09), w, h * 0.03, D, 0); poly([x, y, u(0.3), v(0.32), u(0.5), v(0.1), u(0.75), v(0.38), x + w, y], D, 0); }
  if (show === 'rings') { for (let i = 3; i > 0; i--) { ring(u(0.5), v(0.5), m * 0.14 * i, m * 0.05, i % 2 ? A : B, 0); } circ(u(0.5), v(0.5), m * 0.06, '!ffffff', 0); }
  if (show === 'game') { poly([x, y, x + w, y, u(0.6), v(0.5), u(0.4), v(0.5)], A, 0); rect(x, v(0.5), w, h * 0.5, sh(b, 0.5), 0); circ(u(0.72), v(0.75), m * 0.12, B, 0); poly([u(0.42), v(0.12), u(0.58), v(0.12), u(0.5), v(0.36)], '!ffffff', 0); }
  if (show === 'grid') for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) rect(u(0.07 + i * 0.23), v(0.1 + j * 0.3), w * 0.17, h * 0.2, (i * 3 + j * 5) % 4 ? A : B, 0);
  if (show === 'body') { circ(u(0.5), v(0.8), m * 0.1, A, 0); bar(u(0.5), v(0.68), u(0.5), v(0.4), m * 0.13, A, 0); bar(u(0.5), v(0.4), u(0.38), v(0.1), m * 0.07, A, 0); bar(u(0.5), v(0.4), u(0.62), v(0.1), m * 0.07, A, 0); bar(u(0.32), v(0.42), u(0.5), v(0.64), m * 0.06, A, 0); bar(u(0.68), v(0.42), u(0.5), v(0.64), m * 0.06, A, 0); circ(u(0.54), v(0.58), m * 0.06, B, 0); }
  if (show === 'cube') { g.strokeStyle = col(A); g.lineWidth = m * 0.06; const s = m * 0.24, cx = u(0.5), cy = v(0.45); g.beginPath(); g.rect(cx - s, cy - s, s * 1.4, s * 1.4); g.rect(cx - s * 0.4, cy - s * 0.4, s * 1.4, s * 1.4); g.stroke(); circ(cx, cy, m * 0.08, B, 0); }
  // the glint across it
  g.globalAlpha = 0.22; poly([u(0.1), y + h, u(0.3), y + h, u(0.05), y, u(-0.15), y], '!ffffff', 0); g.globalAlpha = 1;
  g.restore();
  g.beginPath(); g.rect(x, y, w, h); ink(LINE * 0.7);
}
/** a hologram standing over its projector */
export function holo(x: number, y: number, r: number, c: string, kind: 'globe' | 'city' | 'dna' | 'heart' | 'ship') {
  const A = '!' + c.slice(1);
  g.globalAlpha = 0.35; poly([x - 0.08, y, x + 0.08, y, x + r, y + r * 1.1, x - r, y + r * 1.1], A, 0); g.globalAlpha = 1;
  const cy = y + r * 1.25, w = 0.045;
  if (kind === 'globe') { circ(x, cy, r, sh(c, 0.5), 0); ring(x, cy, r, w, A, 0); for (const k of [0.35, 0.75]) { g.beginPath(); g.ellipse(x, cy, r * k, r, 0, 0, 7); g.lineWidth = w * 0.8; g.strokeStyle = col(A); g.stroke(); } bar(x - r, cy, x + r, cy, w * 0.8, A, 0); ring(x, cy, r * 1.35, w * 0.7, '!ffffff', 0, 0.3, 2.4); }
  if (kind === 'city') { for (let i = 0; i < 7; i++) { const h = r * (0.6 + 1.2 * Math.abs(Math.sin(i * 1.9 + 1))); rect(x - r + i * r * 0.29, cy - r * 0.9, r * 0.22, h, i % 2 ? A : '!ffffff', 0); } }
  if (kind === 'dna') for (let i = 0; i < 9; i++) { const t = i / 8, a = Math.sin(t * 7) * r * 0.55; bar(x - a, cy - r + t * r * 2, x + a, cy - r + t * r * 2, 0.03, '!ffffff', 0); circ(x - a, cy - r + t * r * 2, 0.055, A, 0); circ(x + a, cy - r + t * r * 2, 0.055, '!ff5ab0', 0); }
  if (kind === 'heart') { g.beginPath(); g.moveTo(x, cy - r); g.bezierCurveTo(x - r * 1.7, cy, x - r * 0.8, cy + r * 1.2, x, cy + r * 0.4); g.bezierCurveTo(x + r * 0.8, cy + r * 1.2, x + r * 1.7, cy, x, cy - r); g.fillStyle = col(A); g.fill(); }
  if (kind === 'ship') { poly([x - r, cy - r * 0.2, x + r * 0.9, cy, x - r, cy + r * 0.5, x - r * 0.6, cy + r * 0.1], A, 0); poly([x - r * 0.3, cy, x + r * 0.2, cy, x - r * 0.4, cy - r * 0.8], '!ffffff', 0); }
}
/** a plant: 0 broad leaves, 1 spikes, 2 a fern, 3 a cactus */
export function plant(x: number, y: number, h: number, kind: number, pot = '#d8dbe8', leaf = '#2fa866') {
  const n = kind === 1 ? 7 : 6, dk = sh(leaf, 0.66);
  if (kind === 3) { bar(x, y + h * 0.2, x, y + h * 0.9, h * 0.2, leaf); bar(x - h * 0.24, y + h * 0.5, x - h * 0.24, y + h * 0.68, h * 0.1, leaf); bar(x - h * 0.24, y + h * 0.5, x, y + h * 0.46, h * 0.1, leaf); bar(x + h * 0.03, y + h * 0.3, x + h * 0.03, y + h * 0.85, h * 0.05, dk, 0); }
  else for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n - 0.5) * (kind === 1 ? 1.5 : 2.3), L2 = h * (0.62 + 0.2 * Math.cos(a)), x0 = x, y0 = y + h * 0.22, x1 = x + Math.sin(a) * L2, y1 = y0 + Math.cos(a) * L2, w = kind === 1 ? h * 0.07 : h * 0.17;
    const nx = Math.cos(a) * w, ny = -Math.sin(a) * w, mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + (kind === 2 ? h * 0.12 : 0);
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx - nx, my - ny, x1, y1); g.quadraticCurveTo(mx + nx, my + ny, x0, y0); g.fillStyle = col(i % 2 ? leaf : dk); g.fill(); ink(LINE * 0.8);
  }
  poly([x - h * 0.15, y + h * 0.28, x + h * 0.15, y + h * 0.28, x + h * 0.11, y, x - h * 0.11, y], pot);
  rect(x + h * 0.03, y + 0.02, h * 0.07, h * 0.24, sh(pot), 0);
}
/** a moulded chair on a stem; d: which way it faces (1 right, -1 left) */
export function seat(x: number, y: number, c: string, d = 1, s = 1) {
  bar(x, y, x, y + 0.4 * s, 0.05, '#8b8fb0'); ell(x, y + 0.03, 0.22 * s, 0.04, '#5a5c80');
  const X = (v: number) => x + v * d * s, Y = (v: number) => y + v * s;
  g.beginPath(); g.moveTo(X(0.3), Y(0.4)); g.lineTo(X(-0.18), Y(0.38)); g.quadraticCurveTo(X(-0.34), Y(0.42), X(-0.36), Y(0.7)); g.lineTo(X(-0.42), Y(1.2)); g.quadraticCurveTo(X(-0.3), Y(1.28), X(-0.24), Y(1.14)); g.lineTo(X(-0.16), Y(0.6)); g.lineTo(X(0.28), Y(0.54)); g.quadraticCurveTo(X(0.38), Y(0.48), X(0.3), Y(0.4)); g.closePath();
  g.fillStyle = col(c); g.fill(); ink();
  bar(X(-0.34), Y(1.1), X(-0.28), Y(0.62), 0.045, sh(c, 1.3), 0);
}
/** a low sofa, moulded; w metres long from x */
export function sofa(x: number, w: number, c: string, back = 0.92) {
  plate(x + 0.1, 0.3, w - 0.2, back - 0.3, sh(c, 0.82), 0.16);
  for (let i = 1; i < 3; i++) rect(x + (w * i) / 3 - 0.01, 0.5, 0.02, back - 0.54, INK, 0);
  plate(x, 0.12, w, 0.4, c, 0.12);
  for (const e of [x - 0.04, x + w - 0.22]) plate(e, 0.12, 0.26, 0.6, sh(c, 1.1), 0.1);
  tube(x + 0.1, 0.09, x + w - 0.1, 0.09, '#8ff2ff', 0.04);
}
export function desk(x: number, w: number, y: number, c: string, leg = '#6d7098') {
  poly([x + 0.12, 0, x + 0.24, 0, x + 0.34, y, x + 0.16, y], leg); poly([x + w - 0.24, 0, x + w - 0.12, 0, x + w - 0.16, y, x + w - 0.34, y], leg);
  plate(x, y - 0.03, w, 0.11, c, 0.05);
}
/** a small helper robot: 0 on wheels, 1 an arm, 2 a boxy one with legs */
export function robot(x: number, y: number, kind: number, c: string, eye = '#22e4ff') {
  const E = '!' + eye.slice(1);
  if (kind === 1) { plate(x - 0.22, y, 0.44, 0.2, '#6d7098'); bar(x, y + 0.2, x - 0.25, y + 0.85, 0.13, c); bar(x - 0.25, y + 0.85, x + 0.4, y + 1.2, 0.11, c); circ(x - 0.25, y + 0.85, 0.11, '#e8e4f8'); circ(x + 0.4, y + 1.2, 0.09, '#e8e4f8'); bar(x + 0.4, y + 1.12, x + 0.36, y + 0.95, 0.05, '#8b8fb0'); bar(x + 0.4, y + 1.12, x + 0.5, y + 0.96, 0.05, '#8b8fb0'); circ(x - 0.25, y + 0.85, 0.045, E, 0); return; }
  if (kind === 0) { circ(x - 0.14, y + 0.09, 0.09, '#4a4c70'); circ(x + 0.14, y + 0.09, 0.09, '#4a4c70'); plate(x - 0.24, y + 0.14, 0.48, 0.5, c, 0.12); bar(x, y + 0.64, x, y + 0.76, 0.05, '#8b8fb0'); ell(x, y + 0.9, 0.26, 0.17, '#e8e4f8'); rect(x - 0.18, y + 0.84, 0.36, 0.11, '#1c1238', LINE * 0.6); circ(x - 0.08, y + 0.895, 0.035, E, 0); circ(x + 0.08, y + 0.895, 0.035, E, 0); circ(x, y + 0.4, 0.05, '!ff5ab0', 0); return; }
  bar(x - 0.12, y, x - 0.12, y + 0.35, 0.08, '#8b8fb0'); bar(x + 0.12, y, x + 0.12, y + 0.35, 0.08, '#8b8fb0'); plate(x - 0.26, y + 0.34, 0.52, 0.56, c); bar(x - 0.3, y + 0.75, x - 0.44, y + 0.5, 0.07, '#8b8fb0'); bar(x + 0.3, y + 0.75, x + 0.46, y + 0.95, 0.07, '#8b8fb0'); plate(x - 0.2, y + 0.96, 0.4, 0.3, '#e8e4f8'); rect(x - 0.14, y + 1.05, 0.28, 0.1, E, LINE * 0.6); bar(x, y + 1.26, x, y + 1.4, 0.025, INK, 0); circ(x, y + 1.42, 0.04, '!ff5ab0', LINE * 0.5);
}
/** cubbies: n across and m up, something in each from fill */
export function cubbies(x: number, y: number, w: number, h: number, n: number, m: number, c: string, lit: string | null, fill: (x: number, y: number, w: number, h: number, i: number) => void) {
  plate(x - 0.05, y - 0.05, w + 0.1, h + 0.1, c, 0.08);
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const cx = x + (w * i) / n + 0.03, cy = y + (h * j) / m + 0.03, cw = w / n - 0.06, chh = h / m - 0.06;
    rect(cx, cy, cw, chh, lit && (i + j * 2) % 3 !== 1 ? lit : sh(c, 0.45), LINE * 0.6);
    g.save(); g.beginPath(); g.rect(cx, cy, cw, chh); g.clip(); fill(cx, cy, cw, chh, i + j * n); g.restore();
  }
}
export const cans = ['#ff2e88', '#22c4ff', '#ffd400', '#5cdf6a', '#ff7a3c', '#a46cff'];
export function books(x: number, y: number, w: number, h: number, i: number) { let bx = x + 0.02; for (let k = 0; bx < x + w - 0.05; k++) { const bw = 0.05 + ((k * 7 + i * 3) % 4) * 0.012, bh = h * (0.6 + ((k * 5 + i) % 4) * 0.1); rect(bx, y, bw, bh, cans[(k + i * 2) % 6], LINE * 0.4); bx += bw + 0.006; } }
export function shoe(x: number, y: number, w: number, h: number, i: number) { const c = cans[i % 6], s = Math.min(w, h * 1.7); g.save(); g.translate(x + w / 2 - s / 2, y); poly([s * 0.08, 0.02, s * 0.95, 0.02, s * 0.95, s * 0.16, s * 0.55, s * 0.26, s * 0.36, s * 0.48, s * 0.1, s * 0.44], c, LINE * 0.6); rect(s * 0.06, 0.01, s * 0.9, s * 0.08, '#e8e4f8', LINE * 0.4); g.restore(); }
/** a big graffiti-ish shape for walls */
export function tag(x: number, y: number, s: number, a: string, b: string) { for (const [o, c] of [[0.05, INK], [0, a]] as const) { g.save(); g.translate(x + o, y - o); g.scale(s, s); poly([0, 0.1, 0.35, 0.95, 0.5, 0.45, 0.72, 1, 0.8, 0.4, 1.3, 0.9, 1.1, 0.12, 0.8, 0.22, 0.65, 0, 0.42, 0.25], c, c === INK ? 0 : LINE / s); g.restore(); } g.save(); g.translate(x, y); g.scale(s, s); poly([0.2, 0.3, 0.38, 0.75, 0.42, 0.35], b, 0); poly([0.85, 0.5, 1.12, 0.7, 1.02, 0.3], b, 0); g.restore(); }
