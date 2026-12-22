import { INK, inkRect, drips, unglass, undress, pane, CURTAINS } from './streetart';

// More facade designs, each painted on the same 512 px tile (4 bays x 4 storeys, 12 m x 12.8 m) as
// the originals in streetart.ts, with the glass drawn into the mask as it goes (pane() does that;
// unglass() takes back what's painted over it). They're packed four to a texture (see
// facadeAtlas), so a city gets four times the designs for the same number of materials.

type G = CanvasRenderingContext2D;
type Painter = (g: G, h: G, r: () => number, litCol: () => string) => void;
const S = 512, B = 128;

/** curtains, blinds or nothing in a window, as the flats do it */
function dress(g: G, r: () => number, x: number, y: number, w: number, hh: number) {
  const c = r();
  if (c < 0.45) {
    g.fillStyle = CURTAINS[Math.floor(r() * CURTAINS.length)];
    const cw = w * (0.18 + r() * 0.2);
    g.fillRect(x, y, cw, hh); g.fillRect(x + w - cw, y, cw, hh);
    undress((m) => { m.fillRect(x, y, cw, hh); m.fillRect(x + w - cw, y, cw, hh); });
  } else if (c < 0.65) {
    const bh = hh * (0.3 + r() * 0.5);
    g.fillStyle = '#efe6d2'; g.fillRect(x, y, w, bh);
    undress((m) => m.fillRect(x, y, w, bh));
    g.fillStyle = 'rgba(40,25,80,0.25)'; for (let k = 4; k < bh; k += 6) g.fillRect(x, y + k, w, 1.5);
  }
}
function lit(h: G, r: () => number, litCol: () => string, x: number, y: number, w: number, hh: number, p = 0.42) {
  if (r() < p) { h.fillStyle = litCol(); h.fillRect(x, y, w, hh); }
}
function bricks(g: G, r: () => number, cols: string[], bh = 8, bw = 26) {
  const base = cols[Math.floor(r() * cols.length)];
  g.fillStyle = '#e8e0d8'; g.fillRect(0, 0, S, S);
  for (let y = 0, row = 0; y < S; y += bh, row++) for (let x = (row % 2) * -bw / 2; x < S; x += bw) {
    g.fillStyle = base; g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
    const v = r();
    if (v < 0.25) { g.fillStyle = 'rgba(40,20,40,0.18)'; g.fillRect(x + 1, y + 1, bw - 2, bh - 2); }
    else if (v > 0.85) { g.fillStyle = 'rgba(255,230,200,0.18)'; g.fillRect(x + 1, y + 1, bw - 2, bh - 2); }
  }
}
function speckle(g: G, r: () => number, n = 900) {
  for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? 'rgba(40,25,80,0.06)' : 'rgba(255,255,255,0.5)'; g.fillRect(r() * S, r() * S, 2 + r() * 2, 2 + r() * 2); }
}

// ---- glass towers --------------------------------------------------------------------------

/** ribbon windows: bands of glass between deep concrete spandrels, the 70s office */
const ribbon: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, S, S);
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * B, gy = y + 14, gh = 70;
    pane(g, 0, gy, S, gh, '#2e3c6e', '#9fb2ee');
    for (let x = 0; x < S; x += 64) { g.fillStyle = INK; g.fillRect(x - 1.5, gy, 3, gh); unglass((m) => m.fillRect(x - 1.5, gy, 3, gh)); }
    for (let x = 0; x < S; x += 64) { if (r() < 0.3) { g.fillStyle = '#efe6d2'; g.fillRect(x + 2, gy, 60, gh * 0.4); undress((m) => m.fillRect(x + 2, gy, 60, gh * 0.4)); } lit(h, r, litCol, x + 2, gy, 60, gh, 0.45); }
    g.fillStyle = INK; g.fillRect(0, gy - 3, S, 3); g.fillRect(0, gy + gh, S, 3);
    // the spandrel's shadowed lip and its weathering
    g.fillStyle = 'rgba(40,25,80,0.22)'; g.fillRect(0, gy + gh + 3, S, 8);
    drips(g, r, 0, gy + gh + 11, S, 30, 0.1);
  }
};

/** narrow windows between deep vertical fins, bronze and dark */
const fins: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#d9c9b0'; g.fillRect(0, 0, S, S);
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 8; bx++) {
    const x = bx * 64, y = fy * B;
    pane(g, x + 14, y + 8, 36, B - 30, '#3a3050', '#c8b0a0');
    lit(h, r, litCol, x + 14, y + 8, 36, B - 30, 0.4);
    // the spandrel panel, darker, with a horizontal reveal
    g.fillStyle = '#8a7058'; g.fillRect(x + 14, y + B - 22, 36, 22);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 14, y + B - 14, 36, 2);
  }
  // the fins: a lit face and a shadowed one
  for (let x = 0; x < S; x += 64) {
    g.fillStyle = '#fff6e6'; g.fillRect(x - 6, 0, 8, S);
    g.fillStyle = 'rgba(40,25,60,0.35)'; g.fillRect(x + 2, 0, 12, S);
    g.fillStyle = INK; g.fillRect(x - 7, 0, 2, S);
    unglass((m) => m.fillRect(x - 7, 0, 22, S));
  }
};

