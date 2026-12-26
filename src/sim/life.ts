import type { MapData } from '../geo/mapdata';
import type { RegionId } from '../geo/region';
import { pointInRing, ringArea, ringCentroid, lineLength } from '../geo/geom';
import type { World } from '../world/collision';
import { openGround, type RoadIndex } from '../world/props';
import type { DensityMap } from './density';
import type { Climate } from './outfits';
import { openDisc, type Gathering, type GatherKind, type GProp, type Look, type PropKind, type Role } from './gatherings';

// Everyday life, where it happens: picnics on the grass, sunbathers on the sand, kids chasing each
// other round a back yard, a pickup game on the court, a café table on the pavement, a yoga class in
// the park, a queue at the bus stop, a chess game with an audience, a market, people fishing off the
// quay. What's out depends on the hour and the weather as much as the place: no picnics in the
// frost, no sunbathers at night, the market packs up in the evening (except where markets come out
// after dark), and the bus queue is there at any hour.

type LifeKind = Extract<GatherKind, 'picnic' | 'beach' | 'yard' | 'pickup' | 'cafe' | 'yoga' | 'busstop' | 'chess' | 'market' | 'fishing'>;
interface Cand { kind: LifeKind; x: number; z: number; w: number; yaw?: number; sport?: string; near?: number }

const ramp = (t: number, lo: number, hi: number) => Math.max(0, Math.min(1, (t - lo) / (hi - lo)));

/** how likely each scene is right now (0: not at this hour, not in this weather) */
function gates(cl: Climate, region: RegionId): Record<LifeKind, number> {
  const t = cl.temp, p = cl.part;
  const by = (o: Partial<Record<Climate['part'], number>>) => o[p] ?? 0;
  const nightMarket = region === 'east_asia' || region === 'se_asia' || region === 'south_asia' || region === 'mena' || region === 'japan';
  return {
    picnic: by({ morning: 0.4, day: 1, evening: 0.6 }) * ramp(t, 12, 21) * (t > 37 ? 0.3 : 1),
    beach: by({ morning: 0.6, day: 1, evening: 0.45 }) * ramp(t, 19, 26),
    yard: by({ morning: 0.5, day: 1, evening: 0.8 }) * (t > -8 ? 1 : 0) * (t > 38 ? 0.3 : 1),
    pickup: by({ morning: 0.4, day: 1, evening: 1, night: 0.35 }) * ramp(t, -1, 9) * (t > 38 ? 0.4 : 1),
    cafe: by({ morning: 1, day: 1, evening: 1, night: 0.7 }) * ramp(t, 6, 15),
    yoga: by({ dawn: 0.7, morning: 1, day: 0.35, evening: 0.35 }) * ramp(t, 8, 16),
    busstop: by({ dawn: 0.7, morning: 1, day: 1, evening: 1, night: 0.6, late: 0.25 }),
    chess: by({ morning: 0.8, day: 1, evening: 0.5 }) * ramp(t, 4, 14),
    market: by({ dawn: 0.4, morning: 1, day: 0.9, evening: nightMarket ? 1 : 0.4, night: nightMarket ? 1 : 0 }),
    fishing: by({ dawn: 1, morning: 0.9, day: 0.6, evening: 0.9, night: 0.4, late: 0.15 }) * ramp(t, -4, 6),
  };
}

