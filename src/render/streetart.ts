import * as THREE from 'three';
import { still } from './squeeze';
import { mulberry32 } from '../core/math';
import { FONT_BLOCK, FONT_TAG, PALETTES } from './textures';
import { INK } from './style';
import { posterArt, wallTag } from './wallart';
import { sprayed, townAt, type Town, type Writer } from './writers';
import { keepAlive } from './dispose';
import { GPU } from '../core/gpu';
import { Layers, pixels, type Design, type WallSet } from './layers';
import { DESIGNS } from './facades';
import type { HouseStyle } from '../geo/region';
import { type Locale, localeAt, scriptFont, nonLatin } from '../geo/locale';
import { signKind, bigIndex, KIND_WORD, RECIPE_NAMES, STREET_LEVEL } from './bigrooms';

// Hand-painted street textures in the Jet Set Radio manner: inked window frames, cel highlights,
// grime drips under every sill, shop fronts with loud signs, roll-down shutters covered in tags,
// sticker-bombed walls, vending machines, and painted detail on the ground that reads up close.
// Everything is drawn on canvases from a fixed seed, so every player sees the same city.

export { INK };

export type Facade = 'glass' | 'flats' | 'house' | 'shed' | 'stone' | 'gothic' | 'islamic' | 'eastasian' | 'castle' | 'indic' | 'park';
/** the landmark dresses: no shops, no tags, no rooms behind the windows */
export const MONUMENT = new Set<Facade>(['stone', 'gothic', 'islamic', 'eastasian', 'castle', 'indic']);

function tex(c: HTMLCanvasElement, opts: { clampT?: boolean; srgb?: boolean } = {}) {
  const t = still(new THREE.CanvasTexture(c));
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = opts.clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function cv(w: number, h: number, read = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', read ? { willReadFrequently: true } : undefined)!];
}

/** A rectangle with a thick ink outline, the basic unit of the look. */
export function inkRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, ink = 3) {
  g.fillStyle = fill; g.fillRect(x, y, w, h);
  g.strokeStyle = INK; g.lineWidth = ink; g.strokeRect(x, y, w, h);
}

/** Grime running down a wall from a ledge: flat tapered runs. */
export function drips(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, len: number, alpha = 0.16) {
  const n = 2 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const dx = x + r() * w, l = len * (0.4 + r() * 0.6), ww = 2 + r() * 5;
    g.fillStyle = `rgba(20,8,43,${alpha * 0.8})`;
    g.beginPath(); g.moveTo(dx - ww / 2, y); g.lineTo(dx + ww / 2, y); g.lineTo(dx + ww * 0.15, y + l); g.lineTo(dx - ww * 0.15, y + l); g.fill();
  }
}

/**
 * While a facade is painted, its glass is also drawn white into this mask (and anything painted
 * over the glass afterwards, like curtains and glazing bars, black), so the wall shader knows where
 * to show the rooms behind the windows.
 */
let GLASS: CanvasRenderingContext2D | null = null;
export function unglass(f: (m: CanvasRenderingContext2D) => void) { if (GLASS) { GLASS.fillStyle = '#000'; GLASS.strokeStyle = '#000'; f(GLASS); } }
/**
 * Curtains and blinds drawn over the glass: not glass (red 0) but marked in green, so a big room
 * (a lobby, a restaurant: see rooms.ts) can take them down and dress its windows all alike.
 */
export function undress(f: (m: CanvasRenderingContext2D) => void) { if (GLASS) { GLASS.fillStyle = '#0f0'; GLASS.strokeStyle = '#0f0'; f(GLASS); } }

/** Glass with a two-tone cel highlight: a pale diagonal streak and a thin second one. */
export function pane(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dark: string, light: string) {
  if (GLASS) { GLASS.fillStyle = '#fff'; GLASS.fillRect(x, y, w, h); }
  g.fillStyle = dark; g.fillRect(x, y, w, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = light;
  g.beginPath(); g.moveTo(x + w * 0.12, y + h); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.78, y); g.lineTo(x + w * 0.35, y + h); g.fill();
  g.beginPath(); g.moveTo(x + w * 0.5, y + h); g.lineTo(x + w * 0.93, y); g.lineTo(x + w * 1.0, y); g.lineTo(x + w * 0.57, y + h); g.fill();
  // a shaded top edge, as if from the frame
  g.fillStyle = 'rgba(20,10,50,0.35)'; g.fillRect(x, y, w, h * 0.12);
  g.restore();
}

export const CURTAINS = ['#ff8fbc', '#ffd96a', '#7fe3e8', '#c2a3ff', '#ffa76a', '#a8f0b0', '#ffffff', '#ffffff'];
export const LIT = ['#ffd98a', '#ffd98a', '#ffd98a', '#ff9ad8', '#9af3ff', '#fff0c0'];

const DOORS = ['#d9415c', '#2e7d8c', '#3b3a8c', '#e09a2b', '#2f6e4f', '#1a1030'];

/**
 * House walls in the local manner, same 4 x 4 bay grid (door at storey 3, bay 1):
 * siding: painted weatherboard with shutters; render: stucco with louvred shutters and iron rails;
 * brick: coursed brick (in its own colour; the tint stays near white) with stone sills and lintels;
 * timber: vertical board-and-batten with white trim; panel: factory wall panels, aluminium sashes,
 * an outdoor air-con unit and a little metal balcony.
 */
function houseFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number, style: HouseStyle, litCol: () => string, variant = 0) {
  const S = 512, B = 128;
  if (style === 'siding') {
    g.fillStyle = 'rgba(40,25,80,0.10)';
    for (let y = 0; y < S; y += 12) g.fillRect(0, y, S, 2);
  } else if (style === 'render') {
    for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? 'rgba(40,25,80,0.06)' : 'rgba(255,255,255,0.6)'; g.fillRect(r() * S, r() * S, 2 + r() * 2, 2 + r() * 2); }
    // a darker plinth at the foot of the wall
    g.fillStyle = 'rgba(40,25,80,0.14)'; g.fillRect(0, S - 22, S, 22);
  } else if (style === 'brick') {
    const bricks = ['#b5543c', '#a84a34', '#c06a48', '#9a4232', '#c9a27a', '#b86a4a'];
    const base = bricks[Math.floor(r() * bricks.length)];
    g.fillStyle = '#e8e0d8'; g.fillRect(0, 0, S, S); // mortar
    const bh = 8, bw = 26;
    for (let y = 0, row = 0; y < S; y += bh, row++) for (let x = (row % 2) * -bw / 2; x < S; x += bw) {
      g.fillStyle = base; g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      const v = r();
      if (v < 0.25) { g.fillStyle = 'rgba(40,20,40,0.18)'; g.fillRect(x + 1, y + 1, bw - 2, bh - 2); }
      else if (v > 0.85) { g.fillStyle = 'rgba(255,230,200,0.18)'; g.fillRect(x + 1, y + 1, bw - 2, bh - 2); }
    }
  } else if (style === 'timber') {
    for (let x = 0; x < S; x += 22) {
      g.fillStyle = 'rgba(40,25,80,0.16)'; g.fillRect(x, 0, 6, S);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 6, 0, 2, S);
    }
    // white corner boards at the tile edges
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 10, S); g.fillRect(S - 10, 0, 10, S);
    g.fillStyle = INK; g.fillRect(10, 0, 2, S); g.fillRect(S - 12, 0, 2, S);
  } else {
    // panel: big factory panels with fine grooves
    g.fillStyle = 'rgba(40,25,80,0.07)'; for (let y = 0; y < S; y += 6) g.fillRect(0, y, S, 1);
    g.fillStyle = 'rgba(40,25,80,0.22)';
    for (let y = 0; y < S; y += 64) g.fillRect(0, y, S, 2);
    for (let x = 0; x < S; x += 192) g.fillRect(x, 0, 2, S);
  }
  const sh = ['#3f8fa6', '#2f6e4f', '#c2475a', '#6b5fb4', '#e0a030', '#2f5a8a'][Math.floor(r() * 6)];
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B;
    // the layout: 0 checkerboard, 1 every bay above the ground floor, 2 the outer bays and every
    // other storey, 3 a picture window beside the door at the far end
    const door = variant === 2 ? 2 : variant === 3 ? 3 : 1;
    if (fy === 3 && bx === door) {
      const dc = style === 'panel' ? '#6a6e7a' : DOORS[Math.floor(r() * DOORS.length)];
      if (style === 'brick') inkRect(g, x + 32, y + 22, 64, 10, '#f2ece0', 2); // stone lintel
      inkRect(g, x + 38, y + 30, 52, B - 30, dc, 3);
      if (style === 'panel') { g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(x + 62, y + 34, 4, B - 38); }
      else { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 46, y + 40, 14, 40); }
      g.fillStyle = INK; g.beginPath(); g.arc(x + 80, y + 76, 3, 0, 7); g.fill();
      inkRect(g, x + 96, y + 34, 10, 14, '#fff2a8', 2);
      h.fillStyle = '#ffe2a0'; h.fillRect(x + 96, y + 34, 10, 14);
      continue;
    }
    const win = variant === 1 ? fy < 3 || bx % 2 === 0 : variant === 2 ? bx === 0 || bx === 3 || fy % 2 === 1 : variant === 3 ? (bx + fy) % 2 === 1 && fy < 3 : (bx + fy) % 2 === 0;
    if (variant === 3 && fy === 3 && bx === 1) {
      // a picture window across two bays
      const wx = x + 24, wy = y + 22, ww = 2 * B - 48, wh = B - 54;
      inkRect(g, wx - 6, wy - 6, ww + 12, wh + 12, '#ffffff', 3);
      pane(g, wx, wy, ww, wh, '#334078', '#7d8fd8');
      g.fillStyle = '#ffffff'; for (const k of [1, 2]) g.fillRect(wx + (ww * k) / 3 - 2, wy, 4, wh);
      unglass((m) => { for (const k of [1, 2]) m.fillRect(wx + (ww * k) / 3 - 2, wy, 4, wh); });
      inkRect(g, wx - 10, wy + wh + 6, ww + 20, 8, '#f2ece0', 2);
      if (r() < 0.6) { h.fillStyle = litCol(); h.fillRect(wx, wy, ww, wh); }
      continue;
    }
    if (!win) continue;
    if (style === 'panel') {
      // aluminium sash window, a shutter box over it, sometimes a rail or an AC unit
      const wx = x + 24, wy = y + 30, ww = B - 48, wh = B - 70;
      inkRect(g, wx - 4, wy - 16, ww + 8, 12, '#c9ccd6', 2);
      inkRect(g, wx - 4, wy - 4, ww + 8, wh + 8, '#b8bcc8', 3);
      pane(g, wx, wy, ww, wh, '#3a4470', '#8a9ad8');
      g.fillStyle = '#b8bcc8'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      unglass((m) => m.fillRect(wx + ww / 2 - 2, wy, 4, wh));
      if (fy < 3 && r() < 0.5) {
        const ry = wy + wh + 6;
        g.fillStyle = INK; g.fillRect(wx - 14, ry, ww + 28, 3); g.fillRect(wx - 14, ry + 26, ww + 28, 3);
        for (let k = wx - 12; k < wx + ww + 14; k += 8) g.fillRect(k, ry, 2, 28);
      } else if (r() < 0.6) {
        const ax = x + B - 36;
        inkRect(g, ax, y + B - 30, 30, 26, '#eceef2', 2);
        g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(ax + 12, y + B - 17, 8, 0, 7); g.stroke();
      }
      drips(g, r, wx, wy + wh + 4, ww, 14, 0.1);
      if (r() < 0.45) { h.fillStyle = litCol(); h.fillRect(wx, wy, ww, wh); }
      continue;
    }
    const tall = style === 'render';
    const wx = x + 34, wy = y + (tall ? 18 : 26), ww = B - 68, wh = B - (tall ? 44 : 56);
    if (style === 'siding' || (style === 'render' && r() < 0.6)) {
      // shutters either side (louvred on render)
      const sc = style === 'render' ? ['#2f7a5a', '#2f5a8a', '#6a8aa0', '#8a5a3c', '#3f8fa6'][Math.floor(r() * 5)] : sh;
      for (const sx of [wx - 22, wx + ww + 4]) {
        inkRect(g, sx, wy, 18, wh, sc, 2);
        g.fillStyle = 'rgba(20,10,50,0.3)'; for (let k = 6; k < wh; k += 7) g.fillRect(sx + 3, wy + k, 12, 2);
      }
    }
    if (style === 'brick') {
      inkRect(g, wx - 10, wy - 14, ww + 20, 10, '#f2ece0', 2); // lintel
      inkRect(g, wx - 10, wy + wh + 4, ww + 20, 8, '#f2ece0', 2); // sill
    }
    const trim = style === 'timber' ? 10 : 4;
    inkRect(g, wx - trim, wy - trim, ww + trim * 2, wh + trim * 2, '#ffffff', 3);
    pane(g, wx, wy, ww, wh, '#334078', '#7d8fd8');
    g.strokeStyle = '#ffffff'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(wx + ww / 2, wy); g.lineTo(wx + ww / 2, wy + wh);
    if (style !== 'render') { g.moveTo(wx, wy + wh / 2); g.lineTo(wx + ww, wy + wh / 2); }
    g.stroke();
    unglass((m) => { m.fillRect(wx + ww / 2 - 2, wy, 4, wh); if (style !== 'render') m.fillRect(wx, wy + wh / 2 - 2, ww, 4); });
    if (style === 'render' && fy < 3 && r() < 0.35) {
      // a wrought-iron rail across the lower window
      const ry = wy + wh - 26;
      g.fillStyle = INK; g.fillRect(wx - 8, ry, ww + 16, 3);
      for (let k = wx - 6; k < wx + ww + 8; k += 7) g.fillRect(k, ry, 2, 26);
      g.fillRect(wx - 8, wy + wh - 2, ww + 16, 3);
      unglass((m) => { m.fillRect(wx - 8, ry, ww + 16, 3); for (let k = wx - 6; k < wx + ww + 8; k += 7) m.fillRect(k, ry, 2, 26); });
    } else if (style !== 'brick' && r() < 0.4) {
      // flower box
      inkRect(g, wx - 6, wy + wh + 4, ww + 12, 10, '#8a5a3c', 2);
      for (let k = 0; k < 6; k++) { g.fillStyle = ['#ff5c8a', '#ffd23f', '#ffffff', '#ff8c42'][k % 4]; g.beginPath(); g.arc(wx + 2 + k * (ww / 5), wy + wh + 2, 4, 0, 7); g.fill(); }
    }
    drips(g, r, wx, wy + wh + 14, ww, 20, 0.12);
    if (r() < 0.45) { h.fillStyle = litCol(); h.fillRect(wx, wy, ww, wh); }
  }
}

/** Facade tile: 4 bays x 4 storeys (12 m x 12.8 m) plus a matching lit-window map for the night. */
/**
 * Monumental stone: a giant order of fluted columns between tall arched openings, a cornice with
 * dentils, a balustrade and pedimented niches, over faint ashlar joints. One 12.8 m tile is one
 * "storey" of the order, so tall landmarks stack it like a temple front. White, tinted by vertex colour.
 */
function stoneFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number) {
  const S = 512, B = 128;
  const SH = 'rgba(70,50,120,0.22)', DEEP = 'rgba(50,35,100,0.38)', HI = 'rgba(255,255,255,0.9)';
  // ashlar: faint horizontal courses and staggered joints
  g.fillStyle = 'rgba(90,70,120,0.12)';
  for (let y = 0; y < S; y += 32) {
    g.fillRect(0, y, S, 2);
    for (let x = ((y / 32) % 2) * 32; x < S; x += 64) g.fillRect(x, y, 2, 32);
  }
  // cornice band at the top of the tile: a projecting moulding, dentils, a shadow under it
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, 40);
  g.fillStyle = INK; g.fillRect(0, 0, S, 3); g.fillRect(0, 38, S, 3);
  g.fillStyle = HI; g.fillRect(0, 5, S, 5);
  g.fillStyle = SH; g.fillRect(0, 14, S, 4);
  g.fillStyle = DEEP; for (let x = 0; x < S; x += 16) g.fillRect(x + 4, 22, 8, 12);
  g.fillStyle = DEEP; g.fillRect(0, 41, S, 10);
  // a balustrade band two thirds down
  const by = 318;
  g.fillStyle = '#ffffff'; g.fillRect(0, by, S, 12); g.fillRect(0, by + 52, S, 10);
  g.fillStyle = INK; g.fillRect(0, by, S, 2); g.fillRect(0, by + 12, S, 2); g.fillRect(0, by + 50, S, 2); g.fillRect(0, by + 62, S, 2);
  g.fillStyle = DEEP; g.fillRect(0, by + 14, S, 36);
  for (let x = 6; x < S; x += 14) {
    g.fillStyle = '#ffffff';
    g.beginPath(); g.ellipse(x + 4, by + 32, 5, 14, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = SH; g.fillRect(x + 5, by + 20, 3, 26);
  }
  g.fillStyle = SH; g.fillRect(0, by + 64, S, 6);
  for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, cx = x + B / 2;
    // tall arched opening between the columns
    const aw = 56, ax = cx - aw / 2, top = 96, bot = 300;
    g.fillStyle = '#f4f0fa';
    g.beginPath(); g.moveTo(ax - 8, bot); g.lineTo(ax - 8, top); g.arc(cx, top, aw / 2 + 8, Math.PI, 0); g.lineTo(ax + aw + 8, bot); g.closePath(); g.fill();
    g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
    // a tall arched window, glazed and barred, over a solid panel: a window, never a doorway or a
    // shop front (a dark opening to the ground reads as an arcade of shops at street level)
    const sill = bot - 52;
    g.fillStyle = '#4c5590';
    g.beginPath(); g.moveTo(ax, sill); g.lineTo(ax, top); g.arc(cx, top, aw / 2, Math.PI, 0); g.lineTo(ax + aw, sill); g.closePath(); g.fill();
    g.fillStyle = 'rgba(150,170,235,0.45)'; g.fillRect(ax + 4, top + 6, 12, sill - top - 10);
    g.fillStyle = '#ffffff';
    g.fillRect(cx - 2, top - aw / 2 + 2, 4, sill - top + aw / 2 - 2);
    for (let y = top + 28; y < sill - 8; y += 30) g.fillRect(ax, y, aw, 3);
    g.fillStyle = INK; g.fillRect(ax - 8, sill, aw + 16, 3);
    // the panel under it, and a sill
    inkRect(g, ax + 4, sill + 10, aw - 8, bot - sill - 16, '#f4f0fa', 2);
    g.fillStyle = SH; g.fillRect(ax + 8, sill + 14, aw - 16, 4);
    inkRect(g, ax - 12, sill - 2, aw + 24, 9, '#ffffff', 2);
    // inner depth: a shadow down one side
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx - 8, top - aw / 2 - 10); g.lineTo(cx + 8, top - aw / 2 - 10); g.lineTo(cx + 5, top - aw / 2 + 4); g.lineTo(cx - 5, top - aw / 2 + 4); g.closePath(); g.fill();
    g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
    g.fillStyle = 'rgba(50,35,100,0.3)'; g.fillRect(ax + aw - 8, top, 6, sill - top);
    if (r() < 0.3) { h.fillStyle = 'rgba(255,214,150,0.55)'; h.fillRect(ax, top, aw, sill - top); }
    // a pedimented niche below the balustrade
    const nw = 40, nx = cx - nw / 2, ny = 412, nh = 72;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(nx - 10, ny - 4); g.lineTo(cx, ny - 26); g.lineTo(nx + nw + 10, ny - 4); g.closePath(); g.fill();
    g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = SH; g.fillRect(nx - 10, ny - 4, nw + 20, 5);
    inkRect(g, nx, ny, nw, nh, '#4a4378', 2.5);
    g.fillStyle = 'rgba(160,150,220,0.5)'; g.fillRect(nx + nw - 8, ny + 2, 5, nh - 4);
    // fluted column at the bay edge, with capital and base
    const cw = 30, colX = x - cw / 2;
    for (const ox of [0, S]) {
      const X = colX + ox;
      g.fillStyle = '#ffffff'; g.fillRect(X, 51, cw, S - 51);
      g.fillStyle = SH; g.fillRect(X + cw - 8, 51, 8, S - 51);
      g.fillStyle = 'rgba(90,70,140,0.25)'; for (let k = 5; k < cw - 8; k += 6) g.fillRect(X + k, 60, 2, S - 70);
      g.fillStyle = INK; g.fillRect(X - 1, 51, 2, S - 51); g.fillRect(X + cw - 1, 51, 2, S - 51);
      // capital under the cornice
      inkRect(g, X - 6, 51, cw + 12, 14, '#ffffff', 2);
      g.fillStyle = SH; g.fillRect(X - 4, 62, cw + 8, 3);
      // plinth at the bottom of the tile
      inkRect(g, X - 5, S - 18, cw + 10, 18, '#ffffff', 2);
    }
  }
}

