import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { GAME_TITLE } from "../config";

// Procedural canvas textures: court paint, graffiti pieces, windows, posters.

export const FONT_TAG = '"Permanent Marker", "Marker Felt", cursive';
export const FONT_BLOCK = '"Bungee", "Impact", sans-serif';
export const FONT_MONO = '"Rubik Mono One", "Arial Black", sans-serif';
export const FONT_JP = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif';

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function toTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean; aniso?: number } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = opts.aniso ?? 8; // floor art is seen at grazing angles
  t.needsUpdate = true;
  return t;
}

export const PALETTES = [
  ['#ff2e88', '#ffd400', '#1a0f3d', '#ffffff'],
  ['#1ee3ff', '#7a2cff', '#14082b', '#fffbe0'],
  ['#ff6a00', '#ffe600', '#2b0a3d', '#ffffff'],
  ['#5cff6a', '#00b3ff', '#0d1a2b', '#ffffff'],
  ['#ff3d3d', '#ff9de0', '#2a0a1a', '#fff2f2'],
  ['#c6ff00', '#ff00c8', '#1b0033', '#ffffff'],
];

/** Spray-paint haze blobs. */
function haze(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.22;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * A graffiti "piece": layered bubble lettering with 3D drop, outline, fill gradient,
 * highlights, drips and spray haze. Returns a transparent canvas.
 */
export function graffitiPiece(word: string, seed: number, w = 1024, h = 512, font: 'tag' | 'block' = 'tag'): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const pal = PALETTES[Math.floor(rnd() * PALETTES.length)];
  const [c, ctx] = canvas(w, h);
  const [fillA, fillB, ink, hi] = pal;

  haze(ctx, w * 0.5, h * 0.52, w * 0.48, fillB, 0.28);
  haze(ctx, w * (0.2 + rnd() * 0.2), h * 0.4, w * 0.25, fillA, 0.25);

  const fam = font === 'tag' ? FONT_TAG : FONT_BLOCK;
  let size = h * 0.56;
  ctx.font = `${size}px ${fam}`;
  const measured = ctx.measureText(word).width;
  if (measured > w * 0.86) size *= (w * 0.86) / measured;
  ctx.font = `${size}px ${fam}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const cx = w / 2, cy = h * 0.5;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rnd() - 0.5) * 0.18);
  ctx.transform(1, 0, (rnd() - 0.5) * 0.4, 1, 0, 0);

  // 3D extrusion
  for (let i = 10; i > 0; i--) {
    ctx.fillStyle = ink;
    ctx.fillText(word, i * 1.6, i * 2.2);
  }
  // fat outer outline
  ctx.strokeStyle = ink;
  ctx.lineWidth = size * 0.22;
  ctx.strokeText(word, 0, 0);
  // secondary outline
  ctx.strokeStyle = hi;
  ctx.lineWidth = size * 0.1;
  ctx.strokeText(word, 0, 0);
  // gradient fill
  const g = ctx.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
  g.addColorStop(0, fillB);
  g.addColorStop(0.48, fillB);
  g.addColorStop(0.52, fillA);
  g.addColorStop(1, fillA);
  ctx.fillStyle = g;
  ctx.fillText(word, 0, 0);
  // drips
  const tw = ctx.measureText(word).width;
  ctx.fillStyle = fillA;
  for (let i = 0; i < 7; i++) {
    const dx = (rnd() - 0.5) * tw * 0.9;
    const len = size * (0.15 + rnd() * 0.35);
    const dw = size * (0.03 + rnd() * 0.03);
    ctx.fillRect(dx - dw / 2, size * 0.25, dw, len);
    ctx.beginPath();
    ctx.arc(dx, size * 0.25 + len, dw * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  // highlights: little white shines on the letters
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 9; i++) {
    const dx = (rnd() - 0.5) * tw * 0.9;
    ctx.beginPath();
    ctx.ellipse(dx, -size * 0.22, size * 0.05, size * 0.02, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  for (let i = 0; i < 4; i++) star(ctx, w * (0.08 + rnd() * 0.84), h * (0.1 + rnd() * 0.8), h * (0.04 + rnd() * 0.06), hi);
  return c;
}

/** Quick tag (signature) style: single-line marker scrawl. */
export function graffitiTag(word: string, seed: number, w = 512, h = 256): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const pal = PALETTES[Math.floor(rnd() * PALETTES.length)];
  const [c, ctx] = canvas(w, h);
  ctx.font = `${h * 0.5}px ${FONT_TAG}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rnd() - 0.5) * 0.4);
  ctx.strokeStyle = pal[2];
  ctx.lineWidth = h * 0.06;
  ctx.strokeText(word, 0, 0);
  ctx.fillStyle = pal[0];
  ctx.fillText(word, 0, 0);
  ctx.strokeStyle = pal[0];
  ctx.lineWidth = h * 0.025;
  ctx.beginPath();
  ctx.moveTo(-w * 0.35, h * 0.28);
  ctx.quadraticCurveTo(0, h * 0.4, w * 0.38, h * 0.22);
  ctx.stroke();
  ctx.restore();
  return c;
}

