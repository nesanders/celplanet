import type { Track } from './sequencer';
import { SIDE_B } from './tracks2';
import { SIDE_C } from './tracks3';
import { SIDE_D } from './tracks4';
import { addChops } from './chops';

// The Walkman tape: twenty original tunes (side B is in tracks2.ts), hand-written in the tracker's grid notation (one token per
// 16th, '|' between bars). Breakbeats, slap bass, brass stabs, chopped vocals and scratches.

const rest = (bars: number) => Array(bars * 16).fill('.').join(' ');
const at = (bar: number, totalBars: number, content: string) => [rest(bar), content, rest(totalBars - bar - 1)].filter(Boolean).join(' ');
const bars = (...b: string[]) => b.join(' | ');
const hold = (c: string, steps = 16) => [c, ...Array(steps - 1).fill('-')].join(' ');
const comp = (c: string) => `. . ${c} - . . . ${c}? . . ${c} - . . . .`;
const one = (s: string) => `${s} ${rest(1).slice(2)}`;

// ---------------------------------------------------------------------------
// 1. GLOBE TROTTIN' — 132 BPM, E minor. Breakbeat funk: chopped break, slap bass, wah, brass.
// ---------------------------------------------------------------------------
const EM9 = 'G3+B3+D4+F#4', A13 = 'G3+C#4+F#4', CMAJ7 = 'G3+B3+E4', B7S9 = 'D#4+A4+D5', GMAJ7 = 'F#3+B3+D4', D6 = 'F#3+A3+B3+D4';

