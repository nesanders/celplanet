import { LINE, bar, books, circ, ell, g, plant, plate, poly, rect, robot } from './roompaint';
import { armchair, cat, line, mug, who, type Who } from './roompeople';

// Who's in the ordinary rooms, the shops and the big rooms behind the windows: the same people as in
// the slices of life (roompeople.ts), painted in the few poses a room wants, a few frames to each, by
// four of a cast. What they wear is painted in two keys, pure green for the top and pure blue for the
// legs, and the wall shader dyes it, so four people make a crowd. After them comes what stands on a
// low shelf at a window: a cat, plants, a goldfish.
//
// Each picture is FW x FH metres, the feet at FX, FY.

export const FW = 1.2, FH = 2.2, FX = 0.6, FY = 0.06;
const TOP = '#00d400', LEGS = '#0000d4', X = FX, Y = FY;
type Look = Partial<Who>;
const CAST: Look[] = [
  { skin: '#f0c09a', hair: '#4a2a20', hairdo: 'bob', light: '#ffd400', eyes: 'dot' },
  { skin: '#6e4230', hair: '#2a1428', hairdo: 'curly', light: '#ffd400', eyes: 'dot' },
  { skin: '#d89a6c', hair: '#d83a7a', hairdo: 'mohawk', light: '#ffe04a', eyes: 'visor' },
  { skin: '#f6d0b0', hair: '#e8b03c', hairdo: 'long', light: '#ff8ac0', eyes: 'dot' },
];
type P2 = [number, number];
let look: Look = {};
/** one of them, in the keys, hands and feet given from the feet up */
const p = (o: Partial<Who>) => who({ shoes: '#f4f0ff', ...look, ...(o.face === 'b' && look.hairdo === 'long' ? { hairdo: 'bun' } : {}), x: X, y: Y, top: TOP, legs: LEGS, ...o });
// (a hand held low has its elbow out behind it)
const h = (ax: number, ay: number, bx: number, by: number): { hands: [P2, P2]; elbow: [number, number] } => ({ hands: [[X + ax, Y + ay], [X + bx, Y + by]], elbow: [ay < 1.1 ? 1 : -1, by < 1.1 ? 1 : -1] });
const f = (ax: number, ay: number, bx: number, by: number): { feet: [P2, P2] } => ({ feet: [[X + ax, Y + ay], [X + bx, Y + by]] });

