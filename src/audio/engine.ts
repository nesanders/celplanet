import { handheld } from '../core/device';
import { buildSampleBank, SampleBank } from './samples';
import { SIDE_D_ROOTS } from './samples4';

export interface Channel {
  gain: GainNode; pan: StereoPannerNode; delay: GainNode; verb: GainNode;
}

export interface PlayOpts {
  rate?: number; gain?: number; pan?: number; dur?: number; channel?: string; offset?: number; release?: number;
}

/** Root note (MIDI) each tonal sample was rendered at. */
export const SAMPLE_ROOT: Record<string, number> = {
  slap: 36, sub: 36, ep: 60, brass: 60, lead: 60, pad: 60, orch: 48, wah: 48, koto: 60, shaku: 72,
  clav: 60, organ: 60, moog: 36, talk: 48,
  ...SIDE_D_ROOTS,
};

export const CHANNELS: Record<string, { gain: number; pan: number; delay: number; verb: number }> = {
  drums: { gain: 0.9, pan: 0, delay: 0, verb: 0.08 },
  perc: { gain: 0.55, pan: 0.25, delay: 0.05, verb: 0.12 },
  bass: { gain: 0.85, pan: 0, delay: 0, verb: 0 },
  keys: { gain: 0.42, pan: -0.2, delay: 0.15, verb: 0.25 },
  brass: { gain: 0.5, pan: 0.15, delay: 0.1, verb: 0.22 },
  lead: { gain: 0.36, pan: 0.1, delay: 0.25, verb: 0.25 },
  guitar: { gain: 0.38, pan: 0.35, delay: 0.1, verb: 0.1 },
  pad: { gain: 0.3, pan: 0, delay: 0, verb: 0.4 },
  vox: { gain: 0.7, pan: 0, delay: 0.22, verb: 0.2 },
  /** chopped vocals kept nearly dry, so 32nd-note gates stay crisp instead of smearing into the delay */
  chop: { gain: 0.7, pan: 0, delay: 0.04, verb: 0.1 },
  fx: { gain: 0.5, pan: 0, delay: 0.2, verb: 0.3 },
};

/** Pin a filter to stereo so mono and stereo sources feeding it don't make it re-configure (and glitch). */
function stereo<T extends AudioNode>(n: T): T { n.channelCount = 2; n.channelCountMode = 'explicit'; return n; }

/** one sound into `dest` at `t` */
export function playOn(c: BaseAudioContext, buf: AudioBuffer | undefined, dest: AudioNode, t: number, o: PlayOpts): AudioBufferSourceNode | undefined {
  if (!buf) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = o.rate ?? 1;
  const g = c.createGain();
  g.gain.value = o.gain ?? 1;
  let tail: AudioNode = g;
  if (o.pan !== undefined && o.pan !== 0) {
    const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p); tail = p;
  }
  src.connect(g);
  tail.connect(dest);
  src.start(t, o.offset ?? 0);
  if (o.dur !== undefined) {
    g.gain.setValueAtTime(o.gain ?? 1, t + o.dur);
    g.gain.setTargetAtTime(0, t + o.dur, o.release ?? 0.03);
    src.stop(t + o.dur + (o.release ?? 0.03) * 8);
  }
  return src;
}

/** a reverb in short slices, one after another, as loud as the browser would make the whole (its `normalize`) */
function slices(ir: AudioBuffer, n: number): AudioBuffer[] {
  const { sampleRate: sr, length: len, numberOfChannels: ch } = ir; let p = 0;
  for (let c = 0; c < ch; c++) for (const x of ir.getChannelData(c)) p += x * x;
  const k = (0.00125 / Math.max(0.000125, Math.sqrt(p / (ch * len)))) * (44100 / sr), out: AudioBuffer[] = [], m = Math.ceil(len / n);
  for (let i = 0; i < len; i += m) {
    const b = new AudioBuffer({ numberOfChannels: ch, length: Math.min(m, len - i), sampleRate: sr });
    for (let c = 0; c < ch; c++) { const d = b.getChannelData(c), s = ir.getChannelData(c); for (let j = 0; j < d.length; j++) d[j] = s[i + j] * k; }
    out.push(b);
  }
  return out;
}

