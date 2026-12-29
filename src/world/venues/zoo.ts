import * as THREE from 'three';
import { minRect, pointInRing, type Pts } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { Rail } from '../collision';
import { mulberry32 } from '../../core/math';
import { V, along, clear, feats, inside } from './common';
import { CREAM, INKY, PAL, TAU, WOOD, count, find, Frame, type Ctx } from './kit';

// Zoos: an enclosure wherever the map says there's an animal, fenced to grind round, with rocks, a
// pool and a shelter; its animals (sim/fauna.ts) are the ones it says, or something like them.

/** what to put in for each of the names the map uses, the first that fits */
const WHO: [RegExp, string][] = [
  [/elephant/, 'elephant'], [/giraffe|okapi/, 'giraffe'], [/zebra/, 'zebra'], [/lion(?!.?tail)/, 'lion'], [/tiger|jaguar|leopard|cheetah|panther|puma|cougar|lynx|panthera/, 'tiger'], [/polar|ursus maritimus/, 'polarbear'], [/panda/, 'panda'], [/bear|ursus|tremarctos/, 'bear'], [/penguin|sphenisc/, 'penguin'], [/rhino/, 'rhino'], [/hippo|tapir/, 'hippo'], [/gorilla|orang|chimp|bonobo|pongo|\bpan\b/, 'gorilla'],
  [/meerkat|suricat|mongoose|prair|otter|squirrel|mole/, 'meerkat'], [/flamingo|ibis|spoonbill|phoenicopt/, 'flamingo'], [/capybara|agouti|\bmara\b/, 'capybara'], [/kangaroo|wallaby|macropus|koala/, 'kangaroo'], [/emu|ostrich|cassowary|rhea|struthio/, 'emu'], [/camel|dromedar/, 'camel'], [/llama|alpaca|guanaco|vicu/, 'llama'], [/macaque|macaca/, 'macaque'], [/baboon|mandrill|gelada/, 'baboon'], [/monkey|lemur|gibbon|mangabey|siamang|tamarin|marmoset|sloth|cercopith/, 'monkey'],
  [/deer|elk|antelope|gazelle|bongo|kudu|oryx|impala|duiker|gerenuk|springbok/, 'sika'], [/bison|buffalo|gaur|yak|takin|\bcow|cattle/, 'buffalo'], [/warthog|boar|\bpig|peccary|hog/, 'warthog'], [/goat|ibex|markhor|petting/, 'goat'], [/sheep|mouflon/, 'sheep'], [/horse|pony|przewalski/, 'horse'], [/donkey|\bass\b/, 'donkey'], [/crocodil|alligator|lizard|monitor|komodo|caiman/, 'lizard'], [/iguana/, 'iguana'], [/turtle|tortoise/, 'turtle'], [/wolf|\bdog|hyena|dhole|dingo|fox/, 'dog'], [/peacock|peafowl/, 'peacock'], [/crane|stork|heron|aviary|bird|pelican/, 'stork'], [/raccoon/, 'raccoon'],
];
const STARS = ['elephant', 'giraffe', 'zebra', 'lion', 'penguin', 'tiger', 'bear', 'rhino', 'gorilla', 'hippo', 'flamingo', 'meerkat', 'panda', 'camel', 'polarbear'], BIG = /elephant|giraffe|rhino|hippo|lion|tiger|bear|gorilla|panda/, WET = /penguin|hippo|polarbear|flamingo|capybara|lizard|elephant/;
/** how many go together */
const HERD: Record<string, number> = { elephant: 3, giraffe: 3, zebra: 5, lion: 3, tiger: 2, bear: 2, polarbear: 2, panda: 2, penguin: 14, rhino: 2, hippo: 3, gorilla: 4, meerkat: 9, flamingo: 12, sika: 6, monkey: 6, macaque: 6 };

