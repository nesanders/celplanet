CEL PLANET WALKMAN: review by a Naganuma fan

I read all four track files, chops.ts, the sequencer's slice and stutter code, and the Side C/D sample builders. Two engine facts change how a lot of this sounds:

- **Gated loops.** A slice token followed by `.` plays for only one 16th. So `sl()` in tracks3.ts and the Crossfader `gtr` (`0 . 1 . 2 .`) cut every eighth-note slice in half. The "straight" wah and guitar loops on Side C come out as a 50%-duty stutter, not a groove.
- **Smeared chops.** The `vox` channel sends 0.22 to a dotted-eighth delay, so the gated 32nd chops get smeared.

SIDE A

1. GLOBE TROTTIN' — 7/10. Real break chopping (`brkA` bar 2 `14~2 15~4`, `brkB` jumps), slap bass, scratches and a stutter-packed `voxBreak`: the most JSR thing on Side A. `wahA` is a one-note pulse, and `voxA`/`voxB` fire one word per bar, so the hook never repeats.
   - Turn `voxA` bar 2 into a call and response: `heyF . heyF@2 heyF@2 . . letsgo! . . . heyF~4 . . . yeah^5 .`
   - In `brkA` bar 1, swap slices 6-7 for `4 4~2` and end on `15~4`.

2. SKYLINE SPRINT — 5/10. Clean four-on-the-floor electro funk with a decent brass `hook`, but no break, the `wah` is the same D3 sixteen times, and the intro plus build is 8 bars of waiting. Rigid.
   - Add `brkFunk` (gain 0.5) to A/B with a chopped grid.
   - Rewrite `wah` with rests and octave jumps (`D3 . D4? D3 . . F3 .`…).
   - Cut the intro to 2 bars.

3. CONCRETE CARNIVAL — 6/10. Dense batucada: `tam`, `cuica`, `whistle`, `crowd`. It has collage energy, and the `brassA` riff is catchy. The `bateria` break is all percussion with no vocal hits.
   - Put a stuttered `heyHey~4 . . . heyHey^5@2 heyHey^7@2` figure into `bateria`.
   - Add a 4-bar `brkFunk` layer under `B`.

4. LATE BUS HOME — 4/10. A nice lo-fi Rhodes loop, but the `brk` is two isolated hits a bar, `vox` hits four times in 8 bars, and at 88 BPM you can't skate to it. This is study music.
   - Fill `brk` (`0 1 2 . 4 . 6 7 8 . 10 . 12 13 14~2 .`).
   - Add a chopped Rhodes stab pattern, or move it up to 96.

5. TIDE POOL TRICKS — 6/10. Taiko over a full `brkFunk` run, a koto arpeggio, and "ichi ni san / yatta" shouts: fun and very Japan-stage. `brk` bar 1 is just slices 0-15 played in order, and the `shaku` hook is slow against 138 BPM.
   - Chop `brk` bar 1 (`0 1 0 1 4 5 4~2 .`…).
   - Add `hai@1 hai@1 hai^5@2` stabs on the 4-and of every second bar in `vox`.

6. MILE HIGH RIOT — 7/10. Big beat with orch hits, a `scratch` section, and `voxDrop`'s 16-step `heyF~4` machine gun, which is the most Naganuma moment on Side A. But `brk` plays only even slices (`0 . 2 . 4`), so the ghost notes are gone. `B` has no vocals, and its `scr` is copied verbatim into RIGHT NOW RAMPAGE.
   - Play the odd slices in `brk` bar 2.
   - Add `vox` to `B`.
   - Write a new `scr` pattern.

7. SOUK SHUFFLE — 5/10. Distinctive: Hijaz oud, ney and darbuka. But the groove is sluggish at 104, and `brk` only appears in B at gain 0.6.
   - Make `chant` a rhythmic chop: `chant@2 . chant@2 . chant~4`.
   - Raise `brk` to 0.8.
   - Raise the BPM to 112.