/** ashlar courses with staggered joints, `ch` px high */
function ashlar(g: CanvasRenderingContext2D, r: () => number, ch: number, alpha: number, rough = 0) {
  const S = 512;
  for (let y = 0, row = 0; y < S; y += ch, row++) {
    g.fillStyle = `rgba(90,70,120,${alpha})`;
    g.fillRect(0, y, S, 2);
    let x = (row % 2) * ch * 0.9;
    while (x < S) {
      const w = ch * (1.4 + (rough ? r() * rough : 0.6));
      g.fillRect(x, y, 2, ch);
      if (rough && r() < 0.5) { g.fillStyle = `rgba(90,70,120,${alpha * (0.3 + r() * 0.5)})`; g.fillRect(x + 2, y + 2, w - 4, ch - 4); g.fillStyle = `rgba(90,70,120,${alpha})`; }
      x += w;
    }
  }
}

/** a pointed (two-centred) arch: springing at y, `w` wide, `rise` the pointed part's height */
function lancet(g: CanvasRenderingContext2D, x: number, y: number, w: number, bot: number) {
  g.beginPath();
  g.moveTo(x, bot); g.lineTo(x, y);
  g.arc(x + w, y, w, Math.PI, Math.PI * 5 / 3);
  g.arc(x, y, w, Math.PI * 4 / 3, 0);
  g.lineTo(x + w, bot); g.closePath();
}

const JEWELS = ['#2f4fd8', '#d8304a', '#f2b632', '#2fae6a', '#7a3cd8', '#3cb8e8'];

/**
 * Gothic: grey ashlar, a buttress at every bay edge with stepped set-offs, a tall lancet of stained
 * glass in leaded panes with tracery, a quatrefoil over it, and a string course.
 */
function gothicFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number) {
  const S = 512, B = 128, SH = 'rgba(60,45,110,0.28)';
  ashlar(g, r, 28, 0.13);
  // string course near the top
  g.fillStyle = '#f4f2f8'; g.fillRect(0, 16, S, 12);
  g.fillStyle = INK; g.fillRect(0, 16, S, 2); g.fillRect(0, 28, S, 2);
  g.fillStyle = SH; g.fillRect(0, 30, S, 6);
  for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, cx = x + B / 2;
    const ww = 26, wx = cx - ww, top = 150, bot = 470;
    // deep reveal, then the glass
    g.fillStyle = '#e8e4f0'; lancet(g, wx - 9, top, ww + 9, bot + 8); g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
    g.save(); lancet(g, wx, top, ww, bot); g.clip();
    for (let py = top - ww * 1.8; py < bot; py += 18) for (let px = wx; px < wx + ww * 2; px += 13) {
      g.fillStyle = JEWELS[Math.floor(r() * JEWELS.length)]; g.fillRect(px, py, 13, 18);
      if (r() < 0.6) { h.fillStyle = g.fillStyle; h.globalAlpha = 0.8; h.fillRect(px, py, 13, 18); h.globalAlpha = 1; }
    }
    g.strokeStyle = 'rgba(26,16,48,0.85)'; g.lineWidth = 1.5;
    for (let py = top - ww * 1.8; py < bot; py += 18) { g.beginPath(); g.moveTo(wx, py); g.lineTo(wx + ww * 2, py); g.stroke(); }
    for (let px = wx; px < wx + ww * 2; px += 13) { g.beginPath(); g.moveTo(px, top - ww * 2); g.lineTo(px, bot); g.stroke(); }
    // a cel glint
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(wx + 5, top, 5, bot - top);
    g.restore();
    // mullion and tracery
    g.fillStyle = '#f4f2f8'; g.fillRect(cx - 3, top - 4, 6, bot - top + 4);
    g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(cx - 3, top - 4, 6, bot - top + 4);
    g.lineWidth = 4; g.strokeStyle = '#f4f2f8';
    g.beginPath(); g.arc(cx, top - 6, 10, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1.5; g.strokeStyle = INK; g.beginPath(); g.arc(cx, top - 6, 12, 0, Math.PI * 2); g.stroke();
    // quatrefoil above
    const qy = 80;
    g.fillStyle = '#f4f2f8';
    for (const [ox, oy] of [[-9, 0], [9, 0], [0, -9], [0, 9]]) { g.beginPath(); g.arc(cx + ox, qy + oy, 10, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#3a3366';
    for (const [ox, oy] of [[-7, 0], [7, 0], [0, -7], [0, 7]]) { g.beginPath(); g.arc(cx + ox, qy + oy, 6, 0, Math.PI * 2); g.fill(); }
    // buttress at the bay edge: a pier with two sloped set-offs
    for (const ox of [0, S]) {
      const X = x - 14 + ox;
      g.fillStyle = '#fbfaff'; g.fillRect(X, 36, 28, S - 36);
      g.fillStyle = SH; g.fillRect(X + 18, 36, 10, S - 36);
      g.fillStyle = INK; g.fillRect(X - 1, 36, 2, S - 36); g.fillRect(X + 27, 36, 2, S - 36);
      for (const sy of [200, 380]) {
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(X - 4, sy); g.lineTo(X + 32, sy); g.lineTo(X + 32, sy + 10); g.lineTo(X - 4, sy + 10); g.closePath(); g.fill();
        g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
        g.fillStyle = SH; g.fillRect(X - 4, sy + 10, 36, 5);
      }
    }
  }
}

/**
 * Islamic: smooth plaster, a frieze of eight-pointed star tiles in blue and turquoise under the
 * parapet, and in every bay a pointed horseshoe arch framed in tile, with a carved lattice screen.
 */
function islamicFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number) {
  const S = 512, B = 128, SH = 'rgba(80,50,110,0.22)';
  g.fillStyle = 'rgba(120,90,60,0.06)'; for (let i = 0; i < 40; i++) g.fillRect(r() * S, r() * S, 20 + r() * 60, 2);
  // the tile frieze
  const fy = 18, fh = 44;
  g.fillStyle = '#1f4fa8'; g.fillRect(0, fy, S, fh);
  g.fillStyle = INK; g.fillRect(0, fy - 2, S, 3); g.fillRect(0, fy + fh, S, 3);
  for (let x = 16; x < S + 32; x += 32) {
    const cy = fy + fh / 2;
    g.fillStyle = '#3cc8d8';
    g.beginPath();
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, rr = k % 2 ? 8 : 15; g.lineTo(x + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, cy, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f2c24a'; g.fillRect(x + 14, cy - 2, 4, 4);
  }
  // a band of muqarnas-ish teeth under the frieze
  g.fillStyle = SH; for (let x = 0; x < S; x += 16) { g.beginPath(); g.moveTo(x, fy + fh + 3); g.lineTo(x + 16, fy + fh + 3); g.lineTo(x + 8, fy + fh + 16); g.closePath(); g.fill(); }
  for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, cx = x + B / 2;
    const aw = 34, top = 190, bot = 486;
    // tile frame
    inkRect(g, cx - aw - 18, top - aw - 50, (aw + 18) * 2, bot - top + aw + 50, '#2a62c0', 3);
    g.fillStyle = '#3cc8d8'; for (let y = top - aw - 44; y < bot; y += 12) { g.fillRect(cx - aw - 14, y, 6, 6); g.fillRect(cx + aw + 8, y, 6, 6); }
    // the arch: pointed horseshoe
    const arch = (w: number, lift: number) => {
      g.beginPath();
      g.moveTo(cx - w * 0.86, bot); g.lineTo(cx - w * 0.86, top);
      g.bezierCurveTo(cx - w * 1.15, top - w * 0.9 - lift, cx - w * 0.2, top - w * 1.15 - lift, cx, top - w * 1.35 - lift);
      g.bezierCurveTo(cx + w * 0.2, top - w * 1.15 - lift, cx + w * 1.15, top - w * 0.9 - lift, cx + w * 0.86, top);
      g.lineTo(cx + w * 0.86, bot); g.closePath();
    };
    g.fillStyle = '#fbf6ea'; arch(aw + 8, 4); g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#4a3a6a'; arch(aw, 0); g.fill();
    // lattice screen in the lower part
    g.save(); arch(aw, 0); g.clip();
    g.strokeStyle = '#c89a5a'; g.lineWidth = 3;
    for (let k = -200; k < 300; k += 12) {
      g.beginPath(); g.moveTo(cx - aw + k, top + 40); g.lineTo(cx - aw + k + 200, bot + 40); g.stroke();
      g.beginPath(); g.moveTo(cx + aw - k, top + 40); g.lineTo(cx + aw - k - 200, bot + 40); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(cx + aw - 12, top - 60, 5, bot - top + 60);
    g.restore();
    if (r() < 0.5) { h.fillStyle = 'rgba(255,200,120,0.6)'; h.fillRect(cx - aw * 0.8, top, aw * 1.6, bot - top); }
    // a little star roundel over the arch
    g.fillStyle = '#f2c24a'; g.beginPath();
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, rr = k % 2 ? 6 : 11; g.lineTo(cx + Math.cos(a) * rr, top - aw - 72 + Math.sin(a) * rr); }
    g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke();
  }
}

/**
 * East Asian halls: vermilion columns on a pale stone plinth, gilded and painted bracket sets in
 * blue-green under the eaves, and folding lattice doors between the columns.
 */
function eastAsianFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number) {
  const S = 512, B = 128, RED = '#c8322c', DARK = '#8a1f22';
  g.fillStyle = RED; g.fillRect(0, 0, S, S);
  // painted beams and brackets under the eaves
  g.fillStyle = '#1e7a6e'; g.fillRect(0, 0, S, 26);
  g.fillStyle = '#2b5fb0'; g.fillRect(0, 26, S, 22);
  g.fillStyle = '#f2c24a'; for (let x = 0; x < S; x += 32) { g.fillRect(x + 4, 6, 24, 4); g.beginPath(); g.arc(x + 16, 37, 6, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = INK; g.fillRect(0, 0, S, 3); g.fillRect(0, 25, S, 2); g.fillRect(0, 47, S, 3);
  for (let x = 0; x < S; x += 32) {
    inkRect(g, x + 8, 50, 16, 14, '#1e7a6e', 2);
    inkRect(g, x + 4, 64, 24, 8, '#f2c24a', 2);
  }
  g.fillStyle = 'rgba(40,10,20,0.35)'; g.fillRect(0, 72, S, 10);
  // stone plinth
  inkRect(g, 0, 470, S, 42, '#e8e2d6', 3);
  g.fillStyle = 'rgba(90,70,120,0.18)'; for (let x = 0; x < S; x += 64) g.fillRect(x, 472, 2, 40);
  for (let bx = 0; bx < 4; bx++) {
    const x = bx * B;
    // lattice doors: four leaves, a grid over paper
    const dx = x + 24, dw = B - 48, dy = 110, dh = 340;
    inkRect(g, dx - 4, dy - 4, dw + 8, dh + 8, DARK, 3);
    const lw = dw / 4;
    for (let k = 0; k < 4; k++) {
      const lx = dx + k * lw;
      g.fillStyle = '#f4e6c8'; g.fillRect(lx + 2, dy + 2, lw - 4, dh * 0.62);
      if (r() < 0.4) { h.fillStyle = 'rgba(255,210,140,0.7)'; h.fillRect(lx + 2, dy + 2, lw - 4, dh * 0.62); }
      g.strokeStyle = DARK; g.lineWidth = 2;
      for (let yy = dy + 10; yy < dy + dh * 0.62; yy += 10) { g.beginPath(); g.moveTo(lx + 2, yy); g.lineTo(lx + lw - 2, yy); g.stroke(); }
      for (let xx = lx + 7; xx < lx + lw - 2; xx += 7) { g.beginPath(); g.moveTo(xx, dy + 2); g.lineTo(xx, dy + dh * 0.62); g.stroke(); }
      // panelled lower half
      inkRect(g, lx + 3, dy + dh * 0.66, lw - 6, dh * 0.3, '#a82a28', 2);
      g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(lx, dy, lw, dh);
    }
    g.fillStyle = '#f2c24a'; g.fillRect(dx + dw / 2 - 3, dy + dh * 0.55, 6, 10);
    // the column at the bay edge
    for (const ox of [0, S]) {
      const X = x - 11 + ox;
      g.fillStyle = '#d83a32'; g.fillRect(X, 82, 22, 388);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(X + 4, 82, 4, 388);
      g.fillStyle = 'rgba(60,10,20,0.35)'; g.fillRect(X + 15, 82, 7, 388);
      g.fillStyle = INK; g.fillRect(X - 1, 82, 2, 388); g.fillRect(X + 21, 82, 2, 388);
      inkRect(g, X - 5, 458, 32, 14, '#d6d0c4', 2);
    }
  }
}

/** Castles and city walls: rough-faced blocks, arrow slits, the odd small round-headed window. */
function castleFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number) {
  const S = 512, B = 128;
  ashlar(g, r, 32, 0.2, 1.2);
  // weathering
  for (let i = 0; i < 14; i++) {
    const x = r() * S, y = r() * S, l = 60 + r() * 140;
    g.fillStyle = 'rgba(60,70,50,0.13999999999999999)'; g.fillRect(x, y, 6 + r() * 14, l);
  }
  for (let bx = 0; bx < 4; bx++) {
    const cx = bx * B + B / 2;
    if (bx % 2 === 0) {
      // arrow slit: a cross loop
      inkRect(g, cx - 5, 150, 10, 150, '#241a3a', 2);
      inkRect(g, cx - 18, 218, 36, 8, '#241a3a', 2);
      g.fillStyle = '#f0ece4'; g.fillRect(cx - 12, 142, 24, 8); g.fillRect(cx - 12, 300, 24, 8);
    } else {
      // small window, round-headed, deep set
      const w = 30, top = 210, bot = 300;
      g.fillStyle = '#efeae0'; g.beginPath(); g.moveTo(cx - w / 2 - 8, bot + 8); g.lineTo(cx - w / 2 - 8, top); g.arc(cx, top, w / 2 + 8, Math.PI, 0); g.lineTo(cx + w / 2 + 8, bot + 8); g.closePath(); g.fill();
      g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#2c2448'; g.beginPath(); g.moveTo(cx - w / 2, bot); g.lineTo(cx - w / 2, top); g.arc(cx, top, w / 2, Math.PI, 0); g.lineTo(cx + w / 2, bot); g.closePath(); g.fill();
      if (r() < 0.45) { h.fillStyle = 'rgba(255,190,110,0.75)'; h.fillRect(cx - w / 2, top - w / 2, w, bot - top + w / 2); }
    }
  }
  // a corbelled band at the top of each tile
  g.fillStyle = '#f0ece4'; g.fillRect(0, 0, S, 14);
  g.fillStyle = INK; g.fillRect(0, 14, S, 2);
  for (let x = 0; x < S; x += 32) { inkRect(g, x + 8, 16, 16, 14, '#e6e0d4', 2); }
  g.fillStyle = 'rgba(50,35,90,0.3)'; g.fillRect(0, 30, S, 6);
}

/** side of one facade design, in texels; its lit windows and glass mask are soft-edged, so half does for them */
const FACADE = 512;
/** ...as it goes on the GPU */
const side = () => (GPU.safe ? FACADE / 2 : FACADE);
/** the texture layers for `n` facade designs (see paintFacadeLayer) */
export const facadeLayers = (n: number): WallSet => ({
  map: new Layers(side(), side(), n), lit: new Layers(side() / 2, side() / 2, n), glass: new Layers(side() / 2, side() / 2, n, { srgb: false, two: true }),
});

/** paint design `k` of a facade family */
export function paintDesign(kind: Facade, seed: number, k: number, style?: HouseStyle, design = ''): Design {
  const S = FACADE;
  // (read straight back, so they're kept off the GPU)
  const [c, g] = cv(S, S, true), [e, h] = cv(S, S, true), [gm, gmc] = cv(S, S, true), T = side();
  gmc.fillStyle = '#000'; gmc.fillRect(0, 0, S, S);
  h.fillStyle = '#000000'; h.fillRect(0, 0, S, S);
  GLASS = gmc;
  paintFacade(g, h, kind, seed + k * 101, style, design);
  GLASS = null;
  const at = (src: HTMLCanvasElement, w: number, two = false) => { const [, d] = cv(w, w, true); d.imageSmoothingQuality = 'high'; d.drawImage(src, 0, 0, w, w); return pixels(d, two); };
  return { map: T === S ? pixels(g) : at(c, T), lit: at(e, T / 2), glass: at(gm, T / 2, true) };
}

function paintFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, kind: Facade, seed: number, style: HouseStyle | undefined, design: string) {
  const S = 512, B = 128;
  const r = mulberry32(seed);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  const litCol = () => LIT[Math.floor(r() * LIT.length)];
  const fn = DESIGNS[design] ?? DESIGNS[kind];
  if (fn) { fn(g, h, r, litCol); return; }

  if (kind === 'glass') {
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x = bx * B, y = fy * B;
      // reflection bands step from sky to street, cel-style
      pane(g, x + 3, y + 6, B - 6, B - 30, '#b4c0e6', '#f4f8ff');
      g.fillStyle = 'rgba(60,50,120,0.28)'; g.fillRect(x + 3, y + 6 + (B - 30) * 0.62, B - 6, (B - 30) * 0.38);
      // spandrel between floors
      g.fillStyle = '#e9ecfa'; g.fillRect(x, y + B - 24, B, 24);
      g.fillStyle = INK; g.fillRect(x, y + B - 24, B, 3);
      g.fillStyle = 'rgba(30,20,70,0.18)'; g.fillRect(x, y + B - 6, B, 6);
      if (r() < 0.45) { h.fillStyle = litCol(); h.fillRect(x + 3, y + 6, B - 6, B - 30); h.fillStyle = 'rgba(0,0,0,0.6)'; for (let k = 0; k < 3; k++) h.fillRect(x + 8 + r() * (B - 30), y + 30 + r() * 40, 10 + r() * 14, 40); }
    }
    // mullions
    g.fillStyle = INK;
    for (let bx = 0; bx <= 4; bx++) g.fillRect(bx * B - 2, 0, 4, S);
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (let bx = 0; bx < 4; bx++) g.fillRect(bx * B + 3, 0, 2, S);
    unglass((m) => { for (let bx = 0; bx <= 4; bx++) m.fillRect(bx * B - 2, 0, 7, S); });
  } else if (kind === 'flats') {
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * B;
      // floor slab line and panel joints
      g.fillStyle = 'rgba(40,25,80,0.10)'; g.fillRect(0, y + B - 10, S, 10);
      g.fillStyle = INK; g.globalAlpha = 0.35; g.fillRect(0, y + B - 10, S, 2); g.globalAlpha = 1;
      const balcony = r() < 0.35;
      for (let bx = 0; bx < 4; bx++) {
        const x = bx * B;
        const wx = x + 22, wy = y + 18, ww = B - 44, wh = B - 46;
        // frame, glass, curtains
        inkRect(g, wx - 6, wy - 6, ww + 12, wh + 12, '#f6f2ff', 3);
        pane(g, wx, wy, ww, wh, '#2c3466', '#6c7fc8');
        const cur = r();
        if (cur < 0.55) {
          g.fillStyle = CURTAINS[Math.floor(r() * CURTAINS.length)];
          const cw = ww * (0.18 + r() * 0.2);
          g.fillRect(wx, wy, cw, wh); g.fillRect(wx + ww - cw, wy, cw, wh);
          undress((m) => { m.fillRect(wx, wy, cw, wh); m.fillRect(wx + ww - cw, wy, cw, wh); });
          g.fillStyle = 'rgba(20,10,50,0.25)'; g.fillRect(wx + cw - 3, wy, 3, wh); g.fillRect(wx + ww - cw, wy, 3, wh);
        } else if (cur < 0.75) {
          // blinds half down
          const bh = wh * (0.3 + r() * 0.5);
          g.fillStyle = '#efe6d2'; g.fillRect(wx, wy, ww, bh);
          undress((m) => m.fillRect(wx, wy, ww, bh));
          g.fillStyle = 'rgba(40,25,80,0.25)'; for (let k = 4; k < bh; k += 6) g.fillRect(wx, wy + k, ww, 1.5);
        }
        g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(wx + ww / 2, wy); g.lineTo(wx + ww / 2, wy + wh); g.stroke();
        unglass((m) => m.fillRect(wx + ww / 2 - 1.5, wy, 3, wh));
        // sill and the grime it sheds
        inkRect(g, wx - 10, wy + wh + 6, ww + 20, 7, '#ffffff', 2);
        drips(g, r, wx - 6, wy + wh + 13, ww + 12, 26);
        // air-con unit
        if (!balcony && r() < 0.3) {
          const ax = r() < 0.5 ? x + 2 : x + B - 24;
          inkRect(g, ax, wy + wh - 18, 22, 20, '#d9d6e6', 2);
          g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(ax + 11, wy + wh - 8, 6, 0, Math.PI * 2); g.stroke();
        }
        if (r() < 0.4) { h.fillStyle = litCol(); h.fillRect(wx, wy, ww, wh); }
      }
      if (balcony) {
        // a railing across the storey
        const by = y + B - 40;
        g.fillStyle = '#ffffff'; g.fillRect(0, by, S, 6);
        g.fillStyle = INK; g.fillRect(0, by - 1, S, 2); g.fillRect(0, by + 6, S, 2);
        for (let k = 4; k < S; k += 12) g.fillRect(k, by + 6, 2.5, 28);
        g.fillStyle = 'rgba(40,25,80,0.16)'; g.fillRect(0, by + 8, S, 26);
      }
    }
  } else if (kind === 'house') {
    houseFacade(g, h, r, style ?? 'siding', litCol, Number(design.slice(1)) || 0);
  } else if (kind === 'stone') {
    stoneFacade(g, h, r);
  } else if (kind === 'gothic') {
    gothicFacade(g, h, r);
  } else if (kind === 'islamic') {
    islamicFacade(g, h, r);
  } else if (kind === 'eastasian') {
    eastAsianFacade(g, h, r);
  } else if (kind === 'castle') {
    castleFacade(g, h, r);
  } else {
    // corrugated cladding: cel ribs, rust runs, a strip of high windows
    for (let x = 0; x < S; x += 16) {
      g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(x, 0, 3, S);
      g.fillStyle = 'rgba(40,25,80,0.22)'; g.fillRect(x + 9, 0, 6, S);
    }
    for (let i = 0; i < 10; i++) {
      const x = r() * S, y = r() * S, l = 40 + r() * 120;
      g.fillStyle = 'rgba(170,80,30,0.24499999999999997)'; g.fillRect(x, y, 4 + r() * 8, l);
    }
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * B;
      g.fillStyle = INK; g.fillRect(0, y, S, 3);
      if (fy === 2) for (let bx = 0; bx < 4; bx++) {
        inkRect(g, bx * B + 10, y + 70, B - 20, 22, '#33406e', 3);
        g.fillStyle = '#7a8cd0'; g.fillRect(bx * B + 16, y + 74, 18, 14);
        if (r() < 0.5) { h.fillStyle = litCol(); h.fillRect(bx * B + 10, y + 70, B - 20, 22); }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Street level: one long strip of shop fronts, each bay 6 m wide and 4.2 m tall.
// ---------------------------------------------------------------------------

/** `rows` strips stacked in the texture: each building's shop front reads one of them */
export const STORE = { bayW: 6, height: 4.2, bays: 12, rows: 2 };
const SIGNS = ['RAMEN', 'CAFE', '24H', 'RECORDS', 'BOOKS', 'LAUNDRY', 'DELI', 'ARCADE', 'TATTOO', 'PIZZA', 'GAMES', 'KARAOKE', 'SKATE', 'DONUTS', 'NOODLES', 'TACOS', 'BAR', 'VINYL', 'PHOTO', 'FLOWERS', 'SNEAKERS', 'CURRY', 'DINER', 'KEBAB'];
const SIGN_COLS = ['#ff2e88', '#ffd400', '#1ee3ff', '#ff6a00', '#5cff6a', '#7a2cff', '#ff3d3d', '#00b3ff'];

function fitText(g: CanvasRenderingContext2D, text: string, font: string, size: number, maxW: number, weight = '') {
  g.font = `${weight} ${size}px ${font}`;
  const w = g.measureText(text).width;
  if (w > maxW) g.font = `${weight} ${size * (maxW / w)}px ${font}`;
}

const EN = localeAt(51.5, -0.12);
/** a sign word: local ones (in their own script) mixed with the international set */
function signWord(r: () => number, loc: Locale) { return loc.signs.length && r() < loc.mix ? loc.signs[Math.floor(r() * loc.signs.length)] : SIGNS[Math.floor(r() * SIGNS.length)]; }
/** a tag: mostly the usual Latin handles, sometimes a local word */

function stickers(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number, n: number) {
  for (let i = 0; i < n; i++) {
    const sx = x + r() * w, sy = y + r() * h, s = 8 + r() * 16;
    g.save(); g.translate(sx, sy); g.rotate((r() - 0.5) * 0.8);
    const col = SIGN_COLS[Math.floor(r() * SIGN_COLS.length)];
    if (r() < 0.5) { g.fillStyle = col; g.fillRect(-s, -s * 0.6, s * 2, s * 1.2); g.fillStyle = '#ffffff'; g.fillRect(-s * 0.7, -s * 0.15, s * 1.4, s * 0.3); }
    else { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, s * 0.8, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(0, 0, s * 0.55, 0, 7); g.fill(); }
    g.strokeStyle = INK; g.lineWidth = 1.5; g.strokeRect(-s, -s * 0.6, 0, 0);
    g.restore();
  }
}

/** something one of the town's writers put up (writers.ts), or a stray mark or sticker, in a box */
function tagOver(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number, seed: number, loc: Locale, town: Town, who?: Writer) {
  const k = r() * 21, by = who ?? town.list[Math.floor(r() * 8)];
  if (k < 8) sprayed(g, town, by, 'tag', r, x, y, w, h);
  else if (k < 14) sprayed(g, town, by, 'throw', r, x, y, w, h);
  else if (k < 14 + town.scene.stencil * 1.5) sprayed(g, town, by, 'stencil', r, x, y, w, h);
  else if (k < 17) sprayed(g, town, by, 'figure', r, x, y, w, h);
  else wallTag(g, r, x, y, w, h, seed, loc, k < 18.5 ? 2 : k < 19.8 ? 4 : 6, by.name);
}

/** a brick or block wall behind the paint */
function brickwork(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number) {
  const bh = 16 + Math.floor(r() * 3) * 4, bw = bh * (r() < 0.5 ? 2.2 : 3);
  g.fillStyle = 'rgba(40,25,80,0.1)';
  for (let yy = y, row = 0; yy < y + h; yy += bh, row++) for (let xx = x - (row % 2 ? bw / 2 : 0); xx < x + w; xx += bw) g.fillRect(Math.max(x, xx), yy, Math.min(bw - 3, x + w - Math.max(x, xx)), bh - 3);
}

/** The shop-front strip and its night map (lit windows, signs and vending machines). */
const EATERY = new Set(['cafe', 'bakery', 'diner', 'bistro', 'noodle', 'trattoria', 'pub']);

/**
 * A sign board per street-level room kind, one row each (row k is kind k, see bigrooms.ts), in the
 * same style as the shop fronts' own: a building whose shop the map knows shows this over its
 * shop windows instead of the painted strip's words (see rooms.ts). Local words where the locale
 * has one for the kind.
 */
function kindSigns(seed: number, loc: Locale) {
  const n = RECIPE_NAMES.length + 1, RW = 512, RH = 80;
  const [c, g] = cv(RW, RH * n);
  const r = mulberry32(seed ^ 0x51e7);
  RECIPE_NAMES.forEach((name, i) => {
    if (!STREET_LEVEL.has(name)) return;
    const y = (i + 1) * RH;
    const local = loc.signs.filter((w) => signKind(w) === name);
    const word = local.length && r() < Math.max(0.5, loc.mix) ? local[Math.floor(r() * local.length)] : KIND_WORD[name] ?? name.toUpperCase();
    const col = SIGN_COLS[Math.floor(r() * SIGN_COLS.length)];
    inkRect(g, 2, y + 3, RW - 4, RH - 6, col, 5);
    if (nonLatin(word)) fitText(g, word, scriptFont(loc, FONT_BLOCK), 60, RW - 66, '900'); else fitText(g, word, FONT_BLOCK, 56, RW - 66);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = INK; g.strokeText(word, RW / 2, y + RH / 2);
    g.fillStyle = '#ffffff'; g.fillText(word, RW / 2, y + RH / 2);
  });
  const t = tex(c, { clampT: true });
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

export type Storefronts = WallSet & { kinds: number[]; signs: THREE.CanvasTexture };
/** the shop fronts' strip, a bay at a time (so the loading screen can draw in between) */
export function* paintStorefronts(seed: number, loc: Locale = EN, town: Town = townAt(0, 0)): Generator<void, Storefronts> {
  const W = 512, H = 360, N = STORE.bays; // 85 px per metre both ways
  const [c, g] = cv(W * N, H * STORE.rows, true), [e, h] = cv(W * N, H * STORE.rows, true), [gm, gmc] = cv(W * N, H * STORE.rows, true);
  // (the glass mask: the shop windows show the shop inside, see bigrooms.ts)
  gmc.fillStyle = '#000'; gmc.fillRect(0, 0, W * N, H * STORE.rows); GLASS = gmc;
  // what's behind each tile's window, from its sign (row-major, as rooms.ts reads uStoreKinds)
  const kinds: number[] = new Array(N * STORE.rows).fill(0);
  const r = mulberry32(seed);
  h.fillStyle = '#000'; h.fillRect(0, 0, W * N, H * STORE.rows);
  const rows = [
    ['shop', 'shutter', 'shop', 'posters', 'vending', 'shop', 'piece', 'shutter', 'cafe', 'shop', 'posters', 'shutter'],
    ['tagwall', 'shop', 'paste', 'shutter', 'cafe', 'posters', 'shop', 'shutter', 'piece', 'shop', 'tagwall', 'vending'],
  ];
  for (let j = 0; j < N * STORE.rows; j++) {
    // (something else may have been painting meanwhile)
    GLASS = null; yield; GLASS = gmc;
    const i = j % N, row = Math.floor(j / N), x = i * W, kind = rows[row][i];
    if (i === 0) { if (row) { g.restore(); h.restore(); gmc.restore(); } for (const x of [g, h, gmc]) { x.save(); x.translate(0, row * H); } }
    const wall = ['#efe4d0', '#d9d2e8', '#f2d6c4', '#cfe3e0', '#e8e0c0'][Math.floor(r() * 5)];
    g.fillStyle = wall; g.fillRect(x, 0, W, H);
    // a fascia ledge where the storey above starts
    g.fillStyle = '#ffffff'; g.fillRect(x, 0, W, 14); g.fillStyle = INK; g.fillRect(x, 14, W, 3);
    const signCol = SIGN_COLS[Math.floor(r() * SIGN_COLS.length)];
    if (kind === 'shop' || kind === 'cafe') {
      // sign board
      inkRect(g, x + 14, 26, W - 28, 74, signCol, 5);
      // (a café front has a café's word: coffee, a bakery, a noodle bar…)
      let word = signWord(r, loc);
      for (let t = 0; kind === 'cafe' && !EATERY.has(signKind(word)) && t < 20; t++) word = signWord(r, loc);
      if (kind === 'cafe' && !EATERY.has(signKind(word))) word = 'CAFE';
      // (negative on a café front: rooms.ts opens its menu board when the shop is known to be something else)
      kinds[j] = bigIndex(signKind(word) || (kind === 'cafe' ? 'cafe' : 'supermarket')) * (kind === 'cafe' ? -1 : 1);
      if (nonLatin(word)) fitText(g, word, scriptFont(loc, FONT_BLOCK), 60, W - 80, '900'); else fitText(g, word, FONT_BLOCK, 56, W - 80);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 8; g.strokeStyle = INK; g.strokeText(word, x + W / 2, 66);
      g.fillStyle = '#ffffff'; g.fillText(word, x + W / 2, 66);
      h.fillStyle = signCol; h.fillRect(x + 14, 26, W - 28, 74);
      h.font = g.font; h.textAlign = 'center'; h.textBaseline = 'middle'; h.fillStyle = '#ffffff'; h.fillText(word, x + W / 2, 66);
      // striped awning
      const ay = 104, ah = 42;
      const stripe = r() < 0.5 ? '#ffffff' : '#ffe9a8';
      for (let k = 0; k < 10; k++) {
        g.fillStyle = k % 2 ? stripe : signCol;
        const sx = x + 6 + k * ((W - 12) / 10);
        g.beginPath(); g.moveTo(sx, ay); g.lineTo(sx + (W - 12) / 10, ay); g.lineTo(sx + (W - 12) / 10 + 2, ay + ah); g.lineTo(sx + 2, ay + ah); g.fill();
      }
      g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(x + 6, ay, W - 12, ah);
      for (let k = 0; k < 10; k++) { g.fillStyle = k % 2 ? stripe : signCol; g.beginPath(); g.arc(x + 6 + (k + 0.5) * ((W - 12) / 10), ay + ah, (W - 12) / 20, 0, Math.PI); g.fill(); }
      // window and door
      const wy = 160, wh = H - wy - 30;
      inkRect(g, x + 20, wy, W - 150, wh, '#2a3166', 5);
      pane(g, x + 22, wy + 2, W - 154, wh - 4, '#2a3166', '#5d6fc0');
      // goods on display
      for (let k = 0; k < 7; k++) {
        g.fillStyle = SIGN_COLS[Math.floor(r() * SIGN_COLS.length)];
        const gx = x + 34 + k * ((W - 190) / 7), gh = 18 + r() * 34;
        g.fillRect(gx, wy + wh - 14 - gh, (W - 190) / 7 - 8, gh);
        g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(gx, wy + wh - 14 - gh, (W - 190) / 7 - 8, gh);
        unglass((m) => m.fillRect(gx - 1, wy + wh - 15 - gh, (W - 190) / 7 - 6, gh + 2));
      }
      // (the sill stays painted, the goods stand on it)
      unglass((m) => m.fillRect(x + 22, wy + wh - 16, W - 154, 14));
      if (kind === 'cafe') {
        // menu board
        inkRect(g, x + 40, wy + 20, 90, 70, '#1f3a2c', 3);
        unglass((m) => m.fillRect(x + 38, wy + 18, 94, 74));
        g.fillStyle = '#ffffff'; g.font = `14px ${FONT_TAG}`; g.textAlign = 'left';
        ['coffee', 'tea', 'toast', 'cake'].forEach((m, k) => g.fillText(m, x + 50, wy + 36 + k * 15));
      }
      h.fillStyle = '#ffd98a'; h.fillRect(x + 22, wy + 2, W - 154, wh - 4);
      inkRect(g, x + W - 116, wy, 90, H - wy - 10, '#3a4380', 5);
      pane(g, x + W - 108, wy + 10, 74, 120, '#3a4380', '#7b8be0');
      g.fillStyle = '#ffffff'; g.fillRect(x + W - 46, wy + 90, 6, 30);
      h.fillStyle = '#ffd98a'; h.fillRect(x + W - 108, wy + 10, 74, 120);
      stickers(g, r, x + W - 112, wy + 140, 70, 40, 3);
    } else if (kind === 'shutter') {
      // roll-down shutter with its box and a tag (or three) over it
      inkRect(g, x + 18, 30, W - 36, 34, '#b8b4c8', 4);
      const sy = 64, sh = H - sy - 10;
      g.fillStyle = '#c9c6d6'; g.fillRect(x + 24, sy, W - 48, sh);
      for (let k = 0; k < sh; k += 10) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(x + 24, sy + k, W - 48, 2); g.fillStyle = 'rgba(40,25,80,0.22)'; g.fillRect(x + 24, sy + k + 6, W - 48, 3); }
      g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(x + 24, sy, W - 48, sh);
      tagOver(g, r, x + 20, sy + 30, W - 40, 180, seed * 31 + j, loc, town);
      if (r() < 0.7) tagOver(g, r, x + 60 + r() * 140, sy + 150 + r() * 40, 260, 120, seed * 37 + j, loc, town);
      stickers(g, r, x + 30, sy + 10, W - 60, 40, 5);
      g.fillStyle = INK; g.fillRect(x + W / 2 - 20, H - 26, 40, 8);
    } else if (kind === 'posters') {
      // a stretch of wall pasted up with gig posters and stickers
      g.fillStyle = 'rgba(40,25,80,0.08)';
      for (let y = 30; y < H; y += 24) for (let k = (y / 24) % 2 ? 0 : 24; k < W; k += 48) g.fillRect(x + k, y, 46, 22);
      // the older layer underneath: torn strips of paper
      for (let k = 0; k < 6; k++) {
        g.save(); g.translate(x + 20 + r() * (W - 60), 40 + r() * 200); g.rotate((r() - 0.5) * 0.2);
        const fw = 40 + r() * 80, fh = 30 + r() * 90;
        g.drawImage(posterArt(seed * 13 + j * 31 + k + 500, loc, 128, 192), 0, 0, 128, 192 * (fh / (fw * 1.5)), 0, 0, fw, fh);
        g.fillStyle = 'rgba(240,232,215,0.45)'; g.fillRect(0, 0, fw, fh);
        g.restore();
      }
      const n = 3 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const pw = (n > 4 ? 78 : 96) + r() * 26, ph = pw * (r() < 0.75 ? 1.42 : 1.0);
        const px = x + 14 + k * ((W - 30) / n) + r() * 10, py = 36 + r() * 80;
        g.save(); g.translate(px + pw / 2, py + ph / 2); g.rotate((r() - 0.5) * 0.14);
        g.drawImage(posterArt(seed + j * 7 + k, loc, 256, Math.round(256 * (ph / pw))), -pw / 2, -ph / 2, pw, ph);
        g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(-pw / 2, -ph / 2, pw, ph);
        // a torn corner (or a strip ripped off the bottom)
        g.fillStyle = wall; g.beginPath();
        if (r() < 0.6) { g.moveTo(pw / 2, ph / 2); g.lineTo(pw / 2 - 26, ph / 2); g.lineTo(pw / 2, ph / 2 - 30); }
        else { g.moveTo(-pw / 2, ph / 2); for (let t = 0; t <= 6; t++) g.lineTo(-pw / 2 + (pw * t) / 6, ph / 2 - 10 - r() * 24); g.lineTo(pw / 2, ph / 2); }
        g.fill();
        g.restore();
      }
      stickers(g, r, x + 10, 240, W - 20, 100, 12);
      if (r() < 0.7) tagOver(g, r, x + r() * 200, 220, 300, 130, seed * 41 + j, loc, town);
    } else if (kind === 'vending') {
      // a row of vending machines under a plain wall
      drips(g, r, x, 17, W, 90, 0.14);
      for (let k = 0; k < 3; k++) {
        const vx = x + 30 + k * 156, vy = 120, vw = 140, vh = H - vy - 14;
        const body = ['#ff3d3d', '#2a7fff', '#ffffff', '#30c060'][Math.floor(r() * 4)];
        inkRect(g, vx, vy, vw, vh, body, 5);
        inkRect(g, vx + 10, vy + 12, vw - 20, 110, '#f8f6ff', 3);
        for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
          g.fillStyle = SIGN_COLS[(row * 5 + col + k) % SIGN_COLS.length];
          g.fillRect(vx + 18 + col * 22, vy + 20 + row * 34, 14, 24);
          g.fillStyle = INK; g.fillRect(vx + 18 + col * 22, vy + 46 + row * 34, 14, 3);
        }
        h.fillStyle = '#e8f4ff'; h.fillRect(vx + 10, vy + 12, vw - 20, 110);
        inkRect(g, vx + 20, vy + vh - 44, vw - 40, 26, '#1a1030', 2);
        g.fillStyle = '#ffd400'; g.fillRect(vx + vw - 34, vy + 134, 12, 18);
      }
    } else if (kind === 'paste') {
      // wheat-pasted: the same poster in a grid, a campaign gone up overnight
      brickwork(g, r, x, 17, W, H - 17);
      const cols = 3 + Math.floor(r() * 2), pw = (W - 30) / cols, ph = pw * 1.42, ps = seed * 17 + j;
      const art = posterArt(ps, loc, 256, 364);
      for (let rr = 0; rr < 2; rr++) for (let k = 0; k < cols; k++) {
        const px = x + 15 + k * pw, py = 26 + rr * (ph + 4);
        if (py + ph > H - 20 && r() < 0.5) continue;
        g.drawImage(art, px, py, pw - 3, Math.min(ph, H - 14 - py));
        if (r() < 0.35) { g.fillStyle = wall; g.beginPath(); g.moveTo(px, py + ph * 0.5); for (let t = 0; t <= 5; t++) g.lineTo(px + (pw * t) / 5, py + ph * (0.5 + r() * 0.5)); g.lineTo(px + pw, py + ph); g.lineTo(px, py + ph); g.fill(); }
      }
      g.strokeStyle = 'rgba(26,16,48,0.35)'; g.lineWidth = 2; g.strokeRect(x + 15, 26, cols * pw - 3, ph * 2 + 4);
      tagOver(g, r, x + 20 + r() * 160, 150 + r() * 60, 300, 140, seed * 43 + j, loc, town);
    } else if (kind === 'tagwall') {
      // a stretch of wall everybody has had a go at: throw-ups, tags, stencils, slaps
      brickwork(g, r, x, 17, W, H - 17);
      drips(g, r, x, 17, W, 70, 0.12);
      if (r() < 0.6) { g.fillStyle = PALETTES[Math.floor(r() * PALETTES.length)][0]; g.globalAlpha = 0.5; g.fillRect(x + r() * 200, 17, 120 + r() * 200, H - 40); g.globalAlpha = 1; } // a buffed-over patch
      sprayed(g, town, town.list[(j + row * 3) % 8], 'throw', r, x + 10, 34, W - 20, 210);
      const n = 5 + Math.floor(r() * 4);
      for (let k = 0; k < n; k++) {
        const tw = 120 + r() * 160;
        tagOver(g, r, x - 20 + r() * (W - tw + 40), 30 + r() * (H - 150), tw, tw / 2, seed * 61 + j * 11 + k, loc, town);
      }
      stickers(g, r, x + 10, 200, W - 20, 120, 8);
    } else {
      // a full graffiti piece over a painted-out wall, sometimes with a character beside it
      g.fillStyle = PALETTES[Math.floor(r() * PALETTES.length)][2]; g.fillRect(x, 17, W, H - 17);
      const withChar = r() < 0.5;
      const by = town.list[(j * 3 + 1) % 8]; g.save(); g.beginPath(); g.rect(x, 17, W, H - 17); g.clip();
      sprayed(g, town, by, 'piece', r, withChar ? x + 4 : x + 8, withChar ? 70 : 50, withChar ? W * 0.7 : W - 16, withChar ? 200 : 236);
      if (withChar) sprayed(g, town, by, 'figure', r, x + W * 0.67, 62, W * 0.32, 246); else if (r() < 0.6) sprayed(g, town, town.list[(j * 3 + 2) % 8], 'tag', r, x + W * 0.6, 256, 150, 70);
      g.restore();
    }
    // pavement grime along the foot of the wall, and a kerb band below ground level
    g.fillStyle = 'rgba(20,8,43,0.18)'; g.fillRect(x, H - 34, W, 34);
    g.fillStyle = '#5a5470'; g.fillRect(x, H - 8, W, 8);
    // party wall between bays
    g.fillStyle = INK; g.fillRect(x, 0, 3, H);
  }
  g.restore(); h.restore(); gmc.restore(); GLASS = null;
  yield;
  // phones cap textures at 4096 px: scale the strip down to fit
  const w = Math.min(GPU.safe ? 2048 : 4096, c.width), hh = Math.round((c.height * w) / c.width), [, d] = cv(w, hh, true);
  d.imageSmoothingQuality = 'high';
  const strip = (src: HTMLCanvasElement, o: { srgb?: boolean; two?: boolean } = {}) => { const L = new Layers(w, hh, 1, { clampT: true, ...o }); d.drawImage(src, 0, 0, w, hh); L.set(0, pixels(d, o.two)); L.tex.anisotropy = 8; return L; };
  const map = strip(c); yield;
  const lit = strip(e); yield;
  const glass = strip(gm, { srgb: false, two: true }); yield;
  return { map, lit, glass, kinds, signs: kindSigns(seed, loc) };
}

