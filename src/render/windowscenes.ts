import * as THREE from 'three';

// Slice of life behind the odd window: two dozen little scenes, each painted in two layers onto one
// atlas. The back layer covers the room's back wall (its top-left pixel is the room's wall colour and
// its bottom strip the floor's); the front layer is a cut-out standing partway into the room, so the
// figures shift against the wall behind them as you skate past. rooms.ts picks about one room in
// fifteen hundred to show one, so finding one is a small event.
//
// Everything is drawn in metres, y up: a back wall is 3 m wide and 3.2 m tall, the floor at y = 0.

type G = CanvasRenderingContext2D;
const INK = '#241838';
const CELL = 256, COLS = 8, ROWS = 6;
/** x and y scale from metres to pixels */
const SX = CELL / 3, SY = CELL / 3.2;

export interface WindowScene {
  id: string;
  /** what it is, for the README and debug */
  name: string;
  wall: string; floor: string;
  back?: (g: G) => void;
  front: (g: G) => void;
  /** the front layer's motion: sideways sway (m), bob (m), speed (rad/s), and how much any glow flickers (0..1) */
  anim?: [number, number, number, number];
}

// ---- drawing kit -------------------------------------------------------------------------------

function ink(g: G, w = 0.035) { g.strokeStyle = INK; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); }
function rect(g: G, x: number, y: number, w: number, h: number, c: string, outline = true) {
  g.beginPath(); g.rect(x, y, w, h); g.fillStyle = c; g.fill(); if (outline) ink(g);
}
function circ(g: G, x: number, y: number, r: number, c: string, outline = true) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); if (outline) ink(g);
}
function ell(g: G, x: number, y: number, rx: number, ry: number, c: string, outline = true, rot = 0) {
  g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fillStyle = c; g.fill(); if (outline) ink(g);
}
function poly(g: G, pts: number[], c: string, outline = true) {
  g.beginPath(); g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath(); g.fillStyle = c; g.fill(); if (outline) ink(g);
}
function line(g: G, x1: number, y1: number, x2: number, y2: number, w: number, c: string, outline = true) {
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
  if (outline) { g.strokeStyle = INK; g.lineWidth = w + 0.05; g.stroke(); }
  g.strokeStyle = c; g.lineWidth = w; g.stroke();
}
function glowDisc(g: G, x: number, y: number, r: number, c: string) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}
/** a picture frame with something abstract in it */
function frame(g: G, x: number, y: number, w: number, h: number, a: string, b: string) {
  rect(g, x, y, w, h, '#c9a25a');
  rect(g, x + 0.05, y + 0.05, w - 0.1, h - 0.1, a, false);
  circ(g, x + w * 0.6, y + h * 0.55, Math.min(w, h) * 0.22, b, false);
}
function shelf(g: G, x: number, y: number, w: number) { rect(g, x, y, w, 0.05, '#8a5a3a'); }
/** a thing written on a wall or board, in the painter's own transform (text is flipped back upright) */
function scribble(g: G, x: number, y: number, s: string, c: string, size = 0.18) {
  g.save(); g.translate(x, y); g.scale(1, -1);
  g.font = `bold ${size}px sans-serif`; g.fillStyle = c; g.fillText(s, 0, 0);
  g.restore();
}

interface Who {
  x: number; y?: number; h?: number;
  skin?: string; hair?: string; top?: string; legs?: string; shoes?: string;
  /** which way the face looks: front, left, right, or away from us */
  face?: 'f' | 'l' | 'r' | 'b';
  /** arm angles from hanging straight down, raised outward (rad), and how far each forearm bends back in */
  arms?: [number, number]; bend?: [number, number];
  /** feet apart (m) */
  stride?: number;
  sit?: boolean;
  hairdo?: 'short' | 'long' | 'bun' | 'wild' | 'bald' | 'cap' | 'curly';
  dress?: boolean;
  /** a long coat over the top: lab coat, chef's whites */
  coat?: string;
  mouth?: 'smile' | 'open' | 'flat' | 'shout';
}

/** a limb from a to b that tapers from width w0 to w1, ink-outlined, rounded at both ends */
function limb(g: G, ax: number, ay: number, bx: number, by: number, w0: number, w1: number, c: string) {
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-3, nx = -dy / L, ny = dx / L;
  g.beginPath();
  g.moveTo(ax + nx * w0 / 2, ay + ny * w0 / 2);
  g.lineTo(bx + nx * w1 / 2, by + ny * w1 / 2);
  g.arc(bx, by, w1 / 2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true);
  g.lineTo(ax - nx * w0 / 2, ay - ny * w0 / 2);
  g.arc(ax, ay, w0 / 2, Math.atan2(-ny, -nx), Math.atan2(ny, nx), true);
  g.closePath(); g.fillStyle = c; g.fill(); ink(g, 0.03);
}
/** shade the far side of whatever path was just filled (the light comes from the left) */
function shade(g: G, x: number, y0: number, y1: number, k = 0.16) {
  g.save(); g.clip();
  g.fillStyle = `rgba(30,10,60,${k})`; g.fillRect(x, y0, 2, y1 - y0);
  g.restore();
}

