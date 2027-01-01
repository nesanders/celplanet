// The street map's markers, drawn the same way on the big map, the minimap and in the legend (the
// legend's icons are these very drawings, so they always match). Each kind has its own shape as
// well as its own colour: map pins for walls (with what they cost, or a tick once painted), a
// spray can for paint, a ringed arrow for you, small rings for other skaters.

import { INK } from '../render/style';
export { INK };
export const MARK = {
  you: '#ffd400', tag: '#ff2e88', piece: '#ff8a1a', roof: '#1ee3ff', done: '#9b93b8', can: '#5cff6a', route: '#ff2e88', skater: '#fffbe0', flag: '#b06aff', lift: '#5cff6a', draft: '#ff8a2e', high: '#ffc21a', radio: '#ff9ec9', train: '#7ee0c8', boat: '#6fb8ff', plane: '#ffb35c', photo: '#ffe14a',
};
export type SpotKind = 'tag' | 'piece' | 'roof';

/** a map pin whose point sits on (x, y); s = pixels per unit (a pin is about 30 units tall) */
export function drawPin(g: CanvasRenderingContext2D, x: number, y: number, s: number, kind: SpotKind, done = false, mult = 1, crew = 0, have = 0) {
  const col = done ? MARK.done : MARK[kind], r = 9 * s, cy = y - 19 * s;
  g.save();
  g.lineJoin = 'round';
  // a little shadow where it stands
  g.fillStyle = 'rgba(20,8,43,0.45)'; g.beginPath(); g.ellipse(x, y, 5 * s, 2.2 * s, 0, 0, 7); g.fill();
  g.beginPath();
  g.moveTo(x, y);
  g.bezierCurveTo(x - 4 * s, cy + 9 * s, x - r, cy + 5 * s, x - r, cy);
  g.arc(x, cy, r, Math.PI, 0);
  g.bezierCurveTo(x + r, cy + 5 * s, x + 4 * s, cy + 9 * s, x, y);
  g.closePath();
  g.fillStyle = col; g.fill();
  g.strokeStyle = INK; g.lineWidth = 2.6 * s; g.stroke();
  // a gold crown on the crown piece; a gold star or two on the ones up high, for what they pay
  if (!done && mult > 3) {
    const t = cy - r - 1 * s;
    g.beginPath(); g.moveTo(x - 8 * s, t + 3 * s); g.lineTo(x - 9.5 * s, t - 7 * s); g.lineTo(x - 4 * s, t - 3 * s); g.lineTo(x, t - 10 * s); g.lineTo(x + 4 * s, t - 3 * s); g.lineTo(x + 9.5 * s, t - 7 * s); g.lineTo(x + 8 * s, t + 3 * s); g.closePath();
    g.fillStyle = MARK.high; g.fill(); g.lineWidth = 2.2 * s; g.stroke();
  } else if (!done && mult > 1) for (let k = 1; k < mult; k++) {
    const sx = x + (k - mult / 2) * 9 * s, sy = cy - r - 1.5 * s;
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = (i % 2 ? 2.2 : 5) * s; g.lineTo(sx + Math.cos(a) * q, sy + Math.sin(a) * q); }
    g.closePath(); g.lineWidth = 2.4 * s; g.stroke(); g.fillStyle = MARK.high; g.fill();
  }
  // what's inside: the cost, a roof, or a tick
  g.fillStyle = INK; g.strokeStyle = INK;
  if (done) {
    g.lineWidth = 2.8 * s; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 4.2 * s, cy); g.lineTo(x - 1.2 * s, cy + 3.2 * s); g.lineTo(x + 4.6 * s, cy - 3.4 * s); g.stroke();
  } else if (kind === 'roof') {
    g.lineWidth = 2.4 * s; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 5 * s, cy + 0.5 * s); g.lineTo(x, cy - 4.5 * s); g.lineTo(x + 5 * s, cy + 0.5 * s); g.stroke();
    g.fillRect(x - 3 * s, cy + 0.5 * s, 6 * s, 4 * s);
  } else {
    g.font = `${Math.round(12 * s)}px "Rubik Mono One", "Arial Black", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(kind === 'tag' ? '1' : '3', x, cy + 0.8 * s);
  }
  // the skaters it takes: a head for each, lit for the ones you've got
  for (let k = 0; k < crew; k++) {
    const hx = x + (k - (crew - 1) / 2) * 8.4 * s, hy = y + 5 * s;
    g.beginPath(); g.arc(hx, hy, 3.5 * s, 0, 7); g.lineWidth = 2.2 * s; g.strokeStyle = INK; g.stroke(); g.fillStyle = k < have ? '#b4ff3a' : '#8d84b5'; g.fill();
  }
  g.restore();
}

/** a spray can centred on (x, y) */
export function drawCan(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2 * s;
  g.fillStyle = MARK.can;
  g.beginPath(); g.roundRect(x - 3.6 * s, y - 3.5 * s, 7.2 * s, 10 * s, 1.6 * s); g.fill(); g.stroke();
  g.fillStyle = '#fffbe0';
  g.beginPath(); g.roundRect(x - 2.4 * s, y - 7 * s, 4.8 * s, 3.5 * s, 1 * s); g.fill(); g.stroke();
  g.fillStyle = INK; g.fillRect(x - 0.8 * s, y - 8.6 * s, 1.6 * s, 1.8 * s);
  g.restore();
}

/** you: a ringed arrow pointing where you face (angle: screen radians, 0 = up) */
export function drawYou(g: CanvasRenderingContext2D, x: number, y: number, s: number, angle: number, halo = true) {
  g.save();
  g.translate(x, y);
  if (halo) {
    g.fillStyle = 'rgba(255,212,0,0.22)'; g.beginPath(); g.arc(0, 0, 22 * s, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,212,0,0.7)'; g.lineWidth = 2 * s; g.beginPath(); g.arc(0, 0, 22 * s, 0, 7); g.stroke();
  }
  g.fillStyle = INK; g.beginPath(); g.arc(0, 0, 12.5 * s, 0, 7); g.fill();
  g.strokeStyle = '#fffbe0'; g.lineWidth = 2.4 * s; g.stroke();
  g.rotate(angle);
  g.fillStyle = MARK.you; g.strokeStyle = INK; g.lineWidth = 1.6 * s; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, -10 * s); g.lineTo(7 * s, 7 * s); g.lineTo(0, 3 * s); g.lineTo(-7 * s, 7 * s); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

/** another skater, in their crew's colour */
export function drawSkater(g: CanvasRenderingContext2D, x: number, y: number, s: number, col: string) {
  g.save();
  g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 2 * s;
  g.beginPath(); g.arc(x, y, 5.6 * s, 0, 7); g.fill(); g.stroke();
  g.strokeStyle = '#fffbe0'; g.lineWidth = 1.2 * s; g.beginPath(); g.arc(x, y, 8.4 * s, 0, 7); g.stroke();
  g.restore();
}

/** where a favour's to be done: a speech bubble in the crew's colour, its foot on (x, y) */
export function drawFavour(g: CanvasRenderingContext2D, x: number, y: number, s: number, col: string) {
  g.save(); g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2.4 * s; g.fillStyle = col;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x - 4 * s, y - 7 * s); g.arcTo(x - 11 * s, y - 7 * s, x - 11 * s, y - 20 * s, 4 * s); g.arcTo(x - 11 * s, y - 22 * s, x + 11 * s, y - 22 * s, 4 * s); g.arcTo(x + 11 * s, y - 22 * s, x + 11 * s, y - 7 * s, 4 * s); g.arcTo(x + 11 * s, y - 7 * s, x + 4 * s, y - 7 * s, 4 * s); g.lineTo(x + 4 * s, y - 7 * s); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = INK; g.beginPath(); g.moveTo(x, y - 9 * s); g.bezierCurveTo(x - 9 * s, y - 15 * s, x - 5 * s, y - 21 * s, x, y - 17 * s); g.bezierCurveTo(x + 5 * s, y - 21 * s, x + 9 * s, y - 15 * s, x, y - 9 * s); g.fill();
  g.restore();
}

/** your recorded route: a glowing dashed line */
export function strokeRoute(g: CanvasRenderingContext2D, pts: [number, number][], s: number) {
  if (pts.length < 2) return;
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'round';
  const path = () => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); };
  path(); g.strokeStyle = 'rgba(20,8,43,0.8)'; g.lineWidth = 7 * s; g.stroke();
  path(); g.strokeStyle = MARK.route; g.lineWidth = 3.6 * s; g.setLineDash([9 * s, 6 * s]); g.stroke();
  g.restore();
}

/** a train: a little carriage from the front, on its rails */
export function drawTrain(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 2.4 * s;
  g.beginPath(); g.moveTo(x - 5 * s, y + 6 * s); g.lineTo(x - 8 * s, y + 11 * s); g.moveTo(x + 5 * s, y + 6 * s); g.lineTo(x + 8 * s, y + 11 * s); g.stroke();
  g.fillStyle = MARK.train; g.beginPath(); g.roundRect(x - 7.5 * s, y - 10 * s, 15 * s, 17 * s, 4 * s); g.fill(); g.stroke();
  g.fillStyle = INK; g.beginPath(); g.roundRect(x - 4.8 * s, y - 6.8 * s, 9.6 * s, 6 * s, 1.5 * s); g.fill();
  g.fillStyle = '#fffbe0'; for (const d of [-1, 1]) { g.beginPath(); g.arc(x + d * 3.8 * s, y + 3 * s, 1.5 * s, 0, 7); g.fill(); }
  g.restore();
}

/** a plane from above, pointing `yaw` round from up */
export function drawPlane(g: CanvasRenderingContext2D, x: number, y: number, s: number, yaw: number) {
  g.save(); g.translate(x, y); g.rotate(yaw); g.scale(s, s);
  g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2.4; g.fillStyle = MARK.plane;
  g.beginPath(); [[0, -11], [2, -8], [2.2, -3], [11, 3.5], [11, 6], [2, 3.4], [1.6, 8], [4.6, 10.4], [4.6, 12], [0, 11]].forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
  [[-4.6, 12], [-4.6, 10.4], [-1.6, 8], [-2, 3.4], [-11, 6], [-11, 3.5], [-2.2, -3], [-2, -8]].forEach(([a, b]) => g.lineTo(a, b)); g.closePath(); g.stroke(); g.fill();
  g.restore();
}

/** a boat: a sail over a hull */
export function drawBoat(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 2.4 * s;
  g.fillStyle = '#fffbe0'; g.beginPath(); g.moveTo(x + 1 * s, y - 11 * s); g.lineTo(x + 1 * s, y + 1.5 * s); g.lineTo(x + 8.5 * s, y + 1.5 * s); g.closePath(); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(x - 1.5 * s, y - 7.5 * s); g.lineTo(x - 1.5 * s, y + 1.5 * s); g.lineTo(x - 7 * s, y + 1.5 * s); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = MARK.boat; g.beginPath(); g.moveTo(x - 10 * s, y + 3.5 * s); g.lineTo(x + 10.5 * s, y + 3.5 * s); g.lineTo(x + 6.5 * s, y + 10 * s); g.lineTo(x - 6.5 * s, y + 10 * s); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

/** a legend icon: one of the drawings above on a small transparent canvas, as an <img> */
export function markIcon(draw: (g: CanvasRenderingContext2D, s: number) => void, w = 30, h = 30) {
  const c = document.createElement('canvas'), k = 2;
  c.width = w * k; c.height = h * k;
  draw(c.getContext('2d')!, k);
  return `<img class="lgicon" src="${c.toDataURL()}" width="${w}" height="${h}" alt="">`;
}

/** your waypoint: a chequered flag on a pole, its foot at (x, y) */
export function drawFlag(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'round';
  // a ring where it stands
  g.strokeStyle = MARK.flag; g.lineWidth = 2 * s;
  g.beginPath(); g.ellipse(x, y, 6 * s, 2.6 * s, 0, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = INK; g.lineWidth = 2.6 * s;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 20 * s); g.stroke();
  g.fillStyle = MARK.flag;
  g.beginPath(); g.moveTo(x, y - 20 * s); g.lineTo(x + 13 * s, y - 16 * s); g.lineTo(x, y - 11 * s); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fffbe0'; g.beginPath(); g.arc(x + 4.5 * s, y - 15.7 * s, 1.6 * s, 0, 7); g.fill();
  g.restore();
}

/** a fat arrow pointing along `angle` (screen radians, 0 = right), its tip at (x, y) */
export function drawArrow(g: CanvasRenderingContext2D, x: number, y: number, s: number, angle: number, col: string) {
  g.save(); g.translate(x, y); g.rotate(angle);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-14 * s, -10 * s); g.lineTo(-10 * s, 0); g.lineTo(-14 * s, 10 * s); g.closePath();
  g.fillStyle = col; g.fill(); g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2.5 * s; g.stroke();
  g.restore();
}

/** a lift up a building or a crane: a green tile with an arrow up and an arrow down, centred on (x, y) */
export function drawLift(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2.4 * s; g.fillStyle = MARK.lift;
  g.beginPath(); g.roundRect(x - 8 * s, y - 8 * s, 16 * s, 16 * s, 3.5 * s); g.fill(); g.stroke();
  g.fillStyle = INK;
  for (const [dx, d] of [[-3.4, -1], [3.4, 1]]) {
    g.beginPath(); g.moveTo(x + dx * s, y + 5.6 * d * s); g.lineTo(x + (dx - 3.1) * s, y + 0.8 * d * s); g.lineTo(x + (dx + 3.1) * s, y + 0.8 * d * s); g.closePath(); g.fill();
    g.fillRect(x + (dx - 1.1) * s, y - 4.8 * s + (d < 0 ? 4.4 * s : 0), 2.2 * s, 5.2 * s);
  }
  g.restore();
}

/** an updraft: warm air spiralling up, in an orange ring centred on (x, y) */
export function drawDraft(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = '#fffbe0'; g.strokeStyle = INK; g.lineWidth = 2.2 * s;
  g.beginPath(); g.arc(x, y, 8.4 * s, 0, 7); g.fill(); g.stroke();
  g.strokeStyle = MARK.draft; g.lineWidth = 2.8 * s;
  g.beginPath();
  for (let i = 0; i <= 26; i++) { const a = i * 0.42, q = (0.6 + i * 0.21) * s; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
  g.stroke();
  g.restore();
}

/** a way in to a room you can skate through: a lit archway */
export function drawDoor(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2.2 * s; g.fillStyle = '#4a2a78';
  g.beginPath(); g.roundRect(x - 7.6 * s, y - 8 * s, 15.2 * s, 16 * s, 3 * s); g.fill(); g.stroke();
  g.fillStyle = '#ffd84a';
  g.beginPath(); g.moveTo(x - 4.2 * s, y + 6.4 * s); g.lineTo(x - 4.2 * s, y - 1.4 * s); g.arc(x, y - 1.4 * s, 4.2 * s, Math.PI, 0); g.lineTo(x + 4.2 * s, y + 6.4 * s); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

/** someone with a boom box: the box itself, two speakers and a handle, centred on (x, y) */
export function drawRadio(g: CanvasRenderingContext2D, x: number, y: number, s: number, col: string) {
  g.save();
  g.lineJoin = 'round'; g.strokeStyle = INK; g.fillStyle = col; g.lineWidth = 2.6 * s;
  g.beginPath(); g.roundRect(x - 5.4 * s, y - 7.6 * s, 10.8 * s, 6 * s, 2 * s); g.stroke();
  g.lineWidth = 2.2 * s;
  g.beginPath(); g.roundRect(x - 9 * s, y - 4.6 * s, 18 * s, 11 * s, 2.4 * s); g.fill(); g.stroke();
  for (const d of [-4.6, 4.6]) {
    g.fillStyle = INK; g.beginPath(); g.arc(x + d * s, y + 1.2 * s, 3.5 * s, 0, 7); g.fill();
    g.fillStyle = '#fffbe0'; g.beginPath(); g.arc(x + d * s, y + 1.2 * s, 1.4 * s, 0, 7); g.fill();
  }
  g.restore();
}

/** a little camera, centred on (x, y) */
export function drawCamera(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save(); g.translate(x, y); g.scale(s, s);
  g.fillStyle = INK; g.beginPath(); g.roundRect(-10.8, -5.8, 21.6, 13.8, 2.7); g.roundRect(-4.6, -9.2, 9.2, 5.4, 1.5); g.fill();
  g.fillStyle = '#fffbe0'; g.beginPath(); g.arc(0, 1.2, 4.8, 0, 7); g.fill();
  g.fillStyle = INK; g.beginPath(); g.arc(0, 1.2, 2.7, 0, 7); g.fill();
  g.restore();
}
/** somebody with a photo hunt for you: the camera in a round tile */
export function drawPhoto(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save(); g.fillStyle = MARK.photo; g.strokeStyle = INK; g.lineWidth = 2.4 * s;
  g.beginPath(); g.arc(x, y, 9.6 * s, 0, 7); g.fill(); g.stroke(); g.restore();
  drawCamera(g, x, y, s * 0.56);
}

/** a shop: a rounded tile in the shop kind's colour with its letter, standing on (x, y) */
export function drawShop(g: CanvasRenderingContext2D, x: number, y: number, s: number, col: string, glyph: string) {
  g.save();
  const w = 17 * s, cy = y - 11 * s;
  g.fillStyle = 'rgba(20,8,43,0.45)'; g.beginPath(); g.ellipse(x, y, 6 * s, 2.4 * s, 0, 0, 7); g.fill();
  g.beginPath(); g.roundRect(x - w / 2, cy - w / 2, w, w, 4 * s);
  g.fillStyle = col; g.fill(); g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 2.6 * s; g.stroke();
  g.fillStyle = INK; g.font = `bold ${Math.round(12 * s)}px Bungee, "Arial Black", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(glyph, x, cy + 0.8 * s);
  g.restore();
}