/**
 * Roof tiles, 2 m x 2 m to a tile: staggered rows of shingles with a cel-shaded lower lip, so a
 * pitched roof reads as tiled from the street. White-based: the roof colour comes from the mesh.
 */
export function shingleTexture(seed: number): THREE.CanvasTexture {
  const S = 256, rows = 8, rh = S / rows, sw = S / 6;
  const [c, g] = cv(S, S);
  const r = mulberry32(seed);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  for (let row = 0; row < rows; row++) {
    const y = row * rh, off = row % 2 ? sw / 2 : 0;
    for (let x = -sw; x < S + sw; x += sw) {
      const v = 0.92 + r() * 0.12;
      g.fillStyle = `rgb(${Math.round(255 * v)},${Math.round(250 * v)},${Math.round(250 * v)})`;
      g.fillRect(x + off + 1, y, sw - 2, rh);
      // the shadowed lip at the bottom of each shingle (bottom = towards the eave = canvas bottom)
      g.fillStyle = 'rgba(40,20,70,0.32)'; g.fillRect(x + off, y + rh - 6, sw, 6);
      g.fillStyle = 'rgba(40,20,70,0.22)'; g.fillRect(x + off, y, 2, rh);
    }
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, y, S, 2);
  }
  for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(60,90,40,0.12)'; g.beginPath(); g.arc(r() * S, r() * S, 6 + r() * 14, 0, 7); g.fill(); } // a little moss
  return tex(c);
}