/** a diagrid: the structure crossing the glass in big diagonals */
const diagrid: Painter = (g, h, r, litCol) => {
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * B;
    pane(g, 0, y + 4, S, B - 12, '#3f5a8e', '#d4e8ff');
    for (let x = 0; x < S; x += 64) lit(h, r, litCol, x + 2, y + 6, 60, B - 16, 0.4);
    g.fillStyle = '#e2e8f6'; g.fillRect(0, y + B - 8, S, 8);
    g.fillStyle = INK; g.fillRect(0, y + B - 9, S, 2);
    unglass((m) => m.fillRect(0, y + B - 9, S, 9));
  }
  g.fillStyle = 'rgba(255,255,255,0.6)'; for (let x = 0; x < S; x += 32) g.fillRect(x, 0, 1.5, S);
  // diagonals across two bays and two storeys, both ways (they meet the tile's edges, so it repeats)
  g.lineCap = 'square';
  for (const [w, c] of [[14, INK], [9, '#f2f4fa']] as [number, string][]) {
    g.strokeStyle = c; g.lineWidth = w;
    g.beginPath();
    for (let k = -2; k <= 2; k++) { g.moveTo(k * 256, 0); g.lineTo(k * 256 + 512, 512); g.moveTo(k * 256 + 512, 0); g.lineTo(k * 256, 512); }
    g.stroke();
  }
  unglass((m) => { m.lineWidth = 16; m.beginPath(); for (let k = -2; k <= 2; k++) { m.moveTo(k * 256, 0); m.lineTo(k * 256 + 512, 512); m.moveTo(k * 256 + 512, 0); m.lineTo(k * 256, 512); } m.stroke(); });
};

// ---- flats -----------------------------------------------------------------------------------

/** a brick walk-up: sash windows under stone lintels, a black fire escape zigzagging down */
const walkup: Painter = (g, h, r, litCol) => {
  bricks(g, r, ['#b5543c', '#a84a34', '#9a4232', '#c06a48', '#8a5a48']);
  const escape = r() < 0.7;
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B, wx = x + 36, wy = y + 20, ww = 56, wh = 78;
    inkRect(g, wx - 10, wy - 14, ww + 20, 11, '#efe6d6', 2);
    inkRect(g, wx - 4, wy - 3, ww + 8, wh + 6, '#ffffff', 3);
    pane(g, wx, wy, ww, wh, '#2c3466', '#7b8cd0');
    dress(g, r, wx, wy, ww, wh);
    // the sash: two panes over two
    g.fillStyle = '#ffffff'; g.fillRect(wx, wy + wh / 2 - 2, ww, 5); g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
    unglass((m) => { m.fillRect(wx, wy + wh / 2 - 2, ww, 5); m.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); });
    inkRect(g, wx - 8, wy + wh + 4, ww + 16, 7, '#efe6d6', 2);
    drips(g, r, wx - 4, wy + wh + 11, ww + 8, 22);
    lit(h, r, litCol, wx, wy, ww, wh);
  }
  if (escape) {
    // landings across bays 1-2 at each floor, a ladder between them
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * B + 102;
      g.fillStyle = INK; g.fillRect(B - 10, y, 2 * B + 20, 4); g.fillRect(B - 10, y - 26, 2 * B + 20, 2);
      for (let k = B - 10; k < 3 * B + 10; k += 7) g.fillRect(k, y - 26, 1.5, 26);
      unglass((m) => { m.fillRect(B - 10, y - 26, 2 * B + 20, 30); });
      const lx = fy % 2 ? B + 20 : 3 * B - 40;
      for (let k = 0; k < 6; k++) g.fillRect(lx + k * 3.5, y + 4 + k * 4, 22, 2);
      g.fillRect(lx, y + 4, 2, 24); g.fillRect(lx + 38, y + 4, 2, 24);
    }
  }
};

