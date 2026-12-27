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
  private delayIn: GainNode;
  private verbIn: GainNode;
  private loops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode }>();
  musicVolume = 0.8;
  sfxVolume = 0.9;

  constructor() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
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

    // send effects
    this.delayIn = c.createGain();
    const delay = c.createDelay(1.5); delay.delayTime.value = 0.33;
    const fb = c.createGain(); fb.gain.value = 0.32;
    const dlp = stereo(c.createBiquadFilter()); dlp.type = 'lowpass'; dlp.frequency.value = 3500;
    this.delayIn.connect(delay).connect(dlp).connect(fb).connect(delay);
    dlp.connect(this.music);
    this.delayNode = delay;
    this.verbIn = c.createGain();
    const verb = c.createConvolver();
    verb.buffer = this.impulse(1.8);
    this.verbIn.connect(verb).connect(this.music);

    for (const [name, d] of Object.entries(CHANNELS)) {
      const gain = c.createGain(); gain.gain.value = d.gain;
      const pan = c.createStereoPanner(); pan.pan.value = d.pan;
      const ds = c.createGain(); ds.gain.value = d.delay;
      const vs = c.createGain(); vs.gain.value = d.verb;
      gain.connect(pan).connect(this.music);
      pan.connect(ds).connect(this.delayIn);
      pan.connect(vs).connect(this.verbIn);
      this.channels[name] = { gain, pan, delay: ds, verb: vs };
    }
  }
  delayNode: DelayNode;

  setTempo(bpm: number) {
    this.delayNode.delayTime.setTargetAtTime((60 / bpm) * 0.75, this.ctx.currentTime, 0.05);
  }

  private echo: { sfx: GainNode; street: GainNode } | null = null;
  private echoNow = 0;
  /**
   * Indoors: wheels, grinds, voices and boom boxes ring off the walls (0 outside, 1 a big hall). The
   * music on your headphones doesn't. The echo's only built the first time you go in somewhere.
   */
  setRoom(k: number) {
    if (Math.abs(k - this.echoNow) < 0.02) return;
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
    this.echo.sfx.gain.setTargetAtTime(1.3 * k, t, 0.12); this.echo.street.gain.setTargetAtTime(0.7 * k, t, 0.15);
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
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = c.createGain();
    g.gain.value = o.gain ?? 1;
    let tail: AudioNode = g;
    if (o.pan !== undefined && o.pan !== 0) {
      const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p); tail = p;
    }
    const dest = o.channel === 'sfx' || !o.channel ? this.sfx : mixer[o.channel]?.gain ?? this.music;
    src.connect(g);
    tail.connect(dest);
    const t = Math.max(when, c.currentTime);
    src.start(t, o.offset ?? 0);
    if (o.dur !== undefined) {
      g.gain.setValueAtTime(o.gain ?? 1, t + o.dur);
      g.gain.setTargetAtTime(0, t + o.dur, o.release ?? 0.03);
      src.stop(t + o.dur + (o.release ?? 0.03) * 8);
    }
    return src;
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
    if (!l) {
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.bank[name];
      src.loop = true;
      const g = c.createGain(); g.gain.value = 0;
      const f = stereo(c.createBiquadFilter()); f.type = 'lowpass'; f.frequency.value = cutoff;
      src.connect(f).connect(g).connect(this.sfx);
      src.start();
      l = { src, gain: g, filter: f };
      this.loops.set(name, l);
    }
    const t = this.ctx.currentTime;
    l.gain.gain.setTargetAtTime(gain, t, 0.05);
    l.src.playbackRate.setTargetAtTime(rate, t, 0.05);
    l.filter.frequency.setTargetAtTime(cutoff, t, 0.05);
  }

  /** Dip the music by `depth` (0..1) and let it recover over `dur` seconds. */
  duck(depth: number, dur = 0.3) {
    const g = this.duckNode.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(1 - depth, t + 0.015);
    g.setTargetAtTime(1, t + 0.06, dur / 3);
  }

  /** turn your own tape down by `k` (0..1) for as long as it's asked for */
  standBack(k: number) { this.besideNode.gain.setTargetAtTime(1 - k, this.ctx.currentTime, 0.12); }

  setMusicVolume(v: number) { this.musicVolume = v; for (const g of [this.music, this.street]) g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setSfxVolume(v: number) { this.sfxVolume = v; this.sfx.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Muffle music (pause menus, replays). 0 = clear, 1 = fully muffled */
  muffle(amount: number) {
    const f = 20000 * Math.pow(0.02, amount);
    this.musicFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.12);
  }
}