/** every pose, its frames one after another; the shader knows them by these names (see FRAME) */
const POSES: Record<string, (() => void)[]> = {
  phone: [0, 1].map((k) => () => { p({ ...h(-0.2, 0.88, 0.16, 1.16 + k * 0.03), mouth: k ? 'smile' : 'flat', lean: k * 0.03 }); plate(X + 0.09, Y + 1.14 + k * 0.03, 0.12, 0.2, '#2b2050', 0.02, LINE * 0.8); rect(X + 0.115, Y + 1.17 + k * 0.03, 0.07, 0.14, '!d8fbff', 0); }),
  chat: [0, 1].map((k) => () => p({ ...(k ? h(-0.4, 1.22, 0.32, 0.92) : h(-0.3, 0.95, 0.42, 1.28)), mouth: k ? 'open' : 'smile', lean: k ? -0.05 : 0.04 })),
  mug: [0, 1].map((k) => () => { const q = p({ ...h(-0.25, 0.86, k ? 0.1 : 0.28, k ? 1.36 : 1.06), eyes: k ? 'shut' : look.eyes }); mug(q.r[0] - 0.02, q.r[1] - 0.04, '#ff6a4a', k ? -1 : 0); }),
  back: [() => p({ face: 'b', ...h(-0.26, 0.86, 0.26, 0.86) }), () => p({ face: 'b', ...h(-0.26, 0.86, 0.36, 1.5), lean: 0.05 })],
  walk: [
    () => p({ face: 'r', ...h(0.28, 0.98, -0.24, 0.9), ...f(-0.27, 0.07, 0.24, 0), dip: 0.04, lean: 0.06 }), () => p({ face: 'r', ...h(0.08, 0.88, -0.04, 0.88), ...f(-0.1, 0.2, 0.02, 0), lean: 0.06 }),
    () => p({ face: 'r', ...h(-0.24, 0.9, 0.28, 0.98), ...f(0.24, 0, -0.27, 0.07), dip: 0.04, lean: 0.06 }), () => p({ face: 'r', ...h(-0.04, 0.88, 0.08, 0.88), ...f(0.02, 0, -0.1, 0.2), lean: 0.06 }),
  ],
  side: [0, 1].map((k) => () => p({ sit: true, face: 'r', x: X - 0.16, ...(k ? h(0.2, 1.0, 0.34, 1.12) : h(0.1, 0.78, 0.22, 0.84)), mouth: k ? 'open' : 'smile', lean: k ? 0.1 : 0 })),
  sit: [0, 1].map((k) => () => { const q = p({ sit: true, ...h(-0.2, 0.58, k ? 0.1 : 0.27, k ? 1.02 : 0.76), eyes: k ? 'shut' : look.eyes }); mug(q.r[0] - 0.02, q.r[1] - 0.04, '#ffd23a', k ? -1 : 0); }),
  seen: [0, 1].map((k) => () => p({ sit: true, face: 'b', ...(k ? h(-0.24, 0.6, 0.2, 1.05) : h(-0.24, 0.6, 0.24, 0.6)), lean: k ? 0.08 : -0.02 })),
  dance: [
    () => p({ ...h(-0.44, 1.72, 0.36, 0.95), ...f(-0.26, 0, 0.2, 0), dip: 0.08, lean: -0.14, mouth: 'grin' }), () => p({ ...h(-0.4, 1.12, 0.4, 1.12), ...f(-0.16, 0, 0.16, 0.12), dip: 0.03, mouth: 'grin' }),
    () => p({ ...h(-0.36, 0.95, 0.44, 1.72), ...f(-0.2, 0, 0.26, 0), dip: 0.08, lean: 0.14, mouth: 'open' }), () => p({ ...h(-0.34, 1.86, 0.34, 1.86), ...f(-0.16, 0.12, 0.16, 0), dip: 0.02, mouth: 'open' }),
  ],
  run: [0, 1].map((k) => () => p({ face: 'b', ...(k ? h(-0.28, 1.18, 0.3, 0.9) : h(-0.3, 0.9, 0.28, 1.18)), ...(k ? f(-0.09, 0, 0.1, 0.36) : f(-0.1, 0.36, 0.09, 0)), lean: k ? 0.05 : -0.05 })),
  yoga: [() => p({ ...h(-0.05, 1.98, 0.05, 1.98), ...f(-0.04, 0, 0.12, 0.42), eyes: 'shut' }), () => p({ ...h(-0.52, 1.16, 0.52, 1.16), ...f(-0.42, 0, 0.42, 0), dip: 0.22, eyes: 'shut' })],
  swim: [0, 1].map((k) => () => p({ hairdo: 'cap', hair: k ? '#ff5a4a' : '#ff5a4a', eyes: 'visor', ...(k ? h(-0.46, 1.62, 0.34, 1.2) : h(-0.34, 1.2, 0.46, 1.62)), mouth: k ? 'open' : 'smile' })),
  play: [() => p({ ...h(-0.42, 1.12, 0.42, 1.12), ...f(-0.3, 0, 0.3, 0), dip: 0.14, eyes: 'dot' }), () => p({ ...h(-0.24, 1.94, 0.24, 1.94), ...f(-0.16, 0.05, 0.14, 0.16), mouth: 'open' })],
  staff: [
    () => p({ ...h(-0.16, 1.08, 0.18, 1.12) }), () => { const q = p({ ...h(-0.24, 1.02, 0.36, 1.26), mouth: 'grin' }); plate(q.r[0] - 0.11, q.r[1] + 0.03, 0.22, 0.24, '#ffb35a', 0.02, LINE * 0.8); }, () => p({ ...h(-0.3, 1.04, 0.38, 1.06), lean: 0.08 }),
  ],
  kid: [() => p({ ...h(-0.28, 0.92, 0.3, 1.0), mouth: 'smile' }), () => p({ ...h(-0.38, 1.7, 0.38, 1.76), ...f(-0.2, 0.06, 0.18, 0), mouth: 'open' })],
  read: [0, 1].map((k) => () => { armchair(X, 1.04, '#ff7a3c', 1.24); p({ sit: true, y: Y + 0.04, ...h(-0.16, 0.8, 0.16, 0.8 + k * 0.05), eyes: 'dot', mouth: k ? 'o' : 'flat' }); for (const e of [-1, 1]) poly([X, Y + 0.72, X + e * 0.22, Y + 0.78, X + e * 0.22, Y + 1.0, X, Y + 0.95], e < 0 ? '#d8285a' : '#ff5a7a', LINE * 0.8); }),
  sweep: [0, 1].map((k) => () => { const d = k ? 0.12 : -0.06; line([X + 0.05 + d * 0.3, Y + 1.42, X + 0.32 + d, Y + 0.1], 0.04, '#d8a060'); poly([X + 0.2 + d, Y + 0.14, X + 0.42 + d, Y + 0.14, X + 0.5 + d, Y, X + 0.14 + d, Y], '#ffd400', LINE * 0.8); p({ face: 'r', x: X - 0.1, ...h(0.14 + d * 0.4, 1.22, 0.26 + d * 0.6, 0.9), ...f(-0.26, 0, 0.02, 0), lean: 0.08 }); }),
};
const NAMES = Object.keys(POSES);
/** how many pictures there are of each of the cast, and which is each pose's first */
export const FRAMES = NAMES.reduce((n, k) => n + POSES[k].length, 0);
export const FRAME = Object.fromEntries(NAMES.map((k, i) => [k, NAMES.slice(0, i).reduce((n, q) => n + POSES[q].length, 0)])) as Record<string, number>;