/** an Amsterdam canal house: dark brick, tall white-framed windows with small panes, stone lintels */
const canal: Painter = (g, h, r, litCol) => {
  bricks(g, r, ['#6a3428', '#5a2c24', '#7a3c2c', '#4e2a24', '#82442e', '#5e3a30']);
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B, wx = x + 32, wy = y + 14, ww = 64, wh = 92;
    inkRect(g, wx - 8, wy - 12, ww + 16, 9, '#f2ece0', 2);
    inkRect(g, wx - 5, wy - 2, ww + 10, wh + 4, '#ffffff', 3);
    pane(g, wx, wy, ww, wh, '#25304e', '#6f86c4');
    dress(g, r, wx, wy, ww, wh);
    // small panes: three across, four down
    g.fillStyle = '#ffffff';
    const bars = (m: CanvasRenderingContext2D) => { for (let k = 1; k < 3; k++) m.fillRect(wx + (ww * k) / 3 - 1.5, wy, 3, wh); for (let k = 1; k < 4; k++) m.fillRect(wx, wy + (wh * k) / 4 - 1.5, ww, 3); };
    bars(g); unglass(bars);
    lit(h, r, litCol, wx, wy, ww, wh);
  }
};

/** a concrete tower block: panel joints, small windows, loggias, AC units and laundry on poles */
const block: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, S, S);
  speckle(g, r, 500);
  g.fillStyle = 'rgba(40,25,80,0.18)';
  for (let y = 0; y < S; y += B) g.fillRect(0, y, S, 2);
  for (let x = 0; x < S; x += B) g.fillRect(x, 0, 2, S);
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B;
    if ((bx + fy * 3) % 4 === 1) {
      // a loggia: a dark recess with a parapet, the room through the door behind
      g.fillStyle = '#5a5870'; g.fillRect(x + 10, y + 10, B - 20, B - 30);
      pane(g, x + 34, y + 16, 60, 70, '#2c3466', '#6c7fc8');
      lit(h, r, litCol, x + 34, y + 16, 60, 70);
      inkRect(g, x + 8, y + 70, B - 16, 30, '#e8e4dc', 2);
      if (r() < 0.7) {
        // laundry on a pole across it
        g.fillStyle = INK; g.fillRect(x + 4, y + 22, B - 8, 2);
        for (let k = 0; k < 5; k++) { g.fillStyle = CURTAINS[Math.floor(r() * CURTAINS.length)]; g.fillRect(x + 14 + k * 21, y + 24, 14, 18 + r() * 14); }
        unglass((m) => m.fillRect(x + 4, y + 22, B - 8, 36));
      }
      continue;
    }
    const wx = x + 26, wy = y + 26, ww = 76, wh = 58;
    inkRect(g, wx - 4, wy - 4, ww + 8, wh + 8, '#c9ccd6', 3);
    pane(g, wx, wy, ww, wh, '#2c3466', '#7b8cd0');
    dress(g, r, wx, wy, ww, wh);
    g.fillStyle = '#c9ccd6'; g.fillRect(wx + ww * 0.6, wy, 4, wh);
    unglass((m) => m.fillRect(wx + ww * 0.6, wy, 4, wh));
    // window cages and AC boxes, the city way
    if (r() < 0.35) { g.fillStyle = INK; for (let k = wx - 2; k < wx + ww + 4; k += 9) g.fillRect(k, wy - 2, 2, wh + 6); g.fillRect(wx - 4, wy - 4, ww + 8, 2); unglass((m) => { for (let k = wx - 2; k < wx + ww + 4; k += 9) m.fillRect(k, wy - 2, 2, wh + 6); }); }
    if (r() < 0.55) {
      const ax = r() < 0.5 ? wx - 6 : wx + ww - 30;
      inkRect(g, ax, wy + wh + 6, 36, 22, '#e6e8ee', 2);
      g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(ax + 12, wy + wh + 17, 7, 0, 7); g.stroke();
      drips(g, r, ax, wy + wh + 28, 30, 40, 0.2);
    }
    lit(h, r, litCol, wx, wy, ww, wh);
  }
};

/** Haussmann: dressed stone, tall French windows with iron balconettes, a continuous balcony on the
 * second storey, string courses and pilasters */
