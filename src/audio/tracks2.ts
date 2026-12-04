import type { Track } from './sequencer';

// Side B of the Walkman tape: ten more original tunes, twice as funky. Same tracker notation as
// tracks.ts (one token per 16th, '|' between bars), with a funk section of its own (clavinet,
// drawbar organ, Moog bass, talk box, cowbell, congas) and whole sung and shouted lines instead of
// single words: "Come on, shake it off, come with me", "Party people, put your hands up", "Hey,
// hey, hey, turn it up and turn this way", "Quiero volar"…

const rest = (bars: number) => Array(bars * 16).fill('.').join(' ');
const at = (bar: number, totalBars: number, content: string) => [rest(bar), content, rest(totalBars - bar - 1)].filter(Boolean).join(' ');
const bars = (...b: string[]) => b.join(' | ');
const hold = (c: string, steps = 16) => [c, ...Array(steps - 1).fill('-')].join(' ');
const one = (s: string) => `${s} ${rest(1).slice(2)}`;
/** a vocal line at the top of a bar, then silence for the rest of the bar */
const line = (s: string) => one(s);
/** clavinet / guitar comping on the "e" and "a": the classic sixteenth-note scratch */
const scratch = (c: string) => `${c}? . ${c} ${c}? . ${c}? ${c} . ${c}? . ${c} ${c}? . ${c}? ${c} .`;

