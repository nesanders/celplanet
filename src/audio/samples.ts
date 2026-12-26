// Sample bank: every one-shot is rendered once at boot with OfflineAudioContext, then
// played back (and re-pitched) by the sequencer like a classic hardware sampler.

import { SIDE_D_SYNTHS } from './samples4';

export type SampleBank = Record<string, AudioBuffer>;

const SR = 44100;

export async function render(seconds: number, build: (ctx: OfflineAudioContext) => void, channels = 1): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(channels, Math.ceil(seconds * SR), SR);
  build(ctx);
  return ctx.startRendering();
}

export function noiseBuffer(ctx: BaseAudioContext, seconds: number, seed = 1): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = b.getChannelData(0);
  let s = seed * 9301 + 49297;
  for (let i = 0; i < d.length; i++) {
    s = (s * 9301 + 49297) % 233280;
    d[i] = (s / 233280) * 2 - 1;
  }
  return b;
}

export function env(g: GainNode, t0: number, a: number, peak: number, d: number, sustain = 0, rel = 0.01) {
  const p = g.gain;
  p.setValueAtTime(0, t0);
  p.linearRampToValueAtTime(peak, t0 + a);
  p.exponentialRampToValueAtTime(Math.max(0.0001, sustain || 0.0001), t0 + a + d);
  if (sustain) p.setTargetAtTime(0.0001, t0 + a + d, rel);
}

export function shaper(ctx: BaseAudioContext, amount: number): WaveShaperNode {
  const ws = ctx.createWaveShaper();
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  ws.curve = curve;
  return ws;
}

// --- drums -----------------------------------------------------------------

const kick = () => render(0.5, (c) => {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(160, 0);
  o.frequency.exponentialRampToValueAtTime(48, 0.09);
  o.frequency.exponentialRampToValueAtTime(40, 0.4);
  const g = c.createGain(); env(g, 0, 0.002, 1, 0.42);
  const sh = shaper(c, 2.2);
  o.connect(g).connect(sh).connect(c.destination);
  o.start(0); o.stop(0.5);
  // click
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.02, 3);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
  const ng = c.createGain(); env(ng, 0, 0.0005, 0.5, 0.012);
  n.connect(hp).connect(ng).connect(c.destination); n.start(0);
});

const snare = (tone = 190, snap = 0.9, len = 0.28) => render(len + 0.1, (c) => {
  const o = c.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(tone * 1.4, 0); o.frequency.exponentialRampToValueAtTime(tone, 0.04);
  const og = c.createGain(); env(og, 0, 0.001, 0.7, 0.1);
  o.connect(og).connect(c.destination); o.start(0); o.stop(0.3);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, len + 0.1, 7);
  const bp = c.createBiquadFilter(); bp.type = 'highpass'; bp.frequency.value = 1400;
  const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 4800; pk.gain.value = 6;
  const ng = c.createGain(); env(ng, 0, 0.001, snap, len);
  n.connect(bp).connect(pk).connect(ng).connect(c.destination); n.start(0);
});

const clap = () => render(0.4, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.4, 11);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 1.4;
  const g = c.createGain();
  g.gain.setValueAtTime(0, 0);
  for (let i = 0; i < 3; i++) { g.gain.setValueAtTime(0.9, i * 0.011); g.gain.exponentialRampToValueAtTime(0.1, i * 0.011 + 0.009); }
  g.gain.setValueAtTime(0.8, 0.034); g.gain.exponentialRampToValueAtTime(0.0001, 0.3);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});

const hat = (open: boolean) => render(open ? 0.45 : 0.09, (c) => {
  // 808-ish metallic cluster of square waves
  const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 10000; bp.Q.value = 0.8;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
  const g = c.createGain(); env(g, 0, 0.001, 0.35, open ? 0.42 : 0.06);
  for (const r of ratios) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 40 * r * 4.1;
    o.connect(bp); o.start(0); o.stop(0.5);
  }
  bp.connect(hp).connect(g).connect(c.destination);
});

const shaker = () => render(0.12, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.12, 17);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6000;
  const g = c.createGain(); env(g, 0, 0.02, 0.35, 0.08);
  n.connect(hp).connect(g).connect(c.destination); n.start(0);
});

const crash = () => render(1.8, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 1.8, 23);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4000;
  const g = c.createGain(); env(g, 0, 0.002, 0.5, 1.7);
  n.connect(hp).connect(g).connect(c.destination); n.start(0);
});

const tom = (f: number) => render(0.4, (c) => {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(f * 1.6, 0); o.frequency.exponentialRampToValueAtTime(f, 0.08);
  const g = c.createGain(); env(g, 0, 0.002, 0.8, 0.35);
  o.connect(g).connect(c.destination); o.start(0); o.stop(0.4);
});