const haussmann: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#fbf4e4'; g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(120,90,50,0.10)';
  for (let y = 0; y < S; y += 16) g.fillRect(0, y, S, 1.5);
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * B;
    // string course
    g.fillStyle = '#fffaf0'; g.fillRect(0, y + B - 12, S, 10);
    g.fillStyle = 'rgba(60,40,30,0.28)'; g.fillRect(0, y + B - 2, S, 2); g.fillRect(0, y + B - 13, S, 1.5);
    for (let bx = 0; bx < 4; bx++) {
      const x = bx * B, wx = x + 38, wy = y + 12, ww = 52, wh = 92;
      // a carved surround with a keystone
      inkRect(g, wx - 7, wy - 7, ww + 14, wh + 7, '#fffaf0', 2);
      inkRect(g, wx + ww / 2 - 7, wy - 12, 14, 14, '#fffaf0', 2);
      pane(g, wx, wy, ww, wh, '#2c3466', '#8a9ad8');
      dress(g, r, wx, wy, ww, wh);
      g.fillStyle = '#ffffff'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh); for (let k = 1; k < 4; k++) g.fillRect(wx, wy + (wh * k) / 4 - 1.5, ww, 3);
      unglass((m) => { m.fillRect(wx + ww / 2 - 2, wy, 4, wh); for (let k = 1; k < 4; k++) m.fillRect(wx, wy + (wh * k) / 4 - 1.5, ww, 3); });
      lit(h, r, litCol, wx, wy, ww, wh);
      // the iron: a balconette, or the long balcony on one storey in four
      const rail = (x0: number, w: number) => {
        const ry = wy + wh - 30;
        g.fillStyle = INK; g.fillRect(x0, ry, w, 3); g.fillRect(x0, wy + wh - 2, w, 3);
        for (let k = x0 + 2; k < x0 + w; k += 6) g.fillRect(k, ry, 1.5, 28);
        g.strokeStyle = INK; g.lineWidth = 1.2; for (let k = x0 + 6; k < x0 + w - 6; k += 12) { g.beginPath(); g.arc(k, ry + 14, 4, 0, 7); g.stroke(); }
        unglass((m) => { m.fillRect(x0, ry, w, 31); });
      };
      if (fy === 1) { if (bx === 0) { rail(0, S); g.fillStyle = 'rgba(60,40,30,0.35)'; g.fillRect(0, wy + wh + 1, S, 6); } }
      else rail(wx - 4, ww + 8);
    }
    // pilasters at the tile edges
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(0, y, 8, B - 12); g.fillStyle = 'rgba(60,40,30,0.16)'; g.fillRect(8, y, 3, B - 12);
  }
};

/** Mediterranean stucco: pastel render, open shutters, little balconies with pots */
const stucco: Painter = (g, h, r, litCol) => {
  speckle(g, r, 1200);
  const sc = ['#2f7a5a', '#2f5a8a', '#3f8fa6', '#8a5a3c', '#6a8aa0', '#b0503c'][Math.floor(r() * 6)];
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B, wx = x + 40, wy = y + 16, ww = 48, wh = 86;
    for (const sx of [wx - 24, wx + ww + 4]) { inkRect(g, sx, wy, 20, wh, sc, 2); g.fillStyle = 'rgba(20,10,50,0.3)'; for (let k = 6; k < wh; k += 7) g.fillRect(sx + 3, wy + k, 14, 2); }
    inkRect(g, wx - 3, wy - 3, ww + 6, wh + 6, '#ffffff', 2);
    pane(g, wx, wy, ww, wh, '#2c3466', '#7b8cd0');
    dress(g, r, wx, wy, ww, wh);
    lit(h, r, litCol, wx, wy, ww, wh);
    if (fy < 3 && r() < 0.5) {
      // a little balcony: slab, rail, pots
      const by = wy + wh - 4;
      g.fillStyle = '#ffffff'; g.fillRect(wx - 14, by, ww + 28, 7); g.fillStyle = INK; g.fillRect(wx - 14, by + 7, ww + 28, 2);
      for (let k = wx - 12; k < wx + ww + 14; k += 8) g.fillRect(k, by - 22, 2, 22);
      g.fillRect(wx - 14, by - 24, ww + 28, 3);
      unglass((m) => m.fillRect(wx - 14, by - 24, ww + 28, 32));
      for (let k = 0; k < 3; k++) { const px = wx - 8 + k * 24; g.fillStyle = '#c0603c'; g.fillRect(px, by - 10, 10, 10); g.fillStyle = ['#3aa35a', '#ff5c8a', '#ffd23f'][k]; g.beginPath(); g.arc(px + 5, by - 14, 7, 0, 7); g.fill(); }
    }
    drips(g, r, wx, wy + wh + 6, ww, 18, 0.12);
  }
  g.fillStyle = 'rgba(40,25,80,0.14)'; g.fillRect(0, S - 20, S, 20);
};