/** Halftone dot pattern overlay. */
function halftone(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, step: number, color: string, maxR: number, dir: 'x' | 'y' | 'r' = 'x') {
  ctx.fillStyle = color;
  for (let py = y; py < y + h; py += step) {
    for (let px = x; px < x + w; px += step) {
      let t: number;
      if (dir === 'x') t = (px - x) / w;
      else if (dir === 'y') t = (py - y) / h;
      else t = Math.hypot(px - (x + w / 2), py - (y + h / 2)) / (Math.min(w, h) / 2);
      const r = maxR * Math.max(0, 1 - t);
      if (r < 0.4) continue;
      ctx.beginPath();
      ctx.arc(px + ((py / step) % 2 ? step / 2 : 0), py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export interface CourtPaint {
  floor: string; court: string; key: string; lines: string; accent: string; logo: string;
}

/**
 * Court floor texture covering world x [-halfX, halfX], z [-halfZ, halfZ].
 * Court lines are drawn for a court of courtHalfLen x courtHalfWid.
 */
export function courtTexture(
  halfX: number, halfZ: number, courtHalfLen: number, courtHalfWid: number, rimX: number, threeR: number, paint: CourtPaint,
): THREE.CanvasTexture {
  const W = 2048;
  const ppm = W / (halfX * 2);
  const H = Math.round(halfZ * 2 * ppm);
  const [c, ctx] = canvas(W, H);
  const X = (x: number) => (x + halfX) * ppm;
  const Z = (z: number) => (z + halfZ) * ppm;
  const rnd = mulberry32(7);

  // base slab with big tile seams
  ctx.fillStyle = paint.floor;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 2;
  for (let x = -halfX; x <= halfX; x += 2) { ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), H); ctx.stroke(); }
  for (let z = -halfZ; z <= halfZ; z += 2) { ctx.beginPath(); ctx.moveTo(0, Z(z)); ctx.lineTo(W, Z(z)); ctx.stroke(); }

  // spray haze on the apron
  for (let i = 0; i < 18; i++) {
    haze(ctx, rnd() * W, rnd() < 0.5 ? rnd() * Z(-courtHalfWid) : Z(courtHalfWid) + rnd() * (H - Z(courtHalfWid)),
      60 + rnd() * 140, PALETTES[i % PALETTES.length][i % 2], 0.35);
  }

  // court surface
  ctx.fillStyle = paint.court;
  ctx.fillRect(X(-courtHalfLen), Z(-courtHalfWid), courtHalfLen * 2 * ppm, courtHalfWid * 2 * ppm);
  halftone(ctx, X(-courtHalfLen), Z(-courtHalfWid), courtHalfLen * ppm, courtHalfWid * 2 * ppm, 18, 'rgba(255,255,255,0.08)', 6, 'x');
  ctx.save();
  ctx.translate(X(courtHalfLen), 0);
  ctx.scale(-1, 1);
  halftone(ctx, 0, Z(-courtHalfWid), courtHalfLen * ppm, courtHalfWid * 2 * ppm, 18, 'rgba(255,255,255,0.08)', 6, 'x');
  ctx.restore();

  // painted keys
  const keyLen = 5.8, keyHalfW = 2.45;
  for (const s of [-1, 1]) {
    const bx = s * courtHalfLen;
    ctx.fillStyle = paint.key;
    const x0 = s > 0 ? X(bx - keyLen) : X(bx);
    ctx.fillRect(x0, Z(-keyHalfW), keyLen * ppm, keyHalfW * 2 * ppm);
    halftone(ctx, x0, Z(-keyHalfW), keyLen * ppm, keyHalfW * 2 * ppm, 14, 'rgba(0,0,0,0.12)', 5, 'r');
  }

  // centre circle w/ logo
  ctx.fillStyle = paint.accent;
  ctx.beginPath(); ctx.arc(X(0), Z(0), 3 * ppm, 0, Math.PI * 2); ctx.fill();

  // lines
  ctx.strokeStyle = paint.lines;
  ctx.lineWidth = 0.12 * ppm;
  ctx.strokeRect(X(-courtHalfLen), Z(-courtHalfWid), courtHalfLen * 2 * ppm, courtHalfWid * 2 * ppm);
  ctx.beginPath(); ctx.moveTo(X(0), Z(-courtHalfWid)); ctx.lineTo(X(0), Z(courtHalfWid)); ctx.stroke();
  ctx.beginPath(); ctx.arc(X(0), Z(0), 3 * ppm, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(X(0), Z(0), 1.2 * ppm, 0, Math.PI * 2); ctx.stroke();
  for (const s of [-1, 1]) {
    const bx = s * courtHalfLen;
    ctx.strokeRect(s > 0 ? X(bx - keyLen) : X(bx), Z(-keyHalfW), keyLen * ppm, keyHalfW * 2 * ppm);
    ctx.beginPath(); ctx.arc(X(bx - s * keyLen), Z(0), 1.8 * ppm, 0, Math.PI * 2); ctx.stroke();
    // three point line: arc around the rim, clipped to court
    ctx.save();
    ctx.beginPath();
    ctx.rect(X(-courtHalfLen), Z(-courtHalfWid), courtHalfLen * 2 * ppm, courtHalfWid * 2 * ppm);
    ctx.clip();
    ctx.beginPath();
    ctx.arc(X(s * rimX), Z(0), threeR * ppm, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // centre logo
  ctx.save();
  ctx.translate(X(0), Z(0));
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const [w1, ...rest] = GAME_TITLE.split(' ');
  const lines: [string, number, number][] = [[w1, 0.55, -0.62], [rest.join(' '), 1.0, 0.28]];
  for (const [txt, size, dy] of lines) {
    let px = size * ppm;
    ctx.font = `${px}px ${FONT_BLOCK}`;
    const mw = ctx.measureText(txt).width;
    if (mw > 5.2 * ppm) { px *= (5.2 * ppm) / mw; ctx.font = `${px}px ${FONT_BLOCK}`; }
    ctx.lineWidth = 0.2 * ppm;
    ctx.strokeStyle = '#14082b';
    ctx.strokeText(txt, 0, dy * ppm);
    ctx.fillStyle = dy < 0 ? '#ff2e88' : paint.logo;
    ctx.fillText(txt, 0, dy * ppm);
  }
  ctx.restore();

  // floor tags outside the court
  const tags = ['FUNK', 'SKY!', 'ROLL', 'BEAT', 'KAZE', 'RIOT'];
  for (let i = 0; i < 6; i++) {
    const tag = graffitiTag(tags[i], 100 + i);
    const tx = X(-16 + i * 6.4);
    const tz = i % 2 ? Z(courtHalfWid + 1.15) : Z(-courtHalfWid - 1.15);
    ctx.save();
    ctx.translate(tx, tz);
    ctx.rotate(i % 2 ? 0 : Math.PI);
    ctx.globalAlpha = 0.85;
    ctx.drawImage(tag, -2.2 * ppm, -1.1 * ppm, 4.4 * ppm, 2.2 * ppm);
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  const t = toTexture(c, { aniso: 8 });
  return t;
}

/** Window grid for skyline buildings (used as emissive map). */
export function windowsTexture(seed: number, cols = 8, rows = 16, litChance = 0.38, litColor = '#ffd78a'): THREE.CanvasTexture {
  const rnd = mulberry32(seed);
  const cw = 16, ch = 16;
  const [c, ctx] = canvas(cols * cw, rows * ch);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const lit = rnd() < litChance;
      ctx.fillStyle = lit ? (rnd() < 0.15 ? '#ff7ad9' : rnd() < 0.2 ? '#7af3ff' : litColor) : '#0b0620';
      ctx.fillRect(x * cw + 3, y * ch + 3, cw - 6, ch - 5);
    }
  }
  const t = toTexture(c, { repeat: true, aniso: 1 });
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** Neon sign: glowing text on dark plate. */
export function neonSign(text: string, color: string, w = 512, h = 160, font = FONT_BLOCK, bg = '#14082b'): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.font = `${h * 0.55}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = h * 0.55;
  const m = ctx.measureText(text).width;
  if (m > w * 0.85) { size *= (w * 0.85) / m; ctx.font = `${size}px ${font}`; }
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h / 2 + 4);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.65;
  ctx.fillText(text, w / 2, h / 2 + 4);
  ctx.globalAlpha = 1;
  return c;
}

/** Concrete / ramp surface with scuffs, used tiled. */
export function concreteTexture(base: string, seed: number): THREE.CanvasTexture {
  const rnd = mulberry32(seed);
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.05})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * 256, rnd() * 256, 4 + rnd() * 20, 2 + rnd() * 6, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 256, 256);
  return toTexture(c, { repeat: true });
}

/** Poster / billboard art with big type and halftone. */
export function poster(title: string, sub: string, seed: number, w = 512, h = 768): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const pal = PALETTES[Math.floor(rnd() * PALETTES.length)];
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = pal[2];
  ctx.fillRect(0, 0, w, h);
  // sun burst
  ctx.save();
  ctx.translate(w / 2, h * 0.42);
  for (let i = 0; i < 16; i++) {
    ctx.rotate(Math.PI / 8);
    ctx.fillStyle = i % 2 ? pal[0] : pal[1];
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(w, -w * 0.2); ctx.lineTo(w, w * 0.2); ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  halftone(ctx, 0, 0, w, h, 16, 'rgba(0,0,0,0.25)', 7, 'y');
  ctx.font = `${w * 0.24}px ${FONT_BLOCK}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 14;
  ctx.strokeStyle = pal[2];
  ctx.fillStyle = pal[3];
  let size = w * 0.24;
  const m = ctx.measureText(title).width;
  if (m > w * 0.9) { size *= (w * 0.9) / m; ctx.font = `${size}px ${FONT_BLOCK}`; }
  ctx.strokeText(title, w / 2, h * 0.82);
  ctx.fillText(title, w / 2, h * 0.82);
  ctx.font = `${w * 0.07}px ${FONT_MONO}`;
  ctx.fillStyle = pal[1];
  ctx.fillText(sub, w / 2, h * 0.92);
  return c;
}
