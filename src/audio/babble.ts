import type { AudioEngine } from './engine';

// What the townsfolk say. Nobody speaks a real language: each voice is a bag of single syllables cut
// from people talking nonsense (tools/build_voices.py), and a line is a handful of them in a row with
// a tune over the top, quick and sing-song, so you can hear that it's a question, a grumble or a
// long story without there being a word in it. A person always has the same voice, pitch and pace,
// and a pet phrase of their own that turns up in what they say.

export type VoiceName = 'boffin' | 'mumble' | 'chatty' | 'sprout' | 'gravel' | 'wired';
export const VOICES: VoiceName[] = ['boffin', 'mumble', 'chatty', 'sprout', 'gravel', 'wired'];

/** how a line's meant */
export type Mood = 'hey' | 'tell' | 'ask' | 'reply' | 'speech' | 'cheer' | 'yelp' | 'grumble' | 'thanks' | 'laugh' | 'hmm';

/** someone who talks */
export interface Speaker { x: number; y: number; z: number; voice: VoiceName; /** which one of the people with that voice */ who: number; /** goes up while they're at it (0..1): nod along */ talk?: number }

interface Manner {
  /** syllables a second, and how far the tune ranges (semitones) */
  pace: number; range: number;
  /** how far a syllable slides, how often one's a big swoop, how often they trip over a syllable or giggle */
  slide: number; swoop: number; trip: number; giggle: number;
  gain: number;
}
const MANNERS: Record<VoiceName, Manner> = {
  boffin: { pace: 7.6, range: 6.2, slide: 2.6, swoop: 0.28, trip: 0.2, giggle: 0.3, gain: 0.95 },
  mumble: { pace: 4.4, range: 2, slide: 0.8, swoop: 0.05, trip: 0.08, giggle: 0.05, gain: 1 },
  chatty: { pace: 6.0, range: 3.6, slide: 1.4, swoop: 0.12, trip: 0.06, giggle: 0.14, gain: 0.95 },
  sprout: { pace: 6.8, range: 4.6, slide: 2, swoop: 0.2, trip: 0.14, giggle: 0.28, gain: 1.05 },
  gravel: { pace: 5.0, range: 3.4, slide: 1.8, swoop: 0.14, trip: 0.1, giggle: 0.16, gain: 0.95 },
  // two or three notes, dead in tune, and no sliding about
  wired: { pace: 6.6, range: 4, slide: 0, swoop: 0.06, trip: 0.2, giggle: 0, gain: 0.8 },
};

interface Way { /** syllables, least and most */ n: [number, number]; /** the tune, over the line (0..1 → -1..1) */ tune: (u: number) => number; /** where the last one slides to (semitones) */ end: number; pace: number; gain: number; /** syllables between breaths */ phrase?: number; /** starts with their pet phrase */ pet: number }
const WAYS: Record<Mood, Way> = {
  hey: { n: [2, 4], tune: (u) => 0.2 + 0.9 * Math.sin(u * Math.PI * 0.8), end: 3, pace: 0.95, gain: 1.1, pet: 0.75 },
  tell: { n: [6, 13], tune: (u) => 0.5 - u * 0.9, end: -3, pace: 1, gain: 0.9, phrase: 5, pet: 0.3 },
  ask: { n: [4, 8], tune: (u) => -0.35 + 1.5 * u * u, end: 6, pace: 1.05, gain: 1, pet: 0.2 },
  reply: { n: [2, 6], tune: (u) => 0.4 - u, end: -2, pace: 1, gain: 0.9, pet: 0.25 },
  speech: { n: [10, 18], tune: (u) => -0.3 + u, end: 4, pace: 0.86, gain: 1.35, phrase: 4, pet: 0.4 },
  cheer: { n: [2, 5], tune: (u) => 0.5 + u * 0.7, end: 5, pace: 1.2, gain: 1.25, pet: 0.5 },
  yelp: { n: [1, 3], tune: (u) => 1.5 - u, end: -5, pace: 1.4, gain: 1.2, pet: 0 },
  grumble: { n: [4, 9], tune: (u) => -0.6 - 0.3 * u, end: -4, pace: 1.15, gain: 0.85, pet: 0.1 },
  thanks: { n: [3, 5], tune: (u) => Math.cos(u * Math.PI * 1.6) * 0.9, end: 2, pace: 1, gain: 1.05, pet: 0.6 },
  laugh: { n: [0, 0], tune: () => 0.4, end: 0, pace: 1, gain: 1, pet: 0 },
  hmm: { n: [1, 2], tune: () => -0.7, end: 4, pace: 0.6, gain: 0.8, pet: 0 },
};

/** one syllable of a line: which, when (s from the start), what it's played at (and slides to), how loud */
export interface Note { i: number; at: number; from: number; to: number; dur: number; gain: number }

/** a number from two others, the same every time (0..1) */
const hash = (a: number, b: number) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const semi = (s: number) => Math.pow(2, s / 12);

/**
 * Makes up a line: `cuts` is the voice's syllables ([start, length] each), `who` the person saying it.
 * Nothing here touches the sound system.
 */