/** on a low shelf by the window, two frames to a thing */
const shelf = (c: string) => { plate(0.06, -0.1, 1.08, 0.56, c, 0.03); rect(0.14, 0.02, 0.92, 0.05, '#2b2050', 0); };
const bowl = (k: number) => { ell(0.62, 0.68, 0.27, 0.25, '#8fe6f4'); const x = k ? 0.7 : 0.54, d = k ? 1 : -1; poly([x - d * 0.09, 0.68, x - d * 0.18, 0.75, x - d * 0.18, 0.61], '#ff7a1a', LINE * 0.6); ell(x, 0.68, 0.1, 0.065, '#ff7a1a', LINE * 0.7); circ(x + d * 0.05, 0.7, 0.014, '#120838', 0); bar(0.48, 0.92, 0.76, 0.92, 0.035, '#f4f0ff', LINE * 0.6); };
const SILLS: ((k: number) => void)[] = [
  (k) => { shelf('#ff7a3c'); cat(0.58, 0.46, '#ff9a3c', 1, k, 'sit'); },
  (k) => { shelf('#e8dcc8'); cat(0.62, 0.46, '#4a3a68', -1, k, 'sit'); },
  () => { shelf('#c85a8a'); plant(0.34, 0.46, 0.72, 0, '#ffd400'); plant(0.86, 0.46, 0.5, 2, '#ff7a3c'); },
  () => { shelf('#8a5a3a'); books(0.12, 0.46, 0.46, 0.32, 3); bar(0.84, 0.48, 0.84, 0.86, 0.04, '#f4f0ff'); poly([0.68, 0.84, 1.0, 0.84, 0.94, 1.12, 0.74, 1.12], '!ffd98a'); },
  (k) => { shelf('#f0c04a'); bowl(k); },
  (k) => { shelf('#d84a5a'); robot(0.4, 0.46, 2, '#ff9a3c', k ? '#ffd400' : '#fff6c0'); circ(0.9, 0.58, 0.12, '#ffd400'); },
];
export const SILL0 = CAST.length * FRAMES, SILL_KINDS = SILLS.length;
export const FOLK_LAYERS = SILL0 + SILLS.length * 2;

/** paints picture i on a canvas that's been scaled to metres */
export function paintFolk(i: number) {
  g.save();
  if (i >= SILL0) SILLS[(i - SILL0) >> 1]((i - SILL0) & 1);
  else {
    look = CAST[Math.floor(i / FRAMES)]; let k = i % FRAMES;
    for (const n of NAMES) { if (k < POSES[n].length) { POSES[n][k](); break; } k -= POSES[n].length; }
  }
  g.restore();
}