// --- tonal one-shots (rendered at C, repitched by playbackRate) --------------

const C2 = 65.406, C3 = 130.81, C4 = 261.63;

const slapBass = () => render(0.7, (c) => {
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C2;
  const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = C2 * 1.002;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6;
  lp.frequency.setValueAtTime(2600, 0); lp.frequency.exponentialRampToValueAtTime(380, 0.14);
  const g = c.createGain(); env(g, 0, 0.002, 0.8, 0.6);
  const sh = shaper(c, 1.8);
  o.connect(lp); o2.connect(lp); lp.connect(sh).connect(g).connect(c.destination);
  o.start(0); o2.start(0); o.stop(0.7); o2.stop(0.7);
  // slap transient
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.03, 5);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 2;
  const ng = c.createGain(); env(ng, 0, 0.0005, 0.6, 0.02);
  n.connect(bp).connect(ng).connect(c.destination); n.start(0);
});

const subBass = () => render(0.9, (c) => {
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = C2;
  const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = C2 * 2;
  const g = c.createGain(); env(g, 0, 0.005, 0.9, 0.85);
  const g2 = c.createGain(); g2.gain.value = 0.2;
  o.connect(g); o2.connect(g2).connect(g); g.connect(c.destination);
  o.start(0); o2.start(0); o.stop(0.9); o2.stop(0.9);
});

const epiano = () => render(1.6, (c) => {
  // two-op FM tine piano
  const car = c.createOscillator(); car.frequency.value = C4;
  const mod = c.createOscillator(); mod.frequency.value = C4 * 14;
  const mg = c.createGain(); mg.gain.setValueAtTime(C4 * 2.2, 0); mg.gain.exponentialRampToValueAtTime(C4 * 0.05, 0.4);
  mod.connect(mg).connect(car.frequency);
  const mod2 = c.createOscillator(); mod2.frequency.value = C4;
  const mg2 = c.createGain(); mg2.gain.value = C4 * 0.6;
  mod2.connect(mg2).connect(car.frequency);
  const g = c.createGain(); env(g, 0, 0.003, 0.55, 1.5);
  car.connect(g).connect(c.destination);
  for (const o of [car, mod, mod2]) { o.start(0); o.stop(1.6); }
});

const brass = () => render(0.6, (c) => {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
  lp.frequency.setValueAtTime(600, 0); lp.frequency.linearRampToValueAtTime(4200, 0.04); lp.frequency.exponentialRampToValueAtTime(1500, 0.4);
  const g = c.createGain(); env(g, 0, 0.012, 0.35, 0.5);
  for (const d of [-9, -3, 3, 9]) {
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C4; o.detune.value = d;
    o.connect(lp); o.start(0); o.stop(0.6);
  }
  lp.connect(g).connect(c.destination);
});

const orchHit = () => render(0.9, (c) => {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(6000, 0); lp.frequency.exponentialRampToValueAtTime(700, 0.6);
  const g = c.createGain(); env(g, 0, 0.003, 0.4, 0.8);
  for (const m of [0.5, 1, 1.5, 2, 3]) for (const d of [-12, 12]) {
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C3 * m; o.detune.value = d;
    o.connect(lp); o.start(0); o.stop(0.9);
  }
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.2, 9);
  const ng = c.createGain(); env(ng, 0, 0.001, 0.3, 0.15);
  n.connect(ng).connect(lp);
  n.start(0);
  lp.connect(g).connect(c.destination);
});

const wahGuitar = () => render(0.25, (c) => {
  // muted funk "chicken scratch" through an envelope wah
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5;
  bp.frequency.setValueAtTime(500, 0); bp.frequency.exponentialRampToValueAtTime(2600, 0.06); bp.frequency.exponentialRampToValueAtTime(900, 0.2);
  const g = c.createGain(); env(g, 0, 0.001, 0.9, 0.18);
  for (const m of [1, 1.498, 2, 2.378]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = C3 * m;
    o.connect(bp); o.start(0); o.stop(0.25);
  }
  const sh = shaper(c, 3);
  bp.connect(sh).connect(g).connect(c.destination);
});

const lead = () => render(0.8, (c) => {
  const o = c.createOscillator(); o.type = 'square'; o.frequency.value = C4;
  const lfo = c.createOscillator(); lfo.frequency.value = 6;
  const lg = c.createGain(); lg.gain.setValueAtTime(0, 0); lg.gain.linearRampToValueAtTime(5, 0.3);
  lfo.connect(lg).connect(o.frequency);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
  const g = c.createGain(); env(g, 0, 0.005, 0.32, 0.7);
  o.connect(lp).connect(g).connect(c.destination);
  o.start(0); lfo.start(0); o.stop(0.8); lfo.stop(0.8);
});

