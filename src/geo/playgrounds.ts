import { bounds, minRect, pointInRing, ringArea, ringCentroid, type Pts } from './geom';

// Playgrounds and what stands in them. The map has the grounds (leisure=playground, an outline or
// just a point) and, where somebody has been thorough, each swing and slide (playground=*).

export type GearKind = 'tower' | 'slide' | 'swing' | 'basket' | 'dome' | 'net' | 'seesaw' | 'spring' | 'roundabout' | 'sand' | 'zip' | 'house' | 'beam' | 'bars' | 'trampoline';
/** one piece of equipment; mapped as an outline or a line it has a direction and half its length and width */
export interface Gear { kind: GearKind; x: number; z: number; ang?: number; hl?: number; hw?: number }
export interface Playground { outer: Pts; holes: Pts[]; name?: string; gear: Gear[]; /** mapped as a point: the outline is a guess */ guess?: boolean }

const KINDS: Record<string, GearKind> = {
  structure: 'tower', climbing_tower: 'tower', bridge: 'tower', slide: 'slide', swing: 'swing', baby_swing: 'swing', double_swing: 'swing', basketswing: 'basket', basket_swing: 'basket', tyre_swing: 'basket',
  climbingframe: 'dome', climbing_frame: 'dome', climbing: 'dome', climbingwall: 'dome', climbing_wall: 'dome', dome: 'dome', climbing_net: 'net', climbingnet: 'net', spider_net: 'net', ropes: 'net', rope_climber: 'net',
  seesaw: 'seesaw', springy: 'spring', spring_board: 'spring', spring: 'spring', roundabout: 'roundabout', sandpit: 'sand', sand_pit: 'sand', zipwire: 'zip', aerialrunway: 'zip',
  playhouse: 'house', house: 'house', balancebeam: 'beam', balance_beam: 'beam', stepping_stone: 'beam', stepping_stones: 'beam', rope_traverse: 'beam',
  horizontal_bar: 'bars', monkey_bars: 'bars', hanging: 'bars', trampoline: 'trampoline', cushion: 'trampoline',
};
/** what playground= says it is (it may list several; a mural or a drum isn't something to climb) */
export function gearKind(t: Record<string, string>): GearKind | null {
  for (const v of (t.playground ?? '').split(';')) { const k = KINDS[v.trim().toLowerCase()]; if (k) return k; }
  return null;
}
export function gearAt(kind: GearKind, pts: Pts, closed: boolean): Gear {
  if (closed) { const o = minRect(pts); return { kind, x: o.cx, z: o.cz, ang: o.ang, hl: o.hl, hw: o.hw }; }
  const n = pts.length, dx = pts[n - 2] - pts[0], dz = pts[n - 1] - pts[1];
  return { kind, x: (pts[0] + pts[n - 2]) / 2, z: (pts[1] + pts[n - 1]) / 2, ang: Math.atan2(dz, dx), hl: Math.hypot(dx, dz) / 2, hw: 0.5 };
}

/** a playground mapped as a point is given a round patch about the usual size */
export function patchAt(x: number, z: number, r: number): Pts {
  const o: Pts = [];
  for (let k = 0; k < 14; k++) o.push(x + Math.cos((k / 14) * Math.PI * 2) * r, z + Math.sin((k / 14) * Math.PI * 2) * r);
  return o;
}

/** put each piece of equipment in its playground; pieces standing on their own get a patch between them */
export function settlePlay(grounds: Playground[], gear: Gear[]): Playground[] {
  // a point inside an outline is the same playground twice, and so are two outlines on one spot
  const out: Playground[] = [];
  for (const g of grounds.slice().sort((a, b) => Number(!!a.guess) - Number(!!b.guess) || Math.abs(ringArea(b.outer)) - Math.abs(ringArea(a.outer)))) {
    const [x, z] = ringCentroid(g.outer);
    const same = out.some((o) => { const [ox, oz] = ringCentroid(o.outer); return g.guess ? pointInRing(x, z, o.outer) || Math.hypot(ox - x, oz - z) < 14 : pointInRing(x, z, o.outer) && Math.abs(ringArea(g.outer)) > Math.abs(ringArea(o.outer)) * 0.7; });
    if (!same) out.push(g);
  }
  const loose: Gear[] = [], bb = out.map((g) => bounds(g.outer));
  for (const q of gear) {
    // (the smallest it's inside of; or one it's just outside the edge of)
    let best: Playground | null = null, A = Infinity;
    out.forEach((g, i) => {
      if (q.x < bb[i].minX - 4 || q.x > bb[i].maxX + 4 || q.z < bb[i].minZ - 4 || q.z > bb[i].maxZ + 4) return;
      const a = Math.abs(ringArea(g.outer)) * (pointInRing(q.x, q.z, g.outer) ? 1 : 1e6);
      if (a < A) { A = a; best = g; }
    });
    if (best) (best as Playground).gear.push(q); else loose.push(q);
  }
  while (loose.length) {
    const set = [loose.pop()!];
    for (let k = 0; k < set.length; k++) for (let i = loose.length - 1; i >= 0; i--) if (Math.hypot(loose[i].x - set[k].x, loose[i].z - set[k].z) < 14) set.push(...loose.splice(i, 1));
    const cx = set.reduce((s, g) => s + g.x, 0) / set.length, cz = set.reduce((s, g) => s + g.z, 0) / set.length;
    out.push({ outer: patchAt(cx, cz, Math.min(24, Math.max(...set.map((g) => Math.hypot(g.x - cx, g.z - cz) + 4)))), holes: [], gear: set, guess: true });
  }
  return out;
}