8. U-BAHN UNION — 4/10. Generic four-on-the-floor with swing 0. The "acid" is the slap sample with no filter movement, so it plays as a busy slap line, not acid. No personality.
   - Set swing to 0.08.
   - Replace the `count1234` one-shot with a chopped `count1234@2 . count1234>25@2 . count1234>50@2`.
   - Give `acid` accent variety: put `?` on a third of its notes.

9. OKADA RUSH — 6/10. The interlocking `gtrA`/kalimba and the djembe slaps sound genuinely polyrhythmic, and the horn riff is good. Vocals are sparse, and the `percussion` section has no bass, so energy dips.
   - Add `bass` to `percussion`.
   - Stack `okWoop` chops on the off-beats in `C`.

10. HARBOUR LIGHTS — 5/10. Pleasant city pop: octave slap bass and a sweet `hook`. But it's background music, there's no break, and the B2 +1 key change is a truck-driver cliché.
    - Drop the `transpose: 1`.
    - Turn the `bridge` into a stop-time bar with `oohBaby` stutters.

SIDE B

11. SHAKE IT EXPRESS — 6/10. The 2-bar `clav` riff and cowbell slap, and the talk box is fun. But "shakeIt" is said once and left alone, the clav repeats unchanged for 8 bars, and the `break` is just kick and clav.
    - In `vox` bar 2: `shakeIt@2 . shakeIt@2 . shakeIt~4 . . . dropFloor^-3 . . .`.
    - Write a bar-4 variation of `clav`.

12. HANDS UP HIGHWAY — 5/10. Competent disco funk: octave bass and string lines. Mainstream, with nothing broken or chopped.
    - In `fill` bar 8, cut everything but `handsUp~4 handsUp^5~4`.
    - Add a 2-bar `gtr` variation with rests.

13. ABOUT TO GO DOWN — 4/10. A lowrider mood piece. `brk` runs straight and unchopped at gain 0.55, and the `whine` notes last whole bars. Wrong energy for a skate game.
    - Chop `brk` bar 2 (`12~2 . 14~4`).
    - Shorten the `whine` notes.
    - Double-time the hats.

14. QUIERO VOLAR — 6/10. Montuno, clave and an 8-bar `descarga` without kick: playful and Latin, and it suits the tape. The "montuno" is on the Rhodes (`ep`), which softens it.
    - Chop the hook in `voxB`: `quieroVolar@3 . quieroVolar@3 . quieroVolar^5@2 quieroVolar^7@2`.
    - Move `montuno` to the `clav` or `organ` sample for bite.

15. TURN THIS WAY — 5/10. Stiff Minneapolis feel: straight 16th hats and synth brass. `bass` bar 2 drops to `Bb0`, which disappears on small speakers.
    - Raise `Bb0` to `Bb1`.
    - Add ghosts (`o`) to `hat`.
    - In the `break`, stutter `turnThisWay>40@2` on the 16ths.

16. GET DOWN GRIDLOCK — 7/10. Best groove on Side B: the `ghost` snare grid, the chicken-scratch `gtr` and on-the-one `bass`. The kick/gtr/vox `break` is good. But the 2-bar bass and horn loops cycle unchanged for 8 bars, and no break sample is used.
    - Add a quiet `brkFunk` layer chopped from slices 4-7.
    - Write a bar-8 horn variation.
    - In `voxBreak`: `getDown@2 getDown@2 . getDown~4`.

17. FEEL THE BASS — 5/10. Electro boogie with talk box and vocoder `pad`. Swing 0.03 makes it mechanical, and the `arp` is wallpaper.
    - Set swing to 0.1.
    - Give `arp` rests on beats 3 and 4 every second bar.
    - Chop `feelBass` in `drop`.

18. DANCE FLOOR DATELINE — 4/10. Generic boogie disco. `lead` sits at Eb6-G6 and will be shrill on top of strings at G5. Nothing is chopped or surprising.
    - Drop `lead` an octave.
    - Replace the `breakdown` with conga plus a `danceFloor` stair-step chop.

