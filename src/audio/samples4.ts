import { render, noiseBuffer, env, shaper } from './samples';

// Synth voices that belong to one Side D tune each (src/audio/tracks4.ts): every tune has its own
// drum kit, bass and keys, so no two tunes on the tape share a synth. Pitched voices are rendered at
// the root in SIDE_D_ROOTS and re-pitched by the sequencer. Prefixes: ts = Turnstile Hop,
// bp = Block Party Panic, tb = Talkbox Turnpike, cf = Crossfader Chaos, lt = Last Train Loco.

const SR = 44100;
const C2 = 65.406, C3 = 130.81, C4 = 261.63, C5 = 523.25;

/** a kick: sine sweep from f0 down to f1, its own drive and click */
const kickOf = (f0: number, f1: number, len: number, drive: number, click: number, lp = 20000) => render(len, (c) => {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(f0, 0); o.frequency.exponentialRampToValueAtTime(f1 * 1.15, 0.06); o.frequency.exponentialRampToValueAtTime(f1, len);
  const g = c.createGain(); env(g, 0, 0.002, 1, len * 0.92);
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
  o.connect(g).connect(shaper(c, drive)).connect(f).connect(c.destination);
  o.start(0); o.stop(len);
  if (click > 0) {
    const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.02, 61);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.8;
    const ng = c.createGain(); env(ng, 0, 0.0005, click, 0.01);
    n.connect(bp).connect(ng).connect(c.destination); n.start(0);
  }
});

/** a snare: a tuned body and a filtered noise wire, each with its own length */
const snareOf = (tone: number, body: number, wire: number, len: number, band: number, seed: number, crush = 0) => render(len + 0.06, (c) => {
  const out = c.createGain(); out.gain.value = 1;
  const o = c.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(tone * 1.6, 0); o.frequency.exponentialRampToValueAtTime(tone, 0.03);
  const og = c.createGain(); env(og, 0, 0.001, body, 0.09);
  o.connect(og).connect(out); o.start(0); o.stop(0.2);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, len + 0.06, seed);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = band; bp.Q.value = 0.7;
  const ng = c.createGain(); env(ng, 0, 0.001, wire, len);
  n.connect(bp).connect(ng).connect(out); n.start(0);
  if (crush) {
    // a stepped transfer curve: a cheap sampler's grit
    const ws = c.createWaveShaper(); const k = 1024, curve = new Float32Array(k);
    for (let i = 0; i < k; i++) { const x = (i / (k - 1)) * 2 - 1; curve[i] = Math.round(x * crush) / crush; }
    ws.curve = curve; out.connect(ws).connect(c.destination);
  } else out.connect(c.destination);
});

/** a noise hat, high-passed, with its own length and colour */
const hatOf = (hp: number, len: number, peak: number, seed: number, metal = 0) => render(len + 0.02, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, len + 0.02, seed);
  const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = c.createGain(); env(g, 0, 0.0008, peak, len);
  n.connect(f).connect(g).connect(c.destination); n.start(0);
  if (metal) for (const r of [1, 1.47, 1.98, 2.63]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = metal * r;
    const og = c.createGain(); env(og, 0, 0.0008, peak * 0.12, len * 0.8);
    o.connect(og).connect(f); o.start(0); o.stop(len);
  }
});

/** Karplus–Strong plucked string at `f` Hz, `damp` sets how fast it dies */
function pluck(f: number, dur: number, damp: number, seed: number, bright = 1): AudioBuffer {
  const out = new AudioBuffer({ length: Math.ceil(dur * SR), sampleRate: SR, numberOfChannels: 1 });
  const d = out.getChannelData(0);
  const N = Math.round(SR / f);
  const buf = new Float32Array(N);
  let s = seed;
  for (let i = 0; i < N; i++) { s = (s * 9301 + 49297) % 233280; buf[i] = (s / 233280) * 2 - 1; }
  // soften the excitation for a rounder, thumbed tone
  for (let p = 0; p < 3 - bright; p++) for (let i = 1; i < N; i++) buf[i] = 0.5 * (buf[i] + buf[i - 1]);
  let idx = 0;
  for (let i = 0; i < d.length; i++) {
    const v = 0.5 * (buf[idx] + buf[(idx + 1) % N]) * damp;
    d[i] = buf[idx];
    buf[idx] = v; idx = (idx + 1) % N;
  }
  let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  for (let i = 0; i < d.length; i++) d[i] = (d[i] / pk) * 0.9 * Math.min(1, (d.length - i) / 1500);
  return out;
}

