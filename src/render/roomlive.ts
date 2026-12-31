import { artLayer } from './roomart';

// What moves in the pictures behind the windows: fish, gears, flames, a wall of screens. Nothing's
// painted twice for it: a part of a picture is looked up a little to one side, turned about its middle
// or run past its frame, by a table the wall shader reads (live() in rooms.ts). Two parts to a picture.

/** how a part goes */
const M = { sway: 1, swim: 2, spin: 3, scroll: 4, run: 5, bob: 6, wave: 7, flame: 8, swing: 9, bars: 10, step: 11, ripple: 12 } as const;
type Part = [kind: number, x: number, y: number, w: number, h: number, amp: number, rate: number];

// where parts are is read straight off the pictures (190 px to 3 x 3.2 m, y down): a box
const S = 190, mx = (v: number) => (v / S) * 3, my = (v: number) => ((S - v) / S) * 3.2;
const box = (kind: number, x0: number, y0: number, x1: number, y1: number, amp: number, rate: number): Part => [kind, mx(x0), my(y1), mx(x1 - x0), ((y1 - y0) / S) * 3.2, amp, rate];
/** n things turning on the spot, `gap` px apart */
const spin = (x: number, y: number, r: number, rate: number, n = 1, gap = 0): Part => [M.spin, mx(x), my(y), mx(r), mx(gap), n - 1, rate];
const all = (kind: number, amp: number, rate: number): Part => box(kind, 0, 0, S, S, amp, rate);

