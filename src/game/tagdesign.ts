import { blot, stepped } from '../render/style';
import '@fontsource/sedgwick-ave-display';
import '@fontsource/rubik-wet-paint';
import '@fontsource/bungee-shade';
import '@fontsource/bangers';
import '@fontsource/rock-salt';
import '@fontsource/monoton';
import '@fontsource/londrina-solid';
import { mulberry32 } from '../core/math';

// Your tag: the word, lettering and colours you spray around the city. A design draws two ways:
// a quick one-colour TAG (a few seconds with one can) and a full PIECE (outlines, fills, 3D,
// shine, drips, an icon). Twelve ready-made designs to start from; the tag maker edits any of them.

export const FONTS = {
  marker: { css: '"Permanent Marker", cursive', label: 'MARKER' },
  sedgwick: { css: '"Sedgwick Ave Display", cursive', label: 'HAND STYLE' },
  wetpaint: { css: '"Rubik Wet Paint", sans-serif', label: 'WET PAINT' },
  bungee: { css: 'Bungee, Impact, sans-serif', label: 'BLOCK' },
  shade: { css: '"Bungee Shade", Impact, sans-serif', label: 'SHADE' },
  bangers: { css: 'Bangers, Impact, sans-serif', label: 'COMIC' },
  londrina: { css: '"Londrina Solid", Impact, sans-serif', label: 'BUBBLE' },
  rocksalt: { css: '"Rock Salt", cursive', label: 'SCRAWL' },
  monoton: { css: 'Monoton, sans-serif', label: 'NEON' },
  mono: { css: '"Rubik Mono One", "Arial Black", sans-serif', label: 'HEAVY' },
} as const;
export type FontId = keyof typeof FONTS;

export const STYLES = ['throwie', 'block', 'wild', 'marker'] as const;
export type PieceStyle = (typeof STYLES)[number];
export const STYLE_LABEL: Record<PieceStyle, string> = { throwie: 'THROW-UP', block: '3D BLOCK', wild: 'WILD', marker: 'HAND' };

export const ICONS = ['none', 'crown', 'star', 'heart', 'halo', 'bolt', 'arrow', 'eye'] as const;
export type Icon = (typeof ICONS)[number];

export interface TagDesign {
  name: string;
  text: string;
  font: FontId;
  style: PieceStyle;
  /** letter fill (top and bottom of the fade) */
  fill: string; fill2: string;
  outline: string;
  /** inner highlight line and shines */
  shine: string;
  /** the 3D drop */
  shadow: string;
  depth: number;
  /** -1..1: lean of the letters, and rotation of the whole word */
  slant: number; tilt: number;
  drips: boolean; sparkle: boolean; haze: boolean; underline: boolean;
  icon: Icon;
}

const D = (o: Partial<TagDesign> & Pick<TagDesign, 'name' | 'text'>): TagDesign => ({
  font: 'marker', style: 'throwie', fill: '#ff2e88', fill2: '#ffd400', outline: '#1a0f3d', shine: '#ffffff', shadow: '#1a0f3d',
  depth: 0.5, slant: 0.2, tilt: -0.1, drips: true, sparkle: true, haze: true, underline: false, icon: 'none', ...o,
});