export function* zoos(c: Ctx, seed: number): Generator<void> {
  c.md.pens = []; const rnd = mulberry32(seed ^ 0x2003), taken: { x: number; z: number; r: number }[] = [], zoo = feats(c, 'zoo').sort((a, b) => b.area - a.area), said = feats(c, 'animal');
  const put = (id: string, ring: Pts, name?: string) => { const m = minRect(ring); taken.push({ x: m.cx, z: m.cz, r: Math.hypot(m.hl, m.hw) }); pen(c, id, ring, name, rnd); };
  let n = 0;
  for (const f of said.slice().sort((a, b) => b.area - a.area)) {
    if (n >= 60) break; let id = WHO.find(([re]) => re.test(f.sub))?.[1]; if (!id) { if (/koi|fish|snake|rattle|frog|spider|insect|reptile|aquarium|butterfl/.test(f.sub)) continue; id = STARS[(n * 7 + seed) % STARS.length]; }
    if (f.shape === 'area' && f.area > 60) { if (c.world.groundAt(f.x, f.z) - c.world.terrainAt(f.x, f.z) < 0.4 && inside(c, f.x, f.z, 10)) { put(id, f.pts, f.name); n++; } }
    else {
      // (only a point: an enclosure where there's room for one near it)
      const R = BIG.test(id) ? 10 : 6.5; let ok = false;
      for (let k = 0; k < 40 && !ok; k++) { const a = k * 2.4, d = k * 0.7, x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d, r = R * (k > 24 ? 0.72 : 1); if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r + 1)) continue; if (![0, 1, 2, 3, 4, 5, 6, 7].every((i) => clear(c, x + Math.cos((i * TAU) / 8) * r, z + Math.sin((i * TAU) / 8) * r, 0.5, 8)) || !clear(c, x, z, 0.5)) continue; put(id, blob(x, z, r), f.name); ok = true; n++; }
    }
    if (n % 6 === 5) yield;
  }
  // a zoo with nothing said about what's in it still has the ones everybody comes to see
  for (const z of zoo.slice(0, 3)) {
    const had = taken.filter((t) => pointInRing(t.x, t.z, z.pts)).length, want = Math.min(14, Math.round(z.area / 6000)) - had, v = { kind: 'site' as const, outer: z.pts, holes: z.holes } as Parameters<typeof find>[1];
    for (let i = 0; i < want; i++) { const id = STARS[(i + (seed % 5)) % STARS.length], r = BIG.test(id) ? 9.5 : 6.5, at = find(c, v, r, r, rnd, { tries: 40, gap: 3, slope: 3 }); if (!at) continue; c.used.push(at); put(id, blob(at.x, at.z, r), undefined); }
    entrance(c, z); yield;
  }
  if (c.md.pens.length) count(c, 'zoo enclosures', c.md.pens.length);
}
const blob = (x: number, z: number, r: number): Pts => Array.from({ length: 12 }, (_, i) => [x + Math.cos((i / 12) * TAU) * r * (i % 2 ? 1 : 0.94), z + Math.sin((i / 12) * TAU) * r]).flat();

