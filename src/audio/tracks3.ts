import type { Track } from './sequencer';

// Side C of the Walkman tape: five boom-bap and lo-fi hip-hop tunes built on a fresh crate of
// recordings (a Rhodes, vibraphone, flute, alto sax, stand-up bass and an 808, vintage drum hits,
// record scratches, "yeah" shouts and a vinyl bed; see public/samples/CREDITS.md). Same tracker
// notation as tracks.ts. Swung sixteenths, kick and snare on the one and three-and-the-two-and-four,
// lazy chords, a head-nod bassline and a scratch fill at the turnaround.

const rest = (bars: number) => Array(bars * 16).fill('.').join(' ');
const at = (bar: number, totalBars: number, content: string) => [rest(bar), content, rest(totalBars - bar - 1)].filter(Boolean).join(' ');
const bars = (...b: string[]) => b.join(' | ');
const hold = (c: string, steps = 16) => [c, ...Array(steps - 1).fill('-')].join(' ');
const one = (s: string) => `${s} ${rest(1).slice(2)}`;
/** a lazy chord stab: on the one, again on the and-of-two, a ghost on the last 16th */
const lazy = (c: string) => `${c}! - - - . . . ${c}? - - . . . . ${c}? .`;
/** a held chord, re-struck half way through the bar */
const two = (c: string) => `${c}! - - - - - - - ${c}? - - - - - - -`;

// ---------------------------------------------------------------------------
// 1. DUSTY CRATES — 88 BPM, D minor. Rhodes over a boom-bap kit, stand-up bass, scratch turnarounds.
// ---------------------------------------------------------------------------
const DM9 = 'D3+F3+A3+C4+E4', G7 = 'G3+B3+D4+F4', CM7 = 'C3+E3+G3+B3', A7 = 'A3+C#4+E4+G4', BBM7 = 'Bb2+D3+F3+A3', EM7B5 = 'E3+G3+Bb3+D4';

