// Chopped vocals: every tune gets a "chops" part in the style of late-90s Japanese
// street-game soundtracks: a word cut to a 32nd, gated and re-triggered in rhythm,
// stepped up in pitch, stuttered, answered by the whole phrase. Each tune chops only
// its own voices (a = the syllable that gets cut up, b = the answer), so nothing is shared.
import type { Track } from './sequencer';

// Two-bar figures; `a` and `b` are replaced by the tune's voices.
// `@n` clips to n 32nds, `>m` starts m/100 s in, `~n` stutters, `^n` shifts in semitones.
export const FIGURES: string[][] = [
  // gated stutter, answered, then a machine-gun run up a fourth and fifth
  ['a@1 . a@1 . a@2 . . . a~4 . . . a@2 . a@2 .', 'b . . . . . . . a@1 a@1 a@1 a@1 a^5@2 . a^7@2 .'],
  // stair-step: the same chop climbing a major scale, then a long stutter
  ['a@2 . a^2@2 . a^4@2 . a^5@2 . a^7@2 . a^9@2 . a^12@4 . . .', 'b . . . . . . . a~8 . . . a^-5@2 . a^-5@2 .'],
  // machine gun of 32nd gates, the answer chopped too
  ['a@1 a@1 a@1 a@1 . . a@1 a@1 . . a@1 . b@2 b@2 b@2 .', 'b . . . . . . . . . . . a~6 . . .'],
  // chops from inside the phrase: start offsets pull out the middle syllables
  ['b>15@2 . b>15@2 . b@2 . b>15@2 . . . b>30@3 . . a . .', 'a@2 . a@2 a@2 . . a^-2@2 . b . . . . . a^7@1 a^12@1'],
  // half-time gates with a pitch drop, the way a tape slows down
  ['a@3 . . a@3 . . a@2 . a^-3@2 . a^-5@2 . a^-7@2 . . .', 'b@4 . . . b^3@4 . . . a~3 . a~3 . a@1 a@1 a^12@2 .'],
];

// Worded call-outs for the verses of Side C (its own takes were wordless scat before).
const SHOUTS = (a: string, b: string, c: string) =>
  [`${a} . . . . . . . . . . . . . . .`, `. . . . . . . . ${b} . . . . . . .`,
   `. . . . . . . . . . . . . . . .`, `${c} . . . . . . . . . . . ${a}@2 . ${a}@2 .`].join(' | ');

export interface Plan { a: string; b: string; fig: number; /** hundredths of a second of lead-in to skip on a */ lead?: number; shouts?: [string, string, string]; }

export const PLAN: Record<string, Plan> = {
  // Side A
  globe: { a: 'fresh', b: 'goodMorning', fig: 0 },
  skyline: { a: 'skyYeah', b: 'count4F', fig: 1 },
  carnival: { a: 'yeah2', b: 'cvLalala', fig: 2 },
  tidepool: { a: 'hai', b: 'yatta', fig: 3 },
  latebus: { a: 'yeahLeg', b: 'soulAh', fig: 4 },
  riot: { a: 'ohMyGod', b: 'aOneATwo', fig: 2 },
  souk: { a: 'skIhh', b: 'choirOh', fig: 0 },
  ubahn: { a: 'heyJ', b: 'heyYou', fig: 1 },
  okada: { a: 'okWoop', b: 'okEeh', fig: 3 },
  harbour: { a: 'ohyeah3', b: 'oohBaby', fig: 4 },
  // Side B
  shakeit: { a: 'dropFloor', b: 'shakeIt', fig: 1 },
  handsup: { a: 'makeNoise', b: 'handsUp', fig: 3 },
  godown: { a: 'goDown', b: 'goDown', fig: 0 },
  volar: { a: 'quieroVolar', b: 'quieroVolar', fig: 4, lead: 30 },
  thisway: { a: 'lookThisWay', b: 'turnThisWay', fig: 2 },
  getdown: { a: 'bringBack', b: 'getDown', fig: 1 },
  feelbass: { a: 'letsGetIt', b: 'feelBass', fig: 3 },
  dancefloor: { a: 'danceFloor', b: 'danceFloor', fig: 0 },
  rightnow: { a: 'rightNow', b: 'goCrazy', fig: 2 },
  sundown: { a: 'sdYuh', b: 'sdAhh', fig: 4 },
  // Side C
  sneaker: { a: 'snGoGoGo', b: 'snReady', fig: 2, shouts: ['snHurry', 'snGetDown', 'snLookOut'] },
  rooftop: { a: 'rfWhee', b: 'rfAlright', fig: 1, shouts: ['rfLevelUp', 'rfGo', 'rfWatch'] },
  patrol: { a: 'ptYo', b: 'ptDude', fig: 0, shouts: ['ptDropBeat', 'ptOhWow', 'ptYeah'] },
  jungle: { a: 'jgHey', b: 'jgGetGo', fig: 4, shouts: ['jgOohBaby', 'jgWoo', 'jgHey'] },
  toll: { a: 'tlGo', b: 'tlOkay', fig: 3, shouts: ['tlCombo', 'tlBreaker', 'tlReady'] },
  // Side D
  turnstile: { a: 'tsRock', b: 'tsHottest', fig: 1 },
  blockparty: { a: 'bpBigHey', b: 'bpYeah', fig: 2 },
  talkbox: { a: 'tbGetUp', b: 'tbDropIt', fig: 0 },
  crossfader: { a: 'cfHurry', b: 'cfDnb', fig: 3 },
  lasttrain: { a: 'ltHey', b: 'ltKickIt1', fig: 4 },
};

// sections that are breaks of some kind take the chops; so does the last one
const BREAKY = /break|cut|scratch|bridge|drop|descarga|bateria|drums|darbuka|percussion/i;

export function addChops(tracks: Track[]): void {
  for (const t of tracks) {
    const p = PLAN[t.id];
    if (!p) continue;
    const fig = FIGURES[p.fig].join(' | ').split(' ').map((tok) => {
      const m = /^([ab])(\^-?\d+)?(>\d+)?(.*)$/.exec(tok);
      if (!m) return tok;
      const from = m[3] ?? ((m[1] === 'a' || p.a === p.b) && p.lead ? `>${p.lead}` : '');
      return (m[1] === 'a' ? p.a : p.b) + (m[2] ?? '') + from + m[4];
    }).join(' ');
    t.patterns.chops = { ch: 'vox', gain: 0.8, grid: fig };
    const last = t.song.length - 1;
    let hits = 0;
    t.song.forEach((s, i) => {
      if ((BREAKY.test(s.name) && s.name !== 'intro') || i === last) { s.play.push('chops'); hits++; }
    });
    // tunes without a break chop the second verse too
    if (hits < 2) t.song.find(s => /^B$/.test(s.name))?.play.push('chops');
    if (p.shouts) {
      t.patterns.shouts = { ch: 'vox', gain: 0.85, grid: SHOUTS(...p.shouts) };
      for (const s of t.song) if (/^[AB]2?$/.test(s.name) && !s.play.includes('chops')) s.play.push('shouts');
    }
  }
}