export const PRESETS: TagDesign[] = [
  D({ name: 'ORBIT', text: 'ORBIT', font: 'sedgwick', style: 'wild', fill: '#1ee3ff', fill2: '#7a2cff', outline: '#14082b', shine: '#fffbe0', shadow: '#ff2e88', depth: 0.6, icon: 'halo', slant: 0.3 }),
  D({ name: 'NOVA', text: 'NOVA', font: 'londrina', style: 'throwie', fill: '#ff2e88', fill2: '#ffd400', outline: '#1a0f3d', icon: 'star', drips: false }),
  D({ name: 'KAOS', text: 'KAOS', font: 'bungee', style: 'block', fill: '#ff6a00', fill2: '#ffe600', outline: '#2b0a3d', shadow: '#2b0a3d', depth: 0.9, tilt: -0.2, icon: 'bolt' }),
  D({ name: 'PIXIE', text: 'PIXIE', font: 'rocksalt', style: 'marker', fill: '#5cff6a', fill2: '#00b3ff', outline: '#0d1a2b', icon: 'heart', underline: true, haze: false }),
  D({ name: 'DUNE', text: 'DUNE', font: 'shade', style: 'block', fill: '#ffd28a', fill2: '#ff8a3c', outline: '#3a1a0a', shadow: '#7a3a1a', depth: 0.7, sparkle: false }),
  D({ name: 'RIOT', text: 'RIOT', font: 'wetpaint', style: 'throwie', fill: '#ff3d3d', fill2: '#ff9de0', outline: '#2a0a1a', shadow: '#2a0a1a', depth: 0.4, icon: 'crown' }),
  D({ name: 'ZOOM', text: 'ZOOM', font: 'bangers', style: 'wild', fill: '#c6ff00', fill2: '#ff00c8', outline: '#1b0033', shadow: '#1b0033', depth: 0.8, slant: 0.5, icon: 'arrow' }),
  D({ name: 'CHROME', text: 'HYPE', font: 'londrina', style: 'throwie', fill: '#f4f6ff', fill2: '#9aa4c8', outline: '#0a0a14', shine: '#ffffff', shadow: '#0a0a14', depth: 0.3, drips: false, haze: false, sparkle: true }),
  D({ name: 'MILE', text: 'MILE', font: 'mono', style: 'block', fill: '#fffbe0', fill2: '#ffd400', outline: '#14082b', shadow: '#ff2e88', depth: 0.6, icon: 'crown', tilt: 0 }),
  D({ name: 'FUNK', text: 'FUNK', font: 'bangers', style: 'throwie', fill: '#a75cff', fill2: '#3cd38a', outline: '#140b33', shadow: '#140b33', icon: 'eye' }),
  D({ name: 'NEON', text: 'SKY', font: 'monoton', style: 'marker', fill: '#8fd0ff', fill2: '#ff7ac0', outline: '#14082b', shine: '#ffffff', underline: true, icon: 'halo', haze: true, drips: false }),
  D({ name: 'GLOBE', text: 'GLOBE', font: 'sedgwick', style: 'block', fill: '#2fb0ff', fill2: '#3cd38a', outline: '#0d1a2b', shadow: '#0d1a2b', depth: 0.7, icon: 'star' }),
];

// ---- saving -------------------------------------------------------------------

const KEY = 'celplanet.tag';
export function loadDesign(): TagDesign {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s.text === 'string') return sanitize(s);
  } catch { /* fall through */ }
  return { ...PRESETS[0] };
}
export function saveDesign(d: TagDesign) { try { localStorage.setItem(KEY, JSON.stringify(sanitize(d))); } catch { /* private mode */ } }

