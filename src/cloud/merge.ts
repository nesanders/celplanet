// Two devices' saves made into one. A save here is what's kept in localStorage, parsed, by its key
// (keep.ts). It's a three-way merge: `base` is what this device held when it last synced, `mine`
// what it holds now, `theirs` what the cloud has. What changed here since `base` is carried over to
// `theirs`, so points earned on two devices add up, ones already synced aren't counted again, and
// something taken away here (a star, a route) goes there too. With no base (a device's first time)
// everything here is new. No browser in here: tools/test_merge.ts runs it in Node.

export type Save = Record<string, unknown>;
type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const num = (v: unknown, or = 0) => (typeof v === 'number' && isFinite(v) ? v : or);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const union = <T>(...l: T[][]) => [...new Set(l.flat())];

/** the later of two versions of something that can only be one way: ours if it was changed here since, else theirs */
const pick = (b: unknown, m: unknown, t: unknown) => (t === undefined ? m : m === undefined || b === undefined ? t : same(b, m) ? t : m);

/** lists of things known by a key: added here, taken away here, changed here */
function byKey<T>(b: T[], m: T[], t: T[], key: (v: T) => string, both: (b: T | undefined, m: T, t: T) => T = (o, x, y) => pick(o, x, y) as T, edited: (b: T, m: T) => boolean = (o, x) => !same(o, x)): T[] {
  const B = new Map(b.map((v) => [key(v), v])), M = new Map(m.map((v) => [key(v), v])), T1 = new Map(t.map((v) => [key(v), v])), out: T[] = [];
  for (const [k, v] of T1) {
    const mine = M.get(k), was = B.get(k);
    if (mine !== undefined) out.push(both(was, mine, v));
    else if (was === undefined) out.push(v);
  }
  // (one we both had that's gone there: taken away there, unless it's been changed here since)
  for (const [k, v] of M) if (!T1.has(k) && (!B.has(k) || edited(B.get(k)!, v))) out.push(v);
  return out;
}

// ---- what's earned, square by square (game/progress.ts) ----------------------------------------
interface Rec {
  at: [number, number][]; t: number; cans: number; style: number; best: number; map?: { lat: number; lon: number; b: string }[];
  crew?: { id: string; on?: boolean }[]; favour?: unknown; spot?: unknown; way?: unknown;
  power: { points: number; earned: number; owned: string[]; equipped: string[]; ladders: number; superCharge: number; magCharge: number; rocketCharge: number };
}
const spot = (p: [number, number]) => `${p[0]},${p[1]}`;
const recs = (v: unknown) => arr<Rec>(v).filter((r) => r && Array.isArray(r.at) && r.at.length && r.power && Array.isArray(r.power.owned));

function crew(newest: Rec, all: Rec[]): Pick<Rec, 'crew' | 'favour'> {
  const out = new Map(arr<NonNullable<Rec['crew']>[number]>(newest.crew).map((c) => [c.id, c]));
  for (const r of all) for (const c of arr<NonNullable<Rec['crew']>[number]>(r.crew)) if (c?.id && !out.has(c.id)) out.set(c.id, { ...c, on: false });
  return out.size || newest.favour ? { crew: [...out.values()].slice(0, 40), favour: newest.favour } : {};
}
function progress(bv: unknown, mv: unknown, tv: unknown, floor: boolean): Rec[] {
  // the same stretch of ground may be one record here and two there (you've skated the square between
  // them since): whatever shares a centre goes together
  const all = [...recs(bv).map((r) => ({ r, from: 0 })), ...recs(mv).map((r) => ({ r, from: 1 })), ...recs(tv).map((r) => ({ r, from: 2 }))];
  const up = all.map((_, i) => i), root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  const first = new Map<string, number>();
  all.forEach(({ r }, i) => { for (const p of r.at) { const k = spot(p), j = first.get(k); if (j === undefined) first.set(k, i); else up[root(i)] = root(j); } });
  const groups = new Map<number, Rec[][]>();
  all.forEach(({ r, from }, i) => { const g = groups.get(root(i)) ?? [[], [], []]; g[from].push(r); groups.set(root(i), g); });
  const out: Rec[] = [];
  for (const [b, m, t] of groups.values()) {
    // (dropped here: only ever because the list was full)
    if (!m.length) { out.push(...t); continue; }
    if (!t.length) { out.push(...m); continue; }
    const sum = (l: Rec[], f: (r: Rec) => unknown) => l.reduce((s, r) => s + num(f(r)), 0);
    const add = (f: (r: Rec) => unknown) => Math.max(floor ? sum(m, f) : 0, sum(t, f) + sum(m, f) - sum(b, f));
    const newest = [...m, ...t].reduce((p, q) => (num(q.t) > num(p.t) ? q : p)), most = (f: (r: Rec) => unknown) => Math.max(...[...m, ...t].map((r) => num(f(r))));
    const at = new Map([...t, ...m].flatMap((r) => r.at).map((p) => [spot(p), p]));
    const owned = union(...t.map((r) => r.power.owned), ...m.map((r) => r.power.owned));
    const maps = [...m, ...t].flatMap((r) => arr<{ lat: number; lon: number; b: string }>(r.map)), patch = new Map<string, { lat: number; lon: number; b: string }>();
    for (const p of maps) { const k = `${p.lat},${p.lon}`, o = patch.get(k); patch.set(k, o ? { ...o, b: orBits(o.b, p.b) } : p); }
    out.push({
      at: [...at.values()], t: num(newest.t), cans: num(newest.cans), style: add((r) => r.style), best: most((r) => r.best),
      ...(patch.size ? { map: [...patch.values()].slice(0, 9) } : {}),
      // (where you left off, wherever you last were)
      ...(newest.spot ? { spot: newest.spot } : {}), ...(newest.way ? { way: newest.way } : {}),
      // (everyone who's joined on either; who's along today goes by the last one played)
      ...crew(newest, [...m, ...t]),
      power: {
        points: add((r) => r.power.points), earned: add((r) => r.power.earned), owned, equipped: arr<string>(newest.power.equipped),
        ladders: add((r) => r.power.ladders), superCharge: num(newest.power.superCharge), magCharge: num(newest.power.magCharge), rocketCharge: num(newest.power.rocketCharge),
      },
    });
  }
  return out.sort((p, q) => num(q.t) - num(p.t) || (spot(p.at[0]) < spot(q.at[0]) ? -1 : 1)).slice(0, 300);
}

