import type { Track } from './sequencer';

// Side D of the Walkman tape: five flat-out tunes in the Jet Set Radio manner of Hideki Naganuma,
// pushed toward hip-hop and taken fast (152–172 BPM): breakbeats chopped and stuttered on top of
// hard programmed drums, basses running sixteenths, stabs, shouted vocal chops tossed back and
// forth, and a scratch break in every one.
//
// Every tune plays its own crate: its own voices, scratch record, break, drum kit, bass and keys,
// none of them heard anywhere else on the tape. The recordings are built by
// tools/build_side_d_samples.py and the synth voices live in src/audio/samples4.ts; the name
// prefix says whose they are (ts, bp, tb, cf, lt). Same tracker notation as tracks.ts. Sliced
// loops are re-pitched to the song tempo (the builder pre-shifts them so they land in key).

const rest = (bars: number) => Array(bars * 16).fill('.').join(' ');
const at = (bar: number, totalBars: number, content: string) => [rest(bar), content, rest(totalBars - bar - 1)].filter(Boolean).join(' ');
const bars = (...b: string[]) => b.join(' | ');
/** one bar of a four-bar break, slice per sixteenth */
const brkBar = (bar: number) => Array.from({ length: 16 }, (_, i) => String(bar * 16 + i)).join(' ');
/** stab a chord on the and-of-one, the and-of-two and the four's and */
const stab = (c: string) => `. . ${c}! . . . ${c}? . . . ${c}! . . . . .`;
/** a stab pushed ahead of the bar line */
const push = (c: string) => `${c}! . . . . . . . . . . . . . . ${c}?`;

// ---------------------------------------------------------------------------
// 1. TURNSTILE HOP — 160 BPM, D minor. A chopped 105 BPM break sped up over a hard bright kit,
//    an FM bass jumping octaves, rave chord stabs, a trumpet hook, a DJ telling you to rock the
//    house, and a scratch break on its own record.
// ---------------------------------------------------------------------------
const DM = 'D4+F4+A4', BB = 'Bb3+D4+F4', GM = 'G3+Bb3+D4', A7 = 'A3+C#4+E4+G4';

