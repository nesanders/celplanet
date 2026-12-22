import { SAMPLE_ROOT, type AudioEngine } from './engine';

/** what a sequencer plays through: the engine itself, or another deck's mixer on top of it */
export type Deck = Pick<AudioEngine, 'ctx' | 'bank' | 'play' | 'setTempo'>;

// A tiny step sequencer / tracker. Songs are written by hand in a compact grid notation
// (see tracks.ts) — composed, not generated.
//
// Grid tokens (one per 16th step, whitespace separated, '|' ignored for readability):
//   drums:   X = accent, x = normal, o = ghost, r = 32nd roll, . = rest
//   notes:   C2 / Eb3 / F#1 ; chords join with '+' (Ab3+C4+Eb4) ; '-' ties the previous note
//            append '!' for accent, '?' for ghost
//   samples: any sample name, optionally '^n' semitone shift, '>m' start m hundredths of a second
//            in (pick a later syllable), '@n' clip to n 32nd notes, and '~n' stutter count:
//            "tsRock@1" is a clipped "r", "tsRock>30@2^5" a later syllable, chopped, a fourth up

export interface PatternDef {
  ch: string; // channel
  sample?: string; // default sample for drum hits / notes
  grid: string;
  gain?: number;
  transpose?: number;
  legato?: boolean; // sustain notes for their tied length
  pan?: number;
  swing?: number;
  /** treat the sample as a loop cut into N equal slices; numeric tokens pick slices */
  slices?: number;
  /** original tempo of a sliced loop: slices are re-pitched to lock to the song tempo */
  srcBpm?: number;
  /** recorded instrument hits (sample tokens) that should follow a section's key change like written notes */
  tonal?: boolean;
}

export interface Section { name: string; bars: number; play: string[]; /** semitones applied to pitched notes (key changes) */ transpose?: number; }

/** The shouts a track lends to the game (tip-off, buckets, dunks…). Each track only uses its own vocal recordings. */
export interface VoxCalls {
  start: string; score: string[]; tag: string; dunk: string[]; oop: string; funkReady: string; funkShot: string;
  callBall: string; oppScore: string; overtime: string; win: [string, string]; lose: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  swing: number; // 0..0.33 of a 16th
  patterns: Record<string, PatternDef>;
  song: Section[];
  loopTo: number; // section index to loop back to
  calls?: VoxCalls;
}

interface Ev { step: number; sample: string; rate: number; vel: number; len: number; stutter: number; slice?: number; pitched?: boolean; /** start offset (s) */ from?: number; /** clip length in 32nd notes */ clip?: number; }
interface Compiled { def: PatternDef; steps: number; events: Ev[][]; }

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midi(tok: string): number | null {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(tok);
  if (!m) return null;
  let n = NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  n += (parseInt(m[3], 10) + 1) * 12;
  return n;
}

function compile(def: PatternDef): Compiled {
  const toks = def.grid.replace(/\|/g, ' ').trim().split(/\s+/);
  const steps = toks.length;
  const events: Ev[][] = Array.from({ length: steps }, () => []);
  let last: Ev[] = [];
  toks.forEach((raw, i) => {
    if (raw === '.') { last = []; return; }
    if (raw === '-') { for (const e of last) e.len += 1; return; }
    let tok = raw;
    let vel = 0.85;
    if (tok.endsWith('!')) { vel = 1; tok = tok.slice(0, -1); }
    else if (tok.endsWith('?')) { vel = 0.45; tok = tok.slice(0, -1); }
    // loop slices: "12", "12~4"
    const sm = def.slices ? /^(\d+)(~(\d+))?$/.exec(tok) : null;
    if (sm) {
      const e: Ev = { step: i, sample: def.sample!, rate: 1, vel, len: 1, stutter: sm[3] ? parseInt(sm[3], 10) : 1, slice: parseInt(sm[1], 10) };
      events[i].push(e); last = [e];
      return;
    }
    // drum shorthand
    if (tok === 'X' || tok === 'x' || tok === 'o' || tok === 'r') {
      const v = tok === 'X' ? 1 : tok === 'x' ? 0.78 : tok === 'o' ? 0.42 : 0.7;
      const e: Ev = { step: i, sample: def.sample!, rate: 1, vel: v, len: 1, stutter: tok === 'r' ? 2 : 1 };
      events[i].push(e); last = [e];
      return;
    }
    const cur: Ev[] = [];
    for (const part of tok.split('+')) {
      const n = midi(part);
      if (n !== null && def.sample) {
        const root = SAMPLE_ROOT[def.sample] ?? 60;
        const rate = Math.pow(2, (n + (def.transpose ?? 0) - root) / 12);
        cur.push({ step: i, sample: def.sample, rate, vel, len: 1, stutter: 1, pitched: true });
      } else {
        // sample token with modifiers
        const m = /^([a-zA-Z0-9]+)(\^(-?\d+))?(>(\d+))?(@(\d+))?(~(\d+))?$/.exec(part);
        if (!m) continue;
        const shift = m[3] ? parseInt(m[3], 10) : 0;
        cur.push({ step: i, sample: m[1], rate: Math.pow(2, shift / 12), vel, len: 1, stutter: m[9] ? parseInt(m[9], 10) : 1,
          from: m[5] ? parseInt(m[5], 10) / 100 : undefined, clip: m[7] ? parseInt(m[7], 10) : undefined });
      }
    }
    events[i].push(...cur);
    last = cur;
  });
  return { def, steps, events };
}