/** two drawings of what's been uncovered of the same square, as base64 bits: what either has */
export function orBits(a: string, b: string): string {
  if (a === b) return a;
  try {
    const p = atob(a), q = atob(b);
    if (p.length !== q.length) return p.length > q.length ? a : b;
    let s = '';
    for (let i = 0; i < p.length; i++) s += String.fromCharCode(p.charCodeAt(i) | q.charCodeAt(i));
    return btoa(s);
  } catch { return a.length >= b.length ? a : b; }
}

// ---- the field guide -----------------------------------------------------------------------------
interface Place { lat: number; lon: number; name: string; ids: string[]; t: number; done?: number; of?: number }
function guide(m: Obj, t: Obj): Obj {
  const all: Record<string, { t: number; at: string }> = { ...(obj(t.all) as Record<string, { t: number; at: string }>) };
  for (const [id, a] of Object.entries(obj(m.all) as typeof all)) if (!all[id] || num(a?.t) < num(all[id].t)) all[id] = a;
  const by = new Map<string, Place>();
  for (const p of [...arr<Place>(t.places), ...arr<Place>(m.places)]) {
    if (!p || !Array.isArray(p.ids)) continue;
    const k = `${p.lat},${p.lon}`, o = by.get(k);
    if (!o) { by.set(k, p); continue; }
    const late = num(p.t) >= num(o.t) ? p : o, done = [o.done, p.done].filter((d): d is number => typeof d === 'number');
    by.set(k, { ...o, ...late, ids: union(o.ids, p.ids), ...(done.length ? { done: Math.min(...done) } : {}) });
  }
  const pals = new Map<string, { id: string; t: number }>();
  for (const f of [...arr<{ id: string; t: number }>(t.friends), ...arr<{ id: string; t: number }>(m.friends)]) { const o = f?.id ? pals.get(f.id) : undefined; if (f?.id && (!o || (num(f.t) && (!num(o.t) || num(f.t) < num(o.t))))) pals.set(f.id, f); }
  return { all, ...(pals.size ? { friends: [...pals.values()].sort((p, q) => num(q.t) - num(p.t) || (p.id < q.id ? -1 : 1)).slice(0, 150) } : {}), places: [...by.values()].sort((p, q) => num(q.t) - num(p.t) || p.lat - q.lat || p.lon - q.lon).slice(0, 250) };
}

// ---- tags --------------------------------------------------------------------------------------------
interface Geo { la: number; lo: number; ny: number; nx: number; nz: number }
/** a tag is the same one if it's within a metre or so on a wall that faces the same way */
function geo(m: Obj, t: Obj): Obj {
  const out = arr<Geo>(t.tags).slice(), cell = 2e-5, at = new Map<string, Geo[]>(), c = (v: number) => Math.floor(v / cell);
  const put = (g: Geo) => { const k = `${c(g.la)},${c(g.lo)}`, l = at.get(k); if (l) l.push(g); else at.set(k, [g]); };
  const had = (g: Geo) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of at.get(`${c(g.la) + i},${c(g.lo) + j}`) ?? []) {
      if (Math.abs(o.la - g.la) < 1.3e-5 && Math.abs(o.lo - g.lo) < 1.3e-5 && o.nx * g.nx + o.ny * g.ny + o.nz * g.nz > 0.8) return true;
    }
    return false;
  };
  out.forEach(put);
  for (const g of arr<Geo>(m.tags)) if (g && !had(g)) { out.push(g); put(g); }
  return { v: 1, tags: out };
}
/** one square's walls: which spots are done, by where they are */
function walls(b: Obj, m: Obj, t: Obj): Obj {
  const alike = m.layout === t.layout;
  // (an old save numbers its spots, against one layout of them)
  if (!Array.isArray(m.at) || !Array.isArray(t.at)) return alike ? { ...t, ...m, tagged: union(arr(t.tagged), arr(m.tagged)) } : Array.isArray(t.at) ? t : m;
  return { ...m, at: union(arr<string>(t.at), arr<string>(m.at)), tagged: alike ? union(arr(t.tagged), arr(m.tagged)) : m.tagged, held: pick(b.held, m.held, t.held) };
}
function wallList(m: Obj, t: Obj): Obj {
  const out: Obj = { ...t };
  for (const [k, v] of Object.entries(m)) {
    const p = obj(v), q = obj(out[k]);
    out[k] = out[k] ? { ...q, ...(num(p.t) >= num(q.t) ? p : q), done: Math.max(num(p.done), num(q.done)), t: Math.max(num(p.t), num(q.t)) } : v;
  }
  return out;
}