const pad = () => render(2.5, (c) => {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
  const g = c.createGain();
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.18, 0.35); g.gain.linearRampToValueAtTime(0.14, 2.0); g.gain.linearRampToValueAtTime(0, 2.5);
  for (const d of [-14, -5, 5, 14]) {
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C4; o.detune.value = d;
    o.connect(lp); o.start(0); o.stop(2.5);
  }
  lp.connect(g).connect(c.destination);
});

const riser = () => render(2, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 2, 41);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 4;
  bp.frequency.setValueAtTime(300, 0); bp.frequency.exponentialRampToValueAtTime(9000, 1.95);
  const g = c.createGain(); g.gain.setValueAtTime(0.01, 0); g.gain.exponentialRampToValueAtTime(0.7, 1.9); g.gain.linearRampToValueAtTime(0, 2);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});

const vinyl = () => render(2, (c) => {
  const b = c.createBuffer(1, 2 * SR, SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 0.6 : 0) + (Math.random() * 2 - 1) * 0.012;
  const s = c.createBufferSource(); s.buffer = b;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
  s.connect(lp).connect(c.destination); s.start(0);
});

// --- SFX ---------------------------------------------------------------------

const thump = (f: number, len: number) => render(len, (c) => {
  const o = c.createOscillator(); o.frequency.setValueAtTime(f * 2, 0); o.frequency.exponentialRampToValueAtTime(f, 0.05);
  const g = c.createGain(); env(g, 0, 0.001, 0.9, len * 0.9);
  o.connect(g).connect(c.destination); o.start(0); o.stop(len);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.05, 2);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
  const ng = c.createGain(); env(ng, 0, 0.001, 0.4, 0.04);
  n.connect(lp).connect(ng).connect(c.destination); n.start(0);
});

const clank = () => render(0.7, (c) => {
  const g = c.createGain(); env(g, 0, 0.001, 0.5, 0.65);
  for (const f of [520, 1310, 2150, 3420]) {
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    o.connect(g); o.start(0); o.stop(0.7);
  }
  g.connect(c.destination);
});

const swish = () => render(0.5, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.5, 13);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5;
  bp.frequency.setValueAtTime(1800, 0); bp.frequency.exponentialRampToValueAtTime(6000, 0.25);
  const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.6, 0.08); g.gain.exponentialRampToValueAtTime(0.001, 0.45);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});

/** a waterfall, near or far: a rumble with a hiss on top, joined end to end */
const fallsLoop = async () => {
  const T = 3, X = 0.5, b = await render(T + X, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, T + X, 23);
  const lo = c.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 420; lo.Q.value = 0.4;
  const hi = c.createBiquadFilter(); hi.type = 'bandpass'; hi.frequency.value = 2100; hi.Q.value = 0.35;
  const a = c.createGain(); a.gain.value = 1.5; const b = c.createGain(); b.gain.value = 0.28;
  n.connect(lo).connect(a).connect(c.destination); n.connect(hi).connect(b).connect(c.destination);
  n.start(0);
});
  // (the tail laid over the start, so it goes round without a click)
  const o = new AudioBuffer({ length: T * b.sampleRate, sampleRate: b.sampleRate, numberOfChannels: 1 }), d = b.getChannelData(0), e = o.getChannelData(0), n = X * b.sampleRate;
  for (let k = 0; k < e.length; k++) { const q = k / n; e[k] = q < 1 ? d[k] * Math.sqrt(q) + d[k + e.length] * Math.sqrt(1 - q) : d[k]; }
  return o;
};

/** engines, joined end to end: a jet's rush with its whine on top, or the beat of a propeller */
const engineLoop = (prop: boolean) => async () => {
  const T = 3, X = 0.5, b = await render(T + X, (c) => {
    const n = c.createBufferSource(); n.buffer = noiseBuffer(c, T + X, prop ? 41 : 37);
    const lay = (type: BiquadFilterType, f: number, q: number, g: number) => { const k = c.createBiquadFilter(); k.type = type; k.frequency.value = f; k.Q.value = q; const a = c.createGain(); a.gain.value = g; n.connect(k).connect(a).connect(c.destination); };
    if (prop) {
      lay('lowpass', 260, 0.5, 0.8); lay('bandpass', 900, 0.6, 0.12);
      // (whole numbers of cycles in the loop, so they join up)
      for (const [f, g] of [[88, 0.34], [176, 0.2], [265, 0.13], [90, 0.2], [354, 0.06]]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const k = c.createBiquadFilter(); k.type = 'lowpass'; k.frequency.value = 900; const a = c.createGain(); a.gain.value = g; o.connect(k).connect(a).connect(c.destination); o.start(0); }
    } else {
      lay('lowpass', 300, 0.4, 1.35); lay('bandpass', 760, 0.5, 0.5); lay('bandpass', 2600, 0.7, 0.16);
      for (const [f, g] of [[2310, 0.028], [2343, 0.02], [3460, 0.012]]) { const o = c.createOscillator(); o.frequency.value = f; const a = c.createGain(); a.gain.value = g; o.connect(a).connect(c.destination); o.start(0); }
    }
    n.start(0);
  });
  const o = new AudioBuffer({ length: T * b.sampleRate, sampleRate: b.sampleRate, numberOfChannels: 1 }), d = b.getChannelData(0), e = o.getChannelData(0), n = X * b.sampleRate;
  for (let k = 0; k < e.length; k++) { const q = k / n; e[k] = q < 1 ? d[k] * Math.sqrt(q) + d[k + e.length] * Math.sqrt(1 - q) : d[k]; }
  return o;
};