const live = new Set<Sequencer>();
/**
 * Top up every playing sequencer's queue now. Long synchronous work (building a city) calls this
 * between its steps, since the 25 ms timer can't run while the main thread is busy.
 */
export function pumpMusic() { for (const s of live) s.pump(); }

/** how far ahead notes are queued normally, and while a map loads (its steps block for seconds) */
export const LOOKAHEAD = 0.14, LOOKAHEAD_LOADING = 4;
let loading = false;
/** while a map loads, queue seconds of music ahead so the build's long steps don't starve it */
export function musicLoading(on: boolean) { loading = on; if (on) pumpMusic(); }

export class Sequencer {
  track: Track | null = null;
  /** seconds of music queued ahead of the audio clock */
  lookahead = LOOKAHEAD;
  /** queued notes that haven't started yet, so a stop or a new track can cut them */
  private queued: { src: AudioBufferSourceNode; t: number }[] = [];
  private compiled = new Map<string, Compiled>();
  private section = 0;
  private bar = 0;
  private step = 0; // within bar
  private nextTime = 0;
  private timer: number | null = null;
  playing = false;
  /** global step count since start (for stingers quantising to the beat) */
  private abs = 0;
  onBar?: (section: string, bar: number) => void;
  /** optional per-channel mutes (dynamic layering) */
  mutes = new Set<string>();

  constructor(private eng: Deck) {}

  load(track: Track) {
    this.track = track;
    this.compiled.clear();
    for (const [k, def] of Object.entries(track.patterns)) this.compiled.set(k, compile(def));
    this.section = 0; this.bar = 0; this.step = 0; this.abs = 0;
    this.eng.setTempo(track.bpm);
  }

  start(track?: Track) {
    if (track) this.load(track);
    if (!this.track) return;
    this.stop();
    this.playing = true;
    this.nextTime = this.eng.ctx.currentTime + 0.08;
    this.timer = window.setInterval(() => this.tick(), 25);
    live.add(this);
    this.tick();
  }

  /** queue up to the lookahead now (see pumpMusic) */
  pump() { if (this.playing && this.timer !== null) this.tick(); }

  /** freeze in place (the audio clock is suspended too): no scheduler ticks until released */
  hold(on: boolean) {
    if (!this.playing) return;
    if (on) { if (this.timer !== null) clearInterval(this.timer); this.timer = null; }
    else if (this.timer === null) this.timer = window.setInterval(() => this.tick(), 25);
  }

