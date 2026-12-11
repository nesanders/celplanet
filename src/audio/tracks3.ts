import type { Track } from './sequencer';

// Side C of the Walkman tape: five tunes in the Jet Set Radio manner of Hideki Naganuma: jumpy
// breakbeats with ghost snares, chopped funk-guitar and wah loops, a rubbery stand-up bass, scat
// chops, record scratches and a hook on sax, flute or vibes. All of it on a fresh crate of
// recordings (see public/samples/CREDITS.md). Same tracker notation as tracks.ts. The two guitar
// loops are two bars at 120 BPM (a slice is an eighth note), so the tunes built on them run at 120.

const rest = (bars: number) => Array(bars * 16).fill('.').join(' ');
const at = (bar: number, totalBars: number, content: string) => [rest(bar), content, rest(totalBars - bar - 1)].filter(Boolean).join(' ');
const bars = (...b: string[]) => b.join(' | ');
const hold = (c: string, steps = 16) => [c, ...Array(steps - 1).fill('-')].join(' ');
const one = (s: string) => `${s} ${rest(1).slice(2)}`;
/** a lazy chord stab: on the one, again on the and-of-two, a ghost on the last 16th */
const lazy = (c: string) => `${c}! - - - . . . ${c}? - - . . . . ${c}? .`;
/** a held chord, re-struck half way through the bar */
const two = (c: string) => `${c}! - - - - - - - ${c}? - - - - - - -`;


/** a bar of eight loop slices (one per eighth) starting at slice n */
const sl = (n: number) => Array.from({ length: 8 }, (_, i) => `${(n + i) % 16} .`).join(' ');
/** a bar of chopped slices: stutters and jumps */
const chop = (...t: string[]) => t.join(' ');

