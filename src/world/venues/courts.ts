import * as THREE from 'three';
import type { Venue } from '../../geo/venues';
import { bounds, minRect, pointInRing, ringArea, type Pts } from '../../geo/geom';
import { clamp, mulberry32 } from '../../core/math';
import { boxy } from '../../geo/venues';
import { CREAM, INKY, PAL, STEEL, TAU, WOOD, areaOf, bleachers, count, floodlight, stands, Frame, type Ctx, type Spot } from './kit';

// Courts and pitches: hoops, nets, goals and the lines on the ground for whatever's played there.
// One outline often holds a row of courts, so it's filled with as many as fit at their real size.
// Nets, goals and hoops all grind.

type Game = 'paddle' | 'wall' | 'climb' | 'tennis' | 'basket' | 'soccer' | 'five' | 'volley' | 'beach' | 'badminton' | 'baseball' | 'cricket' | 'gridiron' | 'rugby' | 'hockey' | 'table' | 'boules' | 'multi' | 'plain';
/** a court with the run-off it needs: length, width */
const SIZE: Partial<Record<Game, [court: [number, number], room: [number, number], least: number]>> = {
  tennis: [[23.8, 11], [33, 15.5], 0.62], paddle: [[13.4, 6.1], [14.6, 6.7], 0.7], basket: [[28, 15], [30, 17], 0.6], volley: [[18, 9], [22, 13], 0.7], beach: [[16, 8], [20, 12], 0.7], badminton: [[13.4, 6.1], [15.5, 8], 0.75], five: [[36, 18], [39, 21], 0.5], multi: [[34, 18], [37, 20], 0.45],
};
const RUBBER = [['#3f8fd0', '#2f6fb4'], ['#d8674e', '#4a9a78'], ['#5a78d8', '#e08a4a'], ['#2f9a8e', '#247a84'], ['#a05ac8', '#6a48b0'], ['#e07a9a', '#5a8ae0']];
const WHITE = 'rgba(255,255,255,0.92)';

export function gameOf(v: Venue): Game {
  const s = v.sport ?? '', A = areaOf(v), sand = /sand/.test(v.surface ?? '');
  if (/beach_?volley/.test(s) || (s === 'volleyball' && sand)) return 'beach';
  if (/^(tennis|paddle_tennis|padel|pickleball|paddle)$/.test(s)) return A < 230 ? 'paddle' : 'tennis';
  if (/^(american_handball|squash|racquet|racquetball|fives|pelota|wallball|basque_pelota)$/.test(s)) return 'wall';
  if (/^(climbing|bouldering)$/.test(s)) return 'climb';
  if (/^(basketball|streetball|netball)$/.test(s)) return 'basket';
  if (/^(soccer|football|gaelic_games|soccer_five)$/.test(s)) return A < 1500 ? 'five' : 'soccer';
  if (/^(futsal|handball|five-a-side|roller_hockey|floorball)$/.test(s)) return 'five';
  if (s === 'volleyball' || s === 'sepak_takraw' || s === 'footvolley') return 'volley';
  if (s === 'badminton') return 'badminton';
  if (/^(baseball|softball)$/.test(s)) return 'baseball';
  if (/^(cricket|cricket_nets)$/.test(s)) return 'cricket';
  if (s === 'american_football' || s === 'canadian_football') return 'gridiron';
  if (/^rugby/.test(s)) return 'rugby';
  if (/^(field_hockey|hockey|lacrosse)$/.test(s)) return 'hockey';
  if (s === 'table_tennis') return 'table';
  if (/^(boules|petanque|bocce|bowls|shuffleboard)$/.test(s)) return 'boules';
  if (s === 'multi' || s === 'team_handball') return A < 2600 ? 'multi' : 'soccer';
  if (s) return 'plain';
  return A > 90 && A < 900 ? 'basket' : A >= 900 && A < 2200 ? 'multi' : A >= 2200 && A < 14000 ? 'soccer' : 'plain';
}

