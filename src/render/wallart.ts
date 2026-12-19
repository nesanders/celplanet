import { FONT_BLOCK, FONT_MONO, FONT_TAG, PALETTES, graffitiTag, graffitiPiece, poster } from './textures';
import type { Locale } from '../geo/locale';

// The street's paper and paint: gig posters in a dozen layouts and the background graffiti
// (marker tags, bubble throw-ups, chrome, stencils, drippers, slap stickers, little characters and
// marks). All drawn from a seed onto small canvases that the shop-front strip then pastes in.

const INK = '#1a1030';
type R = () => number;
const pick = <T>(r: R, a: readonly T[]): T => a[Math.floor(r() * a.length)];

function cv(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

/** more colourways than the piece palettes: [main, second, dark, paper] */
const POSTER_PALS = [
  ...PALETTES,
  ['#ff4f1f', '#1f3cff', '#101010', '#f4ecd8'],
  ['#ffcc00', '#000000', '#000000', '#ffcc00'],
  ['#00a878', '#ff5d8f', '#10202a', '#fff4e6'],
  ['#e63946', '#f1faee', '#1d3557', '#a8dadc'],
  ['#9b5de5', '#f15bb5', '#1b1035', '#fee440'],
  ['#ff8c42', '#2ec4b6', '#1a1a2e', '#fdfffc'],
  ['#d00000', '#ffba08', '#03071e', '#faf3dd'],
  ['#3a86ff', '#ffbe0b', '#0b0b1f', '#ffffff'],
  ['#222222', '#e0e0e0', '#000000', '#f7f3e8'],
];

export const HEADLINES = [
  'LIVE', 'RIOT', 'DJ NITE', 'FUNK', 'SKATE JAM', 'RADIO', 'BASS', 'DISCO', 'NOISE', 'PUNK', 'RAVE', 'JAZZ',
  'SOUL', 'DUB', 'HIP HOP', 'BLOCK PARTY', 'OPEN MIC', 'CIRCUS', 'KARAOKE', 'FILM FEST', 'NIGHT MARKET',
  'SALE', 'FUTURE', 'ROLLER DISCO', 'B-BOY BATTLE', 'ZINE FAIR', 'ART SHOW', 'SPACE', 'SKA', 'TECHNO',
  'SYNTH', 'COMIX', 'WORLD TOUR', 'GARAGE', 'BOOGIE', 'MOSH', 'FLEA MARKET', 'GO-KARTS', 'PING PONG',
  'BEAT CLASH', 'LUCHA', 'ROBOTS', 'SUMMER', 'MIDNIGHT', 'TURBO', 'FREE GIG', 'LOUD', 'MIXTAPE',
];
const ACTS = [
  'MC ORBIT', 'DJ PIXIE', 'NOVA CREW', 'THE ZOOMS', 'KAOS 3000', 'LO-FI LIZ', 'BASS GHOST', 'STATIC', 'SUBWAY SOUND',
  'DUB TOWER', 'HYPE MACHINE', 'GLITTER BOMB', 'NEON MOTHS', 'TAPE DECK', 'SKYLINE', 'CAT FUZZ', 'ROLLERGIRLS',
  'VELVET VAN', 'DJ KERB', 'THE GRINDS', 'BOMB SQUAD', 'SPRAY DAZE', 'ECHO PARK', 'MOON UNIT', 'FLIP MODE',
];
const WHEN = ['FRI 9PM', 'SAT 10PM', 'SUN 4PM', 'ALL AGES', 'FREE ENTRY', 'DOORS 8PM', 'THIS WEEKEND', 'ALL NITE', 'THU 7PM', 'B2B TIL LATE'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function fit(g: CanvasRenderingContext2D, text: string, font: string, size: number, maxW: number) {
  g.font = `${size}px ${font}`;
  const m = g.measureText(text).width;
  if (m > maxW) { size *= maxW / m; g.font = `${size}px ${font}`; }
  return size;
}

function dots(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, step: number, col: string, f: (u: number, v: number) => number) {
  g.fillStyle = col;
  for (let py = y; py < y + h; py += step) for (let px = x; px < x + w; px += step) {
    const ox = (Math.round((py - y) / step) % 2) * step * 0.5;
    const rr = step * 0.5 * f((px + ox - x) / w, (py - y) / h);
    if (rr < 0.3) continue;
    g.beginPath(); g.arc(px + ox, py, rr, 0, 7); g.fill();
  }
}

function icon(g: CanvasRenderingContext2D, r: R, kind: number, x: number, y: number, s: number, fill: string, ink: string) {
  g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineCap = 'round';
  g.fillStyle = fill; g.strokeStyle = ink; g.lineWidth = s * 0.08;
  g.beginPath();
  switch (kind % 7) {
    case 0: // smiley
      g.arc(0, 0, s, 0, 7); g.fill(); g.stroke();
      g.fillStyle = ink; g.beginPath(); g.ellipse(-s * 0.35, -s * 0.25, s * 0.1, s * 0.2, 0, 0, 7); g.ellipse(s * 0.35, -s * 0.25, s * 0.1, s * 0.2, 0, 0, 7); g.fill();
      g.beginPath(); g.arc(0, s * 0.05, s * 0.6, 0.3, Math.PI - 0.3); g.stroke(); break;
    case 1: // lightning bolt
      g.moveTo(s * 0.2, -s); g.lineTo(-s * 0.6, s * 0.15); g.lineTo(-s * 0.05, s * 0.15); g.lineTo(-s * 0.3, s); g.lineTo(s * 0.6, -s * 0.2); g.lineTo(s * 0.05, -s * 0.2); g.closePath(); g.fill(); g.stroke(); break;
    case 2: // eye
      g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.9, s, 0); g.quadraticCurveTo(0, s * 0.9, -s, 0); g.fill(); g.stroke();
      g.fillStyle = ink; g.beginPath(); g.arc(0, 0, s * 0.32, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(s * 0.1, -s * 0.1, s * 0.09, 0, 7); g.fill(); break;
    case 3: // star
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? s * 0.42 : s; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.closePath(); g.fill(); g.stroke(); break;
    case 4: // heart
      g.moveTo(0, s * 0.9); g.bezierCurveTo(-s * 1.3, 0, -s * 0.6, -s * 1.1, 0, -s * 0.35); g.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, 0, 0, s * 0.9); g.fill(); g.stroke(); break;
    case 5: // crown
      g.moveTo(-s, s * 0.6); g.lineTo(-s, -s * 0.5); g.lineTo(-s * 0.5, 0); g.lineTo(0, -s * 0.8); g.lineTo(s * 0.5, 0); g.lineTo(s, -s * 0.5); g.lineTo(s, s * 0.6); g.closePath(); g.fill(); g.stroke(); break;
    default: { // vinyl record
      g.fillStyle = ink; g.arc(0, 0, s, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = s * 0.02;
      for (let k = 0.5; k < 0.95; k += 0.12) { g.beginPath(); g.arc(0, 0, s * k, 0, 7); g.stroke(); }
      g.fillStyle = fill; g.beginPath(); g.arc(0, 0, s * 0.33, 0, 7); g.fill();
      g.fillStyle = ink; g.beginPath(); g.arc(0, 0, s * 0.05, 0, 7); g.fill();
      void r;
    }
  }
  g.restore();
}

/**
 * A gig / event poster in one of a dozen layouts. Deterministic from the seed; `loc` gives the
 * local "tonight" for some of the subtitles.
 */
export function posterArt(seed: number, loc: Locale, w = 256, h = 384): HTMLCanvasElement {
  let s = seed | 0;
  const r: R = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const title = pick(r, HEADLINES);
  const sub = r() < 0.4 ? loc.tonight : pick(r, WHEN);
  const layout = Math.floor(r() * 12);
  if (layout === 0) return poster(title, sub, seed, w, h);
  const [a, b, dk, paper] = pick(r, POSTER_PALS);
  const [c, g] = cv(w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const subLine = (y: number, col: string, font = FONT_MONO) => { fit(g, sub, font, w * 0.075, w * 0.86); g.fillStyle = col; g.fillText(sub, w / 2, y); };
  switch (layout) {
    case 1: { // stacked type, one word a line
      g.fillStyle = paper; g.fillRect(0, 0, w, h);
      const words = title.split(' ');
      const lines = words.length === 1 ? [title, title, title] : words;
      const lh = (h * 0.72) / lines.length;
      lines.forEach((t, i) => { fit(g, t, FONT_BLOCK, lh * 0.95, w * 0.9); g.fillStyle = i % 2 ? b : a; g.lineWidth = 6; g.strokeStyle = dk; g.strokeText(t, w / 2, h * 0.08 + lh * (i + 0.5)); g.fillText(t, w / 2, h * 0.08 + lh * (i + 0.5)); });
      g.fillStyle = dk; g.fillRect(0, h * 0.84, w, h * 0.16); subLine(h * 0.92, paper);
      break;
    }
    case 2: { // big halftone sun / moon
      g.fillStyle = dk; g.fillRect(0, 0, w, h);
      g.fillStyle = a; g.beginPath(); g.arc(w / 2, h * 0.45, w * 0.38, 0, 7); g.fill();
      g.save(); g.beginPath(); g.arc(w / 2, h * 0.45, w * 0.38, 0, 7); g.clip();
      dots(g, 0, h * 0.07, w, h * 0.76, 10, b, (_u, v) => Math.max(0, (v - 0.2) * 1.6));
      g.restore();
      fit(g, title, FONT_BLOCK, w * 0.2, w * 0.9); g.fillStyle = paper; g.fillText(title, w / 2, h * 0.1);
      subLine(h * 0.9, b);
      break;
    }
    case 3: { // the lineup
      g.fillStyle = paper; g.fillRect(0, 0, w, h);
      g.fillStyle = a; g.fillRect(0, 0, w, h * 0.26);
      fit(g, title, FONT_BLOCK, w * 0.2, w * 0.9); g.fillStyle = dk; g.fillText(title, w / 2, h * 0.13);
      const n = 4 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) { const act = pick(r, ACTS); fit(g, act, i ? FONT_MONO : FONT_BLOCK, i ? w * 0.07 : w * 0.12, w * 0.86); g.fillStyle = i ? dk : b; g.fillText(act, w / 2, h * 0.34 + i * h * (0.46 / n)); }
      g.fillStyle = dk; g.fillRect(w * 0.1, h * 0.84, w * 0.8, 3); subLine(h * 0.91, dk);
      break;
    }
    case 4: { // record sleeve
      g.fillStyle = b; g.fillRect(0, 0, w, h);
      icon(g, r, 6, w / 2, h * 0.45, w * 0.38, a, dk);
      fit(g, title, FONT_TAG, w * 0.2, w * 0.9); g.lineWidth = 8; g.strokeStyle = dk; g.strokeText(title, w / 2, h * 0.1); g.fillStyle = paper; g.fillText(title, w / 2, h * 0.1);
      subLine(h * 0.88, dk);
      break;
    }
    case 5: { // diagonal stripes, title in a box
      g.fillStyle = a; g.fillRect(0, 0, w, h);
      g.save(); g.rotate(-0.6); g.fillStyle = b; for (let x = -h; x < w + h; x += 36) g.fillRect(x, -h, 18, h * 3); g.restore();
      g.fillStyle = paper; g.fillRect(w * 0.08, h * 0.34, w * 0.84, h * 0.3); g.lineWidth = 5; g.strokeStyle = dk; g.strokeRect(w * 0.08, h * 0.34, w * 0.84, h * 0.3);
      fit(g, title, FONT_BLOCK, w * 0.22, w * 0.76); g.fillStyle = dk; g.fillText(title, w / 2, h * 0.45);
      subLine(h * 0.56, a);
      break;
    }
    case 6: { // photocopied flyer: black on paper, a grainy photo, hand lettering
      g.fillStyle = '#f2efe6'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#1a1a1a'; g.fillRect(w * 0.1, h * 0.22, w * 0.8, h * 0.45);
      dots(g, w * 0.1, h * 0.22, w * 0.8, h * 0.45, 7, '#f2efe6', (u, v) => { const d = Math.hypot(u - 0.5, (v - 0.45) * 1.3); return d < 0.32 ? 0.25 + r() * 0.3 : 0.8 + r() * 0.3; });
      fit(g, title, FONT_TAG, w * 0.18, w * 0.86); g.fillStyle = '#111'; g.fillText(title, w / 2, h * 0.11);
      subLine(h * 0.76, '#111', FONT_TAG);
      for (let i = 0; i < 7; i++) { const tx = (w / 7) * i; g.strokeStyle = '#999'; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(tx, h * 0.84); g.lineTo(tx, h); g.stroke(); g.setLineDash([]); g.save(); g.translate(tx + w / 14, h * 0.92); g.rotate(-Math.PI / 2); g.font = `${w * 0.035}px ${FONT_MONO}`; g.fillStyle = '#222'; g.fillText('555-0' + (100 + ((seed + i * 37) % 899)), 0, 0); g.restore(); }
      break;
    }
    case 7: { // the big date
      g.fillStyle = dk; g.fillRect(0, 0, w, h);
      const day = String(1 + Math.floor(r() * 28)).padStart(2, '0');
      fit(g, day, FONT_BLOCK, w * 0.62, w * 0.92); g.lineWidth = 6; g.strokeStyle = a; g.strokeText(day, w / 2, h * 0.36);
      const mon = pick(r, MONTHS); fit(g, mon, FONT_MONO, w * 0.18, w * 0.8); g.fillStyle = b; g.fillText(mon, w / 2, h * 0.62);
      fit(g, title, FONT_BLOCK, w * 0.14, w * 0.9); g.fillStyle = paper; g.fillText(title, w / 2, h * 0.76);
      subLine(h * 0.9, a);
      break;
    }
    case 8: { // one big icon
      g.fillStyle = paper; g.fillRect(0, 0, w, h);
      dots(g, 0, 0, w, h, 14, a, (u, v) => Math.hypot(u - 0.5, v - 0.42) * 0.9);
      icon(g, r, Math.floor(r() * 6), w / 2, h * 0.42, w * 0.3, b, dk);
      fit(g, title, FONT_BLOCK, w * 0.2, w * 0.9); g.lineWidth = 8; g.strokeStyle = paper; g.strokeText(title, w / 2, h * 0.78); g.fillStyle = dk; g.fillText(title, w / 2, h * 0.78);
      subLine(h * 0.9, dk);
      break;
    }
    case 9: { // split duotone
      g.fillStyle = a; g.fillRect(0, 0, w, h);
      g.fillStyle = b; g.beginPath(); g.moveTo(0, h * 0.7); g.lineTo(w, h * 0.3); g.lineTo(w, h); g.lineTo(0, h); g.fill();
      g.save(); g.translate(w / 2, h / 2); g.rotate(-0.38);
      fit(g, title, FONT_BLOCK, w * 0.26, w * 1.0); g.lineWidth = 10; g.strokeStyle = dk; g.strokeText(title, 0, 0); g.fillStyle = paper; g.fillText(title, 0, 0);
      g.restore();
      subLine(h * 0.92, dk);
      break;
    }
    case 10: { // concentric rings / target
      g.fillStyle = paper; g.fillRect(0, 0, w, h);
      for (let k = 7; k > 0; k--) { g.fillStyle = k % 2 ? a : b; g.beginPath(); g.arc(w / 2, h * 0.5, k * w * 0.1, 0, 7); g.fill(); }
      g.fillStyle = dk; g.fillRect(0, 0, w, h * 0.17); g.fillRect(0, h * 0.83, w, h * 0.17);
      fit(g, title, FONT_BLOCK, w * 0.18, w * 0.9); g.fillStyle = paper; g.fillText(title, w / 2, h * 0.085);
      subLine(h * 0.915, paper);
      break;
    }
    default: { // lost cat (or dog): the one every street has
      const pet = r() < 0.65 ? 'CAT' : 'DOG';
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      fit(g, 'LOST ' + pet, FONT_MONO, w * 0.2, w * 0.9); g.fillStyle = '#d00'; g.fillText('LOST ' + pet, w / 2, h * 0.1);
      g.fillStyle = '#ddd'; g.fillRect(w * 0.15, h * 0.18, w * 0.7, h * 0.4);
      g.fillStyle = '#222'; g.beginPath();
      if (pet === 'CAT') { g.arc(w / 2, h * 0.42, w * 0.16, 0, 7); g.moveTo(w * 0.36, h * 0.36); g.lineTo(w * 0.38, h * 0.24); g.lineTo(w * 0.46, h * 0.31); g.moveTo(w * 0.64, h * 0.36); g.lineTo(w * 0.62, h * 0.24); g.lineTo(w * 0.54, h * 0.31); }
      else { g.arc(w / 2, h * 0.42, w * 0.16, 0, 7); g.ellipse(w * 0.34, h * 0.4, w * 0.05, w * 0.12, 0.3, 0, 7); g.ellipse(w * 0.66, h * 0.4, w * 0.05, w * 0.12, -0.3, 0, 7); }
      g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(w * 0.44, h * 0.4, w * 0.025, 0, 7); g.arc(w * 0.56, h * 0.4, w * 0.025, 0, 7); g.fill();
      const name = pick(r, ['MOCHI', 'BISCUIT', 'TOFU', 'ZIGGY', 'PEPPER', 'NOODLE', 'CHAIRMAN', 'BEANS']);
      fit(g, '"' + name + '"', FONT_TAG, w * 0.12, w * 0.8); g.fillStyle = '#222'; g.fillText('"' + name + '"', w / 2, h * 0.65);
      g.font = `${w * 0.05}px ${FONT_MONO}`; g.fillText('PLEASE CALL', w / 2, h * 0.74);
      for (let i = 0; i < 6; i++) { const tx = (w / 6) * i; g.strokeStyle = '#aaa'; g.lineWidth = 1; g.beginPath(); g.moveTo(tx, h * 0.8); g.lineTo(tx, h); g.stroke(); }
    }
  }
  // a frame of paper edge and a crease
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, h * (0.3 + r() * 0.4)); g.lineTo(w, h * (0.3 + r() * 0.4)); g.stroke();
  return c;
}

// ---------------------------------------------------------------------------
// Background graffiti
// ---------------------------------------------------------------------------

export const TAG_WORDS = [
  'CEL', 'RIOT', 'GG', 'FUNK', 'ZOOM', 'KAOS', 'DUNE', 'PIXIE', 'ORBIT', 'NOVA', 'HYPE', 'WILD', 'BOOM', 'YO!', 'SKY',
  'ZEKE', 'MOJO', 'RUBY', 'OKAY', 'VEX', 'NEON', 'TOXIC', 'SNAP', 'KIDZ', 'FLEX', 'RAD', 'GHOST', 'BLAZE', 'WIZ', 'ECHO',
  'SODA', 'BUZZ', 'JINX', 'KOI', 'ZAP', 'DOPE', 'LUNA', 'ROCK', 'TAKO', 'MANGO', 'RIZZ', 'SLAM', 'QUAKE', 'FIZZ', 'GRIM',
  'OMG', 'KRAZY', 'YETI', 'ZERO', 'VIBE', 'NOSY', 'BONK', 'ACE', 'SUPA', 'DASH', 'PUNX', 'HAZE', 'FROG', 'MOTO', 'TOY',
];
const SHORT = ['GG', 'OK', 'YO', 'ZAP', 'ACE', 'RAD', 'KOI', 'WIZ', 'VEX', 'BOO', 'POW', 'OMG', 'SKY', 'CEL', 'JAM'];

export function tagWordOf(r: R, loc: Locale) { return loc.tags.length && r() < 0.35 ? pick(r, loc.tags) : pick(r, TAG_WORDS); }

/** fat bubble letters: a throw-up, in two colours or chrome */
function throwUp(word: string, r: R, w: number, h: number) {
  const [c, g] = cv(w, h);
  const pal = pick(r, POSTER_PALS);
  const chrome = r() < 0.35;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const size = fit(g, word, FONT_BLOCK, h * 0.56, w * 0.72);
  g.translate(w / 2, h / 2); g.rotate((r() - 0.5) * 0.2);
  g.strokeStyle = chrome ? '#000' : pal[2]; g.lineWidth = size * 0.3; g.strokeText(word, 0, 0);
  g.strokeStyle = chrome ? '#000' : pal[1]; g.lineWidth = size * 0.19; g.strokeText(word, 0, 0);
  if (chrome) { const gr = g.createLinearGradient(0, -size * 0.5, 0, size * 0.5); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#b8bccc'); gr.addColorStop(0.55, '#6c7088'); gr.addColorStop(1, '#e6e8f2'); g.strokeStyle = gr; g.fillStyle = gr; }
  else { g.strokeStyle = pal[0]; g.fillStyle = pal[0]; }
  g.lineWidth = size * 0.08; g.strokeText(word, 0, 0); g.fillText(word, 0, 0);
  // shines
  g.fillStyle = 'rgba(255,255,255,0.9)';
  const tw = g.measureText(word).width;
  for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse((r() - 0.5) * tw * 0.8, -size * 0.25, size * 0.06, size * 0.025, -0.5, 0, 7); g.fill(); }
  return c;
}

/** a stencil: square letters with bridges, one colour, a halo of overspray */
function stencil(word: string, r: R, w: number, h: number) {
  const [c, g] = cv(w, h);
  const col = pick(r, ['#111111', '#d00000', '#1f3cff', '#ffffff', '#ff2e88', '#00a878']);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const size = fit(g, word, FONT_MONO, h * 0.5, w * 0.84);
  g.translate(w / 2, h / 2);
  g.shadowColor = col; g.shadowBlur = size * 0.12;
  g.fillStyle = col; g.globalAlpha = 0.9; g.fillText(word, 0, 0);
  g.shadowBlur = 0; g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-out';
  g.fillRect(-w, -size * 0.04, w * 2, size * 0.08);
  const tw = g.measureText(word).width, n = word.length;
  for (let i = 1; i < n; i++) g.fillRect(-tw / 2 + (tw / n) * i - size * 0.03, -size, size * 0.06, size * 2);
  g.globalCompositeOperation = 'source-over';
  // a frame line, as on cut card
  if (r() < 0.5) { g.strokeStyle = col; g.lineWidth = size * 0.06; g.strokeRect(-tw / 2 - size * 0.25, -size * 0.6, tw + size * 0.5, size * 1.2); }
  return c;
}

/** a single-colour marker tag that ran */
function dripTag(word: string, r: R, w: number, h: number) {
  const [c, g] = cv(w, h);
  const col = pick(r, ['#111111', '#ff2e88', '#1ee3ff', '#ffd400', '#5cff6a', '#ff3d3d', '#ffffff', '#7a2cff']);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const size = fit(g, word, FONT_TAG, h * 0.5, w * 0.86);
  g.translate(w / 2, h * 0.42); g.rotate((r() - 0.5) * 0.25);
  g.fillStyle = col; g.fillText(word, 0, 0);
  const tw = g.measureText(word).width;
  for (let i = 0; i < 6 + word.length; i++) {
    const dx = (r() - 0.5) * tw * 0.9, l = size * (0.2 + r() * 0.6), dw = 1.5 + r() * 2.5;
    g.fillRect(dx - dw / 2, size * 0.1, dw, l); g.beginPath(); g.arc(dx, size * 0.1 + l, dw, 0, 7); g.fill();
  }
  // the flourish underline and a crown or star now and then
  g.strokeStyle = col; g.lineWidth = size * 0.05; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-tw * 0.5, size * 0.42); g.quadraticCurveTo(0, size * 0.62, tw * 0.55, size * 0.3); g.stroke();
  if (r() < 0.5) icon(g, r, r() < 0.5 ? 5 : 3, tw * 0.5, -size * 0.45, size * 0.2, col, col);
  return c;
}