const grindLoop = () => render(1.0, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 1, 19); n.loop = true;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 6;
  const bp2 = c.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 5200; bp2.Q.value = 8;
  const g = c.createGain(); g.gain.value = 0.8;
  n.connect(bp).connect(g); n.connect(bp2).connect(g);
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 1900;
  const og = c.createGain(); og.gain.value = 0.04;
  o.connect(og).connect(g);
  g.connect(c.destination);
  n.start(0); o.start(0); o.stop(1);
});

const rollLoop = () => render(1.0, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 1, 29);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
  const g = c.createGain(); g.gain.value = 1.0;
  // wheel clatter AM
  const lfo = c.createOscillator(); lfo.frequency.value = 22;
  const lg = c.createGain(); lg.gain.value = 0.3;
  lfo.connect(lg).connect(g.gain);
  n.connect(lp).connect(g).connect(c.destination);
  n.start(0); lfo.start(0); lfo.stop(1);
});

const blip = (f: number, len = 0.12, type: OscillatorType = 'square') => render(len, (c) => {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, 0); o.frequency.exponentialRampToValueAtTime(f * 1.5, len);
  const g = c.createGain(); env(g, 0, 0.002, 0.25, len * 0.9);
  o.connect(g).connect(c.destination); o.start(0); o.stop(len);
});

const whoosh = () => render(0.45, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.45, 37);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2;
  bp.frequency.setValueAtTime(400, 0); bp.frequency.exponentialRampToValueAtTime(2500, 0.2); bp.frequency.exponentialRampToValueAtTime(600, 0.44);
  const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.7, 0.15); g.gain.linearRampToValueAtTime(0, 0.45);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});


// --- on-court player sounds ---------------------------------------------------------
// Short, percussive and mostly noise-based so they never clash with a track's key, and kept out
// of the bass/kick band: the music carries the low end, these carry the action.
const noiseHit = (c: OfflineAudioContext, t0: number, len: number, type: BiquadFilterType, f: number, q: number, peak: number, seed: number, attack = 0.001) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, len + 0.02, seed);
  const bq = c.createBiquadFilter(); bq.type = type; bq.frequency.value = f; bq.Q.value = q;
  const g = c.createGain(); env(g, t0, attack, peak, len);
  n.connect(bq).connect(g).connect(c.destination); n.start(t0);
};
const knock = (c: OfflineAudioContext, t0: number, f0: number, f1: number, len: number, peak: number) => {
  const o = c.createOscillator(); o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + len * 0.6);
  const g = c.createGain(); env(g, t0, 0.001, peak, len);
  o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + len + 0.01);
};
/** ollie: wheels snap off the ground — a dry click and a woody knock */
const sfxPop = () => render(0.12, (c) => { noiseHit(c, 0, 0.012, 'highpass', 2500, 0.7, 0.9, 61); knock(c, 0.002, 420, 170, 0.07, 0.7); });
/** landing: urethane slap on the deck */
const sfxWheels = () => render(0.2, (c) => { noiseHit(c, 0, 0.09, 'bandpass', 1300, 0.6, 1, 62); noiseHit(c, 0.012, 0.05, 'bandpass', 3800, 1.2, 0.4, 63); knock(c, 0, 180, 95, 0.09, 0.5); });
/** ball into hands: a leather smack */
const sfxCatch = () => render(0.1, (c) => { noiseHit(c, 0, 0.05, 'bandpass', 800, 1.1, 1, 64); noiseHit(c, 0, 0.02, 'highpass', 3000, 0.7, 0.35, 65); knock(c, 0, 260, 150, 0.05, 0.45); });
/** shot release: fingertips flick the ball */
const sfxFlick = () => render(0.08, (c) => { noiseHit(c, 0, 0.03, 'bandpass', 2400, 1.4, 2.6, 66); noiseHit(c, 0.018, 0.04, 'bandpass', 1100, 1, 1.3, 67); });
/** block: a hard swat with a crack on top */
const sfxSwat = () => render(0.22, (c) => {
  noiseHit(c, 0, 0.012, 'highpass', 3500, 0.7, 1, 68);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.2, 69);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.8;
  const g = c.createGain(); env(g, 0, 0.001, 1, 0.14);
  n.connect(bp).connect(shaper(c, 3)).connect(g).connect(c.destination); n.start(0);
  knock(c, 0, 240, 120, 0.1, 0.6);
});
/** skate skid / defensive shuffle: a short rubber squeak */
const sfxSqueak = () => render(0.16, (c) => {
  const o = c.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(2300, 0); o.frequency.linearRampToValueAtTime(3100, 0.12);
  const lfo = c.createOscillator(); lfo.frequency.value = 75; const lg = c.createGain(); lg.gain.value = 260;
  lfo.connect(lg).connect(o.frequency);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2800; bp.Q.value = 2;
  const g = c.createGain(); env(g, 0, 0.01, 0.8, 0.13);
  o.connect(bp).connect(g).connect(c.destination); o.start(0); lfo.start(0); o.stop(0.16); lfo.stop(0.16);
  noiseHit(c, 0, 0.12, 'bandpass', 2000, 2, 0.25, 70, 0.01);
});
/** boost kicking in: a rising rush of air */
const sfxJet = () => render(0.6, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.6, 71);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.5;
  bp.frequency.setValueAtTime(500, 0); bp.frequency.exponentialRampToValueAtTime(3200, 0.3); bp.frequency.exponentialRampToValueAtTime(1800, 0.58);
  const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(2.4, 0.07); g.gain.exponentialRampToValueAtTime(0.001, 0.58);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});
