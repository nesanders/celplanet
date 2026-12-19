# Theorist's review of the Walkman tape (Cel Planet)

I read all four track files, the sequencer and the synth sources. I also measured the recorded loops and one-shots with FFT/chroma scripts (in the scratchpad, nothing in the repo changed). "ERROR" marks a real wrong note, clash or broken mechanism. "Taste" marks a judgement call.

**Three engine facts drive many of the findings:**
1. **The `wah` one-shot is a minor chord.** `wahGuitar` in samples.ts stacks partials 1, 1.498, 2 and **2.378 (= 2^(15/12), a minor tenth)**. So every wah note sounds a minor triad, and over a major or dominant chord that is a major-against-minor clash.
2. **Notes don't sustain past the length of their one-shot sample.** A `hold()` or a tie only lasts as long as the sample, and a note pitched up gets shorter (sample length ÷ playback rate). Lengths: lead 0.8s, sub 0.9s, talk 0.7s, organ 1.6s, brass 0.6s. So a "sustained" sub, vocoder chord or high lead dies early.
3. **Section `transpose` only moves pitched note tokens.** Sample tokens with `^n`, sliced loops and the chop parts are not transposed.

---

## SIDE A

**GLOBE TROTTIN' — 6.5.** The rootless voicings are correct (EM9 = G-B-D-F#, A13 = G-C#-F#, B7S9 = D#-A-D). The bass is lively and the intro to outro arc is the best on side A. ERROR: `wahA` bar 2 A2 sounds A-C-E against A13's C#4, and bar 3 C3 sounds C-Eb-G against Cmaj7's E4. ERROR: in A2, `leadB` bar 2 has D5 (steps 6–8 and 14) a minor 9th above the C#4 in `epA`.
- Fix `wah` (see the top priorities below).
- In `leadB` bar 2, change D5 to C#5, or give A2 its own lead.

**CONCRETE CARNIVAL — 5.5.** The A section is solid (C9 = Bb-D-E is a correct dorian IV). But `lead` and `pad` were written over the A harmony and are reused in B. ERROR: in B bar 2 (F7, Eb4 in `epB`), `lead` holds E5 and `pad` holds E4, both a semitone off the Eb. ERROR: in B bar 3 (Gm9), `lead` has Eb5 a minor 9th above D4.
- In `pad` bar 2, change E4 to Eb4.
- Write a `leadB` for B with Eb5 in bar 2 and D5/F5 in bar 3.
- Taste: B2 goes up +1 and then loops straight back to G minor. Drop it or add a turnaround.

**SKYLINE SPRINT — 6.** The i–VI–iv–V7 progression and the hook are well shaped. ERROR: A7S9 = G3+C4+C#4+F4 puts the #9 a semitone *below* the third, and `pad` sustains that cluster for a whole bar. ERROR: `wah` bar 4 C#3 sounds C#-E-G# against the G3 in the chord (plus passing clashes on F3, C3 and Bb2). `sub` holds of a full bar (1.94s) die after about 0.8s. In B, `arp` (D5–D6) and `hook` (Bb4–A5) sit in the same register.
- Change A7S9 to G3+C#4+F4+C5.
- Take `arp` out of B, or move it up an octave.

**LATE BUS HOME — 7.** A clean I–vi–ii–V in Bb (Bbmaj9 A-C-D-F, Gm9, Cm9 Bb-D-Eb-G, F13 A-D-Eb). The bass approach in bar 4 (F-A-C-Eb) is good. There's no error, but the A section has no melodic content for 8 bars and the lead is made of 3-note fragments.
- Give `lead` an answering phrase in bars 2 and 4, and play it in A.
- Taste: F13 is written A3+Eb4+D4. Reorder it to A3+D4+Eb4 (or add G4) so it reads clearly.