export const DUSTY_CRATES: Track = {
  id: 'dusty', title: 'DUSTY CRATES', artist: 'THE CRATE DIGGAS', bpm: 88, swing: 0.2,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . x . . . X . . x . .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . . . . . . X . . o' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.55, grid: 'x . o . x . o . x . o . x . o x' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: '. . . . . . . . . . . . . . x .' },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.4, pan: 0.25, grid: bars('. . . . . . . . . . . . . . . .', '. . . o . . . . . . . . . . . o') },
    bass: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.1, grid: bars(
      'D2! - - . . . D2? . F2 - . . A2 - G2 .', 'G2! - - . . . G2? . B2 - . . D3 - C3 .',
      'C2! - - . . . C2? . E2 - . . G2 - E2 .', 'A1! - - . . . A1? . C#2 - . . E2 - . .') },
    rhodes: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 1, grid: bars(lazy(DM9), lazy(G7), lazy(CM7), lazy(A7)) },
    rhodesB: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 1, grid: bars(two(DM9), two(BBM7), two(EM7B5), two(A7)) },
    vibes: { ch: 'lead', sample: 'vibes', legato: true, gain: 0.8, grid: bars(
      'A4 - . . F4 . A4 - C5 - . . . . . .', 'D5 - . . B4 . G4 - F4 - . . . . . .',
      'E4 . G4 . B4 - . . G4 - . . . . . .', 'C#5 - . . E5 - . . A4 - . . . . . .') },
    flute: { ch: 'lead', sample: 'flute', legato: true, gain: 0.7, grid: bars(
      'F5 - - - E5 - D5 - . . . . . . . .', 'D5 - - - B4 - . . . . . . . . . .',
      'E5 - - - G5 - E5 - . . . . . . . .', 'A5 - - - - - - - . . . . . . . .') },
    voxA: { ch: 'vox', gain: 0.8, grid: bars(rest(1), '. . . . . . . . yeahB . . . . . . .', rest(1), '. . . . . . . . . . . . yeahA . . .') },
    scr: { ch: 'fx', gain: 0.7, grid: at(7, 8, '. . . . . . . . scratchA . . scratchB . . scratchC .') },
    vinyl: { ch: 'fx', gain: 0.55, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['rhodes', 'vinyl', 'rim'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'bass', 'rhodes', 'vibes', 'voxA', 'scr'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'rim', 'bass', 'rhodesB', 'flute', 'scr'] },
    { name: 'break', bars: 4, play: ['rhodesB', 'bass', 'vibes', 'vinyl'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'bass', 'rhodes', 'vibes', 'flute', 'voxA', 'scr'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 2. RAINY WINDOW LOOPS — 82 BPM, A minor. Vibraphone and 808 sub: head-nod rain music.
// ---------------------------------------------------------------------------
const AM9 = 'A3+C4+E4+G4+B4', FM7 = 'F3+A3+C4+E4', DM7 = 'D3+F3+A3+C4', E7 = 'E3+G#3+B3+D4';

export const RAINY_WINDOW_LOOPS: Track = {
  id: 'rainy', title: 'RAINY WINDOW LOOPS', artist: 'UMBRELLA CLUB', bpm: 82, swing: 0.16,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.9, grid: bars('X . . . . . . . . . X . . . x .', 'X . . . . . . x . . X . . . . .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.75, grid: '. . . . X . . . . . . . X . . .' },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.5, pan: -0.2, grid: '. . . x . . . . . . . x . . x .' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x o x o x o x o x o x o x o x r' },
    sub: { ch: 'bass', sample: 'sub808', legato: true, gain: 1, grid: bars(
      'A1! - - - - - . . A1 - . . E2 - . .', 'F1! - - - - - . . F1 - . . C2 - . .',
      'D1! - - - - - . . D1 - . . A1 - . .', 'E1! - - - - - . . E1 - G#1 - B1 - . .') },
    vibes: { ch: 'keys', sample: 'vibes', legato: true, gain: 1, grid: bars(
      'E5 - . . C5 . A4 - E5 - . . G5 - E5 .', 'C5 - . . A4 . F4 - C5 - . . E5 - C5 .',
      'A4 - . . F4 . D4 - A4 - . . C5 - A4 .', 'G#4 - . . B4 . D5 - E5 - . . D5 - B4 .') },
    pad: { ch: 'pad', sample: 'rhodesG', legato: true, gain: 0.8, grid: bars(two(AM9), two(FM7), two(DM7), two(E7)) },
    flute: { ch: 'lead', sample: 'flute', legato: true, gain: 0.65, grid: bars(
      '. . . . . . . . A5 - - - G5 - E5 -', 'F5 - - - . . . . . . . . . . . .',
      '. . . . . . . . D5 - - - E5 - F5 -', 'E5 - - - - - - - . . . . . . . .') },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.55, grid: bars(
      'E5 - - - - - - - D5 - - - C5 - - -', 'A4 - - - - - - - C5 - - - - - . .',
      'D5 - - - - - - - A4 - - - F4 - - -', 'G#4 - - - - - B4 - E5 - - - - - . .') },
    voxA: { ch: 'vox', gain: 0.75, grid: bars(rest(1), rest(1), rest(1), '. . . . . . . . . . . . . . yeahC .') },
    scr: { ch: 'fx', gain: 0.65, grid: at(7, 8, '. . . . . . . . . . . . scratchB . scratchA .') },
    vinyl: { ch: 'fx', gain: 0.6, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['pad', 'vinyl', 'vibes'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'rim', 'hat', 'sub', 'vibes', 'pad', 'voxA'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'rim', 'hat', 'sub', 'pad', 'flute', 'sax', 'scr'] },
    { name: 'drift', bars: 4, play: ['sub', 'pad', 'vibes', 'vinyl'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'rim', 'hat', 'sub', 'vibes', 'pad', 'flute', 'voxA', 'scr'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 3. CORNER STORE CYPHER — 94 BPM, G minor. Alto sax riff, walking stand-up bass, shouts and cuts.
// ---------------------------------------------------------------------------
const GM7 = 'G3+Bb3+D4+F4', CM9 = 'C3+Eb3+G3+Bb3+D4', D7 = 'D3+F#3+A3+C4', EBM7 = 'Eb3+G3+Bb3+D4';

export const CORNER_STORE_CYPHER: Track = {
  id: 'cypher', title: 'CORNER STORE CYPHER', artist: 'BODEGA SOCIAL CLUB', bpm: 94, swing: 0.18,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . . . . . X . . x . .', 'X . . x . . . . . . X . . . . .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . . . . . o X . . .' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x . x o x . x o x . x o x . x o' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.45, grid: '. . . . . . . . . . . . . . . x' },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.4, pan: 0.3, grid: bars('. . . . . . x . . . . . . . . .', '. . . . . . . . . . x . . . x .') },
    bass: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.15, grid: bars(
      'G1! - . G1 . . Bb1 . D2 - . F2 . D2 . Bb1', 'C2! - . C2 . . Eb2 . G2 - . Bb2 . G2 . Eb2',
      'D2! - . D2 . . F#2 . A2 - . C3 . A2 . F#2', 'G1! - . . . . D2 . Eb2 - . D2 . Bb1 . G1') },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'G4 - - Bb4 - D5 - - C5 - Bb4 - G4 - - .', 'Eb5 - - D5 - C5 - - Bb4 - - - G4 - . .',
      'A4 - - C5 - D5 - - F#5 - - D5 - C5 - A4', 'Bb4 - - - - - G4 - . . . . . . . .') },
    keys: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 0.9, grid: bars(lazy(GM7), lazy(CM9), lazy(D7), lazy(EBM7)) },
    vibes: { ch: 'lead', sample: 'vibes', legato: true, gain: 0.7, grid: bars(
      '. . . . . . . . D6 - . . Bb5 . G5 .', '. . . . . . . . G5 - . . Eb5 . C5 .',
      '. . . . . . . . A5 - . . F#5 . D5 .', 'Bb5 - . . G5 - . . . . . . . . . .') },
    voxA: { ch: 'vox', gain: 0.85, grid: bars('yeahA . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . . . yeahB . . . . .', '. . . . . . . . . . . . yeahC . . .') },
    cut: { ch: 'fx', gain: 0.75, grid: bars(rest(1), '. . . . . . scratchA . . . . . scratchB . . .', rest(1), '. . . . . . . . scratchC . scratchA . scratchB . scratchC scratchA') },
    vinyl: { ch: 'fx', gain: 0.5, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['keys', 'vinyl', 'rim', 'voxA'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'rim', 'bass', 'keys', 'sax', 'voxA'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'bass', 'keys', 'vibes', 'cut', 'voxA'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'rim', 'bass', 'keys', 'sax', 'vibes', 'cut', 'voxA'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 4. SUBWAY SAMURAI — 90 BPM, E minor pentatonic. Flute melody, tight trap hats, 808 slides.
// ---------------------------------------------------------------------------
const EM9 = 'E3+G3+B3+D4+F#4', CMAJ7 = 'C3+E3+G3+B3', AMIN7 = 'A2+C3+E3+G3', B7 = 'B2+D#3+F#3+A3';

export const SUBWAY_SAMURAI: Track = {
  id: 'samurai', title: 'SUBWAY SAMURAI', artist: 'TOKEN & TURNSTILE', bpm: 90, swing: 0.08,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.9, grid: bars('X . . . . . . . . . x . X . . .', 'X . . . . . . x . . . . . . X .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . . . . . X . . . . . . .' },
    clap: { ch: 'drums', sample: 'rimS', gain: 0.55, pan: -0.15, grid: '. . . . . . . . x . . . . . . o' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: bars('x o x o x o x o x o x o x o x o', 'x o x r x o x o x r x o x o r r') },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: '. . . . . . . . . . . . . . . x' },
    sub: { ch: 'bass', sample: 'sub808', legato: true, gain: 1, grid: bars(
      'E1! - - - - - - . . . E1 - G1 - . .', 'C1! - - - - - - . . . C1 - E1 - . .',
      'A1! - - - - - - . . . A1 - C2 - . .', 'B1! - - - . . . . B1 - A1 - G1 - E1 -') },
    flute: { ch: 'lead', sample: 'flute', legato: true, gain: 0.85, grid: bars(
      'B4 - - - D5 - E5 - G5 - - - E5 - D5 -', 'E5 - - - G5 - B5 - A5 - - - G5 - E5 -',
      'E5 - - - D5 - B4 - A4 - - - B4 - D5 -', 'E5 - - - - - . . . . . . . . . .') },
    keys: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 0.85, grid: bars(two(EM9), two(CMAJ7), two(AMIN7), two(B7)) },
    vibes: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.55, grid: bars(
      'E5 . B4 . E5 . B4 . E5 . B4 . E5 . B4 .', 'C5 . G4 . C5 . G4 . C5 . G4 . C5 . G4 .',
      'A4 . E4 . A4 . E4 . A4 . E4 . A4 . E4 .', 'B4 . F#4 . B4 . F#4 . B4 . F#4 . B4 . F#4 .') },
    voxA: { ch: 'vox', gain: 0.8, grid: bars(rest(1), '. . . . . . . . . . . . yeahB . . .', rest(1), 'yeahA . . . . . . . . . . . . . . .') },
    cut: { ch: 'fx', gain: 0.7, grid: at(7, 8, '. . . . . . . . scratchC scratchC . scratchA . scratchB . .') },
    vinyl: { ch: 'fx', gain: 0.45, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['keys', 'vibes', 'vinyl'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'sub', 'flute', 'keys', 'voxA'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'sub', 'keys', 'vibes', 'flute', 'cut'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'sub', 'flute', 'keys', 'vibes', 'voxA', 'cut'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 5. LAST BUS BOOM BAP — 86 BPM, F major. Warm Rhodes, mellow sax, vibes, a heavy 808 kick pocket.
// ---------------------------------------------------------------------------
const FMAJ9 = 'F3+A3+C4+E4+G4', EM7 = 'E3+G3+B3+D4', DM9B = 'D3+F3+A3+C4+E4', GM9 = 'G3+Bb3+D4+F4+A4', C13 = 'C3+E3+Bb3+A4';

export const LAST_BUS_BOOM_BAP: Track = {
  id: 'lastbus', title: 'LAST BUS BOOM BAP', artist: 'NIGHT ROUTE N9', bpm: 86, swing: 0.22,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . . . . x X . . . . .', 'X . . . . . . . . . X . . . . x') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x . x . x . x . x . x . x . x o' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: bars('. . . . . . . . . . . . . . x .', '. . . . . . x . . . . . . . x .') },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.35, pan: 0.25, grid: '. . o . . . . . . . o . . . . .' },
    bass: { ch: 'bass', sample: 'sub808', legato: true, gain: 1, grid: bars(
      'F1! - - - - - - . F1 - . . . . A1 .', 'D1! - - - - - - . D1 - . . . . F1 .',
      'G1! - - - - - - . G1 - . . . . Bb1 .', 'C2! - - - - - . . C2 - Bb1 - A1 - G1 -') },
    keys: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 1, grid: bars(lazy(FMAJ9), lazy(DM9B), lazy(GM9), lazy(C13)) },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'A4 - - - C5 - - - A4 - G4 - F4 - . .', 'F4 - - - A4 - - - D5 - - - C5 - . .',
      'Bb4 - - - A4 - - - G4 - - - A4 - Bb4 -', 'C5 - - - - - - - . . . . . . . .') },
    vibes: { ch: 'lead', sample: 'vibes', legato: true, gain: 0.75, grid: bars(
      'C6 - . . A5 . F5 - . . . . A5 . C6 .', 'D6 - . . A5 . F5 - . . . . D5 . F5 .',
      'D6 - . . Bb5 . G5 - . . . . D5 . G5 .', 'E6 - . . C6 . A5 - G5 - . . . . . .') },
    voxA: { ch: 'vox', gain: 0.8, grid: bars(rest(1), rest(1), '. . . . . . . . yeahB . . . . . . .', rest(1)) },
    cut: { ch: 'fx', gain: 0.7, grid: at(7, 8, '. . . . . . . . . . scratchB . scratchA . scratchC scratchB') },
    vinyl: { ch: 'fx', gain: 0.55, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['keys', 'vinyl', 'vibes'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'rim', 'bass', 'keys', 'sax', 'voxA'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'bass', 'keys', 'vibes', 'sax', 'cut'] },
    { name: 'tail', bars: 4, play: ['keys', 'bass', 'vibes', 'vinyl'] },
    { name: 'A2', bars: 8, transpose: 2, play: ['kick', 'snare', 'hat', 'ohat', 'rim', 'bass', 'keys', 'sax', 'vibes', 'voxA', 'cut'] },
  ],
  loopTo: 1,
};

export const SIDE_C: Track[] = [DUSTY_CRATES, RAINY_WINDOW_LOOPS, CORNER_STORE_CYPHER, SUBWAY_SAMURAI, LAST_BUS_BOOM_BAP];