/** dunk: the rim rattles after the slam */
const sfxRattle = () => render(0.55, (c) => {
  const g = c.createGain(); env(g, 0, 0.002, 0.5, 0.5);
  const am = c.createGain(); am.gain.value = 0.5;
  const lfo = c.createOscillator(); lfo.frequency.value = 26; const lg = c.createGain(); lg.gain.value = 0.5;
  lfo.connect(lg).connect(am.gain);
  for (const f of [890, 1460, 2310]) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(am); o.start(0); o.stop(0.55); }
  am.connect(g).connect(c.destination); lfo.start(0); lfo.stop(0.55);
});
/** a skating push stroke: soft "shhk" of the wheels digging in */
const sfxStroke = () => render(0.16, (c) => { noiseHit(c, 0, 0.12, 'bandpass', 950, 1.2, 0.8, 72, 0.025); noiseHit(c, 0.02, 0.06, 'bandpass', 2600, 1.5, 0.25, 73, 0.01); });

// --- festival instruments (Matsuri) ---------------------------------------------

const taiko = () => render(1.1, (c) => {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(110, 0); o.frequency.exponentialRampToValueAtTime(52, 0.12); o.frequency.exponentialRampToValueAtTime(46, 1.0);
  const g = c.createGain(); env(g, 0, 0.003, 1, 1.0);
  const o2 = c.createOscillator(); o2.frequency.value = 148;
  const g2 = c.createGain(); env(g2, 0, 0.002, 0.25, 0.35);
  const sh = shaper(c, 2.0);
  o.connect(g).connect(sh).connect(c.destination); o2.connect(g2).connect(c.destination);
  o.start(0); o2.start(0); o.stop(1.1); o2.stop(1.1);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.12, 51);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const ng = c.createGain(); env(ng, 0, 0.001, 0.8, 0.09);
  n.connect(lp).connect(ng).connect(c.destination); n.start(0);
});

const shime = () => render(0.25, (c) => {
  const o = c.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(520, 0); o.frequency.exponentialRampToValueAtTime(360, 0.05);
  const g = c.createGain(); env(g, 0, 0.001, 0.7, 0.14);
  o.connect(g).connect(c.destination); o.start(0); o.stop(0.25);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.06, 52);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = 1.5;
  const ng = c.createGain(); env(ng, 0, 0.0005, 0.6, 0.04);
  n.connect(bp).connect(ng).connect(c.destination); n.start(0);
});

const kane = () => render(0.5, (c) => {
  const g = c.createGain(); env(g, 0, 0.001, 0.35, 0.45);
  for (const f of [1870, 2950, 4420, 6100]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f;
    const og = c.createGain(); og.gain.value = 0.25;
    o.connect(og).connect(g); o.start(0); o.stop(0.5);
  }
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
  g.connect(hp).connect(c.destination);
});