/** a cel person: rounded, in clothes, with a face; returns where the hands and head ended up, to hang props on */
function person(g: G, o: Who) {
  const s = (o.h ?? 1.7) / 1.7, x = o.x, y = o.y ?? 0;
  const skin = o.skin ?? '#f0b98a', top = o.top ?? '#4a7ad8', legs = o.legs ?? '#2a2a48', hair = o.hair ?? '#3a2418', shoes = o.shoes ?? '#1e1a2a';
  const hipY = y + (o.sit ? 0.48 : 0.86) * s;
  const sp = (o.stride ?? 0.08) * s;
  // which way they face, for knees and feet
  const dir = o.face === 'l' ? -1 : o.face === 'r' ? 1 : 0;
  // legs: thigh to knee, shin to foot, a shoe pointing the way they face
  for (const side of [-1, 1]) {
    const hx = x + side * 0.075 * s;
    let kx: number, ky: number, fx: number;
    if (o.sit) {
      kx = dir ? hx + dir * 0.36 * s : hx + side * 0.04 * s; ky = dir ? hipY + 0.02 * s : hipY - 0.14 * s;
      fx = kx + side * 0.01 * s;
    } else {
      fx = x + side * (0.075 * s + sp); kx = (hx + fx) / 2 + dir * 0.02 * s; ky = (hipY + y) / 2 + 0.02 * s;
    }
    const fy = y + 0.07 * s;
    limb(g, kx, ky, fx, fy, 0.135 * s, 0.11 * s, legs);
    limb(g, hx, hipY, kx, ky, 0.165 * s, 0.135 * s, legs);
    ell(g, fx + (dir || side) * 0.04 * s, y + 0.045 * s, 0.095 * s, 0.05 * s, shoes);
  }
  const shY = hipY + 0.56 * s;
  // coat tails behind the body
  if (o.coat) poly(g, [x - 0.22 * s, shY - 0.02 * s, x + 0.22 * s, shY - 0.02 * s, x + 0.26 * s, hipY - 0.38 * s, x - 0.26 * s, hipY - 0.38 * s], o.coat);
  // body: rounded shoulders, in to the waist, out a little at the hips (or a dress flaring out)
  g.beginPath();
  if (o.dress) {
    g.moveTo(x - 0.15 * s, shY);
    g.quadraticCurveTo(x - 0.2 * s, shY - 0.02 * s, x - 0.2 * s, shY - 0.1 * s);
    g.lineTo(x - 0.14 * s, hipY + 0.1 * s);
    g.quadraticCurveTo(x - 0.3 * s, hipY - 0.2 * s, x - 0.3 * s, hipY - 0.32 * s);
    g.lineTo(x + 0.3 * s, hipY - 0.32 * s);
    g.quadraticCurveTo(x + 0.3 * s, hipY - 0.2 * s, x + 0.14 * s, hipY + 0.1 * s);
    g.lineTo(x + 0.2 * s, shY - 0.1 * s);
    g.quadraticCurveTo(x + 0.2 * s, shY - 0.02 * s, x + 0.15 * s, shY);
  } else {
    g.moveTo(x - 0.15 * s, shY);
    g.quadraticCurveTo(x - 0.22 * s, shY, x - 0.215 * s, shY - 0.1 * s);
    g.quadraticCurveTo(x - 0.15 * s, hipY + 0.25 * s, x - 0.17 * s, hipY - 0.04 * s);
    g.lineTo(x + 0.17 * s, hipY - 0.04 * s);
    g.quadraticCurveTo(x + 0.15 * s, hipY + 0.25 * s, x + 0.215 * s, shY - 0.1 * s);
    g.quadraticCurveTo(x + 0.22 * s, shY, x + 0.15 * s, shY);
  }
  g.closePath();
  g.fillStyle = top; g.fill();
  shade(g, x + 0.06 * s, hipY - 0.4 * s, shY + 0.05 * s);
  ink(g, 0.03);
  // a collar line, a belt
  if (!o.dress && !o.coat) line(g, x - 0.165 * s, hipY + 0.03 * s, x + 0.165 * s, hipY + 0.03 * s, 0.035 * s, 'rgba(0,0,0,0.25)', false);
  if (o.coat) line(g, x, shY - 0.05 * s, x, hipY - 0.3 * s, 0.01, INK, false);
  // arms: a rounded shoulder, upper arm, forearm, a hand
  const [aL, aR] = o.arms ?? [0.12, 0.12], [bL, bR] = o.bend ?? [0, 0];
  const hands: [number, number][] = [];
  for (const [side, a, b] of [[-1, aL, bL], [1, aR, bR]] as const) {
    const sx = x + side * 0.175 * s, sy = shY - 0.07 * s;
    const ex = sx + side * Math.sin(a) * 0.3 * s, ey = sy - Math.cos(a) * 0.3 * s;
    const a2 = a - b;
    const hx = ex + side * Math.sin(a2) * 0.27 * s, hy = ey - Math.cos(a2) * 0.27 * s;
    const sleeve = o.coat ?? top;
    limb(g, ex, ey, hx, hy, 0.11 * s, 0.09 * s, sleeve);
    limb(g, sx, sy, ex, ey, 0.13 * s, 0.11 * s, sleeve);
    circ(g, hx + side * Math.sin(a2) * 0.03 * s, hy - Math.cos(a2) * 0.03 * s, 0.055 * s, skin);
    hands.push([hx, hy]);
  }
  // neck and head
  const hx = x, hy = shY + 0.21 * s, r = 0.14 * s;
  limb(g, x, shY - 0.02 * s, x, shY + 0.08 * s, 0.085 * s, 0.085 * s, skin);
  const style = o.hairdo ?? 'short';
  if (style === 'long') { g.beginPath(); g.roundRect(hx - r * 1.12, hy - r * 1.7, r * 2.24, r * 2.1, [r, r, r * 0.4, r * 0.4]); g.fillStyle = hair; g.fill(); ink(g, 0.03); }
  if (style === 'wild') {
    const pts: number[] = [];
    for (let i = 0; i < 18; i++) { const t = (i / 18) * Math.PI * 2, rr = r * (i % 2 ? 1.25 : 1.75); pts.push(hx + Math.cos(t) * rr, hy + 0.02 + Math.sin(t) * rr * 0.9); }
    poly(g, pts, hair);
  }
  if (style === 'curly') for (let i = 0; i < 7; i++) { const t = Math.PI * (0.05 + i * 0.15); circ(g, hx + Math.cos(t) * r * 1.05, hy + Math.sin(t) * r * 1.05, r * 0.45, hair); }
  // ears, then the face (a little taller than wide, the chin a touch narrower)
  if (o.face !== 'b') for (const e of dir ? [-dir] : [-1, 1]) circ(g, hx + e * r * 0.95, hy - r * 0.05, r * 0.24, skin);
  g.beginPath(); g.ellipse(hx, hy - r * 0.04, r, r * 1.08, 0, 0, Math.PI * 2);
  g.fillStyle = o.face === 'b' ? hair : skin; g.fill();
  if (o.face !== 'b') shade(g, hx + r * 0.45, hy - r * 1.2, hy + r * 1.2, 0.12);
  ink(g, 0.03);
  if (o.face !== 'b') {
    if (style === 'short' || style === 'long' || style === 'bun' || style === 'cap') {
      // hair over the top, a fringe swept to one side
      g.beginPath(); g.arc(hx, hy + r * 0.05, r * 1.06, 0.1, Math.PI - 0.1);
      g.quadraticCurveTo(hx - r * 0.7, hy + r * 0.2, hx - r * 0.2, hy + r * 0.45);
      g.quadraticCurveTo(hx + r * 0.4, hy + r * 0.25, hx + r * 1.05, hy + r * 0.15);
      g.closePath(); g.fillStyle = hair; g.fill(); ink(g, 0.03);
    }
    if (style === 'bun') circ(g, hx, hy + r * 1.25, r * 0.45, hair);
    if (style === 'cap') { rect(g, hx - r * 1.05, hy + r * 0.35, r * 2.1, r * 0.55, '#d83a3a'); rect(g, hx + (o.face === 'l' ? -r * 1.85 : 0), hy + r * 0.3, r * 1.85, r * 0.15, '#d83a3a'); }
    const fx = dir * 0.5;
    // eyes with a glint, brows, a nose, cheeks, the mouth
    for (const e of dir ? [0.2] : [-0.38, 0.38]) {
      const ex = hx + (e + fx) * r, ey = hy - 0.02 * r;
      g.fillStyle = INK; g.beginPath(); g.ellipse(ex, ey, r * 0.1, r * 0.14, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ex - r * 0.03, ey + r * 0.05, r * 0.04, 0, Math.PI * 2); g.fill();
      line(g, ex - r * 0.14, ey + r * 0.27, ex + r * 0.14, ey + r * 0.3, 0.022, hair, false);
      g.fillStyle = 'rgba(240,90,110,0.35)'; g.beginPath(); g.arc(ex + (e < 0 ? -1 : 1) * r * 0.08, ey - r * 0.3, r * 0.13, 0, Math.PI * 2); g.fill();
    }
    line(g, hx + fx * r * 1.05, hy - r * 0.12, hx + fx * r * 1.05 + (dir || 1) * r * 0.06, hy - r * 0.26, 0.02, 'rgba(120,60,50,0.6)', false);
    const m = o.mouth ?? 'smile', mx = hx + fx * r * 0.8, my = hy - r * 0.5;
    g.beginPath();
    if (m === 'smile') g.arc(mx, my + r * 0.12, r * 0.26, Math.PI * 1.15, Math.PI * 1.85);
    else if (m === 'flat') { g.moveTo(mx - r * 0.2, my); g.lineTo(mx + r * 0.2, my); }
    else { g.ellipse(mx, my, r * (m === 'shout' ? 0.25 : 0.15), r * (m === 'shout' ? 0.2 : 0.22), 0, 0, Math.PI * 2); g.fillStyle = '#7a1a2a'; g.fill(); }
    g.strokeStyle = INK; g.lineWidth = 0.025; g.stroke();
  }
  return { l: hands[0], r: hands[1], head: [hx, hy] as [number, number], s };
}

