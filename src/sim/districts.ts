import type { MapData, Place } from '../geo/mapdata';
import type { Actor, Session } from '../game/session';

// Which neighbourhood you're in: district names are points on the map (place=neighbourhood,
// quarter, suburb…), so the district at a spot is the nearest of them, taken at the finest level
// the map has around here. Cross into another and its name comes up as a title card.

const FINE = /^(neighbourhood|quarter|city_block)$/, MID = /^(suburb|borough)$/;
/** past this a name on the map is somewhere else's (the next island over, say) */
const REACH = 1500, REACH_MID = 3000;

export class Districts implements Actor {
  private list: Place[];
  private cur: Place | null = null;
  private t = 0;
  constructor(md: MapData, private onEnter: (p: Place, first: boolean) => void) {
    const fine = md.places.filter((p) => FINE.test(p.kind)), mid = md.places.filter((p) => MID.test(p.kind));
    // a level only counts when a few of its names sit in or near the square
    const near = (l: Place[]) => l.filter((p) => Math.abs(p.x) < md.half + 600 && Math.abs(p.z) < md.half + 600).length;
    this.list = near(fine) >= 2 ? fine : near(mid) >= 2 ? mid : md.places.filter((p) => !FINE.test(p.kind) && !MID.test(p.kind));
  }
  get current() { return this.cur; }
  /** what a place in the square is called */
  nearest(x: number, z: number) { let b: Place | null = null, d = REACH; for (const p of this.list) { const e = Math.hypot(p.x - x, p.z - z); if (e < d) { d = e; b = p; } } return b?.name ?? ''; }
  update(dt: number, s: Session) {
    if (!this.list.length) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    const P = s.player.pos;
    let best: Place | null = null, bd = Infinity;
    for (const p of this.list) { const d = Math.hypot(p.x - P.x, p.z - P.z); if (d < bd) { bd = d; best = p; } }
    if (!best || best === this.cur || bd > (MID.test(best.kind) ? REACH_MID : REACH)) return;
    // hysteresis: only switch once clearly nearer the new one, so the border doesn't flicker
    const dc = this.cur ? Math.hypot(this.cur.x - P.x, this.cur.z - P.z) : Infinity;
    if (this.cur && bd > dc - 25) return;
    const first = !this.cur;
    this.cur = best;
    this.onEnter(best, first);
  }
}