const HEX = /^#[0-9a-f]{6}$/i;
export function sanitize(o: Partial<TagDesign>): TagDesign {
  const base = { ...PRESETS[0] };
  const col = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v : d);
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    name: typeof o.name === 'string' ? o.name.slice(0, 20) : 'MINE',
    text: cleanText(typeof o.text === 'string' ? o.text : base.text) || base.text,
    font: o.font && o.font in FONTS ? o.font : base.font,
    style: o.style && STYLES.includes(o.style) ? o.style : base.style,
    fill: col(o.fill, base.fill), fill2: col(o.fill2, base.fill2), outline: col(o.outline, base.outline), shine: col(o.shine, base.shine), shadow: col(o.shadow, base.shadow),
    depth: num(o.depth, base.depth, 0, 1), slant: num(o.slant, base.slant, -1, 1), tilt: num(o.tilt, base.tilt, -1, 1),
    drips: !!o.drips, sparkle: !!o.sparkle, haze: !!o.haze, underline: !!o.underline,
    icon: o.icon && ICONS.includes(o.icon) ? o.icon : 'none',
  };
}
/** letters, digits and a few marks, at most 10 */
export const cleanText = (s: string) => s.toUpperCase().replace(/[^A-Z0-9!?&*$#@+\-. ]/g, '').replace(/\s+/g, ' ').trimStart().slice(0, 10);

/** make sure the design's font has arrived before painting it */
export async function fontReady(d: TagDesign) {
  try { await Promise.race([document.fonts.load(`64px ${FONTS[d.font].css}`, d.text), new Promise((r) => setTimeout(r, 2500))]); } catch { /* system fallback */ }
}

// ---- drawing ------------------------------------------------------------------

function haze(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number) {
  blot(g, x, y, r * 0.86, color, alpha, 0.55);
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, points = 4) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) { const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.25 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath();
}

/** the little emblem over the word, in the design's colours */
function icon(g: CanvasRenderingContext2D, d: TagDesign, x: number, y: number, s: number) {
  if (d.icon === 'none') return;
  g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineCap = 'round';
  const ink = d.outline, lw = s * 0.16;
  const finish = () => { g.lineWidth = lw; g.strokeStyle = ink; g.stroke(); g.fill(); };
  g.fillStyle = d.fill2;
  switch (d.icon) {
    case 'crown':
      g.beginPath(); g.moveTo(-s, s * 0.45); g.lineTo(-s, -s * 0.35); g.lineTo(-s * 0.5, s * 0.05); g.lineTo(0, -s * 0.6); g.lineTo(s * 0.5, s * 0.05); g.lineTo(s, -s * 0.35); g.lineTo(s, s * 0.45); g.closePath(); finish();
      g.fillStyle = d.shine; for (const cx of [-s, 0, s]) { g.beginPath(); g.arc(cx, cx ? -s * 0.4 : -s * 0.65, s * 0.13, 0, 7); g.fill(); }
      break;
    case 'star': star(g, 0, 0, s, 5); finish(); break;
    case 'heart':
      g.beginPath(); g.moveTo(0, s * 0.75); g.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.0, 0, -s * 0.35); g.bezierCurveTo(s * 0.6, -s * 1.0, s * 1.3, -s * 0.1, 0, s * 0.75); finish();
      break;
    case 'halo':
      g.beginPath(); g.ellipse(0, 0, s * 1.1, s * 0.32, 0, 0, 7); g.lineWidth = lw * 2.4; g.strokeStyle = ink; g.stroke(); g.lineWidth = lw * 1.1; g.strokeStyle = d.fill2; g.stroke();
      break;
    case 'bolt':
      g.beginPath(); g.moveTo(s * 0.2, -s); g.lineTo(-s * 0.55, s * 0.1); g.lineTo(-s * 0.05, s * 0.1); g.lineTo(-s * 0.25, s); g.lineTo(s * 0.55, -s * 0.15); g.lineTo(s * 0.05, -s * 0.15); g.closePath(); finish();
      break;
    case 'arrow':
      g.beginPath(); g.moveTo(-s * 1.1, s * 0.2); g.lineTo(s * 0.3, s * 0.2); g.lineTo(s * 0.3, s * 0.6); g.lineTo(s * 1.1, -s * 0.05); g.lineTo(s * 0.3, -s * 0.7); g.lineTo(s * 0.3, -s * 0.3); g.lineTo(-s * 1.1, -s * 0.3); g.closePath(); finish();
      break;
    case 'eye':
      g.beginPath(); g.moveTo(-s * 1.1, 0); g.quadraticCurveTo(0, -s * 0.95, s * 1.1, 0); g.quadraticCurveTo(0, s * 0.95, -s * 1.1, 0); g.fillStyle = d.shine; finish();
      g.fillStyle = d.fill; g.beginPath(); g.arc(0, 0, s * 0.38, 0, 7); g.fill(); g.lineWidth = lw * 0.7; g.stroke();
      g.fillStyle = ink; g.beginPath(); g.arc(0, 0, s * 0.16, 0, 7); g.fill();
      break;
  }
  g.restore();
}

function fitFont(g: CanvasRenderingContext2D, d: TagDesign, maxW: number, size: number) {
  const fam = FONTS[d.font].css;
  g.font = `${size}px ${fam}`;
  const w = g.measureText(d.text).width;
  if (w > maxW) size *= maxW / w;
  g.font = `${size}px ${fam}`;
  return size;
}

/**
 * Paint a design onto a transparent canvas. `tag` is the quick one-can scrawl; `piece` the full
 * production. Same seed, same drips and sparkles. `layer`: a piece half done, the letters roughed out in
 * chalky lines, or the first flat coat of colour on them.
 */