interface Fav { lat: number; lon: number; name: string; place?: string }
const fav = (f: Fav) => `${num(f?.lat).toFixed(5)},${num(f?.lon).toFixed(5)}`;
interface Route { id: string; t0: number; dist: number }

/** one key's worth */
function one(key: string, b: unknown, m: unknown, t: unknown): unknown {
  if (m === undefined) return t;
  if (key === 'celplanet.progress') return progress(b, m, t, false);
  if (key === 'celplanet-favs') return byKey(arr<Fav>(b), arr<Fav>(m), arr<Fav>(t), fav).slice(0, 40);
  if (key === 'celplanet.routes') return byKey(arr<Route>(b), arr<Route>(m), arr<Route>(t), (r) => String(r?.id), (_, x, y) => (num(x.dist) >= num(y.dist) ? x : y), () => false).sort((p, q) => num(q.t0) - num(p.t0)).slice(0, 8);
  if (t === undefined) return m;
  if (key === 'celplanet.guide') return guide(obj(m), obj(t));
  if (key === 'celplanet.tags.geo') return geo(obj(m), obj(t));
  if (key === 'celplanet.walls') return wallList(obj(m), obj(t));
  if (key.startsWith('celplanet.walls2.')) return walls(obj(b), obj(m), obj(t));
  if (key.startsWith('celplanet.flair.')) {
    const have = union(arr<string>(obj(t).have), arr<string>(obj(m).have));
    return { have, wear: arr<string>(pick(b === undefined ? undefined : obj(b).wear, obj(m).wear, obj(t).wear)) };
  }
  if (key === 'celplanet.photos') {
    // (the ones you're still looking for: till they're found, or given up, on either)
    const done = union(arr<string>(obj(t).done), arr<string>(obj(m).done)).slice(-400), had = new Set(done), now = (v: unknown) => arr<{ id: string }>(obj(v).now).filter((n) => n && typeof n.id === 'string');
    return { done, now: byKey(now(b), now(m), now(t), (n) => n.id, (_, x) => x, () => false).filter((n) => !had.has(n.id)).slice(-60) };
  }
  // (setting by setting: one changed here goes there)
  if (key === 'celplanet.prefs') { const o: Obj = {}; for (const k of new Set([...Object.keys(obj(t)), ...Object.keys(obj(m))])) o[k] = pick(obj(b)[k], obj(m)[k], obj(t)[k]); return o; }
  if (key === 'celplanet.locals' || key === 'cel.secrets') return union(arr<string>(t), arr<string>(m)).slice(-400);
  return pick(b, m, t);
}

/** `mine` and `theirs` as one, given what `mine` was when they last met */
export function merge(base: Save, mine: Save, theirs: Save): Save {
  const out: Save = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = one(k, base[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
  return out;
}

/**
 * The same, for a device that's synced before but not with this save: one that was started afresh from
 * another device it had synced with (the old one deleted, or a new account). What they had in common
 * isn't added twice, nothing here comes out as less than it was, and nothing counts as taken away.
 */
export function rejoin(base: Save, mine: Save, theirs: Save): Save {
  const P = 'celplanet.progress', out = merge({}, mine, theirs);
  if (mine[P] !== undefined && theirs[P] !== undefined) out[P] = progress(base[P], mine[P], theirs[P], true);
  return out;
}

/** as much of a save as `merge` needs to know of the last one: what adds up, and what can be taken away or changed */
export function digest(s: Save): Save {
  const out: Save = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'celplanet.progress') out[k] = recs(v).map((r) => ({ at: r.at, style: r.style, power: { points: r.power.points, earned: r.power.earned, ladders: r.power.ladders, owned: [] } }));
    else if (k === 'celplanet-favs' || k === 'celplanet.tag' || k === 'celplanet.prefs') out[k] = v;
    else if (k === 'celplanet.photos') out[k] = { now: arr<{ id: string }>(obj(v).now).map((n) => ({ id: n?.id })) };
    // (a route is known by its number)
    else if (k === 'celplanet.routes') out[k] = arr<Route>(v).map((r) => ({ id: r.id }));
    else if (k.startsWith('celplanet.flair.')) out[k] = { wear: obj(v).wear };
    else if (k.startsWith('celplanet.walls2.')) out[k] = { held: obj(v).held };
  }
  return out;
}