/** the music's mixer: a channel each for drums, bass and so on, with their sends to one echo and one reverb */
function musicBus(c: BaseAudioContext, out: AudioNode, ir: AudioBuffer, bits?: AudioBuffer[], later?: (() => void)[]) {
  const delayIn = c.createGain(), delay = c.createDelay(1.5); delay.delayTime.value = 0.33;
  const fb = c.createGain(); fb.gain.value = 0.32;
  const dlp = stereo(c.createBiquadFilter()); dlp.type = 'lowpass'; dlp.frequency.value = 3500;
  delayIn.connect(delay).connect(dlp).connect(fb).connect(delay);
  dlp.connect(out);
  const verbIn = c.createGain();
  if (bits && later) {
    // getting a reverb ready holds up whoever asks for it, so it's done a slice at a time
    let at = 0;
    for (const b of bits) {
      const t = at; at += b.duration;
      later.push(() => {
        const v = c.createConvolver(), d = c.createDelay(4); v.normalize = false; v.buffer = b; d.delayTime.value = t;
        verbIn.connect(d).connect(v).connect(out);
      });
    }
  } else { const verb = c.createConvolver(); verb.buffer = ir; verbIn.connect(verb).connect(out); }
  const channels: Record<string, Channel> = {};
  for (const [name, d] of Object.entries(CHANNELS)) {
    const gain = c.createGain(); gain.gain.value = d.gain;
    const pan = c.createStereoPanner(); pan.pan.value = d.pan;
    const ds = c.createGain(); ds.gain.value = d.delay;
    const vs = c.createGain(); vs.gain.value = d.verb;
    gain.connect(pan).connect(out);
    pan.connect(ds).connect(delayIn);
    pan.connect(vs).connect(verbIn);
    channels[name] = { gain, pan, delay: ds, verb: vs };
  }
  return { channels, delay };
}

/** Move a setting toward `v`, but only when it's gone somewhere: each move keeps the audio thread at it. */
class Glide {
  private at = NaN;
  constructor(private p: AudioParam, private tau: number, private least: number, coarse = false) {
    // (worked out 375 times a second instead of 48,000; a filter's are the dear ones)
    if (coarse) try { p.automationRate = 'k-rate'; } catch { /* as it was */ }
  }
  to(v: number, t: number) {
    if (Math.abs(v - this.at) < this.least * (v === 0 ? 1e-3 : 1)) return;
    this.at = v; this.p.setTargetAtTime(v, t, this.tau);
  }
}
export { Glide };

/** whether this browser's Web Audio decodes Ogg Opus (unknown until the first sample tries) */
let opusOk: boolean | undefined;
/** for the offline copy: which of the two sample formats this browser will load */
export const samplesNeedWav = () => opusOk === false;

export class AudioEngine {
  ctx: AudioContext;
  bank: SampleBank = {};
  ready = false;
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
  musicFilter: BiquadFilterNode;
  private duckNode: GainNode;
  /** how far your own tape stands back while someone else's music is loud beside you (boombox.ts) */
  private besideNode: GainNode;
  /** music that isn't the Walkman's: same volume setting and muffling, none of its ducking or echo */
  street: GainNode;
  /** tap on the master bus (jukebox visualiser) */
  analyser: AnalyserNode;
  channels: Record<string, Channel> = {};
  private ir: AudioBuffer;
  private irBits: AudioBuffer[] | null = null;
  private loops = new Map<string, { src: AudioBufferSourceNode; out: GainNode; gain: Glide; rate: Glide; cut: Glide }>();
  musicVolume = 0.8;
  sfxVolume = 0.9;

