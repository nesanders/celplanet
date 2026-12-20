// Proposed replacements for the five weakest tunes after Side A (review page only; the game's
// tape is unchanged). Each is written the way the Side A tunes are, since those are the ones
// that work best: one place's own instrument up front (tabla and bansuri, berimbau and agogo,
// vibes and sax), a breakbeat or a live kit under it, a real chord progression, a melody in the
// verse and a hook in the chorus, a break that keeps the band, about 80 seconds before the loop,
// no stutters, and voices no other tune uses.
import type { Track } from '../audio/sequencer';

const rest = (n: number) => Array(n * 16).fill('.').join(' ');
const bars = (...b: string[]) => b.join(' | ');
const hold = (c: string, steps = 16) => [c, ...Array(steps - 1).fill('-')].join(' ');
const at = (bar: number, total: number, content: string) => [rest(bar), content, rest(total - bar - 1)].filter(Boolean).join(' ');
const comp = (c: string) => `. . ${c} - . . . ${c}? . . ${c} - . . . .`;

export interface Replacement { track: Track; replaces: string; pitch: string; why: string }

// ---------------------------------------------------------------------------
// RICKSHAW RUSH — 112 BPM, D minor. Mumbai filmi funk: tabla, bansuri, slap bass, brass line.
// For Right On, Sundown, which borrowed Late Bus Home's changes and dragged at 90 BPM.
// ---------------------------------------------------------------------------
const DM9 = 'F3+A3+C4+E4', BBM7 = 'F3+A3+D4', GM7 = 'F3+Bb3+D4', A7 = 'G3+C#4+E4';