export function court(c: Ctx, v: Venue, seed: number) {
  const rnd = mulberry32(seed), A = areaOf(v), box = minRect(v.outer), game = gameOf(v);
  // (a stadium's own field is looked after by the stadium)
  if (A < 20 || c.md.areas.some((a) => a.kind === 'pitch' && a.stadium && pointInRing(box.cx, box.cz, a.outer)) || c.world.insideBuilding(box.cx, c.world.terrainAt(box.cx, box.cz), box.cz)) return;
  const [ground, inner] = RUBBER[Math.floor(rnd() * RUBBER.length)], tint = Math.floor(rnd() * 8);
  const F = new Frame(c, box.cx, box.cz, box.ang, c.world.terrainAt(box.cx, box.cz));
  /** a frame there if the ground will have it */
  const on = (f: Frame, u: number, w: number, hu: number, hv: number, turn = 0, o: Parameters<typeof stands>[3] = {}): Frame | null => {
    const q = f.p(u, 0, w), s: Spot = { x: q.x, z: q.z, ang: f.ang + turn, hu, hv }, base = stands(c, null, s, { road: 0.3, gap: 0.2, slope: 1.2, ...o });
    return base === null ? null : Frame.at(c, { ...s, base });
  };
  const lines = (f: Frame, w = 0.09) => ({
    rect: (u0: number, u1: number, v0: number, v1: number) => f.line(f.rect(u0, u1, v0, v1), w, WHITE, true, v.outer),
    seg: (...p: number[]) => f.line(f.ring(p), w, WHITE, false, v.outer),
    arc: (u: number, q: number, r: number, a0 = 0, a1 = TAU) => f.line(f.disc(u, q, r, 28, a0, a1), w, WHITE, a1 - a0 >= TAU - 1e-6, v.outer),
  });

  const size = SIZE[game];
  if (size) {
    // as many as fit, whichever way round fits more; one on its own is squeezed to suit
    const [[L, W], [RL, RW], least] = size, along = [Math.floor((box.hl * 2 + 4) / RL), Math.floor((box.hw * 2 + 2.5) / RW)], across = [Math.floor((box.hl * 2 + 2.5) / RW), Math.floor((box.hw * 2 + 4) / RL)];
    const turned = across[0] * across[1] > along[0] * along[1], [nu, nv] = (turned ? across : along).map((n) => Math.max(1, Math.min(n, 12))), cu = (box.hl * 2) / nu, cv = (box.hw * 2) / nv;
    const k = Math.min(1.08, (turned ? cv : cu) / RL * 1.06, (turned ? cu : cv) / RW * 1.06);
    if (boxy(v.outer) < 0.5) { if (game !== 'beach') F.fill(v.outer, ground); return; }
    // too small for the whole of one: half a court, one hoop
    const half = game === 'basket' && k < 0.75;
    if (!half && k < least) { F.fill(v.outer, ground); return; }
    F.fill(v.outer, game === 'beach' ? '#f4dc9c' : /clay/.test(v.surface ?? '') && game === 'tennis' ? '#d8754e' : /grass/.test(v.surface ?? '') ? '#6fcf62' : ground);
    F.line(v.outer, 0.2, 'rgba(255,255,255,0.7)', true);
    let n = 0;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const f = F.sub((i + 0.5) * cu - box.hl, (j + 0.5) * cv - box.hw, turned ? Math.PI / 2 : 0), corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => { const q = f.p((a * L * k * 0.42), 0, (b * W * k * 0.42)); return half || pointInRing(q.x, q.z, v.outer); });
      if (!corner) continue;
      const hl = (L * k) / 2, hw = (W * k) / 2;
      if (half) { if (halfCourt(f, turned ? cv / 2 : cu / 2, turned ? cu / 2 : cv / 2)) { n++; f.keep((turned ? cv : cu) / 2, (turned ? cu : cv) / 2, 'court', 'games'); } continue; }
      if (lay(game, f, hl, hw, tint + i + j)) { n++; f.keep(hl, hw, 'court', 'games'); }
    }
    if (!n) return;
    count(c, game === 'tennis' ? 'tennis courts' : game === 'basket' ? 'basketball courts' : 'sports courts', n);
    // mesh behind the baselines of courts out in the open (the sides are left clear to skate through)
    if ((game === 'tennis' || game === 'multi' || game === 'five') && k > 0.7) for (const s of [-1, 1]) {
      const u = turned ? 0 : s * (box.hl - 0.15), w = turned ? s * (box.hw - 0.15) : 0, len = turned ? box.hl : box.hw, q = on(F, u, w, turned ? len * 0.94 : 0.12, turned ? 0.12 : len * 0.94, 0, { gap: 0, slope: 3 });
      if (q) { const g = len * 0.94; for (const e of [-1, 1]) { const a = e * 1.1, b = e * g; if (turned) q.fence(a, 0, b, 0, 3, 0x3f7a6a); else q.fence(0, a, 0, b, 3, 0x3f7a6a); } }
    }
    if (A > 420) lamps(A > 1300 ? 4 : 2, 8);
    return;
  }

  if (game === 'soccer' || game === 'rugby' || game === 'gridiron' || game === 'hockey') {
    if (boxy(v.outer) < 0.72 || box.hw < 12) return;
    // mown in stripes
    const hl = Math.min(box.hl - 1.5, 57), hw = Math.min(box.hw - 1.5, hl * 0.75, 37), L = lines(F, 0.13), n = Math.max(6, Math.round(hl / 5) * 2);
    for (let i = 0; i < n; i += 2) F.fill(F.rect(-hl + (2 * hl * i) / n, -hl + (2 * hl * (i + 1)) / n, -hw, hw), 'rgba(255,255,255,0.13)', v.outer);
    L.rect(-hl, hl, -hw, hw); L.seg(0, -hw, 0, hw);
    const big = hl > 38;
    if (game === 'soccer') {
      const s = hl / 52; L.arc(0, 0, 9.15 * s); for (const e of [-1, 1]) { L.rect(Math.min(e * hl, e * (hl - 16.5 * s)), Math.max(e * hl, e * (hl - 16.5 * s)), -20 * s, 20 * s); L.rect(Math.min(e * hl, e * (hl - 5.5 * s)), Math.max(e * hl, e * (hl - 5.5 * s)), -9.2 * s, 9.2 * s); }
      for (const e of [-1, 1]) { const q = on(F, e * (hl + 0.9), 0, 1, big ? 3.9 : 2.7, e > 0 ? 0 : Math.PI); if (q) goal(q, big ? 3.66 : 2.5, big ? 2.44 : 2, 1.7); }
      for (const a of [-1, 1]) for (const b of [-1, 1]) { const q = on(F, a * hl, b * hw, 0.2, 0.2); if (q) { q.bar(c.D, [0, 0, 0], [0, 1.5, 0], 0.03, CREAM, 4); const p = [q.p(0, 1.5, 0), q.p(0.45, 1.33, 0), q.p(0, 1.16, 0)]; c.D.tri(p[0], p[1], p[2], PAL[tint]); c.D.tri(p[2], p[1], p[0], PAL[tint]); } }
    } else if (game === 'hockey') { for (const e of [-1, 1]) { L.arc(e * hl, 0, 14, e > 0 ? Math.PI / 2 : -Math.PI / 2, e > 0 ? Math.PI * 1.5 : Math.PI / 2); const q = on(F, e * (hl + 0.7), 0, 0.8, 2.1, e > 0 ? 0 : Math.PI); if (q) goal(q, 1.83, 2.1, 1.2); }
    } else {
      const step = game === 'gridiron' ? hl / 6 : hl / 2.5; for (let u = -hl + step; u < hl - 1; u += step) L.seg(u, -hw, u, hw);
      // tall posts with a bar across, on one foot or two
      for (const e of [-1, 1]) { const q = on(F, e * (hl + (game === 'gridiron' ? 1 : 0)), 0, 0.5, 3.1, e > 0 ? 0 : Math.PI); if (!q) continue; const H = 3.05, y = game === 'gridiron'; for (const s of [-2.8, 2.8]) { q.bar(c.P, [0, y ? H : -0.4, s], [0, 9, s], 0.08, y ? 0xffd23a : CREAM, 6); if (!y) q.solid(0, s, 0.12, 0.12, H, 'goal post'); } if (y) { q.bar(c.P, [0.9, -0.4, 0], [0.9, 2, 0], 0.13, 0xffd23a, 6); q.bar(c.P, [0.9, 2, 0], [0, H, 0], 0.11, 0xffd23a, 6); q.solid(0.9, 0, 0.16, 0.16, 2, 'goal post'); } q.bar(c.P, [0, H, -2.8], [0, H, 2.8], 0.08, y ? 0xffd23a : CREAM, 6); q.rail([0, H + 0.08, -2.8], [0, H + 0.08, 2.8], 'crossbar'); }
    }
    count(c, 'sports fields');
    if (A > 2500) { seats(hl, hw); lamps(4, big ? 13 : 9); }
    // somewhere for the substitutes
    for (const s of [-1, 1]) { const q = on(F, s * Math.min(12, hl * 0.4), hw + 1.6, 2.2, 0.7, Math.PI); if (q) shelterBench(q, PAL[(tint + (s > 0 ? 2 : 5)) % 8]); }
    return;
  }

  if (game === 'baseball') {
    // home is at the corner the outline's drawn round: where two long sides meet at about a right angle
    const r = v.outer, m = r.length / 2, way = ringArea(r) > 0 ? 1 : -1; let best = 0, at: [number, number, number] | null = null;
    for (let i = 0; i < m; i++) {
      const p = [r[((i + m - 1) % m) * 2], r[((i + m - 1) % m) * 2 + 1]], q = [r[i * 2], r[i * 2 + 1]], s = [r[((i + 1) % m) * 2], r[((i + 1) % m) * 2 + 1]], a = [p[0] - q[0], p[1] - q[1]], b = [s[0] - q[0], s[1] - q[1]], la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]);
      const cos = (a[0] * b[0] + a[1] * b[1]) / (la * lb || 1), turn = (a[1] * b[0] - a[0] * b[1]) * way;
      if (cos < -0.35 || cos > 0.5 || turn < 0) continue;
      const sc = Math.min(la, lb, 60) * (1 - Math.abs(cos)); if (sc > best) { best = sc; at = [q[0], q[1], Math.atan2(a[1] / la + b[1] / lb, a[0] / la + b[0] / lb)]; }
    }
    if (!at || best < 12) return;
    const span = Math.sqrt(A), B = clamp(span * 0.27, 14, 27), back = B * 0.36, f = new Frame(c, at[0] + Math.cos(at[2]) * back, at[1] + Math.sin(at[2]) * back, at[2], c.world.terrainAt(at[0], at[1])), d = B * Math.SQRT1_2, L = lines(f, 0.12);
    // the dirt: a rounded wedge with a lawn in it, and the bases
    f.fill(f.disc(d * 0.98, 0, B * 0.98, 30), '#cf9a62', v.outer); f.fill(f.disc(0, 0, B * 0.24), '#cf9a62', v.outer); f.fill(f.ring([B * 0.2, 0, d, d * 0.82, 2 * d - B * 0.2, 0, d, -d * 0.82]), '#6cc85e', v.outer); f.fill(f.disc(d, 0, 1.6), '#cf9a62', v.outer);
    L.seg(0, 0, B * 2.6, B * 2.6); L.seg(0, 0, B * 2.6, -B * 2.6);
    for (const [u, w] of [[0, 0], [d, d], [2 * d, 0], [d, -d]]) f.fill(f.rect(u - 0.35, u + 0.35, w - 0.35, w + 0.35), '#fffdf6');
    // the backstop, and a bench down each side
    for (const s of [-1, 0, 1]) { const q = on(f, -back * 0.62 + Math.abs(s) * 1.7, s * 4.6, 0.12, 2.3, -s * 0.72, { gap: 0 }); if (q) q.fence(0, -2.3, 0, 2.3, 4.2, 0x3f7a6a); }
    for (const s of [-1, 1]) { const q = on(f, d * 0.55, s * (d * 0.55 + 4.2), 2.2, 0.7, s > 0 ? -Math.PI * 0.75 : -Math.PI * 0.25); if (q) shelterBench(q, PAL[(tint + s + 8) % 8]); }
    count(c, 'ball fields'); lamps(4, 12);
    return;
  }

  if (game === 'cricket') {
    const net = box.hw < 6 || A < 500, L = lines(F, 0.1);
    if (net) F.fill(v.outer, '#5a9a6a'); else F.fill(F.rect(-11.5, 11.5, -1.7, 1.7), '#d8c48a', v.outer);
    for (const e of [-1, 1]) { const u = e * Math.min(10, box.hl * 0.8); L.seg(u, -1.35, u, 1.35); L.seg(u - e * 1.2, -1.8, u - e * 1.2, 1.8); const q = on(F, u, 0, 0.25, 0.25); if (q) { for (const w of [-0.11, 0, 0.11]) q.bar(c.D, [0, -0.1, w], [0, 0.72, w], 0.022, WOOD, 4); q.solid(0, 0, 0.06, 0.14, 0.72, 'stumps'); } }
    if (net) for (const s of [-1, 1]) { const q = on(F, 0, s * (box.hw - 0.2), box.hl * 0.85, 0.12, 0, { gap: 0 }); if (q) q.fence(-box.hl * 0.85, 0, box.hl * 0.85, 0, 3, 0x3f7a6a); }
    count(c, net ? 'cricket nets' : 'cricket pitches');
    return;
  }

  if (game === 'table') {
    F.fill(v.outer, ground);
    const n = clamp(Math.floor(A / 32), 1, 6), nu = Math.max(1, Math.round(Math.sqrt(n * box.hl / Math.max(1, box.hw)))), nv = Math.max(1, Math.ceil(n / nu));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = on(F, ((i + 0.5) / nu - 0.5) * box.hl * 2, ((j + 0.5) / nv - 0.5) * box.hw * 2, 1.6, 1); if (!q) continue; q.box(c.P, 0, 0.72, 0, 2.74, 0.09, 1.52, 0x2f7ab8); q.box(c.D, 0, 0.771, 0, 2.7, 0.01, 0.05, CREAM); q.box(c.P, 0, 0.84, 0, 0.03, 0.16, 1.6, STEEL); for (const s of [-0.85, 0.85]) q.box(c.P, s, 0.3, 0, 0.16, 0.8, 1, 0xc2bace); q.solid(0, 0, 1.37, 0.76, 0.77, 'table tennis table'); for (const s of [-1, 1]) q.rail([-1.37, 0.8, s * 0.76], [1.37, 0.8, s * 0.76], 'table edge', 'coping'); count(c, 'ping-pong tables'); }
    return;
  }

  if (game === 'wall') {
    // one tall wall to hit against, and a court marked out in front of it
    const n = clamp(Math.round((box.hw * 2) / 7), 1, 8), L = lines(F), u = -box.hl + 0.3; F.fill(v.outer, ground);
    const q = on(F, u, 0, 0.2, box.hw * 0.96, 0, { gap: 0 }); if (!q) return;
    const hw = box.hw * 0.96, H = 4.6; q.box(c.P, 0, H / 2 - 0.3, 0, 0.3, H + 0.6, hw * 2, 0xd8d0e4); q.box(c.D, 0, H + 0.04, 0, 0.42, 0.1, hw * 2 + 0.1, PAL[tint]); q.solid(0, 0, 0.15, hw, H, 'handball wall'); q.rail([0, H + 0.1, -hw], [0, H + 0.1, hw], 'handball wall', 'coping');
    for (let i = 0; i < n; i++) { const w0 = -hw + (2 * hw * i) / n + 0.25, w1 = -hw + (2 * hw * (i + 1)) / n - 0.25, d = Math.min(box.hl * 2 - 0.6, 10.4); for (const s of [-1, 1]) q.box(c.D, s * 0.156, 1.6, (w0 + w1) / 2, 0.012, 2.8, w1 - w0, PAL[(tint + i * 3 + (s > 0 ? 0 : 1)) % 8]); L.rect(u + 0.2, u + d, w0, w1); L.seg(u + d * 0.47, w0, u + d * 0.47, w1); }
    count(c, 'handball walls');
    return;
  }

  if (game === 'climb') {
    // boulders with holds bolted all over them
    F.fill(v.outer, '#e0c49a');
    for (let i = 0, n = clamp(Math.round(A / 90), 1, 7); i < n; i++) {
      const u = (rnd() - 0.5) * box.hl * 1.4, w = (rnd() - 0.5) * box.hw * 1.3, r = 1.6 + rnd() * 1.6, H = r * (1.1 + rnd() * 0.5), q = on(F, u, w, r, r, rnd() * 3, { gap: 1.2 }); if (!q || !pointInRing(q.x, q.z, v.outer)) continue;
      const g = new THREE.IcosahedronGeometry(1, 1), P = g.attributes.position, hex = [0xb8a8c8, 0xd0b8a0, 0xa8b4c4][i % 3], m = new THREE.Matrix4().makeRotationY(-q.ang).setPosition(q.p(0, 0, 0)), hs = new Map<string, number>();
      for (let k = 0; k < P.count; k++) { const key = [P.getX(k), P.getY(k), P.getZ(k)].map((x) => x.toFixed(2)).join(); let j = hs.get(key); if (j === undefined) hs.set(key, (j = 0.86 + rnd() * 0.24)); const y = Math.max(-0.12, P.getY(k)); P.setXYZ(k, P.getX(k) * r * j * (1 - y * 0.15), y * H * j, P.getZ(k) * r * j * (1 - y * 0.15)); }
      c.P.geo(g, hex, m);
      for (let k = 0; k < P.count; k += 3) { const a = new THREE.Vector3().fromBufferAttribute(P, k).add(new THREE.Vector3().fromBufferAttribute(P, k + 1)).add(new THREE.Vector3().fromBufferAttribute(P, k + 2)).multiplyScalar(1 / 3); if (a.y < 0.3 || a.y > H * 0.85) continue; c.D.geo(new THREE.IcosahedronGeometry(0.1 + rnd() * 0.08, 0), PAL[(tint + i * 2 + (k % 2)) % 8], new THREE.Matrix4().setPosition(a.applyMatrix4(m))); }
      q.surf(-r, r, -r, r, (x, z) => { const d = Math.hypot(x, z) / r; return d > 1 ? 0 : H * 0.95 * Math.sqrt(1 - d * d); }, 'boulder'); count(c, 'climbing boulders');
    }
    return;
  }

  if (game === 'boules') {
    F.fill(v.outer, '#e8d3a4');
    const n = clamp(Math.floor((box.hw * 2) / 3.6), 1, 8);
    for (let i = 0; i <= n; i++) { const w = ((i / n) - 0.5) * (box.hw * 2 - 0.5), q = on(F, 0, w, box.hl * 0.94, 0.12, 0, { gap: 0, slope: 2 }); if (!q) continue; const h = box.hl * 0.94; q.box(c.P, 0, 0.06, 0, h * 2, 0.32, 0.18, WOOD); q.solid(0, 0, h, 0.1, 0.22, 'boules board'); q.rail([-h, 0.26, 0], [h, 0.26, 0], 'boules board', 'coping'); }
    for (let i = 0; i < 7; i++) { const q = F.p((rnd() - 0.5) * box.hl, 0, (rnd() - 0.5) * box.hw); c.D.geo(new THREE.IcosahedronGeometry(i ? 0.055 : 0.03, 1), i ? 0xb8b4c8 : 0xff5a3a, new THREE.Matrix4().setPosition(q.x, c.world.terrainAt(q.x, q.z) + 0.05, q.z)); }
    count(c, 'boules courts');
  }

  // ----------------------------------------------------------------------------------------------
  function lay(g: Game, f: Frame, hl: number, hw: number, k: number): boolean {
    const L = lines(f), s = hl / (SIZE[g]![0][0] / 2);
    if (g === 'tennis' || g === 'paddle') {
      const clay = /clay|grass/.test(v.surface ?? '');
      const q = on(f, 0, 0, 0.35, hw + 0.95); if (!q) return false;
      if (!clay) f.fill(f.rect(-hl, hl, -hw, hw), inner, v.outer);
      L.rect(-hl, hl, -hw, hw); L.seg(-hl, -hw * 0.75, hl, -hw * 0.75); L.seg(-hl, hw * 0.75, hl, hw * 0.75); for (const e of [-1, 1]) L.seg(e * hl * 0.54, -hw * 0.75, e * hl * 0.54, hw * 0.75); L.seg(-hl * 0.54, 0, hl * 0.54, 0);
      net(q, hw + (g === 'paddle' ? 0.35 : 0.9), 0.1, 0.98, 0x3a7a5a);
      return true;
    }
    if (g === 'volley' || g === 'beach' || g === 'badminton') {
      const q = on(f, 0, 0, 0.35, hw + 0.8); if (!q) return false;
      if (g !== 'beach') f.fill(f.rect(-hl, hl, -hw, hw), inner, v.outer);
      L.rect(-hl, hl, -hw, hw); if (g === 'volley') { L.seg(-3, -hw, -3, hw); L.seg(3, -hw, 3, hw); } if (g === 'badminton') { L.seg(-2, -hw, -2, hw); L.seg(2, -hw, 2, hw); L.seg(-hl, 0, -2, 0); L.seg(2, 0, hl, 0); }
      net(q, hw + 0.7, g === 'badminton' ? 0.76 : 1.45, g === 'badminton' ? 1.55 : 2.42, PAL[k % 8]);
      return true;
    }
    // a hard court with hoops, small goals, or both
    f.fill(f.rect(-hl, hl, -hw, hw), inner, v.outer); L.rect(-hl, hl, -hw, hw); L.seg(0, -hw, 0, hw); L.arc(0, 0, 1.8 * s);
    let n = 0;
    for (const e of [-1, 1]) {
      if (g !== 'five') { key(f, L, e, hl, s); const q = on(f, e * (hl + 0.55), 0, 0.5, g === 'multi' ? 2.1 : 1, e > 0 ? 0 : Math.PI); if (q) { hoop(q, PAL[(k + (e > 0 ? 0 : 3)) % 8]); if (g === 'multi') goal(q, 1.6, 2, 0.8); n++; } }
      else { L.arc(e * hl, 0, 5 * s, e > 0 ? Math.PI / 2 : -Math.PI / 2, e > 0 ? Math.PI * 1.5 : Math.PI / 2); const q = on(f, e * (hl + 0.6), 0, 0.7, 1.7, e > 0 ? 0 : Math.PI); if (q) { goal(q, 1.5, 2, 1.1); n++; } }
    }
    return n > 0;
  }
  function key(f: Frame, L: ReturnType<typeof lines>, e: number, hl: number, s: number) {
    const u = e * hl, p = e * (hl - 5.8 * s); f.fill(f.rect(Math.min(u, p), Math.max(u, p), -2.45 * s, 2.45 * s), ground, v.outer); L.rect(Math.min(u, p), Math.max(u, p), -2.45 * s, 2.45 * s); L.arc(p, 0, 1.8 * s, e > 0 ? Math.PI / 2 : -Math.PI / 2, e > 0 ? Math.PI * 1.5 : Math.PI / 2); L.arc(e * (hl - 1.5 * s), 0, 6.7 * s, e > 0 ? Math.PI / 2 : -Math.PI / 2, e > 0 ? Math.PI * 1.5 : Math.PI / 2);
  }
  function halfCourt(f: Frame, hl: number, hw: number): boolean {
    const q = on(f, hl - 1, 0, 0.5, 1) ?? on(f, -(hl - 1), 0, 0.5, 1, Math.PI); if (!q) return false;
    const e = q.x * f.c + q.z * f.s > f.x * f.c + f.z * f.s ? 1 : -1, s = Math.min(1, (hl * 2 - 2) / 9, (hw * 2) / 13); key(f, lines(f), e, hl - 1.4, s); hoop(q, PAL[tint]);
    return true;
  }
  /** a net along v, on two posts, with a tape along the top */
  function net(f: Frame, hw: number, h0: number, h1: number, hex: number) {
    for (const s of [-hw, hw]) { f.bar(c.P, [0, -0.3, s], [0, h1 + 0.06, s], 0.05, hex, 6); f.solid(0, s, 0.08, 0.08, h1, 'net post'); }
    c.W.quad(f.p(0, h0, -hw), f.p(0, h0, hw), f.p(0, h1, hw), f.p(0, h1, -hw), 0.7);
    f.box(c.P, 0, h1 - 0.03, 0, 0.035, 0.09, hw * 2, CREAM); f.rail([0, h1 + 0.04, -hw], [0, h1 + 0.04, hw], 'net');
  }
  /** a hoop on a post, reaching out towards -u */
  function hoop(f: Frame, hex: number) {
    f.bar(c.P, [0.3, -0.5, 0], [0.3, 2.9, 0], 0.09, INKY, 6); f.bar(c.P, [0.3, 2.9, 0], [-0.75, 3.35, 0], 0.07, INKY, 5); f.solid(0.3, 0, 0.13, 0.13, 2.9, 'hoop post');
    f.box(c.P, -0.8, 3.45, 0, 0.06, 1.06, 1.8, CREAM); f.box(c.D, -0.835, 3.3, 0, 0.012, 0.46, 0.6, hex); f.box(c.D, -0.84, 3.3, 0, 0.012, 0.36, 0.5, CREAM);
    const o = f.p(-1.12, 3.05, 0); c.P.geo(new THREE.TorusGeometry(0.235, 0.025, 5, 14).rotateX(Math.PI / 2), 0xff7a2a, new THREE.Matrix4().setPosition(o));
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, b = ((i + 0.6) / 8) * TAU; f.bar(c.D, [-1.12 + Math.cos(a) * 0.23, 3.05, Math.sin(a) * 0.23], [-1.12 + Math.cos(b) * 0.14, 2.64, Math.sin(b) * 0.14], 0.01, CREAM, 3); }
    f.rail([-0.8, 4.02, -0.9], [-0.8, 4.02, 0.9], 'backboard', 'coping');
  }
  /** a goal with its mouth towards -u: half its width, its height, how deep */
  function goal(f: Frame, hw: number, H: number, D: number) {
    const m = -0.45;
    for (const s of [-hw, hw]) { f.bar(c.P, [m, -0.3, s], [m, H, s], 0.055, CREAM, 6); f.bar(c.D, [m, H, s], [m + D * 0.45, H, s], 0.03, CREAM, 4); f.bar(c.D, [m + D * 0.45, H, s], [m + D, 0, s], 0.03, CREAM, 4); f.solid(m, s, 0.08, 0.08, H, 'goal post'); c.W.quad(f.p(m, 0, s), f.p(m + D, 0, s), f.p(m + D * 0.45, H, s), f.p(m, H, s), 0.8); }
    f.bar(c.P, [m, H, -hw - 0.04], [m, H, hw + 0.04], 0.055, CREAM, 6); f.rail([m, H + 0.06, -hw], [m, H + 0.06, hw], 'crossbar');
    c.W.quad(f.p(m + D, 0, -hw), f.p(m + D, 0, hw), f.p(m + D * 0.45, H, hw), f.p(m + D * 0.45, H, -hw), 0.8); c.W.quad(f.p(m, H, -hw), f.p(m, H, hw), f.p(m + D * 0.45, H, hw), f.p(m + D * 0.45, H, -hw), 0.8);
    f.bar(c.D, [m + D, 0.03, -hw], [m + D, 0.03, hw], 0.03, CREAM, 4);
    f.surf(m + D * 0.45, m + D, -hw, hw, (u) => H * (1 - (u - m - D * 0.45) / (D * 0.55)), 'goal net');
    count(c, 'goals');
  }
  function shelterBench(f: Frame, hex: number) {
    f.box(c.P, 0, 0.42, 0, 3.4, 0.08, 0.42, WOOD); for (const u of [-1.4, 0, 1.4]) f.box(c.D, u, 0.18, 0, 0.1, 0.5, 0.34, INKY);
    f.box(c.P, 0, 1, -0.55, 3.8, 1.9, 0.07, CREAM); const r = [f.p(-1.95, 2.05, -0.62), f.p(1.95, 2.05, -0.62), f.p(1.95, 2.25, 0.55), f.p(-1.95, 2.25, 0.55)]; f.sheet(c.P, r[3], r[2], r[1], r[0], hex);
    for (const u of [-1.85, 1.85]) f.bar(c.P, [u, -0.3, -0.5], [u, 2.1, -0.5], 0.05, INKY, 5);
    f.solid(0, 0, 1.7, 0.21, 0.46, 'bench'); f.solid(0, -0.55, 1.9, 0.06, 1.95, 'dugout'); f.surf(-1.95, 1.95, -0.62, 0.55, (_u, w) => 2.05 + (w + 0.62) * 0.17, 'dugout roof', { deck: true, under: 0.12 });
    f.rail([-1.7, 0.5, 0.21], [1.7, 0.5, 0.21], 'bench', 'coping'); f.rail([-1.95, 2.3, 0.55], [1.95, 2.3, 0.55], 'dugout roof', 'coping');
  }
  function lamps(n: number, H: number) { for (const [i, j] of [[-1, -1], [1, 1], [1, -1], [-1, 1]].slice(0, n)) { const u = i * box.hl * 0.86, w = j * (box.hw + 0.9), q = on(F, u, w, 0.3, 0.3); if (q) floodlight(q, 0, 0, H, -i * box.hl, -j * box.hw); } }
  function seats(hl: number, hw: number) { for (const j of [-1, 1]) for (const u of [0, -hl * 0.45, hl * 0.45]) { const q = on(F, u, j * (hw + 5.6), 5.3, 2.2, j > 0 ? Math.PI : 0, { slope: 1 }); if (q) { bleachers(q, 10, 5, PAL[(tint + 1) % 8]); count(c, 'bleachers'); return; } } }
}