/** Karplus-Strong plucked string at C4: koto-ish with a slight pitch bend and twang. */
function koto(): AudioBuffer {
  const sr = SR, dur = 1.6, f = 261.63;
  const out = new AudioBuffer({ length: Math.ceil(dur * sr), sampleRate: sr, numberOfChannels: 1 });
  const d = out.getChannelData(0);
  const N = Math.round(sr / f);
  const buf = new Float32Array(N);
  let seed = 7;
  for (let i = 0; i < N; i++) { seed = (seed * 9301 + 49297) % 233280; buf[i] = (seed / 233280) * 2 - 1; }
  let idx = 0, last = 0;
  for (let i = 0; i < d.length; i++) {
    const cur = buf[idx];
    const next = buf[(idx + 1) % N];
    const v = 0.5 * (cur + next) * 0.996;
    buf[idx] = v;
    idx = (idx + 1) % N;
    // brighter attack transient + body
    const s = cur * (i < 300 ? 1.2 : 1);
    d[i] = s * 0.8 + last * 0.2;
    last = s;
  }
  let pk = 0;
  for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  for (let i = 0; i < d.length; i++) d[i] = (d[i] / pk) * 0.85 * Math.min(1, (d.length - i) / 2000);
  return out;
}

const shaku = () => render(1.4, (c) => {
  const C5 = 523.25;
  const o = c.createOscillator(); o.frequency.value = C5;
  const o2 = c.createOscillator(); o2.frequency.value = C5 * 2;
  const vib = c.createOscillator(); vib.frequency.value = 5;
  const vg = c.createGain(); vg.gain.setValueAtTime(0, 0); vg.gain.linearRampToValueAtTime(7, 0.6);
  vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
  const g = c.createGain();
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.5, 0.09); g.gain.setValueAtTime(0.45, 1.0); g.gain.linearRampToValueAtTime(0, 1.4);
  const g2 = c.createGain(); g2.gain.value = 0.12;
  o.connect(g); o2.connect(g2).connect(g);
  // breath
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 1.4, 53);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = C5 * 2; bp.Q.value = 3;
  const ng = c.createGain(); ng.gain.setValueAtTime(0.35, 0); ng.gain.exponentialRampToValueAtTime(0.06, 0.25); ng.gain.linearRampToValueAtTime(0, 1.4);
  n.connect(bp).connect(ng).connect(c.destination);
  g.connect(c.destination);
  o.start(0); o2.start(0); vib.start(0); n.start(0);
  o.stop(1.4); o2.stop(1.4); vib.stop(1.4);
});


// --- the second tape's funk section: clavinet, drawbar organ, Moog bass, talk box, cowbell, congas ----

const clav = () => render(0.45, (c) => {
  // a struck string with a bright, nasal pickup: narrow pulse through a peaky high-pass
  const g = c.createGain(); env(g, 0, 0.001, 0.7, 0.4);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420; hp.Q.value = 3;
  const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 2400; pk.gain.value = 9; pk.Q.value = 1.4;
  const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = C4;
  const o2 = c.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = C4; // phase-shifted copy, inverted: a pulse wave
  const inv = c.createGain(); inv.gain.value = -1;
  const d = c.createDelay(); d.delayTime.value = 0.12 / C4;
  o1.connect(hp); o2.connect(d).connect(inv).connect(hp);
  hp.connect(pk).connect(shaper(c, 1.6)).connect(g).connect(c.destination);
  for (const o of [o1, o2]) { o.start(0); o.stop(0.45); }
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.01, 81);
  const ng = c.createGain(); env(ng, 0, 0.0004, 0.3, 0.006);
  n.connect(ng).connect(c.destination); n.start(0);
});

const organ = () => render(1.6, (c) => {
  // drawbars 8' 4' 2 2/3' 2' 1 3/5' with a percussive third harmonic and a slow rotary wobble
  const g = c.createGain(); env(g, 0, 0.008, 0.32, 1.5, 0.3, 0.05);
  const trem = c.createGain(); trem.gain.value = 1;
  const lfo = c.createOscillator(); lfo.frequency.value = 6.4;
  const lg = c.createGain(); lg.gain.value = 0.12; lfo.connect(lg).connect(trem.gain);
  const bars: [number, number][] = [[0.5, 0.5], [1, 1], [2, 0.7], [3, 0.45], [4, 0.35], [5, 0.15]];
  for (const [m, a] of bars) {
    const o = c.createOscillator(); o.frequency.value = C4 * m;
    const og = c.createGain(); og.gain.value = a * 0.3;
    o.connect(og).connect(trem); o.start(0); o.stop(1.6);
  }
  const p = c.createOscillator(); p.frequency.value = C4 * 3;
  const pg = c.createGain(); env(pg, 0, 0.002, 0.35, 0.25);
  p.connect(pg).connect(trem); p.start(0); p.stop(0.4);
  trem.connect(shaper(c, 1.3)).connect(g).connect(c.destination);
  lfo.start(0); lfo.stop(1.6);
});