const PARTS: Record<string, Part[]> = {
  // --- the kits (b: the wall, m: what stands in the room)
  'pod.b0': [spin(95, 86, 46, 0.08)], 'pod.m1': [box(M.bob, 125, 118, 178, 190, 0.035, 2.2), box(M.sway, 0, 90, 90, 160, 0.03, 1.1)],
  'den.m0': [box(M.scroll, 22, 93, 58, 124, 0, -0.22), box(M.bars, 131, 94, 166, 124, mx(5), 5)],
  'grow.b0': [all(M.ripple, 0.013, 1.3)], 'grow.m0': [box(M.scroll, 26, 112, 57, 172, 0, 0.35), box(M.scroll, 128, 112, 160, 172, 0, 0.28)], 'grow.m1': [all(M.sway, 0.035, 1.0)],
  'galley.b0': [box(M.flame, 68, 58, 102, 105, 0.07, 3)],
  'synth.b0': [box(M.wave, 6, 28, 184.5, 144, mx(11.9), 4)],
  'tank.b0': [box(M.swim, 11, 36, 180, 124, 0.09, 0.9)], 'tank.m0': [box(M.bob, 135, 115, 178, 190, 0.035, 2)], 'tank.b1': [box(M.swim, 12, 62, 180, 112, 0.035, 1.1)], 'tank.m1': [box(M.sway, 108, 115, 190, 190, 0.035, 1)],
  'workshop.m0': [box(M.flame, 78, 52, 114, 96, 0.09, 14)], 'workshop.b1': [spin(61, 84, 27, 0.8)], 'workshop.m1': [box(M.bob, 60, 40, 120, 136, 0.03, 2.4)],
  'zen.m1': [box(M.sway, 105, 90, 190, 170, 0.03, 0.9)], 'kicks.b1': [box(M.swing, 15, 46, 182, 124, 0.03, 1.2)],
  'cosmos.b0': [box(M.bob, 48, 18, 142, 166, 0.05, 1.3)], 'cosmos.b1': [box(M.bob, 4, 42, 136, 136, 0.045, 0.8)], 'mod.m1': [box(M.flame, 121, 78, 148, 142, 0.05, 1.6)],
  'dojo.m0': [spin(94, 128, 43, 1.6)], 'dojo.b1': [box(M.swim, 50, 40, 140, 138, 0.03, 1.4)], 'dojo.m1': [box(M.swing, 18, 22, 66, 150, 0.05, 1.7)],
  'spa.b0': [box(M.swim, 0, 14, 190, 61, 0.07, 1.0)], 'spa.m1': [box(M.sway, 122, 120, 190, 172, 0.03, 0.9)],
  'archive.m0': [box(M.bob, 130, 118, 182, 190, 0.03, 2)],
  'ops.b0': [box(M.swim, 34, 48, 152, 122, 0.05, 0.9)], 'ops.m0': [box(M.scroll, 33, 98, 88, 126, 0, -0.2), box(M.run, 103, 98, 157, 126, 0, 0.35)],
  'ops.b1': [box(M.bars, 10, 94, 56, 128, mx(9), 3.5), box(M.scroll, 68, 42, 116, 80, 0, -0.18)], 'ops.m1': [box(M.bob, 58, 70, 112, 128, 0.04, 1.4)],
  'racks.b0': [box(M.step, 0, 34.5, 190, 171.2, 10, 1.6)], 'racks.m0': [box(M.step, 10, 64, 66, 176.5, 5, 2.1), box(M.step, 125, 64, 181, 176.5, 5, 1.7)], 'racks.b1': [box(M.step, 0, 34.5, 190, 171.2, 10, 2.2)], 'racks.m1': [box(M.bob, 12, 98, 86, 190, 0.03, 2), box(M.scroll, 103, 97, 150, 126, 0, -0.22)],
  'council.m0': [box(M.bars, 66, 84, 123, 131, mx(9.3), 2.4)], 'council.m1': [box(M.bob, 58, 88, 126, 138, 0.045, 1.5)],
  'pods.m0': [box(M.run, 56, 97, 97, 122, 0, 0.3), box(M.sway, 116, 125, 190, 172, 0.03, 0.9)], 'pods.m1': [box(M.bars, 107, 101, 154, 130, mx(7.2), 3)],
  'biolab.b0': [box(M.swim, 8, 42, 184, 160, 0.05, 1.3)], 'biolab.m1': [box(M.swim, 106, 68, 160, 132, 0.04, 2.2)],
  'mecha.b0': [box(M.bob, 18, 30, 172, 140, 0.02, 1.7)], 'mecha.b1': [spin(47, 73, 35, 0.8), spin(146, 85, 29, -1.0)], 'mecha.m1': [box(M.bob, 14, 98, 86, 190, 0.03, 2.1), box(M.bob, 108, 118, 158, 190, 0.03, 1.6)],
  'canteen.m0': [box(M.flame, 104, 92, 124, 126, 0.05, 3)], 'vault.b0': [spin(95, 98, 35, 0.5)],
  // --- the big rooms
  oven: [box(M.flame, 60, 70, 130, 110, 0.06, 8)], espresso: [box(M.flame, 42, 62, 67, 98, 0.05, 3)], dj: [box(M.step, 0, 3.6, 190, 96.6, 5, 2)],
  tvwall: [box(M.run, 8, 24, 61, 71, 0, 0.4)], drums: [spin(34, 92, 16.5, 2.6, 3, 60), spin(34, 160, 16.5, 2.1, 3, 60)], blooms: [all(M.ripple, 0.014, 1.2)],
  curtain: [box(M.ripple, 0, 30, 190, 134, 0.022, 0.8)], waves: [box(M.swim, 0, 58, 190, 186, 0.08, 0.9)], board: [box(M.step, 8, 27.3, 180, 107.7, 6, 0.22)],
  machine: [spin(139, 92, 37, 0.7), spin(158, 139, 24, -1.1)], invaders: [box(M.bob, 0, 6, 190, 138, 0.09, 1.9)], fire: [box(M.flame, 62, 122, 130, 184, 0.07, 7)],
  planters: [box(M.sway, 0, 46, 122, 142, 0.035, 0.9)], reception: [box(M.bob, 112, 78, 168, 124, 0.045, 1.8)], upMezz: [box(M.sway, 0, 95, 90, 150, 0.03, 0.9)],
};
/** and how much what hangs from the ceiling swings, by its place in the list (roomkits.ts: pendants, bulbs, plants, bars, drone, mobile, cables, rings) */
const HANGS = [0.02, 0.02, 0.03, 0, 0, 0.06, 0.02, 0.012];

/** four texels to a picture, four pictures to a row of the shader's table */
export function liveRows(first: number, layers: number): number[][] {
  const rows = Array.from({ length: Math.ceil(layers / 4) }, () => new Array<number>(64).fill(0));
  const put = (l: number, parts: Part[]) => parts.forEach((p, i) => { const at = (l % 4) * 16 + i * 8; [p[0], p[1], p[2], p[3], p[4], p[5], p[6], 0].forEach((v, k) => { rows[l >> 2][at + k] = v; }); });
  for (const k in PARTS) put(artLayer(k), PARTS[k]);
  HANGS.forEach((a, i) => { if (a) put(first + i, [[M.swing, 0, 0, 3, 3.2, a, 0.9]]); });
  return rows;
}