**TIDE POOL TRICKS — 6.** The koto arpeggios and the shakuhachi line are idiomatic. ERROR: EM7 = D4+G4+B4 comps bar 4, which is E *major* everywhere else (bass G#1, koto G#4, brass B4+E5+G#5). In B, G4 sounds against G#5. The tune also isn't the "A minor pentatonic" its comment claims, because the V uses G#.
- Change EM7 to D4+G#4+B4.
- In `koto` bar 4, change G4 to G#4.

**MILE HIGH RIOT — 5.5.** Every section runs the same Cm–Fm/C–Ab–G7 loop, so A and B differ only in orchestration. ERROR: in bar 2, `pad` holds G4 under `brass` C5+F5+Ab5, a minor 9th. `sub` holds of two bars (3.2s) last only about 0.9s.
- Change `pad` to hold('Ab4'), hold('Ab4'), hold('G4').
- Give B new changes, e.g. Ab–Bb–Gm–G7 or a bII (Db) bar.
- Retrigger `sub` every bar.

**SOUK SHUFFLE — 7.** D Hijaz is done properly: every chord is diatonic (D, Eb, Gm, Cm), and doum/tek on steps 0/2/6/8/12 is a correct maqsum. There's no transposition gimmick. ERROR (mild): in bar 4, `pad` sustains F#4 under the Cm stab (against G4 and C4). In bar 2, ney A4 rubs against pad Bb4. The low end is crowded, with doum, kick and break all on the downbeat.
- In `pad` bar 4, use G4 for 8 steps, then F#4.
- Drop `kick` wherever `doum` plays.

**U-BAHN UNION — 5.** The Am–F–C–G pop loop never changes. The "acid" bass is the slap sample with no resonance or slide, so the genre label isn't realised. ERROR (arrangement): `hook` and `arp` use the same `lead` sample in the same range (A4–C6) in B and B2, so they mask each other.
- Move `arp` to octave 3, or give it another sample.
- Put a bVI–bVII (F–G–Am) or a iv–V turn in B.

**OKADA RUSH — 5.5.** The F dorian colour is right (Bb9 = Ab-C-D). ERROR: `gtrA` and `gtrB` are 2-bar loops over 4-bar changes, so bar 4 (Db) gets D3 and D5 against Db2. ERROR: the wah minor triads clash too (Ab3 gives a B natural against C, Bb2 gives Db against D4).
- Make `gtrA` and `gtrB` 4 bars long. In bar 4, use Db3/F3/Ab3 and Db5/F5/Ab5.
- Taste: real afrobeat would want a 12/8-feel bell and one more guitar layer.

**HARBOUR LIGHTS — 7.5.** The IV–iii–vi–ii–V (Bbmaj7, Am7, Dm7, Gm7, C9) has correct upper-structure brass (Dm/Bb, C/Am, Bb/Gm, Em7b5/C7). The hook arcs well and the erhu bridge gives real contrast. Only taste issues: the +1 truck-driver in B2, and the hook repeats unvaried.
- In B2, end on a IV–V–I cadence instead of +1.
- Vary hook bar 4 the second time round.

---

## SIDE B

**SHAKE IT EXPRESS — 6.5.** The Em7–A7 dorian vamp, the clav riff and the triad horn hits are idiomatic P-funk. ERROR: `organ` (Em7/A7) is reused in B2 over G–A–C–B7, and bar 4 puts E3/G4 against D#5/F#5. Also, `talk` bar 3 has C5 over Em7 in A2 (a minor 9th over the organ's B3).
- Remove `organ` from B2, or write `organB`.
- In `talk` bar 3, change C5 to C#5 in A2, or keep `talk` out of A2.

**HANDS UP HIGHWAY — 5.** The chords are good (Am9, D9, Fmaj7, E7#9 = G#-D-G). ERROR: `gtr` gives F#m over D9 (C# against C), Cm over Fmaj7 (Eb against E3) and Dm over E7 (A against G#), so three bars in four clash. Strings (E5–B5), stab (C5–B5) and lead (F#5–E6) are all stacked in one octave.
- Fix `wah`, or change the gtr roots to A3/D3/A3/E3.
- Move `strings` down an octave (E4–B4).

**ABOUT TO GO DOWN — 7.** The G-funk changes are good: Cm9 = Bb-Eb-G-D, Ebmaj9 rootless, D7b9. The talk box answers well. ERROR: `gtr` G minor over D7b9 in bar 4 (G3 against F#3). Taste: `whine` D6 is pitched ×4, so an 8-step hold lasts about 0.2s, and there's no portamento.
- Make `gtr` 4 bars, with A3 in bar 4.
- Move `whine` down an octave and re-render `lead` with a sustain stage.

**QUIERO VOLAR — 4.5.** The 3-2 son clave is correct, and the descarga is a nice idea. ERROR (structural): the harmony runs at two different speeds. `montuno` and `bass` move at two chords per bar (Am|G, C|E), while `organ`, `horns` and `flute` move at one chord per bar (Am, G, C, E). That puts the organ's A-C-E against the montuno's G chord in bar 1, and horns G#5 against montuno C+E in bar 4.
- Rewrite `montuno` and `bass` as 4-bar patterns, one chord per bar. Put the tumbao's step-12 anticipation on the *next* root.

**TURN THIS WAY — 6.5.** The harmony is clean (Dm, Bb, Gm, A) and the octave bass works. Clav and synth brass are well voiced. ERROR (register): `bass` Bb0 on the moog has a 29 Hz fundamental and a 14.6 Hz sub-oscillator, which is inaudible mud.
- Change Bb0 to Bb1, and D1 to D2.
- Taste: drop the +2 in B2. It already has a 4-bar break.

**GET DOWN GRIDLOCK — 7.5.** The most idiomatic tune on the tape: an Em7–A7 vamp on the one, quartal horns (B+E, D+G, E+A) and ghost-note snares. Taste: `bassB` C3 rubs against `organB` C#4. That works as a blue note, but it's sustained.
- Make the C3 a ghost, or follow it straight away with C#3.
- Add one hit (a band stop) in B2.

**FEEL THE BASS — 6.5.** The i–VI–iv–V in F minor is correct throughout (the arp includes the C7's Bb). ERROR (mechanism): `vocoder` holds a whole bar (1.9s) on the 0.7s talk sample, so it's a 0.5s blip, not a pad. `sub` holds are truncated the same way.
- Use `pad` for the vocoder chords, or retrigger them every 4 steps.

**DANCE FLOOR DATELINE — 7.** The best-spelled harmony on side B: G7#9 = F3+B3+Bb4 is a proper Hendrix spacing, and the organ upper structures are correct. ERROR (register): `lead` runs Eb6–G6, pitched ×4.8–6.3, so the notes last 0.13–0.17s against written holds of 0.4–0.5s, and the tone is shrill.
- Move `lead` down an octave.

**RIGHT NOW RAMPAGE — 5.5.** Hard, but the i–i–VI–V progression is generic. ERROR: `gtr` gives Gm over G major (Bb against B4 in the organ and horns), and F#m over F# major (A against A#).
- Fix `wah`, or end `gtr` on B2/B2/B2/F#2 with the minor sample removed.
- `organ` hold of 32 steps is truncated. Retrigger it every bar.

**RIGHT ON, SUNDOWN — 6.** ERROR (duplication): the progression and voicings are *identical* to Late Bus Home: the same Bbmaj9, Gm9, Cm9 and F13, in Bb at 90 against 88 BPM. The comment says "half-time", but the snare is on steps 4 and 12, a normal backbeat.
- Reharmonise, e.g. Ebmaj9–D7#9–Gm9–C13 (IV–III7–vi–II7), or move it to Db.
- For a real half-time feel, put the snare on step 8 only.

---

## SIDE C

**SNEAKER SCRAMBLE — 6.5.** The wah loop (measured B, D, F#, E) fits E minor. The Em–Em–Am–Bm bass and the pentatonic sax are coherent, and the ghost-snare drums have real Naganuma bounce. It's harmonically thin: no chordal layer, and the sax is mostly pentatonic noodling. The `upbass` sample is an F4 note (I measured 350 Hz) resampled down 2–2.7 octaves, which dulls the "rubbery" attack.
- Add a sparse `rhodesG` stab (lazy) on Em9/Am9/Bm7.
- Give the sax a rhythmic motif to repeat and vary.

**ROOFTOP RECKONING — 6.5.** The i–iv–bVI7–V7b9 progression (Ab7 = Ab-C-Eb-Gb) is sophisticated. ERROR: `flute` bar 3 has G5 over Ab7's Gb4. CM9 = C3+Eb3+G3+Bb3+D4 is a muddy close minor third at C3, on top of a C1 808. The `gtrLoop` measured as a static C/F/G figure, which will rub against G7b9's B3 in bar 4 (please check by ear).
- In `flute` bar 3, change G5 to Gb5, or make AB7 an Abmaj7.
- Change CM9 to C3+G3+Bb3+D4+Eb4.

**GRAFFITI GROOVE PATROL — 7.** The A-pedal vibes over i–IV9–VI–V is lovely, and the sax riff matches the bass arpeggios. Mislabelled: E7S (E3+G#3+B3+D4+F4) is E7**b9**, not #9. That's fine in harmonic minor, but the name is wrong. AM7 = A2+C3+E3+G3 is muddy (a minor third at A2).
- Change AM7 to A2+G3+C4+E4.
- Give the sax rhythmic variation in A2 instead of doubling the bass.

**CONCRETE JUNGLE JIVE — 6.5.** The voice-leading is good and the sax line resolves well. Mislabelled: D7S9 (…C4+Eb4) is D7b9. CM7 has a muddy C3–Eb3. ERROR (register): `vibes` reaches G6/F#6 (×6.7), giving roughly 0.18s chipmunk blips.
- Move `vibes` down an octave.
- Change CM7 to C3+G3+Bb3+Eb4.

**TOKYO TOLLBOOTH — 6.** Good drums and a strong scratch section. But the whole tune is an E-minor pedal with no chords, and in A2 the flute and sax collide in the B5/A5 range (sax holds B5 while the flute plays A5–G5).
- Add one harmonic move (e.g. Cmaj7 in bar 3 of the bass).
- In A2, move the sax down an octave.

---

## SIDE D

**TURNSTILE HOP — 7.** Good energy, a correct Dm–Bb–Gm–A7 trumpet hook, and the modulation lands sensibly before the loop. ERROR: `tsStab` adds a fifth and octave to every note, so the A7 chord (A3+C#4+E4+G4) also sounds G#4 (from C#) and D5 (from G), both clashing with the chord.
- Voice the stab A7 as A3+G4 (or A3+E4+G4) and let the bass carry the C#.

**BLOCK PARTY PANIC — 7.** The Latin layering is idiomatic, and the steel-pan hook outlines the chords well. Mislabelled: AM9 and DM9 are plain m7 chords (no 9th). `push()` ghosts the *same* chord on step 15. A push should anticipate the *next* chord. `bpBone` has a second blip (Ab2 after C3, at about 0.36s), which leaks a third-below ghost into the held E7 in bar 4.
- Change each push ghost to the next chord (e.g. bar 3 ends with an E7 ghost).
- Trim `bpBone` to 0.33s.

**TALKBOX TURNPIKE — 6.** The i–bVI–bVII–V7 progression is correct. ERROR (register): the acid bass runs F1 down to C1 (33–44 Hz), where a resonant squelch can't be heard. ERROR (arrangement): the `talk` hook (Bb3–Bb4) sits inside the `saw` stab voicings (F3–Bb4).
- Move `acid` up an octave.
- Move `talk` up an octave (C5–Bb5).

**CROSSFADER CHAOS — 5.** ERROR: `cfPiano` is a minor-chord sample (I measured F-Ab-C). In bar 2, root C4 gives C *minor* against the glock's E5/E6. In bar 4, root B3 gives B minor (D) against glock D#5. ERROR: `sub` bar 4 has D2 against glock D#5. And the push ghosts repeat the current chord.
- In `piano` bar 2, change C4 to E4 (Em over C gives Cmaj7). In bar 4, either use G#3 (B6) or change glock D#5 to D5. Make the sub and glock agree on the v-or-V choice.

**LAST TRAIN LOCO — 5.** The reese bass and harmonica lines are correct (Gm7, Ebmaj7, Cm7, D7). ERROR: in B2 (+2), `brass` is made of sample tokens (`ltBrass^n`), so it stays in G while everything else moves to A, giving a whole-step clash for 8 bars. ERROR: `ltWhistle` is a *major* triad (1, 1.26, 1.5), so G5 sounds B natural over Gm and C5 sounds E natural over Cm. Spectral check: `ltBrass.wav` has almost no G energy (strongest C and A/Ab), so the code's assumption that the unshifted stab is a G chord looks wrong. Verify by ear.
- Make a `brassB2` with each `^n` raised by 2, or make `brass` a pitched pattern with a root.
- In `whistle`, change G5 to Bb5 and C5 to Eb5.

---

## OVERALL

**Strongest:** Get Down Gridlock, Harbour Lights, Late Bus Home (with Dance Floor Dateline and Graffiti Groove Patrol close behind).

**Weakest:** Quiero Volar (two harmonic rhythms at once), Hands Up Highway (three of four bars clash, register pile-up), Crossfader Chaos / Last Train Loco (wrong-quality chord samples, untransposed brass).

**Problems that cut across the whole tape:**
1. **The minor-chord wah sample** causes clashes in 7 tunes (Globe, Skyline, Okada, Hands Up, Go Down, Right Now, plus passing ones). Fixed-chord samples (cfPiano minor, ltWhistle major, tsStab with fifths) are used as if they were single notes.
2. **Patterns reused over different harmony.** A-section parts are dropped into B or B2, and 2-bar loops run over 4-bar changes (Carnival, Okada, Shake It, Quiero Volar, Tide Pool).
3. **Transposition:** 16 of 30 tunes put a +1/+2 key change on the last section, then loop straight back to the home key with no pivot. Turnstile's A2 at least lands before the loop. Transposition also skips sample-token parts and the chops.
4. **Form:** almost every tune is intro/A/B/break/A2/B2, and A and B usually share one 4-bar progression, so contrast comes only from orchestration. Only Globe has an outro. There are almost no endings, band stops or real bridges.
5. **Register and duration:** leads go into octave 6 (Go Down, Dance Floor, Jungle), basses down to octave 0–1 (Turn This Way, Talkbox, Last Train), and several lead lines crowd C5–C6 together. Sustained notes outlast their 0.6–1.6s one-shots. Close minor thirds below E3 make voicings muddy (Rooftop, Patrol, Jungle). Late Bus and Sundown are harmonically identical.
6. **Chops:** the "stair-step" figure (fig 1) climbs a *major* scale with no reference to the key, and it plays in minor tunes (Skyline, U-Bahn, Shake It, Get Down, Rooftop, Turnstile). It's added to the densest final section.

**Top 5 priority changes:**
1. In samples.ts `wahGuitar`, change the 2.378 partial to 3 (a neutral power chord). One line removes most of the wah clashes.
2. In Quiero Volar, make `montuno` and `bass` 4-bar patterns at one chord per bar to match `organ`, `horns` and `flute`.
3. Fix the chord-sample errors: Last Train `brass` in B2 (+2 offset) and the `whistle` notes, the Crossfader `piano` roots in bars 2 and 4 plus glock/sub D vs D#, the Turnstile A7 stab, and the Tide Pool EM7 → D4+G#4+B4.
4. Fix the reused-pattern clashes: Carnival `leadB` and `pad` bar 2, the Okada guitars as 4-bar patterns, Shake It `organ` out of B2, Rooftop flute Gb5, Skyline A7S9 voicing.
5. Re-render `lead`, `sub`, `talk` and `organ` with a sustain stage of about 3s, or retrigger long holds. Move the lines in octave 6 and octaves 0–1 into range. Cut the truck-driver modulations to at most 3 or 4 tunes and give B sections their own changes in a handful of tunes.