19. RIGHT NOW RAMPAGE — 7/10. Funk breaks at 136: `brk` jumps to slices 16-22, `rightNow~2` and `goCrazy~4` stutter, there's a scratch section. Close to the target. The straight 16th `hat` is stiff, there's no melodic hook, and `scr` is cloned from Riot.
    - Give the hats an accent shape (`x o x x`…).
    - Add a 4-bar wah or organ hook in B.
    - Write new scratch rhythms.

20. RIGHT ON, SUNDOWN — 4/10. Lovely slow soul, but 90 BPM with an erhu lead (the same lead sound as Harbour Lights) is a cooldown track.
    - Accept it as the tape's ballad and keep only one such tune, or double-time the `hat`/`rim` and chop `soulA` in the `bridge`.

SIDE C ("jet set breaks", which have no breaks)

21. SNEAKER SCRAMBLE — 6/10. The rubbery `upbass` line and the `wahChop` stutters are right. But there is no breakbeat at all (the `bbKick`/`bbSnare` one-shots stand in for one), `sl()` gates the loop, there's no B2, and A2 drops `wahChop`.
    - Add a chopped break.
    - Change `sl()` to emit `n -` for the unchopped loop.
    - Put `wahChop` on bars 7-8 of A2.
    - Scat in bar 4: `scat3@2 scat3@2 . scat4~4`.

22. ROOFTOP RECKONING — 5/10. Nice vibes and flute hooks over the 808. But the song is only 28 bars, so it loops after about 56 seconds. There's no break, and 5-note `keys` chords at C3 muddy the 808.
    - Add a 4-bar `break` (`gtrChop` + `scat` + `cut`).
    - Voice `keys` an octave up and drop the 9ths.

23. GRAFFITI GROOVE PATROL — 5/10. The best scat call and response on the tape and a strong 4-bar `sax` riff. But there is no guitar loop and no break, `clap` is actually `rimS`, and the `AM7` voicing sits at A2-G3 right on top of the bass.
    - Add a `wahLoop` chop: the loop pitched up via srcBpm to 126 is fine.
    - Raise `keys` an octave.
    - Add a real clap sample.

24. CONCRETE JUNGLE JIVE — 4/10. Late Bus Home again, with sax. It's 96 BPM, has no loop, and nothing jumps.
    - Use the unused `yeahA/B/C` cuts (built but never played).
    - Add a half-time-to-double-time switch in B with `hat` at 16ths and `scratchC~4` stabs.

25. TOKYO TOLLBOOTH — 7/10. Best on Side C: both wah loops, flute vs sax, and a real `scratch` solo section. `wahMix` is only 2 bars. The flute peaks at E6, and the shared Sneaker loop makes the two tunes sound like siblings.
    - Lower `flute` bars 1-2 an octave.
    - Extend `wahMix` to 4 bars with `~4` stutters on slices 7 and 15.

SIDE D

26. TURNSTILE HOP — 7/10. The FM octave bass, the `hit` machine gun in bar 4, rave stabs, a trumpet hook and "rock the house". But `brk` bars 1-3 play straight, so the "chopped break" is mostly an unchopped loop.
    - Rewrite `brk` bars 2-3 with jumps (`16 17 16 17 24 25 20~2 .`…).
    - Make `tsRock` a hook: `tsRock@2 . tsRock@2 . tsRock~4 . . .` every 2 bars.

27. BLOCK PARTY PANIC — 8/10. The most "Let Mom Sleep" thing here: bongos, timbales, güiro, crowd shouts, a steel pan hook and a bouncing pluck bass, with real collage chaos. `brk` at gain 0.6 hides under `bpKick` at 0.95, and `B` drops `vox`.
    - Raise `brk` to 0.8 and lower `kick` to 0.8.
    - Add a stutter `60~4 61~4` in `brk` bar 4.
    - In `B`, alternate `bpHeyCrowd` with `bpOw^5@2`.