const RICKSHAW: Track = {
  id: 'rickshaw', title: 'RICKSHAW RUSH', artist: 'BOMBAY BANDWIDTH', bpm: 112, swing: 0.08,
  patterns: {
    tabla: { ch: 'perc', sample: 'tablaNa', gain: 0.7, pan: -0.2, grid: bars('F3! . C4 . F3 C4 . F3? . . C4 . F3 . C4? C4', 'F3! . C4 . F3 C4 . F3? . . C4 . Bb2 . C4 C4?') },
    kick: { ch: 'drums', sample: 'kickReal', gain: 0.7, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . . x . . X . . x . .') },
    snare: { ch: 'drums', sample: 'snare2', gain: 0.45, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.55, grid: 'x o x o x o x o x o x o x o x x' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.5, pan: 0.3, grid: 'o x o x o x o x o x o x o x o x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.55, grid: at(0, 8, 'X ' + rest(1).slice(2)) },
    fill: { ch: 'perc', sample: 'tablaNa', gain: 0.75, grid: at(7, 8, 'C4 C4 F3 . C4 C4 F3 . C4 F3 C4 F3 Bb2 . Bb2 Bb2') },
    brk: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.45, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '0 1 2 3 4 5 6 7 0 1 2 3 12 13 14 15') },
    bassA: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'D2! . . D2? . . A1 . D2 . . F2 . E2 . C2', 'Bb1! . . Bb1? . . F1 . Bb1 . . D2 . C2 . A1',
      'G1! . . G1? . . D2 . G1 . . Bb1 . A1 . G1', 'A1! . . A1? . . E1 . A1 . C#2 . E2 . G2 .') },
    epA: { ch: 'keys', sample: 'ep', legato: true, grid: bars(comp(DM9), comp(BBM7), comp(GM7), comp(A7)) },
    epIntro: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(hold(DM9), hold(BBM7), hold(GM7), hold(A7)) },
    // the verse's topline enters halfway through A
    bansuriA: { ch: 'lead', sample: 'bansuri', legato: true, gain: 0.75, grid: bars(rest(1), rest(1), rest(1), rest(1),
      'A4 - - - D5 - - . C5 . A4 . G4 - F4 -', 'A4 - - - - - . . F4 . G4 . A4 - Bb4 -',
      'D5 - - . C5 . Bb4 - A4 - G4 - F4 - G4 -', 'E4 - - - F4 - G4 - A4 - - - C#5 - - -') },
    strings: { ch: 'pad', sample: 'pad', legato: true, gain: 0.35, grid: bars(hold('A4'), hold('A4'), hold('Bb4'), hold('A4')) },
    // chorus: Bbmaj7 C7 Am7 A7, a unison brass line over it
    bassB: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'Bb1! . . Bb1? . . F1 . Bb1 . . D2 . F2 . A1', 'C2! . . C2? . . G1 . C2 . . E2 . G2 . Bb1',
      'A1! . . A1? . . E1 . A1 . . C2 . E2 . G1', 'A1! . . A1? . . E1 . A1 . C#2 . E2 . G2 .') },
    epB: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(comp('A3+D4+F4'), comp('Bb3+E4+G4'), comp('G3+C4+E4'), comp(A7)) },
    brassB: { ch: 'brass', sample: 'brass', legato: true, gain: 0.8, grid: bars(
      'F5! - . D5 . F5 - . G5 . F5 . D5 - . .', 'E5! - . C5 . E5 - . G5 - - . Bb5 - . .',
      'A5! - . G5 . E5 - . C5 . E5 . G5 - . .', 'F5! - - - E5 - D5 - C#5 - - - E5 - . .') },
    padB: { ch: 'pad', sample: 'pad', legato: true, gain: 0.35, grid: bars(hold('D4+F4'), hold('E4+G4'), hold('C4+E4'), hold('C#4+E4')) },
    bansuriBr: { ch: 'lead', sample: 'bansuri', legato: true, gain: 0.7, grid: bars(
      'D5 - - - - - - - C5 - A4 - - - . .', 'Bb4 - - - A4 - G4 - F4 - - - . . . .',
      'G4 - A4 - Bb4 - C5 - D5 - - - E5 - F5 -', 'E5 - - - - - - - C#5 - - - . . . .') },
    bansuriB2: { ch: 'lead', sample: 'bansuri', legato: true, gain: 0.45, grid: bars(
      'D5 - - - - - - - C5 - A4 - - - . .', 'Bb4 - - - A4 - G4 - E4 - - - . . . .',
      'E5 - - - D5 - C5 - A4 - - - . . . .', 'E5 - - - - - - - C#5 - - - . . . .') },
    voxA: { ch: 'vox', grid: bars('sdYuh! . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . ahYes^-2 . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars('sdAhh . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . sdYuh . . . . . . .', '. . . . . . . . ahYes^-3 . . . . . . .') },
    vinyl: { ch: 'fx', gain: 0.6, grid: 'vinyl ' + rest(2).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['tabla', 'epIntro', 'vinyl', 'shaker'] },
    { name: 'A', bars: 8, play: ['tabla', 'kick', 'snare', 'hat', 'crash', 'fill', 'bassA', 'epA', 'bansuriA', 'voxA'] },
    { name: 'B', bars: 8, play: ['tabla', 'brk', 'kick', 'snare', 'hat', 'shaker', 'crash', 'fill', 'bassB', 'epB', 'brassB', 'padB', 'voxB'] },
    { name: 'bridge', bars: 4, play: ['tabla', 'shaker', 'bassA', 'epIntro', 'bansuriBr'] },
    { name: 'A2', bars: 8, play: ['tabla', 'kick', 'snare', 'hat', 'shaker', 'crash', 'fill', 'bassA', 'epA', 'bansuriA', 'strings', 'voxA'] },
    { name: 'B2', bars: 8, play: ['tabla', 'brk', 'kick', 'snare', 'hat', 'shaker', 'crash', 'fill', 'bassB', 'epB', 'brassB', 'padB', 'bansuriB2', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// CAPOEIRA CORNER — 120 BPM, A minor. Salvador street funk: berimbau, agogo, congas, a sung hook.
// For Dance Floor Dateline, which was a second Hands Up Highway.
// ---------------------------------------------------------------------------
const AM7 = 'G3+C4+E4', D9 = 'F#3+C4+E4';

const CAPOEIRA: Track = {
  id: 'capoeira', title: 'CAPOEIRA CORNER', artist: 'RODA RADIO', bpm: 120, swing: 0.12,
  patterns: {
    berimbau: { ch: 'perc', sample: 'berimbau', gain: 0.8, pan: -0.25, grid: bars('X . x . X . . x . . X . x . . .', 'X . x . X . . x . . X . X x . .') },
    agogo: { ch: 'perc', gain: 0.55, pan: 0.2, grid: 'agogoH . agogoL . agogoH . . agogoL . agogoH . agogoL agogoH . agogoL .' },
    conga: { ch: 'perc', gain: 0.7, pan: 0.3, grid: 'congaSlap . . congaHi . . congaLo congaLo congaSlap . . congaHi . congaHi congaLo .' },
    kick: { ch: 'drums', sample: 'kick', gain: 0.75, grid: bars('X . . . . . x . X . . . . . . .', 'X . . . . . x . X . . x . . . .') },
    snare: { ch: 'drums', sample: 'snare', gain: 0.45, grid: '. . . . X . . . . . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.45, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.5, grid: 'x x o x x x o x x x o x x x o x' },
    cuica: { ch: 'perc', sample: 'cuica', gain: 0.5, grid: bars(rest(1), '. . . . . . . . . . . . X . x .') },
    crash: { ch: 'perc', sample: 'crash', gain: 0.55, grid: at(0, 8, 'X ' + rest(1).slice(2)) },
    fill: { ch: 'perc', gain: 0.7, grid: at(7, 8, 'congaHi congaHi congaLo . congaHi congaHi congaLo . congaSlap congaHi congaSlap congaHi congaLo congaLo congaLo congaLo') },
    brk: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.45, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31') },
    // verse: an Am7 / D9 vamp, kalimba ostinato, the sung hook
    bassA: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'A1! . . A2? . . A1 . . G1 . A1 . C2 . E2', 'D2! . . D2? . . A1 . . C2 . D2 . F#2 . A2',
      'A1! . . A2? . . A1 . . G1 . A1 . C2 . E2', 'D2! . . D2? . . A1 . C2 . B1 . A1 . G1 .') },
    epA: { ch: 'keys', sample: 'ep', legato: true, grid: bars(comp(AM7), comp(D9)) },
    kalimba: { ch: 'keys', sample: 'kalimba', gain: 0.55, pan: 0.35, grid: bars('E5 . A5 . C6 . A5 . E5 . G5 . A5 . . .', 'F#5 . A5 . C6 . A5 . F#5 . E5 . D5 . . .') },
    soulA: { ch: 'vox', gain: 0.8, grid: bars('soulC . . . . . . . . . . . . . . .', rest(1), 'soulC^3 . . . . . . . soulC^-2 . . . . . . .', rest(1)) },
    // chorus: Fmaj7 E7 Dm7 E7#9, brass stabs and a sax line
    bassB: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'F1! . . F2? . . C2 . F1 . . A1 . C2 . E2', 'E1! . . E2? . . B1 . E1 . . G#1 . B1 . D2',
      'D2! . . D2? . . A1 . D2 . . F2 . A2 . C2', 'E1! . . E2? . . B1 . E2 . D2 . B1 . G#1 .') },
    epB: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(comp('A3+C4+E4'), comp('G#3+D4+E4'), comp('F3+A3+C4'), comp('G#3+D4+G4')) },
    brassB: { ch: 'brass', sample: 'brass', legato: true, gain: 0.75, grid: bars(
      'A4+C5+E5! - . . . . . A4+C5+E5? . . A4+C5+E5! . . . . .', 'G#4+B4+E5! - . . . . . G#4+D5+E5? . . G#4+B4+D5! . . . . .',
      'F4+A4+D5! - . . . . . F4+A4+D5? . . F4+A4+C5! . . . . .', 'G#4+D5+G5! - - - . . . . G#4+B4+E5! . . . . . . .') },
    saxB: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'E5 - - - C5 - B4 - A4 - - - G4 - A4 -', 'B4 - - - G#4 - - - E4 - - - . . . .',
      'A4 - - - C5 - D5 - E5 - D5 - C5 - A4 -', 'B4 - - - - - - - G#4 - - - . . . .') },
    voxB: { ch: 'vox', grid: bars('ahh . . . ahh . . . . . . . . . . .', 'soulC^-1 . . . . . . . . . . . . . . .', rest(1), rest(1)) },
    voxIntro: { ch: 'vox', grid: bars(rest(3), '. . . . . . . . ahh . . . ahh . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['berimbau', 'agogo', 'kalimba', 'voxIntro'] },
    { name: 'A', bars: 8, play: ['berimbau', 'agogo', 'conga', 'kick', 'snare', 'hat', 'crash', 'fill', 'bassA', 'epA', 'kalimba', 'soulA'] },
    { name: 'B', bars: 8, play: ['berimbau', 'conga', 'brk', 'kick', 'snare', 'clap', 'hat', 'crash', 'fill', 'cuica', 'bassB', 'epB', 'brassB', 'saxB', 'voxB'] },
    { name: 'roda', bars: 4, play: ['berimbau', 'agogo', 'conga', 'bassA', 'epA', 'kalimba', 'soulA'] },
    { name: 'A2', bars: 8, play: ['berimbau', 'agogo', 'conga', 'brk', 'kick', 'snare', 'hat', 'crash', 'fill', 'bassA', 'epA', 'kalimba', 'soulA'] },
    { name: 'B2', bars: 8, play: ['berimbau', 'agogo', 'conga', 'brk', 'kick', 'snare', 'clap', 'hat', 'crash', 'fill', 'cuica', 'bassB', 'epB', 'brassB', 'saxB', 'kalimba', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// PIGEON POST — 124 BPM, G minor. Jet set breaks: a straight-played big break, walking upright,
// vibes comping, flute answers in the verse and a sax hook in the chorus.
// For Concrete Jungle Jive, the slowest of Side C's five near-identical kits.
// ---------------------------------------------------------------------------
const GM9 = 'Bb3+D4+F4+A4', C9 = 'Bb3+D4+E4', D7S9 = 'F#3+C4+F4';

const PIGEON: Track = {
  id: 'pigeon', title: 'PIGEON POST', artist: 'THE AIRMAIL QUARTET', bpm: 124, swing: 0.12,
  patterns: {
    brk: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.8, grid: bars(
      '0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31',
      '32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47', '48 49 50 51 52 53 54 55 48 49 50 51 60 61 62 63') },
    brkBreak: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.75, grid: bars(
      '0 . . . 4 . . . 8 . . . 12 . . .', '16 17 18 19 . . . . 24 25 26 27 . . . .',
      '32 . . . 36 . . . 40 . . . 44 . . .', '48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63') },
    kick: { ch: 'drums', sample: 'kickReal', gain: 0.5, grid: 'X . . . . . . . . . X . . . . .' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.4, grid: '. . x . . . x . . . x . . . x .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.5, grid: at(0, 8, 'X ' + rest(1).slice(2)) },
    bassA: { ch: 'bass', sample: 'upbass', legato: true, grid: bars(
      'G2! . . G2 . . D3 . F3 . . G3 . F3 . D3', 'C3! . . C3 . . G2 . Bb2 . . C3 . E3 . G3',
      'G2! . . G2 . . D3 . F3 . . G3 . A3 . Bb3', 'D3! . . D3 . . A2 . C3 . . D3 . F#3 . A3') },
    subA: { ch: 'bass', sample: 'sub808', legato: true, gain: 0.5, grid: bars(hold('G1'), hold('C2'), hold('G1'), hold('D2')) },
    vibes: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.6, grid: bars(comp(GM9), comp(C9), comp(GM9), comp(D7S9)) },
    vibesHold: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.6, grid: bars(hold(GM9), hold(C9), hold(GM9), hold(D7S9)) },
    fluteA: { ch: 'lead', sample: 'flute', legato: true, gain: 0.7, grid: bars(rest(1), '. . . . . . . . D5 - C5 - Bb4 - G4 -', rest(1), '. . . . . . . . F#4 - A4 - C5 - D5 -') },
    // chorus: Ebmaj7 D7 Gm7 C7
    bassB: { ch: 'bass', sample: 'upbass', legato: true, grid: bars(
      'Eb3! . . Eb3 . . Bb2 . D3 . . Eb3 . G3 . Bb3', 'D3! . . D3 . . A2 . C3 . . D3 . F#3 . A3',
      'G2! . . G2 . . D3 . F3 . . G3 . Bb3 . D3', 'C3! . . C3 . . G2 . Bb2 . . C3 . E3 . D3') },
    subB: { ch: 'bass', sample: 'sub808', legato: true, gain: 0.5, grid: bars(hold('Eb1'), hold('D1'), hold('G1'), hold('C2')) },
    vibesB: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.6, grid: bars(comp('G3+Bb3+D4'), comp('F#3+C4+D4'), comp('F3+Bb3+D4'), comp('Bb3+E4+G4')) },
    saxB: { ch: 'lead', sample: 'sax', legato: true, gain: 0.75, grid: bars(
      'G5 - - . F5 . D5 - Eb5 - - . D5 . Bb4 -', 'A4 - - - C5 - D5 - F#5 - - - . . . .',
      'G5 - - . F5 . D5 - Bb4 - - . A4 . G4 -', 'E5 - - - D5 - C5 - Bb4 - - - . . . .') },
    saxA2: { ch: 'lead', sample: 'sax', legato: true, gain: 0.5, grid: bars('D5 - - - - - . . . . . . . . . .', rest(1), 'Bb4 - - - A4 - G4 - . . . . . . . .', rest(1)) },
    voxA: { ch: 'vox', grid: bars('jgHey! . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . jgWoo . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars('jgGetGo . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . jgOohBaby . . . . . . .', rest(1)) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['vibesHold', 'ohat', 'subA'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'ohat', 'crash', 'bassA', 'subA', 'vibes', 'fluteA', 'voxA'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'ohat', 'crash', 'bassB', 'subB', 'vibesB', 'saxB', 'voxB'] },
    { name: 'break', bars: 4, play: ['brkBreak', 'bassA', 'vibesHold', 'fluteA'] },
    { name: 'A2', bars: 8, play: ['brk', 'kick', 'ohat', 'crash', 'bassA', 'subA', 'vibes', 'fluteA', 'saxA2', 'voxA'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'ohat', 'crash', 'bassB', 'subB', 'vibesB', 'saxB', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// RUSH HOUR RELAY — 140 BPM, D minor. Turnstile Hop's own break and trumpet, played straight over a
// live kit: slap bass, Rhodes and organ, the trumpet as the chorus hook, a sung answer and a count-in.
// For Turnstile Hop, which had no hook beyond its DJ lines and played flat out throughout.
// ---------------------------------------------------------------------------
const RR = { dm9: 'F3+A3+C4+E4', bb: 'F3+A3+D4', gm7: 'F3+Bb3+D4', a7: 'G3+C#4+E4' };

const RELAY: Track = {
  id: 'relay', title: 'RUSH HOUR RELAY', artist: 'THE EXPRESS LANE', bpm: 140, swing: 0.06,
  patterns: {
    brk: { ch: 'drums', sample: 'tsBrk', slices: 64, srcBpm: 105, gain: 0.55, grid: bars(
      '0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31',
      '32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47', '48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63') },
    kick: { ch: 'drums', sample: 'kickReal', gain: 0.7, grid: bars('X . . . . . . . . . X . . . . .', 'X . . . . . . x . . X . . . . .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.5, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.5, grid: 'x o x o x o x o x o x o x o x o' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.4, grid: '. . . . . . . . . . . . . . x .' },
    tamb: { ch: 'perc', sample: 'shaker', gain: 0.45, pan: 0.3, grid: '. . . . x . . . . . . . x . . .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.5, grid: at(0, 8, 'X ' + rest(1).slice(2)) },
    // verse: Dm9 Bbmaj7 Gm7 A7
    bassA: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'D2! . . D2? . . A1 . D2 . . F2 . E2 . C2', 'Bb1! . . Bb1? . . F1 . Bb1 . . D2 . F2 . A1',
      'G1! . . G1? . . D2 . G1 . . Bb1 . D2 . F2', 'A1! . . A1? . . E2 . A1 . C#2 . E2 . G2 .') },
    epA: { ch: 'keys', sample: 'ep', legato: true, grid: bars(comp(RR.dm9), comp(RR.bb), comp(RR.gm7), comp(RR.a7)) },
    epIntro: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(hold(RR.dm9), hold(RR.bb), hold(RR.gm7), hold(RR.a7)) },
    organ: { ch: 'pad', sample: 'organ', legato: true, gain: 0.45, grid: bars(hold('A4'), hold('A4'), hold('Bb4'), hold('A4')) },
    sungA: { ch: 'vox', gain: 0.75, grid: bars(rest(1), '. . . . . . . . fNote^9 . . . fNote^7 . . .', rest(1), '. . . . . . . . fNote^4 . . . fNote^1 . . .') },
    // chorus: Fmaj7 C Dm7 A7, the trumpet's hook
    bassB: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'F1! . . F1? . . C2 . F1 . . A1 . C2 . E2', 'C2! . . C2? . . G1 . C2 . . E2 . G2 . E2',
      'D2! . . D2? . . A1 . D2 . . F2 . A2 . C2', 'A1! . . A1? . . E2 . A1 . C#2 . E2 . G2 .') },
    epB: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(comp('A3+C4+E4'), comp('G3+C4+E4'), comp('F3+A3+C4'), comp(RR.a7)) },
    trumpet: { ch: 'lead', sample: 'tsTrumpet', legato: true, gain: 0.7, grid: bars(
      'A5 - - . G5 . F5 - E5 - - . C5 . E5 -', 'G5 - - - - - . . E5 - C5 - . . . .',
      'F5 - - . E5 . D5 - A5 - - . F5 . D5 -', 'E5 - - - C#5 - - - A4 - - - . . . .') },
    trumpetA2: { ch: 'lead', sample: 'tsTrumpet', legato: true, gain: 0.45, grid: bars(rest(1), rest(1), rest(1), '. . . . . . . . A4 - C#5 - E5 - G5 -') },
    // the break keeps the bass and Rhodes, under a half-speed trumpet
    trumpetBr: { ch: 'lead', sample: 'tsTrumpet', legato: true, gain: 0.6, grid: bars(
      'D5 - - - - - - - F5 - - - E5 - D5 -', 'D5 - - - - - - - . . . . . . . .',
      'Bb4 - - - D5 - - - G5 - - - F5 - - -', 'E5 - - - - - - - C#5 - - - . . . .') },
    count: { ch: 'vox', gain: 0.9, grid: at(3, 4, 'snOne . . . snTwo . . . snThree . . . snFour . . .') },
    voxA: { ch: 'vox', grid: bars('hop! . . . . . . . . . . . . . . .', rest(1), rest(1), rest(1)) },
    voxB: { ch: 'vox', grid: bars(rest(1), rest(1), rest(1), '. . . . . . . . . . . . hop . . .') },
    voxBr: { ch: 'vox', gain: 0.85, grid: bars('wakey . . . . . . . . . . . . . . .', rest(1), rest(1), rest(1)) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['epIntro', 'hat', 'count'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'crash', 'bassA', 'epA', 'sungA', 'voxA'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'ohat', 'tamb', 'crash', 'bassB', 'epB', 'organ', 'trumpet', 'voxB'] },
    { name: 'break', bars: 4, play: ['hat', 'tamb', 'bassA', 'epIntro', 'trumpetBr', 'voxBr'] },
    { name: 'A2', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'ohat', 'crash', 'bassA', 'epA', 'organ', 'sungA', 'trumpetA2', 'voxA'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'ohat', 'tamb', 'crash', 'bassB', 'epB', 'organ', 'trumpet', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// STOOP BOOGALOO — 132 BPM, A minor. A Nuyorican boogaloo: Block Party Panic's bongos, timbale,
// güiro and trombone, a Rhodes montuno and upright bass, and its crowd shouting on every chorus.
// For Block Party Panic, whose steel pan sat above everything and whose voices only came in A.
// ---------------------------------------------------------------------------
const montuno = (lo: string, hi: string) => `${lo} . ${hi} . . ${lo} . ${hi} ${lo} . ${hi} . . ${lo} ${hi} .`;

const BOOGALOO: Track = {
  id: 'boogaloo', title: 'STOOP BOOGALOO', artist: 'THE STOOP SOCIAL CLUB', bpm: 132, swing: 0.1,
  patterns: {
    brk: { ch: 'drums', sample: 'bpBrk', slices: 64, srcBpm: 100, gain: 0.55, grid: bars(
      '0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31',
      '32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47', '48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63') },
    kick: { ch: 'drums', sample: 'bpKick', gain: 0.85, grid: bars('X . . . . . . . . . X . . . . .', 'X . . . . . . x . . X . . . . .') },
    clap: { ch: 'drums', sample: 'clap', gain: 0.45, grid: '. . . . X . . . . . . . X . . .' },
    bongo: { ch: 'perc', sample: 'bpBongoHi', gain: 0.55, pan: -0.4, grid: 'x . o x . . x . x . o x . . x o' },
    timbale: { ch: 'perc', sample: 'bpTimbale', gain: 0.3, pan: 0.4, grid: bars(rest(1), rest(1), rest(1), '. . . . . . . . . . . . X x X X') },
    guiro: { ch: 'perc', sample: 'bpGuiro', gain: 0.35, pan: 0.3, grid: 'X . . . x . . . X . . . x . . .' },
    cowbell: { ch: 'perc', sample: 'cowbell', gain: 0.3, pan: 0.2, grid: 'X . . . X . . . X . X . X . . .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.5, grid: at(0, 8, 'X ' + rest(1).slice(2)) },
    // verse: the boogaloo vamp, Am7 to D7
    bassA: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.1, grid: bars(
      'A2! . . . . . E2 . A2 . . . C3 . E3 .', 'D3! . . . . . A2 . D3 . . . F#3 . A2 .') },
    epA: { ch: 'keys', sample: 'ep', gain: 0.75, grid: bars(montuno('A3+C4', 'E4+G4'), montuno('A3+C4', 'D4+F#4')) },
    boneA: { ch: 'brass', sample: 'bpBone', legato: true, gain: 0.7, grid: bars(
      '. . . . . . . . E4 - - . G4 - E4 -', 'D4 - - - C4 - A3 - . . . . . . . .',
      '. . . . . . . . E4 - - . G4 - A4 -', 'F#4 - - - D4 - - - . . . . . . . .') },
    crowdA: { ch: 'vox', gain: 0.95, grid: bars('bpBigHey! . . . . . . . . . . . . . . .', '. . . . . . . . bpHeyCrowd . . . bpHeyCrowd . . .', rest(1), '. . . . . . . . bpWoah . . . . . . .') },
    // chorus: Dm7 G7 Cmaj7 E7, the crowd calls and the trombone answers
    bassB: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.1, grid: bars(
      'D3! . . . . . A2 . D3 . . . F3 . A2 .', 'G2! . . . . . D3 . G2 . . . B2 . D3 .',
      'C3! . . . . . G2 . C3 . . . E3 . G2 .', 'E2! . . . . . B2 . E2 . . . G#2 . B2 .') },
    epB: { ch: 'keys', sample: 'ep', gain: 0.75, grid: bars(montuno('A3+C4', 'D4+F4'), montuno('B3+D4', 'F4+G4'), montuno('B3+C4', 'E4+G4'), montuno('B3+D4', 'E4+G#4')) },
    boneB: { ch: 'brass', sample: 'bpBone', legato: true, gain: 0.75, grid: bars(
      '. . . . . . . . A4 - G4 - F4 - D4 -', '. . . . . . . . B4 - A4 - G4 - F4 -',
      '. . . . . . . . E4 - G4 - B4 - C5 -', 'B4 - - - G#4 - - - E4 - - - . . . .') },
    crowdB: { ch: 'vox', gain: 0.95, grid: bars('bpHeyCrowd! . . . bpHeyCrowd . . . . . . . . . . .', 'bpYeah . . . . . . . . . . . . . . .', 'bpHeyCrowd! . . . bpHeyCrowd . . . . . . . . . . .', 'bpOw . . . . . . . . . . . bpAhh . . .') },
    // descarga: drums and bass, the montuno, the crowd and scratches trading
    solo: { ch: 'fx', gain: 0.7, grid: bars('. . . . . . . . bpScr2 . bpScr2 . bpScr1 . . .', rest(1), '. . . . . . . . bpScr3 . . . bpScr2 . bpScr1 .', rest(1)) },
    crowdBr: { ch: 'vox', gain: 0.9, grid: bars('bpWoah . . . . . . . . . . . . . . .', 'bpBigHey . . . . . . . . . . . . . . .', 'bpYeah . . . . . . . . . . . . . . .', 'bpBigHey . . . . . . . bpHeyCrowd . . . bpHeyCrowd . . .') },
    introVox: { ch: 'vox', gain: 0.9, grid: at(3, 4, 'bpHeyCrowd . . . bpHeyCrowd . . . bpBigHey . . . . . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['bongo', 'guiro', 'epA', 'introVox'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'clap', 'bongo', 'guiro', 'crash', 'bassA', 'epA', 'boneA', 'crowdA'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'clap', 'bongo', 'cowbell', 'timbale', 'crash', 'bassB', 'epB', 'boneB', 'crowdB'] },
    { name: 'descarga', bars: 4, play: ['brk', 'bongo', 'guiro', 'bassA', 'epA', 'solo', 'crowdBr'] },
    { name: 'A2', bars: 8, play: ['brk', 'kick', 'clap', 'bongo', 'guiro', 'cowbell', 'crash', 'bassA', 'epA', 'boneA', 'crowdA'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'clap', 'bongo', 'cowbell', 'timbale', 'crash', 'bassB', 'epB', 'boneB', 'crowdB'] },
  ],
  loopTo: 1,
};

export const REPLACEMENTS: Record<string, Replacement> = {
  sundown: {
    track: RICKSHAW, replaces: 'sundown',
    pitch: 'Mumbai filmi funk at 112 BPM in D minor. Tabla drives it with a live kit; the bansuri carries the verse; a unison brass line is the chorus hook over Bbmaj7, C7, Am7 and A7. The bridge keeps the bass and Rhodes under a bansuri solo. It uses Sundown\'s own two voices plus a sung "ah yes" no other tune has.',
    why: 'Right On, Sundown scored lowest on the tape (5.5). It borrowed Late Bus Home\'s chord changes, sat at 90 BPM, and its 8-bar bridge sagged. Nothing on the tape is from India; tabla has only appeared as a guest in Souk Shuffle\'s break.',
  },
  dancefloor: {
    track: CAPOEIRA, replaces: 'dancefloor',
    pitch: 'Salvador street funk at 120 BPM in A minor. The berimbau and agogo ostinato is the groove, with a kalimba figure and a sung hook pitched to the chords in the verse. The chorus has brass stabs and a sax line over Fmaj7, E7, Dm7 and E7#9. The roda break keeps the bass and Rhodes. The berimbau and sung samples have never been used on the tape.',
    why: 'Dance Floor Dateline (5.67) was, in all three critics\' words, a second Hands Up Highway: the same strings-and-four-on-the-floor disco in the same tempo range, with the lead an octave too high.',
  },
  turnstile: {
    track: RELAY, replaces: 'turnstile',
    pitch: 'Jet set funk at 140 BPM in D minor, built from Turnstile Hop\'s own crate: its break played straight under a live kit, and its trumpet as the chorus hook over Fmaj7, C, Dm7 and A7. Slap bass and Rhodes carry the verse with a sung answer pitched to the chords; the break keeps the band under a half-speed trumpet. The voices (a sung note, "hop!", a count-in and "wakey wakey") have never been used on the tape.',
    why: 'Turnstile Hop has no hook of its own beyond its DJ lines, and its 160 BPM kit, break and stabs play flat out from start to finish. Its trumpet and break are the strongest things in its crate, so the replacement is built on them.',
  },
  blockparty: {
    track: BOOGALOO, replaces: 'blockparty',
    pitch: 'Nuyorican boogaloo at 132 BPM in A minor, built from Block Party Panic\'s own crate: its bongos, timbale, güiro, break and trombone, now playing the melody. A Rhodes montuno and upright bass take the place of the steel pan and plucked bass. The crowd\'s shouts lead: the verse opens on them, the chorus is a call and response, and the descarga trades them with scratches.',
    why: 'Block Party Panic\'s steel-pan hook plays at E6 to F6, above every other part, and its crowd voices are only heard in A. A boogaloo keeps its Latin block-party idea with the voices leading every section.',
  },
  jungle: {
    track: PIGEON, replaces: 'jungle',
    pitch: 'Jet set breaks at 124 BPM in G minor. A big break plays straight (re-ordered, never stuttered), with walking upright bass over an 808, vibes comping, flute answers in the verse and a sax hook in the chorus. The break thins the drums but keeps the band. It uses Concrete Jungle Jive\'s own four voices.',
    why: 'Concrete Jungle Jive (5.83) was the slowest of Side C\'s five tunes (96 BPM). All five share one drum kit and one scat singer, and its vibes sat in a chipmunk register.',
  },
};
