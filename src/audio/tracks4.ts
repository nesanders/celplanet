import type { Track } from './sequencer';

// Side D of the Walkman tape: five flat-out tunes in the Jet Set Radio manner of Hideki Naganuma,
// pushed toward hip-hop and taken fast (152–172 BPM): breakbeats chopped and stuttered on top of
// hard programmed drums, slap and moog bass running sixteenths, orchestra hits and brass stabs,
// shouted vocal chops tossed back and forth, and a scratch break in every one. Original tunes on
// the same crate of samples as sides A–C; same tracker notation as tracks.ts. Sliced loops are
// re-pitched to the song tempo, so the breaks come out tighter and brighter, as sped-up records do.

const rest = (bars: number) => Array(bars * 16).fill('.').join(' ');
const at = (bar: number, totalBars: number, content: string) => [rest(bar), content, rest(totalBars - bar - 1)].filter(Boolean).join(' ');
const bars = (...b: string[]) => b.join(' | ');
/** a bar of the whole one-bar break, slice per sixteenth */
const BRK = '0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15';
/** stab a chord on the and-of-one, the and-of-two and the four's and */
const stab = (c: string) => `. . ${c}! . . . ${c}? . . . ${c}! . . . . .`;
/** a stab pushed ahead of the bar line */
const push = (c: string) => `${c}! . . . . . . . . . . . . . . ${c}?`;

// ---------------------------------------------------------------------------
// 1. TURNSTILE HOP — 160 BPM, D minor. Chopped funk break over hard drums, a slap bass running
//    octaves, orchestra hits, clav, a sax hook and a scratch break.
// ---------------------------------------------------------------------------
const DM = 'D4+F4+A4', BB = 'Bb3+D4+F4', GM = 'G3+Bb3+D4', A7 = 'A3+C#4+E4+G4';