// ---------------------------------------------------------------- Turnstile Hop
/** DX-style FM bass: a sine carrier, its index snapping shut for the pluck */
const tsFm = () => render(0.6, (c) => {
  const car = c.createOscillator(); car.frequency.value = C2;
  const mod = c.createOscillator(); mod.frequency.value = C2;
  const mg = c.createGain(); mg.gain.setValueAtTime(C2 * 7, 0); mg.gain.exponentialRampToValueAtTime(C2 * 0.6, 0.16);
  mod.connect(mg).connect(car.frequency);
  const g = c.createGain(); env(g, 0, 0.002, 0.9, 0.55);
  car.connect(g).connect(shaper(c, 1.5)).connect(c.destination);
  car.start(0); mod.start(0); car.stop(0.6); mod.stop(0.6);
});
/** a rave-era chord stab: saws in octave and fifth with a square sub, the filter slamming shut */
const tsStab = () => render(0.7, (c) => {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 7;
  lp.frequency.setValueAtTime(7000, 0); lp.frequency.exponentialRampToValueAtTime(500, 0.35);
  const g = c.createGain(); env(g, 0, 0.002, 0.42, 0.62);
  for (const [m, t] of [[1, 'sawtooth'], [1.5, 'sawtooth'], [2, 'sawtooth'], [0.5, 'square']] as [number, OscillatorType][]) for (const d of [-10, 10]) {
    const o = c.createOscillator(); o.type = t; o.frequency.value = C3 * m; o.detune.value = d;
    o.connect(lp); o.start(0); o.stop(0.7);
  }
  lp.connect(shaper(c, 1.6)).connect(g).connect(c.destination);
});

// ---------------------------------------------------------------- Block Party Panic
/** a bongo: a quick high membrane with a finger slap */
const bpBongo = (f: number) => render(0.25, (c) => {
  const o = c.createOscillator(); o.frequency.setValueAtTime(f * 1.35, 0); o.frequency.exponentialRampToValueAtTime(f, 0.025);
  const g = c.createGain(); env(g, 0, 0.001, 0.8, 0.2);
  o.connect(g).connect(c.destination); o.start(0); o.stop(0.25);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.03, 71);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 6; bp.Q.value = 1.5;
  const ng = c.createGain(); env(ng, 0, 0.0004, 0.5, 0.018);
  n.connect(bp).connect(ng).connect(c.destination); n.start(0);
});
/** a timbale: a ringing steel shell under a tight head */
const bpTimbale = () => render(0.5, (c) => {
  const g = c.createGain(); env(g, 0, 0.001, 0.6, 0.45);
  for (const [f, a] of [[480, 1], [1130, 0.4], [1870, 0.3], [3050, 0.18]]) {
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const og = c.createGain(); og.gain.value = a; o.connect(og).connect(g); o.start(0); o.stop(0.5);
  }
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.06, 73);
  const ng = c.createGain(); env(ng, 0, 0.0005, 0.5, 0.04);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2000;
  n.connect(hp).connect(ng).connect(c.destination); n.start(0);
  g.connect(c.destination);
});
/** a güiro scrape: a run of tiny ridged clicks */
const bpGuiro = () => render(0.24, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.24, 79);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 2;
  const g = c.createGain(); g.gain.setValueAtTime(0, 0);
  for (let k = 0; k < 16; k++) { const t = k * 0.013; g.gain.setValueAtTime(0.55 * (1 - k / 22), t); g.gain.setValueAtTime(0.05, t + 0.006); }
  g.gain.setValueAtTime(0, 0.22);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});
/** a thumbed bass string (rendered at C2) */
const bpPluck = () => Promise.resolve(pluck(C2, 1.1, 0.9985, 83, 0));
/** a steel pan note: FM with the inharmonic second partial pans have */
const bpSteel = () => render(1.2, (c) => {
  const car = c.createOscillator(); car.frequency.value = C5;
  const mod = c.createOscillator(); mod.frequency.value = C5 * 2.01;
  const mg = c.createGain(); mg.gain.setValueAtTime(C5 * 1.4, 0); mg.gain.exponentialRampToValueAtTime(C5 * 0.15, 0.5);
  mod.connect(mg).connect(car.frequency);
  const o2 = c.createOscillator(); o2.frequency.value = C5 * 3.98;
  const g2 = c.createGain(); env(g2, 0, 0.002, 0.12, 0.3);
  const g = c.createGain(); env(g, 0, 0.004, 0.5, 1.1);
  car.connect(g); o2.connect(g2).connect(g); g.connect(c.destination);
  for (const o of [car, mod, o2]) { o.start(0); o.stop(1.2); }
});

