// Extra synth voices for the proposed revisions (review page only; the game doesn't load them).
// - wahP: the funk wah with its minor-tenth partial swapped for a twelfth, so each note is a
//   neutral power chord instead of a minor triad (the theorist's #1 fix).
// - leadS, subS, talkS, organS: the same voices with a real sustain stage, so tied and held notes
//   last as long as they're written instead of dying with a 0.7–1.6 s one-shot.
import { render, shaper, type SampleBank } from '../audio/samples';
import { SAMPLE_ROOT } from '../audio/engine';

const C2 = 65.406, C3 = 130.81, C4 = 261.63;

/** attack to a peak, ease to a sustain level, hold, then release to silence at the end */
function adsr(g: GainNode, len: number, a: number, peak: number, d: number, sus: number, rel: number) {
  const p = g.gain;
  p.setValueAtTime(0, 0);
  p.linearRampToValueAtTime(peak, a);
  p.linearRampToValueAtTime(sus, a + d);
  p.setValueAtTime(sus, len - rel);
  p.linearRampToValueAtTime(0, len);
}

const wahP = () => render(0.25, (c) => {
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5;
  bp.frequency.setValueAtTime(500, 0); bp.frequency.exponentialRampToValueAtTime(2600, 0.06); bp.frequency.exponentialRampToValueAtTime(900, 0.2);
  const g = c.createGain();
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.9, 0.001); g.gain.exponentialRampToValueAtTime(0.0001, 0.181);
  for (const m of [1, 1.498, 2, 3]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = C3 * m;
    o.connect(bp); o.start(0); o.stop(0.25);
  }
  bp.connect(shaper(c, 3)).connect(g).connect(c.destination);
});

const leadS = () => render(3, (c) => {
  const o = c.createOscillator(); o.type = 'square'; o.frequency.value = C4;
  const lfo = c.createOscillator(); lfo.frequency.value = 6;
  const lg = c.createGain(); lg.gain.setValueAtTime(0, 0); lg.gain.linearRampToValueAtTime(5, 0.3);
  lfo.connect(lg).connect(o.frequency);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
  const g = c.createGain(); adsr(g, 3, 0.005, 0.32, 0.35, 0.22, 0.25);
  o.connect(lp).connect(g).connect(c.destination);
  o.start(0); lfo.start(0); o.stop(3); lfo.stop(3);
});

const subS = () => render(3, (c) => {
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = C2;
  const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = C2 * 2;
  const g = c.createGain(); adsr(g, 3, 0.005, 0.9, 0.45, 0.36, 0.2);
  const g2 = c.createGain(); g2.gain.value = 0.2;
  o.connect(g); o2.connect(g2).connect(g); g.connect(c.destination);
  o.start(0); o2.start(0); o.stop(3); o2.stop(3);
});

const talkS = () => render(2.5, (c) => {
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C3;
  const o2 = c.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = C3; o2.detune.value = 8;
  const mix = c.createGain(); mix.gain.value = 0.5;
  o.connect(mix); o2.connect(mix);
  const g = c.createGain(); adsr(g, 2.5, 0.02, 0.9, 0.4, 0.6, 0.2);
  const out = c.createGain();
  for (const [f0, f1, q, a] of [[300, 750, 7, 1], [870, 1150, 9, 0.7], [2250, 2500, 10, 0.35]] as [number, number, number, number][]) {
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, 0); bp.frequency.linearRampToValueAtTime(f0, 0.04); bp.frequency.exponentialRampToValueAtTime(f1, 0.22);
    const bg = c.createGain(); bg.gain.value = a * 3;
    mix.connect(bp).connect(bg).connect(out);
  }
  out.connect(shaper(c, 1.4)).connect(g).connect(c.destination);
  o.start(0); o2.start(0); o.stop(2.5); o2.stop(2.5);
});

const organS = () => render(3, (c) => {
  const g = c.createGain(); adsr(g, 3, 0.008, 0.32, 0.3, 0.27, 0.15);
  const trem = c.createGain(); trem.gain.value = 1;
  const lfo = c.createOscillator(); lfo.frequency.value = 6.4;
  const lg = c.createGain(); lg.gain.value = 0.12; lfo.connect(lg).connect(trem.gain);
  for (const [m, a] of [[0.5, 0.5], [1, 1], [2, 0.7], [3, 0.45], [4, 0.35], [5, 0.15]] as [number, number][]) {
    const o = c.createOscillator(); o.frequency.value = C4 * m;
    const og = c.createGain(); og.gain.value = a * 0.3;
    o.connect(og).connect(trem); o.start(0); o.stop(3);
  }
  const p = c.createOscillator(); p.frequency.value = C4 * 3;
  const pg = c.createGain(); pg.gain.setValueAtTime(0, 0); pg.gain.linearRampToValueAtTime(0.35, 0.002); pg.gain.exponentialRampToValueAtTime(0.0001, 0.25);
  p.connect(pg).connect(trem); p.start(0); p.stop(0.4);
  trem.connect(shaper(c, 1.3)).connect(g).connect(c.destination);
  lfo.start(0); lfo.stop(3);
});

export async function addExtraSamples(bank: SampleBank) {
  const jobs: [string, () => Promise<AudioBuffer>, number][] = [
    ['wahP', wahP, 48], ['leadS', leadS, 60], ['subS', subS, 36], ['talkS', talkS, 48], ['organS', organS, 60],
  ];
  const out = await Promise.all(jobs.map(([, f]) => f()));
  jobs.forEach(([k, , root], i) => { bank[k] = out[i]; SAMPLE_ROOT[k] = root; });
}