export const TURNSTILE_HOP: Track = {
  id: 'turnstile', title: 'TURNSTILE HOP', artist: 'THE FARE DODGERS', bpm: 160, swing: 0.06,
  patterns: {
    brk: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.7, grid: bars(BRK, '0 1 2 3 4 5 4 5 8 9 10 11 12~2 13 14~4 15') },
    brkCut: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.75, grid: bars('0 . 0 . 4 . 0 1 8 . 8~2 . 4 . 12~4 .', '0 1 0 1 4 5 4 5 8 9 8 9 12~2 12~2 12~4 12~4') },
    kick: { ch: 'drums', sample: 'kick', gain: 0.85, grid: bars('X . . x . . X . . x X . . . x .', 'X . . x . . X . . . X . x . . x') },
    kickReal: { ch: 'drums', sample: 'kickReal', gain: 0.4, grid: 'X . . . . . X . . . X . . . . .' },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.65, grid: bars('. . . . X . . o . o . . X . . o', '. . . . X . . o . o . . X . o X') },
    clap: { ch: 'drums', sample: 'clap', gain: 0.4, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.6, grid: 'x o x o x o x x x o x o x o x x' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.45, grid: '. . . . . . . . . . . . . . x .' },
    bass: { ch: 'bass', sample: 'slap', legato: true, gain: 0.95, grid: bars(
      'D2! . D3 . D2 C3 . D2 . F2 . G2 A2 . C3 D3', 'Bb1! . Bb2 . Bb1 A2 . Bb1 . D2 . F2 G2 . A2 C3',
      'G1! . G2 . G1 F2 . G1 . Bb1 . C2 D2 . F2 G2', 'A1! . A2 . A1 G2 . A1 . C#2 . E2 A2 . G2 E2') },
    orch: { ch: 'brass', sample: 'orch', gain: 0.9, grid: bars(
      'D3! . . . . . . . . . D3! . . . . .', '. . . . . . . . Bb2! . . . . . . .',
      'G2! . . . . . . . . . . . C3! . . .', 'A2! . . . A2! . . . A2! . A2! . A2! A2! A2! .') },
    brass: { ch: 'brass', sample: 'brass', legato: true, gain: 0.7, grid: bars(stab(DM), stab(BB), stab(GM), `${A7}! - - - . . ${A7}! . . . ${A7}! - - - . .`) },
    clav: { ch: 'keys', sample: 'clav', gain: 0.6, pan: -0.35, grid: 'D4 . D4? F4 . D4 . A3 . D4? . F4 G4 . F4 D4' },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'A5 - - F5 - D5 - . E5 - F5 - G5 - A5 -', 'C6 - - A5 - G5 - . F5 - - - . . . .',
      'G5 - - Bb5 - A5 - . G5 - F5 - E5 - D5 -', 'E5 - - - C#5 - - - A4 - - - . . . .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'letsgo . . . . . . . . . . . . . . .', '. . . . . . . . makeNoise . . . . . . .',
      'heyYo . . . . . . . . . . . . . . .', '. . . . . . . . . . . . turnUp . turnUp^2 .') },
    count: { ch: 'vox', gain: 0.9, grid: at(2, 4, 'count1234 . . . . . . . . . . . . . . .') },
    scr: { ch: 'fx', gain: 0.75, grid: at(7, 8, 'scr4 . scr4 . scr1 . . scr4 scr4 . scr3 . . scrRec . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars(
      'scr4 . scr4 . scr1 . . scr4 scr4 . scr3 . . . scr4 scr4', 'djSlap . djHi djHi djLo . djHi . scr2 . . . scr4 scr4 scr4 .',
      'scr5 . . . scr4 . scr4 scr4 scr1 . scr1 . scr3 . . .', 'scrRec . . . . . . . djHi djHi djLo djLo djHi djHi djLo djLo') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['brk', 'hat', 'count', 'clav'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'kickReal', 'snare', 'hat', 'ohat', 'bass', 'orch', 'clav', 'vox', 'scr'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'kickReal', 'snare', 'clap', 'hat', 'ohat', 'bass', 'brass', 'sax', 'scr'] },
    { name: 'cut', bars: 4, play: ['brkCut', 'kick', 'bass', 'orch', 'solo'] },
    { name: 'A2', bars: 8, transpose: 2, play: ['brk', 'kick', 'kickReal', 'snare', 'clap', 'hat', 'ohat', 'bass', 'orch', 'brass', 'sax', 'vox', 'scr'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 2. BLOCK PARTY PANIC — 152 BPM, A minor. A hip-hop block party with a Latin rush: congas,
//    agogô and cowbell over a big chopped break, walking upright bass, flute, brass and a crowd.
// ---------------------------------------------------------------------------
const AM9 = 'A3+C4+E4+G4+B4', DM9 = 'D4+F4+A4+C5', FMA = 'F3+A3+C4+E4', E7 = 'E3+G#3+B3+D4';

export const BLOCK_PARTY_PANIC: Track = {
  id: 'blockparty', title: 'BLOCK PARTY PANIC', artist: 'HYDRANT HOMIES', bpm: 152, swing: 0.1,
  patterns: {
    brk: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.55, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '16 17 18 19 20 21 22 23 8 9 10 11 28 29 30~2 31') },
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . . . . X . . x X . . . . .', 'X . . x . . X . . . X . . x . x') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: '. . . . X . . o . . o . X . . o' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.45, grid: '. . . . X . . . . . . . X . . X' },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x x o x x x o x x x o x x x o x' },
    conga: { ch: 'perc', sample: 'congaHi', gain: 0.55, pan: -0.4, grid: '. . x . . x . x . . x . . x x .' },
    congaLo: { ch: 'perc', sample: 'congaLo', gain: 0.55, pan: -0.3, grid: 'x . . . x . . . x . . . x . . .' },
    slapC: { ch: 'perc', sample: 'congaSlap', gain: 0.5, pan: -0.45, grid: '. . . . . . . . . . . X . . . .' },
    agogo: { ch: 'perc', grid: 'agogoH . agogoL . agogoH agogoH . agogoL . agogoH . agogoL agogoH . agogoL .' },
    bell: { ch: 'perc', sample: 'cowbell', gain: 0.3, pan: 0.4, grid: 'X . . x . . X . . x . . X . x .' },
    bass: { ch: 'bass', sample: 'upbass', legato: true, gain: 1.2, grid: bars(
      'A1! - . A2 . E2 . G2 - . A2 . C3 . B2 .', 'D2! - . D3 . A2 . C3 - . D3 . F3 . E3 .',
      'F2! - . F3 . C3 . E3 - . F3 . A2 . C3 .', 'E2! - . E3 . B2 . D3 - . G#2 . B2 . E2 .') },
    brass: { ch: 'brass', sample: 'brass', legato: true, gain: 0.75, grid: bars(push(AM9), push(DM9), push(FMA), `${E7}! . . ${E7}! . . ${E7}! . . . ${E7}! - - - . .`) },
    flute: { ch: 'lead', sample: 'flute', legato: true, gain: 0.8, grid: bars(
      'E6 - D6 - C6 - B5 - A5 - - - E6 - - -', 'F6 - E6 - D6 - C6 - A5 - - - . . . .',
      'C6 - - A5 - C6 - E6 - - - D6 - C6 - B5', 'B5 - - - G#5 - - - E5 - - - . . . .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'everybody . . . . . . . . . . . . . . .', '. . . . . . . . whoo . . . . . . .',
      'heyHey . . . . . . . heyHey . . . . . . .', '. . . . . . . . . . . . woohoo . . .') },
    chant: { ch: 'vox', gain: 0.6, grid: bars('chant . . . . . . . chant . . . . . . .', rest(1)) },
    crowd: { ch: 'fx', gain: 0.5, grid: 'crowd ' + rest(4).slice(2) },
    solo: { ch: 'fx', gain: 0.8, grid: bars(
      'scratchA scratchA scratchB . scratchC . scratchA scratchA scr4 . scr4 . scratchB . scratchC .', 'scr2 . . . scr4 scr4 scr4 . scr3 . . . scratchC scratchC scratchA .',
      'djSlap . djHi . djLo . djHi djHi scr1 . scr1 . scr4 . scr4 scr4', 'scrRec . . . . . . . scratchA . scratchB . scratchC . scratchA scratchB') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['conga', 'congaLo', 'agogo', 'crowd', 'chant'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'conga', 'congaLo', 'slapC', 'bell', 'bass', 'brass', 'vox'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'conga', 'congaLo', 'agogo', 'bass', 'brass', 'flute', 'chant'] },
    { name: 'cut', bars: 4, play: ['brk', 'conga', 'congaLo', 'agogo', 'bass', 'solo'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'conga', 'congaLo', 'slapC', 'agogo', 'bell', 'bass', 'brass', 'flute', 'vox'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 3. TALKBOX TURNPIKE — 168 BPM, F minor. Electro-funk at full tilt: a moog bass in sixteenths,
//    the talkbox on the hook, organ stabs, double-time hats and an orchestra hit to end each line.
// ---------------------------------------------------------------------------
const FM7 = 'F3+Ab3+C4+Eb4', DB = 'Db4+F4+Ab4', EB = 'Eb4+G4+Bb4', C7 = 'C4+E4+G4+Bb4';

export const TALKBOX_TURNPIKE: Track = {
  id: 'talkbox', title: 'TALKBOX TURNPIKE', artist: 'DJ OFF-RAMP', bpm: 168, swing: 0.02,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.9, grid: bars('X . . . . . X . . . X . . . . .', 'X . . . . . X . . x X . . x . .') },
    snare: { ch: 'drums', sample: 'snare', gain: 0.6, grid: '. . . . X . . . . . . . X . . .' },
    snareR: { ch: 'drums', sample: 'snareReal', gain: 0.45, grid: bars('. . . . X . . . . . . . X . . .', '. . . . X . . . . . . . X . r r') },
    clap: { ch: 'drums', sample: 'clap', gain: 0.5, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.55, grid: 'x x x x x x x x x x x x x x x x' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.4, grid: '. . x . . . x . . . x . . . x .' },
    brk: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.45, grid: bars('0 . 2 3 4 . 6 7 8 . 10 11 12 . 14 15', '0 . 2 3 4 . 6 7 8 9 10 11 12~2 13 14~4 15~4') },
    moog: { ch: 'bass', sample: 'moog', legato: true, gain: 0.9, grid: bars(
      'F1! F1 F2 F1 . F1 Eb2 F1 . F1 C2 F1 Ab1 F1 C2 Eb2', 'Db1! Db1 Db2 Db1 . Db1 C2 Db1 . Db1 Ab1 Db1 F1 Db1 Ab1 C2',
      'Eb1! Eb1 Eb2 Eb1 . Eb1 Db2 Eb1 . Eb1 Bb1 Eb1 G1 Eb1 Bb1 Db2', 'C1! C1 C2 C1 . C1 Bb1 C1 . C1 G1 C1 E1 C1 G1 Bb1') },
    organ: { ch: 'keys', sample: 'organ', legato: true, gain: 0.55, grid: bars(stab(FM7), stab(DB), stab(EB), `${C7}! - . . ${C7}! - . . ${C7}! - - - - - . .`) },
    talk: { ch: 'lead', sample: 'talk', legato: true, gain: 0.9, grid: bars(
      'C4 - Eb4 - F4 - - - Ab4 - G4 - F4 - Eb4 -', 'F4 - - - . . Db4 - C4 - - - . . . .',
      'Bb3 - Eb4 - G4 - - - Bb4 - Ab4 - G4 - Eb4 -', 'E4 - - - G4 - - - C4 - - - . . . .') },
    orch: { ch: 'brass', sample: 'orch', gain: 0.85, grid: bars(rest(1), rest(1), rest(1), '. . . . . . . . C3! . . . C3! . C3! C3!') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'goCrazy . . . . . . . . . . . . . . .', '. . . . . . . . yo . . . yo . . .',
      'ohMyGod . . . . . . . . . . . . . . .', '. . . . . . . . . . . . holdUp . . .') },
    voxB: { ch: 'vox', gain: 0.9, grid: bars('turnUp . . . turnUp . . . turnUp . . . turnUp^2 . turnUp^4 .', rest(1), 'letsDoThis . . . . . . . . . . . . . . .', rest(1)) },
    riser: { ch: 'fx', gain: 0.6, grid: at(3, 4, 'riser . . . . . . . . . . . . . . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars(
      'djHi djHi djLo . djHi djHi djLo . scr4 scr4 scr4 . scr1 . scr1 .', 'scr5 . . . . . djSlap . djHi . djLo . djHi . djLo .',
      'scratchA scratchB scratchC scratchA scratchB scratchC scratchA . scr3 . . . scr4 scr4 . .', 'scrRec . . . . . . . scr4 scr4 scr4 scr4 scr4 scr4 scr4 scr4') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['hat', 'moog', 'riser', 'vox'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'snareR', 'hat', 'ohat', 'brk', 'moog', 'organ', 'orch', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'snareR', 'clap', 'hat', 'ohat', 'brk', 'moog', 'organ', 'talk', 'orch', 'voxB'] },
    { name: 'cut', bars: 4, play: ['kick', 'hat', 'brk', 'moog', 'solo'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'snare', 'snareR', 'clap', 'hat', 'ohat', 'brk', 'moog', 'organ', 'talk', 'orch', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 4. CROSSFADER CHAOS — 158 BPM, E minor. A DJ's tune: the wah loop cut up live, scratches
//    answering the shouts, a sub kick under it all and a vibes hook that keeps it sunny.
// ---------------------------------------------------------------------------
export const CROSSFADER_CHAOS: Track = {
  id: 'crossfader', title: 'CROSSFADER CHAOS', artist: 'NEEDLE DROP NEIGHBOURS', bpm: 158, swing: 0.12,
  patterns: {
    kick: { ch: 'drums', sample: 'bbKick', gain: 0.95, grid: bars('X . . x . . . . . x X . . . . .', 'X . . x . . . x . . X . . x . .') },
    snare: { ch: 'drums', sample: 'bbSnare', gain: 0.85, grid: bars('. . . . X . . o . o . . X . . .', '. . . . X . . o . o . . X . o o') },
    hat: { ch: 'perc', sample: 'hatC', gain: 0.5, grid: 'x o x x x o x o x o x x x o x o' },
    ohat: { ch: 'perc', sample: 'hatO', gain: 0.35, grid: '. . . . . . . . . . . . . . x .' },
    rim: { ch: 'perc', sample: 'rimS', gain: 0.4, pan: 0.3, grid: '. . o . . o . . . . o . . . o o' },
    wah: { ch: 'guitar', sample: 'wahLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars('0 . 1 . 2 . 3 . 4 . 5 . 6 . 7 .', '8 . 9 . 10 . 11 . 12 . 13 . 14 . 15 .') },
    wahCut: { ch: 'guitar', sample: 'wahLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars('0 . 0 . 0~2 . 3 . 4 . 4~2 . 6 . 7~4 .', '8 . 8 . 10 . 8 . 12~2 . 12 . 14~2 . 15~4 .') },
    wahB: { ch: 'guitar', sample: 'wahLoopB', slices: 16, srcBpm: 120, gain: 1, grid: bars('0 . 1 . 2 . 3 . 0 . 1 . 6 . 7 .', '8 . 9 . 10 . 11 . 12~2 . 13 . 14~4 . 15~4 .') },
    sub: { ch: 'bass', sample: 'sub808', legato: true, gain: 0.95, grid: bars(
      'E1! - - - . . E1 - . . G1 - . A1 - .', 'C2! - - - . . C2 - . . B1 - . G1 - .',
      'A1! - - - . . A1 - . . C2 - . D2 - .', 'B1! - - - . . B1 - D2 - . . F#1 - - .') },
    vibes: { ch: 'keys', sample: 'vibes', legato: true, gain: 0.8, grid: bars(
      'B5 - G5 . E5 . G5 - B5 - D6 . B5 . G5 .', 'C6 - G5 . E5 . G5 - C6 - E6 . D6 . B5 .',
      'A5 - E5 . C5 . E5 - A5 - C6 . B5 . A5 .', 'B5 - F#5 . D#5 . F#5 - B5 - - - . . . .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'waitForIt . . . . . . . . . . . . . . .', '. . . . . . . . rightNow . . . . . . .',
      'oneMore . . . . . . . . . . . oneMore . . .', '. . . . . . . . . . . . holdUp . . .') },
    // the scratches answer the shouts, on the bars the vocals leave open
    answer: { ch: 'fx', gain: 0.8, grid: bars(
      '. . . . . . . . scr4 . scr4 . scr1 . . .', 'scr2 . . . scr4 scr4 . . . . . . . . . .',
      '. . . . . . . . djHi djHi djLo . . . . .', 'scr3 . . . scr4 . scr4 . . . . . . . . .') },
    solo: { ch: 'fx', gain: 0.9, grid: bars(
      'scrRec . . . . . . . scr4 scr4 scr4 . scr1 . scr1 .', 'djSlap . djHi djHi djLo djLo djHi . scr5 . . . . . . .',
      'scratchA . scratchA scratchB scratchC . scratchA scratchB scr4 . scr4 scr4 scr3 . . .', 'scr2 . . . scr2 . . . djHi djLo djHi djLo djHi djLo djHi djLo') },
    vinyl: { ch: 'fx', gain: 0.35, grid: 'vinylBed ' + rest(4).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['wah', 'vinyl', 'rim', 'answer'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'rim', 'wah', 'sub', 'vox', 'answer'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'wahCut', 'sub', 'vibes', 'answer'] },
    { name: 'cut', bars: 4, play: ['kick', 'hat', 'wahB', 'sub', 'solo'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'rim', 'wahB', 'sub', 'vibes', 'vox', 'answer'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 5. LAST TRAIN LOCO — 172 BPM, G minor. The fastest on the tape: the funk-guitar loop chopped
//    into a gallop, slap bass, brass and orchestra on every corner, scat chops and a horn line.
// ---------------------------------------------------------------------------
const GM7 = 'G3+Bb3+D4+F4', EB7 = 'Eb3+G3+Bb3+D4', CM7 = 'C4+Eb4+G4+Bb4', D7 = 'D4+F#4+A4+C5';

export const LAST_TRAIN_LOCO: Track = {
  id: 'lasttrain', title: 'LAST TRAIN LOCO', artist: 'THIRD RAIL RUNNERS', bpm: 172, swing: 0.04,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.85, grid: bars('X . . x . . X . . . X . . x . .', 'X . . x . . X . . x . . X . . .') },
    kickReal: { ch: 'drums', sample: 'kickReal', gain: 0.4, grid: 'X . . . . . X . . . X . . . . .' },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.7, grid: bars('. . . . X . . . . o . . X . . o', '. . . . X . . o . . . . X . X X') },
    clap: { ch: 'drums', sample: 'clap', gain: 0.4, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.55, grid: 'x o x x x o x x x o x x x o x x' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.4, pan: -0.3, grid: 'o x o x o x o x o x o x o x o x' },
    gtr: { ch: 'guitar', sample: 'gtrLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars('0 . 1 . 0 . 1 . 2 . 3 . 2 . 3 .', '8 . 9 . 8 . 9 . 10 . 11 . 12~2 . 12~4 .') },
    gtrRun: { ch: 'guitar', sample: 'gtrLoop', slices: 16, srcBpm: 120, gain: 1, grid: bars('0 . 1 . 2 . 3 . 4 . 5 . 6 . 7 .', '8 . 9 . 10 . 11 . 12 . 13 . 14 . 15 .') },
    bass: { ch: 'bass', sample: 'slap', legato: true, gain: 0.95, grid: bars(
      'G1! . G2 G1 . F2 G1 . Bb1 . G2 . F2 D2 . F2', 'Eb1! . Eb2 Eb1 . D2 Eb1 . G1 . Eb2 . D2 Bb1 . D2',
      'C2! . C3 C2 . Bb2 C2 . Eb2 . C3 . Bb2 G2 . Bb2', 'D2! . D3 D2 . C3 D2 . F#2 . A2 . D3 . C3 A2') },
    brass: { ch: 'brass', sample: 'brass', legato: true, gain: 0.75, grid: bars(
      `${GM7}! - . . . . ${GM7}! . . . . . ${GM7}? . ${GM7}! .`, `${EB7}! - . . . . ${EB7}! . . . . . ${EB7}? . ${EB7}! .`,
      `${CM7}! - . . . . ${CM7}! . . . . . ${CM7}? . ${CM7}! .`, `${D7}! - - - ${D7}! - - - ${D7}! . ${D7}! . ${D7}! ${D7}! ${D7}! .`) },
    orch: { ch: 'brass', sample: 'orch', gain: 0.85, grid: bars('G2! . . . . . . . . . . . . . . .', rest(1), 'C3! . . . . . . . . . . . . . . .', '. . . . . . . . D3! . . . D3! . . .') },
    sax: { ch: 'lead', sample: 'sax', legato: true, gain: 0.7, grid: bars(
      'D5 - Bb4 - G4 - Bb4 - D5 - F5 - G5 - - -', 'G5 - F5 - Eb5 - D5 - Bb4 - - - . . . .',
      'Eb5 - C5 - G4 - C5 - Eb5 - G5 - Bb5 - - -', 'A5 - - - F#5 - - - D5 - - - . . . .') },
    scat: { ch: 'vox', gain: 0.85, grid: bars('scatBap . scatDa . . . scatBap . . . . . . . . .', '. . . . . . . . scatBomb . . . . . . .', 'scatDoom . scatDoom . scatBam . . . . . . . . . . .', '. . . . . . . . . . . . scatDa . scatBap .') },
    vox: { ch: 'vox', gain: 0.95, grid: bars(
      'letsRide . . . . . . . . . . . . . . .', '. . . . . . . . letsGetIt . . . . . . .',
      'alright . . . . . . . . . . . . . . .', '. . . . . . . . . . . . fresh . . .') },
    solo: { ch: 'fx', gain: 0.85, grid: bars(
      'scr4 scr4 scr4 . scr1 . . . scr4 scr4 scr4 . scr3 . . .', 'djSlap . . . djHi djHi djLo . scrRec . . . . . . .',
      'scratchC scratchA scratchB scratchC scratchA scratchB . . scr2 . . . scr4 . scr4 .', 'scr5 . . . . . . . scr4 scr4 scr4 scr4 djHi djLo djHi djLo') },
    horn: { ch: 'fx', gain: 0.4, grid: at(3, 4, '. . . . . . . . . . . . sfxHorn . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['gtr', 'shaker', 'hat', 'horn', 'scat'] },
    { name: 'A', bars: 8, play: ['kick', 'kickReal', 'snare', 'hat', 'shaker', 'gtr', 'bass', 'orch', 'vox', 'scat'] },
    { name: 'B', bars: 8, play: ['kick', 'kickReal', 'snare', 'clap', 'hat', 'shaker', 'gtrRun', 'bass', 'brass', 'sax'] },
    { name: 'cut', bars: 4, play: ['kick', 'hat', 'gtr', 'bass', 'solo'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['kick', 'kickReal', 'snare', 'clap', 'hat', 'shaker', 'gtrRun', 'bass', 'brass', 'orch', 'sax', 'vox'] },
  ],
  loopTo: 1,
};

export const SIDE_D: Track[] = [TURNSTILE_HOP, BLOCK_PARTY_PANIC, TALKBOX_TURNPIKE, CROSSFADER_CHAOS, LAST_TRAIN_LOCO];