  stop() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
    live.delete(this);
    // notes queued for later don't play on after the music stops (with seconds queued while loading)
    const now = this.eng.ctx.currentTime;
    for (const q of this.queued) if (q.t > now) { try { q.src.stop(); } catch { /* already stopped */ } }
    this.queued = [];
  }

  /** Continuous beat position (quarter notes since start) for syncing animation to the music. */
  get beats(): number {
    if (!this.playing || !this.track) return 0;
    const sinceNext = (this.nextTime - this.eng.ctx.currentTime) / this.stepDur;
    return Math.max(0, (this.abs - sinceNext) / 4);
  }

  /** where playback is: section name, bar within it, and progress through the whole song (0..1) */
  get position() {
    const t = this.track;
    if (!t) return { section: '', bar: 0, bars: 0, songT: 0 };
    const total = t.song.reduce((n, s) => n + s.bars, 0);
    const before = t.song.slice(0, this.section).reduce((n, s) => n + s.bars, 0);
    return { section: t.song[this.section].name, bar: this.bar, bars: t.song[this.section].bars, songT: (before + this.bar + this.step / 16) / total };
  }

  get stepDur() { return 60 / (this.track?.bpm ?? 120) / 4; }

  /** Time of the next beat (quarter note) for quantised stingers. */
  nextBeat(div = 4): number {
    const sd = this.stepDur;
    const toNext = (div - (this.abs % div)) % div;
    return this.nextTime + toNext * sd;
  }

  jumpTo(sectionName: string) {
    if (!this.track) return;
    const i = this.track.song.findIndex((s) => s.name === sectionName);
    if (i >= 0) { this.section = i; this.bar = 0; this.step = 0; }
  }

  /** wind on to the start of a bar, counted from the top of the song (past the end, it goes round its loop) */
  seek(bar: number) {
    const t = this.track;
    if (!t) return;
    let i = 0;
    while (bar >= t.song[i].bars) { bar -= t.song[i].bars; i = i + 1 < t.song.length ? i + 1 : t.loopTo; }
    this.section = i; this.bar = bar; this.step = 0;
  }

  private tick() {
    const t = this.track!;
    const ctx = this.eng.ctx;
    const ahead = ctx.currentTime + (loading ? Math.max(this.lookahead, LOOKAHEAD_LOADING) : this.lookahead);
    // forget the notes that have started
    if (this.queued.length > 256) this.queued = this.queued.filter((q) => q.t > ctx.currentTime);
    // background tabs throttle timers to ~1 s: skip what was missed instead of firing it all at once
    if (this.nextTime < ctx.currentTime - 0.05) {
      while (this.nextTime < ctx.currentTime + 0.02) this.advance();
    }
    while (this.nextTime < ahead) {
      this.schedule(this.nextTime);
      this.advance();
    }
    void t;
  }

  private advance() {
    const t = this.track!;
    this.nextTime += this.stepDur;
    this.abs++;
    this.step++;
    if (this.step >= 16) {
      this.step = 0;
      this.bar++;
      if (this.bar >= t.song[this.section].bars) {
        this.bar = 0;
        this.section++;
        if (this.section >= t.song.length) this.section = t.loopTo;
      }
      this.onBar?.(t.song[this.section].name, this.bar);
    }
  }

  private q(...a: Parameters<AudioEngine['play']>) {
    const src = this.eng.play(...a);
    if (src) this.queued.push({ src, t: a[1] });
  }

  private schedule(time: number) {
    const t = this.track!;
    const sec = t.song[this.section];
    const pos = this.bar * 16 + this.step;
    for (const name of sec.play) {
      const c = this.compiled.get(name);
      if (!c) continue;
      if (this.mutes.has(c.def.ch)) continue;
      const local = pos % c.steps;
      const evs = c.events[local];
      if (!evs.length) continue;
      const swing = (c.def.swing ?? t.swing) * this.stepDur;
      const when = time + (this.step % 2 === 1 ? swing : 0);
      const keyShift = sec.transpose ? Math.pow(2, sec.transpose / 12) : 1;
      for (const e0 of evs) {
        const e = (e0.pitched || (c.def.tonal && e0.slice === undefined)) && keyShift !== 1 ? { ...e0, rate: e0.rate * keyShift } : e0;
        const g = e.vel * (c.def.gain ?? 1);
        if (e.slice !== undefined) {
          const buf = this.eng.bank[e.sample];
          if (!buf) continue;
          const n = c.def.slices!;
          const sliceDur = buf.duration / n;
          const rate = c.def.srcBpm ? t.bpm / c.def.srcBpm : 1;
          const off = (e.slice % n) * sliceDur;
          if (e.stutter > 1) {
            const sub = this.stepDur / e.stutter * (e.stutter > 2 ? 2 : 1);
            for (let k = 0; k < e.stutter; k++) this.q(e.sample, when + k * sub, { rate, gain: g, channel: c.def.ch, offset: off, dur: sub * 0.92, release: 0.006, pan: c.def.pan });
          } else {
            this.q(e.sample, when, { rate, gain: g, channel: c.def.ch, offset: off, dur: Math.min(e.len * this.stepDur, (buf.duration - off) / rate) * 0.98, release: 0.006, pan: c.def.pan });
          }
          continue;
        }
        // a clipped chop is gated to its length with a quick release, so repeats stay crisp
        const clip = e.clip ? e.clip * this.stepDur / 2 : undefined;
        const dur = clip ?? (c.def.legato ? e.len * this.stepDur : undefined);
        const rel = clip ? 0.008 : undefined;
        if (e.stutter > 1) {
          const sub = this.stepDur / e.stutter * (e.stutter > 2 ? 2 : 1);
          for (let k = 0; k < e.stutter; k++) {
            this.q(e.sample, when + k * sub, { rate: e.rate, gain: g * (k === 0 ? 1 : 0.8), channel: c.def.ch, dur: Math.min(sub * 0.95, clip ?? 99), offset: e.from, release: rel, pan: c.def.pan });
          }
        } else {
          this.q(e.sample, when, { rate: e.rate, gain: g, channel: c.def.ch, dur, offset: e.from, release: rel, pan: c.def.pan });
        }
      }
    }
  }

  /** Musical stinger, quantised to the next beat: e.g. vocal shout on a dunk. */
  stinger(samples: { s: string; rate?: number; gain?: number; ch?: string; at?: number }[], quant = 2) {
    if (!this.playing) {
      for (const x of samples) this.eng.play(x.s, this.eng.ctx.currentTime + (x.at ?? 0) * 0.12, { rate: x.rate, gain: x.gain, channel: x.ch ?? 'vox' });
      return;
    }
    const t0 = this.nextBeat(quant);
    for (const x of samples) this.eng.play(x.s, t0 + (x.at ?? 0) * this.stepDur, { rate: x.rate, gain: x.gain, channel: x.ch ?? 'vox' });
  }
}
