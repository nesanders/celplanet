// The two-device merge, tried at random: node tools/test_merge.ts
// Three devices earn, spend, star, unstar and tag, syncing now and then (sometimes with the page
// gone before it could make its note). In the end everyone must have the same, and it must be what
// one device doing all of it would have.
import { digest, merge, orBits, rejoin, type Save } from '../src/cloud/merge.ts';

let seed = 1;
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const int = (n: number) => Math.floor(rnd() * n);
const eq = (a: unknown, b: unknown, what: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`FAILED (${what}, seed run ${run})\n got  ${JSON.stringify(a)}\n want ${JSON.stringify(b)}`); process.exit(1); } };
const P = 'celplanet.progress', F = 'celplanet-favs', R = 'celplanet.routes', S = 'cel.secrets', G = 'celplanet.guide', T = 'celplanet.tags.geo', W = 'celplanet.walls2.ab', L = 'celplanet.flair.ab';
type Any = any; // eslint-disable-line
let run = 0;
for (run = 0; run < 4000; run++) {
  let cloud: { save: Save; dev: Record<number, { n: number; base: Save }> } | null = null, clock = 1;
  const devs = [0, 1, 2].map((id) => ({ id, save: {} as Any, note: null as { n: number; base: Save } | null, away: false }));
  const want = { points: {} as Record<string, number>, earned: {} as Record<string, number>, owned: {} as Record<string, Set<string>>, style: {} as Record<string, number>, secrets: new Set<string>(), tags: new Set<number>(), walls: new Set<string>(), have: new Set<string>() };
  const sync = (d: (typeof devs)[0], lost = false) => {
    const mine = structuredClone(d.save) as Save, held = digest(mine), c = cloud ?? { save: {}, dev: {} }, me = c.dev[d.id];
    const base = me && me.n > (d.note?.n ?? 0) ? me.base : d.note?.base ?? {}, whole = merge(base, mine, c.save);
    let n = Math.max(me?.n ?? 0, d.note?.n ?? 0);
    if (!cloud || JSON.stringify(whole) !== JSON.stringify(c.save)) { n++; cloud = structuredClone({ save: whole, dev: { ...c.dev, [d.id]: { n, base: held } } }); }
    if (lost) return;
    // (mid-skate: only sent)
    if (d.away) { d.note = { n, base: held }; return; }
    // (a bit more happened while it was on its way)
    if (rnd() < 0.3) act(d);
    d.save = structuredClone(merge(held, d.save, whole)); d.note = structuredClone({ n, base: digest(whole) });
  };
  const act = (d: (typeof devs)[0]) => {
    clock++;
    const s = d.save, sq = int(3), at = [10 + sq, 20], k = String(sq), list = (s[P] ??= []) as Any[];
    let r = list.find((x) => x.at[0][0] === at[0]);
    if (!r) list.unshift((r = { at: [at], t: 0, cans: 3, style: 0, best: 0, power: { points: 0, earned: 0, owned: [], equipped: [], ladders: 0, superCharge: 0, magCharge: 0, rocketCharge: 0 } }));
    switch (int(9)) {
      case 0: case 1: { const v = 1 + int(5); r.power.points += v; r.power.earned += v; r.style += v * 100; r.t = clock; want.points[k] = (want.points[k] ?? 0) + v; want.earned[k] = (want.earned[k] ?? 0) + v; want.style[k] = (want.style[k] ?? 0) + v * 100; break; }
      case 2: { const id = 'abc'[int(3)]; // (two devices spending the same points before they've met end at nothing, not below it: in the
        // player's favour, and only checked for that. In every other run just the one device spends)
        if (r.power.points >= 3 && (run % 2 || d.id === 0) && !r.power.owned.includes(id)) { r.power.points -= 3; r.power.owned.push(id); r.t = clock; want.points[k] -= 3; (want.owned[k] ??= new Set()).add(id); } break; }
      case 3: { const f = (s[F] ??= []) as Any[], i = int(5), j = f.findIndex((x) => x.lat === i); if (j < 0) f.push({ lat: i, lon: 0, name: `n${i}` }); else if (rnd() < 0.5) f.splice(j, 1); else f[j] = { ...f[j], name: `r${clock}`, place: `n${i}` }; break; }
      case 4: { const v = `s${int(30)}`; s[S] = [...new Set([...((s[S] ?? []) as string[]), v])]; want.secrets.add(v); break; }
      case 5: { const i = int(20), g = (s[T] ??= { v: 1, tags: [] }); if (!g.tags.some((t: Any) => t.i === i)) g.tags.push({ la: 40 + i * 1e-4 + (rnd() - 0.5) * 2e-6, lo: 5, nx: 1, ny: 0, nz: 0, i }); want.tags.add(i); const w = (s[W] ??= { layout: 'x', at: [], tagged: [], held: 0 }); w.at = [...new Set([...w.at, `p${i}`])]; want.walls.add(`p${i}`); break; }
      case 6: { const l = (s[R] ??= []) as Any[]; if (l.length < 3) l.unshift({ id: `r${d.id}-${clock}`, t0: clock, dist: 30 }); else l.splice(int(l.length), 1); break; }
      case 7: { const fl = (s[L] ??= { have: [], wear: [] }), v = `f${int(8)}`; fl.have = [...new Set([...fl.have, v])]; fl.wear = [v]; want.have.add(v); break; }
      default: { const g = (s[G] ??= { all: {}, places: [] }), id = `g${int(12)}`; g.all[id] ??= { t: clock, at: 'x' }; let p = g.places.find((x: Any) => x.lat === sq); if (!p) g.places.unshift((p = { lat: sq, lon: 0, name: 'x', ids: [], t: 0 })); if (!p.ids.includes(id)) p.ids.push(id); p.t = clock; }
    }
  };
  for (let i = 0; i < 40; i++) { const d = devs[int(3)], x = rnd(); if (x < 0.7) act(d); else if (x < 0.76) sync(d, true); else if (x < 0.8) d.away = !d.away; else sync(d); }
  for (const d of devs) d.away = false;

  for (let i = 0; i < 3; i++) for (const d of devs) { const s0 = seed; sync(d); seed = s0; }
  // (sync() may still act: settle with nothing more happening)
  for (let i = 0; i < 2; i++) for (const d of devs) { const c = cloud! as NonNullable<typeof cloud>, held = digest(d.save), whole = merge(d.note!.base, d.save, c.save); cloud = structuredClone({ save: whole, dev: { ...c.dev, [d.id]: { n: 1e6 + i, base: held } } }); d.save = structuredClone(whole); d.note = structuredClone({ n: 1e6 + i, base: digest(whole) }); }
  const [a, b, c] = devs.map((d) => JSON.stringify(d.save)); eq(b, a, 'devices agree'); eq(c, a, 'devices agree');
  const s = devs[0].save as Any;
  for (const r of (s[P] ?? []) as Any[]) { const k = String(r.at[0][0] - 10); eq(r.at.length, 1, 'one centre'); if (run % 2) eq(r.power.points >= (want.points[k] ?? 0) && r.power.points <= r.power.earned, true, 'points, spent twice over'); else eq(r.power.points, want.points[k] ?? 0, 'points'); eq(r.power.earned, want.earned[k] ?? 0, 'earned'); eq(r.style, want.style[k] ?? 0, 'style'); eq([...r.power.owned].sort(), [...(want.owned[k] ?? [])].sort(), 'owned'); }
  eq([...(s[S] ?? [])].sort(), [...want.secrets].sort(), 'secrets'); eq((s[T]?.tags ?? []).map((t: Any) => t.i).sort(), [...want.tags].sort(), 'tags'); eq([...(s[W]?.at ?? [])].sort(), [...want.walls].sort(), 'walls'); eq([...(s[L]?.have ?? [])].sort(), [...want.have].sort(), 'flair');
}
// a star taken away on one device goes on the other; a new device's own stars stay
{
  const f = (...n: number[]) => ({ [F]: n.map((lat) => ({ lat, lon: 0, name: String(lat) })) }), ids = (s: Save) => (s[F] as Any[]).map((x) => x.lat).sort();
  eq(ids(merge(digest(f(1, 2)), f(1), f(1, 2, 3))), [1, 3], 'unstarred here'); eq(ids(merge(digest(f(1, 2)), f(1, 2), f(1))), [1], 'unstarred there'); eq(ids(merge({}, f(4), f(1))), [1, 4], 'first time');
  const rt = (...n: number[]) => ({ [R]: n.map((i) => ({ id: `r${i}`, t0: i, dist: 50 })) });
  eq((merge(digest(rt(1, 2)), rt(1, 2), rt(1))[R] as Any[]).map((x) => x.id), ['r1'], 'route deleted there');
  eq(merge({}, { 'celplanet.tag': { text: 'NEW' } }, { 'celplanet.tag': { text: 'MINE' } })['celplanet.tag'], { text: 'MINE' }, 'design: the cloud’s the first time');
  // settings: the cloud's the first time, and then whichever were changed
  const S_ = 'celplanet.prefs', pf = (who: number, cam: number) => ({ [S_]: { who, cam } });
  eq(merge({}, pf(2, 1), pf(5, 2))[S_], { who: 5, cam: 2 }, 'settings, first time'); eq(merge(digest(pf(5, 2)), pf(3, 2), pf(5, 0))[S_], { who: 3, cam: 0 }, 'settings, one each');
  // photo hunts: on till they're found or given up, on either
  const ph = (done: string[], ...now: string[]) => ({ 'celplanet.photos': { done, now: now.map((id) => ({ id, asked: false })) } }), on = (s: Save) => ((s['celplanet.photos'] as Any).now as Any[]).map((x) => x.id).sort();
  eq(on(merge(digest(ph([], 'a', 'b')), ph([], 'a', 'b', 'c'), ph(['a'], 'b', 'd'))), ['b', 'c', 'd'], 'found there, one more on each'); eq(on(merge(digest(ph([], 'a', 'b')), ph([], 'b'), ph([], 'a', 'b'))), ['b'], 'given up here');
  // two squares that became one here
  const rec = (at: number[][], points: number) => ({ at, t: 1, cans: 0, style: 0, best: 0, power: { points, earned: points, owned: [], equipped: [], ladders: 0, superCharge: 0, magCharge: 0, rocketCharge: 0 } });
  const o = merge(digest({ [P]: [rec([[1, 1]], 5), rec([[2, 2]], 7)] }), { [P]: [rec([[1, 1], [2, 2], [3, 3]], 14)] }, { [P]: [rec([[1, 1]], 6), rec([[2, 2]], 7)] })[P] as Any[];
  eq([o.length, o[0].power.points, o[0].at.length], [1, 15, 3], 'joined squares');
  // the save was deleted, and started again from one device; then another that had synced with it joins
  const again = (b: number, m: number, t: number) => (rejoin(digest({ [P]: [rec([[1, 1]], b)], ...f(1, 2) }), { [P]: [rec([[1, 1]], m)], ...f(1, 2) }, { [P]: [rec([[1, 1]], t)], ...f(1) })[P] as Any[])[0].power.points;
  eq([again(50, 50, 50), again(50, 53, 60), again(50, 50, 45)], [50, 63, 50], 'joined again');
  eq(ids(rejoin(digest(f(1, 2)), f(1, 2), f(1))), [1, 2], 'stars stay, joining again');
  eq(orBits(btoa('\x01\x80'), btoa('\x02\x00')), btoa('\x03\x80'), 'uncovered map');
}
console.log(`${run} random runs agree`);