/** art deco: tall stacked windows between raised piers, chevron spandrels */
const deco: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#f2e8d4'; g.fillRect(0, 0, S, S);
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B;
    pane(g, x + 30, y + 10, 68, 84, '#2c3466', '#8a9ad8');
    dress(g, r, x + 30, y + 10, 68, 84);
    g.fillStyle = '#f2e8d4'; g.fillRect(x + 62, y + 10, 4, 84);
    unglass((m) => m.fillRect(x + 62, y + 10, 4, 84));
    lit(h, r, litCol, x + 30, y + 10, 68, 84);
    // chevron spandrel
    g.fillStyle = '#c8a878'; g.fillRect(x + 30, y + 98, 68, 26);
    g.strokeStyle = '#7a5a3a'; g.lineWidth = 3; g.beginPath();
    for (let k = 0; k < 4; k++) { g.moveTo(x + 30 + k * 17, y + 120); g.lineTo(x + 38.5 + k * 17, y + 104); g.lineTo(x + 47 + k * 17, y + 120); }
    g.stroke();
  }
  // raised piers between the window columns, with a gold cap line every other storey
  for (let x = 0; x < S; x += B) {
    g.fillStyle = '#fffaf0'; g.fillRect(x - 8, 0, 22, S);
    g.fillStyle = 'rgba(60,40,30,0.25)'; g.fillRect(x + 14, 0, 6, S);
    g.fillStyle = INK; g.fillRect(x - 9, 0, 2, S);
    for (let y = 0; y < S; y += 2 * B) { g.fillStyle = '#e8b84a'; g.fillRect(x - 8, y + 2, 22, 6); }
  }
};

// ---- sheds -----------------------------------------------------------------------------------

/** a brick warehouse: arched windows high up, a loading door, a painted sign band */
const warehouse: Painter = (g, h, r, litCol) => {
  bricks(g, r, ['#a84a34', '#9a4232', '#b86a4a', '#8a4a3a'], 8, 24);
  for (let bx = 0; bx < 4; bx++) {
    const x = bx * B;
    for (const fy of [0, 2]) {
      const y = fy * B + 30, wx = x + 30, ww = 68, wh = 120;
      g.fillStyle = '#efe6d6'; g.beginPath(); g.moveTo(wx - 8, y + 30); g.arc(wx + ww / 2, y + 30, ww / 2 + 8, Math.PI, 0); g.lineTo(wx + ww + 8, y + 30); g.fill();
      g.save(); g.beginPath(); g.moveTo(wx, y + wh); g.lineTo(wx, y + 30); g.arc(wx + ww / 2, y + 30, ww / 2, Math.PI, 0); g.lineTo(wx + ww, y + wh); g.closePath(); g.clip();
      pane(g, wx, y - 10, ww, wh + 10, '#33406e', '#8a9ad8');
      g.fillStyle = INK; for (let k = 1; k < 4; k++) g.fillRect(wx + (ww * k) / 4 - 1, y - 10, 2, wh + 10); for (let k = 1; k < 6; k++) g.fillRect(wx, y + (wh * k) / 6, ww, 2);
      g.restore();
      unglass((m) => { for (let k = 1; k < 4; k++) m.fillRect(wx + (ww * k) / 4 - 1, y - 10, 2, wh + 10); for (let k = 1; k < 6; k++) m.fillRect(wx, y + (wh * k) / 6, ww, 2); });
      lit(h, r, litCol, wx, y, ww, wh, 0.3);
    }
  }
  // a loading door with a hoist beam, and a band where a painted sign once was
  inkRect(g, B + 20, 3 * B + 6, 88, B - 6, '#2f6e4f', 3);
  g.fillStyle = 'rgba(255,255,255,0.18)'; for (let k = 0; k < 5; k++) g.fillRect(B + 24, 3 * B + 14 + k * 22, 80, 3);
  g.fillStyle = 'rgba(255,250,235,0.45)'; g.fillRect(0, 2 * B - 26, S, 22);
};

/** tilt-up concrete: big panels, a roller door, a painted stripe */
const tiltup: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#eeece6'; g.fillRect(0, 0, S, S);
  speckle(g, r, 600);
  g.fillStyle = 'rgba(40,25,80,0.25)'; for (let x = 0; x < S; x += 128) g.fillRect(x, 0, 3, S);
  const stripe = ['#2f8bff', '#e8473c', '#1f9e5a', '#f08a24'][Math.floor(r() * 4)];
  g.fillStyle = stripe; g.fillRect(0, 2 * B + 40, S, 18); g.fillRect(0, 2 * B + 64, S, 6);
  // a roller door and a man door
  inkRect(g, 20, 3 * B - 30, 200, B + 30, '#c9ccd6', 3);
  g.fillStyle = 'rgba(40,25,80,0.2)'; for (let k = 3 * B - 22; k < S; k += 8) g.fillRect(22, k, 196, 2);
  inkRect(g, 280, 3 * B + 22, 44, B - 22, '#6a6e7a', 3);
  // a strip of office windows up top
  for (let bx = 0; bx < 4; bx++) { pane(g, bx * B + 14, B - 30, 100, 40, '#33406e', '#8a9ad8'); lit(h, r, litCol, bx * B + 14, B - 30, 100, 40, 0.4); }
};

