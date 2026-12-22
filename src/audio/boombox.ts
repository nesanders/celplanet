import { CHANNELS, type AudioEngine } from './engine';
import { Sequencer, type Track } from './sequencer';

// Someone else's music: a second tape deck, heard out of a boom box in the street. The same tunes as
// the Walkman's tape, through a small speaker (no deep bass, no sparkle, a bit of grit, no echo),
// louder and more to the side as you go by, while your own tape stands back for it.

/** how much of your own tape is left when a boom box is right beside you */
const LEFT = 0.12;

export class BoomDeck {
  readonly seq: Sequencer;
  private level: GainNode; private pan: StereoPannerNode; private tone: BiquadFilterNode;
  private nodes: AudioNode[];
  /** the bar the tape was joined at, in beats */
  private from = 0;

  constructor(private eng: AudioEngine) {
    const c = eng.ctx;
    const mono = c.createGain(); mono.channelCount = 1; mono.channelCountMode = 'explicit';
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 130; hp.Q.value = 0.9;
    // the honk of a plastic cabinet
    const honk = c.createBiquadFilter(); honk.type = 'peaking'; honk.frequency.value = 900; honk.Q.value = 0.7; honk.gain.value = 4;
    const grit = c.createWaveShaper(), curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) curve[i] = Math.tanh(((i / 511) * 2 - 1) * 2) / Math.tanh(2);
    grit.curve = curve;
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 5000; this.tone.Q.value = 0.6;
    this.level = c.createGain(); this.level.gain.value = 0;
    this.pan = c.createStereoPanner();
    mono.connect(hp).connect(honk).connect(grit).connect(this.tone).connect(this.level).connect(this.pan).connect(eng.street);
    const mixer: Record<string, { gain: GainNode }> = {};
    for (const [name, d] of Object.entries(CHANNELS)) {
      const gain = c.createGain(); gain.gain.value = d.gain * 0.7;
      gain.connect(mono);
      mixer[name] = { gain };
    }
    this.nodes = [mono, hp, honk, grit, this.tone, this.level, this.pan, ...Object.values(mixer).map((m) => m.gain)];
    this.seq = new Sequencer({ ctx: c, get bank() { return eng.bank; }, setTempo() { /* the echo keeps to the Walkman's */ }, play: (n, w, o) => eng.play(n, w, o, mixer) });
  }

  /** the audio clock is going (it stops when paused, or with the sound off) */
  get running() { return this.eng.ctx.state === 'running'; }

  /** join a tune that's been going for `beats` */
  tuneIn(track: Track, beats: number) {
    const bar = Math.max(0, Math.floor(beats / 4));
    this.seq.stop();
    this.seq.load(track);
    this.seq.seek(bar);
    this.from = bar * 4;
    this.seq.start();
  }
  tuneOut() { this.seq.stop(); this.mix(0, 0); }
  /** where the tune is, in beats from its top */
  get beats() { return this.from + this.seq.beats; }

  /** how near it is (0 out of earshot .. 1 beside you) and which side it's on (-1 left .. 1 right) */
  mix(near: number, side: number) {
    const t = this.eng.ctx.currentTime;
    this.level.gain.setTargetAtTime(near * near * 0.95, t, 0.08);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side)) * 0.75, t, 0.08);
    // muffled by distance
    this.tone.frequency.setTargetAtTime(1100 + 4600 * near, t, 0.1);
    this.eng.standBack(near * (1 - LEFT));
  }

  dispose() { this.seq.stop(); this.eng.standBack(0); for (const n of this.nodes) n.disconnect(); }
}
