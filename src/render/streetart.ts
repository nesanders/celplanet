import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { FONT_BLOCK, FONT_TAG, PALETTES, graffitiTag, graffitiPiece, poster } from './textures';
import { keepAlive } from './dispose';
import type { HouseStyle } from '../geo/region';
import { type Locale, localeAt, scriptFont, nonLatin } from '../geo/locale';

// Hand-painted street textures in the Jet Set Radio manner: inked window frames, cel highlights,
// grime drips under every sill, shop fronts with loud signs, roll-down shutters covered in tags,
// sticker-bombed walls, vending machines, and painted detail on the ground that reads up close.
// Everything is drawn on canvases from a fixed seed, so every player sees the same city.

const INK = '#1a1030';

export type Facade = 'glass' | 'flats' | 'house' | 'shed' | 'stone';

function tex(c: HTMLCanvasElement, opts: { clampT?: boolean; srgb?: boolean } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = opts.clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function cv(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

/** A rectangle with a thick ink outline, the basic unit of the look. */
function inkRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, ink = 3) {
  g.fillStyle = fill; g.fillRect(x, y, w, h);
  g.strokeStyle = INK; g.lineWidth = ink; g.strokeRect(x, y, w, h);
}

/** Grime running down a wall from a ledge: soft tapered streaks. */
function drips(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, len: number, alpha = 0.16) {
  const n = 2 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const dx = x + r() * w, l = len * (0.4 + r() * 0.6), ww = 2 + r() * 5;
    const gr = g.createLinearGradient(0, y, 0, y + l);
    gr.addColorStop(0, `rgba(40,20,70,${alpha})`);
    gr.addColorStop(1, 'rgba(40,20,70,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(dx - ww / 2, y); g.lineTo(dx + ww / 2, y); g.lineTo(dx + ww * 0.15, y + l); g.lineTo(dx - ww * 0.15, y + l); g.fill();
  }
}

/**
 * While a facade is painted, its glass is also drawn white into this mask (and anything painted
 * over the glass afterwards, like curtains and glazing bars, black), so the wall shader knows where
 * to show the rooms behind the windows.
 */
let GLASS: CanvasRenderingContext2D | null = null;
function unglass(f: (m: CanvasRenderingContext2D) => void) { if (GLASS) { GLASS.fillStyle = '#000'; GLASS.strokeStyle = '#000'; f(GLASS); } }

/** Glass with a two-tone cel highlight: a pale diagonal streak and a thin second one. */
function pane(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dark: string, light: string) {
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

const CURTAINS = ['#ff8fbc', '#ffd96a', '#7fe3e8', '#c2a3ff', '#ffa76a', '#a8f0b0', '#ffffff', '#ffffff'];
const LIT = ['#ffd98a', '#ffd98a', '#ffd98a', '#ff9ad8', '#9af3ff', '#fff0c0'];

const DOORS = ['#d9415c', '#2e7d8c', '#3b3a8c', '#e09a2b', '#2f6e4f', '#1a1030'];

/**
 * House walls in the local manner, same 4 x 4 bay grid (door at storey 3, bay 1):
 * siding: painted weatherboard with shutters; render: stucco with louvred shutters and iron rails;
 * brick: coursed brick (in its own colour; the tint stays near white) with stone sills and lintels;
 * timber: vertical board-and-batten with white trim; panel: factory wall panels, aluminium sashes,
 * an outdoor air-con unit and a little metal balcony.
 */
function houseFacade(g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number, style: HouseStyle, litCol: () => string) {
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
    if (fy === 3 && bx === 1) {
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
    if ((bx + fy) % 2) continue;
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
    g.fillStyle = '#3a3366';
    g.beginPath(); g.moveTo(ax, bot); g.lineTo(ax, top); g.arc(cx, top, aw / 2, Math.PI, 0); g.lineTo(ax + aw, bot); g.closePath(); g.fill();
    // inner depth: a lit sliver on one side, a keystone on top
    g.fillStyle = 'rgba(140,130,210,0.55)'; g.fillRect(ax + aw - 10, top, 6, bot - top);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx - 8, top - aw / 2 - 10); g.lineTo(cx + 8, top - aw / 2 - 10); g.lineTo(cx + 5, top - aw / 2 + 4); g.lineTo(cx - 5, top - aw / 2 + 4); g.closePath(); g.fill();
    g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
    if (r() < 0.3) { h.fillStyle = 'rgba(255,214,150,0.55)'; h.fillRect(ax, top, aw, bot - top); }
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

export function facadeTextures(kind: Facade, seed: number, style?: HouseStyle): { map: THREE.CanvasTexture; lit: THREE.CanvasTexture; glass: THREE.CanvasTexture } {
  const S = 512, B = 128;
  const [c, g] = cv(S, S), [e, h] = cv(S, S), [gm, gmc] = cv(S, S);
  gmc.fillStyle = '#000'; gmc.fillRect(0, 0, S, S);
  GLASS = gmc;
  const r = mulberry32(seed);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  h.fillStyle = '#000000'; h.fillRect(0, 0, S, S);
  const litCol = () => LIT[Math.floor(r() * LIT.length)];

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
          unglass((m) => { m.fillRect(wx, wy, cw, wh); m.fillRect(wx + ww - cw, wy, cw, wh); });
          g.fillStyle = 'rgba(20,10,50,0.25)'; g.fillRect(wx + cw - 3, wy, 3, wh); g.fillRect(wx + ww - cw, wy, 3, wh);
        } else if (cur < 0.75) {
          // blinds half down
          const bh = wh * (0.3 + r() * 0.5);
          g.fillStyle = '#efe6d2'; g.fillRect(wx, wy, ww, bh);
          unglass((m) => m.fillRect(wx, wy, ww, bh));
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
    houseFacade(g, h, r, style ?? 'siding', litCol);
  } else if (kind === 'stone') {
    stoneFacade(g, h, r);
  } else {
    // corrugated cladding: cel ribs, rust runs, a strip of high windows
    for (let x = 0; x < S; x += 16) {
      g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(x, 0, 3, S);
      g.fillStyle = 'rgba(40,25,80,0.22)'; g.fillRect(x + 9, 0, 6, S);
    }
    for (let i = 0; i < 10; i++) {
      const x = r() * S, y = r() * S, l = 40 + r() * 120;
      const gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, 'rgba(170,80,30,0.35)'); gr.addColorStop(1, 'rgba(170,80,30,0)');
      g.fillStyle = gr; g.fillRect(x, y, 4 + r() * 8, l);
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
  GLASS = null;
  return { map: tex(c), lit: tex(e), glass: tex(gm, { srgb: false }) };
}

// ---------------------------------------------------------------------------
// Street level: one long strip of shop fronts, each bay 6 m wide and 4.2 m tall.
// ---------------------------------------------------------------------------

export const STORE = { bayW: 6, height: 4.2, bays: 12 };
const SIGNS = ['RAMEN', 'CAFE', '24H', 'RECORDS', 'BOOKS', 'LAUNDRY', 'DELI', 'ARCADE', 'TATTOO', 'PIZZA', 'GAMES', 'KARAOKE', 'SKATE', 'DONUTS', 'NOODLES', 'TACOS', 'BAR', 'VINYL', 'PHOTO', 'FLOWERS', 'SNEAKERS', 'CURRY', 'DINER', 'KEBAB'];
const TAGS = ['CEL', 'RIOT', 'GG', 'FUNK', 'ZOOM', 'KAOS', 'DUNE', 'PIXIE', 'ORBIT', 'NOVA', 'HYPE', 'WILD', 'BOOM', 'YO!', 'SKY'];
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
function tagWord(r: () => number, loc: Locale) { return loc.tags.length && r() < 0.35 ? loc.tags[Math.floor(r() * loc.tags.length)] : TAGS[Math.floor(r() * TAGS.length)]; }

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

function tagOver(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number, seed: number, loc: Locale = EN) {
  const word = tagWord(r, loc);
  g.drawImage(graffitiTag(word, seed, 512, 256), x, y, w, h);
}

/** The shop-front strip and its night map (lit windows, signs and vending machines). */
export function storefrontTextures(seed: number, loc: Locale = EN): { map: THREE.CanvasTexture; lit: THREE.CanvasTexture } {
  const W = 512, H = 360, N = STORE.bays; // 85 px per metre both ways
  const [c, g] = cv(W * N, H), [e, h] = cv(W * N, H);
  const r = mulberry32(seed);
  h.fillStyle = '#000'; h.fillRect(0, 0, W * N, H);
  const kinds = ['shop', 'shutter', 'shop', 'posters', 'vending', 'shop', 'piece', 'shutter', 'cafe', 'shop', 'posters', 'shutter'];
  for (let i = 0; i < N; i++) {
    const x = i * W, kind = kinds[i];
    const wall = ['#efe4d0', '#d9d2e8', '#f2d6c4', '#cfe3e0', '#e8e0c0'][Math.floor(r() * 5)];
    g.fillStyle = wall; g.fillRect(x, 0, W, H);
    // a fascia ledge where the storey above starts
    g.fillStyle = '#ffffff'; g.fillRect(x, 0, W, 14); g.fillStyle = INK; g.fillRect(x, 14, W, 3);
    const signCol = SIGN_COLS[Math.floor(r() * SIGN_COLS.length)];
    if (kind === 'shop' || kind === 'cafe') {
      // sign board
      inkRect(g, x + 14, 26, W - 28, 74, signCol, 5);
      const word = signWord(r, loc);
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
      }
      if (kind === 'cafe') {
        // menu board
        inkRect(g, x + 40, wy + 20, 90, 70, '#1f3a2c', 3);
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
      tagOver(g, r, x + 20, sy + 30, W - 40, 180, seed * 31 + i, loc);
      if (r() < 0.7) tagOver(g, r, x + 60 + r() * 140, sy + 150 + r() * 40, 260, 120, seed * 37 + i, loc);
      stickers(g, r, x + 30, sy + 10, W - 60, 40, 5);
      g.fillStyle = INK; g.fillRect(x + W / 2 - 20, H - 26, 40, 8);
    } else if (kind === 'posters') {
      // a stretch of wall pasted up with gig posters and stickers
      g.fillStyle = 'rgba(40,25,80,0.08)';
      for (let y = 30; y < H; y += 24) for (let k = (y / 24) % 2 ? 0 : 24; k < W; k += 48) g.fillRect(x + k, y, 46, 22);
      const n = 3 + Math.floor(r() * 2);
      for (let k = 0; k < n; k++) {
        const pw = 100 + r() * 20, ph = pw * 1.4;
        const px = x + 20 + k * ((W - 40) / n) + r() * 10, py = 50 + r() * 60;
        g.save(); g.translate(px + pw / 2, py + ph / 2); g.rotate((r() - 0.5) * 0.12);
        g.drawImage(poster(['LIVE', 'RIOT', 'DJ NITE', 'FUNK', 'SKATE JAM', 'RADIO'][Math.floor(r() * 6)], loc.tonight, seed + i * 7 + k, 256, 384), -pw / 2, -ph / 2, pw, ph);
        g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(-pw / 2, -ph / 2, pw, ph);
        // a torn corner
        g.fillStyle = wall; g.beginPath(); g.moveTo(pw / 2, ph / 2); g.lineTo(pw / 2 - 26, ph / 2); g.lineTo(pw / 2, ph / 2 - 30); g.fill();
        g.restore();
      }
      stickers(g, r, x + 10, 240, W - 20, 100, 12);
      if (r() < 0.6) tagOver(g, r, x + r() * 200, 220, 300, 130, seed * 41 + i, loc);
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
    } else {
      // a full graffiti piece over a painted-out wall
      g.fillStyle = PALETTES[Math.floor(r() * PALETTES.length)][2]; g.fillRect(x, 17, W, H - 17);
      g.drawImage(graffitiPiece(tagWord(r, loc), seed * 53 + i, 1024, 512, r() < 0.5 ? 'tag' : 'block'), x - 10, 40, W + 20, 300);
    }
    // pavement grime along the foot of the wall, and a kerb band below ground level
    const gr = g.createLinearGradient(0, H - 60, 0, H);
    gr.addColorStop(0, 'rgba(40,20,70,0)'); gr.addColorStop(1, 'rgba(40,20,70,0.3)');
    g.fillStyle = gr; g.fillRect(x, H - 60, W, 60);
    g.fillStyle = '#5a5470'; g.fillRect(x, H - 8, W, 8);
    // party wall between bays
    g.fillStyle = INK; g.fillRect(x, 0, 3, H);
  }
  // phones cap textures at 4096 px: scale the strip down to fit
  const fit = (src: HTMLCanvasElement) => {
    if (src.width <= 4096) return src;
    const [d, dg] = cv(4096, Math.round((H * 4096) / src.width));
    dg.imageSmoothingQuality = 'high';
    dg.drawImage(src, 0, 0, d.width, d.height);
    return d;
  };
  return { map: tex(fit(c), { clampT: true }), lit: tex(fit(e), { clampT: true }) };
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
    const gr = g.createLinearGradient(0, y, 0, y + l);
    gr.addColorStop(0, 'rgba(170,80,30,0.25)'); gr.addColorStop(1, 'rgba(170,80,30,0)');
    g.fillStyle = gr; g.fillRect(x, y, 4 + r() * 6, l);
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
// Ground detail: three tiling patterns packed into one texture, one per channel, blended in by
// the colour of the painted map under them (asphalt, grass, paving). 0.5 means "no change".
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
  // asphalt: aggregate speckle, a few patched squares and black cracks
  const asph = layer((g) => {
    for (let i = 0; i < 2600; i++) { const v = r() < 0.5 ? 100 + r() * 20 : 140 + r() * 30; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); }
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
    for (let i = 0; i < 40; i++) { const x = r() * S, y = r() * S, rr = 10 + r() * 24; wrap(g, (ox, oy) => { g.fillStyle = 'rgb(104,104,104)'; g.beginPath(); g.ellipse(x + ox, y + oy, rr, rr * 0.6, 0, 0, 7); g.fill(); }); }
    for (let i = 0; i < 700; i++) {
      const x = r() * S, y = r() * S, l = 4 + r() * 6;
      g.strokeStyle = r() < 0.6 ? 'rgb(170,170,170)' : 'rgb(90,90,90)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - l); g.stroke();
    }
  });
  // paving: square slabs with dark joints and a slight per-slab shade
  const pave = layer((g) => {
    const T = S / 4;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = 118 + Math.floor(r() * 26); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * T, j * T, T, T); }
    g.fillStyle = 'rgb(70,70,70)';
    for (let k = 0; k < S; k += T) { g.fillRect(k, 0, 2, S); g.fillRect(0, k, S, 2); }
    g.fillStyle = 'rgb(160,160,160)';
    for (let k = 0; k < S; k += T) { g.fillRect(k + 2, 0, 1, S); g.fillRect(0, k + 2, S, 1); }
    for (let i = 0; i < 6; i++) { const x = r() * S, y = r() * S; g.fillStyle = 'rgb(100,100,100)'; g.beginPath(); g.arc(x, y, 3 + r() * 4, 0, 7); g.fill(); }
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
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGround;')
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
          float coolW = smoothstep(0.015, 0.04, c.b - c.r) * smoothstep(0.1, 0.15, c.r) * smoothstep(0.14, 0.17, lum) * (1.0 - grassW);
          float snowW = coolW * smoothstep(0.6, 0.7, lum);
          float rockW = coolW - snowW;
          float asphW = (1.0 - grassW) * (1.0 - waterW) * (1.0 - smoothstep(0.1, 0.2, lum));
          float paveW = (1.0 - grassW) * (1.0 - coolW) * smoothstep(0.3, 0.5, lum) * grey;
          float fade = 1.0 - smoothstep(60.0, 160.0, length(vViewPosition));
          float a = texture2D(uGround, vWPos.xz / 9.0).r;
          float gr = texture2D(uGround, vWPos.xz / 7.0).g;
          float pv = texture2D(uGround, vWPos.xz / 4.0).b;
          vec3 k = vec3(mix(1.0, 0.35 + a * 1.3, asphW * fade), mix(1.0, 0.5 + gr, grassW * fade), mix(1.0, 0.55 + pv * 0.9, paveW * fade));
          // rock: coarse grit and cracks that read from further away; snow: a faint drifted sheen
          float rk = texture2D(uGround, vWPos.xz / 5.0 + 0.37).r, rk2 = texture2D(uGround, vWPos.xz / 23.0).r;
          float rockFade = 1.0 - smoothstep(120.0, 320.0, length(vViewPosition));
          float sn = texture2D(uGround, vWPos.xz / 31.0 + 0.11).g;
          diffuseColor.rgb *= k.x * k.y * k.z * mix(1.0, (0.55 + rk * 0.9) * (0.75 + rk2 * 0.5), rockW * rockFade) * mix(1.0, 0.93 + sn * 0.12, snowW * fade);
        }`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|ground`;
  m.needsUpdate = true;
}