export function makeUp(voice: VoiceName, who: number, mood: Mood, cuts: [number, number][], rnd: () => number = Math.random): Note[] {
  const M = MANNERS[voice], W = WAYS[mood], N = cuts.length, out: Note[] = [];
  const own = (hash(who, 1) - 0.5) * (voice === 'wired' ? 6 : 4.4), pace = M.pace * W.pace * (0.9 + 0.2 * hash(who, 2));
  // not everyone uses every sound: two thirds of them, which gives each their own accent
  const mine = cuts.map((_, i) => i).filter((i) => hash(who, 40 + i) < 0.68);
  const bag = mine.length > 5 ? mine : cuts.map((_, i) => i);
  let last = -1;
  const any = () => { let i = last; for (let k = 0; k < 6 && i === last; k++) i = bag[Math.floor(rnd() * bag.length)]; return (last = i); };
  let at = 0;
  const say = (i: number, tune: number, slide: number, gain: number, hurry = 1) => {
    let a = own + tune, b = a + slide;
    if (voice === 'wired') { a = b = own + [-5, 0, 0, 2, 7][Math.max(0, Math.min(4, Math.round(tune / 2.2) + 2))]; }
    const from = semi(a), to = semi(b), len = cuts[i][1] / ((from + to) / 2);
    // a beat each, give or take, but never on top of one another
    const beat = (1 / pace) * hurry * (0.82 + rnd() * 0.36), dur = Math.min(len, beat * 1.7);
    out.push({ i, at, from, to, dur, gain: gain * M.gain * W.gain });
    at += Math.max(beat * 0.8, dur * 0.9);
  };
  const giggle = (from: number) => {
    // he-he-he: one short sound over and over, running down
    const s = bag.reduce((m, i) => (cuts[i][1] < cuts[m][1] ? i : m), bag[Math.floor(hash(who, 3) * bag.length)]), n = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) say(s, from - k * 0.9 + (k % 2) * 0.8, -1.5, 0.85 - k * 0.07, 0.72);
  };
  if (mood === 'laugh') { giggle(3 + rnd() * 2); return out; }

  const n = W.n[0] + Math.floor(rnd() * (W.n[1] - W.n[0] + 1));
  const pet = rnd() < W.pet ? 2 + Math.floor(hash(who, 4) * 2) : 0;
  let breath = W.phrase ? W.phrase + Math.floor(rnd() * 3) - 1 : 99;
  for (let k = 0; k < n; k++) {
    const u = n > 1 ? k / (n - 1) : 0.5, end = k === n - 1;
    const i = k < pet ? bag[Math.floor(hash(who, 5 + k) * bag.length)] : any();
    const stop = !end && --breath === 0;
    // up and down on alternate beats, over the line's own shape
    const lilt = (k % 2 ? -0.4 : 0.35) + (rnd() - 0.5) * 0.7;
    const swoop = !end && rnd() < M.swoop ? (rnd() < 0.6 ? 1 : -1) * (4 + rnd() * 3) : 0;
    const slide = end ? W.end * (0.5 + M.slide * 0.3) : stop ? 2.5 * Math.min(1, M.slide) : swoop || (rnd() - 0.5) * 2 * M.slide;
    const tune = (W.tune(u) + lilt * 0.6) * M.range * 0.75;
    // tripping over it: b-b-ba
    if (!end && rnd() < M.trip) { const m = 1 + Math.floor(rnd() * 2); for (let q = 0; q < m; q++) { say(i, tune, 0, 0.8, 0.6); out[out.length - 1].dur = Math.min(out[out.length - 1].dur, 0.075); at = out[out.length - 1].at + 0.085; } }
    say(i, tune, slide, (k % 2 ? 0.85 : 1) * (0.9 + rnd() * 0.2), end ? 1.35 : swoop ? 1.2 : 1);
    if (stop) { at += 0.12 + rnd() * 0.2; breath = W.phrase! + Math.floor(rnd() * 3) - 1; }
  }
  if ((mood === 'tell' || mood === 'cheer' || mood === 'hey' || mood === 'thanks') && rnd() < M.giggle * 0.6) { at += 0.09; giggle(1 + rnd() * 3); }
  return out;
}

/** a voice in use: its place in the mix, and what it's in the middle of */
interface Mouth { level: GainNode; far: BiquadFilterNode; pan: StereoPannerNode; by: Speaker | null; notes: Note[]; t0: number; end: number; srcs: AudioBufferSourceNode[]; reach: number }

/** the most people you hear at once */
const MOUTHS = 3;

export class Babble {
  private bufs: Partial<Record<VoiceName, AudioBuffer>> = {};
  private cuts: Partial<Record<VoiceName, [number, number][]>> = {};
  private mouths: Mouth[] = [];
  private loading: Promise<void> | null = null;
  on = true;

  constructor(private eng: AudioEngine) {}

