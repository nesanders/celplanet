// What the loader is waiting for while the map servers are asked for a square, and what the player has
// decided to do about it. fetchOsm (overpass.ts) fills it in and obeys it; the panel on the loading
// screen (src/ui/mapbusy.ts) shows it and passes the choices back.

/** how long to wait for the full map before the quick one takes over */
export const PATIENCE = 120_000;
/** how much longer KEEP WAITING gives it */
export const KEEP_WAITING = 120_000;
/** the panel comes up after this long without an answer: a square that loads at once never shows it */
const SHOW_AFTER = 2_000;
/** the quick map says it's coming this long before it does */
export const WARNING = 20_000;

export class MapWait {
  readonly start = performance.now();
  /** which server is being asked, 1..of (0: between rounds, or none yet) */
  server = 0;
  of = 0;
  /** how many have refused so far, and whether they all have, twice */
  refused = 0;
  exhausted = false;
  /** the quick map: not asked for yet, on its way, here, or not to be had */
  simple: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  /** the quick map is a favourite's own saved copy */
  saved = false;
  /** SKIP was chosen (it may still be downloading) */
  wantsSimple = false;
  /** the answer is in: nothing left to decide */
  done = false;
  /** when the current wait ends (performance.now() time) */
  deadline: number;

  constructor(patience = PATIENCE) { this.deadline = this.start + patience; }

  get elapsed() { return performance.now() - this.start; }
  get left() { return Math.max(0, this.deadline - performance.now()); }
  /** is there anything worth telling the player yet? */
  get show() { return !this.done && this.elapsed > SHOW_AFTER && (this.of > 0 || this.wantsSimple); }
  /** is the quick map about to start by itself? */
  get soon() { return !this.wantsSimple && this.simple !== 'failed' && this.left < WARNING; }

  takeSimple() { this.wantsSimple = true; }
  keepWaiting() { this.wantsSimple = false; this.deadline = performance.now() + KEEP_WAITING; }

  /** time to settle for the quick map? */
  settle(): boolean { return this.wantsSimple || this.left <= 0; }
}
