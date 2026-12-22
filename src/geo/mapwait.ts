// What the loader is waiting for while the map servers are slow or busy, and what the player has
// decided to do about it. fetchOsm (overpass.ts) fills it in and obeys it; the panel on the loading
// screen (src/ui/mapbusy.ts) shows it and passes the choices back.

/** how long to wait for a live answer before the simpler map takes over */
export const PATIENCE = 25_000;
/** how long KEEP WAITING keeps trying before it asks again */
export const KEEP_WAITING = 120_000;
/** the panel comes up after this long without an answer, or once every server has refused */
const SHOW_AFTER = 8_000;
/** every server has refused: at least this long to read the choice before the simple map loads by itself */
const GRACE = 8_000;

export class MapWait {
  readonly start = performance.now();
  /** which server is being asked, 1..of (0: between rounds) */
  server = 0;
  of = 0;
  /** how many have refused so far, and whether the loader has run out of servers to try */
  refused = 0;
  exhausted = false;
  simple: 'loading' | 'ready' | 'failed' = 'loading';
  /** the simple map is a favourite's own saved copy */
  saved = false;
  /** KEEP WAITING was chosen, and its time hasn't run out */
  waiting = false;
  /** it has run out at least once: this is a second (third...) asking */
  again = false;
  /** SKATE THE SIMPLE MAP was chosen (it may still be downloading) */
  wantsSimple = false;
  /** the answer is in: nothing left to decide */
  done = false;
  /** when the current wait ends (performance.now() time) */
  deadline: number;
  private shown = false;
  private graced = false;

  constructor(patience = PATIENCE) { this.deadline = this.start + patience; }

  get elapsed() { return performance.now() - this.start; }
  get left() { return Math.max(0, this.deadline - performance.now()); }
  /** is there anything worth telling the player yet? */
  get show() {
    if (this.done) return false;
    return (this.shown ||= this.elapsed > SHOW_AFTER || (this.of > 0 && this.refused >= this.of));
  }

  takeSimple() { this.wantsSimple = true; }
  keepWaiting() { this.waiting = true; this.wantsSimple = false; this.deadline = performance.now() + KEEP_WAITING; }

  /** every server has been tried, twice: no use sitting out the full wait */
  outOfServers() {
    this.exhausted = true;
    if (this.waiting || this.graced) return;
    this.graced = true;
    this.deadline = Math.min(this.deadline, performance.now() + GRACE);
  }

  /** time to settle for the simple map? (a KEEP WAITING that has run out asks again first) */
  settle(): boolean {
    if (this.wantsSimple) return true;
    if (this.left > 0) return false;
    if (!this.waiting) return true;
    this.waiting = false;
    this.again = true;
    this.graced = true;
    this.deadline = performance.now() + PATIENCE;
    return false;
  }
}
