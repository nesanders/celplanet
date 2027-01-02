// Steady frames: phones vary tenfold in GPU, so rather than guess, watch the frame time.
//
// First trade pixels for smoothness: below ~48 fps the drawing buffer shrinks (towards 60% of the base
// ratio); after a few seconds of steady full frame rate it creeps back up, a little past the base where
// the screen is sharp enough to show it. A size that turned out too much is remembered, so it doesn't
// keep climbing into the same wall. If shrinking doesn't speed things up (the CPU is the limit, not the
// pixels) it puts the pixels back and leaves them alone for a while. A frame that was as long as this thread
// took over it isn't the pixels' doing in the first place, and a few frames that stuck say nothing of the rest.
//
// Then trade rate for evenness: a device that makes 42 frames a second on a 60 Hz screen shows some for
// one refresh and some for two, which looks worse than an even 30; the same goes for 90 on a 120 Hz one.
// So when it's well short of the screen's rate, it draws on every second (third...) refresh instead,
// and tries the faster rate again now and then.

/** seconds of frames judged at a time */
const WINDOW = 0.75;

export class DynRes {
  pr: number;
  /** ms between the screen's refreshes, and how many of them each frame is shown for */
  period = 1000 / 60;
  every = 1;
  private acc = 0;
  private frames = 0;
  /** how long each frame of this lot was, and how long this thread alone would have made it, ms */
  private took = new Float32Array(200); private ours = new Float32Array(200); private busy = 0;
  private fast = 0;
  private slow = 0;
  private settle = 2;
  private noRaise = 0;
  private noDrop = 0;
  private dropFrom: { pr: number; ms: number } | null = null;
  private backoff = 20;
  /** too many pixels, last time: no further than this for a while */
  private top = Infinity;
  private topT = 0;
  private topBack = 30;
  private climbed: number | null = null;
  /** trying the faster rate again */
  private trial = false;
  private trialIn = 0;
  private trialBack = 15;
  private gaps = new Float32Array(48);
  private sorted = new Float32Array(48);
  private n = 0;
  private lastTick = 0;
  private owed = 0;

  /** `most`: no more frames a second than this (a phone that draws 120 is soon hot, and then slow) */
  constructor(private minPR: number, private maxPR: number, private basePR: number, private most = 1000) { this.pr = basePR; }
  private get least() { return Math.max(1, Math.round(1000 / this.most / this.period)); }

  /** new limits (quality changed, screen moved) and start over from `base` */
  reset(minPR: number, maxPR: number, base: number) {
    this.minPR = minPR; this.maxPR = maxPR; this.pr = this.basePR = base;
    this.every = this.least; this.trial = false; this.trialBack = 15; this.top = Infinity; this.topBack = 30; this.climbed = null;
    this.acc = 0; this.frames = 0; this.busy = 0; this.fast = 0; this.slow = 0; this.settle = 2; this.noRaise = 0; this.noDrop = 0; this.dropFrom = null; this.backoff = 20;
  }

  /** after a load or pause: the next couple of seconds aren't typical */
  hold(secs = 2) { this.settle = Math.max(this.settle, secs); this.acc = 0; this.frames = 0; this.busy = 0; this.lastTick = 0; }

  /** each time the screen's ready for a frame, `since` ms after the last one drawn: is it too soon for another? */
  early(now: number, since: number) {
    const gap = now - this.lastTick;
    if (this.lastTick && gap > 2 && gap < 100) {
      this.gaps[this.n++ % 48] = gap;
      if (this.n >= 48 && this.n % 24 === 0) {
        this.sorted.set(this.gaps); this.sorted.sort();
        // the shortest there are plenty of. (Only ever a faster screen than was thought: longer ones may
        // just be slow frames, and on a slower screen it comes to showing each for two of the old)
        let g = 0, k = 0;
        for (const x of this.sorted) if (Math.abs(x - this.sorted[12]) < 0.8) { g += x; k++; }
        g /= k;
        if (k >= 12 && g < this.period * 0.95) { const was = this.period * this.every; this.period = g; this.every = this.every > 1 ? Math.max(this.least, Math.round(was / g)) : this.least; this.slow = 0; }
      }
    }
    this.lastTick = now;
    return this.every > 1 && since < (this.every - 0.5) * this.period;
  }

  /** The time to move things on by for a frame `raw` s after the last: a browser's clock wavers about when
   *  the screen really shows it, and so would everything that moves. (It comes out even over time.) */
  even(raw: number) {
    const p = this.period / 1000, n = Math.round(raw / p), off = raw - n * p;
    if (n < 1 || n > 4 || Math.abs(off) > p * 0.2) { this.owed = 0; return raw; }
    this.owed += off;
    const pay = this.owed * 0.1; this.owed -= pay;
    return n * p + pay;
  }