export const GLOBE_TROTTIN: Track = {
  id: 'globe', title: "GLOBE TROTTIN'", artist: 'DJ MERCATOR', bpm: 132, swing: 0.1,
  patterns: {
    brkA: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.9, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '0 1 2 3 4 5 6 7 8 9 2 3 12 13 14~2 15~4') },
    brkB: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.9, grid: bars('0 1 2 3 4 5 0 1 8 9 10 11 4 5 14 15', '0 1 2 3 4 5 6 7 0 1 10 11 12~2 . 12~4 .') },
    brkSparse: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.8, grid: bars('0 . . . . . . . 8 . . . . . . .', '0 . . . 4 . . . 8 . . 11 12~2 . 12~4 .') },
    kick: { ch: 'drums', sample: 'kick', gain: 0.55, grid: bars('X . . x . . . . . . X . . . . .', 'X . . x . . . . . . X . . x . .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.5, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', grid: 'x o x o x o x o x o x o x o x o' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.6, grid: '. . . . . . . . . . . . . . x .' },
    shaker: { ch: 'perc', sample: 'shaker', pan: -0.4, grid: 'o x o x o x o x o x o x o x o x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.7, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, 'tomH . tomH . snare . tomL tomL snare2 . snare2 snare2 tomL snare2 snare2~3 snare2~4') },
    bassA: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'E1! - . E2? . . E1 . . E1 . G1 A1 . B1 D2?', 'A1! - . A2? . . A1 . . A1 . C2 C#2 . E2 G1',
      'C2! - . C2? . . C1 . . C2 . E2 G2 . C2 B1', 'B1! - . B2? . . B1 . A1 . F#1 . A1 . B1 D2') },
    epA: { ch: 'keys', sample: 'ep', legato: true, grid: bars(comp(EM9), comp(A13), comp(CMAJ7), `. . ${B7S9} - . . . ${B7S9}? . . ${B7S9} - . ${B7S9}? . .`) },
    wahA: { ch: 'guitar', sample: 'wah', grid: bars(
      '. E3 . E3? E3 . E3? . . E3 . E3? E3 . E3? .', '. A2 . A2? A2 . A2? . . A2 . A2? A2 . A2? .',
      '. C3 . C3? C3 . C3? . . C3 . C3? C3 . C3? .', '. B2 . B2? B2 . B2? . . B2 . B2? D3 . D3? .') },
    brassB: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'G4+B4+E5! - . . . . . G4+B4+E5? . . G4+B4+E5! . . . . .', 'A4+C#5+E5! - . . . . . A4+C#5+E5? . . A4+C#5+E5! . . . . .',
      'G4+C5+E5! - . . . . . G4+C5+E5? . . G4+C5+E5! . . . . .', 'F#4+A4+D#5! - . . . . . . . . F#4+B4+D#5! . F#4+B4+D#5! . . .') },
    leadB: { ch: 'lead', sample: 'lead', legato: true, grid: bars(
      'B4 - . D5 - . E5 - - . D5 . B4 - . .', 'A4 - . B4 - . D5 - - . F#5 . E5 - D5 .',
      'E5 - . D5 - . B4 - - . G4 . A4 - . B4', 'F#5 - - - - - . . E5 . F#5 . A5 - F#5 .') },
    epB: { ch: 'keys', sample: 'ep', legato: true, gain: 0.7, grid: bars(comp(GMAJ7), comp(D6), comp(CMAJ7), comp(B7S9)) },
    bassB: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'G1! - . G2? . . G1 . . G1 . D2 . G2 . F#2', 'D2! - . D2? . . D1 . . D2 . A1 . D2 . C#2',
      'C2! - . C2? . . C1 . . C2 . G1 . B1 . C2', 'B1! - . B2? . . B1 . . B1 . F#1 . A1 . B1') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.45, grid: bars(hold('E4'), hold('E4'), hold('E4'), hold('D#4')) },
    voxA: { ch: 'vox', grid: bars('oohAha! . . . . . . . . . . . . . . .', '. . . . heyF . . . . . . . heyF2 . . .', '. . . . . . . . scatDoom scatDoom . scatBap . . . .', 'letsgo! . . . . . . . yeah~4 . . . yeah . . .') },
    voxB: { ch: 'vox', grid: bars('fresh! . . . . . . . . . . . heyF2 . heyF2 .', 'heyFLong . . . . . . . . . . . woohoo . . .', 'alright . . . . . . . scatDa scatDa . scatDa^3 . . . .', 'yeah! . . . . . . . heyF~2 . heyF~2 . yeah^5~4 . . .') },
    voxBreak: { ch: 'vox', grid: bars('scatDoom4 . . . . . . . . . . . . . . .', 'scatBam . . . . . . . scatBomb . . . . . . .', 'scatDoom4 . . . . . . . . . . . . . . .', 'heyF~2 . heyF~2 . heyF~4 . heyF~4 . letsgo2! . . . . . . .') },
    scr: { ch: 'fx', gain: 0.8, grid: at(7, 8, 'scr2 . . . scr4 scr4 . . scr1 . . . scr5 . . .') },
    scrBreak: { ch: 'fx', grid: bars(rest(1), '. . . . . . . . scr2 . . . . . . .', rest(1), 'scrRec . . . scr4 . . . . . . . . . . .') },
    orchBreak: { ch: 'brass', sample: 'orch', grid: bars('E3! . . . . . . . . . . E3 . . . .', '. . . . . . . . C3! . . . D3! . . .') },
    vinyl: { ch: 'fx', gain: 0.8, grid: 'vinyl ' + rest(2).slice(2) },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
    introVox: { ch: 'vox', grid: bars(rest(1), 'goodMorning . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . heyF~2 . heyF . letsgo! . . .') },
    epIntro: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(hold(EM9), hold(A13), hold(CMAJ7), hold(B7S9)) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['hat', 'epIntro', 'vinyl', 'riser', 'introVox', 'pad'] },
    { name: 'A', bars: 8, play: ['brkA', 'kick', 'snare', 'ohat', 'crash', 'fill', 'scr', 'bassA', 'epA', 'wahA', 'voxA'] },
    { name: 'B', bars: 8, play: ['brkB', 'kick', 'snare', 'ohat', 'shaker', 'crash', 'fill', 'scr', 'bassB', 'brassB', 'leadB', 'epB', 'voxB', 'pad'] },
    { name: 'break', bars: 4, play: ['brkSparse', 'orchBreak', 'voxBreak', 'scrBreak', 'riser', 'shaker'] },
    { name: 'A2', bars: 8, play: ['brkA', 'kick', 'snare', 'ohat', 'shaker', 'crash', 'fill', 'scr', 'bassA', 'epA', 'wahA', 'voxA', 'leadB'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['brkB', 'kick', 'snare', 'ohat', 'shaker', 'crash', 'fill', 'scr', 'bassB', 'brassB', 'leadB', 'epB', 'voxB', 'pad', 'wahA'] },
    { name: 'outro', bars: 4, play: ['brkSparse', 'epIntro', 'vinyl', 'pad', 'shaker'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 2. CONCRETE CARNIVAL — 112 BPM, G minor. Street-parade funk: surdo toms, shakers, brass riffs.
// ---------------------------------------------------------------------------
const GM9 = 'Bb3+D4+F4+A4', C9 = 'Bb3+D4+E4', EBMAJ7 = 'G3+Bb3+D4', D7S9 = 'F#3+C4+F4', BBMAJ7 = 'A3+D4+F4', F7 = 'A3+Eb4+F4';

export const CONCRETE_CARNIVAL: Track = {
  id: 'carnival', title: 'CONCRETE CARNIVAL', artist: 'BLOCO PIXEL', bpm: 112, swing: 0.14,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.7, grid: 'X . . . . . x . X . . . . . x .' },
    surdo: { ch: 'drums', sample: 'tomL', gain: 0.9, grid: '. . . . X . . . . . . . X . . x' },
    tam: { ch: 'perc', sample: 'tomH', gain: 0.45, pan: 0.3, grid: 'x . x x . x . x x . x . x x . x' },
    snare: { ch: 'drums', sample: 'snare2', gain: 0.35, grid: 'o o x o o x o o x o o x o o x o' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.6, grid: '. . . . X . . . . . . . X . . .' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.9, grid: 'X x o x X x o x X x o x X x o x' },
    agogo: { ch: 'perc', grid: bars('agogoH . agogoL . . agogoH . agogoL . agogoH . . agogoL . agogoH .', 'agogoH . agogoL . . agogoH . . agogoL . agogoH . agogoL . . .') },
    cuica: { ch: 'perc', sample: 'cuica', gain: 0.5, pan: 0.35, grid: bars('. . . . . . x . . . . . . . X .', '. . . . . . x . . . x . . . X .') },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    roll: { ch: 'drums', grid: at(7, 8, 'snare2 snare2 snare2 snare2 snare2 snare2 snare2 snare2 tomH tomH tomL tomL snare~2 snare~2 snare~4 snare~4') },
    bassA: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'G1! . . G1 . . D2 . G1 . . Bb1 . C2 . D2', 'C2! . . C2 . . G2 . C2 . . E2 . G1 . Bb1',
      'Eb2! . . Eb2 . . Bb1 . Eb2 . . G1 . Bb1 . Eb2', 'D2! . . D2 . . A1 . D2 . F#1 . A1 . C2 .') },
    epA: { ch: 'keys', sample: 'ep', legato: true, grid: bars(comp(GM9), comp(C9), comp(EBMAJ7), comp(D7S9)) },
    brassA: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      '. . . . . . . . D5! . Bb4 . C5 - D5 .', 'G5! - - . . . . . F5 . E5 . D5 . C5 .',
      '. . . . . . . . Bb4! . G4 . Bb4 - Eb5 .', 'D5! - - - . . A4 . C5 - D5 . F#5 - - .') },
    brassB: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'D5+F5+Bb5! . . D5+F5+Bb5 . . D5+F5+Bb5! . . . . . . . . .', 'C5+F5+A5! . . C5+F5+A5 . . C5+F5+A5! . . . . . . . . .',
      'D5+G5+Bb5! . . D5+G5+Bb5 . . D5+G5+Bb5! . . . . . . . . .', 'C5+Eb5+A5! - - - . . . . F#5+A5+C6! - - - . . . .') },
    bassB: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'Bb1! . . Bb1 . . F2 . Bb1 . . D2 . F2 . Bb1', 'F1! . . F1 . . C2 . F1 . . A1 . C2 . Eb2',
      'G1! . . G1 . . D2 . G1 . . Bb1 . D2 . G1', 'D2! . . D2 . . A1 . D2 . . F#2 . A2 . C2') },
    epB: { ch: 'keys', sample: 'ep', legato: true, gain: 0.7, grid: bars(comp(BBMAJ7), comp(F7), comp(GM9), comp(D7S9)) },
    lead: { ch: 'lead', sample: 'lead', legato: true, gain: 0.8, grid: bars(
      'G5 - . F5 . D5 - . . . Bb4 . C5 - D5 .', 'E5 - - . D5 . C5 - . . . . . . . .',
      'Eb5 - . D5 . Bb4 - . G4 - . Bb4 . C5 - .', 'D5 - - - - - . . . . A4 . C5 . D5 .') },
    voxA: { ch: 'vox', grid: bars('heyHey! . . . . . . . . . . . . . . .', '. . . . . . . . yo . . . yo . . .', 'comeOn . . . . . . . . . . . . . . .', '. . . . heyF . . . heyF2 . . . whoo . . .') },
    voxB: { ch: 'vox', grid: bars('ohyeah! . . . . . . . . . . . heyHey . . .', '. . . . . . . . yeah2 . . . . . . .', 'woohoo . . . . . . . heyF~2 . heyF~2 . . . . .', 'letsgo! . . . . . . . . . . . heyYo . . .') },
    whistle: { ch: 'fx', sample: 'lead', gain: 0.25, grid: bars('C7 . C7 . C7 - - . . . . . . . . .', rest(1), 'C7 . C7 . C7 . C7 . C7 - - . . . . .', rest(1)) },
    crowd: { ch: 'fx', gain: 0.4, grid: one('crowd') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.4, grid: bars(hold('D4'), hold('E4'), hold('D4'), hold('F#4')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['surdo', 'agogo', 'shaker', 'whistle', 'crowd'] },
    { name: 'A', bars: 8, play: ['kick', 'surdo', 'tam', 'snare', 'shaker', 'agogo', 'crash', 'roll', 'bassA', 'epA', 'brassA', 'voxA'] },
    { name: 'B', bars: 8, play: ['kick', 'surdo', 'tam', 'snare', 'clap', 'shaker', 'agogo', 'cuica', 'crash', 'roll', 'bassB', 'epB', 'brassB', 'lead', 'voxB', 'pad'] },
    { name: 'bateria', bars: 4, play: ['surdo', 'tam', 'snare', 'shaker', 'agogo', 'cuica', 'whistle', 'crowd'] },
    { name: 'A2', bars: 8, play: ['kick', 'surdo', 'tam', 'snare', 'shaker', 'agogo', 'crash', 'roll', 'bassA', 'epA', 'brassA', 'voxA', 'lead'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'surdo', 'tam', 'snare', 'clap', 'shaker', 'agogo', 'cuica', 'crash', 'roll', 'bassB', 'epB', 'brassB', 'lead', 'voxB', 'pad'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 3. SKYLINE SPRINT — 124 BPM, D minor. Four-on-the-floor electro funk with a talking wah.
// ---------------------------------------------------------------------------
const DM9 = 'F3+A3+C4+E4', BBMAJ9 = 'A3+C4+D4+F4', GM7 = 'F3+Bb3+D4', A7S9 = 'G3+C4+C#4+F4';

export const SKYLINE_SPRINT: Track = {
  id: 'skyline', title: 'SKYLINE SPRINT', artist: 'THE ROOFTOP SYNDICATE', bpm: 124, swing: 0.05,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', grid: 'X . . . X . . . X . . . X . . o' },
    kickReal: { ch: 'drums', sample: 'kickReal', gain: 0.45, grid: 'X . . . X . . . X . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', grid: bars('. . . . X . . . . . . . X . . .', '. . . . X . . . . . . . X . . x') },
    hat: { ch: 'perc', sample: 'hat', grid: 'o o x o o o x o o o x o o o x o' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.55, grid: '. . x . . . x . . . x . . . x .' },
    rim: { ch: 'perc', sample: 'rim', gain: 0.55, pan: 0.3, grid: '. . . x . . x . . x . . . . x .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    sub: { ch: 'bass', sample: 'sub', legato: true, gain: 0.6, grid: bars(hold('D2'), hold('Bb1'), hold('G1'), hold('A1')) },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'D2! . D3? . . D2 . . F2 . D2 . C3 . A2 .', 'Bb1! . Bb2? . . Bb1 . . D2 . Bb1 . A2 . F2 .',
      'G1! . G2? . . G1 . . Bb1 . G1 . F2 . D2 .', 'A1! . A2? . . A1 . . C#2 . E2 . G2 . A2 .') },
    stab: { ch: 'keys', sample: 'ep', legato: true, grid: bars(
      `. . . . ${DM9}! - . . . . ${DM9}? . . . . .`, `. . . . ${BBMAJ9}! - . . . . ${BBMAJ9}? . . . . .`,
      `. . . . ${GM7}! - . . . . ${GM7}? . . . . .`, `. . . . ${A7S9}! - . . . . ${A7S9}? . ${A7S9} . . .`) },
    wah: { ch: 'guitar', sample: 'wah', grid: bars(
      'D3 . D3? D3 . D3? D3 . D3 . D3? D3 . D3? F3 .', 'D3 . D3? D3 . D3? D3 . D3 . D3? D3 . D3? C3 .',
      'D3 . D3? D3 . D3? D3 . D3 . D3? D3 . D3? Bb2 .', 'C#3 . C#3? C#3 . C#3? C#3 . E3 . E3? E3 . G3 . A3') },
    arp: { ch: 'lead', sample: 'lead', gain: 0.55, grid: bars(
      'D5 F5 A5 C6 A5 F5 D5 F5 A5 C6 A5 F5 D5 F5 A5 E5', 'D5 F5 Bb5 D6 Bb5 F5 D5 F5 Bb5 D6 Bb5 F5 D5 F5 A5 F5',
      'D5 G5 Bb5 D6 Bb5 G5 D5 G5 Bb5 D6 Bb5 G5 D5 G5 Bb5 G5', 'C#5 E5 G5 A5 G5 E5 C#5 E5 G5 A5 G5 E5 C#5 E5 G5 Bb5') },
    hook: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'A5! - - . G5 . F5 - . E5 . D5 - - . .', 'F5! - - . E5 . D5 - . C5 . D5 - - . .',
      'G5! - - . F5 . D5 - . Bb4 . D5 - . F5 .', 'E5! - - - - - . . C#5 . E5 . G5 - A5 .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.45, grid: bars(hold(DM9), hold(BBMAJ9), hold(GM7), hold(A7S9)) },
    vox: { ch: 'vox', grid: bars('letsDoThis! . . . . . . . . . . . . . . .', '. . . . . . . . heyYo . . . . . . .', 'skyYeah . . . . . . . . . . . . . . .', '. . . . heyF . heyF . heyF~2 . heyF~2 . heyF~4 . . .') },
    voxDrop: { ch: 'vox', grid: bars('thinkReady! . . . . . . . . . . . . . . .', rest(1), 'count4F . . . . . . . . . . . . . . .', rest(1)) },
    riser: { ch: 'fx', gain: 0.7, grid: at(2, 4, one('riser')) },
    scr: { ch: 'fx', gain: 0.7, grid: at(7, 8, '. . . . . . . . scr3 . . . scr1 . scr1 .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['hat', 'pad', 'arp', 'riser'] },
    { name: 'build', bars: 4, play: ['kick', 'hat', 'pad', 'arp', 'sub', 'voxDrop', 'riser'] },
    { name: 'A', bars: 8, play: ['kick', 'kickReal', 'clap', 'hat', 'ohat', 'rim', 'crash', 'bass', 'stab', 'wah', 'vox', 'scr'] },
    { name: 'B', bars: 8, play: ['kick', 'kickReal', 'clap', 'hat', 'ohat', 'rim', 'crash', 'bass', 'sub', 'stab', 'hook', 'arp', 'pad', 'scr'] },
    { name: 'break', bars: 4, play: ['hat', 'pad', 'wah', 'voxDrop', 'riser'] },
    { name: 'A2', bars: 8, play: ['kick', 'kickReal', 'clap', 'hat', 'ohat', 'rim', 'crash', 'bass', 'stab', 'wah', 'vox', 'arp', 'scr'] },
    { name: 'B2', bars: 8, play: ['kick', 'kickReal', 'clap', 'hat', 'ohat', 'rim', 'crash', 'bass', 'sub', 'stab', 'hook', 'arp', 'pad', 'wah', 'scr'] },
  ],
  loopTo: 2,
};

// ---------------------------------------------------------------------------
// 4. LATE BUS HOME — 88 BPM, Bb major. Dusty hip-hop: lazy Rhodes, chopped break, vinyl crackle.
// ---------------------------------------------------------------------------
const BBMAJ9b = 'A3+C4+D4+F4', GM9c = 'Bb3+D4+F4+A4', CM9 = 'Bb3+D4+Eb4+G4', F13 = 'A3+Eb4+D4';

export const LATE_BUS_HOME: Track = {
  id: 'latebus', title: 'LATE BUS HOME', artist: 'NIGHT LINE 88', bpm: 88, swing: 0.24,
  patterns: {
    brk: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.75, grid: bars('0 . . . . . . . 8 . . . . . 6 .', '0 . . . . . 2 . 8 . . . . . 14 .') },
    kick: { ch: 'drums', sample: 'kick', gain: 0.7, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . . . . x X . . . . .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.55, grid: bars('. . . . X . . . . . . . X . . o', '. . . . X . . o . . . . X . . .') },
    hat: { ch: 'perc', sample: 'hat', gain: 0.75, grid: 'x . o . x . o . x . o . x . o x' },
    vinyl: { ch: 'fx', gain: 0.9, grid: 'vinyl ' + rest(1).slice(2) },
    keys: { ch: 'keys', sample: 'ep', legato: true, grid: bars(
      `${BBMAJ9b} - - - - - . . . . ${BBMAJ9b}? - . . . .`, `${GM9c} - - - - - . . . . ${GM9c}? - . . . .`,
      `${CM9} - - - - - . . . . ${CM9}? - . . . .`, `${F13} - - - - - . . F3+A3+C4+Eb4 - - - . . . .`) },
    bass: { ch: 'bass', sample: 'sub', legato: true, grid: bars(
      'Bb1 - - - - - . Bb1 . . F1 - - - . .', 'G1 - - - - - . G1 . . D2 - - - . .',
      'C2 - - - - - . C2 . . G1 - - - . .', 'F1 - - - - - . F1 . . A1 - C2 - Eb2 -') },
    lead: { ch: 'lead', sample: 'lead', legato: true, gain: 0.55, grid: bars(
      '. . . . D5 - - . C5 . Bb4 - - - . .', '. . . . . . . . A4 - Bb4 . D5 - - .',
      '. . . . Eb5 - - . D5 . C5 - - - . .', '. . . . . . . . A4 - C5 . F5 - Eb5 .') },
    koto: { ch: 'keys', sample: 'koto', gain: 0.4, pan: 0.4, grid: bars('. . . . . . . . F5 . . D5 . . Bb4 .', rest(1), '. . . . . . . . G5 . . Eb5 . . C5 .', rest(1)) },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.35, grid: bars(hold('D4'), hold('D4'), hold('Eb4'), hold('Eb4')) },
    vox: { ch: 'vox', grid: bars('ohyeahLow . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . soulAh . . . . . . .', rest(1), rest(1), '. . . . . . . . yeahLeg . . . . . . .', 'soulA . . . . . . . . . . . . . . .', rest(1)) },
    scr: { ch: 'fx', gain: 0.6, grid: at(7, 8, '. . . . . . . . scr1 . . scr3 . . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['vinyl', 'keys', 'pad'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'vinyl', 'keys', 'bass', 'vox', 'scr'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'vinyl', 'keys', 'bass', 'lead', 'koto', 'pad', 'scr'] },
    { name: 'C', bars: 4, play: ['vinyl', 'keys', 'koto', 'pad', 'hat'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'vinyl', 'keys', 'bass', 'lead', 'koto', 'vox', 'scr'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 5. TIDE POOL TRICKS — 138 BPM, A minor pentatonic. Taiko breakbeat, koto riff, shakuhachi hook.
// ---------------------------------------------------------------------------
const AM7 = 'G3+C4+E4', FMAJ9 = 'E3+G3+A3+C4', G6 = 'E3+G3+B3+D4', EM7 = 'D4+G4+B4';

export const TIDE_POOL: Track = {
  id: 'tidepool', title: 'TIDE POOL TRICKS', artist: 'KOTO KOMBAT', bpm: 138, swing: 0.08,
  patterns: {
    brk: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.85, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '0 1 2 3 8 9 6 7 0 1 2 3 12~2 13 14~4 .') },
    taiko: { ch: 'drums', sample: 'taiko', gain: 0.9, grid: bars('X . . . . . . . X . . x . . . .', 'X . . . . . X . . . X . X . x x') },
    shime: { ch: 'perc', sample: 'shime', gain: 0.5, pan: 0.3, grid: 'x . x x . x x . x . x x . x x .' },
    kick: { ch: 'drums', sample: 'kick', gain: 0.5, grid: 'X . . . . . . . X . X . . . . .' },
    snare: { ch: 'drums', sample: 'snare', gain: 0.45, grid: '. . . . X . . o . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', grid: 'x x o x x x o x x x o x x x o x' },
    kane: { ch: 'perc', sample: 'kane', gain: 0.35, grid: 'X . . . . . . . . . . . . . . .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    koto: { ch: 'keys', sample: 'koto', gain: 0.75, grid: bars(
      'A4 . C5 . E5 . A5 . G5 . E5 . D5 . C5 .', 'F4 . A4 . C5 . F5 . E5 . C5 . A4 . G4 .',
      'G4 . B4 . D5 . G5 . E5 . D5 . B4 . A4 .', 'E4 . G4 . B4 . E5 . D5 . B4 . G#4 . B4 .') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'A1! - . A2? . . A1 . G1 . A1 . C2 . E2 G2', 'F1! - . F2? . . F1 . E1 . F1 . A1 . C2 E2',
      'G1! - . G2? . . G1 . F#1 . G1 . B1 . D2 G2', 'E1! - . E2? . . E1 . D1 . E1 . G#1 . B1 D2') },
    ep: { ch: 'keys', sample: 'ep', legato: true, gain: 0.7, grid: bars(comp(AM7), comp(FMAJ9), comp(G6), comp(EM7)) },
    shaku: { ch: 'lead', sample: 'shaku', legato: true, gain: 0.9, grid: bars(
      'E5 - - - - - - . D5 - C5 - A4 - - .', 'C5 - - - - - . . D5 - E5 - G5 - - .',
      'G5 - - - - - - . E5 - D5 - B4 - - .', 'E5 - - - - - - - - - - - . . . .') },
    brass: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'C5+E5+A5! . . . . . . . C5+E5+A5! . . . . . . .', 'C5+F5+A5! . . . . . . . C5+F5+A5! . . . . . . .',
      'B4+D5+G5! . . . . . . . B4+D5+G5! . . . . . . .', 'B4+E5+G#5! - - - . . . . . . . . . . . .') },
    vox: { ch: 'vox', grid: bars('ichiNiSan! . . . . . . . . . . . . . . .', '. . . . . . . . hai . . . hai . . .', 'yatta! . . . . . . . . . . . . . . .', '. . . . . . . . sugoi . . . . . . .') },
    voxB: { ch: 'vox', grid: bars('kabukiYo! . . . . . . . . . . . . . . .', rest(1), 'yellOh . . . . . . . . . . . . . . .', 'hai~2 . hai~2 . hai~4 . . . letsgo! . . . . . . .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.4, grid: bars(hold('E4'), hold('E4'), hold('D4'), hold('B3')) },
    scr: { ch: 'fx', gain: 0.7, grid: at(7, 8, 'scr2 . . . scr4 . . . . . scr5 . . . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['taiko', 'kane', 'koto', 'pad'] },
    { name: 'A', bars: 8, play: ['brk', 'taiko', 'kick', 'snare', 'hat', 'crash', 'koto', 'bass', 'ep', 'vox', 'scr'] },
    { name: 'B', bars: 8, play: ['brk', 'taiko', 'shime', 'kick', 'snare', 'hat', 'crash', 'bass', 'ep', 'shaku', 'brass', 'voxB', 'pad', 'scr'] },
    { name: 'drums', bars: 4, play: ['taiko', 'shime', 'kane', 'brk'] },
    { name: 'A2', bars: 8, play: ['brk', 'taiko', 'shime', 'kick', 'snare', 'hat', 'crash', 'koto', 'bass', 'ep', 'shaku', 'vox', 'scr'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['brk', 'taiko', 'shime', 'kick', 'snare', 'hat', 'crash', 'bass', 'ep', 'shaku', 'brass', 'koto', 'voxB', 'pad', 'scr'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 6. MILE HIGH RIOT — 150 BPM, C minor. Big beat: heavy break chops, orchestra hits, scratch solos.
// ---------------------------------------------------------------------------
export const MILE_HIGH_RIOT: Track = {
  id: 'riot', title: 'MILE HIGH RIOT', artist: 'CAPTAIN CONTOUR', bpm: 150, swing: 0.04,
  patterns: {
    brk: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.85, grid: bars('0 . 2 . 4 . 6 . 8 . 10 . 12 . 14 .', '0 . 2 . 4 . 6 . 8 . 10 . 8~2 . 8~4 .') },
    kick: { ch: 'drums', sample: 'kick', gain: 0.8, grid: bars('X . . . . . . . X . X . . . . .', 'X . . . . . . . X . . . . . X .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.65, grid: '. . . . X . . . . . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.55, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'ohat', gain: 0.4, grid: '. . x . . . x . . . x . . . x .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.7, grid: at(0, 4, one('X')) },
    orch: { ch: 'brass', sample: 'orch', grid: bars('C3! . . . . . . . . . . . . . . .', '. . . . . . . . . . . . Eb3! . . .', 'Ab2! . . . . . . . . . . . . . . .', '. . . . . . . . G2! . . . G2! . . .') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'C2! . C2 . . C2 . . Eb2 . C2 . . G1 . Bb1', 'C2! . C2 . . C2 . . F2 . Eb2 . C2 . Bb1 .',
      'Ab1! . Ab1 . . Ab1 . . C2 . Ab1 . . Eb1 . G1', 'G1! . G1 . . G1 . . B1 . D2 . F2 . G2 .') },
    sub: { ch: 'bass', sample: 'sub', legato: true, gain: 0.55, grid: bars(hold('C2', 32), hold('Ab1'), hold('G1')) },
    lead: { ch: 'lead', sample: 'lead', legato: true, grid: bars(
      'G5 - G5 . Eb5 . C5 - . . C5 . D5 . Eb5 .', 'F5 - - . Eb5 . D5 - C5 - - - . . . .',
      'Eb5 - Eb5 . C5 . Ab4 - . . Ab4 . Bb4 . C5 .', 'D5 - - - B4 - - - G4 - - - B4 . D5 .') },
    brass: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'C5+Eb5+G5! . . C5+Eb5+G5! . . . . . . . . . . . .', 'C5+F5+Ab5! . . C5+F5+Ab5! . . . . . . . . . . . .',
      'C5+Eb5+Ab5! . . C5+Eb5+Ab5! . . . . . . . . . . . .', 'B4+D5+G5! - - - . . . . B4+D5+F5! - - - . . . .') },
    scr: { ch: 'fx', grid: bars('scr1 . . scr1 . . scr2 . . . . . . . . .', '. . . . . . . . scr4 scr4 . scr4 . . . .', 'scr3 . . scr3 . . scr5 . . . . . . . . .', '. . . . . . . . scrRec . . . . . . .') },
    vox: { ch: 'vox', grid: bars('ohMyGod! . . . . . . . . . . . . . . .', rest(1), 'letsgo2 . . . . . . . . . . . . . . .', '. . . . . . . . whoo . . . whoo . . .') },
    voxDrop: { ch: 'vox', grid: bars('aOneATwo! . . . . . . . . . . . . . . .', rest(1), 'heyF~4 . heyF~4 . heyF~4 . heyF~4 . heyF2~4 . heyF2~4 . heyF2~4 . heyF2~4 .', 'yeah! . . . . . . . . . . . . . . .') },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.4, grid: bars(hold('G4', 32), hold('Ab4'), hold('G4')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['brk', 'orch', 'riser', 'pad'] },
    { name: 'drop', bars: 4, play: ['brk', 'kick', 'snare', 'hat', 'sub', 'voxDrop', 'riser'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'crash', 'bass', 'orch', 'scr', 'vox'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'crash', 'bass', 'sub', 'lead', 'brass', 'pad'] },
    { name: 'scratch', bars: 4, play: ['brk', 'kick', 'scr', 'sub'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'crash', 'bass', 'sub', 'lead', 'brass', 'orch', 'vox', 'pad'] },
  ],
  loopTo: 2,
};

// ---------------------------------------------------------------------------
// 7. SOUK SHUFFLE — 104 BPM, D Hijaz. Darbuka maqsum over a hip-hop beat, oud plucks, ney hook.
// ---------------------------------------------------------------------------
const DMAJ = 'D4+F#4+A4', EBMAJ = 'Eb4+G4+Bb4', GMIN = 'D4+G4+Bb4', CMIN = 'C4+Eb4+G4';

export const SOUK_SHUFFLE: Track = {
  id: 'souk', title: 'SOUK SHUFFLE', artist: 'DESERT DIAL-UP', bpm: 104, swing: 0.16,
  patterns: {
    doum: { ch: 'drums', sample: 'darbDum', gain: 0.95, grid: bars('X . . . . . . . X . . . . . . .', 'X . . . . . . . X . . X . . . .') },
    tek: { ch: 'perc', sample: 'darbTek', gain: 0.7, pan: 0.2, grid: '. . X . . . X . . . o . X . o .' },
    ka: { ch: 'perc', sample: 'tomH', gain: 0.3, pan: -0.25, grid: '. o . . . o . o . o . . . o . o' },
    kick: { ch: 'drums', sample: 'kick', gain: 0.65, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . . . . . X . . x . .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.5, grid: '. . . . X . . . . . . . X . . .' },
    brk: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.6, grid: bars('0 . 2 . 4 . 6 . 8 . 10 . 12 . 14 .', '0 . 2 . 4 . 6 . 0 . 2 . 12 . 14 .') },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.6, grid: 'x o o x o o x o x o o x o o x o' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.55, grid: at(0, 8, one('X')) },
    roll: { ch: 'drums', grid: at(7, 8, 'tomH tomH tomL . tomH tomH tomL . tomH tomL tomH tomL snare . snare snare') },
    oud: { ch: 'keys', sample: 'oud', gain: 0.95, grid: bars(
      'D3 . Eb3 . F#3 . G3 . A3 . G3 F#3 Eb3 . D3 .', 'Eb3 . D3 . C3 . D3 . Eb3 . F#3 . G3 . A3 .',
      'Bb3 . A3 . G3 . A3 . F#3 . G3 F#3 Eb3 . D3 .', 'C3 . D3 . Eb3 . D3 C3 Bb2 . A2 . D3 . . .') },
    bass: { ch: 'bass', sample: 'sub', legato: true, grid: bars(
      'D2 - . D2 . . A1 . D2 - . C2 . Bb1 . A1', 'Eb2 - . Eb2 . . Bb1 . Eb2 - . D2 . C2 . Bb1',
      'G1 - . G1 . . D2 . G1 - . Bb1 . A1 . G1', 'C2 - . C2 . . G1 . D2 - - . A1 . D2 .') },
    stabs: { ch: 'brass', sample: 'brass', legato: true, gain: 0.8, grid: bars(
      `${DMAJ}! . . ${DMAJ}? . . . . . . . . . . . .`, `${EBMAJ}! . . ${EBMAJ}? . . . . . . . . . . . .`,
      `${GMIN}! . . ${GMIN}? . . . . . . . . . . . .`, `${CMIN}! . . . . . . . ${DMAJ}! - - - . . . .`) },
    ney: { ch: 'lead', sample: 'ney', legato: true, gain: 0.9, grid: bars(
      'A4 - - - G4 - F#4 - Eb4 - - - D4 - - .', 'Eb4 - F#4 - G4 - A4 - Bb4 - - - A4 - - .',
      'G4 - - - F#4 - Eb4 - D4 - Eb4 - F#4 - G4 -', 'A4 - - - - - - - - - - - . . . .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.4, grid: bars(hold('A4'), hold('Bb4'), hold('G4'), hold('F#4')) },
    tabla: { ch: 'perc', sample: 'tablaNa', gain: 0.55, pan: -0.3, grid: bars('. . X . . x . . X . . x . X . .', '. . X . . x . . X . x . x X . x') },
    bansuri: { ch: 'lead', sample: 'bansuri', legato: true, gain: 0.7, grid: bars(
      'D5 - - - - - Eb5 - D5 - C5 - Bb4 - A4 -', 'Bb4 - - - A4 - G4 - A4 - - - - - . .',
      'G4 - A4 - Bb4 - C5 - D5 - - - Eb5 - D5 -', 'C5 - Bb4 - A4 - - - - - - - . . . .') },
    vox: { ch: 'vox', grid: bars('chant! . . . . . . . . . . . . . . .', '. . . . . . . . heyYo . . . . . . .', rest(1), '. . . . . . . . yo . . . yo . . .') },
    voxB: { ch: 'vox', grid: bars('choirOh . . . . . . . . . . . . . . .', '. . . . . . . . alright . . . . . . .', 'chant . . . . . . . . . . . . . . .', '. . . . heyF . . . heyF2 . . . whoo . . .') },
    scr: { ch: 'fx', gain: 0.6, grid: at(7, 8, '. . . . . . . . scr3 . . scr1 . . . .') },
    vinyl: { ch: 'fx', gain: 0.6, grid: 'vinyl ' + rest(2).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['doum', 'tek', 'oud', 'pad', 'vinyl'] },
    { name: 'A', bars: 8, play: ['doum', 'tek', 'ka', 'kick', 'snare', 'shaker', 'crash', 'roll', 'oud', 'bass', 'vox', 'scr'] },
    { name: 'B', bars: 8, play: ['doum', 'tek', 'ka', 'brk', 'kick', 'snare', 'shaker', 'crash', 'roll', 'bass', 'stabs', 'ney', 'pad', 'voxB'] },
    { name: 'darbuka', bars: 4, play: ['doum', 'tek', 'ka', 'tabla', 'shaker', 'bansuri'] },
    { name: 'A2', bars: 8, play: ['doum', 'tek', 'ka', 'kick', 'snare', 'shaker', 'crash', 'roll', 'oud', 'bass', 'stabs', 'vox', 'scr'] },
    { name: 'B2', bars: 8, play: ['doum', 'tek', 'ka', 'tabla', 'brk', 'kick', 'snare', 'shaker', 'crash', 'roll', 'bass', 'stabs', 'ney', 'oud', 'pad', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 8. U-BAHN UNION — 128 BPM, A minor. Electro: four on the floor, squelchy 16th bass, arps, orch hits.
// ---------------------------------------------------------------------------
const AMIN = 'A3+C4+E4', FMAJ = 'A3+C4+F4', CMAJ = 'G3+C4+E4', GMAJ = 'G3+B3+D4';

export const UBAHN_UNION: Track = {
  id: 'ubahn', title: 'U-BAHN UNION', artist: 'PLATFORM ZERO', bpm: 128, swing: 0,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.85, grid: 'X . . . X . . . X . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.6, grid: '. . . . X . . . . . . . X . . .' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.5, grid: '. . X . . . X . . . X . . . X .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.6, grid: 'x o x o x o x o x o x o x o x x' },
    rim: { ch: 'perc', sample: 'rim', gain: 0.4, pan: 0.3, grid: bars('. . . x . . x . . x . . . . x .', '. . . x . . x . . x . . x . . .') },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, 'snare . snare . snare . snare . snare snare snare snare snare~2 snare~2 snare~4 snare~4') },
    acid: { ch: 'bass', sample: 'slap', gain: 0.85, grid: bars(
      'A1! A1 A2 A1 . A1 C2 A1 G1 A1 . A2 E2 A1 G1 C2', 'F1! F1 F2 F1 . F1 A1 F1 E1 F1 . F2 C2 F1 E1 A1',
      'C2! C2 C3 C2 . C2 E2 C2 B1 C2 . C3 G2 C2 B1 E2', 'G1! G1 G2 G1 . G1 B1 G1 D2 G1 . G2 D2 B1 A1 G1') },
    arp: { ch: 'lead', sample: 'lead', gain: 0.5, pan: 0.25, grid: bars(
      'A4 C5 E5 A5 E5 C5 A4 C5 E5 A5 E5 C5 A4 C5 E5 C5', 'F4 A4 C5 F5 C5 A4 F4 A4 C5 F5 C5 A4 F4 A4 C5 A4',
      'C5 E5 G5 C6 G5 E5 C5 E5 G5 C6 G5 E5 C5 E5 G5 E5', 'G4 B4 D5 G5 D5 B4 G4 B4 D5 G5 D5 B4 G4 B4 D5 B4') },
    hook: { ch: 'lead', sample: 'lead', legato: true, gain: 0.8, grid: bars(
      'E5 - - . E5 . D5 . C5 - - . A4 - . .', 'C5 - - . C5 . D5 . E5 - - . F5 - E5 .',
      'G5 - - . G5 . F5 . E5 - - . C5 - . .', 'D5 - - - B4 - - - G4 - - - B4 . D5 .') },
    chords: { ch: 'keys', sample: 'ep', legato: true, gain: 0.6, grid: bars(comp(AMIN), comp(FMAJ), comp(CMAJ), comp(GMAJ)) },
    orch: { ch: 'brass', sample: 'orch', gain: 0.9, grid: bars('A2! . . . . . . . . . . . . . . .', rest(1), rest(1), '. . . . . . . . . . . . G2! . G2! .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.4, grid: bars(hold('E4'), hold('F4'), hold('E4'), hold('D4')) },
    riser: { ch: 'fx', gain: 0.8, grid: at(3, 4, one('riser')) },
    vox: { ch: 'vox', grid: bars('count1234! . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . heyYou . . . . . . .', rest(1), 'letsDoThis . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . heyJ . . . heyJ2 . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars('thinkReady! . . . . . . . . . . . . . . .', rest(1), rest(1), '. . . . . . . . whoo . . . whoo . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['kick', 'hat', 'acid', 'riser'] },
    { name: 'A', bars: 8, play: ['kick', 'clap', 'ohat', 'hat', 'rim', 'crash', 'fill', 'acid', 'chords', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'clap', 'ohat', 'hat', 'rim', 'crash', 'fill', 'acid', 'arp', 'hook', 'orch', 'pad', 'voxB'] },
    { name: 'breakdown', bars: 4, play: ['arp', 'pad', 'riser', 'hat'] },
    { name: 'A2', bars: 8, play: ['kick', 'clap', 'ohat', 'hat', 'rim', 'crash', 'fill', 'acid', 'chords', 'arp', 'vox'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['kick', 'clap', 'ohat', 'hat', 'rim', 'crash', 'fill', 'acid', 'arp', 'hook', 'orch', 'pad', 'chords', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 9. OKADA RUSH — 118 BPM, F dorian. Afrobeat: bell pattern, congas, interlocking guitars, horns.
// ---------------------------------------------------------------------------
const FM9 = 'Ab3+C4+Eb4+G4', BB9 = 'Ab3+C4+D4', DBMAJ7 = 'Ab3+C4+F4';

export const OKADA_RUSH: Track = {
  id: 'okada', title: 'OKADA RUSH', artist: 'ROUNDABOUT RHYTHM SECTION', bpm: 118, swing: 0.12,
  patterns: {
    bell: { ch: 'perc', gain: 0.8, pan: -0.3, grid: 'agogoL . agogoH . agogoH agogoL . agogoH . agogoL . agogoH agogoH . agogoL .' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.8, grid: 'X x o x X x o x X x o x X x o x' },
    kick: { ch: 'drums', sample: 'kick', gain: 0.75, grid: bars('X . . . . . . . X . . X . . . .', 'X . . . . . x . X . . . . . X .') },
    snare: { ch: 'drums', sample: 'snare2', gain: 0.45, grid: '. . . . X . . o . o . . X . . o' },
    conga: { ch: 'perc', gain: 0.75, pan: 0.3, grid: bars('. . djHi djHi . . djSlap! . . . djHi djHi . djSlap . djHi', '. . djHi djHi . . djSlap! . . djHi . djHi . djSlap djSlap .') },
    congaLo: { ch: 'perc', sample: 'djLo', gain: 0.85, pan: 0.35, grid: '. . . . . . . X . . . . . . . X' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.6, grid: 'x . o . x . o . x . o . x . o .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.55, grid: at(0, 8, one('X')) },
    gtrA: { ch: 'guitar', sample: 'wah', gain: 0.8, pan: -0.35, grid: bars(
      '. F3 . F3 . . Ab3 . . F3 . F3 . . Eb3 .', '. Bb2 . Bb2 . . D3 . . Bb2 . Bb2 . . C3 .') },
    gtrB: { ch: 'keys', sample: 'kalimba', gain: 0.65, pan: 0.4, grid: bars(
      'C5 . . Eb5 . F5 . . C5 . . Eb5 . F5 . Ab5', 'D5 . . F5 . Ab5 . . D5 . . F5 . Ab5 . F5') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'F1! . . F1 . Ab1 . Bb1 . . C2 . Eb2 . C2 .', 'Bb1! . . Bb1 . C2 . D2 . . F2 . D2 . C2 .',
      'F1! . . F1 . Ab1 . Bb1 . . C2 . Eb2 . F2 .', 'Db2! . . Db2 . Eb2 . . C2! . . C2 . Bb1 . Ab1') },
    keys: { ch: 'keys', sample: 'ep', legato: true, gain: 0.55, grid: bars(comp(FM9), comp(BB9), comp(FM9), comp(DBMAJ7)) },
    horns: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'C5! . Eb5 . F5 - . Eb5 . C5 . Bb4 - . Ab4 .', 'Bb4! - - . . . . . F4 . Ab4 . Bb4 . C5 .',
      'C5! . Eb5 . F5 - . Ab5 . G5 . F5 - . Eb5 .', 'F5! - - - . . . . C5+F5! . . C5+F5 . . . .') },
    lead: { ch: 'lead', sample: 'lead', legato: true, gain: 0.6, grid: bars(
      'Ab5 - - . G5 . F5 - . . Eb5 . F5 - - .', 'D5 - - . F5 . G5 - Ab5 - . . G5 . F5 .',
      'C6 - - . Bb5 . Ab5 - . . G5 . F5 - - .', 'Eb5 - F5 - - - . . . . . . . . . .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.35, grid: bars(hold('C4'), hold('D4'), hold('C4'), hold('C4')) },
    vox: { ch: 'vox', grid: bars('heyHey! . . . . . . . . . . . . . . .', '. . . . . . . . ohyeah . . . . . . .', 'comeOn . . . . . . . . . . . . . . .', '. . . . . . . . woohoo . . . . . . .') },
    voxB: { ch: 'vox', grid: bars('chant . . . . . . . . . . . . . . .', '. . . . heyF . . . heyF2 . . . . . . .', 'ahYeah . . . . . . . . . . . . . . .', '. . . . . . . . alright . . . whoo . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['bell', 'shaker', 'conga', 'gtrA'] },
    { name: 'A', bars: 8, play: ['bell', 'shaker', 'kick', 'snare', 'conga', 'congaLo', 'hat', 'crash', 'gtrA', 'gtrB', 'bass', 'keys', 'vox'] },
    { name: 'B', bars: 8, play: ['bell', 'shaker', 'kick', 'snare', 'conga', 'congaLo', 'hat', 'crash', 'gtrA', 'bass', 'horns', 'pad', 'voxB'] },
    { name: 'percussion', bars: 4, play: ['bell', 'shaker', 'conga', 'congaLo', 'kick'] },
    { name: 'C', bars: 8, play: ['bell', 'shaker', 'kick', 'snare', 'conga', 'congaLo', 'hat', 'crash', 'gtrA', 'gtrB', 'bass', 'keys', 'lead', 'vox'] },
    { name: 'B2', bars: 8, play: ['bell', 'shaker', 'kick', 'snare', 'conga', 'congaLo', 'hat', 'crash', 'gtrA', 'gtrB', 'bass', 'horns', 'lead', 'pad', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 10. HARBOUR LIGHTS — 112 BPM, F major. City pop: glassy EP, octave slap bass, bright brass, a sung-synth hook.
// ---------------------------------------------------------------------------
const BBMAJ7c = 'A3+D4+F4', AM7c = 'G3+C4+E4', DM7c = 'F3+A3+C4', GM7c = 'F3+Bb3+D4', C7c = 'E3+Bb3+D4';

export const HARBOUR_LIGHTS: Track = {
  id: 'harbour', title: 'HARBOUR LIGHTS', artist: 'MIDNIGHT MONORAIL', bpm: 112, swing: 0.06,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.7, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . . x . . X . . . x .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.55, grid: '. . . . X . . . . . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.3, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.7, grid: 'x o x o x o x o x o x o x o x o' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.45, grid: '. . . . . . . . . . . . . . x .' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.5, pan: 0.35, grid: 'o x o x o x o x o x o x o x o x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, '. . . . . . . . tomH . tomH tomL . tomL snare snare') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'Bb1! . Bb2 . . Bb1 . Bb2 . F2 . Bb1 . Bb2 A2 .', 'A1! . A2 . . A1 . A2 . E2 . A1 . A2 G2 .',
      'D2! . D3 . . D2 . D3 . A2 . D2 . C3 . A2', 'G1! . G2 . . G1 . G2 C2! . C3 . . C2 E2 G2') },
    ep: { ch: 'keys', sample: 'ep', legato: true, grid: bars(
      `${BBMAJ7c} - - . . . ${BBMAJ7c}? . . . ${BBMAJ7c} - . . . .`, `${AM7c} - - . . . ${AM7c}? . . . ${AM7c} - . . . .`,
      `${DM7c} - - . . . ${DM7c}? . . . ${DM7c} - . . . .`, `${GM7c} - - . . . . . ${C7c} - - . . . . .`) },
    hook: { ch: 'lead', sample: 'lead', legato: true, gain: 0.75, grid: bars(
      'F5 - - . A5 . C6 - . . A5 . G5 - F5 .', 'E5 - - . G5 . C6 - . . G5 . E5 - D5 .',
      'D5 - - . F5 . A5 - . . C6 . A5 - G5 .', 'F5 - - - G5 - - - E5 - - - . . . .') },
    brass: { ch: 'brass', sample: 'brass', legato: true, gain: 0.8, grid: bars(
      '. . . . . . . . D5+F5+A5! . . D5+F5+A5 . . . .', '. . . . . . . . C5+E5+G5! . . C5+E5+G5 . . . .',
      '. . . . . . . . C5+F5+A5! . . C5+F5+A5 . . . .', 'D5+F5+Bb5! - - - . . . . E5+G5+Bb5! - - - . . . .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.4, grid: bars(hold('F4'), hold('E4'), hold('F4'), hold('E4')) },
    bell: { ch: 'keys', sample: 'demung', gain: 0.4, pan: -0.4, grid: bars('. . . . . . . . F5 . . . C5 . . .', rest(1), '. . . . . . . . A5 . . . F5 . . .', rest(1)) },
    erhu: { ch: 'lead', sample: 'erhu', legato: true, gain: 0.6, grid: bars('A5 - - - - - G5 - F5 - - - E5 - - -', 'G5 - - - - - - - E5 - - - C5 - - -', 'F5 - - - A5 - - - C6 - - - A5 - G5 -', 'F5 - - - - - - - - - - - . . . .') },
    vox: { ch: 'vox', grid: bars('oohBaby! . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . ohyeah3 . . . . . . .', rest(1), 'angelOoh . . . . . . . . . . . . . . .', rest(1), '. . . . . . . . ahYeah . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars('ahSung . . . . . . . . . . . . . . .', rest(1), 'soulRise . . . . . . . . . . . . . . .', '. . . . . . . . yeah . . . . . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['ep', 'pad', 'bell', 'shaker'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'shaker', 'crash', 'fill', 'bass', 'ep', 'bell', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'shaker', 'crash', 'fill', 'bass', 'ep', 'hook', 'brass', 'pad', 'voxB'] },
    { name: 'bridge', bars: 4, play: ['ep', 'pad', 'bell', 'hat', 'bass', 'erhu'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'shaker', 'crash', 'fill', 'bass', 'ep', 'bell', 'hook', 'vox'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'shaker', 'crash', 'fill', 'bass', 'ep', 'hook', 'brass', 'pad', 'voxB'] },
  ],
  loopTo: 1,
};

const SIDE_A: Track[] = [GLOBE_TROTTIN, SKYLINE_SPRINT, CONCRETE_CARNIVAL, TIDE_POOL, LATE_BUS_HOME, MILE_HIGH_RIOT, SOUK_SHUFFLE, UBAHN_UNION, OKADA_RUSH, HARBOUR_LIGHTS];
export const TAPE: Track[] = [...SIDE_A, ...SIDE_B, ...SIDE_C, ...SIDE_D];
addChops(TAPE);
/** the tape's four sides, for the select screen's track list */
export const SIDES: { side: string; blurb: string; tracks: Track[] }[] = [
  { side: 'A', blurb: 'breakbeat funk round the world', tracks: SIDE_A },
  { side: 'B', blurb: 'double funky', tracks: SIDE_B },
  { side: 'C', blurb: 'jet set breaks', tracks: SIDE_C },
  { side: 'D', blurb: 'flat-out hip-hop', tracks: SIDE_D },
];

/** each region's favourite tunes: these are three times as likely to start the tape there */
export const REGION_TRACKS: Record<string, string[]> = {
  na: ['sneaker', 'patrol', 'talkbox', 'turnstile', 'crossfader', 'globe', 'riot', 'skyline', 'latebus', 'godown', 'thisway', 'getdown', 'sundown'],
  latam: ['blockparty', 'lasttrain', 'carnival', 'okada', 'volar', 'handsup'],
  uk: ['rooftop', 'talkbox', 'crossfader', 'ubahn', 'riot', 'latebus', 'rightnow', 'feelbass'],
  nordic: ['rooftop', 'turnstile', 'ubahn', 'latebus', 'feelbass'],
  eu: ['patrol', 'turnstile', 'lasttrain', 'ubahn', 'skyline', 'dancefloor', 'handsup'],
  med: ['blockparty', 'souk', 'carnival', 'latebus', 'volar'],
  mena: ['lasttrain', 'souk'],
  africa: ['jungle', 'blockparty', 'okada', 'carnival', 'shakeit', 'getdown'],
  south_asia: ['jungle', 'souk', 'globe'],
  se_asia: ['jungle', 'crossfader', 'harbour', 'tidepool'],
  japan: ['toll', 'sneaker', 'lasttrain', 'tidepool', 'harbour'],
  east_asia: ['toll', 'turnstile', 'harbour', 'tidepool', 'dancefloor'],
  oceania: ['rooftop', 'blockparty', 'skyline', 'globe', 'harbour', 'sundown'],
};