28. TALKBOX TURNPIKE — 6/10. Full-tilt fun with acid 16ths and zaps, but it has no break at all and the talk box at C4-Ab4 will be masked by the `saw` stabs. It's electro, not JSR.
    - Add a sped-up break layer.
    - Move `talk` up an octave.
    - In `cut`, stutter `tbGetUp^n` up a scale.

29. CROSSFADER CHAOS — 7/10 (would be 8). Scratches `answer` the shouts in the open bars: real Naganuma conversation. But there are harmony bugs. `cfPiano` is a minor chord, so `push('C4')` gives C minor (Eb) against the glock's C6-G5-E5 and the sub's C, and bar 4 `B3` gives B minor against the glock's D#5. `brk` at gain 0.4 is inaudible, and `gtr` is gated.
    - Shift those two bars to major chords, or change the glock to Eb and D.
    - Raise `brk` to 0.65.
    - Play `gtr` as `n -`.

30. LAST TRAIN LOCO — 7/10. A 172 gallop with reese bass, harmonica and steam whistle; the energy is great. `ltBrass` is one recorded chord pushed by `^n`, so if it's minor, bar 4 (`^7`, D) fights the bass `F#2`. `B` has no vocals, and "kick it" only shows up in the intro and B2.
    - Check the chord quality, and use `^7` only on the bass's D-minor bars.
    - Put `kickit` into `B` as a call and response with `ltScr2`.

OVERALL

**Best 3:** BLOCK PARTY PANIC, CROSSFADER CHAOS (once the clash is fixed), RIGHT NOW RAMPAGE. GLOBE TROTTIN' and MILE HIGH RIOT are close behind.

**Weakest 3:** LATE BUS HOME, DANCE FLOOR DATELINE, CONCRETE JUNGLE JIVE. ABOUT TO GO DOWN and RIGHT ON, SUNDOWN are close behind.

**Cross-cutting problems**

- **Vocals are punctuation, not hooks.** Nearly every `vox` pattern is one word on a downbeat followed by 15 rests. Naganuma hooks are rhythmic, repeated, chopped phrases you can chant along to.
- **Chops are a template.** chops.ts has 5 figures recycled across 30 tunes, about 6 each. They only play in breaks and the last section, through a dotted-eighth delay.
- **Side C has no breakbeats.** That's the side that's supposed to be the JSR tribute. All five tunes share one drum kit and one scat source, and Sneaker and Tollbooth share the wah loop.
- **Loop gating.** The `n .` slice grids play every slice for a 16th only.
- **Structural sameness.** Almost every tune is intro 4 / A 8 / B 8 / break 4 / A2 8 / B2 8 with a +1/+2 key change. Patterns are 2-4 bars looped with no variation, the only fill is `at(7, 8, …)`, and songs loop after 60-90 seconds.
- **Tempo and mix.** About eight tunes on Sides A and B sit at 88-112 BPM, too slow to skate to. Breaks are under-gained under programmed kicks, and several leads sit in extreme registers.
- **Pattern reuse.** The Riot and Rampage `scr` patterns are identical.

**Top 5 priorities**

1. Rewrite every `vox`/`voxB` as a 1-2 bar rhythmic hook with gated repeats and pitch steps (`word@2 . word@2 . word~4 . word^5@2 word^7@2`), present in the A/B sections, not just breaks.
2. Source a break for Side C (add it to `build_hiphop_samples.py`) and chop it in all five tunes. Use the unused `yeahA-C` cuts.
3. Fix the gating: make `sl()` and the straight loop grids use `-` holds, and save `.`-gating for deliberate chop bars.
4. Kill the formula: replace the B2 key changes with stop-time or drop bars, write bar-8 variations for bass, horns and guitar, and stretch the short Side C songs to 40+ bars.
5. Expand `FIGURES` to roughly 15 so no tune shares a chop figure, send chops dry (a per-pattern delay override), and fix the Crossfader and Last Train chord-quality clashes.