// ---------------------------------------------------------------- Talkbox Turnpike
/** 303-style acid bass: a saw into a screaming resonant low-pass */
const tbAcid = () => render(0.45, (c) => {
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C2;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 18;
  lp.frequency.setValueAtTime(2600, 0); lp.frequency.exponentialRampToValueAtTime(240, 0.2);
  const g = c.createGain(); env(g, 0, 0.002, 0.45, 0.4, 0.2, 0.05);
  o.connect(lp).connect(shaper(c, 2.6)).connect(g).connect(c.destination);
  o.start(0); o.stop(0.45);
});
/** a supersaw stab: seven detuned saws, bright and short */
const tbSaw = () => render(0.5, (c) => {
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(9000, 0); lp.frequency.exponentialRampToValueAtTime(2400, 0.4);
  const g = c.createGain(); env(g, 0, 0.003, 0.24, 0.45);
  for (const d of [-32, -19, -8, 0, 8, 19, 32]) {
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C4; o.detune.value = d;
    o.connect(hp); o.start(0); o.stop(0.5);
  }
  hp.connect(lp).connect(g).connect(c.destination);
});
/** a second talk box with its own mouth: a square wave that says "yeah-ow", with vibrato */
const tbVox = () => render(0.8, (c) => {
  const o = c.createOscillator(); o.type = 'square'; o.frequency.value = C3;
  const vib = c.createOscillator(); vib.frequency.value = 5.5;
  const vg = c.createGain(); vg.gain.setValueAtTime(0, 0); vg.gain.linearRampToValueAtTime(3, 0.4);
  vib.connect(vg).connect(o.frequency);
  const out = c.createGain();
  for (const [f0, f1, f2, q, a] of [[280, 660, 450, 8, 1], [2250, 1100, 800, 10, 0.6], [2900, 2500, 2400, 12, 0.3]] as number[][]) {
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, 0); bp.frequency.linearRampToValueAtTime(f1, 0.18); bp.frequency.linearRampToValueAtTime(f2, 0.55);
    const bg = c.createGain(); bg.gain.value = a * 2.6;
    o.connect(bp).connect(bg).connect(out);
  }
  const g = c.createGain(); env(g, 0, 0.015, 0.85, 0.75, 0.45, 0.05);
  out.connect(shaper(c, 1.8)).connect(g).connect(c.destination);
  o.start(0); vib.start(0); o.stop(0.8); vib.stop(0.8);
});
/** a laser zap, for the turnarounds */
const tbZap = () => render(0.35, (c) => {
  const o = c.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(3200, 0); o.frequency.exponentialRampToValueAtTime(90, 0.3);
  const g = c.createGain(); env(g, 0, 0.001, 0.3, 0.32);
  o.connect(g).connect(c.destination); o.start(0); o.stop(0.35);
});
/** an electro clap: four claps a hair apart into a short room */
const tbClap = () => render(0.6, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.6, 89);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.9;
  const g = c.createGain(); g.gain.setValueAtTime(0, 0);
  for (let i = 0; i < 4; i++) { g.gain.setValueAtTime(0.85, i * 0.014); g.gain.exponentialRampToValueAtTime(0.08, i * 0.014 + 0.011); }
  g.gain.setValueAtTime(0.6, 0.056); g.gain.exponentialRampToValueAtTime(0.0001, 0.55);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});

// ---------------------------------------------------------------- Crossfader Chaos
/** an 808 that slides down into the note: sine with a pitch glide and a little grit */
const cfSub = () => render(1.3, (c) => {
  const o = c.createOscillator(); o.frequency.setValueAtTime(C2 * 1.5, 0); o.frequency.exponentialRampToValueAtTime(C2, 0.09);
  const g = c.createGain(); env(g, 0, 0.004, 0.95, 1.25);
  o.connect(g).connect(shaper(c, 1.9)).connect(c.destination); o.start(0); o.stop(1.3);
});
/** a glockenspiel bar: bright FM bell */
const cfGlock = () => render(1.0, (c) => {
  const car = c.createOscillator(); car.frequency.value = C5;
  const mod = c.createOscillator(); mod.frequency.value = C5 * 3.5;
  const mg = c.createGain(); mg.gain.setValueAtTime(C5 * 2, 0); mg.gain.exponentialRampToValueAtTime(C5 * 0.05, 0.25);
  mod.connect(mg).connect(car.frequency);
  const g = c.createGain(); env(g, 0, 0.001, 0.45, 0.95);
  car.connect(g).connect(c.destination);
  car.start(0); mod.start(0); car.stop(1); mod.stop(1);
});
/** a tape-hiss bed with the odd wow, to sit under the intro */
const cfHiss = () => render(4, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 4, 97);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3800; bp.Q.value = 0.4;
  const g = c.createGain(); g.gain.value = 0.05;
  const lfo = c.createOscillator(); lfo.frequency.value = 0.7;
  const lg = c.createGain(); lg.gain.value = 0.02; lfo.connect(lg).connect(g.gain);
  n.connect(bp).connect(g).connect(c.destination); n.start(0); lfo.start(0); lfo.stop(4);
});