  /** feed each played frame's length (seconds) and how long this thread worked on it (ms); true when the ratio changed */
  update(dt: number, busy = 0): boolean {
    // a hitch (a load, a tab switch) says nothing about the steady rate
    if (dt > 0.25) { this.hold(0.5); return false; }
    this.noRaise -= dt; this.noDrop -= dt; this.trialIn -= dt;
    if ((this.topT -= dt) <= 0) this.top = Infinity;
    if (this.settle > 0) { this.settle -= dt; return false; }
    const i = Math.min(this.frames, 199), p = this.period;
    this.took[i] = dt * 1000; this.ours[i] = Math.max(this.every, Math.ceil((busy + 1.5) / p)) * p;
    this.acc += dt; this.frames++; this.busy += busy;
    if (this.acc < WINDOW) return false;
    const n = Math.min(this.frames, 200), ms = middling(this.took, n), here = middling(this.ours, n), work = this.busy / this.frames, pixels = ms > here * 1.12;
    this.acc = 0; this.frames = 0; this.busy = 0;
    const was = this.pr, aim = this.every * this.period, good = aim < 16 ? aim * 1.08 : Math.max(17.6, aim * 1.05);
    const wall = (pr: number) => { this.top = pr; this.topT = this.topBack; this.topBack = Math.min(120, this.topBack * 2); };
    if (this.trial) {
      this.trial = false;
      if (ms > aim * 1.2) { this.every++; this.trialIn = this.trialBack; this.hold(0.3); return false; }
      this.trialBack = 15;
    } else if (this.dropFrom) {
      // did the last drop help? if not, it's not the pixels
      if (ms > this.dropFrom.ms * 0.93) { this.pr = this.dropFrom.pr; this.noDrop = this.noRaise = this.backoff; this.backoff = Math.min(240, this.backoff * 2); }
      else wall(this.pr);
      this.dropFrom = null;
    } else if (this.climbed !== null && ms > good && pixels) {
      // that was one step too far
      this.pr = this.climbed; wall(this.pr); this.noRaise = 8; this.fast = 0;
    } else if (ms > Math.max(21, aim * 1.25) && pixels && this.noDrop <= 0 && this.pr > this.minPR) {
      // pixels go as the square of the ratio: aim for a little under the frame's time, at most a 20% step
      const next = Math.max(this.minPR, this.pr * Math.max(0.8, Math.sqrt(Math.max(18, aim) / ms)));
      this.dropFrom = { pr: this.pr, ms };
      this.pr = next;
      this.noRaise = 8; this.fast = 0;
    } else if (ms < good) {
      const most = Math.min(this.top, aim > 20 ? this.basePR : this.maxPR);
      this.climbed = null;
      if (++this.fast >= 4 && this.noRaise <= 0 && this.pr < most) { this.climbed = this.pr; this.pr = Math.min(most, this.pr * 1.08); this.fast = 0; this.noRaise = 3; this.pr = Math.round(this.pr * 100) / 100; this.hold(0.3); return this.pr !== was; }
    } else this.fast = 0;
    this.climbed = null;
    this.pr = Math.round(this.pr * 100) / 100;
    if (this.pr !== was) { this.slow = 0; this.hold(0.3); return true; }
    // well short of an even rate, and the pixels are done with (or a fast screen: those stay)
    if (ms > aim * 1.38 && aim < 30 && (aim < 14 || this.pr <= this.minPR || this.noDrop > 0 || !pixels)) {
      if (++this.slow >= 3) { this.every++; this.slow = 0; this.trialIn = this.trialBack; this.hold(0.3); }
    } else {
      this.slow = 0;
      if (this.every > this.least && this.trialIn <= 0 && ms < aim * 1.1 && this.pr >= Math.min(this.basePR, this.maxPR) - 0.01 && work < (this.every - 1) * this.period * 0.85) {
        this.every--; this.trial = true; this.trialBack = Math.min(240, this.trialBack * 2); this.hold(0.3);
      }
    }
    return false;
  }
}

/** the average of the middle half of them */
function middling(a: Float32Array, n: number) {
  const l = a.slice(0, n).sort(), lo = Math.floor(n / 4), hi = Math.max(lo + 1, Math.ceil(n * 0.75)); let t = 0;
  for (let i = lo; i < hi; i++) t += l[i];
  return t / (hi - lo);
}