/** painted blockwork with a clerestory band */
const blockwork: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#f6f2e8'; g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(40,25,80,0.10)';
  for (let y = 0, row = 0; y < S; y += 16, row++) { g.fillRect(0, y, S, 2); for (let x = (row % 2) * 16; x < S; x += 32) g.fillRect(x, y, 2, 16); }
  for (const fy of [0, 2]) {
    const y = fy * B + 70;
    pane(g, 0, y, S, 30, '#33406e', '#8a9ad8');
    g.fillStyle = INK; for (let x = 0; x < S; x += 32) g.fillRect(x, y, 2, 30);
    unglass((m) => { for (let x = 0; x < S; x += 32) m.fillRect(x, y, 2, 30); });
    for (let x = 0; x < S; x += 128) lit(h, r, litCol, x, y, 128, 30, 0.4);
  }
  g.fillStyle = 'rgba(40,25,80,0.18)'; g.fillRect(0, S - 30, S, 30);
};

// ---- monuments -------------------------------------------------------------------------------

/** a Hindu or Jain temple wall: sandstone in moulded courses, rows of niches each holding a figure,
 * a pillared porch opening, a frieze of elephants (well, grey lumps with trunks) along the plinth */
const indic: Painter = (g, h, r) => {
  g.fillStyle = '#fff8ee'; g.fillRect(0, 0, S, S);
  const shade = (y: number, hh: number, a: number) => { g.fillStyle = `rgba(120,60,30,${a})`; g.fillRect(0, y, S, hh); };
  // the courses: a deep cornice top and bottom of each storey, thinner mouldings between
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * B;
    shade(y, 10, 0.28); shade(y + 10, 4, 0.1);
    g.fillStyle = '#fffdf6'; g.fillRect(0, y + 14, S, 6);
    shade(y + B - 18, 3, 0.25); shade(y + B - 8, 8, 0.18);
    // a band of little lozenges
    g.fillStyle = 'rgba(150,70,30,0.3)';
    for (let x = 4; x < S; x += 16) { g.beginPath(); g.moveTo(x, y + B - 13); g.lineTo(x + 5, y + B - 17); g.lineTo(x + 10, y + B - 13); g.lineTo(x + 5, y + B - 9); g.fill(); }
    for (let bx = 0; bx < 4; bx++) {
      const x = bx * B;
      if (fy === 3 && bx % 2 === 1) {
        // the porch: an opening between carved pillars under a stepped lintel
        g.fillStyle = '#3a2430'; g.fillRect(x + 34, y + 34, 60, B - 42);
        pane(g, x + 44, y + 44, 40, B - 58, '#3a2a40', '#a07a60');
        for (const px of [x + 22, x + 94]) { inkRect(g, px, y + 30, 12, B - 38, '#fff4e4', 2); for (let k = 0; k < 5; k++) { g.fillStyle = 'rgba(150,70,30,0.35)'; g.fillRect(px + 1, y + 36 + k * 16, 10, 3); } }
        for (let k = 0; k < 3; k++) inkRect(g, x + 26 - k * 4, y + 24 - k * 6, 76 + k * 8, 6, '#fff4e4', 1.5);
        continue;
      }
      // a niche: a pointed recess, a figure standing in it, little pilasters either side
      const nx = x + 44, ny = y + 30, nw = 40, nh = 72;
      inkRect(g, nx - 12, ny - 6, 8, nh + 6, '#fff4e4', 1.5); inkRect(g, nx + nw + 4, ny - 6, 8, nh + 6, '#fff4e4', 1.5);
      g.fillStyle = '#c89068'; g.beginPath(); g.moveTo(nx, ny + nh); g.lineTo(nx, ny + 14); g.lineTo(nx + nw / 2, ny - 6); g.lineTo(nx + nw, ny + 14); g.lineTo(nx + nw, ny + nh); g.fill();
      g.strokeStyle = INK; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = r() < 0.5 ? '#e8b888' : '#f0c8a0';
      g.beginPath(); g.arc(nx + nw / 2, ny + 18, 6, 0, 7); g.fill();
      g.fillRect(nx + nw / 2 - 7, ny + 24, 14, 30); g.fillRect(nx + nw / 2 - 11, ny + 54, 22, 14);
      g.fillStyle = 'rgba(80,30,20,0.25)'; g.fillRect(nx + nw / 2 + 2, ny + 24, 5, 30);
      if (r() < 0.25) { h.fillStyle = '#ffb060'; h.fillRect(nx + nw / 2 - 3, ny + nh - 8, 6, 6); }
    }
  }
  drips(g, r, 0, S - 60, S, 60, 0.08);
};

// ---- amusement parks ------------------------------------------------------------------------

/** the wall glows faintly in its own colours at night, as if lit from below */
const floodlit = (p: Painter): Painter => (g, h, r, litCol) => { p(g, h, r, litCol); h.save(); h.globalCompositeOperation = 'lighten'; h.globalAlpha = 0.34; h.drawImage(g.canvas, 0, 0); h.restore(); };