// ---------------------------------------------------------------- Last Train Loco
/** a reese bass: two saws beating against each other, low-passed */
const ltReese = () => render(0.9, (c) => {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 2;
  const g = c.createGain(); env(g, 0, 0.006, 0.55, 0.85, 0.4, 0.06);
  for (const d of [-14, 14]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C2; o.detune.value = d; o.connect(lp); o.start(0); o.stop(0.9); }
  const s = c.createOscillator(); s.frequency.value = C2 / 2; const sg = c.createGain(); sg.gain.value = 0.5; s.connect(sg).connect(lp); s.start(0); s.stop(0.9);
  lp.connect(shaper(c, 1.7)).connect(g).connect(c.destination);
});
/** a steam whistle: a sour three-pipe chord with breath (pitched, for the hook's punctuation) */
const ltWhistle = () => render(0.9, (c) => {
  const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.3, 0.05); g.gain.setValueAtTime(0.28, 0.65); g.gain.linearRampToValueAtTime(0, 0.88);
  for (const m of [1, 1.26, 1.5]) {
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(C5 * m * 0.97, 0); o.frequency.linearRampToValueAtTime(C5 * m, 0.08);
    o.connect(g); o.start(0); o.stop(0.9);
  }
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.9, 101);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = C5 * 2; bp.Q.value = 2;
  const ng = c.createGain(); ng.gain.value = 0.25;
  n.connect(bp).connect(ng).connect(g); n.start(0);
  g.connect(c.destination);
});
/** brushed snare: a long soft swish with a light tap */
const ltBrush = () => render(0.3, (c) => {
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.3, 103);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 0.6;
  const g = c.createGain(); env(g, 0, 0.015, 0.45, 0.26);
  n.connect(bp).connect(g).connect(c.destination); n.start(0);
});

export const SIDE_D_ROOTS: Record<string, number> = {
  tsFm: 36, tsStab: 48, bpPluck: 36, bpSteel: 72, tbAcid: 36, tbSaw: 60, tbVox: 48, cfSub: 36, cfGlock: 72, ltReese: 36, ltWhistle: 72,
};

export const SIDE_D_SYNTHS: [string, () => Promise<AudioBuffer>][] = [
  // Turnstile Hop: a hard, bright kit
  ['tsKick', () => kickOf(210, 52, 0.32, 3.2, 0.7)], ['tsSnare', () => snareOf(235, 0.55, 0.95, 0.17, 3600, 107)], ['tsHat', () => hatOf(9000, 0.045, 0.4, 109, 520)],
  ['tsOhat', () => hatOf(7500, 0.32, 0.3, 113, 520)], ['tsFm', tsFm], ['tsStab', tsStab],
  // Block Party Panic: hand drums
  ['bpBongoHi', () => bpBongo(420)], ['bpBongoLo', () => bpBongo(290)], ['bpTimbale', bpTimbale], ['bpGuiro', bpGuiro], ['bpPluck', bpPluck], ['bpSteel', bpSteel],
  ['bpKick', () => kickOf(140, 46, 0.45, 1.6, 0.25)], ['bpSnare', () => snareOf(180, 0.8, 0.6, 0.24, 2200, 127)], ['bpHat', () => hatOf(6500, 0.07, 0.3, 131)],
  // Talkbox Turnpike: an electro machine
  ['tbKick', () => kickOf(120, 42, 1.1, 1.4, 0)], ['tbSnare', () => snareOf(300, 0.3, 0.8, 0.12, 5200, 137)], ['tbHat', () => hatOf(10500, 0.03, 0.45, 139)],
  ['tbOhat', () => hatOf(8800, 0.22, 0.3, 149)], ['tbClap', tbClap], ['tbAcid', tbAcid], ['tbSaw', tbSaw], ['tbVox', tbVox], ['tbZap', tbZap],
  // Crossfader Chaos: a dusty, crushed sampler kit
  ['cfKick', () => kickOf(110, 50, 0.38, 2.4, 0.15, 2200)], ['cfSnare', () => snareOf(200, 0.6, 0.85, 0.2, 1800, 151, 9)], ['cfHat', () => hatOf(5800, 0.06, 0.32, 157)],
  ['cfRim', () => snareOf(520, 0.6, 0.25, 0.04, 2600, 163, 12)], ['cfSub', cfSub], ['cfGlock', cfGlock], ['cfHiss', cfHiss],
  // Last Train Loco: a galloping kit with brushes
  ['ltKick', () => kickOf(170, 58, 0.26, 2.8, 0.45)], ['ltSnare', () => snareOf(260, 0.45, 1, 0.14, 4200, 167)], ['ltHat', () => hatOf(8000, 0.05, 0.35, 173, 610)],
  ['ltBrush', ltBrush], ['ltReese', ltReese], ['ltWhistle', ltWhistle],
];