const REGION: Partial<Record<LifeKind, Partial<Record<RegionId, number>> & { _: number }>> = {
  market: { se_asia: 3, south_asia: 3, africa: 3, latam: 2, mena: 2.5, east_asia: 1.5, med: 1.5, _: 0.5 },
  cafe: { med: 2, eu: 1.6, latam: 1.3, oceania: 1.3, _: 1 },
  yoga: { oceania: 1.5, na: 1.5, south_asia: 1.6, _: 0.8 },
  chess: { eu: 1.5, nordic: 1.2, east_asia: 1.6, mena: 1.2, na: 1.2, _: 0.8 },
  pickup: { na: 1.6, latam: 1.5, africa: 1.4, _: 1 },
};
/** how much each kind of scene is wanted when it's possible */
const BASE: Record<LifeKind, number> = { picnic: 2.2, beach: 3, yard: 2, pickup: 2, cafe: 1.8, yoga: 1, busstop: 1.4, chess: 1, market: 1.2, fishing: 1.4 };
const CAP: Record<LifeKind, number> = { picnic: 3, beach: 4, yard: 3, pickup: 2, cafe: 3, yoga: 1, busstop: 3, chess: 2, market: 2, fishing: 2 };

const BLANKETS = [0xd8323c, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xff8ac0, 0xf6f6f2, 0xff8a3c];
const TOWELS = [0xff3b4e, 0x2fb0ff, 0xffd24a, 0x3cd38a, 0xff8ac0, 0xa75cff, 0xff8a3c, 0xf6f6f2];
const PARASOLS = [0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xf6f6f2, 0xff8a3c];
const MATS = [0x7a5cff, 0x2fb0a0, 0xff8ac0, 0x3b4a7a, 0x7fd8a0, 0xffa04a];
const STOOLS = [0x2a2838, 0xd8323c, 0x3b4a7a, 0xc8b89a, 0x2fb07a];
const AWNINGS = [0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xff8a3c, 0xa75cff, 0xf6f6f2];
const TOYS = [0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xff8ac0];