/** painted fronts out of a picture book: scalloped shingles, round windows and arched ones, shutters */
const storybook: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#fffaf0'; g.fillRect(0, 0, S, S);
  speckle(g, r, 400);
  const trims = ['#ff5a8a', '#22b8c8', '#ffc22e', '#7a4ad0', '#3ab86a'];
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * B, trim = trims[Math.floor(r() * trims.length)];
    // a course of scalloped shingles between the storeys
    g.fillStyle = trim; g.fillRect(0, y, S, 12);
    for (let x = 0; x < S; x += 32) { g.fillStyle = trim; g.beginPath(); g.arc(x + 16, y + 12, 16, 0, Math.PI); g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); }
    g.fillStyle = INK; g.fillRect(0, y, S, 2);
    for (let bx = 0; bx < 4; bx++) {
      const cx = bx * B + B / 2, shut = trims[Math.floor(r() * trims.length)];
      if ((bx + fy) % 3 === 2) {
        // a round window with a cross in it
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx, y + 76, 32, 0, 7); g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
        g.save(); g.beginPath(); g.arc(cx, y + 76, 24, 0, 7); g.clip(); pane(g, cx - 24, y + 52, 48, 48, '#3a4a8a', '#a8c4ff'); g.restore();
        g.fillStyle = INK; g.fillRect(cx - 1.5, y + 52, 3, 48); g.fillRect(cx - 24, y + 74, 48, 3);
        lit(h, r, litCol, cx - 20, y + 56, 40, 40, 0.5);
        continue;
      }
      const w = 44, top = y + 58, bot = y + B - 14;
      for (const sx of [cx - w / 2 - 22, cx + w / 2 + 4]) {
        inkRect(g, sx, top - 4, 18, bot - top + 4, shut, 2);
        g.fillStyle = 'rgba(255,255,255,0.35)'; for (let k = top + 4; k < bot - 6; k += 9) g.fillRect(sx + 3, k, 12, 3);
      }
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx - w / 2 - 3, bot + 3); g.lineTo(cx - w / 2 - 3, top); g.arc(cx, top, w / 2 + 3, Math.PI, 0); g.lineTo(cx + w / 2 + 3, bot + 3); g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
      pane(g, cx - w / 2 + 3, top - 8, w - 6, bot - top + 6, '#3a4a8a', '#a8c4ff');
      g.fillStyle = INK; g.fillRect(cx - 1.5, top - 18, 3, bot - top + 18);
      lit(h, r, litCol, cx - w / 2 + 3, top - 8, w - 6, bot - top + 6, 0.55);
      // a window box
      inkRect(g, cx - w / 2 - 4, bot, w + 8, 9, '#b87848', 2);
      for (let k = 0; k < 6; k++) { g.fillStyle = trims[Math.floor(r() * trims.length)]; g.beginPath(); g.arc(cx - w / 2 + k * 9, bot - 2, 4.5, 0, 7); g.fill(); }
    }
  }
};

/** a show building: big blank panels with a painted sweep of colour and stars, one row of round lamps */
const showbox: Painter = (g, h, r) => {
  g.fillStyle = '#fbf8ff'; g.fillRect(0, 0, S, S);
  speckle(g, r, 300);
  const cols = [['#ff4f8b', '#ffc22e', '#35c4e8'], ['#6a4ae0', '#ff8a3a', '#ffe14a'], ['#18b48a', '#ffd84a', '#ff5a5a']][Math.floor(r() * 3)];
  // rolling bands (they meet at the tile's edges)
  cols.forEach((c, k) => {
    g.fillStyle = c; g.beginPath(); g.moveTo(0, S);
    const y0 = 300 + k * 62, a = 40 - k * 8;
    for (let x = 0; x <= S; x += 8) g.lineTo(x, y0 + Math.sin((x / S) * Math.PI * 2 + k * 1.3) * a);
    g.lineTo(S, S); g.fill();
    g.strokeStyle = INK; g.lineWidth = 3; g.beginPath();
    for (let x = 0; x <= S; x += 8) g.lineTo(x, y0 + Math.sin((x / S) * Math.PI * 2 + k * 1.3) * a);
    g.stroke();
  });
  for (let k = 0; k < 9; k++) {
    const x = 40 + r() * (S - 80), y = 40 + r() * 200, q = 8 + r() * 16;
    g.fillStyle = cols[k % 3]; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, d = i % 2 ? q * 0.45 : q; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
    g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
  }
  g.fillStyle = 'rgba(40,25,80,0.16)'; for (let x = 0; x < S; x += 128) g.fillRect(x, 0, 3, S);
  g.fillStyle = INK; g.fillRect(0, 18, S, 3);
  for (let x = 16; x < S; x += 32) { g.fillStyle = '#fff2b0'; g.beginPath(); g.arc(x, 10, 6, 0, 7); g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); h.fillStyle = '#ffd890'; h.beginPath(); h.arc(x, 10, 7, 0, 7); h.fill(); }
};