  /** fetch the voices (once; quietly, after the game's going: people are just silent till they're here) */
  load(): Promise<void> {
    return this.loading ??= (async () => {
      const base = 'voices/';
      const list = await this.eng.sampleJson<Record<VoiceName, [number, number][]>>(`${base}voices.json`);
      for (const v of VOICES) {
        if (!list[v]) continue;
        this.bufs[v] = await this.eng.sample({ file: `${base}${v}.wav`, opus: `${base}${v}.opus` });
        this.cuts[v] = list[v];
      }
    })().catch((e) => { this.loading = null; console.warn('voices unavailable', e); });
  }

  /** the buffers and cuts, for rendering a line somewhere else (tests) */
  voice(v: VoiceName) { return this.bufs[v] && { buf: this.bufs[v]!, cuts: this.cuts[v]! }; }

  /** let them be heard over your own tape for as long as they're speaking to you */
  listen(d: number) { this.eng.duck(0.45, d * 2.2); }

  /** is anyone talking (this one, if given)? */
  busy(by?: Speaker) { const t = this.eng.ctx.currentTime; return this.mouths.some((m) => m.by && m.end > t && (!by || m.by === by)); }

  /** say something; returns how long it'll take (0: nobody heard) */
  say(by: Speaker, mood: Mood, o: { /** how far off you can still hear it (m) */ reach?: number; /** cut in on somebody else if there's no room */ push?: boolean } = {}): number {
    const eng = this.eng, c = eng.ctx, buf = this.bufs[by.voice], cuts = this.cuts[by.voice];
    if (!this.on || eng.muted || c.state !== 'running' || !buf || !cuts) return 0;
    const now = c.currentTime;
    let m = this.mouths.find((q) => q.by === by) ?? this.mouths.find((q) => !q.by || q.end <= now);
    if (!m && this.mouths.length < MOUTHS) this.mouths.push(m = this.mouth());
    if (!m) { if (!o.push) return 0; m = this.mouths.reduce((a, b) => (b.t0 < a.t0 ? b : a)); }
    this.hush(m);
    const notes = makeUp(by.voice, by.who, mood, cuts);
    const t0 = now + 0.04, L = notes[notes.length - 1];
    m.by = by; m.notes = notes; m.t0 = t0; m.end = t0 + L.at + L.dur + 0.05; m.reach = o.reach ?? 16;
    m.level.gain.cancelScheduledValues(now); m.level.gain.setValueAtTime(0, now);
    for (const n of notes) {
      const src = c.createBufferSource(), g = c.createGain(), at = t0 + n.at;
      src.buffer = buf;
      src.playbackRate.setValueAtTime(n.from, at);
      if (n.to !== n.from) src.playbackRate.exponentialRampToValueAtTime(n.to, at + n.dur);
      g.gain.setValueAtTime(n.gain, at);
      g.gain.setValueAtTime(n.gain, at + Math.max(0, n.dur - 0.018)); g.gain.linearRampToValueAtTime(0, at + n.dur);
      src.connect(g).connect(m.level);
      src.onended = () => { src.disconnect(); g.disconnect(); };
      src.start(at, cuts[n.i][0]); src.stop(at + n.dur + 0.005);
      m.srcs.push(src);
    }
    this.fresh = true;
    return m.end - now;
  }
  private fresh = false;

  private mouth(): Mouth {
    const c = this.eng.ctx, level = c.createGain(), far = c.createBiquadFilter(), pan = c.createStereoPanner();
    level.gain.value = 0; try { far.frequency.automationRate = 'k-rate'; } catch { /* as it was */ } far.type = 'lowpass'; far.frequency.value = 7000; far.Q.value = 0.4;
    level.connect(far).connect(pan).connect(this.eng.sfx);
    return { level, far, pan, by: null, notes: [], t0: 0, end: 0, srcs: [], reach: 16 };
  }
  private hush(m: Mouth) {
    for (const s of m.srcs) { try { s.stop(); } catch { /* it never started */ } }
    m.srcs.length = 0; if (m.by) m.by.talk = 0; m.by = null;
  }

  /** each frame: `where` gives how far off someone is (m) and which side (-1..1) */
  update(where: (s: Speaker) => { d: number; side: number }) {
    const t = this.eng.ctx.currentTime, first = this.fresh; this.fresh = false;
    for (const m of this.mouths) {
      if (!m.by) continue;
      if (t >= m.end) { m.srcs.length = 0; m.by.talk = 0; m.by = null; continue; }
      const { d, side } = where(m.by), k = Math.max(0, 1 - d / m.reach), T = first ? 0.005 : 0.07;
      m.level.gain.setTargetAtTime(LOUD * Math.pow(k, 1.4), t, T);
      m.pan.pan.setTargetAtTime(side * 0.8, t, T);
      m.far.frequency.setTargetAtTime(1400 + 6500 * k, t, T);
      // mouths open on the syllables
      const s = t - m.t0; let open = 0;
      for (const n of m.notes) if (s >= n.at && s < n.at + n.dur) { open = Math.sin(((s - n.at) / n.dur) * Math.PI) * Math.min(1, n.gain); break; }
      m.by.talk = open;
    }
  }

  /** everyone stops (leaving, or switched off) */
  quiet() { for (const m of this.mouths) this.hush(m); }
}
/** beside you, a few dB under the music */
const LOUD = 2.1;