/** a slap: HELLO MY NAME IS, or a vinyl sticker, tagged in marker */
function slap(word: string, r: R, w: number, h: number) {
  const [c, g] = cv(w, h);
  const sw = h * 1.5, sh = h * 0.9, x0 = (w - sw) / 2, y0 = (h - sh) / 2;
  g.translate(w / 2, h / 2); g.rotate((r() - 0.5) * 0.35); g.translate(-w / 2, -h / 2);
  const hello = r() < 0.55;
  const band = hello ? pick(r, ['#d01c1c', '#1c5bd0', '#12a150', '#ff7a00']) : pick(r, ['#ffd400', '#ff2e88', '#1ee3ff', '#ffffff', '#c6ff00']);
  g.fillStyle = band; g.beginPath(); g.roundRect(x0, y0, sw, sh, sh * 0.08); g.fill();
  g.fillStyle = '#fff';
  if (hello) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${sh * 0.16}px ${FONT_BLOCK}`; g.fillText('HELLO', w / 2, y0 + sh * 0.13);
    g.font = `${sh * 0.07}px ${FONT_MONO}`; g.fillText('MY NAME IS', w / 2, y0 + sh * 0.26);
    g.fillRect(x0 + sh * 0.06, y0 + sh * 0.34, sw - sh * 0.12, sh * 0.52);
    const size = fit(g, word, FONT_TAG, sh * 0.4, sw * 0.8); void size;
    g.fillStyle = '#111'; g.fillText(word, w / 2, y0 + sh * 0.6);
  } else {
    g.strokeStyle = INK; g.lineWidth = 4; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    fit(g, word, FONT_BLOCK, sh * 0.5, sw * 0.82);
    g.lineWidth = sh * 0.08; g.lineJoin = 'round'; g.strokeStyle = INK; g.strokeText(word, w / 2, h / 2);
    g.fillStyle = band === '#ffffff' ? '#ff2e88' : '#ffffff'; g.fillText(word, w / 2, h / 2);
  }
  return c;
}

/** a little painted character: a blob with big eyes, sometimes a speech bubble */
function character(word: string, r: R, w: number, h: number) {
  const [c, g] = cv(w, h);
  const pal = pick(r, POSTER_PALS);
  const s = h * 0.36, cx = w * 0.32, cy = h * 0.55;
  g.lineJoin = 'round'; g.lineCap = 'round'; g.lineWidth = s * 0.09; g.strokeStyle = pal[2]; g.fillStyle = pal[0];
  const kind = Math.floor(r() * 4);
  g.beginPath();
  if (kind === 0) g.arc(cx, cy, s, 0, 7); // round
  else if (kind === 1) { g.moveTo(cx - s, cy + s); g.lineTo(cx - s, cy - s * 0.3); g.quadraticCurveTo(cx, cy - s * 1.6, cx + s, cy - s * 0.3); g.lineTo(cx + s, cy + s); for (let i = 0; i < 4; i++) g.lineTo(cx + s - (i + 0.5) * s * 0.5, cy + s * (i % 2 ? 1 : 0.7)); g.closePath(); } // ghost
  else if (kind === 2) g.roundRect(cx - s, cy - s, s * 2, s * 2, s * 0.3); // box
  else { g.moveTo(cx, cy - s * 1.2); for (let i = 1; i < 16; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 8, rr = i % 2 ? s * 0.8 : s * 1.15; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); } // spiky
  g.fill(); g.stroke();
  // eyes
  for (const e of [-1, 1]) {
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx + e * s * 0.35, cy - s * 0.15, s * 0.26, s * 0.32, 0, 0, 7); g.fill(); g.stroke();
    g.fillStyle = pal[2]; g.beginPath(); g.arc(cx + e * s * 0.3 + s * 0.06, cy - s * 0.1, s * 0.12, 0, 7); g.fill();
  }
  g.beginPath(); if (r() < 0.5) g.arc(cx, cy + s * 0.35, s * 0.35, 0.2, Math.PI - 0.2); else { g.moveTo(cx - s * 0.3, cy + s * 0.45); g.lineTo(cx + s * 0.3, cy + s * 0.45); } g.stroke();
  if (r() < 0.65) {
    // speech bubble with the word
    const bx = w * 0.72, by = h * 0.3;
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(bx, by, w * 0.22, h * 0.2, 0, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(bx - w * 0.14, by + h * 0.12); g.lineTo(cx + s * 0.7, cy - s * 0.6); g.lineTo(bx - w * 0.06, by + h * 0.17); g.fillStyle = '#fff'; g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, word, FONT_TAG, h * 0.18, w * 0.36); g.fillStyle = pal[2]; g.fillText(word, bx, by);
  }
  return c;
}

/** spray marks: arrows, crowns, stars, hearts, an X, scribbled in one colour */
function mark(_word: string, r: R, w: number, h: number) {
  const [c, g] = cv(w, h);
  const col = pick(r, ['#ff2e88', '#ffd400', '#1ee3ff', '#ffffff', '#111111', '#5cff6a', '#ff6a00']);
  g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = h * 0.06;
  g.shadowColor = col; g.shadowBlur = h * 0.04;
  const k = Math.floor(r() * 5);
  g.translate(w / 2, h / 2); g.rotate((r() - 0.5) * 0.8);
  g.beginPath();
  if (k === 0) { g.moveTo(-w * 0.35, 0); g.quadraticCurveTo(0, -h * 0.35, w * 0.3, 0); g.moveTo(w * 0.18, -h * 0.15); g.lineTo(w * 0.32, 0); g.lineTo(w * 0.16, h * 0.13); g.stroke(); } // arrow
  else if (k === 1) { g.moveTo(-h * 0.3, -h * 0.3); g.lineTo(h * 0.3, h * 0.3); g.moveTo(h * 0.3, -h * 0.3); g.lineTo(-h * 0.3, h * 0.3); g.stroke(); } // X
  else if (k === 2) { g.lineWidth = h * 0.04; for (let i = 0; i < 3; i++) { g.moveTo(-w * 0.3, (i - 1) * h * 0.18); for (let x = -w * 0.3; x < w * 0.3; x += w * 0.05) g.lineTo(x, (i - 1) * h * 0.18 + (r() - 0.5) * h * 0.15); } g.stroke(); } // scribble
  else icon(g, r, k === 3 ? 5 : r() < 0.5 ? 3 : 4, 0, 0, h * 0.3, 'rgba(0,0,0,0)', col);
  return c;
}

const STYLES = [
  (word: string, r: R, seed: number) => graffitiTag(word, seed, 512, 256),
  (word: string, r: R) => throwUp(word.length > 4 ? pick(r, SHORT) : word, r, 512, 256),
  (word: string, r: R) => stencil(word, r, 512, 256),
  (word: string, r: R) => dripTag(word, r, 512, 256),
  (word: string, r: R) => slap(word, r, 512, 256),
  (word: string, r: R) => character(word, r, 512, 256),
  (word: string, r: R) => mark(word, r, 512, 256),
  (word: string, r: R, seed: number) => graffitiPiece(word, seed, 512, 256, r() < 0.5 ? 'tag' : 'block'),
];
/** how often each style comes up: marker tags and throw-ups most, pieces least */
const WEIGHT = [5, 4, 2, 4, 2, 1.5, 1.5, 1];
const WSUM = WEIGHT.reduce((a, b) => a + b, 0);

/** One bit of background graffiti, of any style, into a box on `g`. */
export function wallTag(g: CanvasRenderingContext2D, r: R, x: number, y: number, w: number, h: number, seed: number, loc: Locale, only?: number) {
  let k = only ?? 0;
  if (only === undefined) { let t = r() * WSUM; while (t > WEIGHT[k]) { t -= WEIGHT[k]; k++; } }
  const word = tagWordOf(r, loc);
  g.drawImage(STYLES[Math.min(k, STYLES.length - 1)](word, r, seed), x, y, w, h);
}