const moog = () => render(0.8, (c) => {
  // fat mono synth bass: saw + square an octave down into a resonant, enveloped low-pass
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 9;
  lp.frequency.setValueAtTime(180, 0); lp.frequency.exponentialRampToValueAtTime(1900, 0.012); lp.frequency.exponentialRampToValueAtTime(260, 0.32);
  const g = c.createGain(); env(g, 0, 0.003, 0.6, 0.75, 0.22, 0.08);
  const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = C2;
  const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = C2 / 2;
  const o3 = c.createOscillator(); o3.type = 'sawtooth'; o3.frequency.value = C2; o3.detune.value = 7;
  const m2 = c.createGain(); m2.gain.value = 0.6;
  o1.connect(lp); o3.connect(lp); o2.connect(m2).connect(lp);
  lp.connect(shaper(c, 2)).connect(g).connect(c.destination);
  for (const o of [o1, o2, o3]) { o.start(0); o.stop(0.8); }
});

const talk = () => render(0.7, (c) => {
  // a talk-box "wow": buzzy saw through two formant filters that glide from "oo" to "ah"
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C3;
  const o2 = c.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = C3; o2.detune.value = 8;
  const mix = c.createGain(); mix.gain.value = 0.5;
  o.connect(mix); o2.connect(mix);
  const g = c.createGain(); env(g, 0, 0.02, 0.9, 0.62, 0.4, 0.05);
  const out = c.createGain(); out.gain.value = 1;
  for (const [f0, f1, q, a] of [[300, 750, 7, 1], [870, 1150, 9, 0.7], [2250, 2500, 10, 0.35]] as [number, number, number, number][]) {
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, 0); bp.frequency.linearRampToValueAtTime(f0, 0.04); bp.frequency.exponentialRampToValueAtTime(f1, 0.22);
    const bg = c.createGain(); bg.gain.value = a * 3;
    mix.connect(bp).connect(bg).connect(out);
  }
  out.connect(shaper(c, 1.4)).connect(g).connect(c.destination);
  o.start(0); o2.start(0); o.stop(0.7); o2.stop(0.7);
});

const cowbell = () => render(0.35, (c) => {
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 820; bp.Q.value = 2.5;
  const g = c.createGain(); env(g, 0, 0.001, 0.8, 0.3);
  for (const f of [545, 815]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(bp); o.start(0); o.stop(0.35); }
  bp.connect(g).connect(c.destination);
});

const conga = (f: number, slap: boolean) => render(slap ? 0.18 : 0.5, (c) => {
  const o = c.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(f * 1.25, 0); o.frequency.exponentialRampToValueAtTime(f, 0.03);
  const g = c.createGain(); env(g, 0, 0.001, 0.85, slap ? 0.12 : 0.45);
  o.connect(g).connect(c.destination); o.start(0); o.stop(0.5);
  noiseHit(c, 0, slap ? 0.06 : 0.02, 'bandpass', slap ? 2600 : 1200, 1.1, slap ? 0.9 : 0.35, slap ? 83 : 84);
});

// ---- sound effects of their own (nothing the Walkman's tunes play) ------------------------------

/** a scatter of hands clapping, for a crowd that liked what it saw */
const sfxApplause = () => render(1.6, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 1.6, 77);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 0.9;
  const g = c.createGain(); g.gain.setValueAtTime(0, 0);
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // dense at first, thinning out
  for (let t = 0.005; t < 1.45; t += 0.012 + rnd() * 0.03 * (1 + t * 2)) {
    const p = Math.min(0.95, (0.8 + rnd() * 1.2) * (1 - t / 1.6));
    g.gain.setValueAtTime(p, t); g.gain.exponentialRampToValueAtTime(0.02, t + 0.011);
  }
  g.gain.setValueAtTime(0.02, 1.47); g.gain.linearRampToValueAtTime(0, 1.55);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});

/** a pea whistle: a high tone with the pea's trill */
const sfxWhistle = () => render(0.7, (c) => {
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 2900;
  const lfo = c.createOscillator(); lfo.frequency.value = 38;
  const dep = c.createGain(); dep.gain.value = 140;
  lfo.connect(dep).connect(o.frequency);
  const am = c.createGain(); am.gain.value = 0.7;
  const lfoA = c.createGain(); lfoA.gain.value = 0.3; lfo.connect(lfoA).connect(am.gain);
  const g = c.createGain(); env(g, 0, 0.01, 0.35, 0.55, 0.6, 0.06);
  o.connect(am).connect(g).connect(c.destination);
  o.start(0); lfo.start(0); o.stop(0.7); lfo.stop(0.7);
});