export const TURNSTILE_HOP: Track = {
  id: 'turnstile', title: 'TURNSTILE HOP', artist: 'THE FARE DODGERS', bpm: 160, swing: 0.06,
  patterns: {
    brk: { ch: 'drums', sample: 'tsBrk', slices: 64, srcBpm: 105, gain: 0.7, grid: bars(brkBar(0), brkBar(1), brkBar(2), '48 49 50 51 52 53 52 53 56 57 58 59 60~2 61 62~4 63') },
    brkCut: { ch: 'drums', sample: 'tsBrk', slices: 64, srcBpm: 105, gain: 0.75, grid: bars('0 . 0 . 4 . 0 1 8 . 8~2 . 4 . 12~4 .', '16 17 16 17 20 21 20 21 24 25 24 25 28~2 28~2 28~4 28~4') },
    kick: { ch: 'drums', sample: 'tsKick', gain: 0.85, grid: bars('X . . x . . X . . x X . . . x .', 'X . . x . . X . . . X . x . . x') },
    snare: { ch: 'drums', sample: 'tsSnare', gain: 0.7, grid: bars('. . . . X . . o . o . . X . . o', '. . . . X . . o . o . . X . o X') },
    hat: { ch: 'perc', sample: 'tsHat', gain: 0.6, grid: 'x o x o x o x x x o x o x o x x' },
    ohat: { ch: 'perc', sample: 'tsOhat', gain: 0.45, grid: '. . . . . . . . . . . . . . x .' },
    bass: { ch: 'bass', sample: 'tsFm', legato: true, gain: 0.95, grid: bars(
      'D2! . D3 . D2 C3 . D2 . F2 . G2 A2 . C3 D3', 'Bb1! . Bb2 . Bb1 A2 . Bb1 . D2 . F2 G2 . A2 C3',
      'G1! . G2 . G1 F2 . G1 . Bb1 . C2 D2 . F2 G2', 'A1! . A2 . A1 G2 . A1 . C#2 . E2 A2 . G2 E2') },
    hit: { ch: 'brass', sample: 'tsStab', gain: 0.85, grid: bars(
      'D3! . . . . . . . . . D3! . . . . .', '. . . . . . . . Bb2! . . . . . . .',
      'G2! . . . . . . . . . . . C3! . . .', 'A2! . . . A2! . . . A2! . A2! . A2! A2! A2! .') },
    stabs: { ch: 'keys', sample: 'tsStab', gain: 0.6, pan: -0.3, grid: bars(stab(DM), stab(BB), stab(GM), `${A7}! . . . . . ${A7}! . . . ${A7}! . . . . .`) },
    trumpet: { ch: 'lead', sample: 'tsTrumpet', legato: true, gain: 0.75, grid: bars(
      'A5 - - F5 - D5 - . E5 - F5 - G5 - A5 -', 'C6 - - A5 - G5 - . F5 - - - . . . .',
      'G5 - - Bb5 - A5 - . G5 - F5 - E5 - D5 -', 'E5 - - - C#5 - - - A4 - - - . . . .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'tsRock . . . . . . . . . . . . . . .', '. . . . . . . . tsRaise . . . . . . .',
      'tsHottest . . . . . . . . . . . . . . .', '. . . . . . . . . . . . tsGetThere . . .') },
    intro: { ch: 'vox', gain: 0.9, grid: at(2, 4, 'tsHereItIs . . . . . . . . . . . . . . .') },
    smokin: { ch: 'vox', gain: 0.9, grid: at(7, 8, 'tsSmokin . . . . . . . . . . . . . . .') },
    scr: { ch: 'fx', gain: 0.75, grid: at(7, 8, 'tsScr3 . tsScr3 . tsScr1 . . tsScr3 tsScr3 . tsScr2 . . tsScr4 . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars(
      'tsScr3 . tsScr3 . tsScr1 . . tsScr3 tsScr3 . tsScr2 . . . tsScr3 tsScr3', 'tsScr4 . . . . . tsScr1 tsScr1 tsScr5 . . . tsScr3 tsScr3 tsScr3 .',
      'tsScr5 . . . tsScr3 . tsScr3 tsScr3 tsScr1 . tsScr1 . tsScr2 . . .', 'tsScr4 . . . . . . . tsScr3 tsScr3 tsScr1 tsScr1 tsScr3 tsScr3 tsScr1 tsScr1') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['brk', 'hat', 'intro', 'stabs'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'ohat', 'bass', 'hit', 'vox', 'scr'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'ohat', 'bass', 'stabs', 'trumpet', 'smokin', 'scr'] },
    { name: 'cut', bars: 4, play: ['brkCut', 'kick', 'bass', 'hit', 'solo'] },
    { name: 'A2', bars: 8, transpose: 2, play: ['brk', 'kick', 'snare', 'hat', 'ohat', 'bass', 'hit', 'stabs', 'trumpet', 'vox', 'scr'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 2. BLOCK PARTY PANIC — 152 BPM, A minor. A hip-hop block party with a Latin rush: bongos,
//    timbales and güiro over a big chopped break, a thumbed bass, trombone pushes, a steel pan
//    hook and a party's worth of shouts.
// ---------------------------------------------------------------------------
const AM9 = 'A3+C4+E4+G4', DM9 = 'D3+F3+A3+C4', FMA = 'F3+A3+C4+E4', E7 = 'E3+G#3+B3+D4';

export const BLOCK_PARTY_PANIC: Track = {
  id: 'blockparty', title: 'BLOCK PARTY PANIC', artist: 'HYDRANT HOMIES', bpm: 152, swing: 0.1,
  patterns: {
    brk: { ch: 'drums', sample: 'bpBrk', slices: 64, srcBpm: 100, gain: 0.6, grid: bars(brkBar(0), brkBar(1), brkBar(2), '48 49 50 51 52 53 54 55 40 41 42 43 60 61 62~2 63') },
    kick: { ch: 'drums', sample: 'bpKick', gain: 0.95, grid: bars('X . . . . . X . . x X . . . . .', 'X . . x . . X . . . X . . x . x') },
    snare: { ch: 'drums', sample: 'bpSnare', gain: 0.85, grid: '. . . . X . . o . . o . X . . o' },
    hat: { ch: 'perc', sample: 'bpHat', gain: 0.5, grid: 'x x o x x x o x x x o x x x o x' },
    bongo: { ch: 'perc', sample: 'bpBongoHi', gain: 0.6, pan: -0.4, grid: '. . x . . x . x . . x . . x x .' },
    bongoLo: { ch: 'perc', sample: 'bpBongoLo', gain: 0.6, pan: -0.3, grid: 'x . . . x . . . x . . . x . . .' },
    timbale: { ch: 'perc', sample: 'bpTimbale', gain: 0.45, pan: 0.4, grid: bars('X . . x . . X . . x . . X . x .', '. . . . . . . . . . . . X x X X') },
    guiro: { ch: 'perc', sample: 'bpGuiro', gain: 0.4, pan: 0.3, grid: 'X . . . . . . . X . . . . . . .' },
    bass: { ch: 'bass', sample: 'bpPluck', legato: true, gain: 1.1, grid: bars(
      'A1! - . A2 . E2 . G2 - . A2 . C3 . B2 .', 'D2! - . D3 . A2 . C3 - . D3 . F3 . E3 .',
      'F2! - . F3 . C3 . E3 - . F3 . A2 . C3 .', 'E2! - . E3 . B2 . D3 - . G#2 . B2 . E2 .') },
    bone: { ch: 'brass', sample: 'bpBone', legato: true, gain: 0.8, grid: bars(push(AM9), push(DM9), push(FMA), `${E7}! . . ${E7}! . . ${E7}! . . . ${E7}! - - - . .`) },
    steel: { ch: 'lead', sample: 'bpSteel', gain: 0.75, grid: bars(
      'E6 . D6 . C6 . B5 . A5 . . . E6 . E6 .', 'F6 . E6 . D6 . C6 . A5 . . . . . . .',
      'C6 . . A5 . C6 . E6 . . . D6 . C6 . B5', 'B5 . . . G#5 . . . E5 . E5 . . . . .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'bpBigHey . . . . . . . . . . . . . . .', '. . . . . . . . bpWoah . . . . . . .',
      'bpHeyCrowd . . . . . . . bpHeyCrowd . . . . . . .', '. . . . . . . . . . . . bpYeah . bpYeah .') },
    crowd: { ch: 'vox', gain: 0.7, grid: bars('bpHeyCrowd . . . . . . . bpHeyCrowd . . . bpHeyCrowd . . .', rest(1)) },
    shout: { ch: 'vox', gain: 0.8, grid: at(3, 4, '. . . . . . . . bpOw . . . bpAhh . . .') },
    solo: { ch: 'fx', gain: 0.8, grid: bars(
      'bpScr2 bpScr2 bpScr1 . bpScr2 . bpScr2 bpScr2 bpScr3 . . . bpScr1 . bpScr2 .', 'bpScr4 . . . bpScr2 bpScr2 bpScr2 . bpScr1 . . . bpScr2 bpScr2 bpScr1 .',
      'bpScr3 . . . bpScr2 . bpScr2 bpScr2 bpScr1 . bpScr1 . bpScr2 . bpScr2 bpScr2', 'bpScr4 . . . . . . . bpScr2 . bpScr1 . bpScr2 . bpScr2 bpScr1') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['bongo', 'bongoLo', 'guiro', 'timbale', 'crowd'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'bongo', 'bongoLo', 'timbale', 'bass', 'bone', 'vox'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'bongo', 'bongoLo', 'guiro', 'bass', 'bone', 'steel', 'crowd', 'shout'] },
    { name: 'cut', bars: 4, play: ['brk', 'bongo', 'bongoLo', 'guiro', 'bass', 'solo'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'bongo', 'bongoLo', 'timbale', 'guiro', 'bass', 'bone', 'steel', 'vox', 'shout'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 3. TALKBOX TURNPIKE — 168 BPM, F minor. Electro at full tilt: an acid bass in sixteenths, a
//    talk box on the hook, supersaw stabs, a drum machine of its own, laser zaps on the turns.
// ---------------------------------------------------------------------------
const FM7 = 'F3+Ab3+C4+Eb4', DB = 'Db4+F4+Ab4', EB = 'Eb4+G4+Bb4', C7 = 'C4+E4+G4+Bb4';

export const TALKBOX_TURNPIKE: Track = {
  id: 'talkbox', title: 'TALKBOX TURNPIKE', artist: 'DJ OFF-RAMP', bpm: 168, swing: 0.02,
  patterns: {
    kick: { ch: 'drums', sample: 'tbKick', gain: 0.9, grid: bars('X . . . . . X . . . X . . . . .', 'X . . . . . X . . x X . . x . .') },
    snare: { ch: 'drums', sample: 'tbSnare', gain: 0.6, grid: bars('. . . . X . . . . . . . X . . .', '. . . . X . . . . . . . X . r r') },
    clap: { ch: 'drums', sample: 'tbClap', gain: 0.55, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'tbHat', gain: 0.55, grid: 'x x x x x x x x x x x x x x x x' },
    ohat: { ch: 'perc', sample: 'tbOhat', gain: 0.4, grid: '. . x . . . x . . . x . . . x .' },
    acid: { ch: 'bass', sample: 'tbAcid', legato: true, gain: 0.9, grid: bars(
      'F1! F1 F2 F1 . F1 Eb2 F1 . F1 C2 F1 Ab1 F1 C2 Eb2', 'Db1! Db1 Db2 Db1 . Db1 C2 Db1 . Db1 Ab1 Db1 F1 Db1 Ab1 C2',
      'Eb1! Eb1 Eb2 Eb1 . Eb1 Db2 Eb1 . Eb1 Bb1 Eb1 G1 Eb1 Bb1 Db2', 'C1! C1 C2 C1 . C1 Bb1 C1 . C1 G1 C1 E1 C1 G1 Bb1') },
    saw: { ch: 'keys', sample: 'tbSaw', legato: true, gain: 0.6, grid: bars(stab(FM7), stab(DB), stab(EB), `${C7}! - . . ${C7}! - . . ${C7}! - - - - - . .`) },
    talk: { ch: 'lead', sample: 'tbVox', legato: true, gain: 0.9, grid: bars(
      'C4 - Eb4 - F4 - - - Ab4 - G4 - F4 - Eb4 -', 'F4 - - - . . Db4 - C4 - - - . . . .',
      'Bb3 - Eb4 - G4 - - - Bb4 - Ab4 - G4 - Eb4 -', 'E4 - - - G4 - - - C4 - - - . . . .') },
    hits: { ch: 'brass', sample: 'tbSaw', gain: 0.7, grid: bars(rest(1), rest(1), rest(1), `. . . . . . . . ${C7}! . . . ${C7}! . ${C7}! ${C7}!`) },
    zap: { ch: 'fx', gain: 0.5, grid: bars(rest(1), '. . . . . . . . . . . . . . tbZap .', rest(1), '. . . . . . . . . . tbZap . . . tbZap .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'tbDropIt . . . . . . . . . . . . . . .', '. . . . . . . . tbGetUp . . . tbGetUp . . .',
      'tbBoom . . . . . . . . . . . . . . .', '. . . . . . . . . . . . tbWhoot . . .') },
    voxB: { ch: 'vox', gain: 0.9, grid: bars('tbLose . . . . . . . . . . . . . . .', rest(1), 'tbGetUp . . . tbGetUp . . . tbGetUp^2 . . . tbGetUp^4 . . .', rest(1)) },
    intro: { ch: 'vox', gain: 0.9, grid: bars('tbGetReady . . . . . . . . . . . . . . .', rest(1), 'tbGetReady . . . . . . . . . . . . . . .', '. . . . . . . . tbBassDrop . . . . . . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars(
      'tbScr2 . tbScr2 . tbScr3 . . . tbScr1 . . . tbScr2 . tbScr2 .', 'tbScr4 . . . . . . . tbScr3 . . . tbScr2 . . .',
      'tbScr1 . . . tbScr2 . tbScr2 . tbScr3 . . . tbScr2 tbScr2 . .', 'tbScr4 . . . . . . . tbScr2 tbScr2 tbScr2 tbScr2 tbScr3 . tbScr3 .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['hat', 'acid', 'intro', 'zap'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'acid', 'saw', 'hits', 'zap', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'acid', 'saw', 'talk', 'hits', 'voxB'] },
    { name: 'cut', bars: 4, play: ['kick', 'hat', 'acid', 'zap', 'solo'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'acid', 'saw', 'talk', 'hits', 'zap', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 4. CROSSFADER CHAOS — 158 BPM, E minor. A DJ's tune: a funk guitar loop cut up live over a
//    dusty one-bar break, a gliding 808, glockenspiel and piano-chord stabs, and scratches off
//    a rumbling record answering every shout.
// ---------------------------------------------------------------------------
export const CROSSFADER_CHAOS: Track = {
  id: 'crossfader', title: 'CROSSFADER CHAOS', artist: 'NEEDLE DROP NEIGHBOURS', bpm: 158, swing: 0.12,
  patterns: {
    kick: { ch: 'drums', sample: 'cfKick', gain: 0.95, grid: bars('X . . x . . . . . x X . . . . .', 'X . . x . . . x . . X . . x . .') },
    snare: { ch: 'drums', sample: 'cfSnare', gain: 0.85, grid: bars('. . . . X . . o . o . . X . . .', '. . . . X . . o . o . . X . o o') },
    brk: { ch: 'drums', sample: 'cfBrk', slices: 16, srcBpm: 95.011, gain: 0.4, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '0 1 2 3 4 5 6 7 8 9 10 11 12~2 13 14~4 15') },
    hat: { ch: 'perc', sample: 'cfHat', gain: 0.5, grid: 'x o x x x o x o x o x x x o x o' },
    rim: { ch: 'perc', sample: 'cfRim', gain: 0.45, pan: 0.3, grid: '. . o . . o . . . . o . . . o o' },
    // the guitar loop: four bars of eighths, one slice per eighth
    gtr: { ch: 'guitar', sample: 'cfGtr', slices: 32, srcBpm: 110, gain: 1, grid: bars('0 . 1 . 2 . 3 . 4 . 5 . 6 . 7 .', '8 . 9 . 10 . 11 . 12 . 13 . 14 . 15 .', '16 . 17 . 18 . 19 . 20 . 21 . 22 . 23 .', '24 . 25 . 26 . 27 . 28 . 29 . 30 . 31 .') },
    gtrCut: { ch: 'guitar', sample: 'cfGtr', slices: 32, srcBpm: 110, gain: 1, grid: bars('0 . 0 . 0~2 . 3 . 4 . 4~2 . 6 . 7~4 .', '8 . 8 . 10 . 8 . 12~2 . 12 . 14~2 . 15~4 .') },
    sub: { ch: 'bass', sample: 'cfSub', legato: true, gain: 0.95, grid: bars(
      'E1! - - - . . E1 - . . G1 - . A1 - .', 'C2! - - - . . C2 - . . B1 - . G1 - .',
      'A1! - - - . . A1 - . . C2 - . D2 - .', 'B1! - - - . . B1 - D2 - . . F#1 - - .') },
    glock: { ch: 'keys', sample: 'cfGlock', gain: 0.65, grid: bars(
      'B5 . G5 . E5 . G5 . B5 . D6 . B5 . G5 .', 'C6 . G5 . E5 . G5 . C6 . E6 . D6 . B5 .',
      'A5 . E5 . C5 . E5 . A5 . C6 . B5 . A5 .', 'B5 . F#5 . D#5 . F#5 . B5 . . . . . . .') },
    // the sample is a minor chord: a note names the chord's root
    piano: { ch: 'keys', sample: 'cfPiano', gain: 0.55, pan: -0.25, grid: bars(push('E4'), push('C4'), push('A3'), 'B3! . . B3 . . B3! . . . . . . . . .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'cfDnb . . . . . . . . . . . . . . .', '. . . . . . . . cfHurry . . . . . . .',
      'cfEyoh . . . . . . . . . . . cfWho . . .', '. . . . . . . . . . . . cfAh . . .') },
    // the scratches answer the shouts, on the bars the vocals leave open
    answer: { ch: 'fx', gain: 0.8, grid: bars(
      '. . . . . . . . . . . . cfScr3 . cfScr4 .', 'cfScr5 . . . cfScr3 cfScr3 . . . . . . . . . .',
      '. . . . . . . . cfScr4 . cfScr4 . . . . .', 'cfScr1 . . . . . . . . . . . . . . .') },
    solo: { ch: 'fx', gain: 0.9, grid: bars(
      'cfScr2 . . . . . . . cfScr3 cfScr3 cfScr3 . cfScr4 . cfScr4 .', 'cfScr6 . . . . . . . cfScr5 . . . cfScr3 . cfScr3 .',
      'cfScr1 . . . . . . . cfScr4 . cfScr4 cfScr4 cfScr5 . . .', 'cfScr2 . . . . . . . cfScr3 cfScr4 cfScr3 cfScr4 cfScr3 cfScr4 cfScr3 cfScr4') },
    hiss: { ch: 'fx', gain: 0.6, grid: 'cfHiss ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['gtr', 'hiss', 'rim', 'answer'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'brk', 'hat', 'rim', 'gtr', 'sub', 'vox', 'answer'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'brk', 'hat', 'gtrCut', 'sub', 'glock', 'piano', 'answer'] },
    { name: 'cut', bars: 4, play: ['kick', 'brk', 'hat', 'gtr', 'sub', 'solo'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'brk', 'hat', 'rim', 'gtrCut', 'sub', 'glock', 'piano', 'vox', 'answer'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 5. LAST TRAIN LOCO — 172 BPM, G minor. The fastest on the tape: a 120 BPM break wound up into
//    a gallop with brushes, a reese bass, old-school brass stabs, a harmonica hook, a steam
//    whistle on the corners and a crew shouting "kick it".
// ---------------------------------------------------------------------------
export const LAST_TRAIN_LOCO: Track = {
  id: 'lasttrain', title: 'LAST TRAIN LOCO', artist: 'THIRD RAIL RUNNERS', bpm: 172, swing: 0.04,
  patterns: {
    brk: { ch: 'drums', sample: 'ltBrk', slices: 64, srcBpm: 120, gain: 0.65, grid: bars(brkBar(0), brkBar(1), brkBar(2), '48 49 50 51 52 53 54 55 56 57 58 59 60~2 60~2 62~4 63~4') },
    kick: { ch: 'drums', sample: 'ltKick', gain: 0.8, grid: bars('X . . x . . X . . . X . . x . .', 'X . . x . . X . . x . . X . . .') },
    snare: { ch: 'drums', sample: 'ltSnare', gain: 0.65, grid: bars('. . . . X . . . . o . . X . . o', '. . . . X . . o . . . . X . X X') },
    hat: { ch: 'perc', sample: 'ltHat', gain: 0.5, grid: 'x o x x x o x x x o x x x o x x' },
    brush: { ch: 'perc', sample: 'ltBrush', gain: 0.5, pan: -0.3, grid: 'o x o x o x o x o x o x o x o x' },
    bass: { ch: 'bass', sample: 'ltReese', legato: true, gain: 0.9, grid: bars(
      'G1! . G2 G1 . F2 G1 . Bb1 . G2 . F2 D2 . F2', 'Eb1! . Eb2 Eb1 . D2 Eb1 . G1 . Eb2 . D2 Bb1 . D2',
      'C2! . C3 C2 . Bb2 C2 . Eb2 . C3 . Bb2 G2 . Bb2', 'D2! . D3 D2 . C3 D2 . F#2 . A2 . D3 . C3 A2') },
    // the brass stab is one recorded chord: ^n moves it with the changes (G, Eb, C, D)
    brass: { ch: 'brass', gain: 0.75, grid: bars(
      'ltBrass! . . . . . ltBrass . . . . . ltBrass? . ltBrass! .', 'ltBrass^-4! . . . . . ltBrass^-4 . . . . . ltBrass^-4? . ltBrass^-4! .',
      'ltBrass^5! . . . . . ltBrass^5 . . . . . ltBrass^5? . ltBrass^5! .', 'ltBrass^7! . . . ltBrass^7 . . . ltBrass^7! . ltBrass^7 . ltBrass^7! ltBrass^7 ltBrass^7 .') },
    whistle: { ch: 'brass', sample: 'ltWhistle', legato: true, gain: 0.6, grid: bars('G5! - - - . . . . . . . . . . . .', rest(1), 'C5! - - - . . . . . . . . . . . .', '. . . . . . . . D5! - . . D5 - - .') },
    harp: { ch: 'lead', sample: 'ltHarp', legato: true, gain: 0.75, grid: bars(
      'D5 - Bb4 - G4 - Bb4 - D5 - F5 - G5 - - -', 'G5 - F5 - Eb5 - D5 - Bb4 - - - . . . .',
      'Eb5 - C5 - G4 - C5 - Eb5 - G5 - Bb5 - - -', 'A5 - - - F#5 - - - D5 - - - . . . .') },
    kickit: { ch: 'vox', gain: 0.9, grid: bars('ltKickIt1 . . . . . . . . . . . . . . .', '. . . . . . . . ltKickIt2 . . . . . . .', 'ltKickIt3 . . . . . . . . . . . . . . .', '. . . . . . . . . . . . ltOk . ltOk .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'ltHey . . . . . . . . . . . . . . .', '. . . . . . . . ltKickIt2 . . . . . . .',
      'ltYeah . . . . . . . . . . . . . . .', '. . . . . . . . . . . . ltKickIt3 . . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars(
      'ltScr2 ltScr2 ltScr3 . ltScr1 . . . ltScr2 ltScr2 ltScr3 . ltScr4 . . .', 'ltScr5 . . . ltScr3 ltScr3 ltScr2 . ltScr1 . . . . . . .',
      'ltScr4 . . . ltScr2 ltScr3 ltScr2 ltScr3 ltScr5 . . . ltScr1 . ltScr1 .', 'ltScr4 . . . . . . . ltScr2 ltScr2 ltScr2 ltScr2 ltScr3 ltScr3 ltScr3 ltScr3') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['brk', 'brush', 'hat', 'whistle', 'kickit'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'brush', 'bass', 'whistle', 'vox'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'brush', 'bass', 'brass', 'harp'] },
    { name: 'cut', bars: 4, play: ['brk', 'kick', 'hat', 'bass', 'solo'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['brk', 'kick', 'snare', 'hat', 'brush', 'bass', 'brass', 'whistle', 'harp', 'kickit'] },
  ],
  loopTo: 1,
};

export const SIDE_D: Track[] = [TURNSTILE_HOP, BLOCK_PARTY_PANIC, TALKBOX_TURNPIKE, CROSSFADER_CHAOS, LAST_TRAIN_LOCO];