/**
 * Corrugated tin, 2 m x 2 m to a tile: ribs running down the slope (canvas columns), screw rows
 * and a little rust. White-based like the tiles.
 */
export function tinTexture(seed: number): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = cv(S, S);
  const r = mulberry32(seed);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 16) {
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(x, 0, 4, S);
    g.fillStyle = 'rgba(40,25,80,0.2)'; g.fillRect(x + 9, 0, 6, S);
  }
  g.fillStyle = 'rgba(40,25,80,0.3)';
  for (let y = 20; y < S; y += 128) for (let x = 6; x < S; x += 32) g.fillRect(x, y, 3, 3);
  g.fillStyle = 'rgba(40,25,80,0.25)'; g.fillRect(0, 126, S, 2); // sheet overlap
  for (let i = 0; i < 4; i++) {
    const x = r() * S, y = r() * S, l = 30 + r() * 60;
    g.fillStyle = 'rgba(170,80,30,0.175)'; g.fillRect(x, y, 4 + r() * 6, l);
  }
  return tex(c);
}

/** Flat-roof membrane, 8 m to a tile: panel seams, tar patches, drains and vents. */
export function roofTexture(seed: number): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = cv(S, S);
  const r = mulberry32(seed);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 400; i++) { g.fillStyle = r() < 0.5 ? 'rgba(40,25,80,0.07)' : 'rgba(255,255,255,0.5)'; g.fillRect(r() * S, r() * S, 2, 2); }
  g.fillStyle = 'rgba(40,25,80,0.18)';
  for (let k = 32; k < S; k += 64) { g.fillRect(k, 0, 2, S); g.fillRect(0, k, S, 2); }
  for (let i = 0; i < 3; i++) {
    g.fillStyle = 'rgba(40,25,80,0.16)';
    g.beginPath();
    const cx = 40 + r() * 176, cy = 40 + r() * 176;
    for (let a = 0; a < 7; a++) { const ang = (a / 7) * Math.PI * 2, rr = 10 + r() * 22; g.lineTo(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr); }
    g.fill();
  }
  // a vent and a drain
  g.fillStyle = '#d0cbe0'; g.strokeStyle = INK; g.lineWidth = 2;
  g.fillRect(150, 70, 22, 22); g.strokeRect(150, 70, 22, 22);
  g.fillStyle = INK; g.beginPath(); g.arc(80, 190, 5, 0, 7); g.fill();
  return tex(c);
}