function cat(g: G, x: number, y: number, c: string, sitting = true, flip = false) {
  const d = flip ? -1 : 1;
  if (sitting) {
    line(g, x - d * 0.12, y + 0.04, x - d * 0.24, y + 0.18, 0.04, c);
    ell(g, x, y + 0.12, 0.11, 0.13, c);
    circ(g, x + d * 0.03, y + 0.3, 0.085, c);
    poly(g, [x + d * 0.03 - 0.08, y + 0.33, x + d * 0.03 - 0.06, y + 0.42, x + d * 0.03 - 0.01, y + 0.37], c);
    poly(g, [x + d * 0.03 + 0.08, y + 0.33, x + d * 0.03 + 0.06, y + 0.42, x + d * 0.03 + 0.01, y + 0.37], c);
    g.fillStyle = INK; for (const e of [-0.03, 0.03]) { g.beginPath(); g.arc(x + d * 0.03 + e, y + 0.31, 0.012, 0, 7); g.fill(); }
  } else {
    ell(g, x, y + 0.12, 0.18, 0.08, c);
    line(g, x - d * 0.16, y + 0.14, x - d * 0.28, y + 0.26, 0.035, c);
    circ(g, x + d * 0.18, y + 0.2, 0.075, c);
    poly(g, [x + d * 0.13, y + 0.25, x + d * 0.14, y + 0.33, x + d * 0.19, y + 0.27], c);
    poly(g, [x + d * 0.22, y + 0.27, x + d * 0.25, y + 0.33, x + d * 0.26, y + 0.24], c);
    for (const lx of [-0.1, 0.1]) line(g, x + lx, y + 0.08, x + lx, y + 0.01, 0.035, c);
  }
}

function table(g: G, x0: number, x1: number, top: number, c: string, cloth?: string) {
  for (const lx of [x0 + 0.08, x1 - 0.08]) line(g, lx, 0.02, lx, top, 0.05, c);
  rect(g, x0, top - 0.06, x1 - x0, 0.07, c);
  if (cloth) poly(g, [x0 - 0.05, top + 0.01, x1 + 0.05, top + 0.01, x1 + 0.1, top - 0.3, x0 - 0.1, top - 0.3], cloth);
}
function chair(g: G, x: number, flip = false, c = '#8a5a3a') {
  const d = flip ? -1 : 1;
  line(g, x - 0.18, 0.02, x - 0.18, 0.45, 0.04, c); line(g, x + 0.18, 0.02, x + 0.18, 0.45, 0.04, c);
  rect(g, x - 0.22, 0.43, 0.44, 0.05, c);
  line(g, x - d * 0.2, 0.45, x - d * 0.22, 0.95, 0.05, c);
}
function flame(g: G, x: number, y: number, s: number) {
  glowDisc(g, x, y + s * 0.4, s * 1.4, 'rgba(255,190,80,0.55)');
  poly(g, [x - s * 0.35, y, x + s * 0.35, y, x + s * 0.12, y + s * 0.6, x, y + s * 1.2, x - s * 0.15, y + s * 0.55], '#ffb43a', false);
  poly(g, [x - s * 0.15, y, x + s * 0.15, y, x, y + s * 0.6], '#fff2a0', false);
}
function plant(g: G, x: number, s: number, pot = '#c86a3a') {
  for (let i = 0; i < 7; i++) {
    const a = -1.1 + i * 0.37, l = s * (0.7 + (i % 3) * 0.15);
    ell(g, x + Math.sin(a) * l * 0.6, s * 0.45 + Math.cos(a) * l * 0.55, s * 0.12, s * 0.3, i % 2 ? '#3a9a4a' : '#5ac05a', true, -a);
  }
  poly(g, [x - s * 0.22, 0.02, x + s * 0.22, 0.02, x + s * 0.28, s * 0.42, x - s * 0.28, s * 0.42], pot);
}
function boxes(g: G, x: number, y: number, w: number, h: number) {
  rect(g, x, y, w, h, '#c8945a');
  line(g, x + w / 2, y + h, x + w / 2, y + h - 0.12, 0.05, '#e8d08a', false);
}
function stripes(g: G, a: string, b: string, w = 0.25) {
  for (let x = 0; x < 3; x += w * 2) rect(g, x, 0, w, 3.2, b, false);
  void a;
}
function noteGlyph(g: G, x: number, y: number, c: string) {
  circ(g, x, y, 0.05, c, false); line(g, x + 0.045, y, x + 0.045, y + 0.2, 0.02, c, false); line(g, x + 0.045, y + 0.2, x + 0.12, y + 0.15, 0.02, c, false);
}

// ---- the scenes ---------------------------------------------------------------------------------

