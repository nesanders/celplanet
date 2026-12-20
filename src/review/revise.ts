// Proposed revisions of the Walkman tape, written in answer to three critics' reports
// (src/review/reports). Nothing here touches the game: the review page clones each original tune
// and applies these changes on top, so every change can be heard (and switched off) on its own.
//
// Each change says who asked for it: N = the Naganuma fan, T = the theorist, P = the pop-funk and
// hip-hop fan. Tape-wide changes run after a tune's own changes.
import type { PatternDef, Section, Track } from '../audio/sequencer';
import { FIGURES, PLAN } from '../audio/chops';
import { SIDES } from '../audio/tracks';

export type Critic = 'N' | 'T' | 'P';
export interface Change {
  id: string; text: string; by: Critic[]; apply: (r: Rev, env: Env) => void;
  /** a few words, for the per-tune list */ short?: string;
  /** which pass proposed it (1 = answering the critics, 2 = the second pass) */ round: 1 | 2;
  /** a wrong note or a clash fixed: kept even on a tune that otherwise stays as it was */ fix?: boolean;
}
export interface Env {
  /** length of one slice of a sliced loop, in 16ths at the song's tempo */ sliceSteps(sample: string, slices: number, srcBpm: number): number;
  /** a sample's length in seconds, when the bank is loaded */ dur?(sample: string): number | undefined;
}