export function drawTag(d: TagDesign, kind: 'tag' | 'piece', w = 1024, h = 512, seed = 7, layer?: 'sketch' | 'fill'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const r = mulberry32(seed);
  const text = d.text || '?';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineCap = 'round';

  if (kind === 'tag') {
    // a fast hand: one colour, thin outline, a lean, maybe a swoosh and the icon small
    const size = fitFont(g, { ...d, text }, w * 0.8, h * 0.55);
    g.save();
    g.translate(w / 2, h * 0.55); g.rotate(d.tilt * 0.25); g.transform(1, 0, -d.slant * 0.45, 1, 0, 0);
    g.strokeStyle = d.outline; g.lineWidth = size * 0.1; g.strokeText(text, 0, 0);
    g.fillStyle = d.fill; g.fillText(text, 0, 0);
    const tw = g.measureText(text).width;
    if (d.underline) {
      g.strokeStyle = d.fill; g.lineWidth = size * 0.07;
      g.beginPath(); g.moveTo(-tw * 0.5, size * 0.45); g.quadraticCurveTo(0, size * 0.62, tw * 0.55, size * 0.36); g.stroke();
    }
    if (d.drips) {
      g.fillStyle = d.fill;
      for (let i = 0; i < 4; i++) { const x = (r() - 0.5) * tw * 0.8, l = size * (0.12 + r() * 0.25), dw = size * 0.025; g.fillRect(x - dw / 2, size * 0.2, dw, l); g.beginPath(); g.arc(x, size * 0.2 + l, dw * 0.9, 0, 7); g.fill(); }
    }
    g.restore();
    icon(g, { ...d, fill2: d.fill }, w / 2 + tw * 0.45, h * 0.2, h * 0.09);
    return c;
  }

  const [fillA, fillB, ink, hi, drop] = [d.fill, d.fill2, d.outline, d.shine, d.shadow];
  if (d.haze && layer !== 'sketch') {
    haze(g, w * 0.5, h * 0.55, w * 0.46, fillB, 0.3);
    haze(g, w * (0.25 + r() * 0.15), h * 0.45, w * 0.24, fillA, 0.25);
    haze(g, w * (0.65 + r() * 0.15), h * 0.6, w * 0.2, hi, 0.18);
  }
  const iconRoom = d.icon !== 'none' ? 0.14 : 0;
  let size = fitFont(g, { ...d, text }, w * 0.8, h * (0.5 - iconRoom * 0.5));
  const cy = h * (0.55 + iconRoom * 0.25);

  // letters: one run for most styles; WILD splits them up, each turned and bounced
  const fam = FONTS[d.font].css;
  const letters: { ch: string; x: number; y: number; a: number; s: number }[] = [];
  if (d.style === 'wild') {
    size *= 0.92;
    g.font = `${size}px ${fam}`;
    const widths = [...text].map((ch) => g.measureText(ch).width * 0.88);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = -total / 2;
    [...text].forEach((ch, i) => {
      letters.push({ ch, x: x + widths[i] / 2, y: (r() - 0.5) * size * 0.28, a: (r() - 0.5) * 0.5, s: 0.9 + r() * 0.3 });
      x += widths[i];
    });
  } else letters.push({ ch: text, x: 0, y: 0, a: 0, s: 1 });

  g.save();
  g.translate(w / 2, cy);
  g.rotate(d.tilt * 0.22);
  g.transform(1, 0, -d.slant * 0.4, 1, 0, 0);
  const each = (fn: (l: (typeof letters)[number]) => void) => {
    for (const l of letters) { g.save(); g.translate(l.x, l.y); g.rotate(l.a); g.scale(l.s, l.s); fn(l); g.restore(); }
  };
  const font = `${size}px ${fam}`;
  g.font = font;
  const marker = d.style === 'marker';
  if (layer === 'sketch') {
    // twice round, not quite in the same place, and the lines they sit on
    g.strokeStyle = '#fffbe8'; g.lineWidth = Math.max(2.5, size * 0.028);
    for (const k of [-1, 1]) each((l) => { g.save(); g.rotate(k * 0.012); g.strokeText(l.ch, k * size * 0.012, k * size * 0.009); g.restore(); });
    g.lineWidth = Math.max(2, size * 0.014); g.setLineDash([size * 0.12, size * 0.07]);
    for (const y of [-0.5, 0.42]) { g.beginPath(); g.moveTo(-w * 0.43, y * size); g.lineTo(w * 0.43, y * size); g.stroke(); }
    g.restore(); return c;
  }
  if (layer === 'fill') {
    g.strokeStyle = fillB; g.lineWidth = size * 0.17; each((l) => g.strokeText(l.ch, 0, 0));
    g.strokeStyle = fillA; g.lineWidth = size * 0.05; each((l) => { g.strokeText(l.ch, 0, 0); g.fillStyle = fillA; g.fillText(l.ch, 0, 0); });
    g.restore(); return c;
  }
  // 3D drop: stacked copies down and to the right
  const depth = marker ? 0 : Math.round(d.depth * 16);
  if (depth) {
    g.fillStyle = drop; g.strokeStyle = drop; g.lineWidth = size * (d.style === 'throwie' ? 0.26 : 0.18);
    for (let i = depth; i > 0; i--) each((l) => { g.strokeText(l.ch, i * size * 0.012, i * size * 0.016); g.fillText(l.ch, i * size * 0.012, i * size * 0.016); });
  }
  // outer outline, then a second outline in the shine colour
  const fat = d.style === 'throwie' ? 0.26 : marker ? 0.12 : 0.2;
  g.strokeStyle = ink; g.lineWidth = size * fat;
  each((l) => g.strokeText(l.ch, 0, 0));
  if (!marker) { g.strokeStyle = hi; g.lineWidth = size * fat * 0.42; each((l) => g.strokeText(l.ch, 0, 0)); }
  // WILD: arrows flying off some letters
  if (d.style === 'wild') {
    for (const l of letters) {
      if (r() > 0.45) continue;
      const ang = -Math.PI / 2 + (r() - 0.5) * 2.2, len = size * (0.45 + r() * 0.3);
      g.save(); g.translate(l.x + Math.cos(ang) * size * 0.25, l.y + Math.sin(ang) * size * 0.3); g.rotate(ang);
      g.beginPath(); g.moveTo(0, -size * 0.06); g.lineTo(len, -size * 0.06); g.lineTo(len, -size * 0.15); g.lineTo(len + size * 0.2, 0); g.lineTo(len, size * 0.15); g.lineTo(len, size * 0.06); g.lineTo(0, size * 0.06); g.closePath();
      g.lineWidth = size * 0.07; g.strokeStyle = ink; g.stroke(); g.fillStyle = fillB; g.fill();
      g.restore();
    }
  }
  // the fill: a hard two-tone split (the cel look), or a soft fade for hand styles
  const gr = g.createLinearGradient(0, -size * 0.45, 0, size * 0.45);
  if (marker) stepped(gr, fillA, fillB, 4);
  else { gr.addColorStop(0, fillB); gr.addColorStop(0.5, fillB); gr.addColorStop(0.5, fillA); gr.addColorStop(1, fillA); }
  g.fillStyle = gr;
  each((l) => g.fillText(l.ch, 0, 0));
  // shines on the letters
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = hi; g.globalAlpha = 0.9;
  const tw = d.style === 'wild' ? letters.reduce((m, l) => Math.max(m, Math.abs(l.x)), 0) * 2 + size : g.measureText(text).width;
  for (let i = 0; i < Math.max(4, text.length * 2); i++) {
    const x = (r() - 0.5) * tw * 0.9;
    g.beginPath(); g.ellipse(x, -size * 0.2, size * 0.05, size * 0.018, -0.5, 0, 7); g.fill();
  }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  if (d.drips) {
    g.fillStyle = fillA;
    for (let i = 0; i < 7; i++) {
      const x = (r() - 0.5) * tw * 0.85, len = size * (0.15 + r() * 0.35), dw = size * (0.03 + r() * 0.03);
      g.fillRect(x - dw / 2, size * 0.25, dw, len); g.beginPath(); g.arc(x, size * 0.25 + len, dw * 0.9, 0, 7); g.fill();
    }
  }
  if (d.underline) {
    g.lineWidth = size * 0.14; g.strokeStyle = ink;
    const sw = () => { g.beginPath(); g.moveTo(-tw * 0.52, size * 0.55); g.quadraticCurveTo(0, size * 0.78, tw * 0.56, size * 0.48); g.stroke(); };
    sw(); g.lineWidth = size * 0.07; g.strokeStyle = fillB; sw();
  }
  g.restore();
  icon(g, d, w / 2 + (d.icon === 'halo' ? -tw * 0.18 : tw * 0.36), cy - size * 0.62 - (d.icon === 'halo' ? size * 0.05 : 0), size * 0.28);
  if (d.sparkle) {
    g.fillStyle = hi;
    for (let i = 0; i < 5; i++) { star(g, w * (0.08 + r() * 0.84), h * (0.1 + r() * 0.8), h * (0.03 + r() * 0.05)); g.fill(); }
  }
  return c;
}

/** a random design: for the dice button in the tag maker */
export function randomDesign(seed: number, text: string): TagDesign {
  const r = mulberry32(seed);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const pals = PRESETS.map((p) => [p.fill, p.fill2, p.outline, p.shadow]);
  const [fill, fill2, outline, shadow] = pick(pals);
  const [f2a, f2b] = pick(pals);
  return sanitize({
    name: 'MINE', text, font: pick(Object.keys(FONTS) as FontId[]), style: pick(STYLES),
    fill: r() < 0.5 ? fill : f2a, fill2: r() < 0.5 ? fill2 : f2b, outline, shine: '#ffffff', shadow,
    depth: r(), slant: (r() - 0.3) * 1.2, tilt: (r() - 0.5) * 0.8,
    drips: r() < 0.6, sparkle: r() < 0.6, haze: r() < 0.7, underline: r() < 0.35, icon: pick(ICONS),
  });
}