export const SCENES: WindowScene[] = [
  {
    id: 'lab', name: 'Mad scientist', wall: '#3f4c62', floor: '#2a2f3a', anim: [0, 0.03, 5, 0.6],
    back: (g) => {
      rect(g, 0.2, 1.6, 1.3, 0.9, '#2a4a3a'); // blackboard
      for (let i = 0; i < 4; i++) scribble(g, 0.3, 2.3 - i * 0.2, ['E=mc²?', '∫∂x≈!!', 'Δ+π→⚡', 'IT LIVES'][i], '#e8f0e8', 0.13);
      shelf(g, 1.8, 1.8, 1.1); shelf(g, 1.8, 2.4, 1.1);
      for (let i = 0; i < 4; i++) for (const y of [1.85, 2.45]) {
        const c = ['#7aff6a', '#c86aff', '#6ae8ff', '#ff6a9a'][(i + (y > 2 ? 2 : 0)) % 4];
        glowDisc(g, 1.95 + i * 0.27, y + 0.1, 0.18, c.replace('#', '#') + '66');
        circ(g, 1.95 + i * 0.27, y + 0.1, 0.08, c); rect(g, 1.93 + i * 0.27, y + 0.16, 0.04, 0.1, '#cde', false);
      }
    },
    front: (g) => {
      table(g, 0.2, 1.4, 0.85, '#5a6a7a');
      glowDisc(g, 0.6, 1.05, 0.5, 'rgba(120,255,100,0.5)');
      circ(g, 0.6, 1.0, 0.14, '#7aff6a'); rect(g, 0.56, 1.12, 0.08, 0.16, '#cde');
      for (let i = 0; i < 4; i++) circ(g, 0.55 + i * 0.05, 1.35 + i * 0.1, 0.03 + i * 0.01, '#bfffb0', false);
      line(g, 1.0, 0.9, 1.0, 1.3, 0.03, '#888'); circ(g, 1.0, 1.35, 0.06, '#ffd84a');
      const p = person(g, { x: 2.1, top: '#5a6a5a', legs: '#3a3a4a', coat: '#f4f4f0', hairdo: 'wild', hair: '#f2f2f2', arms: [2.5, 2.7], bend: [0.3, 0.2], mouth: 'open', skin: '#f2c8a0' });
      ell(g, p.head[0], p.head[1] + 0.02, 0.13, 0.05, '#2a2a3a'); // goggles
      circ(g, p.r[0], p.r[1] + 0.08, 0.09, '#c86aff'); glowDisc(g, p.r[0], p.r[1] + 0.08, 0.3, 'rgba(200,106,255,0.5)');
    },
  },
  {
    id: 'argue', name: 'A couple arguing', wall: '#f2c38a', floor: '#8a5a3c', anim: [0.05, 0.02, 6, 0],
    back: (g) => {
      g.save(); g.translate(0.8, 2.0); g.rotate(0.15); frame(g, -0.3, -0.25, 0.6, 0.5, '#5a8ad8', '#f6e05a'); g.restore();
      circ(g, 2.3, 2.3, 0.22, '#fff8e0'); line(g, 2.3, 2.3, 2.3, 2.45, 0.025, INK, false); line(g, 2.3, 2.3, 2.4, 2.3, 0.025, INK, false);
    },
    front: (g) => {
      const a = person(g, { x: 0.9, face: 'r', top: '#d84a6a', dress: true, hairdo: 'long', hair: '#6a3418', arms: [0.4, 1.7], bend: [0, -0.2], mouth: 'shout' });
      const b = person(g, { x: 2.1, face: 'l', top: '#4a8a5a', hairdo: 'short', hair: '#1a1a1a', skin: '#a86a48', arms: [2.3, 2.4], bend: [0.6, 0.6], mouth: 'shout' });
      for (const [hx, hy] of [a.head, b.head]) for (let i = 0; i < 3; i++) line(g, hx - 0.15 + i * 0.15, hy + 0.28, hx - 0.1 + i * 0.15, hy + 0.42, 0.03, '#e8283a', false);
      scribble(g, 1.3, 2.25, '#!?', '#e8283a', 0.3);
      for (let i = 0; i < 4; i++) poly(g, [1.4 + i * 0.12, 0.02, 1.48 + i * 0.12, 0.02, 1.45 + i * 0.12, 0.08], '#f8f8f8');
    },
  },
  {
    id: 'nosy', name: 'The nosy neighbour with binoculars', wall: '#9fb8d8', floor: '#6b5a4a', anim: [0.02, 0, 0.6, 0],
    back: (g) => {
      stripes(g, '#9fb8d8', '#8eaacc', 0.18);
      line(g, 2.5, 0.02, 2.5, 1.5, 0.04, '#444'); poly(g, [2.3, 1.45, 2.7, 1.45, 2.6, 1.75, 2.4, 1.75], '#f6e8a0');
      frame(g, 0.3, 1.8, 0.5, 0.6, '#e8d8b0', '#8a6a5a');
    },
    front: (g) => {
      chair(g, 1.5, false, '#6a4a8a');
      const p = person(g, { x: 1.5, y: 0, sit: true, top: '#c8a070', legs: '#5a5a7a', arms: [2.6, 2.6], bend: [2.2, 2.2], hairdo: 'bald', mouth: 'flat' });
      const [hx, hy] = p.head;
      rect(g, hx - 0.16, hy - 0.04, 0.32, 0.1, '#2a2a3a');
      circ(g, hx - 0.09, hy + 0.01, 0.075, '#3a3a5a'); circ(g, hx + 0.09, hy + 0.01, 0.075, '#3a3a5a');
      circ(g, hx - 0.09, hy + 0.01, 0.04, '#9ae0ff', false); circ(g, hx + 0.09, hy + 0.01, 0.04, '#9ae0ff', false);
      // the other gadget on the sill: a camera with a long lens
      table(g, 2.2, 2.9, 0.9, '#7a5a3a');
      rect(g, 2.35, 0.9, 0.2, 0.14, '#2a2a3a'); rect(g, 2.55, 0.93, 0.25, 0.08, '#3a3a4a');
      rect(g, 0.3, 0.9, 0.12, 0.13, '#fff'); // tea
    },
  },
  {
    id: 'disco', name: 'Living-room disco', wall: '#2b1d4d', floor: '#3a2a5a', anim: [0.1, 0.05, 7, 1],
    back: (g) => {
      for (const [c, a] of [['rgba(255,80,200,0.35)', -0.5], ['rgba(80,230,255,0.35)', 0], ['rgba(255,230,80,0.35)', 0.5]] as const) {
        poly(g, [1.5, 3.0, 1.5 + Math.sin(a) * 2 - 0.4, 0, 1.5 + Math.sin(a) * 2 + 0.4, 0], c, false);
      }
      line(g, 1.5, 3.2, 1.5, 2.95, 0.02, '#aaa', false);
      circ(g, 1.5, 2.8, 0.18, '#d8d8e8');
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) rect(g, 1.36 + i * 0.06, 2.68 + j * 0.06, 0.05, 0.05, '#fff', false);
    },
    front: (g) => {
      person(g, { x: 0.6, top: '#ff4a9a', dress: true, hairdo: 'bun', hair: '#2a1a0a', arms: [2.8, 1.2], bend: [0, -0.6], stride: 0.15, skin: '#8a5a3a' });
      person(g, { x: 1.5, top: '#f6e04a', legs: '#4a2a8a', hairdo: 'curly', hair: '#e86a2a', arms: [2.9, 2.9], stride: 0.2 });
      person(g, { x: 2.4, face: 'l', top: '#4ae8ff', hairdo: 'cap', arms: [0.4, 2.2], bend: [0, 1.2], stride: 0.12, skin: '#d8a070' });
    },
  },
  {
    id: 'cats', name: 'So many cats', wall: '#f5d7e6', floor: '#a07a5a', anim: [0, 0, 1, 0],
    back: (g) => {
      for (let i = 0; i < 3; i++) { rect(g, 0.3 + i * 0.9, 1.9, 0.5, 0.5, '#c9a25a'); rect(g, 0.35 + i * 0.9, 1.95, 0.4, 0.4, '#fff8f0', false); cat(g, 0.55 + i * 0.9, 1.97, ['#f6a04a', '#3a3a3a', '#d8d8d8'][i]); }
      shelf(g, 1.9, 1.4, 1.0); cat(g, 2.4, 1.45, '#f6a04a', false, true);
    },
    front: (g) => {
      rect(g, 0.9, 0.02, 1.2, 0.5, '#d86a8a'); rect(g, 0.8, 0.02, 0.18, 0.75, '#d86a8a'); rect(g, 2.02, 0.02, 0.18, 0.75, '#d86a8a'); rect(g, 0.98, 0.45, 1.04, 0.6, '#d86a8a');
      const p = person(g, { x: 1.5, y: 0, sit: true, top: '#a86ad8', dress: true, hairdo: 'bun', hair: '#d8d8d8', arms: [0.9, 0.9], bend: [1.8, 1.8] });
      line(g, p.l[0], p.l[1], p.r[0] + 0.05, p.r[1] + 0.12, 0.02, '#c8a070', false); circ(g, 1.5, 0.62, 0.08, '#e84a6a');
      cat(g, 0.4, 0, '#3a3a3a'); cat(g, 2.5, 0, '#f6a04a', true, true); cat(g, 1.15, 0.52, '#d8d8d8', true); cat(g, 2.75, 0, '#8a6a4a', false, true); cat(g, 1.6, 1.06, '#f6a04a', false);
    },
  },
  {
    id: 'birthday', name: 'Birthday party', wall: '#fff1a8', floor: '#c77a4a', anim: [0, 0.04, 5, 0.4],
    back: (g) => {
      const cs = ['#ff4a6a', '#4ac8ff', '#7ae84a', '#ffb43a'];
      for (let i = 0; i < 10; i++) poly(g, [i * 0.3, 2.9, i * 0.3 + 0.3, 2.9, i * 0.3 + 0.15, 2.65], cs[i % 4]);
      for (let i = 0; i < 3; i++) { line(g, 0.3 + i * 0.15, 1.6, 0.3 + i * 0.12, 2.1, 0.01, INK, false); ell(g, 0.3 + i * 0.12, 2.25, 0.13, 0.16, cs[i]); }
      for (let i = 0; i < 2; i++) { line(g, 2.6 + i * 0.15, 1.5, 2.55 + i * 0.2, 2.0, 0.01, INK, false); ell(g, 2.55 + i * 0.2, 2.15, 0.13, 0.16, cs[i + 2]); }
    },
    front: (g) => {
      const hats = (p: ReturnType<typeof person>, c: string) => poly(g, [p.head[0] - 0.1, p.head[1] + 0.1, p.head[0] + 0.1, p.head[1] + 0.1, p.head[0], p.head[1] + 0.42], c);
      hats(person(g, { x: 0.5, h: 1.25, top: '#7ae84a', hairdo: 'curly', hair: '#2a1a0a', skin: '#8a5a3a', arms: [2.7, 2.7], mouth: 'open' }), '#ff4a6a');
      hats(person(g, { x: 2.5, top: '#ff8a3a', hairdo: 'long', hair: '#e8c86a', arms: [2.6, 0.3], mouth: 'open' }), '#4ac8ff');
      table(g, 1.0, 2.0, 0.8, '#fff', '#ff9ac8');
      rect(g, 1.25, 0.81, 0.5, 0.25, '#fff4e0'); rect(g, 1.25, 1.0, 0.5, 0.06, '#ff6a9a', false);
      for (let i = 0; i < 4; i++) { rect(g, 1.32 + i * 0.12, 1.06, 0.03, 0.12, '#4ac8ff', false); flame(g, 1.335 + i * 0.12, 1.18, 0.06); }
    },
  },
  {
    id: 'band', name: 'Band practice', wall: '#5a4a3a', floor: '#3a2e26', anim: [0, 0.05, 9, 0],
    back: (g) => {
      for (let x = 0; x < 3; x += 0.2) for (let y = 0.1; y < 3.2; y += 0.2) rect(g, x, y, 0.18, 0.18, (x * 5 + y * 5) % 2 < 1 ? '#6a5a48' : '#5e4e3e', false);
      rect(g, 2.2, 0.02, 0.7, 1.4, '#2a2a2a'); for (let i = 0; i < 2; i++) circ(g, 2.55, 0.4 + i * 0.65, 0.25, '#4a4a4a');
      rect(g, 0.3, 1.8, 0.6, 0.85, '#e84a3a'); scribble(g, 0.35, 2.3, 'GIG!', '#fff', 0.2);
    },
    front: (g) => {
      person(g, { x: 0.9, y: 0, sit: true, top: '#2a2a2a', hairdo: 'long', hair: '#1a1a1a', arms: [1.6, 1.0], bend: [0.6, 0.2] });
      circ(g, 0.9, 0.35, 0.3, '#e8e8f0'); circ(g, 0.9, 0.35, 0.22, '#c83a3a', false);
      ell(g, 0.45, 0.7, 0.16, 0.06, '#e8c84a'); ell(g, 1.35, 0.75, 0.16, 0.06, '#e8c84a');
      const p = person(g, { x: 2.0, top: '#4a8ad8', hairdo: 'wild', hair: '#e84a9a', arms: [0.9, 0.6], bend: [1.3, 1.2], stride: 0.2, mouth: 'open' });
      ell(g, p.r[0] - 0.1, p.r[1] - 0.05, 0.2, 0.14, '#e8283a', true, 0.4); line(g, p.r[0] - 0.05, p.r[1], p.l[0] - 0.2, p.l[1] + 0.3, 0.05, '#8a5a3a');
    },
  },
  {
    id: 'yoga', name: 'Yoga', wall: '#d9f0e0', floor: '#c9a77a', anim: [0, 0.01, 1, 0],
    back: (g) => {
      circ(g, 1.5, 2.2, 0.45, '#f6c8a0'); circ(g, 1.5, 2.2, 0.3, '#f6a0a0', false); circ(g, 1.5, 2.2, 0.15, '#fff0d0', false);
      shelf(g, 0.2, 1.6, 0.7); for (let i = 0; i < 3; i++) circ(g, 0.3 + i * 0.25, 1.75, 0.09, '#5ac05a');
    },
    front: (g) => {
      rect(g, 0.5, 0.0, 2.0, 0.05, '#6ad8c8');
      person(g, { x: 1.5, top: '#f6a0c8', legs: '#6a4ad8', hairdo: 'bun', hair: '#2a1a0a', arms: [1.57, 1.57], stride: 0.5, skin: '#c88a60', mouth: 'flat' });
      plant(g, 2.7, 0.9);
    },
  },
  {
    id: 'gamer', name: 'Up all night gaming', wall: '#1d2040', floor: '#2a2a3a', anim: [0, 0, 3, 1],
    back: (g) => {
      glowDisc(g, 1.5, 1.6, 1.4, 'rgba(90,200,255,0.4)');
      rect(g, 0.55, 1.1, 1.9, 1.15, '#101020');
      rect(g, 0.62, 1.17, 1.76, 1.01, '#5ac8ff', false);
      rect(g, 0.62, 1.17, 1.76, 0.25, '#4ad86a', false);
      for (let i = 0; i < 3; i++) rect(g, 0.8 + i * 0.5, 1.5 + (i % 2) * 0.25, 0.3, 0.08, '#c86a3a', false);
      rect(g, 1.0, 1.42, 0.1, 0.16, '#ff4a6a', false);
      for (let i = 0; i < 12; i++) rect(g, i * 0.25, 3.05, 0.2, 0.05, ['#ff4ad8', '#4ae8ff', '#f6e04a'][i % 3], false);
    },
    front: (g) => {
      table(g, 0.4, 2.6, 0.75, '#3a3a4a');
      rect(g, 1.15, 0.02, 0.7, 0.45, '#2a2a3a');
      poly(g, [1.1, 0.45, 1.9, 0.45, 1.85, 1.5, 1.15, 1.5], '#e8283a');
      circ(g, 1.5, 1.6, 0.14, '#3a2418'); g.beginPath(); g.arc(1.5, 1.62, 0.17, 0.2, Math.PI - 0.2); ink(g, 0.05);
      for (let i = 0; i < 3; i++) rect(g, 0.55 + i * 0.12, 0.76, 0.08, 0.16, ['#7aff3a', '#ff3a9a', '#3ad8ff'][i]);
      rect(g, 2.1, 0.76, 0.4, 0.05, '#c8945a');
    },
  },
  {
    id: 'painter', name: "An artist's studio", wall: '#f6f0e6', floor: '#9a8a7a', anim: [0.02, 0, 1.5, 0],
    back: (g) => {
      for (const [x, y, w, h, a, b] of [[0.2, 1.7, 0.7, 0.9, '#3a5ad8', '#f6e04a'], [1.1, 2.0, 0.5, 0.6, '#e84a3a', '#2a2a2a'], [1.8, 1.6, 0.9, 1.0, '#f6a04a', '#4ac8a0']] as const) frame(g, x, y, w, h, a, b);
    },
    front: (g) => {
      for (const [x, c] of [[0.5, '#e84a3a'], [1.0, '#3a8ad8'], [2.6, '#f6c83a']] as const) ell(g, x, 0.02, 0.15, 0.03, c, false);
      line(g, 0.7, 0.02, 0.95, 1.6, 0.04, '#8a5a3a'); line(g, 1.45, 0.02, 1.15, 1.6, 0.04, '#8a5a3a'); line(g, 1.05, 0.02, 1.05, 1.2, 0.04, '#8a5a3a');
      rect(g, 0.6, 0.85, 0.9, 0.75, '#fff');
      circ(g, 0.85, 1.3, 0.15, '#e84a3a', false); poly(g, [1.0, 0.95, 1.4, 0.95, 1.2, 1.45], '#3a8ad8', false); rect(g, 0.7, 0.95, 0.3, 0.1, '#f6c83a', false);
      const p = person(g, { x: 2.1, face: 'l', top: '#e8e0d0', legs: '#3a4a8a', hairdo: 'short', hair: '#8a3a1a', arms: [2.0, 0.6], bend: [0.6, 1.2] });
      ell(g, p.head[0], p.head[1] + 0.12, 0.16, 0.05, '#2a2a3a'); circ(g, p.head[0] + 0.02, p.head[1] + 0.17, 0.03, '#2a2a3a');
      line(g, p.l[0], p.l[1], p.l[0] - 0.2, p.l[1] + 0.1, 0.025, '#8a5a3a'); circ(g, p.l[0] - 0.22, p.l[1] + 0.11, 0.025, '#e84a3a');
      ell(g, p.r[0], p.r[1], 0.15, 0.1, '#e8c88a'); for (let i = 0; i < 3; i++) circ(g, p.r[0] - 0.07 + i * 0.07, p.r[1] + 0.03, 0.025, ['#e84a3a', '#3a8ad8', '#f6c83a'][i], false);
    },
  },
  {
    id: 'chef', name: 'Flambé gone big', wall: '#e8f4f8', floor: '#c0c8cc', anim: [0, 0.02, 6, 0.8],
    back: (g) => {
      for (let x = 0; x < 3; x += 0.2) for (let y = 0.1; y < 1.6; y += 0.2) rect(g, x, y, 0.2, 0.2, '#e8f4f8', true);
      line(g, 0.2, 2.5, 2.8, 2.5, 0.04, '#888', false);
      for (let i = 0; i < 4; i++) { line(g, 0.5 + i * 0.6, 2.5, 0.5 + i * 0.6, 2.3, 0.02, '#555', false); circ(g, 0.5 + i * 0.6, 2.12, 0.16, '#3a3a3a'); }
    },
    front: (g) => {
      rect(g, 0.2, 0.02, 1.6, 0.9, '#d8dce0'); rect(g, 0.3, 0.15, 1.4, 0.5, '#2a2a2a', true);
      rect(g, 0.5, 0.92, 0.7, 0.08, '#3a3a3a'); line(g, 1.2, 0.97, 1.55, 1.02, 0.05, '#3a3a3a');
      flame(g, 0.85, 1.0, 0.55);
      const p = person(g, { x: 2.3, face: 'l', top: '#fff', coat: '#fff', legs: '#3a3a4a', arms: [2.5, 2.4], bend: [0, 0], mouth: 'open', hairdo: 'bald' });
      rect(g, p.head[0] - 0.13, p.head[1] + 0.08, 0.26, 0.12, '#fff'); ell(g, p.head[0], p.head[1] + 0.27, 0.17, 0.11, '#fff');
    },
  },
  {
    id: 'ghost', name: 'Something in the old flat', wall: '#4a5a6a', floor: '#4a3a30', anim: [0.08, 0.1, 1.5, 0.3],
    back: (g) => {
      g.save(); g.translate(1.5, 2.0); g.rotate(-0.2); frame(g, -0.3, -0.35, 0.6, 0.7, '#2a2a3a', '#d8d0c0'); g.restore();
      g.strokeStyle = '#c8d0d8'; g.lineWidth = 0.012;
      for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(0, 3.2); g.lineTo(Math.cos(i * 0.35) * 0.7, 3.2 - Math.sin(i * 0.35) * 0.7); g.stroke(); }
      for (const r of [0.25, 0.45, 0.65]) { g.beginPath(); g.arc(0, 3.2, r, -1.4, 0); g.stroke(); }
    },
    front: (g) => {
      poly(g, [0.2, 0.02, 1.0, 0.02, 1.05, 0.8, 0.6, 1.0, 0.15, 0.8], '#d8d8d0');
      glowDisc(g, 2.0, 1.2, 0.8, 'rgba(200,230,255,0.4)');
      g.beginPath(); g.moveTo(1.6, 0.4); g.quadraticCurveTo(1.55, 1.7, 2.0, 1.75); g.quadraticCurveTo(2.45, 1.7, 2.4, 0.4);
      for (let i = 0; i < 4; i++) g.lineTo(2.3 - i * 0.2, i % 2 ? 0.4 : 0.52);
      g.closePath(); g.fillStyle = '#f4f8ff'; g.fill(); ink(g);
      ell(g, 1.9, 1.35, 0.05, 0.08, INK, false); ell(g, 2.1, 1.35, 0.05, 0.08, INK, false); ell(g, 2.0, 1.1, 0.06, 0.09, INK, false);
    },
  },
  {
    id: 'treadmill', name: 'Treadmill marathon', wall: '#cde8ff', floor: '#7a7a8a', anim: [0, 0.04, 10, 0],
    back: (g) => {
      rect(g, 0.4, 1.7, 0.7, 0.9, '#2a2a4a'); poly(g, [0.8, 2.5, 0.6, 2.1, 0.75, 2.1, 0.65, 1.8, 0.95, 2.2, 0.8, 2.2], '#f6e04a', false);
      circ(g, 2.3, 2.3, 0.2, '#fff'); line(g, 2.3, 2.3, 2.38, 2.42, 0.02, INK, false);
    },
    front: (g) => {
      poly(g, [0.6, 0.02, 2.4, 0.02, 2.4, 0.2, 0.6, 0.14], '#3a3a4a');
      line(g, 2.3, 0.2, 2.15, 1.2, 0.05, '#5a5a6a'); rect(g, 1.95, 1.15, 0.35, 0.15, '#4ae86a');
      person(g, { x: 1.5, y: 0.17, face: 'r', top: '#ff6a3a', legs: '#2a2a48', hairdo: 'short', hair: '#e8c86a', arms: [0.8, 0.9], bend: [1.4, 1.5], stride: 0.25, mouth: 'open' });
      for (let i = 0; i < 3; i++) ell(g, 1.25 + i * 0.07, 1.9 - i * 0.08, 0.02, 0.035, '#6ac8ff', false);
    },
  },
  {
    id: 'opera', name: 'Aria practice', wall: '#7a1f3d', floor: '#4a2a20', anim: [0.01, 0.02, 2, 0],
    back: (g) => {
      frame(g, 0.3, 1.8, 0.6, 0.8, '#3a2a1a', '#e8c86a'); frame(g, 2.1, 1.8, 0.6, 0.8, '#1a2a3a', '#e8e0d0');
      for (let i = 0; i < 6; i++) noteGlyph(g, 1.0 + i * 0.2, 2.2 + Math.sin(i) * 0.25, '#f6e0a0');
    },
    front: (g) => {
      poly(g, [0.15, 0.7, 1.3, 0.7, 1.25, 1.0, 0.6, 1.25, 0.15, 1.0], '#1a1a22'); for (const x of [0.3, 1.1]) line(g, x, 0.02, x, 0.7, 0.05, '#1a1a22');
      rect(g, 0.3, 0.7, 0.9, 0.06, '#f8f8f8', false);
      person(g, { x: 0.75, y: 0, sit: true, face: 'b', top: '#1a1a2a', hairdo: 'short', hair: '#c8c8c8' });
      person(g, { x: 2.1, h: 1.75, face: 'l', top: '#e8b83a', dress: true, hairdo: 'bun', hair: '#2a1a0a', arms: [1.9, 2.1], bend: [-0.3, -0.3], mouth: 'open', skin: '#e8b090' });
      for (let i = 0; i < 3; i++) noteGlyph(g, 1.5 - i * 0.2, 2.0 + i * 0.15, '#fff');
    },
  },
  {
    id: 'jungle', name: 'Houseplant jungle', wall: '#cfe8b0', floor: '#7a5a3a', anim: [0.02, 0, 1.2, 0],
    back: (g) => {
      for (let i = 0; i < 40; i++) { const x = (i * 0.618 % 1) * 3, y = 0.4 + ((i * 0.377) % 1) * 2.8; ell(g, x, y, 0.12, 0.3, i % 3 ? '#4aa84a' : '#6ac85a', true, i); }
    },
    front: (g) => {
      plant(g, 0.5, 1.5); plant(g, 2.7, 1.0, '#e8e0d0');
      const p = person(g, { x: 1.6, face: 'l', top: '#e8d84a', legs: '#5a7a3a', hairdo: 'curly', hair: '#3a2418', skin: '#8a5a3a', arms: [1.4, 0.2] });
      poly(g, [p.l[0] + 0.05, p.l[1] - 0.1, p.l[0] - 0.25, p.l[1] - 0.1, p.l[0] - 0.25, p.l[1] + 0.12, p.l[0] + 0.05, p.l[1] + 0.12], '#4ac8d8');
      line(g, p.l[0] - 0.25, p.l[1] + 0.05, p.l[0] - 0.5, p.l[1] + 0.12, 0.03, '#4ac8d8');
      for (let i = 0; i < 4; i++) ell(g, p.l[0] - 0.53 - i * 0.03, p.l[1] + 0.05 - i * 0.1, 0.015, 0.03, '#6ae8ff', false);
      ell(g, 2.75, 1.5, 0.1, 0.14, '#e8283a'); circ(g, 2.78, 1.68, 0.07, '#e8283a'); poly(g, [2.84, 1.7, 2.92, 1.66, 2.84, 1.63], '#f6d83a');
    },
  },
  {
    id: 'trains', name: 'The model railway', wall: '#e0d0b0', floor: '#7a6a5a', anim: [0, 0, 1, 0],
    back: (g) => {
      shelf(g, 0.2, 2.0, 2.6); for (let i = 0; i < 6; i++) boxes(g, 0.3 + i * 0.42, 2.05, 0.35, 0.3 + (i % 2) * 0.1);
      rect(g, 0.6, 1.0, 1.0, 0.7, '#f8f0d8'); for (let i = 0; i < 3; i++) line(g, 0.7, 1.15 + i * 0.2, 1.5, 1.2 + i * 0.18, 0.02, '#3a8ad8', false);
    },
    front: (g) => {
      table(g, 0.2, 2.8, 0.8, '#7a5a3a');
      ell(g, 0.8, 0.82, 0.4, 0.2, '#5ab84a'); ell(g, 2.2, 0.82, 0.3, 0.25, '#4aa84a');
      line(g, 0.3, 0.86, 2.7, 0.86, 0.02, '#5a5a5a', false);
      rect(g, 1.2, 0.86, 0.12, 0.07, '#e8283a'); rect(g, 1.33, 0.86, 0.1, 0.06, '#3a5ad8'); rect(g, 1.44, 0.86, 0.1, 0.06, '#f6c83a');
      const p = person(g, { x: 2.0, face: 'l', top: '#8a6a4a', legs: '#4a4a5a', hairdo: 'cap', arms: [1.9, 0.3], bend: [0.6, 0], mouth: 'smile' });
      circ(g, p.l[0] - 0.06, p.l[1] - 0.05, 0.07, '#bfe8ff'); line(g, p.l[0], p.l[1], p.l[0] - 0.02, p.l[1] - 0.01, 0.02, '#5a3a1a', false);
    },
  },
  {
    id: 'stargazer', name: 'Stargazer at the window', wall: '#22284a', floor: '#3a3040', anim: [0, 0, 1, 0],
    back: (g) => {
      rect(g, 0.3, 1.5, 1.0, 1.1, '#101830'); for (let i = 0; i < 14; i++) circ(g, 0.38 + ((i * 0.61) % 1) * 0.85, 1.6 + ((i * 0.37) % 1) * 0.9, 0.015, '#fff', false);
      circ(g, 2.2, 2.2, 0.35, '#f0f0d8'); circ(g, 2.1, 2.3, 0.06, '#c8c8b0', false); circ(g, 2.3, 2.1, 0.08, '#c8c8b0', false);
    },
    front: (g) => {
      for (const dx of [-0.25, 0, 0.25]) line(g, 1.4, 0.9, 1.4 + dx, 0.02, 0.03, '#888');
      g.save(); g.translate(1.4, 0.95); g.rotate(0.6); rect(g, -0.6, -0.08, 1.2, 0.16, '#e8e8f0'); rect(g, 0.55, -0.1, 0.12, 0.2, '#3a5ad8'); g.restore();
      person(g, { x: 2.2, face: 'l', top: '#4a3a8a', legs: '#2a2a48', hairdo: 'long', hair: '#c83a1a', arms: [1.7, 0.4], bend: [0.3, 0] });
    },
  },
  {
    id: 'pillows', name: 'Pillow fight', wall: '#bfe0ff', floor: '#c09060', anim: [0.04, 0.08, 7, 0],
    back: (g) => {
      rect(g, 0.2, 0.02, 1.4, 0.45, '#5a7ad8'); rect(g, 0.2, 0.02, 0.1, 0.9, '#8a5a3a');
      rect(g, 2.0, 1.8, 0.6, 0.8, '#f6e04a'); circ(g, 2.3, 2.2, 0.2, '#e84a3a', false);
    },
    front: (g) => {
      const a = person(g, { x: 0.9, h: 1.25, face: 'r', top: '#ff8ac8', hairdo: 'long', hair: '#f6c84a', arms: [2.8, 1.6], mouth: 'open' });
      ell(g, a.l[0], a.l[1] + 0.12, 0.25, 0.15, '#fff', true, 0.3);
      const b = person(g, { x: 2.1, h: 1.15, face: 'l', top: '#7ae84a', hairdo: 'curly', hair: '#2a1a0a', skin: '#8a5a3a', arms: [1.0, 2.9], mouth: 'open' });
      ell(g, b.r[0], b.r[1] + 0.12, 0.25, 0.15, '#fff8e8', true, -0.3);
      for (let i = 0; i < 14; i++) ell(g, 0.4 + ((i * 0.618) % 1) * 2.2, 0.6 + ((i * 0.41) % 1) * 1.8, 0.05, 0.02, '#fff', true, i);
    },
  },
  {
    id: 'magic', name: 'The magician rehearses', wall: '#30204a', floor: '#4a2a5a', anim: [0, 0.02, 3, 0.5],
    back: (g) => {
      poly(g, [0, 0, 0.6, 0, 0.4, 3.2, 0, 3.2], '#b8283a'); poly(g, [3, 0, 2.4, 0, 2.6, 3.2, 3, 3.2], '#b8283a');
      for (let i = 0; i < 9; i++) scribble(g, 0.7 + ((i * 0.618) % 1) * 1.6, 1.0 + ((i * 0.37) % 1) * 2.0, '✦', '#f6e04a', 0.15);
    },
    front: (g) => {
      table(g, 1.6, 2.6, 0.8, '#2a2a3a', '#4a2a8a');
      rect(g, 1.9, 0.8, 0.4, 0.3, '#1a1a22'); ell(g, 2.1, 1.1, 0.25, 0.04, '#1a1a22');
      ell(g, 2.1, 1.22, 0.12, 0.1, '#fff'); ell(g, 2.05, 1.38, 0.035, 0.12, '#fff'); ell(g, 2.15, 1.38, 0.035, 0.12, '#fff');
      g.fillStyle = INK; g.beginPath(); g.arc(2.07, 1.23, 0.015, 0, 7); g.arc(2.13, 1.23, 0.015, 0, 7); g.fill();
      const p = person(g, { x: 1.0, face: 'r', top: '#1a1a22', coat: '#6a1a3a', legs: '#1a1a22', hairdo: 'bald', arms: [0.3, 2.0], bend: [0, 0.4], mouth: 'smile' });
      rect(g, p.head[0] - 0.12, p.head[1] + 0.1, 0.24, 0.3, '#1a1a22'); rect(g, p.head[0] - 0.2, p.head[1] + 0.08, 0.4, 0.04, '#1a1a22');
      line(g, p.r[0], p.r[1], p.r[0] + 0.25, p.r[1] + 0.15, 0.03, '#1a1a22'); glowDisc(g, p.r[0] + 0.28, p.r[1] + 0.17, 0.2, 'rgba(255,240,120,0.8)');
    },
  },
  {
    id: 'dinner', name: 'Candlelit dinner', wall: '#5a2a3a', floor: '#3a2028', anim: [0, 0, 1, 0.5],
    back: (g) => {
      frame(g, 1.1, 1.8, 0.8, 0.6, '#c84a6a', '#f6d0a0');
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) circ(g, 2.4 + i * 0.15, 0.9 + j * 0.15, 0.06, '#5a1a2a');
    },
    front: (g) => {
      chair(g, 0.75, false, '#5a3a2a'); chair(g, 2.25, true, '#5a3a2a');
      person(g, { x: 0.75, y: 0, sit: true, face: 'r', top: '#1a1a3a', hairdo: 'short', hair: '#1a1a1a', skin: '#a86a48', arms: [0.9, 0.8], bend: [1.2, 1.2] });
      person(g, { x: 2.25, y: 0, sit: true, face: 'l', top: '#c8283a', dress: true, hairdo: 'long', hair: '#3a1a0a', arms: [0.9, 0.7], bend: [1.2, 1.4] });
      table(g, 1.1, 1.9, 0.78, '#5a3a2a', '#fff');
      for (const x of [1.35, 1.65]) { rect(g, x - 0.025, 0.79, 0.05, 0.22, '#fff8e0'); flame(g, x, 1.01, 0.07); }
      scribble(g, 1.42, 1.45, '♥', '#ff6a8a', 0.25);
    },
  },
  {
    id: 'boxer', name: 'Training for the big fight', wall: '#c8b8a0', floor: '#6a5a4a', anim: [0.05, 0.02, 7, 0],
    back: (g) => {
      for (let y = 0; y < 3.2; y += 0.16) for (let x = (y * 6.25) % 2 < 1 ? 0 : -0.15; x < 3; x += 0.3) rect(g, x, y, 0.28, 0.14, '#b85a3a', false);
      rect(g, 2.1, 1.7, 0.6, 0.9, '#f6e8c8'); scribble(g, 2.18, 2.3, 'FIGHT', '#c8283a', 0.13); circ(g, 2.4, 1.95, 0.15, '#3a3a3a', false);
    },
    front: (g) => {
      line(g, 0.8, 3.2, 0.8, 2.2, 0.02, '#666', false);
      g.beginPath(); g.roundRect(0.6, 0.9, 0.4, 1.3, 0.15); g.fillStyle = '#c8283a'; g.fill(); ink(g);
      const p = person(g, { x: 1.7, face: 'l', top: '#fff', legs: '#3a5ad8', hairdo: 'short', hair: '#1a1a1a', skin: '#6a3a20', arms: [1.6, 0.9], bend: [0, 1.6], stride: 0.2, mouth: 'flat' });
      circ(g, p.l[0], p.l[1], 0.09, '#e8283a'); circ(g, p.r[0], p.r[1], 0.09, '#e8283a');
    },
  },
  {
    id: 'moving', name: 'Moving day', wall: '#f0ece4', floor: '#b0906a', anim: [0.03, 0, 2, 0],
    back: (g) => {
      rect(g, 0.3, 1.7, 0.6, 0.8, '#fbf8f2', false); rect(g, 1.4, 1.9, 0.4, 0.5, '#fbf8f2', false); rect(g, 2.2, 1.6, 0.5, 0.9, '#fbf8f2', false);
      line(g, 1.5, 3.2, 1.5, 2.85, 0.015, '#555', false); circ(g, 1.5, 2.8, 0.06, '#fff8c0');
    },
    front: (g) => {
      boxes(g, 0.2, 0.02, 0.6, 0.45); boxes(g, 0.25, 0.47, 0.5, 0.4); boxes(g, 0.3, 0.87, 0.4, 0.35);
      boxes(g, 2.3, 0.02, 0.55, 0.5); plant(g, 2.55, 0.6);
      const p = person(g, { x: 1.5, top: '#6a8a5a', legs: '#4a4a6a', hairdo: 'cap', arms: [0.7, 0.7], bend: [1.6, 1.6], stride: 0.18, mouth: 'flat' });
      boxes(g, 1.15, p.l[1] - 0.05, 0.7, 0.55);
      line(g, 1.35, p.l[1] + 0.25, 1.55, p.l[1] + 0.3, 0.02, INK, false);
    },
  },
  {
    id: 'dogtv', name: 'The dog has the remote', wall: '#e8c8a0', floor: '#6a4a3a', anim: [0, 0, 4, 1],
    back: (g) => {
      frame(g, 0.4, 1.9, 0.5, 0.5, '#5ab8e8', '#f6e8c0'); frame(g, 2.1, 1.9, 0.5, 0.5, '#e8a05a', '#5a3a2a');
      line(g, 1.5, 2.4, 1.5, 2.6, 0.015, INK, false); poly(g, [1.3, 2.35, 1.7, 2.35, 1.5, 2.1], '#c8a070');
    },
    front: (g) => {
      glowDisc(g, 1.5, 1.0, 1.3, 'rgba(120,170,255,0.35)');
      rect(g, 0.5, 0.02, 2.0, 0.45, '#5a8a6a'); rect(g, 0.4, 0.02, 0.2, 0.75, '#5a8a6a'); rect(g, 2.4, 0.02, 0.2, 0.75, '#5a8a6a'); rect(g, 0.6, 0.45, 1.8, 0.55, '#5a8a6a');
      // the dog, sitting up like a person
      ell(g, 1.5, 0.75, 0.26, 0.32, '#c88a4a');
      circ(g, 1.5, 1.2, 0.2, '#c88a4a'); ell(g, 1.5, 1.12, 0.11, 0.08, '#e8c8a0');
      ell(g, 1.32, 1.25, 0.07, 0.16, '#8a5a2a', true, 0.3); ell(g, 1.68, 1.25, 0.07, 0.16, '#8a5a2a', true, -0.3);
      g.fillStyle = INK; for (const e of [-0.07, 0.07]) { g.beginPath(); g.arc(1.5 + e, 1.25, 0.022, 0, 7); g.fill(); } circ(g, 1.5, 1.15, 0.03, INK, false);
      ell(g, 1.75, 0.8, 0.09, 0.06, '#c88a4a'); rect(g, 1.78, 0.78, 0.08, 0.18, '#2a2a3a');
      ell(g, 0.95, 0.55, 0.22, 0.08, '#e8283a'); for (let i = 0; i < 6; i++) circ(g, 0.8 + i * 0.06, 0.62 + (i % 2) * 0.03, 0.035, '#fff8d0');
    },
  },
  {
    id: 'office', name: 'Still at work at 3 a.m.', wall: '#d0d8e0', floor: '#5a6070', anim: [0, 0.015, 1.5, 0.2],
    back: (g) => {
      rect(g, 0.3, 1.5, 1.3, 0.9, '#fff');
      line(g, 0.4, 1.6, 0.8, 1.9, 0.03, '#3a8ad8', false); line(g, 0.8, 1.9, 1.1, 1.75, 0.03, '#3a8ad8', false); line(g, 1.1, 1.75, 1.5, 2.3, 0.03, '#e8283a', false);
      circ(g, 2.3, 2.2, 0.22, '#fff'); line(g, 2.3, 2.2, 2.38, 2.28, 0.025, INK, false); line(g, 2.3, 2.2, 2.3, 2.34, 0.02, INK, false);
    },
    front: (g) => {
      table(g, 0.3, 2.7, 0.75, '#8a8a9a');
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3 + (i % 3) * 2; j++) rect(g, 0.4 + i * 0.25 + (j % 2) * 0.02, 0.76 + j * 0.06, 0.2, 0.06, '#fff');
      line(g, 2.5, 0.76, 2.4, 1.2, 0.03, '#3a3a4a'); poly(g, [2.25, 1.2, 2.5, 1.25, 2.45, 1.05], '#3a8a5a'); glowDisc(g, 2.3, 1.0, 0.4, 'rgba(255,240,180,0.55)');
      person(g, { x: 1.8, y: 0, sit: true, face: 'b', top: '#e8e8f0', legs: '#3a3a4a', hairdo: 'short', hair: '#3a2418', arms: [1.6, 1.4], bend: [1.9, 1.7], h: 1.55 });
      for (let i = 0; i < 3; i++) { rect(g, 2.05 + i * 0.12, 0.76, 0.09, 0.12, ['#fff', '#e85a3a', '#5a8ad8'][i]); }
      scribble(g, 1.9, 1.75, 'z', '#5a6a8a', 0.16); scribble(g, 2.05, 1.9, 'Z', '#5a6a8a', 0.2);
    },
  },
];