// ---------------------------------------------------------------------------
// 1. SNEAKER SCRAMBLE — 120 BPM, E minor. Chopped wah-funk loop, rubbery bass, scat and a sax hook.
// ---------------------------------------------------------------------------
export const SNEAKER_SCRAMBLE: Track = {
  id: 'sneaker', title: 'SNEAKER SCRAMBLE', artist: 'GRIND TO THE BEAT', bpm: 120, swing: 0.14,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . x . . x X . . . . .', 'X . . x . . . . . x X . . . x .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . o . o . . X . . o' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x o x x x o x o x o x x x o x o' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: '. . . . . . . . . . . . . . x .' },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.4, pan: 0.3, grid: '. . o . . o . . . . o . . . o o' },
    wah: { ch: 'guitar', sample: 'wahLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars(sl(0), sl(8)) },
    wahB: { ch: 'guitar', sample: 'wahLoopB', slices: 16, srcBpm: 120, gain: 1, grid: bars(sl(0), chop('8 . 9 . 10 . 11 . 12 .', '12~2 . 14 . 15 .')) },
    wahChop: { ch: 'guitar', sample: 'wahLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars(chop('0 . 0 . 2 . 3 . 4~2 . 6 .', '7 . 7~2 .'), chop('8 . 9 . 8 . 11 . 12~2 . 14 .', '15 . 15~2 .')) },
    bass: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.2, grid: bars(
      'E2! - . E2? . . G2 . A2 - . B2 . A2 G2 .', 'E2! - . E2? . . D3 . B2 - . A2 . G2 . E2',
      'A1! - . A1? . . C2 . D2 - . E2 . D2 C2 .', 'B1! - . B1? . . D2 . F#2 - . E2 . D2 B1 .') },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.65, grid: bars(
      'B4 - - D5 - E5 - - G5 - E5 - D5 - B4 -', 'A4 - - - . . E5 - D5 - B4 - . . . .',
      'B4 - - D5 - E5 - - G5 - A5 - G5 - E5 -', 'D5 - - - B4 - - - E5 - - - . . . .') },
    scat: { ch: 'vox', gain: 0.9, grid: bars('scat1 . . . . . . . . . . . scat2 . . .', '. . . . . . . . scat6 . . scat7 . . . .', 'scat3 . scat4 . scat5 . . . . . . . scat2 . . .', '. . . . . . . . scat8 . . . . . . .') },
    cut: { ch: 'fx', gain: 0.75, grid: at(7, 8, '. . . . . . . . scratchA . scratchB . scratchC scratchA scratchB scratchC') },
    vinyl: { ch: 'fx', gain: 0.4, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['wah', 'rim', 'vinyl', 'scat'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'rim', 'wah', 'bass', 'scat', 'cut'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'wahChop', 'bass', 'sax', 'cut'] },
    { name: 'break', bars: 4, play: ['wahB', 'bass', 'rim', 'scat'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'rim', 'wahB', 'bass', 'sax', 'scat', 'cut'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 2. ROOFTOP RECKONING — 120 BPM, C minor. Chopped funk guitar, 808 sub, vibes and flute hooks.
// ---------------------------------------------------------------------------
const CM9 = 'C3+Eb3+G3+Bb3+D4', FM9 = 'F3+Ab3+C4+Eb4+G4', AB7 = 'Ab3+C4+Eb4+Gb4', G7B9 = 'G3+B3+D4+F4+Ab4';

export const ROOFTOP_RECKONING: Track = {
  id: 'rooftop', title: 'ROOFTOP RECKONING', artist: 'SPRAYCAN SYNDICATE', bpm: 120, swing: 0.1,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . . x . . X . . . . .', 'X . . x . . . . . x X . . . x .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . . . o . . X . o .' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x x o x x x o x x x o x x x o x' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: '. . . . . . x . . . . . . . . x' },
    gtr: { ch: 'guitar', sample: 'gtrLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars(sl(0), sl(8)) },
    gtrChop: { ch: 'guitar', sample: 'gtrLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars(chop('0 . 1 . 2 . 3 . 0~2 . 2 .', '3 . 3~2 .'), chop('8 . 9 . 10 . 11 . 12 . 12~2 .', '14 . 15 . ')) },
    sub: { ch: 'bass', sample: 'sub808', legato: true, gain: 0.95, grid: bars(
      'C1! - - - - - . . C1 - . . Eb1 - . G1', 'F1! - - - - - . . F1 - . . Ab1 - . C2',
      'Ab1! - - - - - . . Ab1 - . . Bb1 - . .', 'G1! - - - . . G1 - B1 - D2 - . . . .') },
    vibes: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.85, grid: bars(
      'G5 - . Eb5 . C5 - . G5 . Eb5 - . . . .', 'C6 - . Ab5 . F5 - . C6 . Ab5 - . . . .',
      'Eb6 - . C6 . Ab5 - . Eb5 . Ab5 - . . . .', 'D6 - . B5 . G5 - . D5 - . . . . . .') },
    flute: { ch: 'lead', sample: 'flute', legato: true, gain: 0.7, grid: bars(
      'G5 - - - Eb5 - D5 - C5 - - - . . . .', 'C6 - - - Ab5 - G5 - F5 - - - . . . .',
      'Eb5 - G5 - Bb5 - Ab5 - G5 - - - F5 - Eb5 -', 'D5 - - - F5 - G5 - B5 - - - - - . .') },
    keys: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 0.8, grid: bars(two(CM9), two(FM9), two(AB7), two(G7B9)) },
    scat: { ch: 'vox', gain: 0.9, grid: bars(rest(1), 'scat4 . . . scat5 . . . . . . . scat1 . . .', rest(1), '. . . . . . . . scat7 . scat6 . scat2 . . .') },
    cut: { ch: 'fx', gain: 0.75, grid: bars(rest(1), '. . . . . . . . . . scratchB . scratchA . . .', rest(1), '. . . . . . . . scratchC scratchC . scratchA . scratchB scratchC scratchA') },
    vinyl: { ch: 'fx', gain: 0.4, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['gtr', 'keys', 'vinyl'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'gtr', 'sub', 'vibes', 'scat', 'cut'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'gtrChop', 'sub', 'keys', 'flute', 'cut'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'gtr', 'sub', 'vibes', 'flute', 'scat', 'cut'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 3. GRAFFITI GROOVE PATROL — 126 BPM, A minor. Four-bar sax riff, 16th hats, scat call and response.
// ---------------------------------------------------------------------------
const AM7 = 'A2+C3+E3+G3', D9 = 'D3+F#3+A3+C4+E4', FMAJ7 = 'F3+A3+C4+E4', E7S = 'E3+G#3+B3+D4+F4';

export const GRAFFITI_GROOVE_PATROL: Track = {
  id: 'patrol', title: 'GRAFFITI GROOVE PATROL', artist: 'TAG TEAM TURNTABLE', bpm: 126, swing: 0.12,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . . . . . X . . x . .', 'X . . x . . . . . . X . . . x .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . o . . . o X . . o' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x o x o x o x o x o x o x o x o' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: '. . . . . . . . . . . . . . x .' },
    clap: { ch: 'perc', sample: 'rimS', gain: 0.45, pan: -0.25, grid: '. . . . x . . . . . . . x . . x' },
    bass: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.2, grid: bars(
      'A1! - . A1 . . C2 . E2 - . G2 . E2 . C2', 'D2! - . D2 . . F#2 . A2 - . G2 . F#2 . D2',
      'F1! - . F1 . . A1 . C2 - . E2 . C2 . A1', 'E2! - . E2 . . G#2 . B2 - . A2 . G#2 . E2') },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'E5 - - G5 - A5 - - C6 - A5 - G5 - E5 -', 'D5 - - F#5 - A5 - - G5 - F#5 - D5 - . .',
      'C5 - - E5 - F5 - - A5 - G5 - E5 - C5 -', 'B4 - - - G#4 - B4 - E5 - - - . . . .') },
    keys: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 0.8, grid: bars(lazy(AM7), lazy(D9), lazy(FMAJ7), lazy(E7S)) },
    vibes: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.7, grid: bars(
      'A5 . E5 . A5 . C6 . A5 . E5 . A5 . C6 .', 'A5 . F#5 . A5 . D6 . A5 . F#5 . A5 . D6 .',
      'A5 . F5 . A5 . C6 . A5 . F5 . A5 . C6 .', 'G#5 . E5 . G#5 . B5 . G#5 . E5 . G#5 . B5 .') },
    scat: { ch: 'vox', gain: 0.9, grid: bars('scat1 . . . . . . . scat2 . . . . . . .', 'scat3 . scat4 . scat5 . . . . . . . . . scat7 .', 'scat6 . . . . . . . scat2 . . scat1 . . . .', 'scat3 . scat3 . scat4 . scat5 . scat8 . . . . . . .') },
    cut: { ch: 'fx', gain: 0.75, grid: bars(rest(1), '. . . . . . scratchA . . . . . scratchB . . .', rest(1), 'scratchC . scratchC . scratchA . scratchB . scratchC scratchA scratchB . scratchC scratchA scratchB scratchC') },
    vinyl: { ch: 'fx', gain: 0.4, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['keys', 'vibes', 'vinyl', 'scat'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'clap', 'bass', 'keys', 'sax', 'cut'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'clap', 'bass', 'vibes', 'scat', 'cut'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'clap', 'bass', 'keys', 'sax', 'vibes', 'scat', 'cut'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 4. CONCRETE JUNGLE JIVE — 96 BPM, G minor. Slow head-nod hip-hop: Rhodes, sax, scratches, scat.
// ---------------------------------------------------------------------------
const GM9 = 'G3+Bb3+D4+F4+A4', EBMAJ7 = 'Eb3+G3+Bb3+D4', CM7 = 'C3+Eb3+G3+Bb3', D7S9 = 'D3+F#3+A3+C4+Eb4';

export const CONCRETE_JUNGLE_JIVE: Track = {
  id: 'jungle', title: 'CONCRETE JUNGLE JIVE', artist: 'MIXTAPE MONKEYS', bpm: 96, swing: 0.2,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 1, grid: bars('X . . . . . . . . . X . . . x .', 'X . . . . . x . . x X . . . . .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.9, grid: '. . . . X . . . . o . . X . . .' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x . o . x . o . x . o . x . o x' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: bars('. . . . . . . . . . . . . . x .', '. . . . . . x . . . . . . . x .') },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.35, grid: '. . . o . . . . . . . o . . . .' },
    sub: { ch: 'bass', sample: 'sub808', legato: true, gain: 0.95, grid: bars(
      'G1! - - - - - . . G1 - . . Bb1 - D2 .', 'Eb1! - - - - - . . Eb1 - . . G1 - Bb1 .',
      'C1! - - - - - . . C1 - . . Eb1 - G1 .', 'D1! - - - . . D1 - F#1 - A1 - . . . .') },
    keys: { ch: 'keys', sample: 'rhodesG', legato: true, gain: 1, grid: bars(lazy(GM9), lazy(EBMAJ7), lazy(CM7), lazy(D7S9)) },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'D5 - - - Bb4 - - - G4 - A4 - Bb4 - D5 -', 'Bb4 - - - G4 - - - Eb5 - - - D5 - . .',
      'C5 - - - Eb5 - - - G5 - F5 - Eb5 - C5 -', 'A4 - - - F#4 - A4 - D5 - - - . . . .') },
    vibes: { ch: 'lead', sample: 'vibes', legato: true, gain: 0.7, grid: bars(
      '. . . . . . . . G5 - . . D6 . Bb5 .', '. . . . . . . . Eb6 - . . Bb5 . G5 .',
      '. . . . . . . . G6 - . . Eb6 . C6 .', 'F#6 - . . D6 - . . A5 - . . . . . .') },
    scat: { ch: 'vox', gain: 0.9, grid: bars(rest(1), 'scat6 . . . . . . . . . scat7 . . . . .', 'scat1 . . . scat2 . . . . . . . . . . .', 'scat3 . scat4 . scat5 . . . scat8 . . . . . . .') },
    cut: { ch: 'fx', gain: 0.8, grid: bars(rest(1), rest(1), '. . . . . . . . . . scratchB . . . scratchA .', 'scratchC . . scratchC . scratchA . scratchB . . scratchC scratchA scratchB scratchC scratchA scratchB') },
    vinyl: { ch: 'fx', gain: 0.55, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['keys', 'vinyl', 'rim', 'scat'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'rim', 'sub', 'keys', 'sax', 'cut'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'sub', 'keys', 'vibes', 'scat', 'cut'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'rim', 'sub', 'keys', 'sax', 'vibes', 'scat', 'cut'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 5. TOKYO TOLLBOOTH — 120 BPM, E minor. Both wah loops, flute lead, a tight bass and a scratch solo.
// ---------------------------------------------------------------------------
export const TOKYO_TOLLBOOTH: Track = {
  id: 'toll', title: 'TOKYO TOLLBOOTH', artist: 'EXPRESSWAY EXPRESS', bpm: 120, swing: 0.16,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . x . . . X . . . . x', 'X . . x . . . . . x X . . . x .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . o . . . o X . o .' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x x o x x o x x x x o x x o x x' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.4, grid: '. . . . . . . x . . . . . . . x' },
    wahA: { ch: 'guitar', sample: 'wahLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars(sl(0), sl(8)) },
    wahB: { ch: 'guitar', sample: 'wahLoopB', slices: 16, srcBpm: 120, gain: 1, grid: bars(sl(0), sl(8)) },
    wahMix: { ch: 'guitar', sample: 'wahLoopB', slices: 16, srcBpm: 120, gain: 1, grid: bars(chop('0 . 1 . 2 . 3 . 4 . 5 .', '6~2 . 7 .'), chop('8 . 8 . 10 . 11 . 12 . 12~2 .', '14 . 15~2 .')) },
    bass: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.2, grid: bars(
      'E2! - . . . . E2? . G2 . . A2 . B2 . A2', 'E2! - . . . . B1? . D2 . . E2 . G2 . F#2',
      'E2! - . . . . E2? . G2 . . A2 . B2 . D3', 'B2! - . A2 . G2 . F#2 . E2 - . D2 . B1 .') },
    flute: { ch: 'lead', sample: 'flute', legato: true, gain: 0.8, grid: bars(
      'B5 - - - G5 - A5 - B5 - - - E6 - D6 -', 'B5 - - - A5 - G5 - E5 - - - . . . .',
      'G5 - A5 - B5 - D6 - E6 - - - D6 - B5 -', 'A5 - - - G5 - - - E5 - - - . . . .') },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.6, grid: bars(
      '. . . . . . . . E5 - - - G5 - A5 -', 'B5 - - - - - - - . . . . . . . .',
      '. . . . . . . . D5 - - - E5 - G5 -', 'A5 - - - - - B5 - . . . . . . . .') },
    scat: { ch: 'vox', gain: 0.9, grid: bars('scat2 . . . . . . . scat6 . . . . . . .', '. . . . . . . . . . . . scat1 . . .', 'scat4 . scat5 . . . . . scat7 . . . . . . .', 'scat3 . . . . . scat8 . . . . . . . . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars('scratchA . scratchB . scratchC scratchC . scratchA scratchB . scratchC . scratchA scratchB scratchC .', rest(1), 'scratchC scratchC scratchA . scratchB . scratchA scratchC . scratchB scratchB . scratchC scratchA scratchB scratchC', rest(1)) },
    cut: { ch: 'fx', gain: 0.75, grid: at(7, 8, '. . . . . . . . scratchB . scratchA . scratchC scratchA scratchB scratchC') },
    vinyl: { ch: 'fx', gain: 0.4, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['wahA', 'vinyl', 'scat'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'wahA', 'bass', 'flute', 'cut'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'wahMix', 'bass', 'sax', 'scat', 'cut'] },
    { name: 'scratch', bars: 4, play: ['kick', 'hat', 'wahB', 'bass', 'solo'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'wahB', 'bass', 'flute', 'sax', 'scat', 'cut'] },
  ],
  loopTo: 1,
};

export const SIDE_C: Track[] = [SNEAKER_SCRAMBLE, ROOFTOP_RECKONING, GRAFFITI_GROOVE_PATROL, CONCRETE_JUNGLE_JIVE, TOKYO_TOLLBOOTH];