/** a car horn: two detuned square tones through a boxy filter */
const sfxHorn = () => render(0.7, (c) => {
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.2;
  const g = c.createGain(); env(g, 0, 0.008, 0.45, 0.6, 0.8, 0.05);
  for (const f of [415, 523]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(bp); o.start(0); o.stop(0.7); }
  bp.connect(g).connect(c.destination);
});

/** a tyre screech: a squealing tone wobbling over rough noise */
const sfxScreech = () => render(0.9, (c) => {
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1500, 0); o.frequency.linearRampToValueAtTime(1150, 0.85);
  const wob = c.createOscillator(); wob.frequency.value = 23; const wd = c.createGain(); wd.gain.value = 60; wob.connect(wd).connect(o.frequency);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 6;
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.9, 31);
  const nb = c.createBiquadFilter(); nb.type = 'highpass'; nb.frequency.value = 2500;
  const ng = c.createGain(); ng.gain.value = 0.25;
  const g = c.createGain(); env(g, 0, 0.02, 0.4, 0.8, 0.5, 0.08);
  o.connect(bp).connect(g); n.connect(nb).connect(ng).connect(g); g.connect(c.destination);
  o.start(0); wob.start(0); n.start(0); o.stop(0.9); wob.stop(0.9);
});

/** an aerosol's hiss */
const sfxHiss = () => render(0.8, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.8, 53);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4500;
  const g = c.createGain(); env(g, 0, 0.02, 0.5, 0.7, 0.7, 0.06);
  n.connect(hp).connect(g).connect(c.destination); n.start(0);
});

export async function buildSampleBank(onProgress?: (p: number) => void): Promise<SampleBank> {
  const jobs: [string, () => Promise<AudioBuffer>][] = [
    ['kick', kick], ['snare', () => snare(190, 0.9, 0.24)], ['snare2', () => snare(240, 1, 0.16)], ['rim', () => snare(420, 0.4, 0.05)],
    ['clap', clap], ['hat', () => hat(false)], ['ohat', () => hat(true)], ['shaker', shaker], ['crash', crash],
    ['tomL', () => tom(90)], ['tomH', () => tom(150)],
    ['slap', slapBass], ['sub', subBass], ['ep', epiano], ['brass', brass], ['orch', orchHit], ['wah', wahGuitar], ['lead', lead], ['pad', pad],
    ['riser', riser], ['vinyl', vinyl],
    ['thump', () => thump(70, 0.25)], ['land', () => thump(55, 0.18)], ['bounce', () => thump(110, 0.14)],
    ['taiko', taiko], ['shime', shime], ['kane', kane], ['shaku', shaku],
    ['sfxPop', sfxPop], ['sfxWheels', sfxWheels], ['sfxCatch', sfxCatch], ['sfxFlick', sfxFlick], ['sfxSwat', sfxSwat], ['sfxSqueak', sfxSqueak],
    ['sfxJet', sfxJet], ['sfxRattle', sfxRattle], ['sfxStroke', sfxStroke],
    ['sfxApplause', sfxApplause], ['sfxWhistle', sfxWhistle], ['sfxHorn', sfxHorn], ['sfxScreech', sfxScreech], ['sfxHiss', sfxHiss],
    ['clank', clank], ['swish', swish], ['grind', grindLoop], ['falls', fallsLoop], ['jet', engineLoop(false)], ['prop', engineLoop(true)], ['roll', rollLoop], ['whoosh', whoosh],
    ['clav', clav], ['organ', organ], ['moog', moog], ['talk', talk], ['cowbell', cowbell],
    ['congaHi', () => conga(330, false)], ['congaLo', () => conga(220, false)], ['congaSlap', () => conga(340, true)],
    ['blipHi', () => blip(880)], ['blipLo', () => blip(440)], ['ding', () => blip(1320, 0.3, 'triangle')], ['tick', () => blip(2000, 0.03)],
    ...SIDE_D_SYNTHS,
  ];
  const bank: SampleBank = {};
  let done = 0;
  // render in small parallel batches to keep the main thread responsive
  for (let i = 0; i < jobs.length; i += 6) {
    const batch = jobs.slice(i, i + 6);
    const res = await Promise.all(batch.map(([, f]) => f()));
    batch.forEach(([k], j) => { bank[k] = res[j]; });
    done += batch.length;
    onProgress?.(done / jobs.length);
  }
  bank.koto = koto();
  // tame anything that renders hotter than full scale
  for (const b of Object.values(bank)) {
    for (let ch = 0; ch < b.numberOfChannels; ch++) {
      const d = b.getChannelData(ch);
      let pk = 0;
      for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
      if (pk > 0.95) { const k = 0.95 / pk; for (let i = 0; i < d.length; i++) d[i] *= k; }
    }
  }
  return bank;
}