let atlas: THREE.Texture | null = null;
let animTable: THREE.Vector4[] | null = null;

/** the scene atlas (built once): back layers in rows 0..2, front layers in rows 3..5 */
export function sceneAtlas(): THREE.Texture {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = CELL * COLS; c.height = CELL * ROWS;
  const g = c.getContext('2d')!;
  SCENES.forEach((sc, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    for (const layer of [0, 1]) {
      const ox = col * CELL, oy = (row + layer * 3) * CELL;
      g.save();
      g.beginPath(); g.rect(ox, oy, CELL, CELL); g.clip();
      g.setTransform(SX, 0, 0, -SY, ox, oy + CELL);
      if (layer === 0) {
        rect(g, -0.1, -0.1, 3.2, 3.4, sc.wall, false);
        sc.back?.(g);
        // the floor colour lives in the bottom strip, a skirting board to the eye
        rect(g, -0.1, -0.1, 3.2, 0.16, sc.floor, false);
        // and the wall colour in the top-left corner, kept clean for the shader to read
        rect(g, -0.1, 3.08, 0.16, 0.2, sc.wall, false);
      } else sc.front(g);
      g.restore();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  atlas = t;
  return t;
}

/** per-scene motion for the shader: sway, bob, speed, flicker */
export function sceneAnims(): THREE.Vector4[] {
  return (animTable ??= SCENES.map((s) => new THREE.Vector4(...(s.anim ?? [0, 0, 1, 0]))));
}

export const SCENE_COUNT = SCENES.length;
export const SCENE_ATLAS = { cols: COLS, rows: ROWS };
