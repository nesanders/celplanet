import type { AudioEngine, PlayOpts } from './engine';
import { playOn } from './engine';

// The music, mixed down ahead of time. Played live, a tune is hundreds of little sounds a minute,
// each queued by the thread that draws the game and mixed (with its echo and reverb) by the one that
// mustn't be late: on a phone both can be kept waiting, and you hear it. So the next ten seconds or so
// are mixed somewhere else, on a thread of their own with no deadline, into one finished recording;
// all that's left to do on time is to play it. The sequencer plays notes live only until the first
// stretch is ready, or if one ever comes too late.

export interface Note { name: string; at: number; o: PlayOpts }

/** the longest the echo and reverb ring on after the last note */
const RING = 3;
/** getting it ready is done a little at a time (ms) */
const SLICE = 2.5;

export class Stretch {
  buf: AudioBuffer | null = null;
  failed = false;
  private ctx: OfflineAudioContext; private mixer: Record<string, { gain: GainNode }>;
  private i = 0;
  /** the rest of its setting up, one a step */
  private later: (() => void)[] = [];

  /** `len` seconds of `notes`, timed from its start; what rings on past the end is kept, and overlaps the next */
  constructor(private eng: Pick<AudioEngine, 'bank'>, rate: number, private notes: Note[], len: number, bus: (c: BaseAudioContext, out: AudioNode, later: (() => void)[]) => Record<string, { gain: GainNode }>) {
    let end = len;
    for (const n of notes) {
      const b = eng.bank[n.name]; if (!b) continue;
      const whole = (b.duration - (n.o.offset ?? 0)) / (n.o.rate ?? 1), cut = n.o.dur === undefined ? Infinity : n.o.dur + (n.o.release ?? 0.03) * 8;
      end = Math.max(end, n.at + Math.min(whole, cut));
    }
    this.ctx = new OfflineAudioContext(2, Math.ceil((Math.min(end, len + 20) + RING) * rate), rate);
    this.mixer = bus(this.ctx, this.ctx.destination, this.later);
  }

  /** all in place, and being mixed */
  get placed() { return this.i < 0; }

  /** put some more of the notes in place; the mixing starts by itself when they're all in */
  step() {
    if (this.i < 0) return;
    const more = this.later.pop();
    if (more) { more(); return; }
    const t0 = performance.now();
    while (this.i < this.notes.length) {
      const n = this.notes[this.i++], to = this.mixer[n.o.channel ?? '']?.gain;
      if (to) playOn(this.ctx, this.eng.bank[n.name], to, n.at, n.o);
      if ((this.i & 7) === 0 && !document.hidden && performance.now() - t0 > SLICE) return;
    }
    this.i = -1; this.notes = [];
    this.ctx.startRendering().then((b) => { this.buf = b; }, () => { this.failed = true; });
  }
}