// ---------------------------------------------------------------------------
// 11. SHAKE IT EXPRESS — 116 BPM, E minor. P-funk: clavinet riff, Moog bass, horn hits, talk box.
// ---------------------------------------------------------------------------
export const SHAKE_IT_EXPRESS: Track = {
  id: 'shakeit', title: 'SHAKE IT EXPRESS', artist: 'THE MOTHERBOARD', bpm: 116, swing: 0.12,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.75, grid: bars('X . . x . . X . . . X . . x . .', 'X . . x . . X . . . X . . . X .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.6, grid: '. . . . X . . o . o . . X . . o' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.35, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.8, grid: 'x o x o x o x x x o x o x o x x' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.5, grid: '. . . . . . . . . . . . . . x .' },
    cowbell: { ch: 'perc', sample: 'cowbell', gain: 0.35, pan: 0.3, grid: 'x . . x . . x . x . . x . . x .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, 'snare . snare snare tomH . tomH tomL . tomL snare2 snare2 snare2~2 . snare2~4 .') },
    clav: { ch: 'keys', sample: 'clav', gain: 1.1, grid: bars(
      'E4! . E4? G4 . E4 A4? . D5 . B4 . A4 G4? . E4', 'A4! . A4? C#5 . A4 E5? . G5 . E5 . C#5 B4? . A4') },
    clavB: { ch: 'keys', sample: 'clav', gain: 0.9, grid: bars(scratch('G4+B4+D5'), scratch('A4+C#5+E5'), scratch('C5+E5+G5'), scratch('B4+D#5+F#5')) },
    moog: { ch: 'bass', sample: 'moog', legato: true, grid: bars(
      'E1! - . E2 . . D2 . E1 . . G1 . A1 B1 .', 'A1! - . A2 . . G2 . A1 . . C#2 . E2 . G1') },
    moogB: { ch: 'bass', sample: 'moog', legato: true, grid: bars(
      'G1! - . G2 . . F#2 . G1 . . B1 . D2 . G1', 'A1! - . A2 . . G2 . A1 . . C#2 . E2 . A1',
      'C2! - . C3 . . B2 . C2 . . E2 . G2 . C2', 'B1! - . B2 . . A2 . B1 . D#2 . F#2 . A2 .') },
    horns: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      '. . . . . . . . . . . . B4+D5+G5! . B4+D5+G5 .', 'A4+C#5+E5! - - . . . . . . . . . . . . .',
      '. . . . . . . . . . . . C5+E5+G5! . C5+E5+G5 .', 'B4+D#5+F#5! - - - . . . . D#5+F#5+A5! - - - . . . .') },
    talk: { ch: 'lead', sample: 'talk', legato: true, gain: 1.2, grid: bars(
      'B4 - . D5 - . E5 - - - . D5 . B4 - .', 'C#5 - - . E5 . A4 - - - . . . . . .',
      'G4 - . B4 - . C5 - - - . B4 . G4 - .', 'F#4 - - - A4 - - - B4 - - - - - . .') },
    organ: { ch: 'pad', sample: 'organ', legato: true, gain: 1.4, grid: bars(hold('E3+G3+B3+D4'), hold('E3+A3+C#4+G4')) },
    vox: { ch: 'vox', grid: bars(line('shakeIt!'), rest(1), line('dropFloor'), rest(1)) },
    voxB: { ch: 'vox', grid: bars(line('everybody!'), '. . . . . . . . heyF . . . heyF2 . . .', line('shakeIt'), '. . . . . . . . oneMore . . . . . . .') },
    voxBreak: { ch: 'vox', grid: bars(line('waitForIt!'), rest(1), '. . . . . . . . . . . . heyF~2 . heyF~4 .', line('dropFloor!')) },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['clav', 'hat', 'cowbell', 'organ', 'riser'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'cowbell', 'crash', 'fill', 'clav', 'moog', 'organ', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'fill', 'clavB', 'moogB', 'horns', 'talk', 'voxB'] },
    { name: 'break', bars: 4, play: ['kick', 'clav', 'cowbell', 'voxBreak', 'riser'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'cowbell', 'crash', 'fill', 'clav', 'moog', 'organ', 'talk', 'vox'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'fill', 'clavB', 'moogB', 'horns', 'talk', 'organ', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 12. HANDS UP HIGHWAY — 122 BPM, A minor. Disco funk: four on the floor, octave bass, strings, horns.
// ---------------------------------------------------------------------------
const AM9 = 'G3+B3+C4+E4', D9 = 'F#3+C4+E4', FMAJ7 = 'E3+A3+C4', E7S9 = 'G#3+D4+G4';

export const HANDS_UP_HIGHWAY: Track = {
  id: 'handsup', title: 'HANDS UP HIGHWAY', artist: 'MIRRORBALL MERIDIAN', bpm: 122, swing: 0.04,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.8, grid: 'X . . . X . . . X . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.6, grid: '. . . . X . . . . . . . X . . .' },
    snare: { ch: 'drums', sample: 'snare2', gain: 0.3, grid: '. . . . X . . . . . . . X . . o' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.65, grid: '. . X . . . X . . . X . . . X .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.5, grid: 'x o . o x o . o x o . o x o . o' },
    conga: { ch: 'perc', gain: 0.6, pan: 0.35, grid: bars('. . congaHi . congaSlap . congaHi congaLo . . congaHi . congaSlap . congaLo congaLo', '. . congaHi . congaSlap . congaHi . congaHi . congaHi . congaSlap . congaLo .') },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, '. . . . . . . . snare snare snare snare snare~2 snare~2 snare~4 snare~4') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'A1! . A2 . A1 . A2 . A1 . A2 . A1 . G2 A2', 'D2! . D3 . D2 . D3 . D2 . D3 . D2 . C3 D3',
      'F1! . F2 . F1 . F2 . F1 . F2 . F1 . E2 F2', 'E1! . E2 . E1 . E2 . E1 . E2 . G#1 . B1 D2') },
    gtr: { ch: 'guitar', sample: 'wah', gain: 0.85, grid: bars(scratch('E3'), scratch('F#3'), scratch('C3'), scratch('D3')) },
    ep: { ch: 'keys', sample: 'ep', legato: true, gain: 0.7, grid: bars(
      `. . ${AM9} - . . ${AM9}? . . . ${AM9} - . . . .`, `. . ${D9} - . . ${D9}? . . . ${D9} - . . . .`,
      `. . ${FMAJ7} - . . ${FMAJ7}? . . . ${FMAJ7} - . . . .`, `. . ${E7S9} - . . ${E7S9}? . . . ${E7S9} - . . . .`) },
    strings: { ch: 'pad', sample: 'pad', legato: true, gain: 0.55, grid: bars(
      'E5 - - - - - - - C5 - - - D5 - E5 -', 'F#5 - - - - - - - D5 - - - E5 - F#5 -',
      'A5 - - - - - - - G5 - - - F5 - E5 -', 'G#5 - - - - - - - B5 - - - - - - -') },
    stab: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'C5+E5+A5! - . . . . . . . . . . . . . .', '. . . . . . . . . . C5+F#5+A5! . C5+F#5+A5 . . .',
      'C5+F5+A5! - . . . . . . . . . . . . . .', '. . . . . . . . D5+G#5+B5! - - - E5+G#5+B5! - - -') },
    lead: { ch: 'lead', sample: 'lead', legato: true, gain: 0.7, grid: bars(
      'A5 - . C6 . A5 . G5 - . E5 . G5 - A5 .', 'F#5 - - . A5 . D6 - . . C6 . A5 - . .',
      'C6 - . A5 . G5 . F5 - . E5 . F5 - G5 .', 'G#5 - - - B5 - - - E6 - - - . . . .') },
    vox: { ch: 'vox', grid: bars(line('handsUp!'), rest(1), line('makeNoise'), '. . . . . . . . heyHey . . . . . . .') },
    voxB: { ch: 'vox', grid: bars(line('everybody!'), '. . . . . . . . . . . . heyF . heyF2 .', line('handsUp'), '. . . . . . . . whoo . . . . . . .') },
    voxBreak: { ch: 'vox', grid: bars(line('ready!'), rest(1), line('makeNoise!'), '. . . . . . . . heyF~4 . heyF~4 . heyF2~4 . heyF2~4 .') },
    crowd: { ch: 'fx', gain: 0.35, grid: one('crowd') },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['kick', 'ohat', 'conga', 'strings', 'crowd'] },
    { name: 'A', bars: 8, play: ['kick', 'clap', 'snare', 'ohat', 'hat', 'conga', 'crash', 'fill', 'bass', 'gtr', 'ep', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'clap', 'snare', 'ohat', 'hat', 'conga', 'crash', 'fill', 'bass', 'gtr', 'strings', 'stab', 'lead', 'voxB'] },
    { name: 'break', bars: 4, play: ['conga', 'ohat', 'strings', 'voxBreak', 'riser', 'crowd'] },
    { name: 'A2', bars: 8, play: ['kick', 'clap', 'snare', 'ohat', 'hat', 'conga', 'crash', 'fill', 'bass', 'gtr', 'ep', 'strings', 'vox'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'clap', 'snare', 'ohat', 'hat', 'conga', 'crash', 'fill', 'bass', 'gtr', 'strings', 'stab', 'lead', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 13. ABOUT TO GO DOWN — 94 BPM, G minor. Lowrider G-funk: laid-back break, Moog bass, whiny lead, talk box.
// ---------------------------------------------------------------------------
const GM9b = 'Bb3+D4+F4+A4', CM9 = 'Bb3+Eb4+G4+D5', EBMAJ9 = 'G3+Bb3+D4+F4', D7b9 = 'F#3+C4+Eb4';

export const ABOUT_TO_GO_DOWN: Track = {
  id: 'godown', title: 'ABOUT TO GO DOWN', artist: 'SLOW CRUISE CARTEL', bpm: 94, swing: 0.2,
  patterns: {
    brk: { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.55, grid: bars('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', '0 1 2 3 4 5 6 7 8 9 10 11 4 5 6 7') },
    kick: { ch: 'drums', sample: 'kickReal', gain: 0.7, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . . x . . X . . x . .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.6, grid: '. . . . X . . . . . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.45, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.6, grid: 'x . x x x . x . x . x x x . x .' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.5, pan: -0.3, grid: 'o x o x o x o x o x o x o x o x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.5, grid: at(0, 8, one('X')) },
    moog: { ch: 'bass', sample: 'moog', legato: true, grid: bars(
      'G1! - - . . . G1 . Bb1 - . C2 - . D2 .', 'C2! - - . . . C2 . Eb2 - . D2 - . Bb1 .',
      'Eb2! - - . . . Eb2 . D2 - . C2 - . Bb1 .', 'D2! - - . . . D2 . F#1 - . A1 - . C2 .') },
    ep: { ch: 'keys', sample: 'ep', legato: true, gain: 0.8, grid: bars(
      `${GM9b} - - - - - . . . . ${GM9b}? - . . . .`, `${CM9} - - - - - . . . . ${CM9}? - . . . .`,
      `${EBMAJ9} - - - - - . . . . ${EBMAJ9}? - . . . .`, `${D7b9} - - - - - . . . . ${D7b9}? - . . . .`) },
    whine: { ch: 'lead', sample: 'lead', legato: true, gain: 0.85, grid: bars(
      'D6 - - - - - - - C6 - Bb5 - A5 - - -', 'G5 - - - - - - - - - - - . . . .',
      'Bb5 - - - - - - - A5 - G5 - F#5 - - -', 'A5 - - - - - - - D6 - - - - - - -') },
    talk: { ch: 'lead', sample: 'talk', legato: true, gain: 1.3, grid: bars(
      '. . . . . . . . G4 - . Bb4 - . C5 -', 'D5 - - - . . . . . . . . . . . .',
      '. . . . . . . . Eb5 - . D5 - . C5 -', 'D5 - - - - - - - . . . . . . . .') },
    gtr: { ch: 'guitar', sample: 'wah', gain: 0.6, pan: 0.4, grid: '. . . . G3 . . G3? . . . . G3 . . .' },
    vox: { ch: 'vox', grid: bars(line('goDown!'), rest(1), '. . . . . . . . holdUp . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars(line('letsRide!'), rest(1), line('waitForIt'), '. . . . . . . . goDown . . . . . . .', rest(4)) },
    voxIntro: { ch: 'vox', grid: bars(rest(2), line('goDown'), rest(1)) },
    vinyl: { ch: 'fx', gain: 0.8, grid: 'vinyl ' + rest(2).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['ep', 'vinyl', 'shaker', 'voxIntro'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'shaker', 'crash', 'moog', 'ep', 'gtr', 'vox'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'shaker', 'crash', 'moog', 'ep', 'whine', 'talk', 'voxB'] },
    { name: 'A2', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'shaker', 'crash', 'moog', 'ep', 'gtr', 'whine', 'vox'] },
    { name: 'breakdown', bars: 4, play: ['kick', 'ep', 'talk', 'vinyl', 'voxIntro'] },
    { name: 'B2', bars: 8, play: ['brk', 'kick', 'snare', 'clap', 'hat', 'shaker', 'crash', 'moog', 'ep', 'whine', 'talk', 'gtr', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 14. QUIERO VOLAR — 100 BPM, A minor. Latin boogaloo: congas, cowbell, piano montuno, sung hook.
// ---------------------------------------------------------------------------
export const QUIERO_VOLAR: Track = {
  id: 'volar', title: 'QUIERO VOLAR', artist: 'LOS SATÉLITES', bpm: 100, swing: 0.1,
  patterns: {
    clave: { ch: 'perc', sample: 'rim', gain: 0.6, pan: -0.3, grid: bars('X . . X . . X . . . . . . . . .', '. . . . X . . . X . . . . . . .') },
    cowbell: { ch: 'perc', sample: 'cowbell', gain: 0.5, pan: 0.25, grid: 'X . x . X . x . X . x . X . x x' },
    conga: { ch: 'perc', gain: 0.75, pan: 0.35, grid: bars('congaSlap . . congaHi . . congaLo congaLo congaSlap . . congaHi . . congaLo congaLo', 'congaSlap . congaHi congaHi . . congaLo congaLo congaSlap . . congaHi congaSlap . congaLo .') },
    kick: { ch: 'drums', sample: 'kick', gain: 0.6, grid: bars('X . . . . . x . X . . . . . . .', 'X . . . . . x . X . . x . . . .') },
    snare: { ch: 'drums', sample: 'snare2', gain: 0.4, grid: '. . . . X . . . . . . . X . . .' },
    timb: { ch: 'drums', grid: at(7, 8, '. . . . . . . . tomH tomH tomH tomL tomH tomL tomL tomL') },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.6, grid: 'X x o x X x o x X x o x X x o x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.5, grid: at(0, 8, one('X')) },
    montuno: { ch: 'keys', sample: 'ep', gain: 0.8, grid: bars(
      'A4+C5 . E4 A4+C5 . E4 A4+C5 . B4+D5 . G4 B4+D5 . G4 B4+D5 .', 'C5+E5 . G4 C5+E5 . G4 C5+E5 . B4+E5 . G#4 B4+E5 . G#4 B4+E5 .') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      '. . . A1! . . E2 - . . . D2! . . G1 -', '. . . C2! . . G2 - . . . E2! . . E1 -') },
    horns: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'E5! . E5 . D5 . C5 - . A4 . C5 . D5 - .', 'E5! . G5 . E5 . D5 - B4 - - - . . . .',
      'A5! . A5 . G5 . E5 - . C5 . D5 . E5 - .', 'G#5! - - . B5 - - . E6! - - - . . . .') },
    organ: { ch: 'pad', sample: 'organ', legato: true, gain: 1.1, grid: bars(hold('A3+C4+E4'), hold('G3+B3+D4'), hold('C4+E4+G4'), hold('G#3+B3+E4')) },
    flute: { ch: 'lead', sample: 'bansuri', legato: true, gain: 0.7, grid: bars(
      'E5 - - - C5 - D5 - E5 - - - . . . .', 'G5 - - - E5 - D5 - B4 - - - . . . .',
      'A5 - - - G5 - E5 - C5 - D5 - E5 - - -', 'B5 - - - G#5 - - - E5 - - - . . . .') },
    vox: { ch: 'vox', grid: bars(line('quieroVolar!'), rest(1), rest(1), '. . . . . . . . rightOn . . . . . . .') },
    voxB: { ch: 'vox', grid: bars(line('quieroVolar'), rest(1), line('quieroVolar^-2'), rest(1), rest(2), line('everybody'), '. . . . . . . . heyHey . . . . . . .') },
    voxIntro: { ch: 'vox', grid: bars(rest(2), line('welcome!'), rest(1)) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['clave', 'conga', 'shaker', 'montuno', 'voxIntro'] },
    { name: 'A', bars: 8, play: ['clave', 'cowbell', 'conga', 'kick', 'snare', 'shaker', 'crash', 'timb', 'montuno', 'bass', 'organ', 'vox'] },
    { name: 'B', bars: 8, play: ['clave', 'cowbell', 'conga', 'kick', 'snare', 'shaker', 'crash', 'timb', 'montuno', 'bass', 'horns', 'voxB'] },
    { name: 'descarga', bars: 8, play: ['clave', 'cowbell', 'conga', 'shaker', 'timb', 'bass', 'flute'] },
    { name: 'A2', bars: 8, play: ['clave', 'cowbell', 'conga', 'kick', 'snare', 'shaker', 'crash', 'timb', 'montuno', 'bass', 'organ', 'flute', 'vox'] },
    { name: 'B2', bars: 8, play: ['clave', 'cowbell', 'conga', 'kick', 'snare', 'shaker', 'crash', 'timb', 'montuno', 'bass', 'horns', 'organ', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 15. TURN THIS WAY — 112 BPM, D minor. Minneapolis funk: drum machine, synth brass, clav, octave bass.
// ---------------------------------------------------------------------------
export const TURN_THIS_WAY: Track = {
  id: 'thisway', title: 'TURN THIS WAY', artist: 'PURPLE PARALLAX', bpm: 112, swing: 0.06,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.85, grid: bars('X . . . . . X . . . X . . . . .', 'X . . . . . X . . . X . . X . .') },
    snare: { ch: 'drums', sample: 'snare', gain: 0.55, grid: '. . . . X . . . . . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.6, grid: '. . . . X . . . . . . . X . . x' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.75, grid: 'x x x x x x x x x x x x x x x x' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.45, grid: '. . . . . . . x . . . . . . . x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, '. . . . tomH tomH . tomH tomL . tomL tomL snare snare snare~2 snare~4') },
    bass: { ch: 'bass', sample: 'moog', legato: true, grid: bars(
      'D1! . D2 . . D1 . D2 . C2 . D2 . F2 . D2', 'Bb0! . Bb1 . . Bb0 . Bb1 . A1 . Bb1 . D2 . F2',
      'G1! . G2 . . G1 . G2 . F2 . G2 . Bb2 . G2', 'A1! . A2 . . A1 . A2 . G2 . E2 . C#2 . A1') },
    clav: { ch: 'keys', sample: 'clav', gain: 0.9, pan: -0.3, grid: bars(scratch('F4+A4+D5'), scratch('F4+Bb4+D5'), scratch('G4+Bb4+D5'), scratch('E4+G4+C#5')) },
    synbrass: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'D5+F5+A5! - . . . . D5+F5+A5 - . . C5+F5+A5! - - - . .', 'D5+F5+Bb5! - . . . . D5+F5+Bb5 - . . F5+Bb5+D6! - - - . .',
      'D5+G5+Bb5! - . . . . D5+G5+Bb5 - . . E5+G5+Bb5! - - - . .', 'E5+A5+C#6! - - - - - - - . . . . . . . .') },
    lead: { ch: 'lead', sample: 'lead', legato: true, gain: 0.75, grid: bars(
      'A5 - - . F5 . D5 - . . F5 . G5 - A5 .', 'Bb5 - - . A5 . F5 - D5 - - - . . . .',
      'G5 - - . Bb5 . D6 - . . C6 . Bb5 - A5 .', 'A5 - - - C#6 - - - E6 - - - . . . .') },
    pad: { ch: 'pad', sample: 'pad', legato: true, gain: 0.45, grid: bars(hold('F4'), hold('F4'), hold('G4'), hold('E4')) },
    vox: { ch: 'vox', grid: bars(line('turnThisWay!'), rest(1), rest(1), '. . . . . . . . turnUp . . . turnUp . . .') },
    voxB: { ch: 'vox', grid: bars(line('lookThisWay!'), rest(1), rest(1), '. . . . . . . . ohyeah . . . . . . .') },
    voxBreak: { ch: 'vox', grid: bars(line('turnUp!'), '. . . . . . . . turnUp . . . . . . .', line('turnThisWay!'), rest(1)) },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['hat', 'clap', 'pad', 'riser'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'fill', 'bass', 'clav', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'fill', 'bass', 'clav', 'synbrass', 'lead', 'voxB'] },
    { name: 'break', bars: 4, play: ['kick', 'clap', 'bass', 'voxBreak', 'riser'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'fill', 'bass', 'clav', 'pad', 'lead', 'vox'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'fill', 'bass', 'clav', 'synbrass', 'lead', 'pad', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 16. GET DOWN GRIDLOCK — 108 BPM, E dorian. Hard funk on the one: tight drums, chicken scratch, organ, horns.
// ---------------------------------------------------------------------------
export const GET_DOWN_GRIDLOCK: Track = {
  id: 'getdown', title: 'GET DOWN GRIDLOCK', artist: 'THE ONE-WAY STREETS', bpm: 108, swing: 0.14,
  patterns: {
    kick: { ch: 'drums', sample: 'kickReal', gain: 0.7, grid: bars('X . . . . . . x . . X . . . . .', 'X . X . . . . x . . X . . . . x') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.65, grid: '. . . . X . . o . o . . X . o .' },
    ghost: { ch: 'drums', sample: 'snare2', gain: 0.18, grid: '. o . o . o o . o . o o . o . o' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.7, grid: 'x . x . x . x x x . x . x . x x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    tamb: { ch: 'perc', sample: 'shaker', gain: 0.7, pan: 0.4, grid: '. . . . X . . . . . . . X . . .' },
    gtr: { ch: 'guitar', sample: 'wah', gain: 1, pan: -0.35, grid: '. E3 . E3? E3 . E3? . . E3 . E3? E3 . E3? E3' },
    gtr2: { ch: 'guitar', sample: 'clav', gain: 0.7, pan: 0.35, grid: bars('E4! . . . . . G4 . A4 . . . . . B4 D5', 'E4! . . . . . G4 . A4 . . B4 . A4 G4 .') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'E1! . . E2 . . D2 . . B1 . . D2 . E2 .', 'E1! . . E2 . . G2 . A2 . G2 . E2 . D2 B1') },
    bassB: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'A1! . . A2 . . G2 . . E2 . . G2 . A2 .', 'A1! . . A2 . . C3 . D3 . C3 . A2 . G2 E2') },
    organ: { ch: 'pad', sample: 'organ', legato: true, gain: 1.2, grid: bars(hold('D4+G4+B4', 32)) },
    organB: { ch: 'pad', sample: 'organ', legato: true, gain: 1.2, grid: bars(hold('C#4+F#4+A4', 32)) },
    horns: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'B4+E5! . . . . . . . . . D5+G5! . E5+A5! . . .', '. . . . . . . . B4+E5! . D5+G5 . E5+A5! - - -') },
    hornsB: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'E5+A5! - . E5+A5 . . . . D5+G5! - . D5+G5 . . . .', 'C#5+F#5! - . C#5+F#5 . . E5+A5! - - - . . . . . .') },
    vox: { ch: 'vox', grid: bars(line('getDown!'), rest(1), '. . . . . . . . oneMore . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars(line('bringBack!'), '. . . . . . . . heyF . . . heyF2 . . .', line('getDown'), '. . . . . . . . alright . . . . . . .') },
    voxBreak: { ch: 'vox', grid: bars(line('holdUp!'), rest(1), line('getDown!'), '. . . . . . . . getDown . . . . . . .') },
  },
  song: [
    { name: 'intro', bars: 4, play: ['gtr', 'hat', 'tamb'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'ghost', 'hat', 'crash', 'tamb', 'gtr', 'gtr2', 'bass', 'organ', 'horns', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'ghost', 'hat', 'crash', 'tamb', 'gtr', 'bassB', 'organB', 'hornsB', 'voxB'] },
    { name: 'break', bars: 4, play: ['kick', 'gtr', 'voxBreak'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'ghost', 'hat', 'crash', 'tamb', 'gtr', 'gtr2', 'bass', 'organ', 'horns', 'vox'] },
    { name: 'B2', bars: 8, play: ['kick', 'snare', 'ghost', 'hat', 'crash', 'tamb', 'gtr', 'gtr2', 'bassB', 'organB', 'hornsB', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 17. FEEL THE BASS — 126 BPM, F minor. Electro-boogie: drum machine, Moog + sub, talk box, vocoder pad.
// ---------------------------------------------------------------------------
export const FEEL_THE_BASS: Track = {
  id: 'feelbass', title: 'FEEL THE BASS', artist: 'BOOGIE BAUD RATE', bpm: 126, swing: 0.03,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.85, grid: bars('X . . . . . . . X . X . . . . .', 'X . . . . . . . X . . . . . X .') },
    clap: { ch: 'drums', sample: 'clap', gain: 0.65, grid: '. . . . X . . . . . . . X . . .' },
    rim: { ch: 'perc', sample: 'rim', gain: 0.5, pan: 0.3, grid: '. . x . . x . . . . x . . x . x' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.65, grid: 'x o x o x o x o x o x o x o x o' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.4, grid: '. . X . . . X . . . X . . . X .' },
    cowbell: { ch: 'perc', sample: 'cowbell', gain: 0.3, pan: -0.3, grid: '. . . . . . x . . . . . . . x .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.6, grid: at(0, 8, one('X')) },
    moog: { ch: 'bass', sample: 'moog', legato: true, grid: bars(
      'F1! . F1 F2 . F1 . Eb2 . F1 . C2 . Eb2 F2 .', 'Db2! . Db2 Db3 . Db2 . C3 . Db2 . Ab1 . Bb1 C2 .',
      'Bb1! . Bb1 Bb2 . Bb1 . Ab2 . Bb1 . F2 . Ab2 Bb2 .', 'C2! . C2 C3 . C2 . Bb2 . C2 . G1 . E2 G2 .') },
    sub: { ch: 'bass', sample: 'sub', legato: true, gain: 0.45, grid: bars(hold('F1'), hold('Db2'), hold('Bb1'), hold('C2')) },
    talk: { ch: 'lead', sample: 'talk', legato: true, gain: 1.3, grid: bars(
      'C5 - . Ab4 - . F4 - - - . . Eb4 - F4 -', 'Ab4 - - - . . . . . . . . . . . .',
      'Bb4 - . Ab4 - . F4 - - - . . Db5 - C5 -', 'E4 - - - G4 - - - C5 - - - . . . .') },
    vocoder: { ch: 'pad', sample: 'talk', legato: true, gain: 0.6, grid: bars(hold('Ab3+C4+F4'), hold('Ab3+Db4+F4'), hold('Bb3+Db4+F4'), hold('G3+C4+E4')) },
    arp: { ch: 'keys', sample: 'clav', gain: 0.55, pan: 0.3, grid: bars('F4 Ab4 C5 Ab4 F4 Ab4 C5 Eb5 F4 Ab4 C5 Ab4 F4 Ab4 C5 Eb5', 'F4 Ab4 Db5 Ab4 F4 Ab4 Db5 F5 F4 Ab4 Db5 Ab4 F4 Ab4 Db5 F5',
      'F4 Bb4 Db5 Bb4 F4 Bb4 Db5 F5 F4 Bb4 Db5 Bb4 F4 Bb4 Db5 F5', 'E4 G4 C5 G4 E4 G4 C5 E5 E4 G4 C5 G4 E4 G4 Bb4 C5') },
    stab: { ch: 'brass', sample: 'orch', gain: 0.8, grid: bars('F3! . . . . . . . . . . . . . . .', rest(1), 'Bb2! . . . . . . . . . . . . . . .', '. . . . . . . . C3! . . . C3! . . .') },
    vox: { ch: 'vox', grid: bars(line('feelBass!'), rest(1), '. . . . . . . . letsGetIt . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars(line('ready!'), rest(1), line('feelBass'), '. . . . . . . . . . . . turnUp . . .') },
    voxDrop: { ch: 'vox', grid: bars(line('ready!'), rest(1), '. . . . . . . . . . . . feelBass . . .', rest(1)) },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['hat', 'rim', 'vocoder', 'riser'] },
    { name: 'drop', bars: 4, play: ['kick', 'clap', 'hat', 'sub', 'voxDrop', 'riser'] },
    { name: 'A', bars: 8, play: ['kick', 'clap', 'rim', 'hat', 'ohat', 'cowbell', 'crash', 'moog', 'sub', 'arp', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'clap', 'rim', 'hat', 'ohat', 'cowbell', 'crash', 'moog', 'sub', 'talk', 'vocoder', 'stab', 'voxB'] },
    { name: 'A2', bars: 8, play: ['kick', 'clap', 'rim', 'hat', 'ohat', 'cowbell', 'crash', 'moog', 'sub', 'arp', 'talk', 'vox'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'clap', 'rim', 'hat', 'ohat', 'cowbell', 'crash', 'moog', 'sub', 'talk', 'vocoder', 'arp', 'stab', 'voxB'] },
  ],
  loopTo: 2,
};

// ---------------------------------------------------------------------------
// 18. DANCE FLOOR DATELINE — 118 BPM, C minor. Boogie disco: syncopated bass, strings, organ, offbeat hats.
// ---------------------------------------------------------------------------
const CM9b = 'Eb4+G4+Bb4+D5', FM9b = 'Ab3+C4+Eb4+G4', ABMAJ7 = 'G3+C4+Eb4', G7S9 = 'F3+B3+Bb4';

export const DANCE_FLOOR_DATELINE: Track = {
  id: 'dancefloor', title: 'DANCE FLOOR DATELINE', artist: 'NIGHT SHIFT NAVIGATORS', bpm: 118, swing: 0.05,
  patterns: {
    kick: { ch: 'drums', sample: 'kick', gain: 0.8, grid: 'X . . . X . . . X . . . X . . .' },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.5, grid: '. . . . X . . . . . . . X . . .' },
    clap: { ch: 'drums', sample: 'clap', gain: 0.4, grid: '. . . . X . . . . . . . X . . .' },
    ohat: { ch: 'perc', sample: 'ohat', gain: 0.6, grid: '. . X . . . X . . . X . . . X .' },
    shaker: { ch: 'perc', sample: 'shaker', gain: 0.55, grid: 'x o x o x o x o x o x o x o x o' },
    conga: { ch: 'perc', gain: 0.5, pan: -0.35, grid: '. . congaHi . . congaHi congaLo . . . congaHi . . congaSlap congaLo .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.55, grid: at(0, 8, one('X')) },
    fill: { ch: 'drums', grid: at(7, 8, '. . . . . . . . tomH . tomH . tomL . tomL tomL') },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'C2! . . C2 . . Eb2 . . C2 . G1 . Bb1 . C2', 'F1! . . F1 . . Ab1 . . F1 . C2 . Eb2 . F2',
      'Ab1! . . Ab1 . . C2 . . Ab1 . Eb2 . Ab1 . G1', 'G1! . . G1 . . B1 . . D2 . F2 . D2 . B1') },
    ep: { ch: 'keys', sample: 'ep', legato: true, gain: 0.7, grid: bars(
      `. . ${CM9b} . . . ${CM9b}? . . . ${CM9b} . . . ${CM9b}? .`, `. . ${FM9b} . . . ${FM9b}? . . . ${FM9b} . . . ${FM9b}? .`,
      `. . ${ABMAJ7} . . . ${ABMAJ7}? . . . ${ABMAJ7} . . . ${ABMAJ7}? .`, `. . ${G7S9} . . . ${G7S9}? . . . ${G7S9} . . . ${G7S9}? .`) },
    strings: { ch: 'pad', sample: 'pad', legato: true, gain: 0.6, grid: bars(
      'G5 - - - - - - - F5 - Eb5 - D5 - Eb5 -', 'C5 - - - - - - - . . . . Eb5 - F5 -',
      'Eb5 - - - - - - - D5 - C5 - Bb4 - C5 -', 'B4 - - - - - - - D5 - - - G5 - - -') },
    organ: { ch: 'keys', sample: 'organ', legato: true, gain: 0.9, grid: bars(hold('Eb4+G4+C5'), hold('Eb4+Ab4+C5'), hold('Eb4+Ab4+C5'), hold('D4+G4+B4')) },
    lead: { ch: 'lead', sample: 'lead', legato: true, gain: 0.65, grid: bars(
      'Eb6 - - . D6 . C6 - . . G5 . Bb5 - C6 .', 'Ab5 - - . C6 . Eb6 - F6 - - - . . . .',
      'Eb6 - - . C6 . Ab5 - . . G5 . Ab5 - Bb5 .', 'B5 - - - D6 - - - G6 - - - . . . .') },
    vox: { ch: 'vox', grid: bars(line('danceFloor!'), rest(1), rest(1), '. . . . . . . . ohyeah . . . . . . .') },
    voxB: { ch: 'vox', grid: bars(line('welcome!'), rest(1), line('danceFloor'), '. . . . . . . . oneMore . . . . . . .') },
    voxIntro: { ch: 'vox', grid: bars(rest(2), line('welcome'), rest(1)) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['kick', 'ohat', 'strings', 'voxIntro'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'clap', 'ohat', 'shaker', 'conga', 'crash', 'fill', 'bass', 'ep', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'clap', 'ohat', 'shaker', 'conga', 'crash', 'fill', 'bass', 'strings', 'organ', 'lead', 'voxB'] },
    { name: 'breakdown', bars: 4, play: ['conga', 'shaker', 'strings', 'organ', 'voxIntro'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'clap', 'ohat', 'shaker', 'conga', 'crash', 'fill', 'bass', 'ep', 'strings', 'vox'] },
    { name: 'B2', bars: 8, transpose: 2, play: ['kick', 'snare', 'clap', 'ohat', 'shaker', 'conga', 'crash', 'fill', 'bass', 'strings', 'organ', 'lead', 'voxB'] },
  ],
  loopTo: 1,
};

// ---------------------------------------------------------------------------
// 19. RIGHT NOW RAMPAGE — 136 BPM, B minor. Funk-breaks: heavy break chops, horn blasts, wah, scratches.
// ---------------------------------------------------------------------------
export const RIGHT_NOW_RAMPAGE: Track = {
  id: 'rightnow', title: 'RIGHT NOW RAMPAGE', artist: 'DJ DATUM', bpm: 136, swing: 0.06,
  patterns: {
    brk: { ch: 'drums', sample: 'brkBig', slices: 64, srcBpm: 100, gain: 0.8, grid: bars('0 . 2 . 4 . 6 . 8 . 10 . 12 . 14 .', '16 . 18 . 20 . 22 . 8 . 10 . 12~2 . 12~4 .') },
    kick: { ch: 'drums', sample: 'kick', gain: 0.75, grid: bars('X . . . . . . . X . X . . . . .', 'X . . . . . . x . . X . . . X .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.6, grid: '. . . . X . . . . . . . X . . .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.55, grid: 'x x x x x x x x x x x x x x x x' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.65, grid: at(0, 4, one('X')) },
    gtr: { ch: 'guitar', sample: 'wah', gain: 0.9, grid: bars(scratch('B2'), scratch('B2'), scratch('G2'), scratch('F#2')) },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'B1! . B1 . . B2 . A2 . B1 . D2 . E2 F#2 .', 'B1! . B1 . . B2 . A2 . F#2 . E2 . D2 A1 .',
      'G1! . G1 . . G2 . F#2 . G1 . B1 . D2 E2 .', 'F#1! . F#1 . . F#2 . E2 . A#1 . C#2 . E2 F#2 .') },
    horns: { ch: 'brass', sample: 'brass', legato: true, grid: bars(
      'D5+F#5+B5! . . D5+F#5+B5! . . . . . . . . . . . .', '. . . . . . . . C#5+E5+A5! - . . D5+F#5+B5! - - -',
      'D5+G5+B5! . . D5+G5+B5! . . . . . . . . . . . .', 'C#5+F#5+A#5! - - - - - - - . . . . . . . .') },
    orch: { ch: 'brass', sample: 'orch', grid: bars('B2! . . . . . . . . . . . . . . .', rest(1), 'G2! . . . . . . . . . . . . . . .', '. . . . . . . . F#2! . . . F#2! . . .') },
    organ: { ch: 'pad', sample: 'organ', legato: true, gain: 1.1, grid: bars(hold('D4+F#4+B4', 32), hold('D4+G4+B4'), hold('C#4+F#4+A#4')) },
    scr: { ch: 'fx', grid: bars('scr1 . . scr1 . . scr2 . . . . . . . . .', '. . . . . . . . scr4 scr4 . scr4 . . . .', 'scr3 . . scr3 . . scr5 . . . . . . . . .', '. . . . . . . . scrRec . . . . . . .') },
    vox: { ch: 'vox', grid: bars(line('rightNow!'), rest(1), '. . . . . . . . goCrazy . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars(line('letsRide!'), rest(1), line('rightNow'), '. . . . . . . . rightNow~2 . rightNow~2 . . . . .') },
    voxDrop: { ch: 'vox', grid: bars(line('ready!'), rest(1), line('goCrazy!'), '. . . . . . . . goCrazy~4 . goCrazy~4 . . . . .') },
    riser: { ch: 'fx', gain: 0.8, grid: at(2, 4, one('riser')) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['brk', 'organ', 'riser'] },
    { name: 'drop', bars: 4, play: ['brk', 'kick', 'snare', 'hat', 'orch', 'voxDrop', 'riser'] },
    { name: 'A', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'crash', 'gtr', 'bass', 'orch', 'vox'] },
    { name: 'B', bars: 8, play: ['brk', 'kick', 'snare', 'hat', 'crash', 'gtr', 'bass', 'horns', 'organ', 'voxB'] },
    { name: 'scratch', bars: 4, play: ['brk', 'kick', 'scr', 'bass'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['brk', 'kick', 'snare', 'hat', 'crash', 'gtr', 'bass', 'horns', 'organ', 'orch', 'voxB'] },
  ],
  loopTo: 2,
};

// ---------------------------------------------------------------------------
// 20. RIGHT ON, SUNDOWN — 90 BPM, Bb major. Slow-roll soul-funk: half-time groove, organ, Rhodes, sung lines.
// ---------------------------------------------------------------------------
const BBMAJ9 = 'A3+C4+D4+F4', GM9c = 'Bb3+D4+F4+A4', CM9c = 'Bb3+D4+Eb4+G4', F13 = 'A3+D4+Eb4';

export const RIGHT_ON_SUNDOWN: Track = {
  id: 'sundown', title: 'RIGHT ON, SUNDOWN', artist: 'GOLDEN HOUR GROOVE CO.', bpm: 90, swing: 0.22,
  patterns: {
    kick: { ch: 'drums', sample: 'kickReal', gain: 0.75, grid: bars('X . . . . . . . . . X . . . . .', 'X . . X . . . . . . X . . . . .') },
    snare: { ch: 'drums', sample: 'snareReal', gain: 0.55, grid: '. . . . X . . . . . . . X . . o' },
    rim: { ch: 'perc', sample: 'rim', gain: 0.35, grid: '. . o . . . . o . o . . . . o .' },
    hat: { ch: 'perc', sample: 'hat', gain: 0.55, grid: 'x . x x x . x . x . x x x . x .' },
    conga: { ch: 'perc', gain: 0.45, pan: 0.4, grid: '. . . . . . congaHi congaLo . . . . congaSlap . congaLo .' },
    crash: { ch: 'perc', sample: 'crash', gain: 0.45, grid: at(0, 8, one('X')) },
    bass: { ch: 'bass', sample: 'slap', legato: true, grid: bars(
      'Bb1! - - . . . F1 . Bb1 . D2 . F2 - Eb2 -', 'G1! - - . . . D2 . G1 . Bb1 . D2 - F2 -',
      'C2! - - . . . G1 . C2 . Eb2 . G2 - E2 -', 'F1! - - . . . C2 . F1 . A1 . C2 - A1 -') },
    rhodes: { ch: 'keys', sample: 'ep', legato: true, gain: 0.85, grid: bars(
      `${BBMAJ9} - - - - - . ${BBMAJ9}? - . . . ${BBMAJ9} - . .`, `${GM9c} - - - - - . ${GM9c}? - . . . ${GM9c} - . .`,
      `${CM9c} - - - - - . ${CM9c}? - . . . ${CM9c} - . .`, `${F13} - - - - - . ${F13}? - . . . ${F13} - . .`) },
    organ: { ch: 'pad', sample: 'organ', legato: true, gain: 1, grid: bars(hold('D4+F4+A4'), hold('D4+F4+Bb4'), hold('Eb4+G4+Bb4'), hold('Eb4+A4+C5')) },
    horns: { ch: 'brass', sample: 'brass', legato: true, gain: 0.85, grid: bars(
      '. . . . . . . . D5+F5+A5! - - . C5+F5+A5 - . .', '. . . . . . . . D5+F5+Bb5! - - . . . . .',
      '. . . . . . . . Eb5+G5+Bb5! - - . D5+G5+Bb5 - . .', 'Eb5+A5+C6! - - - - - - - . . . . . . . .') },
    lead: { ch: 'lead', sample: 'erhu', legato: true, gain: 0.6, grid: bars(
      'F5 - - - D5 - C5 - Bb4 - - - . . . .', 'D5 - - - F5 - G5 - A5 - - - . . . .',
      'G5 - - - Eb5 - D5 - C5 - - - Bb4 - C5 -', 'C5 - - - - - - - . . . . . . . .') },
    vox: { ch: 'vox', grid: bars(line('rightOn!'), rest(1), '. . . . . . . . soulRise . . . . . . .', rest(1)) },
    voxB: { ch: 'vox', grid: bars(line('welcome!'), rest(1), line('oneMore'), '. . . . . . . . rightOn . . . . . . .') },
    voxC: { ch: 'vox', grid: bars(line('soulA'), rest(1), line('ahSung'), rest(1)) },
    vinyl: { ch: 'fx', gain: 0.8, grid: 'vinyl ' + rest(2).slice(2) },
  },
  song: [
    { name: 'intro', bars: 4, play: ['rhodes', 'vinyl', 'conga'] },
    { name: 'A', bars: 8, play: ['kick', 'snare', 'rim', 'hat', 'conga', 'crash', 'bass', 'rhodes', 'vox'] },
    { name: 'B', bars: 8, play: ['kick', 'snare', 'rim', 'hat', 'conga', 'crash', 'bass', 'organ', 'horns', 'voxB'] },
    { name: 'bridge', bars: 8, play: ['kick', 'rim', 'hat', 'bass', 'rhodes', 'organ', 'lead', 'voxC'] },
    { name: 'A2', bars: 8, play: ['kick', 'snare', 'rim', 'hat', 'conga', 'crash', 'bass', 'rhodes', 'organ', 'vox'] },
    { name: 'B2', bars: 8, transpose: 1, play: ['kick', 'snare', 'rim', 'hat', 'conga', 'crash', 'bass', 'organ', 'horns', 'lead', 'voxB'] },
  ],
  loopTo: 1,
};

export const SIDE_B: Track[] = [SHAKE_IT_EXPRESS, HANDS_UP_HIGHWAY, ABOUT_TO_GO_DOWN, QUIERO_VOLAR, TURN_THIS_WAY, GET_DOWN_GRIDLOCK, FEEL_THE_BASS, DANCE_FLOOR_DATELINE, RIGHT_NOW_RAMPAGE, RIGHT_ON_SUNDOWN];