export function planLife(md: MapData, world: World, roads: RoadIndex | undefined, dens: DensityMap, region: RegionId, cl: Climate, rnd: () => number, near: { x: number; z: number } | undefined, taken: Gathering[]): Gathering[] {
  const gate = gates(cl, region);
  const open = openDisc(md, world, roads, 1.5), openK = openDisc(md, world, roads, 0.4);
  const edge = md.half - 15;
  const cands: Cand[] = [];
  const add = (c: Cand) => { if (Math.abs(c.x) < edge && Math.abs(c.z) < edge) cands.push(c); };
  /** random points inside an area (not in its holes) */
  const inside = (outer: number[], holes: number[][], n: number, f: (x: number, z: number) => void) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < outer.length; i += 2) { x0 = Math.min(x0, outer[i]); x1 = Math.max(x1, outer[i]); z0 = Math.min(z0, outer[i + 1]); z1 = Math.max(z1, outer[i + 1]); }
    for (let k = 0, got = 0; k < n * 6 && got < n; k++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
      if (!pointInRing(x, z, outer) || holes.some((h) => pointInRing(x, z, h))) continue;
      f(x, z); got++;
    }
  };
  for (const a of md.areas) {
    const A = Math.abs(ringArea(a.outer));
    if (A < 150) continue;
    if ((a.kind === 'park' || (a.kind === 'grass' && !a.wild)) && A > 400) {
      inside(a.outer, a.holes, Math.min(6, 1 + Math.floor(Math.sqrt(A) / 40)), (x, z) => {
        add({ kind: 'picnic', x, z, w: 1 });
        if (a.kind === 'park') { add({ kind: 'yoga', x, z, w: 0.6 }); add({ kind: 'chess', x, z, w: 0.4 }); }
      });
    } else if (a.kind === 'sand') {
      inside(a.outer, a.holes, Math.min(10, 1 + Math.floor(A / 2500)), (x, z) => add({ kind: 'beach', x, z, w: 1 }));
    } else if (a.kind === 'pitch' && !a.stadium) {
      const sp = a.sport ?? '';
      if (sp && !/soccer|basketball|multi|futsal|football|streetball/.test(sp)) continue;
      // play along the pitch's long side
      let best = 0, yaw = 0;
      for (let i = 0; i + 3 < a.outer.length; i += 2) {
        const dx = a.outer[i + 2] - a.outer[i], dz = a.outer[i + 3] - a.outer[i + 1], l = Math.hypot(dx, dz);
        if (l > best) { best = l; yaw = Math.atan2(dx, dz); }
      }
      inside(a.outer, a.holes, 1, (x, z) => add({ kind: 'pickup', x, z, w: 1.5, yaw, sport: /basketball|streetball/.test(sp) ? 'basket' : sp ? 'soccer' : A < 900 ? 'basket' : 'soccer' }));
    } else if (a.kind === 'plaza') {
      inside(a.outer, a.holes, 2, (x, z) => { add({ kind: 'chess', x, z, w: 0.7 }); add({ kind: 'market', x, z, w: 0.6 }); });
    }
    // the water's edge: a quay, a riverbank, a lakeshore
    if (a.kind === 'water' && A > 2000) {
      const n = a.outer.length / 2;
      for (let k = 0, got = 0; k < 24 && got < 3; k++) {
        const i = Math.floor(rnd() * (n - 1));
        const ax = a.outer[i * 2], az = a.outer[i * 2 + 1], bx = a.outer[i * 2 + 2], bz = a.outer[i * 2 + 3];
        const l = Math.hypot(bx - ax, bz - az);
        if (l < 4) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = -(bz - az) / l, nz = (bx - ax) / l;
        for (const s of [1, -1]) {
          const x = mx + nx * s * 1.6, z = mz + nz * s * 1.6;
          if (!isNaN(world.waterAt(x, z)) || isNaN(world.waterAt(mx - nx * s * 2.5, mz - nz * s * 2.5))) continue;
          add({ kind: 'fishing', x, z, w: 1, yaw: Math.atan2(-nx * s, -nz * s) }); got++;
          break;
        }
      }
    }
  }
  // playgrounds: more kids running about, beside what the others are swinging on
  for (const g of md.playgrounds) { const [x, z] = ringCentroid(g.outer), r = Math.min(14, Math.sqrt(Math.abs(ringArea(g.outer))) / 2 + 2), a = rnd() * Math.PI * 2; for (let k = 0; k < 3; k++) add({ kind: 'yard', x: x + Math.cos(a + k * 2.1) * r, z: z + Math.sin(a + k * 2.1) * r, w: 1.2 }); }
  for (const p of md.pois) {
    if (p.kind === 'food' && /^(cafe|restaurant|bar|pub|ice_cream|fast_food|biergarten)?$/.test(p.sub ?? '')) add({ kind: 'cafe', x: p.x, z: p.z, w: 0.5 });
    else if (p.kind === 'bus') add({ kind: 'busstop', x: p.x, z: p.z, w: 0.6 });
    else if (p.sub === 'marketplace') add({ kind: 'market', x: p.x, z: p.z, w: 4 });
  }
  for (const r of md.roads) {
    if (r.cls !== 'pedestrian' || r.bridge || lineLength(r.pts) < 25) continue;
    const k = Math.floor(r.pts.length / 4) * 2;
    add({ kind: 'market', x: r.pts[k], z: r.pts[k + 1], w: 1 });
  }
  // back yards: small houses, the side away from the street
  if (roads) {
    const houses = md.buildings.filter((b) => !b.part && b.area > 40 && b.area < 420 && (/^(house|detached|semidetached_house|bungalow|terrace)$/.test(b.kind) || (b.kind === 'yes' && dens.urban < 0.5)));
    for (let k = 0; k < Math.min(80, houses.length); k++) {
      const b = houses[Math.floor(rnd() * houses.length)];
      let cx = 0, cz = 0;
      const n = b.outer.length / 2;
      for (let i = 0; i < n; i++) { cx += b.outer[i * 2]; cz += b.outer[i * 2 + 1]; }
      cx /= n; cz /= n;
      const nr = roads.nearest(cx, cz, true);
      if (!nr || nr.d > 40) continue;
      // away from the road: the road's left normal points to the side the house is on
      const nx = -Math.sin(nr.ang) * nr.side, nz = Math.cos(nr.ang) * nr.side;
      const d = Math.sqrt(b.area) / 2 + 5.5;
      add({ kind: 'yard', x: cx + nx * d, z: cz + nz * d, w: 0.3 * (1.2 - Math.min(1, dens.urban)) });
    }
  }

  // pick, weighted, with some variety and room between them
  const want = Math.round(6 + Math.min(4, dens.urban * 3));
  const out: Gathering[] = [];
  const counts: Partial<Record<LifeKind, number>> = {};
  const weight = (c: Cand) => {
    const n = counts[c.kind] ?? 0;
    if (n >= CAP[c.kind]) return 0;
    const reg = REGION[c.kind];
    return c.w * BASE[c.kind] * gate[c.kind] * (reg ? reg[region] ?? reg._ : 1) * Math.pow(0.45, n);
  };
  // the first, close to where the skater starts
  if (near) for (const c of cands) c.near = Math.hypot(c.x - near.x, c.z - near.z);
  const pool = cands.filter((c) => weight(c) > 0);
  for (let tries = 0; tries < 160 && out.length < want && pool.length; tries++) {
    let i = 0;
    if (tries < 25 && near && out.length === 0) {
      // closest few, at random among them
      const close = pool.map((c, j) => [c.near!, j] as const).sort((a, b) => a[0] - b[0]).slice(0, 4);
      i = close[Math.floor(rnd() * close.length)][1];
      if (close[0][0] > 260) { tries = 25; continue; }
    } else {
      let tot = 0;
      const ws = pool.map((c) => { const w = weight(c); tot += w; return w; });
      if (tot <= 0) break;
      let r = rnd() * tot;
      for (; i < pool.length - 1; i++) { r -= ws[i]; if (r <= 0) break; }
    }
    const c = pool.splice(i, 1)[0];
    if (weight(c) <= 0) continue;
    if (out.some((g) => Math.hypot(g.x - c.x, g.z - c.z) < (g.kind === c.kind && c.kind === 'beach' ? 22 : 45))) continue;
    if (taken.some((g) => Math.hypot(g.x - c.x, g.z - c.z) < 40)) continue;
    const g = place(c);
    if (g) { out.push(g); counts[c.kind] = (counts[c.kind] ?? 0) + 1; }
  }
  return out;

  function place(c: Cand): Gathering | null {
    const r = c.kind === 'pickup' ? 6 : c.kind === 'yoga' ? 4.5 : c.kind === 'market' ? 3.6 : c.kind === 'beach' ? 3 : c.kind === 'yard' ? 3.2 : c.kind === 'cafe' ? 1.7 : c.kind === 'chess' ? 2.2 : 2.4;
    let x = c.x, z = c.z;
    if (c.kind === 'busstop') return queue(c);
    if (c.kind === 'fishing') return fishing(c);
    const test = c.kind === 'cafe' ? openK : c.kind === 'yard' ? (px: number, pz: number, rr: number) => open(px, pz, rr) && (!roads || roads.clearance(px, pz) > 3.5) : open;
    const spread = c.kind === 'cafe' ? 5 : c.kind === 'yard' ? 3 : 12;
    // (not on top of where the skater starts: a stall there stood in front of the first thing you see)
    const clear = () => test(x, z, r) && (!near || Math.hypot(x - near.x, z - near.z) > r + 6);
    let ok = clear();
    for (let k = 0; k < 12 && !ok; k++) { const a = rnd() * Math.PI * 2, d = 1.5 + rnd() * spread; x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d; ok = clear(); }
    if (!ok) return null;
    return layout(c, x, z, world.groundAt(x, z), r);
  }

  function queue(c: Cand): Gathering | null {
    const nr = roads?.nearest(c.x, c.z, true);
    if (!nr || nr.d > 8) return null;
    const ux = Math.cos(nr.ang), uz = Math.sin(nr.ang), nx = -uz * nr.side, nz = ux * nr.side;
    // a metre and a half back from the kerb, along the road
    const bx = c.x + nx * (1.5 - nr.d), bz = c.z + nz * (1.5 - nr.d);
    const g: Gathering = { kind: 'busstop', x: bx, z: bz, y: world.groundAt(bx, bz), r: 2, slots: [], life: true, props: [] };
    const n = 2 + Math.floor(rnd() * 5), dir = rnd() < 0.5 ? 1 : -1;
    const look = Math.atan2(-nx, -nz);
    for (let i = 0; i < n; i++) {
      const s = (1.4 + i * (0.85 + rnd() * 0.4)) * dir, x = bx + ux * s + nx * (rnd() - 0.5) * 0.4, z = bz + uz * s + nz * (rnd() - 0.5) * 0.4;
      if (!openGround(world, x, z) || (roads && roads.clearance(x, z, true) < 0.6)) break;
      // facing the road, or up the queue toward where the bus comes from
      const yaw = rnd() < 0.4 ? Math.atan2(-ux * dir, -uz * dir) + (rnd() - 0.5) * 0.5 : look + (rnd() - 0.5) * 1.2;
      g.slots.push({ role: 'queuer', x, z, y: world.groundAt(x, z), yaw, v: i });
    }
    return g.slots.length >= 2 ? g : null;
  }

  function fishing(c: Cand): Gathering | null {
    const g: Gathering = { kind: 'fishing', x: c.x, z: c.z, y: world.groundAt(c.x, c.z), r: 2, slots: [], life: true, props: [] };
    const yaw = c.yaw!, ax = Math.cos(yaw), az = -Math.sin(yaw); // along the edge
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const s = (i - (n - 1) / 2) * (2.6 + rnd() * 1.5), x = c.x + ax * s, z = c.z + az * s;
      if (!openGround(world, x, z) || !isNaN(world.waterAt(x, z))) continue;
      const y = world.groundAt(x, z), v = rnd() < 0.4 ? 1 : 0;
      g.slots.push({ role: 'angler', x, z, y, yaw: yaw + (rnd() - 0.5) * 0.4, v });
      const bk = { x: x - Math.sin(yaw) * 0.5 + ax * 0.6, z: z - Math.cos(yaw) * 0.5 + az * 0.6 };
      g.props!.push({ kind: 'bucket', x: bk.x, z: bk.z, y: world.groundAt(bk.x, bk.z), yaw: rnd() * 6.28, c: pick(TOYS) });
      if (v) g.props!.push({ kind: 'stool', x: x - Math.sin(yaw) * 0.12, z: z - Math.cos(yaw) * 0.12, y, yaw, c: pick(STOOLS) });
    }
    return g.slots.length ? g : null;
  }

  function pick<T>(a: T[]) { return a[Math.floor(rnd() * a.length)]; }

  function layout(c: Cand, x: number, z: number, y: number, r: number): Gathering {
    const g: Gathering = { kind: c.kind, x, z, y, r, slots: [], life: true, props: [] };
    const P = g.props!;
    const ang = c.yaw ?? rnd() * Math.PI * 2;
    const fx = Math.sin(ang), fz = Math.cos(ang), rx = Math.cos(ang), rz = -Math.sin(ang);
    const at = (u: number, v: number) => ({ x: x + rx * u + fx * v, z: z + rz * u + fz * v });
    const yAt = (px: number, pz: number) => world.groundAt(px, pz, y + 0.5);
    const prop = (kind: PropKind, px: number, pz: number, yaw: number, col: number) => P.push({ kind, x: px, z: pz, y: yAt(px, pz), yaw, c: col });
    const slot = (role: Role, px: number, pz: number, yaw: number, v = 0, look?: Look) => g.slots.push({ role, x: px, z: pz, y: yAt(px, pz), yaw, v, look });
    const toward = (px: number, pz: number, tx: number, tz: number) => Math.atan2(tx - px, tz - pz);
    switch (c.kind) {
      case 'picnic': {
        // one or two blankets, people round the edge, a basket in the middle
        const nb = rnd() < 0.35 ? 2 : 1;
        for (let b = 0; b < nb; b++) {
          const o = at(b * 2.6 - (nb - 1) * 1.3, (rnd() - 0.5) * 0.8), by = ang + (rnd() - 0.5) * 0.6;
          prop('blanket', o.x, o.z, by, pick(BLANKETS));
          prop('basket', o.x + (rnd() - 0.5) * 0.4, o.z + (rnd() - 0.5) * 0.4, rnd() * 6.28, 0xffffff);
          const n = 2 + Math.floor(rnd() * 3);
          for (let i = 0; i < n; i++) {
            const a = by + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.4, d = 0.75 + rnd() * 0.15;
            const px = o.x + Math.sin(a) * d, pz = o.z + Math.cos(a) * d;
            slot('sitter', px, pz, toward(px, pz, o.x, o.z), Math.floor(rnd() * 5));
          }
        }
        if (rnd() < 0.4) { const o = at(2.4, 1.5); prop('toy', o.x, o.z, 0, pick(TOYS)); }
        break;
      }
      case 'beach': {
        // towels in a loose row facing the sea (or the sun), a parasol or two, a cool box
        const n = 2 + Math.floor(rnd() * 3);
        for (let i = 0; i < n; i++) {
          const o = at((i - (n - 1) / 2) * 1.5 + (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 1.4), ty = ang + (rnd() - 0.5) * 0.3;
          prop('towel', o.x, o.z, ty, pick(TOWELS));
          // lying back, lying on the front, sitting up, or hugging the knees
          const v = Math.floor(rnd() * 4);
          slot('lounger', o.x + Math.sin(ty) * (v < 2 ? 0.25 : -0.55), o.z + Math.cos(ty) * (v < 2 ? 0.25 : -0.55), ty, v, 'swim');
          if (rnd() < 0.45) { const q = { x: o.x - Math.sin(ty) * 1.0 + Math.cos(ty) * 0.6, z: o.z - Math.cos(ty) * 1.0 - Math.sin(ty) * 0.6 }; prop('parasol', q.x, q.z, rnd() * 6.28, pick(PARASOLS)); }
        }
        if (rnd() < 0.6) { const o = at(-(n / 2) * 1.5 - 0.6, -0.8); prop('cooler', o.x, o.z, rnd() * 6.28, pick(TOWELS)); }
        // a couple standing about, a kid with a bucket
        for (let i = 0; i < Math.floor(rnd() * 3); i++) { const o = at((rnd() - 0.5) * 5, 2 + rnd() * 1.5); slot('swimmer', o.x, o.z, rnd() * 6.28, Math.floor(rnd() * 3), 'swim'); }
        if (rnd() < 0.4) { const o = at((rnd() - 0.5) * 3, 2.6); slot('kid', o.x, o.z, rnd() * 6.28, 2, 'swim'); prop('bucket', o.x + 0.35, o.z + 0.2, 0, pick(TOYS)); }
        break;
      }
      case 'yard': {
        const n = 2 + Math.floor(rnd() * 3);
        for (let i = 0; i < n; i++) {
          const a = rnd() * 6.28, d = rnd() * 1.6, px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
          // tag round the yard, jumping about, or crouched over something on the grass
          slot('kid', px, pz, rnd() * 6.28, i < 2 ? 0 : Math.floor(rnd() * 3), 'kid');
        }
        prop('toy', x + (rnd() - 0.5) * 3, z + (rnd() - 0.5) * 3, 0, pick(TOYS));
        if (rnd() < 0.4) { const o = at(-2.8, -2.4); slot('parent', o.x, o.z, toward(o.x, o.z, x, z), Math.floor(rnd() * 2)); }
        break;
      }
      case 'pickup': {
        g.ball = c.sport === 'basket' ? 'basket' : 'soccer';
        const n = g.ball === 'basket' ? 4 + Math.floor(rnd() * 3) : 6 + Math.floor(rnd() * 4);
        const L = g.ball === 'basket' ? 3.2 : 5, Wd = g.ball === 'basket' ? 2.4 : 3.6;
        for (let i = 0; i < n; i++) {
          const o = at((rnd() - 0.5) * 2 * Wd, (rnd() - 0.5) * 2 * L);
          slot('baller', o.x, o.z, rnd() * 6.28, i % 2, 'sport');
        }
        // someone sitting it out on the side
        if (rnd() < 0.5) { const o = at(Wd + 2.2, (rnd() - 0.5) * L); slot('sitter', o.x, o.z, toward(o.x, o.z, x, z), 3); }
        break;
      }
      case 'cafe': {
        const nt = 1 + Math.floor(rnd() * 2);
        for (let t = 0; t < nt; t++) {
          const o = at((t - (nt - 1) / 2) * 1.9, 0);
          prop('table', o.x, o.z, rnd() * 6.28, 0xffffff);
          const nc = 2 + (rnd() < 0.3 ? 1 : 0), sc = pick(STOOLS), a0 = rnd() * 6.28;
          for (let i = 0; i < nc; i++) {
            const a = a0 + (i / nc) * Math.PI * 2, px = o.x + Math.sin(a) * 0.62, pz = o.z + Math.cos(a) * 0.62;
            prop('stool', px, pz, a, sc);
            if (rnd() < 0.85) slot('diner', px, pz, toward(px, pz, o.x, o.z), Math.floor(rnd() * 3));
          }
        }
        break;
      }
      case 'yoga': {
        // a teacher out front, the class in rows on their mats
        const cols = 2 + Math.floor(rnd() * 2), rows = 2 + Math.floor(rnd() * 2);
        const T = at(0, 2.6);
        prop('mat', T.x, T.z, ang + Math.PI, pick(MATS));
        slot('yogi', T.x, T.z, ang + Math.PI, 1, 'sport');
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
          if (rnd() < 0.15) continue;
          const o = at((i - (cols - 1) / 2) * 1.5, -j * 2.2);
          prop('mat', o.x, o.z, ang, pick(MATS));
          slot('yogi', o.x, o.z, ang, 0, 'sport');
        }
        break;
      }
      case 'chess': {
        prop('chess', x, z, ang, 0xffffff);
        for (const s of [1, -1]) {
          const px = x + fx * 0.65 * s, pz = z + fz * 0.65 * s;
          prop('stool', px, pz, ang, pick(STOOLS));
          slot('player', px, pz, ang + (s > 0 ? Math.PI : 0), s > 0 ? 0 : 1);
        }
        const k = 1 + Math.floor(rnd() * 3);
        for (let i = 0; i < k; i++) {
          const a = ang + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1) + (rnd() - 0.5) * 0.9, d = 1.0 + rnd() * 0.4;
          const px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
          slot('kibitz', px, pz, toward(px, pz, x, z), Math.floor(rnd() * 2));
        }
        break;
      }
      case 'market': {
        const ns = 2 + Math.floor(rnd() * 2);
        for (let i = 0; i < ns; i++) {
          const o = at((i - (ns - 1) / 2) * 2.3, 0);
          prop('stall', o.x, o.z, ang, pick(AWNINGS));
          const b = at((i - (ns - 1) / 2) * 2.3, -0.85);
          slot('vendor', b.x, b.z, ang, Math.floor(rnd() * 2), 'apron');
        }
        const nb = 3 + Math.floor(rnd() * 4);
        for (let i = 0; i < nb; i++) {
          const o = at((rnd() - 0.5) * ns * 2.3, 1.3 + rnd() * 0.5);
          slot('browser', o.x, o.z, ang + Math.PI, Math.floor(rnd() * 2));
        }
        break;
      }
    }
    return g;
  }
}