// ---------------------------------------------------------------------------
// Ground detail: three tiling patterns packed into one texture, one per channel, laid on by the
// colour of the painted map under them (asphalt, grass, paving). 0.5 means "no change"; what's darker
// or lighter than that is cut to a flat tone with a hard edge, so close to it's as clean as from afar.
// ---------------------------------------------------------------------------

export const GROUND_DETAIL = (() => {
  const S = 256;
  const r = mulberry32(4242);
  const layer = (draw: (g: CanvasRenderingContext2D) => void) => {
    const [c, g] = cv(S, S);
    g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S);
    draw(g);
    return g.getImageData(0, 0, S, S).data;
  };
  const wrap = (g: CanvasRenderingContext2D, fn: (ox: number, oy: number) => void) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };
  // asphalt: a few patched squares and black cracks
  const asph = layer((g) => {
    for (let i = 0; i < 2; i++) { const x = r() * S, y = r() * S, w = 30 + r() * 50, hh = 20 + r() * 40; wrap(g, (ox, oy) => { g.fillStyle = 'rgb(104,104,104)'; g.fillRect(x + ox, y + oy, w, hh); g.strokeStyle = 'rgb(80,80,80)'; g.lineWidth = 2; g.strokeRect(x + ox, y + oy, w, hh); }); }
    for (let i = 0; i < 5; i++) {
      let x = r() * S, y = r() * S, a = r() * Math.PI * 2;
      const pts: [number, number][] = [[x, y]];
      for (let k = 0; k < 8; k++) { a += (r() - 0.5) * 1.4; x += Math.cos(a) * 8; y += Math.sin(a) * 8; pts.push([x, y]); }
      wrap(g, (ox, oy) => { g.strokeStyle = 'rgb(40,40,40)'; g.lineWidth = 1.5; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy))); g.stroke(); });
    }
  });
  // grass: cel clumps in two tones with light blade strokes
  const grass = layer((g) => {
    // (a clump: a little heap of tufts, ragged along the top)
    for (let i = 0; i < 16; i++) {
      const x = r() * S, y = r() * S, w = 10 + r() * 16, tips = Array.from({ length: 7 }, () => 3 + r() * 7);
      wrap(g, (ox, oy) => {
        g.fillStyle = 'rgb(104,104,104)'; g.beginPath(); g.moveTo(x + ox - w, y + oy);
        tips.forEach((t, k) => { g.lineTo(x + ox - w + ((k + 0.3) / 7) * 2 * w, y + oy - t); g.lineTo(x + ox - w + ((k + 1) / 7) * 2 * w, y + oy - t * 0.25); });
        g.quadraticCurveTo(x + ox, y + oy + w * 0.5, x + ox - w, y + oy); g.fill();
      });
    }
    for (let i = 0; i < 150; i++) {
      const x = r() * S, y = r() * S, l = 5 + r() * 7;
      g.strokeStyle = r() < 0.6 ? 'rgb(210,210,210)' : 'rgb(70,70,70)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - l); g.stroke();
    }
  });
  // paving: square slabs with dark joints, some of them a shade darker
  const pave = layer((g) => {
    const T = S / 4;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = r() < 0.3 ? 104 : 140; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * T, j * T, T, T); }
    g.fillStyle = 'rgb(40,40,40)';
    for (let k = 0; k < S; k += T) { g.fillRect(k, 0, 2, S); g.fillRect(0, k, S, 2); }
  });
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { data[i * 4] = asph[i * 4]; data[i * 4 + 1] = grass[i * 4]; data[i * 4 + 2] = pave[i * 4]; data[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return keepAlive(t);
})();