/** a running track: red lanes, white lines and the field in the middle, whether it's mapped as a ring or its outside edge */
export function track(c: Ctx, v: Venue) {
  if (/cycling|bmx|motor|karting|horse|equestrian/.test(v.sport ?? '')) return;
  const b = bounds(v.outer), A = areaOf(v);
  if (A < 900 || Math.min(b.maxX - b.minX, b.maxZ - b.minZ) < 18) return;
  const W = clamp(Math.sqrt(A) * 0.085, 3, 9.8), n = Math.round(W / 1.22);
  c.ink.push({ t: 'line', pts: v.outer, w: W * 2, col: '#d8604a', closed: true, clip: v.outer });
  for (let i = 0; i <= n; i++) c.ink.push({ t: 'line', pts: inset(v.outer, (W * i) / n), w: 0.08, col: WHITE, closed: true, clip: v.outer });
  count(c, 'running tracks');
}
function inset(r: Pts, k: number): Pts {
  const m = r.length, o: Pts = [], s = ringArea(r) > 0 ? 1 : -1;
  for (let i = 0; i < m; i += 2) { const dx = r[(i + 2) % m] - r[(i + m - 2) % m], dz = r[(i + 3) % m] - r[(i + m - 1) % m], l = Math.hypot(dx, dz) || 1; let nx = -dz / l, nz = dx / l; if (!pointInRing(r[i] + nx * 0.05 * s, r[i + 1] + nz * 0.05 * s, r)) { nx = -nx; nz = -nz; } o.push(r[i] + nx * s * k, r[i + 1] + nz * s * k); }
  return o;
}