/** a circus: wide stripes, a scalloped pelmet every other storey, porthole windows */
const bigtop: Painter = (g, h, r, litCol) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  g.fillStyle = ['#ff4a5e', '#2f9be8', '#ffb01e'][Math.floor(r() * 3)];
  for (let x = 0; x < S; x += 128) g.fillRect(x, 0, 64, S);
  for (const y of [0, 2 * B]) {
    for (let x = 0; x < S; x += 64) { g.fillStyle = (x / 64) % 2 ? '#ffd23a' : '#7a3ac8'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 64, y); g.lineTo(x + 64, y + 26); g.arc(x + 32, y + 26, 32, 0, Math.PI); g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke(); }
    for (let x = 32; x < S; x += 128) {
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y + 150, 30, 0, 7); g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
      g.save(); g.beginPath(); g.arc(x, y + 150, 22, 0, 7); g.clip(); pane(g, x - 22, y + 128, 44, 44, '#3a4a8a', '#a8c4ff'); g.restore();
      lit(h, r, litCol, x - 18, y + 132, 36, 36, 0.6);
    }
  }
};

/** painted rockwork and timber: an adventure's temple, mine or fishing village */
const rockwork: Painter = (g, h, r) => {
  g.fillStyle = '#f0e2c8'; g.fillRect(0, 0, S, S);
  for (let y = 0, row = 0; y < S; y += 42, row++) for (let x = -40 + (row % 2) * 34; x < S; x += 68) {
    const w = 60 + r() * 6, q = r();
    inkRect(g, x + 2, y + 2, w, 38, q < 0.3 ? '#e2cfae' : q < 0.6 ? '#f6ecd8' : '#d8c3a0', 2);
    g.fillStyle = 'rgba(90,60,40,0.18)'; g.fillRect(x + 4, y + 30, w - 4, 8);
  }
  // timbers, and moss where the rain runs
  for (const y of [B - 10, 3 * B - 10]) { inkRect(g, 0, y, S, 20, '#a87040', 3); g.fillStyle = 'rgba(60,30,20,0.3)'; for (let x = 0; x < S; x += 90) g.fillRect(x, y + 6, 60, 2); }
  for (let k = 0; k < 22; k++) { g.fillStyle = r() < 0.5 ? 'rgba(80,160,80,0.5)' : 'rgba(60,130,70,0.4)'; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 22, 5 + r() * 8, 0, 0, 7); g.fill(); }
  for (let bx = 0; bx < 4; bx++) if (bx % 2) {
    // a dark doorway or a window with a lantern beside it
    const x = bx * B + 40;
    inkRect(g, x, 2 * B + 20, 48, 84, '#3a2a3a', 4); g.fillStyle = '#5a3a2a'; g.fillRect(x + 21, 2 * B + 22, 6, 80);
    inkRect(g, x + 64, 2 * B + 34, 14, 20, '#ffd27a', 2); h.fillStyle = '#ffb85a'; h.fillRect(x + 58, 2 * B + 28, 26, 32);
  }
};

export type FlatsDesign = 'modern' | 'walkup' | 'block' | 'haussmann' | 'stucco' | 'deco' | 'canal';
export const DESIGNS: Record<string, Painter> = { indic, ribbon, fins, diagrid, walkup, canal, block, haussmann, stucco, deco, warehouse, tiltup, blockwork, storybook: floodlit(storybook), showbox: floodlit(showbox), bigtop: floodlit(bigtop), rockwork: floodlit(rockwork) };

/** the four flats designs a region builds (the first is the commonest) */
export const FLATS_BY_REGION: Record<string, FlatsDesign[]> = {
  na: ['modern', 'walkup', 'deco', 'block'], latam: ['modern', 'stucco', 'block', 'deco'], uk: ['walkup', 'modern', 'block', 'haussmann'],
  nordic: ['modern', 'walkup', 'block', 'haussmann'], eu: ['haussmann', 'modern', 'stucco', 'block'], med: ['stucco', 'haussmann', 'modern', 'block'],
  mena: ['stucco', 'block', 'modern', 'deco'], africa: ['modern', 'block', 'stucco', 'deco'], south_asia: ['block', 'stucco', 'modern', 'deco'],
  se_asia: ['block', 'modern', 'stucco', 'deco'], japan: ['modern', 'block', 'stucco', 'deco'], east_asia: ['block', 'modern', 'deco', 'stucco'],
  oceania: ['modern', 'walkup', 'stucco', 'deco'],
};