/**
 * Patch the terrain's toon material so the painted map gets close-up detail: asphalt grain and
 * cracks on roads, painted blades on grass, slab joints on pavements. The surface type is read
 * from the map colour itself, so nothing else has to know about it.
 */
export function addGroundDetail(m: THREE.Material) {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.uniforms.uGround = { value: GROUND_DETAIL };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGround;\nfloat cutAt(float v, float t) { float w = max(fwidth(v) * 0.7, 0.02); return smoothstep(t - w, t + w, v); }')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
          float grassW = smoothstep(0.02, 0.09, c.g - c.r) * smoothstep(0.1, 0.2, c.g - c.b);
          float waterW = smoothstep(0.15, 0.3, c.b - c.r);
          float grey = 1.0 - smoothstep(0.2, 0.35, mx - mn);
          // snow and rock are painted cool (blue a touch over red); paving and plazas are warm
          // (linear colour: rock ~0.18-0.37 lum, snow 0.7+; asphalt is darker, water has almost no red)
          float coolW = smoothstep(0.015, 0.04, c.b - c.r) * smoothstep(0.1, 0.15, c.r) * smoothstep(0.155, 0.18, lum) * (1.0 - grassW);
          float snowW = coolW * smoothstep(0.6, 0.7, lum);
          float rockW = coolW - snowW;
          float asphW = (1.0 - grassW) * (1.0 - waterW) * (1.0 - smoothstep(0.155, 0.23, lum));
          float paveW = (1.0 - grassW) * (1.0 - coolW) * smoothstep(0.3, 0.5, lum) * grey;
          float vd = length(vViewPosition);
          float fade = 1.0 - smoothstep(60.0, 160.0, vd);
          // (each lookup only where it shows: most of the ground on screen needs one or none)
          vec3 k = vec3(1.0);
          if (fade > 0.0) {
            if (asphW > 0.001) { float v = texture2D(uGround, vWPos.xz / 9.0).r; k.x = mix(1.0, mix(0.5, mix(0.86, 1.0, cutAt(v, 0.45)), cutAt(v, 0.27)), asphW * fade); }
            if (grassW > 0.001) { float v = texture2D(uGround, vWPos.xz / 7.0).g; k.y = mix(1.0, mix(0.88, 1.0, cutAt(v, 0.45)) + 0.13 * cutAt(v, 0.62), grassW * fade); }
            if (paveW > 0.001) { float v = texture2D(uGround, vWPos.xz / 4.0).b; k.z = mix(1.0, mix(0.7, mix(0.93, 1.0, cutAt(v, 0.47)), cutAt(v, 0.3)), paveW * fade); }
          }
          float m = k.x * k.y * k.z;
          // rock: slabs and cracks that read from further away; snow: faint drifts
          float rockFade = 1.0 - smoothstep(120.0, 320.0, vd);
          if (rockW * rockFade > 0.001) {
            float rk = texture2D(uGround, vWPos.xz / 5.0 + 0.37).r, rk2 = texture2D(uGround, vWPos.xz / 23.0).r;
            m *= mix(1.0, mix(0.6, mix(0.86, 1.0, cutAt(rk, 0.45)), cutAt(rk, 0.27)) * mix(0.84, 1.0, cutAt(rk2, 0.45)), rockW * rockFade);
          }
          if (snowW * fade > 0.001) m *= mix(1.0, mix(0.955, 1.0, cutAt(texture2D(uGround, vWPos.xz / 31.0 + 0.11).g, 0.45)), snowW * fade);
          diffuseColor.rgb *= m;
        }`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|ground`;
  m.needsUpdate = true;
}