  constructor() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    // on a phone a little more is mixed ahead, so a busy moment isn't heard (a twentieth of a second: too short to notice)
    this.ctx = new AC({ latencyHint: handheld() ? 0.05 : 'interactive' });
    // (where sound's allowed without asking the clock starts by itself, a moment after it's made: not if the sound's off)
    this.ctx.addEventListener('statechange', () => { if (this.muted && this.ctx.state === 'running') void this.ctx.suspend(); });
    const c = this.ctx;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18; comp.knee.value = 8;
    this.master = c.createGain(); this.master.gain.value = 0.62;
    // brick-wall-ish limiter after the glue compressor keeps peaks off 0 dBFS
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -2.5; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08; lim.knee.value = 0;
    this.master.connect(comp).connect(lim).connect(c.destination);
    this.analyser = c.createAnalyser(); this.analyser.fftSize = 512; this.analyser.smoothingTimeConstant = 0.72;
    this.master.connect(this.analyser);

    this.music = c.createGain(); this.music.gain.value = this.musicVolume;
    this.musicFilter = stereo(c.createBiquadFilter()); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 20000; this.musicFilter.Q.value = 0.8;
    // gentle tape-ish saturation on the music bus
    const sat = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 1.3) / Math.tanh(1.3); }
    sat.curve = curve;
    // a duck stage lets big on-court moments (dunks, blocks) cut through for an instant
    this.duckNode = c.createGain();
    this.besideNode = c.createGain();
    this.street = c.createGain(); this.street.gain.value = this.musicVolume;
    this.street.connect(this.musicFilter);
    this.music.connect(this.duckNode).connect(this.besideNode).connect(this.musicFilter).connect(sat).connect(this.master);
    this.sfx = c.createGain(); this.sfx.gain.value = this.sfxVolume;
    // effects stay out of the bass and kick: the music owns the low end
    const sfxHp = stereo(c.createBiquadFilter()); sfxHp.type = 'highpass'; sfxHp.frequency.value = 120; sfxHp.Q.value = 0.6;
    // and out of the ear-piercing top: a gentle roll-off, and a soft compressor that rounds off the
    // clicks and clanks that pile up when a lot happens at once
    const sfxLp = stereo(c.createBiquadFilter()); sfxLp.type = 'lowpass'; sfxLp.frequency.value = 8500; sfxLp.Q.value = 0.5;
    const sfxComp = c.createDynamicsCompressor();
    sfxComp.threshold.value = -20; sfxComp.ratio.value = 3; sfxComp.attack.value = 0.003; sfxComp.release.value = 0.12; sfxComp.knee.value = 10;
    this.sfx.connect(sfxHp).connect(sfxLp).connect(sfxComp).connect(this.master);

    this.ir = this.impulse(1.8);
    const bus = musicBus(c, this.music, this.ir);
    this.channels = bus.channels; this.delayNode = bus.delay;
  }
  delayNode: DelayNode;

  setTempo(bpm: number) {
    this.delayNode.delayTime.setTargetAtTime((60 / bpm) * 0.75, this.ctx.currentTime, 0.05);
  }

  /** the same mixer somewhere else, for music mixed ahead of time (bounce.ts) */
  bus(c: BaseAudioContext, out: AudioNode, bpm: number, later: (() => void)[]) {
    const b = musicBus(c, out, this.ir, (this.irBits ??= slices(this.ir, 7)), later); b.delay.delayTime.value = (60 / bpm) * 0.75;
    return b.channels;
  }
  /** where that's played */
  get out(): AudioNode { return this.music; }

  private echo: { sfx: GainNode; street: GainNode } | null = null;
  private echoNow = 0;
  /**
   * Indoors: wheels, grinds, voices and boom boxes ring off the walls (0 outside, 1 a big hall). The
   * music on your headphones doesn't. The echo's only built the first time you go in somewhere.
   */
  setRoom(k: number) {
    if (Math.abs(k - this.echoNow) < 0.02 && (k > 0 || this.echoNow === 0)) return;
    if (!this.echo) {
      const c = this.ctx, verb = c.createConvolver(), hp = stereo(c.createBiquadFilter()), lp = stereo(c.createBiquadFilter()), pre = c.createDelay(0.1);
      hp.type = 'highpass'; hp.frequency.value = 220; lp.type = 'lowpass'; lp.frequency.value = 4200; pre.delayTime.value = 0.022;
      const b = this.impulse(2.1);
      // a few hard early slaps off the nearest walls before the wash
      for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (const [t, g] of [[0.019, 0.9], [0.037, 0.7], [0.061, 0.55], [0.093, 0.4]]) d[Math.floor((t + ch * 0.004) * b.sampleRate)] += g * (ch ? -4 : 4); }
      verb.buffer = b;
      const sfx = c.createGain(), street = c.createGain(); sfx.gain.value = street.gain.value = 0;
      this.sfx.connect(sfx).connect(pre); this.street.connect(street).connect(pre);
      pre.connect(hp).connect(lp).connect(verb).connect(this.master);
      this.echo = { sfx, street };
    }
    this.echoNow = k;
    const t = this.ctx.currentTime;
    for (const [g, v] of [[this.echo.sfx.gain, 1.3 * k], [this.echo.street.gain, 0.7 * k]] as const) {
      g.cancelScheduledValues(t); g.setTargetAtTime(v, t, 0.13);
      // (all the way off outdoors: an echo of nothing still has to be worked out)
      if (k === 0) g.setValueAtTime(0, t + 1.2);
    }
  }

  private impulse(seconds: number): AudioBuffer {
    const c = this.ctx;
    const len = Math.floor(seconds * c.sampleRate);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return b;
  }

  async init(onProgress?: (p: number) => void) {
    this.bank = await buildSampleBank((p) => onProgress?.(p * 0.5));
    await this.loadRecorded((p) => onProgress?.(0.5 + p * 0.5));
    this.irBits ??= slices(this.ir, 7);
    this.ready = true;
  }

  /** Recorded CC0 vocals, scratches and breaks (public/samples, built by tools/build_regional_samples.py and build_vocal_phrases.py; Opus copies by tools/encode_samples.py). */
  private async loadRecorded(onProgress?: (p: number) => void) {
    const base = `${import.meta.env.BASE_URL}samples/`;
    let manifest: Record<string, { file: string; opus?: string; root?: number }>;
    try {
      manifest = await (await fetch(`${base}manifest.json`)).json();
    } catch (e) {
      console.warn('recorded samples unavailable, using synth fallbacks', e);
      return;
    }
    const entries = Object.entries(manifest);
    let done = 0;
    await Promise.all(entries.map(async ([name, m]) => {
      try {
        this.bank[name] = await this.decodeSample(base, m);
        if (m.root !== undefined) SAMPLE_ROOT[name] = m.root;
      } catch (e) { console.warn('sample failed', name, e); }
      onProgress?.(++done / entries.length);
    }));
  }

  /** a recorded sample: the Opus copy (an eighth the size), or the WAV where Opus won't decode */
  private async decodeSample(base: string, m: { file: string; opus?: string }): Promise<AudioBuffer> {
    if (m.opus && opusOk !== false) {
      try {
        const r = await fetch(base + m.opus);
        if (r.ok) {
          const b = await this.ctx.decodeAudioData(await r.arrayBuffer());
          opusOk = true;
          return b;
        }
      } catch { if (opusOk === undefined) opusOk = false; }
    }
    return this.ctx.decodeAudioData(await (await fetch(base + m.file)).arrayBuffer());
  }

  /** a sample that isn't one of the tunes' (babble.ts), and its list of what's where: paths under samples/ */
  sample(m: { file: string; opus?: string }) { return this.decodeSample(`${import.meta.env.BASE_URL}samples/`, m); }
  async sampleJson<T>(file: string): Promise<T> {
    const r = await fetch(`${import.meta.env.BASE_URL}samples/${file}`);
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r.json() as Promise<T>;
  }

  /** sound switched off in settings: the audio clock stops (no output, no audio thread work) and stays stopped */
  muted = false;
  setMuted(m: boolean) {
    this.muted = m;
    if (m) { if (this.ctx.state === 'running') void this.ctx.suspend(); } else this.resume();
  }
  resume() { if (!this.muted && this.ctx.state !== 'running') void this.ctx.resume(); }
  /** stop the audio clock entirely (true pause: no sound, no audio thread work) */
  suspend() { if (this.ctx.state === 'running') void this.ctx.suspend(); }

  /** Schedule a sample on a music channel (or the sfx bus when channel === 'sfx'); `mixer`: another deck's channels. */
  play(name: string, when: number, o: PlayOpts = {}, mixer: Record<string, { gain: GainNode }> = this.channels) {
    const buf = this.bank[name];
    if (!buf) return;
    const dest = o.channel === 'sfx' || !o.channel ? this.sfx : mixer[o.channel]?.gain ?? this.music;
    return playOn(this.ctx, buf, dest, Math.max(when, this.ctx.currentTime), o);
  }

  /** Fire-and-forget sound effect now. */
  fx(name: string, gain = 1, rate = 1, pan = 0) {
    if (!this.ready) return;
    this.play(name, this.ctx.currentTime, { gain, rate: rate * (0.97 + Math.random() * 0.06), pan, channel: 'sfx' });
  }

  /** Continuous loop with controllable gain/rate (wheels, grind). */
  loop(name: string, gain: number, rate = 1, cutoff = 20000) {
    if (!this.ready) return;
    let l = this.loops.get(name);
    const t = this.ctx.currentTime;
    if (gain > 0) this.heard.set(name, t);
    else if (!l) return;
    // (quiet for a while: put it away)
    else if (t - (this.heard.get(name) ?? 0) > 4) { l.src.stop(); l.src.disconnect(); l.out.disconnect(); this.loops.delete(name); return; }
    if (!l) {
      const c = this.ctx;
      const src = c.createBufferSource();
      // (the sea's a waterfall heard through a filter, and so is the rain)
      src.buffer = this.bank[name === 'surf' || name === 'rain' ? 'falls' : name];
      src.loop = true;
      const g = c.createGain(); g.gain.value = 0;
      const f = stereo(c.createBiquadFilter()); f.type = 'lowpass'; f.frequency.value = cutoff;
      src.connect(f).connect(g).connect(this.sfx);
      src.start();
      l = { src, out: g, gain: new Glide(g.gain, 0.05, 0.004), rate: new Glide(src.playbackRate, 0.05, 0.008), cut: new Glide(f.frequency, 0.05, 40, true) };
      this.loops.set(name, l);
    }
    l.gain.to(gain, t); l.rate.to(rate, t); l.cut.to(cutoff, t);
  }
  private heard = new Map<string, number>();

  /** Dip the music by `depth` (0..1) and let it recover over `dur` seconds. */
  duck(depth: number, dur = 0.3) {
    const g = this.duckNode.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(1 - depth, t + 0.015);
    g.setTargetAtTime(1, t + 0.06, dur / 3);
  }

  /** turn your own tape down by `k` (0..1) for as long as it's asked for */
  standBack(k: number) { (this.beside ??= new Glide(this.besideNode.gain, 0.12, 0.01)).to(1 - k, this.ctx.currentTime); }
  private beside: Glide | null = null;

  setMusicVolume(v: number) { this.musicVolume = v; for (const g of [this.music, this.street]) g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setSfxVolume(v: number) { this.sfxVolume = v; this.sfx.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Muffle music (pause menus, replays). 0 = clear, 1 = fully muffled */
  muffle(amount: number) {
    const f = 20000 * Math.pow(0.02, amount);
    this.musicFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.12);
  }
}
