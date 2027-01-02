import type { PowerId, PowerTrade } from './powers';
import type { Patch } from './uncover';
import type { Mate, Owed } from './recruits';

// What you've earned, kept between visits: tagging points, power-ups traded for, ladders, cans and
// style. A square mile is cut round wherever you picked, and two picks of the same place are seldom
// quite the same point, so a save is kept with where it was made and covers any square centred
// within half a mile of there.

const KEY = 'celplanet.progress', REACH = 805, MAX = 300;

type Pack = ReturnType<PowerTrade['pack']>;
interface Saved {
  /** the squares it covers: their centres */
  at: [lat: number, lon: number][];
  power: Pack; cans: number; style: number; best: number;
  /** how much of the street map has been uncovered: a patch for each square played */
  map?: Patch[];
  /** who rides with you here, and the favour you're in the middle of (recruits.ts) */
  crew?: Mate[]; favour?: Owed | null;
  /** where you left off: how high above the ground that was, which way you faced, and whether your blades were off; and the flag you'd put down */
  spot?: { la: number; lo: number; h: number; yaw: number; foot?: boolean }; way?: { la: number; lo: number } | null;
  /** when it was last played */
  t: number;
}

export const apart = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const dLon = ((bLon - aLon + 540) % 360) - 180;
  return Math.hypot((bLat - aLat) * 110574, dLon * 111320 * Math.cos((aLat * Math.PI) / 180));
};
const num = (v: unknown, or = 0) => (typeof v === 'number' && isFinite(v) ? v : or);

/** a record as it should be, whatever was in the store; null if it's no record at all */
function tidy(s: Partial<Saved> | null): Saved | null {
  const p = s?.power;
  if (!s || !Array.isArray(s.at) || !s.at.length || !p || !Array.isArray(p.owned)) return null;
  return {
    at: s.at.filter((c) => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1])), t: num(s.t), cans: num(s.cans, 3), style: num(s.style), best: num(s.best),
    map: Array.isArray(s.map) ? s.map.filter((m) => m && isFinite(m.lat) && isFinite(m.lon) && typeof m.b === 'string') : undefined,
    crew: Array.isArray(s.crew) ? s.crew.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string' && /^[\p{L}\p{N}]{1,14}$/u.test(m.name) && typeof m.crew === 'string' && m.look && typeof m.look === 'object').slice(0, 40) : undefined,
    favour: s.favour && typeof s.favour.id === 'string' ? s.favour : undefined,
    spot: s.spot && [s.spot.la, s.spot.lo, s.spot.h, s.spot.yaw].every((v) => typeof v === 'number' && isFinite(v)) ? s.spot : undefined, way: s.way && isFinite(s.way.la) && isFinite(s.way.lo) ? s.way : undefined,
    power: {
      points: num(p.points), earned: num(p.earned), owned: p.owned, equipped: Array.isArray(p.equipped) ? p.equipped : [],
      ladders: num(p.ladders), superCharge: num(p.superCharge), magCharge: num(p.magCharge), rocketCharge: num(p.rocketCharge),
    },
  };
}

function read(): Saved[] {
  try { const l = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(l) ? l.map(tidy).filter((s): s is Saved => !!s) : []; } catch { return []; }
}

/** two saves that turn out to overlap (you've now played the square between them): both count */
function merge(a: Saved, b: Saved): Saved {
  const both = (x: PowerId[], y: PowerId[]) => [...new Set([...x, ...y])];
  const [p, q] = [a.power, b.power];
  const late = a.t >= b.t ? a : b;
  return {
    spot: late.spot, way: late.way,
    at: [...a.at, ...b.at], t: Math.max(a.t, b.t), cans: Math.max(a.cans, b.cans), style: a.style + b.style, best: Math.max(a.best, b.best),
    crew: a.crew || b.crew ? [...(a.crew ?? []), ...(b.crew ?? []).filter((m) => !a.crew?.some((o) => o.id === m.id))] : undefined, favour: a.favour ?? b.favour,
    map: a.map || b.map ? [...(a.map ?? []), ...(b.map ?? [])] : undefined,
    power: {
      points: p.points + q.points, earned: p.earned + q.earned, owned: both(p.owned, q.owned), equipped: both(p.equipped, q.equipped), ladders: p.ladders + q.ladders,
      superCharge: Math.max(p.superCharge, q.superCharge), magCharge: Math.max(p.magCharge, q.magCharge), rocketCharge: Math.max(p.rocketCharge, q.rocketCharge),
    },
  };
}

/** everybody who's ever joined you, whichever square it was in */
export const everyMate = (): Mate[] => read().flatMap((s) => s.crew ?? []);

export class Progress {
  /** what was kept for this square, if anything */
  readonly had: Saved | null;
  private at: Saved['at'];
  private last = '';
  /** who was riding with you when last heard (the square may be half taken down by the last save) */
  private crew: { crew?: Mate[]; favour?: Owed | null };
  private asked = false;
  /** the browser wouldn't keep it (private browsing, or full) */
  onFail: (() => void) | null = null;

  constructor(lat: number, lon: number) {
    const here = read().filter((s) => this.covers(s, lat, lon));
    this.had = here.length ? here.reduce(merge) : null;
    this.at = this.had?.at.slice() ?? []; this.crew = { crew: this.had?.crew, favour: this.had?.favour };
    if (!this.at.some(([a, o]) => apart(a, o, lat, lon) < 100)) this.at.push([lat, lon]);
  }
  private covers(s: Saved, lat: number, lon: number) { return s.at.some(([a, o]) => apart(a, o, lat, lon) < REACH); }

  /** `off`: you're stopping (or might be): where you are is worth writing down, too */
  save(now: { power: Pack; cans: number; style: number; best: number; map?: Patch; crew?: Mate[]; favour?: Owed | null; spot?: Saved['spot']; way?: Saved['way'] }, off = false) {
    if ('crew' in now) this.crew = { crew: now.crew, favour: now.favour }; now = { ...now, ...this.crew };
    // (the charges creep up by themselves: not worth writing for)
    const mark = JSON.stringify([{ ...now.power, superCharge: 0, magCharge: 0, rocketCharge: 0 }, now.cans, now.style, now.map?.b, now.crew?.map((m) => [m.id, m.on]), now.favour, now.way, off && now.spot]);
    if (mark === this.last) return;
    this.last = mark;
    try {
      // everyone else's, with this one in place of whatever it grew from
      const rest = read().filter((s) => !s.at.some(([a, o]) => this.at.some(([b, u]) => a === b && o === u)));
      // (this square's own patch of the map, and those of the ones that overlap it)
      const map = now.map ? [now.map, ...(this.had?.map ?? []).filter((m) => m.lat !== now.map!.lat || m.lon !== now.map!.lon)].slice(0, 9) : this.had?.map;
      const all = [{ at: this.at, ...now, map, t: Date.now() }, ...rest].sort((a, b) => b.t - a.t).slice(0, MAX);
      localStorage.setItem(KEY, JSON.stringify(all));
      // ask the browser not to clear it when it wants the space
      if (!this.asked) { this.asked = true; void navigator.storage?.persist?.(); }
    } catch { this.onFail?.(); this.onFail = null; }
  }
}