function pen(c: Ctx, id: string, ring: Pts, name: string | undefined, rnd: () => number) {
  const W = c.world, big = BIG.test(id), H = big ? 1.5 : 1.05, m = minRect(ring), y = (x: number, z: number) => W.terrainAt(x, z), hue = PAL[Math.floor(rnd() * 8)], base = /penguin|polarbear/.test(id) ? '#eaf2ff' : /camel|meerkat|lion|elephant|rhino|zebra|giraffe/.test(id) ? '#e8c98a' : '#93d06a';
  c.ink.push({ t: 'poly', outer: ring, fill: base }, { t: 'line', pts: ring, w: 1.4, col: '#d8cbb0', closed: true });
  const q = along(ring, 3, 0, true), n = q.length;
  for (let i = 0; i < n; i++) {
    const a = q[i], b = q[(i + 1) % n]; if (c.roads.clearance((a.x + b.x) / 2, (a.z + b.z) / 2) < 0.1 || W.groundAt(a.x, a.z, y(a.x, a.z) + 3) - y(a.x, a.z) > 0.6 && !clear(c, a.x, a.z, 0)) continue; const A = V(a.x, y(a.x, a.z), a.z), B = V(b.x, y(b.x, b.z), b.z), up = (p: THREE.Vector3, h: number) => p.clone().setY(p.y + h);
    c.P.bar(up(A, -0.3), up(A, H + 0.12), 0.1, big ? INKY : WOOD, 6); for (const h of big ? [0.45, 0.95, H] : [0.5, H]) c.P.bar(up(A, h), up(B, h), h === H ? 0.08 : 0.05, h === H ? hue : big ? 0xe8e4f4 : WOOD, 5); W.addRail(new Rail(up(A, H + 0.08), up(B, H + 0.08), 'enclosure rail'));
    const L = Math.hypot(b.x - a.x, b.z - a.z), f = new Frame(c, (a.x + b.x) / 2, (a.z + b.z) / 2, Math.atan2(b.z - a.z, b.x - a.x), Math.min(A.y, B.y)); f.solid(0, 0, L / 2 + 0.05, 0.12, H, 'enclosure fence');
  }
  // inside: rocks, a pool, a shelter at the back
  const g = new Frame(c, m.cx, m.cz, m.ang, y(m.cx, m.cz)), k = Math.min(m.hw, 12);
  if (WET.test(id)) { const o = g.disc(-m.hl * 0.25, 0, k * 0.42, 18); c.ink.push({ t: 'line', pts: o, w: 0.9, col: '#f4ecd8', closed: true }, { t: 'poly', outer: o, fill: '#3fb0f0' }, { t: 'poly', outer: g.disc(-m.hl * 0.25 + 0.4, 0.2, k * 0.24, 14), fill: '#66c8ff' }); }
  if (k > 4) { for (let i = 0; i < 3; i++) { const r = 0.7 + rnd() * k * 0.09, u = m.hl * 0.42 + (i - 1) * 1.1, w = -k * 0.45 + i * 0.9; g.geo(c.P, new THREE.DodecahedronGeometry(r).scale(1.2, 0.9, 1), i % 2 ? 0xb8b0c4 : 0xa49cb4, u, r * 0.4, w, i); g.solid(u, w, r * 0.8, r * 0.7, r * 1.1, 'rocks'); }
    if (big && m.hw > 7) { const u = m.hl * 0.55, w = k * 0.4; for (const [a, b] of [[-1.6, -1.2], [1.6, -1.2], [1.6, 1.2], [-1.6, 1.2]]) g.bar(c.P, [u + a, 0, w + b], [u + a, 2.7, w + b], 0.12, WOOD, 5); g.box(c.P, u, 2.85, w, 4, 0.25, 3.2, 0xd8b060); g.surf(u - 2, u + 2, w - 1.6, w + 1.6, () => 2.97, 'shelter', { deck: true, under: 0.3 }); } }
  // a board with a paw on it, by the fence
  const p = q[0], o = Math.atan2(p.z - m.cz, p.x - m.cx), bx = p.x + Math.cos(o) * 1.4, bz = p.z + Math.sin(o) * 1.4; if (clear(c, bx, bz, 0.3)) { const s = new Frame(c, bx, bz, o + Math.PI / 2, y(bx, bz)); for (const u of [-0.5, 0.5]) s.bar(c.D, [u, -0.2, 0], [u, 1.1, 0], 0.05, WOOD, 5); s.box(c.D, 0, 1.15, 0, 1.4, 0.75, 0.08, hue); s.box(c.D, 0, 1.15, 0, 1.2, 0.58, 0.1, CREAM); s.geo(c.D, new THREE.CylinderGeometry(0.13, 0.13, 0.13, 10).rotateX(Math.PI / 2), hue, 0, 1.08, 0); for (let i = 0; i < 3; i++) s.geo(c.D, new THREE.CylinderGeometry(0.055, 0.055, 0.13, 8).rotateX(Math.PI / 2), hue, -0.15 + i * 0.15, 1.28 + (i === 1 ? 0.04 : 0), 0); }
  g.surf(-m.hl, m.hl, -m.hw, m.hw, (u, v) => { const e = g.p(u, 0, v); return pointInRing(e.x, e.z, ring) ? 1 : -Infinity; }, 'enclosure', { soft: true });
  c.md.pens!.push({ id, outer: ring, holes: [], n: HERD[id] ?? 4 }); if (name && !c.md.pois.some((e) => e.name === name)) c.md.pois.push({ x: m.cx, z: m.cz, kind: 'tourism', name, sub: 'zoo', made: true });
}
/** an arch over the widest way in */
function entrance(c: Ctx, z: Feat) {
  let best: { x: number; z: number; a: number; w: number } | null = null;
  for (const r of c.md.roads) { if (r.bridge || r.width < 2.4 || r.car && !/service/.test(r.cls)) continue; for (let i = 0; i + 3 < r.pts.length; i += 2) { const a = pointInRing(r.pts[i], r.pts[i + 1], z.pts), b = pointInRing(r.pts[i + 2], r.pts[i + 3], z.pts); if (a === b) continue; const x = (r.pts[i] + r.pts[i + 2]) / 2, q = (r.pts[i + 1] + r.pts[i + 3]) / 2; if (inside(c, x, q, 12) && (!best || r.width > best.w)) best = { x, z: q, a: Math.atan2(r.pts[i + 3] - r.pts[i + 1], r.pts[i + 2] - r.pts[i]), w: r.width }; } }
  if (!best) return; const g = new Frame(c, best.x, best.z, best.a, c.world.terrainAt(best.x, best.z)), h = best.w / 2 + 1.3, H = 5;
  for (const s of [-1, 1]) { const p = g.p(0, 0, s * h); if (c.world.groundAt(p.x, p.z) - c.world.terrainAt(p.x, p.z) > 0.3) return; }
  for (const s of [-1, 1]) { g.box(c.P, 0, H / 2, s * h, 1.2, H, 1.2, 0x3aa85a); g.solid(0, s * h, 0.6, 0.6, H, 'zoo gate'); g.geo(c.P, new THREE.SphereGeometry(0.75, 10, 8), 0xffc628, 0, H + 0.5, s * h); }
  g.box(c.P, 0, H - 0.1, 0, 0.7, 1.5, h * 2, 0xff8a34); g.box(c.P, 0, H - 0.1, 0, 0.76, 1.1, h * 2 - 1.6, CREAM); g.surf(-0.4, 0.4, -h, h, () => H + 0.66, 'zoo gate', { deck: true, under: 1.5 }); g.rail([0, H + 0.7, -h], [0, H + 0.7, h], 'zoo gate', 'coping');
  for (let i = 0; i < 3; i++) for (const q of [-0.4, 0.4]) g.geo(c.D, new THREE.CylinderGeometry(0.3, 0.3, 0.06, 12).rotateZ(Math.PI / 2), [0xe83a4a, 0x2f8cf0, 0x3ac87a][i], q, H - 0.1, (i - 1) * 1.3); count(c, 'zoo gates');
}