// --- grid helpers (same notation as the tracker) -----------------------------------------------
const rest = (n: number) => Array(n * 16).fill('.').join(' ');
const bars = (...b: string[]) => b.join(' | ');
const hold = (c: string, steps = 16) => [c, ...Array(steps - 1).fill('-')].join(' ');
const line = (s: string) => `${s} ${rest(1).slice(2)}`;
const toks = (g: string) => g.replace(/\|/g, ' ').trim().split(/\s+/);
const join = (t: string[]) => { const out: string[] = []; for (let i = 0; i < t.length; i += 16) out.push(t.slice(i, i + 16).join(' ')); return out.join(' | '); };
const NOTE = /^([A-G][#b]?)(-?\d)$/;
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const PC: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };
/** shift every written note in a grid by n semitones (chords and accents kept; samples untouched) */
function shift(grid: string, n: number): string {
  const out = toks(grid).map((tok) => {
    const m = /^(.*?)([!?]?)$/.exec(tok)!;
    const parts = m[1].split('+');
    if (!parts.every((p) => NOTE.test(p))) return tok;
    return parts.map((p) => {
      const [, nm, oc] = NOTE.exec(p)!;
      const v = PC[nm] + (parseInt(oc, 10) + 1) * 12 + n;
      return NAMES[((v % 12) + 12) % 12] + (Math.floor(v / 12) - 1);
    }).join('+') + m[2];
  });
  return join(out);
}

/** A tune being revised. */
export class Rev {
  constructor(public t: Track) {}
  p(name: string): PatternDef {
    const d = this.t.patterns[name];
    if (!d) throw new Error(`${this.t.id}: no pattern ${name}`);
    return d;
  }
  /** create or overwrite a pattern */
  def(name: string, d: PatternDef) { this.t.patterns[name] = d; }
  set(name: string, d: Partial<PatternDef>) { Object.assign(this.p(name), d); }
  /** replace one bar (0-based) of a pattern's grid */
  bar(name: string, i: number, content: string) {
    const t = toks(this.p(name).grid), b = toks(content);
    if (b.length !== 16) throw new Error(`${this.t.id}.${name}: bar of ${b.length}`);
    while (t.length < (i + 1) * 16) t.push(...toks(this.p(name).grid));
    t.splice(i * 16, 16, ...b);
    this.p(name).grid = join(t);
  }
  sec(name: string): Section {
    const s = this.t.song.find((x) => x.name === name);
    if (!s) throw new Error(`${this.t.id}: no section ${name}`);
    return s;
  }
  play(names: string | string[], add: string[] = [], remove: string[] = []) {
    for (const n of Array.isArray(names) ? names : [names]) {
      const s = this.sec(n);
      s.play = s.play.filter((p) => !remove.includes(p));
      for (const a of add) { this.p(a); if (!s.play.includes(a)) s.play.push(a); }
    }
  }
  /** insert a section after another (keeps the loop point on the same section) */
  insert(after: string, s: Section) {
    const i = this.t.song.findIndex((x) => x.name === after);
    if (i < 0) throw new Error(`${this.t.id}: no section ${after}`);
    for (const p of s.play) this.p(p);
    this.t.song.splice(i + 1, 0, s);
    if (this.t.loopTo > i) this.t.loopTo++;
  }
  /** swap one chord voicing for another everywhere it's written */
  voicing(from: string, to: string) {
    for (const d of Object.values(this.t.patterns)) d.grid = d.grid.split(from).join(to);
  }
  octave(name: string, n: number) { this.p(name).grid = shift(this.p(name).grid, 12 * n); }
}

const c = (id: string, by: string, text: string, apply: (r: Rev, env: Env) => void): Change => ({ id, text, by: by.split('') as Critic[], apply, round: 1 });
/** a second-pass change */
const c2 = (id: string, by: string, text: string, apply: (r: Rev, env: Env) => void): Change => ({ id, text, by: by.split('').filter(Boolean) as Critic[], apply, round: 2 });
/** mark a change as a fix (it stays even where a tune is otherwise kept as it was) */
const fix = (ch: Change): Change => ({ ...ch, fix: true });

// --- tape-wide changes -------------------------------------------------------------------------
/** tunes in a major key (chop figures climb a major scale here, a natural minor one everywhere else) */
const MAJOR = new Set(['latebus', 'harbour', 'sundown']);
/** the key changes kept: the ones that land before the loop, or lift a tune that never moves */
const KEEP_KEY_CHANGE = new Set(['globe', 'ubahn', 'turnstile', 'lasttrain']);
// (the organ keeps its own decay: a held organ chord with no decay turns into a test tone)
const SUSTAINED: Record<string, string> = { lead: 'leadS', sub: 'subS', talk: 'talkS' };

// Fifteen two-bar chop figures (the original five plus ten new ones), each used by two tunes on
// different sides. `%n` is the n-th step of the tune's own scale.
const FIGS: string[][] = [
  ...FIGURES.slice(0, 1),
  ['a@2 . a^%1@2 . a^%2@2 . a^%3@2 . a^%4@2 . a^%5@2 . a^12@4 . . .', 'b . . . . . . . a~8 . . . a^-5@2 . a^-5@2 .'],
  ...FIGURES.slice(2, 4),
  ['a@3 . . a@3 . . a@2 . a^-3@2 . a^-5@2 . a^-7@2 . . .', 'b@4 . . . b^%2@4 . . . a~3 . a~3 . a@1 a@1 a^12@2 .'],
  ['a@1 . . a@1 . . a@1 . a@2 . a^%2@2 . a^%4@2 . . .', 'b . . . . . . . . . a@1 a@1 a^7@2 . a^12@2 .'],
  ['b@4 . . . . . a@2 . a@2 . a@2 a@2 a~4 . . .', 'b>20@3 . . b>20@3 . . b@2 . a^%4@2 . a^%2@2 . a@2 . . .'],
  ['a@2 . . . a@2 . . . b . . . . . . .', 'a@2 . a@2 . a^5@2 . a^5@2 . b . . . a~3 . a~3 .'],
  ['a^12@2 . a^%5@2 . a^%4@2 . a^%3@2 . a^%2@2 . a@2 . a^-5@4 . . .', 'b . . . . . . . a@1 . a@1 . a@1 a@1 a@1 a@1'],
  ['. . a@2 . . a@2 . . a@2 . . a@2 . . a~4 .', 'b . . . . . . . . . a@2 . . a^7@2 . .'],
  ['a . . . a~2 . . . a~3 . . . a~4 . . .', 'b . . . . . . . a~6 . . . a~8 . . .'],
  ['. a@1 . a@1 . a@2 . . . a^%2@1 . a^%2@1 . a^%4@2 . .', 'b . . . . . . . . . . . . a^12@1 a^12@1 .'],
  ['a@2 . b@2 . a@2 . b@2 . a^5@2 . b^5@2 . a^7@2 . b^7@2 .', 'a . . . . . . . b . . . . . . .'],
  ['a@8 . . . . . . . a^%2@4 . . . a^%4@4 . . .', 'b . . . . . . . a@1 a@1 a@1 a@1 a@1 a@1 a@1 a@1'],
  ['a@2 . . a@2 . . a@2 . . a@2 . . a@2 . a@2 .', 'b . . . . . a^-2@2 . a^-2@2 . b . . . . .'],
];
const FIG_OF: Record<string, number> = {
  globe: 0, skyline: 1, carnival: 2, tidepool: 3, latebus: 4, riot: 5, souk: 6, ubahn: 7, okada: 8, harbour: 9,
  shakeit: 10, handsup: 11, godown: 12, volar: 13, thisway: 14, getdown: 0, feelbass: 1, dancefloor: 2, rightnow: 3, sundown: 4,
  sneaker: 5, rooftop: 6, patrol: 7, jungle: 8, toll: 9, turnstile: 10, blockparty: 11, talkbox: 12, crossfader: 13, lasttrain: 14,
};

// which shouts are shared, and who used each first (tape order); and each tune's own voices
const SHARED_SHOUTS = new Map<string, string>();
const OWN_VOICES = new Map<string, string[]>();
{
  const users = new Map<string, string[]>();
  for (const s of SIDES) for (const t of s.tracks) for (const d of Object.values(t.patterns)) {
    if (d.ch !== 'vox') continue;
    for (const tok of d.grid.split(/\s+/)) {
      const m = /^([a-zA-Z][a-zA-Z0-9]*)/.exec(tok);
      if (!m || /^scat\d$/.test(m[1]) || NOTE.test(m[1])) continue;
      const u = users.get(m[1]) ?? [];
      if (!u.includes(t.id)) u.push(t.id);
      users.set(m[1], u);
    }
  }
  for (const [n, u] of users) if (u.length >= 3) SHARED_SHOUTS.set(n, u[0]);
  for (const s of SIDES) for (const t of s.tracks) {
    const mine = [...users].filter(([, u]) => u.length === 1 && u[0] === t.id).map(([n]) => n);
    const p = PLAN[t.id];
    OWN_VOICES.set(t.id, [...new Set([...mine, ...(p ? [p.a, p.b] : [])])]);
  }
}
/** Side C: kick, snare and hat tuning (semitones) and the scat singer's register, per tune */
const SIDE_C_KITS: Record<string, [number, number, number, number]> = {
  rooftop: [-3, 2, 2, 3], patrol: [2, -3, -2, -4], jungle: [-5, -1, 4, 5], toll: [-1, 4, -3, -2],
};

export const TAPE_WIDE: Change[] = [
  fix(c('tape-wah', 'T', 'The funk wah sample plays a power chord instead of a minor triad, which removes the major-against-minor clashes in seven tunes.', (r) => {
    for (const d of Object.values(r.t.patterns)) if (d.sample === 'wah') d.sample = 'wahP';
  })),
  c('tape-sustain', 'T', 'Held notes on the lead, sub and talk box now last as long as they are written, using sustained versions of those sounds. This only applies to parts that hold a note for half a bar or more; short notes keep their punchy one-shot. It turns the vocoder chords into a real pad. (Round 2: the organ is left out and keeps its own decay.)', (r) => {
    // only parts that really hold a note for half a bar or more: short notes keep their punchy one-shot
    const longest = (g: string) => { let run = 0, best = 0; for (const x of toks(g)) { if (x === '-') best = Math.max(best, ++run + 1); else run = 0; } return best; };
    for (const d of Object.values(r.t.patterns)) if (d.legato && d.sample && SUSTAINED[d.sample] && longest(d.grid) >= 8) d.sample = SUSTAINED[d.sample];
  }),
  c('tape-lead', 'P', 'The lead channel is mixed 1.2 times louder so melodies sit above the drums and keys. (Round 2: down from 1.4, which pushed the square-wave lead too far forward.)', (r) => {
    for (const d of Object.values(r.t.patterns)) if (d.ch === 'lead') d.gain = Math.min(1.5, (d.gain ?? 1) * 1.2);
  }),
  c('tape-gate', 'N', 'Eighth-note loop slices play their full length instead of being cut to a 16th, so the straight guitar and wah loops groove again. Deliberately chopped bars keep their gaps.', (r, env) => {
    for (const d of Object.values(r.t.patterns)) {
      if (!d.slices || !d.srcBpm || !d.sample) continue;
      if (env.sliceSteps(d.sample, d.slices, d.srcBpm) < 1.8) continue;
      const t = toks(d.grid);
      for (let b = 0; b + 16 <= t.length; b += 16) {
        const bar = t.slice(b, b + 16);
        if (bar.every((x, i) => (i % 2 === 0 ? /^\d+$/.test(x) : x === '.'))) for (let i = 1; i < 16; i += 2) t[b + i] = '-';
      }
      d.grid = join(t);
    }
  }),
  c('tape-chops', 'NTP', 'Fifteen chop figures instead of five, so each figure is shared by just two tunes on different sides. Scale-step figures follow each tune\'s key (minor or major). Chops play on a nearly dry channel so 32nd-note gates stay crisp.', (r) => {
    const p = PLAN[r.t.id], chops = r.t.patterns.chops;
    if (!p || !chops) return;
    const scale = MAJOR.has(r.t.id) ? [0, 2, 4, 5, 7, 9, 11, 12] : [0, 2, 3, 5, 7, 8, 10, 12];
    chops.grid = FIGS[FIG_OF[r.t.id] ?? p.fig].join(' | ').split(' ').map((tok) => {
      const m = /^([ab])(\^(-?\d+|%\d))?(>\d+)?(.*)$/.exec(tok);
      if (!m) return tok;
      const sh = m[3] === undefined ? '' : `^${m[3].startsWith('%') ? scale[parseInt(m[3].slice(1), 10)] : m[3]}`;
      const from = m[4] ?? ((m[1] === 'a' || p.a === p.b) && p.lead ? `>${p.lead}` : '');
      return (m[1] === 'a' ? p.a : p.b) + sh + from + m[5];
    }).join(' ');
    chops.ch = 'chop';
  }),
  c('tape-keys', 'NT', 'Key changes are cut from 16 tunes to 4 (Globe Trottin\', U-Bahn Union, Turnstile Hop, Last Train Loco). In the others the last section returns to the home key, so the loop back to A no longer drops a step.', (r) => {
    if (KEEP_KEY_CHANGE.has(r.t.id)) return;
    for (const s of r.t.song) delete s.transpose;
  }),
  // ----- round 2 -----
  c2('tape-breaks', 'T', 'Percussion breaks keep the band: a bateria, taiko, darbuka, percussion or descarga section brings the tune\'s bass and chords along instead of dropping to a drum solo with a stray flute on top. A lead heard only in that section gives way to the tune\'s own lead.', (r) => {
    const solo = /bateria|drums|darbuka|percussion|descarga/i;
    const A = r.t.song.find((q) => q.name === 'A'), B = r.t.song.find((q) => q.name === 'B');
    if (!A) return;
    const chOf = (p: string) => r.t.patterns[p]?.ch;
    const chordy = (p: string) => /^(keys|pad|guitar)$/.test(chOf(p) ?? '');
    r.t.song.forEach((q, i) => {
      if (i === 0 || !solo.test(q.name)) return;
      if (!q.play.some((p) => chOf(p) === 'bass')) { const b = A.play.find((p) => chOf(p) === 'bass'); if (b) q.play.push(b); }
      if (!q.play.some(chordy)) { const k = A.play.find(chordy); if (k) q.play.push(k); }
      for (const p of [...q.play]) {
        if (chOf(p) !== 'lead') continue;
        const elsewhere = r.t.song.some((o) => o !== q && o.play.includes(p));
        const main = B?.play.find((x) => chOf(x) === 'lead');
        if (!elsewhere && main) q.play = q.play.map((x) => (x === p ? main : x));
      }
    });
  }),
  c2('tape-tempo', 'NP', 'Tunes under 100 BPM speed up by about 7% (Late Bus Home 88 to 94, About to Go Down 94 to 101, Concrete Jungle Jive 96 to 103), so nothing on the tape drags.', (r) => {
    if (r.t.bpm < 100) r.t.bpm = Math.round(r.t.bpm * 1.07);
  }),
  c2('tape-own', 'N', 'Each tune shouts its own words. A shout heard on three or more tunes (heyF, heyF2, whoo, alright, woohoo, heyYo, letsgo…) stays only on the first tune to use it. Later tunes swap it for one of their own voices, so nothing sounds borrowed from another track.', (r, env) => {
    const own = OWN_VOICES.get(r.t.id) ?? [];
    const short = own.filter((x) => (env.dur?.(x) ?? 1) <= 1.6);
    if (!short.length) return;
    let k = 0;
    for (const d of Object.values(r.t.patterns)) {
      if (d.ch !== 'vox' && d.ch !== 'chop') continue;
      d.grid = d.grid.split(' ').map((tok) => {
        const m = /^([a-zA-Z][a-zA-Z0-9]*)(.*)$/.exec(tok);
        if (!m || !SHARED_SHOUTS.has(m[1]) || SHARED_SHOUTS.get(m[1]) === r.t.id) return tok;
        const to = short[k++ % short.length];
        // no stutter on a borrowed word's stand-in, and no longer than the word it stands in for
        let mods = m[2].replace(/~\d+/, '');
        const was = env.dur?.(m[1]), now = env.dur?.(to);
        if (was && now && now > was + 0.15 && !/@\d/.test(mods)) {
          const n32 = Math.max(2, Math.round(was / (7.5 / r.t.bpm)));
          mods = mods.replace(/([!?]?)$/, `@${n32}$1`);
        }
        return to + mods;
      }).join(' ');
    }
  }),
  c2('tape-kits', 'NP', 'Side C\'s five tunes no longer share one drum sound: after Sneaker Scramble, each tune tunes the kick, snare and hats its own way, and its scat singer sits in its own register.', (r) => {
    const k = SIDE_C_KITS[r.t.id];
    if (!k) return;
    const by: Record<string, number> = { bbKick: k[0], bbSnare: k[1], rimS: k[1], hatC: k[2], hatO: k[2] };
    for (const d of Object.values(r.t.patterns)) {
      const sh = d.sample ? by[d.sample] : undefined;
      if (sh !== undefined && !d.slices) {
        const smp = d.sample!;
        d.grid = d.grid.split(' ').map((t) => (t === 'X' ? `${smp}^${sh}!` : t === 'x' ? `${smp}^${sh}` : t === 'o' ? `${smp}^${sh}?` : t === 'r' ? `${smp}^${sh}~2` : t)).join(' ');
      }
      if (d.ch === 'vox') d.grid = d.grid.split(' ').map((t) => {
        const m = /^(scat\d)(\^(-?\d+))?(.*)$/.exec(t);
        return m ? `${m[1]}^${(m[3] ? parseInt(m[3], 10) : 0) + k[3]}${m[4]}` : t;
      }).join(' ');
    }
  }),
  c2('tape-length', 'P', 'A tune that loops in under a minute plays another verse and chorus first (Side C and Side D ran 45 to 64 seconds, against about 80 on Side A).', (r) => {
    const t = r.t, secs = () => t.song.slice(t.loopTo).reduce((a, q) => a + q.bars, 0) * 240 / t.bpm;
    const A = t.song.find((q) => q.name === 'A'), B = t.song.find((q) => q.name === 'B');
    if (!A) return;
    // alternate verse and chorus, starting with whichever didn't end the tune
    const first = t.song[t.song.length - 1].name.startsWith('A') && B ? 1 : 0;
    let n = 0;
    while (secs() < 60 && n < 4) {
      const tpl = (n + first) % 2 === 0 ? A : (B ?? A);
      const base = tpl.name;
      let name = `${base}2`;
      while (t.song.some((q) => q.name === name)) name = `${base}${parseInt(name.slice(base.length), 10) + 1}`;
      // (in a tune that keeps its key change, the new sections stay in the new key)
      const tr = t.song[t.song.length - 1].transpose;
      t.song.push({ name, bars: tpl.bars, play: [...tpl.play], ...(tr ? { transpose: tr } : {}) });
      n++;
    }
  }),
  c2('tape-calm', 'TP', 'Fewer stutters. On Side A the game\'s chopped-vocal layer plays at most once per loop, in a break that has no vocal part of its own, instead of in every break and again on top of the last chorus. Sides B, C and D drop the layer altogether and let their shouts play whole. Round 1\'s fifteen-figure chop rewrite is withdrawn, and so are the vocal stutters it added to single tunes.', (r) => {
    if (!r.t.patterns.chops) return;
    if (!SIDES[0].tracks.some((x) => x.id === r.t.id)) {
      for (const q of r.t.song) q.play = q.play.filter((p) => p !== 'chops');
      return;
    }
    const BREAKY = /break|cut|scratch|bridge|drop|descarga|bateria|drums|darbuka|percussion|mambo|roda/i;
    const otherVox = (q: Section) => q.play.some((p) => p !== 'chops' && p !== 'shouts' && r.t.patterns[p]?.ch === 'vox');
    const keep = r.t.song.find((q, i) => i > 0 && q.play.includes('chops') && BREAKY.test(q.name) && !otherVox(q));
    for (const q of r.t.song) if (q !== keep) q.play = q.play.filter((p) => p !== 'chops');
  }),
];

const SHORT: Record<string, string> = {
  'tape-wah': 'The wah plays power chords, not minor triads', 'tape-sustain': 'Long held notes sustain as written',
  'tape-lead': 'The lead channel is 1.2× louder', 'tape-gate': 'Loop slices play their full eighth note',
  'tape-chops': 'Its own chop figure, in key, on a dry channel', 'tape-keys': 'The key change is removed',
  'tape-breaks': 'The break keeps the bass and chords', 'tape-tempo': 'A little faster (it was under 100 BPM)',
  'tape-own': 'Its own shouts instead of borrowed ones', 'tape-kits': 'Its own drum tuning and scat register',
  'tape-length': 'Another verse and chorus before it loops', 'tape-calm': 'Fewer chopped vocals (none after Side A)',
};
for (const ch of TAPE_WIDE) ch.short = SHORT[ch.id];

// --- per-tune changes --------------------------------------------------------------------------
export const PER_TRACK: Record<string, Change[]> = {
  // ===== SIDE A =====
  globe: [
    fix(c('globe-1', 'T', 'A2 gets its own lead: leadB bar 2\'s D5 becomes C#5, so it no longer forms a minor 9th over A13\'s C#4.', (r) => {
      r.def('leadA2', { ...r.p('leadB') });
      r.bar('leadA2', 1, 'A4 - . B4 - . C#5 - - . F#5 . E5 - C#5 .');
      r.play('A2', ['leadA2'], ['leadB']);
    })),
    c('globe-2', 'P', 'The hook is teased in the intro: bar 1 of leadB plays over the Cmaj7 bar at half level.', (r) => {
      r.def('tease', { ch: 'lead', sample: 'lead', legato: true, gain: 0.5, grid: bars(rest(1), rest(1), 'B4 - . D5 - . E5 - - . D5 . B4 - . .', rest(1)) });
      r.play('intro', ['tease']);
    }),
    c('globe-3', 'N', 'voxA bar 2 becomes a call and response: heyF, chopped heyF, "let\'s go", a heyF stutter, then "yeah" up a fourth.', (r) => {
      r.bar('voxA', 1, 'heyF . heyF@2 heyF@2 . . letsgo! . . . heyF~4 . . . yeah^5 .');
    }),
    c('globe-4', 'N', 'In brkA bar 1, slices 6 and 7 become 4 and 4~2, and the bar ends on a 15~4 stutter.', (r) => {
      r.bar('brkA', 0, '0 1 2 3 4 5 4 4~2 8 9 10 11 12 13 14 15~4');
    }),
  ],
  skyline: [
    c('skyline-1', 'T', 'A7#9 is revoiced G3+C#4+F4+C5, so the #9 sits above the third instead of a semitone below it.', (r) => r.voicing('G3+C4+C#4+F4', 'G3+C#4+F4+C5')),
    c('skyline-2', 'TP', 'The 16th-note arp leaves B and B2, where it was masking the brass hook. The doubled sub also leaves B and B2.', (r) => r.play(['B', 'B2'], [], ['arp', 'sub'])),
    c('skyline-3', 'N', 'The wah is rewritten with rests and octave jumps instead of sixteen D3s a bar, ending on A and E over the A7.', (r) => {
      r.set('wah', { grid: bars(
        'D3 . D4? D3 . . F3 . . D3 . D4? . C3 . .', 'Bb2 . Bb3? Bb2 . . D3 . . Bb2 . Bb3? . A2 . .',
        'G2 . G3? G2 . . Bb2 . . G2 . G3? . F2 . .', 'A2 . A3? A2 . . E3 . . A2 . A3? . E3 . .') });
    }),
    c('skyline-4', 'N', 'The intro is cut to 2 bars.', (r) => { r.sec('intro').bars = 2; }),
    c('skyline-5', 'N', 'A2 and B2 get a quiet funk break underneath, so the second half builds. (Round 2: it plays straight, with no stutters.)', (r) => {
      r.def('brk', { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.45, grid: bars('0 1 2 3 4 5 6 7 0 1 2 3 12 13 14 15', '0 1 2 3 4 5 6 7 8 9 4 5 12 13 14 15') });
      r.play(['A2', 'B2'], ['brk']);
    }),
    c2('skyline-6', 'T', 'The break drops the lone wah (sixteen D3s over a pad, with a stutter at the end of every bar). The slap bass and the stabs carry the break instead, so it stays in the tune\'s own sound.', (r) => {
      r.play('break', ['bass', 'stab'], ['wah']);
    }),
  ],
  carnival: [
    c('carnival-1', 'T', 'pad bar 2 changes from E4 to Eb4 over F7.', (r) => r.set('pad', { grid: bars(hold('D4'), hold('Eb4'), hold('D4'), hold('F#4')) })),
    c('carnival-2', 'T', 'B gets its own lead, with Eb5 over F7 and D5 over Gm9. The old lead stays in A2, where it fits.', (r) => {
      r.def('leadB', { ch: 'lead', sample: 'lead', legato: true, gain: 0.8, grid: bars(
        'G5 - . F5 . D5 - . . . Bb4 . C5 - D5 .', 'Eb5 - - . D5 . C5 - . . . . . . . .',
        'D5 - . C5 . Bb4 - . G4 - . Bb4 . D5 - .', 'D5 - - - - - . . . . A4 . C5 . D5 .') });
      r.play(['B', 'B2'], ['leadB'], ['lead']);
    }),
    c('carnival-3', 'P', 'The snare is thinned to two hits a bar, and the clap now plays in A and A2, giving a clear backbeat.', (r) => {
      r.set('snare', { grid: '. . x . . . . . . . x . . . . .' });
      r.play(['A', 'A2'], ['clap']);
    }),
    c('carnival-4', 'P', 'The tamborim leaves B so the lead and the brass aren\'t fighting the percussion.', (r) => r.play(['B', 'B2'], [], ['tam'])),
    c('carnival-5', 'N', 'The bateria break gets a stuttered "hey hey" figure stepping up a fourth and a fifth.', (r) => {
      r.def('batVox', { ch: 'vox', grid: bars('heyHey~4 . . . heyHey^5@2 heyHey^7@2 . . . . . . . . . .', rest(1), 'heyHey~4 . . . heyHey^5@2 heyHey^7@2 . . heyHey@2 heyHey@2 . . . . . .', rest(1)) });
      r.play('bateria', ['batVox']);
    }),
  ],
  tidepool: [
    c('tidepool-1', 'T', 'Bar 4 is now E major throughout: the EM7 comp is D4+G#4+B4 and koto bar 4 plays G#4.', (r) => {
      r.voicing('D4+G4+B4', 'D4+G#4+B4');
      r.bar('koto', 3, 'E4 . G#4 . B4 . E5 . D5 . B4 . G#4 . B4 .');
    }),
    c('tidepool-2', 'P', 'The taiko hit on step 11 moves to step 10, onto the kick, which removes the flam.', (r) => r.bar('taiko', 0, 'X . . . . . . . X . x . . . . .')),
    c('tidepool-3', 'N', 'brk bar 1 is chopped instead of playing slices 0–15 in order.', (r) => r.bar('brk', 0, '0 1 0 1 4 5 4~2 . 8 9 8 9 12 13 14~2 15')),
    c('tidepool-4', 'P', 'The shakuhachi enters in bars 5–8 of A at half level, so the verse has a topline.', (r) => {
      const s = toks(r.p('shaku').grid);
      r.def('shakuA', { ch: 'lead', sample: 'shaku', legato: true, gain: 0.5, grid: join([...toks(rest(4)), ...s]) });
      r.play('A', ['shakuA']);
    }),
    c('tidepool-5', 'N', 'vox bar 4 adds "hai" stabs: two gated chops, then one up a fourth.', (r) => r.bar('vox', 3, '. . . . . . . . sugoi . . . . hai@1 hai@1 hai^5@2')),
  ],
  latebus: [
    c('latebus-1', 'TP', 'The lead is rewritten with answering phrases in bars 2 and 4, raised (0.7 before the tape-wide lead boost, so about 1.0), doubled softly on koto, and brought into A.', (r) => {
      r.set('lead', { gain: 0.7, grid: bars(
        '. . . . D5 - - . C5 . Bb4 - - - . .', 'F5 - - . D5 . . . A4 - Bb4 . D5 - C5 .',
        '. . . . Eb5 - - . D5 . C5 - - - . .', 'G5 - - . F5 . Eb5 . A4 - C5 . F5 - Eb5 .') });
      r.def('leadKoto', { ch: 'keys', sample: 'koto', gain: 0.28, pan: -0.3, grid: r.p('lead').grid });
      r.play(['A', 'B', 'B2'], ['lead', 'leadKoto']);
    }),
    c('latebus-2', 'T', 'F13 is spelled A3+D4+Eb4, so the voicing reads cleanly.', (r) => r.voicing('A3+Eb4+D4', 'A3+D4+Eb4')),
    c('latebus-3', 'NP', 'The break is filled in: bar 1 plays the break straight, and bar 2 adds ghost slices. C now has the break too, so the 4-bar section no longer sags.', (r) => {
      r.set('brk', { gain: 0.45, grid: bars('0 1 2 . 4 . 6 7 8 . 10 . 12 13 14 .', '0 . 2 . 4 . 6 . 8 . 10 11 12 . 14 15') });
      r.play('C', ['brk']);
    }),
  ],
  riot: [
    c('riot-1', 'T', 'The pad follows the chords (G4, Ab4, Ab4, G4), which removes the minor 9th under the Fm/C brass.', (r) => r.set('pad', { grid: bars(hold('G4'), hold('Ab4'), hold('Ab4'), hold('G4')) })),
    c('riot-2', 'T', 'The sub is struck again every bar instead of holding for two.', (r) => r.set('sub', { gain: 0.42, grid: bars(hold('C2'), hold('C2'), hold('Ab1'), hold('G1')) })),
    c('riot-3', 'N', 'brk bar 2 plays the odd slices as well, so the ghost notes are back.', (r) => r.bar('brk', 1, '0 1 2 3 4 5 6 7 8 9 10 11 8~2 . 8~4 .')),
    c('riot-4', 'P', 'In A, the brass plays the first two bars of the lead as a call (bars 1–2 and 5–6), so the verse isn\'t just orchestra hits.', (r) => {
      const l = toks(r.p('lead').grid).slice(0, 32);
      r.def('call', { ch: 'brass', sample: 'brass', legato: true, gain: 0.6, grid: join([...l, ...toks(rest(2)), ...l, ...toks(rest(2))]) });
      r.play('A', ['call']);
    }),
    c('riot-5', 'N', 'The vocals now play in B as well.', (r) => r.play('B', ['vox'])),
    c('riot-6', 'P', 'The scratch section gets the slap bass back, so it keeps its bounce.', (r) => r.play('scratch', ['bass'])),
    c2('riot-7', 'P', 'The intro is cut from 4 bars of half-speed break to 2, with the kick and snare in from its second bar, so the tune is up to speed in under 2 seconds. The drop\'s run of eight stuttered "hey"s becomes four plain ones.', (r) => {
      r.sec('intro').bars = 2;
      r.def('kickIn', { ch: 'drums', sample: 'kick', gain: 0.8, grid: bars(rest(1), 'X . . . . . . . X . X . . . . .') });
      r.def('snareIn', { ch: 'drums', sample: 'snareReal', gain: 0.6, grid: bars(rest(1), '. . . . X . . . . . . . X . X X') });
      r.def('riserIn', { ch: 'fx', gain: 0.8, grid: bars(line('riser'), rest(1)) });
      r.play('intro', ['kickIn', 'snareIn', 'riserIn'], ['riser']);
      r.bar('voxDrop', 2, 'heyF . . . heyF . . . heyF2 . . . heyF2 . . .');
    }),
  ],
  souk: [
    c('souk-1', 'N', 'The tempo rises from 104 to 112 BPM.', (r) => { r.t.bpm = 112; }),
    c('souk-2', 'TP', 'The kick no longer doubles the doum: it plays only the 7 and 10 pushes. The bass hits move from steps 6 and 11 to 7 and 10, onto the kick.', (r) => {
      r.set('kick', { grid: bars('. . . . . . . x . . X . . . . .', '. . . . . . . . . . X . . x . .') });
      r.set('bass', { grid: bars(
        'D2 - . D2 . . . A1 D2 - C2 . . Bb1 . A1', 'Eb2 - . Eb2 . . . Bb1 Eb2 - D2 . . C2 . Bb1',
        'G1 - . G1 . . . D2 G1 - Bb1 . . A1 . G1', 'C2 - . C2 . . . G1 D2 - - . A1 . D2 .') });
    }),
    c('souk-3', 'T', 'pad bar 4 holds G4 for half the bar, then F#4, so it no longer sustains F# under the C minor stab.', (r) => r.bar('pad', 3, 'G4 - - - - - - - F#4 - - - - - - -')),
    c('souk-4', 'N', 'The break is mixed up to 0.7. (Round 2: the chant chop that came with it is withdrawn.)', (r) => {
      r.set('brk', { gain: 0.7 });
    }),
    c('souk-5', 'P', 'The first two bars of the ney hook come back in A2.', (r) => {
      const n = toks(r.p('ney').grid).slice(0, 32);
      r.def('neyA2', { ch: 'lead', sample: 'ney', legato: true, gain: 0.8, grid: join([...n, ...toks(rest(2))]) });
      r.play('A2', ['neyA2']);
    }),
  ],
  ubahn: [
    c('ubahn-1', 'T', 'The arp moves down an octave so it stops masking the hook, and it leaves A2 so the chorus feels bigger.', (r) => {
      r.octave('arp', -1);
      r.play('A2', [], ['arp']);
    }),
    c('ubahn-2', 'N', 'Swing goes from 0 to 0.08, and a third of the "acid" notes become ghosts, so the line pumps.', (r) => {
      r.t.swing = 0.08;
      r.set('acid', { grid: join(toks(r.p('acid').grid).map((x, i) => (i % 4 === 1 && x !== '.' && !/[!?]$/.test(x) ? `${x}?` : x))) });
    }),
    c('ubahn-3', 'N', 'The "one two three four" count-in is chopped into syllables.', (r) => r.bar('vox', 0, 'count1234@2 . count1234>25@2 . count1234>50@2 . . . . . . . . . . .')),
  ],
  okada: [
    c('okada-1', 'T', 'Both guitars become 4-bar parts, so bar 4 plays Db and F over the Db chord instead of D naturals.', (r) => {
      const a = toks(r.p('gtrA').grid), b = toks(r.p('gtrB').grid);
      r.set('gtrA', { grid: join([...a, ...a.slice(0, 16), ...toks('. Db3 . Db3 . . F3 . . Ab2 . Ab2 . . F3 .')]) });
      r.set('gtrB', { grid: join([...b, ...b.slice(0, 16), ...toks('Db5 . . F5 . Ab5 . . C5 . . F5 . Ab5 . F5')]) });
    }),
    c('okada-2', 'P', 'In bars 1 and 3 the bass hit on step 10 moves to step 11, onto the kick. Kick bar 2\'s hit moves from 14 to 15.', (r) => {
      r.bar('bass', 0, 'F1! . . F1 . Ab1 . Bb1 . . . C2 Eb2 . C2 .');
      r.bar('bass', 2, 'F1! . . F1 . Ab1 . Bb1 . . . C2 Eb2 . F2 .');
      r.bar('kick', 1, 'X . . . . . x . X . . . . . . X');
    }),
    c('okada-3', 'P', 'In B, the lead answers the horns in bars 2 and 4.', (r) => {
      r.def('leadB', { ch: 'lead', sample: 'lead', legato: true, gain: 0.55, grid: bars(rest(1), 'D5 - - . F5 . G5 - Ab5 - . . G5 . F5 .', rest(1), '. . . . Ab5 - G5 - . . . . . . . .') });
      r.play('B', ['leadB']);
    }),
    c('okada-4', 'N', 'The percussion break keeps the bass, so the energy doesn\'t drop.', (r) => r.play('percussion', ['bass'])),
  ],
  harbour: [
    c('harbour-1', 'P', 'The brass pans right (0.3) to get off the hook, and its stabs come into A2 so the second verse grows.', (r) => {
      r.set('brass', { pan: 0.3 });
      r.play('A2', ['brass']);
    }),
    c('harbour-2', 'T', 'The hook is 8 bars long and varies its last bar the second time round (rising F-G-A-Bb over Gm7 to C7).', (r) => {
      const h = toks(r.p('hook').grid);
      r.set('hook', { grid: join([...h, ...h.slice(0, 48), ...toks('F5 - - - G5 - A5 - Bb5 - - - A5 - G5 -')]) });
    }),
    c('harbour-3', 'N', 'The bridge ends on a stop-time bar of "ooh baby" stutters.', (r) => {
      r.def('bridgeVox', { ch: 'vox', grid: bars(rest(1), rest(1), rest(1), 'oohBaby@2 . oohBaby@2 . oohBaby~4 . . . oohBaby . . . . . . .') });
      r.play('bridge', ['bridgeVox']);
    }),
  ],
  // ===== SIDE B =====
  shakeit: [
    c('shakeit-1', 'T', 'The organ leaves B2, where its Em7/A7 voicing clashed with G–A–C–B7. A2 gets its own talk box with C#5 for C5 in bar 3.', (r) => {
      r.play('B2', [], ['organ']);
      r.def('talkA2', { ...r.p('talk') });
      r.bar('talkA2', 2, 'G4 - . B4 - . C#5 - - - . B4 . G4 - .');
      r.play('A2', ['talkA2'], ['talk']);
    }),
    c('shakeit-2', 'N', 'vox bar 2 chops "shake it" and answers it with "drop to the floor" down a minor third.', (r) => r.bar('vox', 1, 'shakeIt@2 . shakeIt@2 . shakeIt~4 . . . dropFloor^-3 . . . . . . .')),
    c('shakeit-3', 'N', 'The clav riff is 4 bars long, with a new fourth bar.', (r) => {
      const t = toks(r.p('clav').grid);
      r.set('clav', { grid: join([...t, ...t.slice(0, 16), ...toks('A4! . A4? C#5 . E5 G5? . A5 . G5 . E5 C#5? . B4')]) });
    }),
    c('shakeit-4', 'P', 'In A, horn hits answer "shake it" and "drop to the floor", and kick bar 1 is simplified to the one, the 7 and the 11.', (r) => {
      r.def('hornsA', { ch: 'brass', sample: 'brass', legato: true, gain: 0.8, grid: bars('. . . . . . . . B4+D5+G5! . . . . . . .', rest(1), '. . . . . . . . B4+D5+G5! . . . B4+D5+G5? . . .', rest(1)) });
      r.play(['A', 'A2'], ['hornsA']);
      r.bar('kick', 0, 'X . . . . . X . . . X . . . . .');
    }),
  ],
  handsup: [
    c('handsup-1', 'T', 'The guitar roots change in bars 2 and 4 (F#3 to D3, D3 to E3), so every bar\'s chord now fits.', (r) => {
      const s = (x: string) => `${x}? . ${x} ${x}? . ${x}? ${x} . ${x}? . ${x} ${x}? . ${x}? ${x} .`;
      r.set('gtr', { grid: bars(s('E3'), s('D3'), s('C3'), s('E3')) });
    }),
    c('handsup-2', 'TP', 'The strings drop an octave, out of the stab and lead register. In B they hold chords instead of a second melody.', (r) => {
      r.octave('strings', -1);
      r.def('stringsB', { ch: 'pad', sample: 'pad', legato: true, gain: 0.5, grid: bars(hold('C4+E4+A4'), hold('C4+E4+F#4'), hold('C4+E4+A4'), hold('D4+G#4+B4')) });
      r.play(['B', 'B2'], ['stringsB'], ['strings']);
    }),
    c('handsup-3', 'N', 'The fill bar adds "hands up" stutters, the second up a fourth.', (r) => {
      r.def('voxFill', { ch: 'vox', grid: join([...toks(rest(7)), ...toks('. . . . . . . . handsUp~4 . . . handsUp^5~4 . . .')]) });
      r.play(['A', 'B', 'A2', 'B2'], ['voxFill']);
    }),
  ],
  godown: [
    c('godown-1', 'P', 'The Moog hits on steps 6 and 11 move to 7 and 10, locking with the kick.', (r) => r.set('moog', { grid: bars(
      'G1! - - . . . . G1 Bb1 - C2 - . . D2 .', 'C2! - - . . . . C2 Eb2 - D2 - . . Bb1 .',
      'Eb2! - - . . . . Eb2 D2 - C2 - . . Bb1 .', 'D2! - - . . . . D2 F#1 - A1 - . . C2 .') })),
    c('godown-2', 'T', 'The guitar becomes a 4-bar part, with A3 over D7b9 in bar 4.', (r) => {
      const g = '. . . . G3 . . G3? . . . . G3 . . .';
      r.set('gtr', { grid: bars(g, '. . . . C3 . . C3? . . . . C3 . . .', '. . . . Eb3 . . Eb3? . . . . Eb3 . . .', '. . . . A3 . . A3? . . . . A3 . . .') });
    }),
    c('godown-3', 'TP', 'The whine lead drops an octave out of the shrill register. With the sustained lead its long notes now sing, and it is louder (tape-wide).', (r) => r.octave('whine', -1)),
    c('godown-4', 'N', 'brk bar 2 ends on a chop (12~2, 14~4).', (r) => r.bar('brk', 1, '0 1 2 3 4 5 6 7 8 9 10 11 12~2 . 14~4 .')),
  ],
  volar: [
    c('volar-1', 'TP', 'The montuno and tumbao are 4-bar parts at one chord per bar (Am, G, C, E), matching the organ, horns and flute. Each bar\'s step-11 push lands on the next root.', (r) => {
      const m = (a: string, b: string) => `${a} . ${b} ${a} . ${b} ${a} . ${a} . ${b} ${a} . ${b} ${a} .`;
      r.set('montuno', { grid: bars(m('A4+C5', 'E4'), m('B4+D5', 'G4'), m('C5+E5', 'G4'), m('B4+E5', 'G#4')) });
      r.set('bass', { grid: bars('. . . A1! . . E2 - . . . G1! . . D2 -', '. . . G1! . . D2 - . . . C2! . . G1 -', '. . . C2! . . G2 - . . . E2! . . B1 -', '. . . E2! . . B1 - . . . A1! . . E2 -') });
    }),
    c('volar-2', 'N', 'The montuno moves from the Rhodes to the clavinet for bite.', (r) => r.set('montuno', { sample: 'clav', gain: 0.7 })),
    c('volar-3', 'P', 'The descarga is cut from 8 bars to 4.', (r) => { r.sec('descarga').bars = 4; }),
    c2('volar-5', 'NP', 'The tempo rises from 100 to 110 BPM.', (r) => { r.t.bpm = 110; }),
    c2('volar-6', 'TP', 'The descarga becomes a 4-bar mambo: the band\'s own groove (kick, snare, montuno, tumbao, organ) with the horns\' B riff an octave down and the flute answering, in place of 8 bars of percussion and flute with no chords.', (r) => {
      const q = r.sec('descarga');
      q.name = 'mambo'; q.bars = 4;
      r.def('hornsLow', { ...r.p('horns'), transpose: -12, gain: 0.75 });
      q.play = ['clave', 'cowbell', 'conga', 'kick', 'snare', 'shaker', 'crash', 'timb', 'montuno', 'bass', 'organ', 'hornsLow', 'flute'];
    }),
    c('volar-4', 'N', 'voxB bar 2 chops "quiero volar" into a gated hook that steps up a fourth and a fifth.', (r) => r.bar('voxB', 1, 'quieroVolar>30@3 . quieroVolar>30@3 . quieroVolar^5>30@2 quieroVolar^7>30@2 . . . . . . . . . .')),
  ],
  thisway: [
    c('thisway-1', 'NTP', 'The two lowest bass bars go up an octave (D1 to D2, Bb0 to Bb1), so they can be heard on phones.', (r) => {
      r.bar('bass', 0, 'D2! . D3 . . D2 . D3 . C3 . D3 . F3 . D3');
      r.bar('bass', 1, 'Bb1! . Bb2 . . Bb1 . Bb2 . A2 . Bb2 . D3 . F3');
    }),
    c('thisway-2', 'P', 'The hats get an accent shape instead of 16 identical hits.', (r) => r.set('hat', { grid: 'X x o x X x o x X x o x X x o x' })),
    c('thisway-3', 'N', 'The break stutters "turn this way" in 16ths.', (r) => r.bar('voxBreak', 1, 'turnThisWay>40@2 turnThisWay>40@2 . turnThisWay>40@2 . . turnUp . . . . . . . . .')),
  ],
  getdown: [
    c('getdown-1', 'P', 'B gets an Uptown-Funk-style unison horn line on top of the hits.', (r) => {
      r.def('hornLine', { ch: 'brass', sample: 'brass', legato: true, gain: 0.75, grid: bars('B4 - . D5 . E5 - . G5 . E5 . D5 B4 . .', 'A4 - . C#5 . E5 - . G5 - - . F#5 E5 . .') });
      r.play(['B', 'B2'], ['hornLine']);
    }),
    c('getdown-2', 'T', 'In bassB the C3 becomes a ghost note that resolves straight to C#3, so it reads as a blue note.', (r) => r.bar('bassB', 1, 'A1! . . A2 . . C3? C#3 D3 . C#3 . A2 . G2 E2')),
    c('getdown-3', 'T', 'A one-bar band stop (one horn hit and silence) comes before B2.', (r) => {
      r.def('stopHit', { ch: 'brass', sample: 'brass', grid: 'B4+E5+A5! . . . . . . . . . . . . . . .' });
      r.def('stopKick', { ch: 'drums', sample: 'kickReal', gain: 0.8, grid: 'X . . . . . . . . . . . . . . .' });
      r.insert('A2', { name: 'stop', bars: 1, play: ['stopHit', 'stopKick'] });
    }),
    c('getdown-4', 'P', 'The clav answer (gtr2) plays in B too, transposed up to A.', (r) => {
      r.def('gtr2B', { ...r.p('gtr2'), transpose: 5 });
      r.play('B', ['gtr2B']);
    }),
    c('getdown-5', 'N', 'voxBreak ends on a chopped "get down" figure.', (r) => r.bar('voxBreak', 3, 'getDown@2 getDown@2 . getDown~4 . . . . getDown . . . . . . .')),
  ],
  feelbass: [
    c('feelbass-1', 'P', 'The Moog plays in the drop, so the bass actually drops. The sub doubling it leaves A and A2.', (r) => {
      r.play('drop', ['moog'], ['sub']);
      r.play(['A', 'A2'], [], ['sub']);
    }),
    c('feelbass-2', 'N', 'Swing goes from 0.03 to 0.08. The arp rests on beats 3 and 4 of every second bar.', (r) => {
      r.t.swing = 0.08;
      r.bar('arp', 1, 'F4 Ab4 Db5 Ab4 F4 Ab4 Db5 F5 . . . . . . . .');
      r.bar('arp', 3, 'E4 G4 C5 G4 E4 G4 C5 E5 . . . . . . . .');
    }),
    c('feelbass-3', 'P', '"Feel the bass" answers the talk box in the bar where it rests.', (r) => r.bar('voxB', 1, '. . . . . . . . feelBass . . . . . . .')),
    c('feelbass-4', 'N', 'The drop chops "feel the bass".', (r) => r.bar('voxDrop', 3, 'feelBass@2 . feelBass@2 . feelBass~4 . . . . . . . . . . .')),
  ],
  dancefloor: [
    c('dancefloor-1', 'NTP', 'The lead drops an octave, from Eb6–G6 to Eb5–G5.', (r) => r.octave('lead', -1)),
    c('dancefloor-2', 'P', 'The verse kick is syncopated, saving four-on-the-floor for B, so this no longer sounds like a second Hands Up Highway.', (r) => {
      r.def('kickA', { ch: 'drums', sample: 'kick', gain: 0.8, grid: bars('X . . . . . . x . . X . . . . .', 'X . . . . . . x . . X . . x . .') });
      r.play(['A', 'A2'], ['kickA'], ['kick']);
    }),
    c('dancefloor-3', 'N', 'The breakdown gets a "dance floor" chop climbing the C minor scale.', (r) => {
      r.def('stair', { ch: 'vox', grid: bars(rest(1), 'danceFloor@2 . danceFloor^2@2 . danceFloor^3@2 . danceFloor^5@2 . danceFloor^7@2 . . . danceFloor . . .', rest(1), 'danceFloor@2 . danceFloor^2@2 . danceFloor^3@2 . danceFloor^5@2 . danceFloor^7@2 . danceFloor^8@2 . danceFloor^12@4 . .') });
      r.play('breakdown', ['stair']);
    }),
  ],
  rightnow: [
    c('rightnow-1', 'NP', 'A new scratch part replaces the one copied from Mile High Riot: fewer, longer scratches that answer "right now".', (r) => r.set('scr', { grid: bars(
      '. . . . . . . . scr2 - . . scr4 . . .', rest(1), '. . . . . . . . scr5 . . scr2 . . . .', 'scrRec . . . . . . . scr1 . scr1 . scr4 scr4 scr4 .') })),
    c('rightnow-2', 'P', 'B gets a 4-bar brass melody (B-D-F# down to A#-F#), so the tune has a hook.', (r) => {
      r.def('hook', { ch: 'lead', sample: 'brass', legato: true, gain: 0.75, grid: bars(
        'B4 - D5 . F#5 - E5 D5 . B4 . A4 B4 - . .', 'A4 - B4 . D5 - C#5 B4 . A4 . F#4 A4 - . .',
        'B4 - D5 . G5 - F#5 E5 . D5 . B4 D5 - . .', 'C#5 - - - A#4 - - - F#4 - - - . . . .') });
      r.play(['B', 'B2'], ['hook']);
    }),
    c('rightnow-3', 'P', 'The orchestra hits get a new rhythm so they don\'t copy Riot\'s.', (r) => r.set('orch', { grid: bars('B2! . . . . . . . . . B2! . . . . .', rest(1), 'G2! . . . . . . . . . . . . . . .', '. . . . F#2! . . . F#2! . . . F#2! . . .') })),
    c('rightnow-4', 'T', 'The organ is struck again every bar instead of holding 32 steps.', (r) => r.set('organ', { grid: bars(hold('D4+F#4+B4'), hold('D4+F#4+B4'), hold('D4+G4+B4'), hold('C#4+F#4+A#4')) })),
    c('rightnow-5', 'N', 'The hats get an accent shape.', (r) => r.set('hat', { grid: 'x o x x x o x x x o x x x o x o' })),
  ],
  sundown: [
    c('sundown-1', 'TP', 'Reharmonised to Ebmaj9, D7#9, Gm9, C13 (IV, III7, vi, II7 in Bb), so it no longer copies Late Bus Home\'s changes. Bass, Rhodes, organ, horns and the erhu line are rewritten to match.', (r) => {
      const E = 'G3+Bb3+D4+F4', D = 'F#3+C4+F4', G = 'Bb3+D4+F4+A4', C = 'Bb3+E4+A4';
      const rh = (x: string) => `${x} - - - - - . ${x}? - . . . ${x} - . .`;
      r.set('rhodes', { grid: bars(rh(E), rh(D), rh(G), rh(C)) });
      r.set('bass', { grid: bars(
        'Eb2! - - . . . Bb1 . Eb2 . G2 . Bb2 - D2 -', 'D2! - - . . . A1 . D2 . F#2 . A2 - F#2 -',
        'G1! - - . . . D2 . G1 . Bb1 . D2 - B1 -', 'C2! - - . . . G1 . C2 . E2 . G2 - D2 -') });
      r.set('organ', { grid: bars(hold('D4+F4+G4'), hold('F#4+A4+C5'), hold('D4+F4+Bb4'), hold('E4+G4+Bb4')) });
      r.set('horns', { grid: bars(
        '. . . . . . . . D5+F5+G5! - - . Bb4+D5+G5 - . .', '. . . . . . . . C5+F5+A5! - - . . . . .',
        '. . . . . . . . D5+F5+Bb5! - - . D5+F5+A5 - . .', 'E5+A5+Bb5! - - - - - - - . . . . . . . .') });
      r.set('lead', { grid: bars(
        'G5 - - - F5 - D5 - Bb4 - - - . . . .', 'C5 - - - D5 - F#5 - A5 - - - . . . .',
        'Bb5 - - - A5 - G5 - F5 - - - D5 - F5 -', 'E5 - - - - - - - . . . . . . . .') });
    }),
    c('sundown-2', 'P', 'The bridge is cut from 8 bars to 4, with a half-time snare on step 12.', (r) => {
      r.sec('bridge').bars = 4;
      r.def('snareH', { ch: 'drums', sample: 'snareReal', gain: 0.5, grid: '. . . . . . . . . . . . X . . .' });
      r.play('bridge', ['snareH']);
    }),
    c2('sundown-3', 'NP', 'The tempo goes from 90 to 104 BPM and the swing from 0.22 to 0.14, so the groove moves instead of rolling. The erhu lead (the same voice as Harbour Lights) gives way to the flute, and the held organ comes down to 0.7 so it stops droning under the horns.', (r) => {
      r.t.bpm = 104; r.t.swing = 0.14;
      r.set('lead', { sample: 'flute', gain: 0.55 });
      r.set('organ', { gain: 0.7 });
    }),
  ],
  // ===== SIDE C =====
  sneaker: [
    c('sneaker-1', 'NP', 'A B2 is added: the chopped wah, bass, sax, scratches and a quiet chopped funk break, so the tune is 36 bars long instead of 28. It has no key change, because the sliced loops can\'t follow one.', (r) => {
      r.def('brk', { ch: 'drums', sample: 'brkFunk', slices: 16, srcBpm: 120, gain: 0.45, grid: bars('0 1 2 3 4 5 4 5 8 9 10 11 12 13 14 15', '0 1 0 1 4 5 6 7 8 9 8 9 12 13 14 15') });
      r.t.song.push({ name: 'B2', bars: 8, play: ['kick', 'snare', 'hat', 'ohat', 'wahChop', 'bass', 'sax', 'cut', 'brk'] });
    }),
    c('sneaker-2', 'P', 'The sax hook\'s first bar is teased in the intro.', (r) => {
      r.def('saxTease', { ch: 'lead', sample: 'sax', legato: true, gain: 0.5, grid: bars(rest(3), 'B4 - - D5 - E5 - - G5 - E5 - D5 - B4 -') });
      r.play('intro', ['saxTease']);
    }),
    c('sneaker-3', 'N', 'A2 switches to the chopped wah for its last two bars.', (r) => {
      const b = toks(r.p('wahB').grid), ch = toks(r.p('wahChop').grid);
      r.def('wahB6', { ...r.p('wahB'), grid: join([...b, ...b, ...b, ...toks(rest(2))]) });
      r.def('wahChop2', { ...r.p('wahChop'), grid: join([...toks(rest(6)), ...ch]) });
      r.play('A2', ['wahB6', 'wahChop2'], ['wahB']);
    }),
    c('sneaker-4', 'N', 'scat bar 4 adds gated scat chops.', (r) => r.bar('scat', 3, 'scat3@2 scat3@2 . scat4~4 . . . . scat8 . . . . . . .')),
    c('sneaker-5', 'T', 'A lazy Rhodes stab on Em9, Em9, Am9 and Bm7 gives B a chordal layer.', (r) => {
      const lz = (x: string) => `${x}! - - - . . . ${x}? - - . . . . ${x}? .`;
      r.def('keys', { ch: 'keys', sample: 'rhodesG', legato: true, gain: 0.55, grid: bars(lz('G3+B3+D4+F#4'), lz('G3+B3+D4+F#4'), lz('G3+B3+C4+E4'), lz('A3+D4+F#4')) });
      r.play(['B', 'B2'], ['keys']);
    }),
  ],
  rooftop: [
    c('rooftop-1', 'T', 'Flute bar 3 plays Gb5 over Ab7. The Cm9 voicing opens up (C3+G3+Bb3+D4+Eb4), which removes the muddy minor third at C3.', (r) => {
      r.bar('flute', 2, 'Eb5 - Gb5 - Bb5 - Ab5 - Gb5 - - - F5 - Eb5 -');
      r.voicing('C3+Eb3+G3+Bb3+D4', 'C3+G3+Bb3+D4+Eb4');
    }),
    c('rooftop-2', 'P', 'In bars 1–3 the 808\'s second hit moves from step 8 to step 10, onto the kick.', (r) => {
      r.bar('sub', 0, 'C1! - - - - - . . . . C1 - Eb1 - . G1');
      r.bar('sub', 1, 'F1! - - - - - . . . . F1 - Ab1 - . C2');
      r.bar('sub', 2, 'Ab1! - - - - - . . . . Ab1 - Bb1 - . .');
    }),
    c('rooftop-3', 'NP', 'A 4-bar break (chopped guitar, scratches, scat) comes between B and A2, and a B2 follows A2, so the tune is 36 bars before it loops instead of 24.', (r) => {
      r.insert('B', { name: 'break', bars: 4, play: ['gtrChop', 'cut', 'scat', 'hat'] });
      r.t.song.push({ name: 'B2', bars: 8, play: [...r.sec('B').play.filter((p) => p !== 'chops')] });
    }),
    c2('rooftop-4', 'NP', 'Every section is built on A\'s band (straight guitar loop, 808, vibes, scat and shouts). The intro is 2 bars of that groove instead of 4 bars of Rhodes chords. B swaps the chopped guitar, Rhodes and flute for a new vibes line and its own shouts, A2 loses the flute, and the break plays the guitar straight over the 808.', (r) => {
      const i = r.sec('intro'); i.bars = 2; i.play = ['gtr', 'hat', 'sub', 'vinyl'];
      r.def('vibesB', { ch: 'keys', sample: 'vibes', legato: true, gain: 0.8, grid: bars(
        'Eb5 - - - G5 - Bb5 - C6 - - - Bb5 - G5 -', 'Ab5 - - - C6 - - - Eb6 - - - C6 - Ab5 -',
        'Gb5 - - - Ab5 - C6 - Eb6 - - - C6 - Bb5 -', 'B4 - - - D5 - F5 - Ab5 - - - G5 - - -') });
      r.def('shoutsB', { ch: 'vox', gain: 0.9, grid: bars('rfAlright . . . . . . . . . . . rfGo . . .', '. . . . . . . . rfPowerUp . . . . . . .', 'rfWhee . . . . . . . . . . . rfGo . . .', '. . . . . . . . rfHighscore . . . . . . .') });
      const B = ['kick', 'snare', 'hat', 'ohat', 'gtr', 'sub', 'vibesB', 'shoutsB', 'cut'];
      r.sec('B').play = [...B];
      if (r.t.song.some((q) => q.name === 'B2')) r.sec('B2').play = [...B];
      r.play('A2', [], ['flute']);
      if (r.t.song.some((q) => q.name === 'break')) r.sec('break').play = ['gtr', 'sub', 'hat', 'cut', 'scat'];
    }),
  ],
  patrol: [
    c('patrol-1', 'T', 'The Am7 voicing opens up (A2+G3+C4+E4).', (r) => r.voicing('A2+C3+E3+G3', 'A2+G3+C4+E4')),
    c('patrol-2', 'P', 'The leads swap: vibes in the verse, the sax riff in the chorus (B), so the chorus lands harder.', (r) => {
      r.play('A', ['vibes'], ['sax']);
      r.play('B', ['sax'], ['vibes']);
    }),
    c('patrol-3', 'P', 'cut bar 4 is thinned from a wall of scratches to six hits.', (r) => r.bar('cut', 3, 'scratchC . . scratchC . scratchA . . . . scratchC . scratchB . . scratchC')),
  ],
  jungle: [
    c('jungle-1', 'T', 'The vibes drop an octave, out of the chipmunk range. The Cm7 voicing opens up (C3+G3+Bb3+Eb4).', (r) => {
      r.octave('vibes', -1);
      r.voicing('C3+Eb3+G3+Bb3', 'C3+G3+Bb3+Eb4');
    }),
    c('jungle-2', 'P', 'In bars 1–3 the 808\'s second hit moves from step 8 to step 10, onto the kick. cut bar 4 is thinned out.', (r) => {
      r.bar('sub', 0, 'G1! - - - - - . . . . G1 - Bb1 - D2 .');
      r.bar('sub', 1, 'Eb1! - - - - - . . . . Eb1 - G1 - Bb1 .');
      r.bar('sub', 2, 'C1! - - - - - . . . . C1 - Eb1 - G1 .');
      r.bar('cut', 3, 'scratchC . . scratchC . . . scratchB . . scratchC scratchA scratchB . . .');
    }),
    c('jungle-3', 'N', 'B uses the three "yeah" cuts that were built but never played, and its hats double to 16ths, so B jumps.', (r) => {
      r.def('yeahs', { ch: 'vox', gain: 0.9, grid: bars(rest(1), '. . . . . . . . yeahA . . . yeahB . . .', rest(1), 'yeahC . . . . . . . . . . . . . . .') });
      r.def('hat16', { ch: 'perc', sample: 'hatC', gain: 0.45, grid: 'x o x o x o x o x o x o x o x x' });
      r.play('B', ['yeahs', 'hat16'], ['hat']);
    }),
  ],
  toll: [
    c('toll-1', 'P', 'In bars 1–3 the bass hit on step 8 moves to step 10, onto the kick. The scratch solo gets the snare back.', (r) => {
      r.bar('bass', 0, 'E2! - . . . . E2? . . . G2 A2 . B2 . A2');
      r.bar('bass', 1, 'E2! - . . . . B1? . . . D2 E2 . G2 . F#2');
      r.bar('bass', 2, 'E2! - . . . . E2? . . . G2 A2 . B2 . D3');
      r.play('scratch', ['snare']);
    }),
    c('toll-2', 'NT', 'Flute bars 1–2 drop an octave, off the E6 peak. In A2 the sax drops an octave so it no longer collides with the flute.', (r) => {
      r.bar('flute', 0, 'B4 - - - G4 - A4 - B4 - - - E5 - D5 -');
      r.bar('flute', 1, 'B4 - - - A4 - G4 - E4 - - - . . . .');
      r.def('saxA2', { ...r.p('sax'), transpose: -12 });
      r.play('A2', ['saxA2'], ['sax']);
    }),
    c('toll-3', 'N', 'wahMix is 4 bars long, with stutters on slices 7 and 15.', (r) => {
      const t = toks(r.p('wahMix').grid);
      r.set('wahMix', { grid: join([...t, ...toks('0 . 1 . 2 . 3 . 4 . 5 . 7~4 . 7 .'), ...toks('8 . 8 . 10 . 11 . 12 . 12~2 . 15~4 . 15 .')]) });
    }),
  ],
  // ===== SIDE D =====
  turnstile: [
    c('turnstile-1', 'T', 'The A7 stab is voiced A3+G4, because the stab sample adds its own fifth and octave. That stops the G# and D clashes.', (r) => r.voicing('A3+C#4+E4+G4', 'A3+G4')),
    c('turnstile-2', 'N', 'brk bars 2–3 are chopped with jumps and stutters instead of looping straight.', (r) => {
      r.bar('brk', 1, '16 17 16 17 24 25 20~2 . 28 29 30 31 24 25 30~2 31');
      r.bar('brk', 2, '32 33 34 35 32 33 40 41 44 45 46 47 40 41 46~4 47');
    }),
    c('turnstile-3', 'N', '"Rock the house" becomes a chopped hook.', (r) => r.bar('vox', 0, 'tsRock@2 . tsRock@2 . tsRock~4 . . . tsRock . . . . . . .')),
    c('turnstile-4', 'P', 'Kick bar 1 is thinned so it stops fighting the break\'s own kick.', (r) => r.bar('kick', 0, 'X . . . . . X . . . X . . . . .')),
    c2('turnstile-5', 'NP', 'Calmer: the tempo drops from 160 to 148 BPM, the DJ\'s "rock the house" leaves the verse, the break\'s last bar plays straight instead of stuttering, and the hits\' closing bar is four hits instead of a machine-gun run.', (r) => {
      r.t.bpm = 148;
      r.bar('vox', 0, rest(1));
      r.bar('brk', 3, '48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63');
      r.bar('hit', 3, 'A2! . . . A2! . . . A2! . . . A2! . . .');
    }),
  ],
  blockparty: [
    c('blockparty-1', 'N', 'The break comes up to 0.8 and the kick down to 0.8, so the break isn\'t buried. (Round 2: without the stutter at the end of bar 4.)', (r) => {
      r.set('brk', { gain: 0.8 });
      r.set('kick', { gain: 0.8 });
    }),
    c('blockparty-2', 'P', 'The low bongo\'s straight quarters leave the groove (A, B and B2), and the intro is cut to 2 bars.', (r) => {
      r.play(['A', 'B', 'B2'], [], ['bongoLo']);
      r.sec('intro').bars = 2;
    }),
    c('blockparty-3', 'T', 'The trombone pushes anticipate the next chord instead of repeating the current one, and the held E7 is shortened so the sample\'s second blip doesn\'t leak in.', (r) => {
      const A = 'A3+C4+E4+G4', D = 'D3+F3+A3+C4', F = 'F3+A3+C4+E4', E = 'E3+G#3+B3+D4';
      const p = (x: string, nx: string) => `${x}! . . . . . . . . . . . . . . ${nx}?`;
      r.set('bone', { grid: bars(p(A, D), p(D, F), p(F, E), `${E}! . . ${E}! . . ${E}! . . . ${E}! - - . . ${A}?`) });
    }),
    c('blockparty-4', 'N', 'B gets vocals: crowd "hey"s answered by an "ow" chopped up a fourth.', (r) => {
      r.def('voxB', { ch: 'vox', gain: 0.9, grid: bars('. . . . . . . . bpHeyCrowd . . . bpOw^5@2 . bpOw^5@2 .', rest(1), '. . . . . . . . bpHeyCrowd . . . bpOw^5@2 . bpOw^7@2 .', rest(1)) });
      r.play('B', ['voxB']);
    }),
    c2('blockparty-5', 'NT', 'The steel pan drops an octave and comes down to 0.55, out of the top register above everything else, and the timbale fills come down too. The voices come forward: the crowd answers in A, the B vocals return in B2, and the shouts ride over the scratch break.', (r) => {
      r.octave('steel', -1);
      r.set('steel', { gain: 0.55 });
      r.set('timbale', { gain: 0.3 });
      r.set('vox', { gain: 1.05 });
      r.play('A', ['crowd']);
      if (r.t.patterns.voxB) r.play('B2', ['voxB']);
      r.play('cut', ['vox']);
    }),
  ],
  talkbox: [
    c('talkbox-1', 'NT', 'The talk box moves up an octave, out of the saw stabs. The acid bass moves up an octave so its squelch can be heard.', (r) => {
      r.octave('talk', 1);
      r.octave('acid', 1);
    }),
    c('talkbox-2', 'P', 'A goes half-time (snare and clap only on step 8, an open hat pattern), so B\'s full-time drums lift.', (r) => {
      r.def('snareH', { ch: 'drums', sample: 'tbSnare', gain: 0.6, grid: '. . . . . . . . X . . . . . . .' });
      r.def('clapH', { ch: 'drums', sample: 'tbClap', gain: 0.55, grid: '. . . . . . . . X . . . . . . .' });
      r.def('hatH', { ch: 'perc', sample: 'tbHat', gain: 0.55, grid: 'x . x x x . x . x . x x x . x .' });
      r.play('A', ['snareH', 'clapH', 'hatH'], ['snare', 'clap', 'hat']);
    }),
    c('talkbox-3', 'N', 'The cut section gets "get up" chops climbing the F minor scale.', (r) => {
      r.def('cutVox', { ch: 'chop', gain: 0.85, grid: bars('tbGetUp@2 . tbGetUp^2@2 . tbGetUp^3@2 . tbGetUp^5@2 . tbGetUp^7@2 . tbGetUp^8@2 . tbGetUp^10@2 . tbGetUp^12@4 .', rest(1), rest(1), 'tbGetUp~4 . . . tbGetUp^12~4 . . . . . . . . . . .') });
      r.play('cut', ['cutVox']);
    }),
    c2('talkbox-4', 'NP', 'Slower and clearer: the tempo drops from 168 to 150 BPM. A thins out (the saw stabs come down to 0.42 and the brass hits wait for B), so the acid bass and the shouts are heard. The scratch break gets the shouts too.', (r) => {
      r.t.bpm = 150;
      r.set('saw', { gain: 0.42 });
      r.play('A', [], ['hits']);
      r.play('cut', ['vox']);
    }),
  ],
  crossfader: [
    c('crossfader-1', 'T', 'The piano sample is a minor chord (the theorist measured F-Ab-C, and I confirmed it), so its roots change. Bar 2 plays E minor over C, making Cmaj7. Bar 4 plays G# minor over B, making B6. The sub\'s D2 becomes D#2 to match the glockenspiel. Each push now anticipates the next chord.', (r) => {
      r.set('piano', { grid: bars('E4! . . . . . . . . . . . . . . E4?', 'E4! . . . . . . . . . . . . . . A3?', 'A3! . . . . . . . . . . . . . . G#3?', 'G#3! . . G#3 . . G#3! . . . . . . . . .') });
      r.bar('sub', 3, 'B1! - - - . . B1 - D#2 - . . F#1 - - .');
    }),
    c('crossfader-2', 'NP', 'The break comes up from 0.4 to 0.65, and the sub\'s step-6 hit moves to step 9, onto the kick.', (r) => {
      r.set('brk', { gain: 0.65 });
      r.bar('sub', 0, 'E1! - - - . . . . . E1 G1 - . A1 - .');
    }),
    c('crossfader-3', 'P', 'A B2 is added (cut-up guitar, glockenspiel, piano, shouts and scratch answers) for a second payoff. It has no key change, because the loops can\'t follow one.', (r) => {
      r.t.song.push({ name: 'B2', bars: 8, play: ['kick', 'snare', 'brk', 'hat', 'gtrCut', 'sub', 'glock', 'piano', 'vox', 'answer'] });
    }),
  ],
  lasttrain: [
    c('lasttrain-1', 'TP', 'The brass stab now follows B2\'s key change (+2). It used to stay in G for 8 bars while everything else moved to A.', (r) => r.set('brass', { tonal: true })),
    c('lasttrain-2', 'T', 'The whistle sample is a major triad, so it plays Bb5 over Gm and Eb5 over Cm. Those sound Gm9 and Cm7 colours instead of B and E naturals.', (r) => {
      r.set('whistle', { grid: bars('Bb5! - - - . . . . . . . . . . . .', rest(1), 'Eb5! - - - . . . . . . . . . . . .', '. . . . . . . . D5! - . . D5 - - .') });
    }),
    c('lasttrain-3', 'NP', 'B gets vocals: "kick it" called and answered by scratches.', (r) => {
      r.def('voxB', { ch: 'vox', gain: 0.9, grid: bars('ltKickIt1 . . . . . . . ltScr2 . ltScr2 . . . . .', rest(1), 'ltKickIt3 . . . . . . . ltScr2 ltScr2 . . ltOk . . .', rest(1)) });
      r.play('B', ['voxB']);
    }),
    c2('lasttrain-4', 'N', 'The intro keeps its original steam whistle (G and C, with no bass under it nothing clashes); the corrected whistle starts with A.', (r) => {
      r.def('whistleIn', { ch: 'brass', sample: 'ltWhistle', legato: true, gain: 0.6, grid: bars('G5! - - - . . . . . . . . . . . .', rest(1), 'C5! - - - . . . . . . . . . . . .', '. . . . . . . . D5! - . . D5 - - .') });
      r.play('intro', ['whistleIn'], ['whistle']);
    }),
  ],
};

// --- round 2: what was withdrawn, and the tunes kept as they were ------------------------------
/** round-1 changes withdrawn in round 2, with the reason */
export const DROPPED: Record<string, string> = {
  'tape-chops': 'Replaced by "fewer stutters": fifteen figures of 32nd-note gates on every break was more chopping, not better chopping.',
  'globe-2': 'Globe Trottin\' stays as it was (only the wrong-note fix is kept).',
  'globe-3': 'Globe Trottin\' stays as it was (only the wrong-note fix is kept).',
  'globe-4': 'Globe Trottin\' stays as it was (only the wrong-note fix is kept).',
  'carnival-5': 'A stutter added on top of the tune: withdrawn with the other added stutters.',
  'tidepool-3': 'A chopped break where a straight one grooves: withdrawn with the other added stutters.',
  'tidepool-5': 'Gated vocal chops: withdrawn with the other added stutters.',
  'riot-3': 'More stutters on a tune that already had plenty: withdrawn.',
  'ubahn-3': 'A chopped count-in: withdrawn with the other added stutters.',
  'harbour-3': 'Stop-time stutters in the bridge: withdrawn with the other added stutters.',
  'shakeit-2': 'Chopped vocals: withdrawn with the other added stutters.',
  'handsup-3': 'Stuttered vocals in the fill: withdrawn with the other added stutters.',
  'godown-4': 'A chopped break ending: withdrawn with the other added stutters.',
  'volar-2': 'The montuno goes back to the Rhodes, which sits better with the horns than the clavinet\'s narrow pulse wave.',
  'volar-4': 'A gated chop in the chorus: withdrawn with the other added stutters.',
  'thisway-3': 'Stuttered vocals: withdrawn with the other added stutters.',
  'getdown-5': 'A chopped vocal ending: withdrawn with the other added stutters.',
  'feelbass-4': 'Chopped vocals in the drop: withdrawn with the other added stutters.',
  'dancefloor-3': 'Chopped vocals: withdrawn with the other added stutters.',
  'turnstile-2': 'A chopped break where the straight one grooves: withdrawn with the other added stutters.',
  'turnstile-3': 'A chopped vocal hook: withdrawn with the other added stutters.',
  'talkbox-3': 'Climbing vocal chops: withdrawn with the other added stutters.',
  'sneaker-4': 'Gated scat chops: withdrawn with the other added stutters.',
  'toll-3': 'Stutters in the wah loop: withdrawn with the other added stutters.',
};
/** tunes kept as they were: only fixes for wrong notes apply */
export const KEEP_ORIGINAL = new Set(['globe']);

/** the tape-wide and per-tune changes that apply to a tune (round 1's withdrawn ones left out) */
export function changesFor(t: Track): Change[] {
  return [...(PER_TRACK[t.id] ?? []), ...TAPE_WIDE].filter((ch) => !DROPPED[ch.id] && (!KEEP_ORIGINAL.has(t.id) || ch.fix));
}

/** a revised copy of a tune, with only the enabled changes applied */
export function revise(orig: Track, enabled: (id: string) => boolean, env: Env): { track: Track; errors: string[] } {
  const t: Track = structuredClone(orig);
  const r = new Rev(t);
  const errors: string[] = [];
  for (const ch of changesFor(orig)) {
    if (!enabled(ch.id)) continue;
    try { ch.apply(r, env); } catch (e) { errors.push(`${ch.id}: ${(e as Error).message}`); }
  }
  return { track: t, errors };
}

/** whether a tape-wide change actually does anything to this tune (for the per-tune list) */
export function touches(orig: Track, ch: Change, env: Env): boolean {
  const a = structuredClone(orig), b = structuredClone(orig);
  try { ch.apply(new Rev(b), env); } catch { return false; }
  return JSON.stringify(a) !== JSON.stringify(b);
}
