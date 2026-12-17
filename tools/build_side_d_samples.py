#!/usr/bin/env python3
"""
Add the recorded samples for Side D of the Walkman tape (src/audio/tracks4.ts), and the shouts
that give each Side C tune (src/audio/tracks3.ts) words of its own beside its scat. Each of the five
tunes gets a crate of its own: its own voices, its own scratch record, its own break and its own
recorded instruments, so no two tunes on the tape share a vocal or an instrument. All CC0
recordings from freesound.org (each listed as Creative Commons 0 on its freesound page).

  python3 tools/build_side_d_samples.py && python3 tools/encode_samples.py

Same pipeline as build_regional_samples.py: downloads each preview once into tools/.cache, cuts
(vocal phrases at word times from a transcript), trims, fades, normalises, writes mono 16-bit WAVs,
merges manifest.json and CREDITS.md. Loops are cut raw on their bar lines; `shift` pitch-shifts a
loop in semitones without changing its length (ffmpeg rubberband) so that, once the sequencer
re-pitches it to the song's tempo, a guitar lands in the tune's key and a break isn't chipmunked.
"""
import json, os, subprocess, sys, urllib.request
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_regional_samples import cut, write_wav, CACHE, OUT, SR  # noqa: E402

P = 'https://cdn.freesound.org/previews/'
# id: (preview url, title, author)
SOURCES = {
    # Turnstile Hop
    75237: (P + '75/75237_1155432-hq.mp3', 'rock the house 1.wav', 'glennp61'),
    75238: (P + '75/75238_1155432-hq.mp3', 'rock the house 2.wav', 'glennp61'),
    661407: (P + '661/661407_14498354-hq.mp3', 'Dj_Puzzle_Scratch_05.wav', 'SaschaRettberg'),
    615773: (P + '615/615773_13576318-hq.mp3', 'Breakbeats_105BPM_1.wav', 'synxwtf'),
    374161: (P + '374/374161_2475994-hq.mp3', 'Trumpet - sustain - E#5', 'sgossner'),
    # Block Party Panic
    527740: (P + '527/527740_6652872-hq.mp3', 'Hey - Men Shouting together - Jewish Wedding', 'khenshom'),
    653386: (P + '653/653386_2807194-hq.mp3', 'Big Hey', 'letztergeist'),
    509882: (P + '509/509882_9238038-hq.mp3', 'female_shout_01.wav', 'slamaxu'),
    509881: (P + '509/509881_9238038-hq.mp3', 'female_shout_02.wav', 'slamaxu'),
    653024: (P + '653/653024_5657141-hq.mp3', 'woahohoh.wav', 'nharasha'),
    617625: (P + '617/617625_24119-hq.mp3', 'YEAH.mp3', 'johnnypanic'),
    610676: (P + '610/610676_8236910-hq.mp3', 'Scratch 4x.wav', 'LiftPizzas'),
    863446: (P + '863/863446_15176424-hq.mp3', 'Breakbeat Drums 100bpm', 'Robo9418'),
    468909: (P + '468/468909_740212-hq.mp3', 'Multiple trombone blips Ab-C.wav', 'HootOwl'),
    # Talkbox Turnpike
    802511: (P + '802/802511_5287430-hq.mp3', 'Drop it', 'Sadiquecat'),
    802515: (P + '802/802515_5287430-hq.mp3', 'Getup', 'Sadiquecat'),
    802505: (P + '802/802505_5287430-hq.mp3', 'Boom (vocal)', 'Sadiquecat'),
    802528: (P + '802/802528_5287430-hq.mp3', 'Loose control', 'Sadiquecat'),
    802514: (P + '802/802514_5287430-hq.mp3', 'Get ready (multi-take)', 'Sadiquecat'),
    802503: (P + '802/802503_5287430-hq.mp3', 'Bass drop', 'Sadiquecat'),
    802537: (P + '802/802537_5287430-hq.mp3', 'Whoot', 'Sadiquecat'),
    28676: (P + '28/28676_199517-hq.mp3', '57926_Trance-Scratch.wav', 'hello_flowers'),
    28683: (P + '28/28683_199517-hq.mp3', '57934_Indu-Scratch.wav', 'hello_flowers'),
    # Crossfader Chaos
    173572: (P + '173/173572_1785726-hq.mp3', "We Love Drum`n`Bass.mp3", 'Bratok999'),
    345083: (P + '345/345083_1256155-hq.mp3', 'HEY VERY LOW 4.WAV', 'metrostock99'),
    859347: (P + '859/859347_71257-hq.mp3', 'Yelling Eyoh in Empty Parking Garage', 'qubodup'),
    509885: (P + '509/509885_9238038-hq.mp3', 'male_shout_01.wav', 'slamaxu'),
    509884: (P + '509/509884_9238038-hq.mp3', 'male_shout_02.wav', 'slamaxu'),
    751099: (P + '751/751099_15652019-hq.mp3', 'fast_rumbling_scratch_4', 'PuzzleAndy'),
    751126: (P + '751/751126_15652019-hq.mp3', 'slow_rumbling_scratch_5', 'PuzzleAndy'),
    678304: (P + '678/678304_14784311-hq.mp3', '95.011bpm hiphop break', 'msx2plus'),
    483627: (P + '483/483627_5674468-hq.mp3', 'Funk guitar loop 110 bpm.wav', 'josefpres'),
    528025: (P + '528/528025_8033171-hq.mp3', 'Fm - Piano Chord', 'blakengouda'),
    # Last Train Loco
    400630: (P + '400/400630_4385633-hq.mp3', '"Kick It!" DJ Vocal Samples (Young Adult Male)', 'jackieAZ'),
    345431: (P + '345/345431_4038846-hq.mp3', 'Male_Heyyy_01', 'Artmasterrich'),
    345424: (P + '345/345424_4038846-hq.mp3', 'Male_Yeah_02', 'Artmasterrich'),
    345468: (P + '345/345468_4038846-hq.mp3', 'Male_OK_02', 'Artmasterrich'),
    607040: (P + '607/607040_3821119-hq.mp3', 'scratch-011.wav', 'primoferal'),
    151822: (P + '151/151822_1587289-hq.mp3', 'Scratch Sample', 'templeofhades'),
    256901: (P + '256/256901_331583-hq.mp3', 'nicks breakbeat #2', 'druidbloke'),
    214298: (P + '214/214298_2296865-hq.mp3', 'HarmonicaB4.wav', 'deleted_user_2296865'),
    730339: (P + '730/730339_14744438-hq.mp3', 'Old School Brass Stab', 'SirCartaux'),
    # Side C's shouts, a voice per tune
    529843: (P + '529/529843_10761583-hq.mp3', 'Ready Set Go! (male)', 'dastudiospr'),
    389182: (P + '389/389182_7268131-hq.mp3', 'Male Voice - Alright.wav', 'akennedybrewer'),
    638130: (P + '638/638130_14062589-hq.mp3', 'Woo noise', 'yes2022'),
    818910: (P + '818/818910_5287430-hq.mp3', 'Surfer dude - alright dude', 'Sadiquecat'),
    345087: (P + '345/345087_1256155-hq.mp3', 'YEAAAUH RASP NORMAL TONE.WAV', 'metrostock99'),
    215341: (P + '215/215341_950925-hq.mp3', 'woo.wav', 'Reitanna'),
    704176: (P + '704/704176_6893335-hq.mp3', 'Young man saying "right from the get go"', 'magicjoshua'),
    794477: (P + '794/794477_17081855-hq.mp3', 'UFO-Type Vocal - "Drop The Beat!"', 'WatermelonDreams'),
    794479: (P + '794/794479_17081855-hq.mp3', 'UFO-Type Vocal - "Oh Wow!"', 'WatermelonDreams'),
    794480: (P + '794/794480_17081855-hq.mp3', 'UFO-Type Vocal - "Ooh Baby!"', 'WatermelonDreams'),
    818149: (P + '818/818149_5287430-hq.mp3', 'Sadiquecat MKE600 - Greetings - Yo', 'Sadiquecat'),
    794478: (P + '794/794478_17081855-hq.mp3', 'UFO-Type Vocal - "Lalala"', 'WatermelonDreams'),
    794482: (P + '794/794482_17081855-hq.mp3', "Weird Girl Vocal FX - ''Ahhhh''", 'WatermelonDreams'),
    794484: (P + '794/794484_17081855-hq.mp3', 'Weird Girl Vocal FX - "Eeehhh!"', 'WatermelonDreams'),
    794486: (P + '794/794486_17081855-hq.mp3', 'Weird Girl Vocal FX - "IIIHHH!"', 'WatermelonDreams'),
    730085: (P + '730/730085_9839964-hq.mp3', 'yuhhh', 'harrisonlace'),
    563387: (P + '563/563387_2019171-hq.mp3', 'Woop.wav', 'BaDoink'),
    363588: (P + '363/363588_6695178-hq.mp3', 'young boy saying Hey clearly', 'SkyRaeVoicing'),
    648637: (P + '648/648637_13567167-hq.mp3', 'Cute Anime Girl "Okay" Sound Effect', 'DarkNightPrincess'),
    180723: (P + '180/180723_1092201-hq.mp3', 'go2.wav', 'jerrarjombler'),
}

# Kenney's "Voiceover Pack" and "Voiceover Pack: Fighter" (CC0, https://kenney.nl/assets/voiceover-pack
# and https://kenney.nl/assets/voiceover-pack-fighter): download both and unzip them into
# tools/.cache/kenney/voiceover-pack and tools/.cache/kenney/voiceover-pack-fighter.
KENNEY = '- "Voiceover Pack" and "Voiceover Pack: Fighter" by Kenney (CC0) — https://kenney.nl/assets/series:Voiceover'
M, F, X = 'kenney:voiceover-pack/Male/', 'kenney:voiceover-pack/Female/', 'kenney:voiceover-pack-fighter/Audio/'

# name: (source id, start s, end s, options); root = MIDI note of a pitched sample
CUTS = {
    # ---- Turnstile Hop: glennp61's DJ lines, SaschaRettberg's scratch record, synxwtf's break, a trumpet
    'tsRock':     (75237, 0.0, 1.36, {}),
    'tsRaise':    (75237, 1.60, 2.40, {}),
    'tsHottest':  (75237, 3.55, 4.40, {}),
    'tsSmokin':   (75237, 4.88, 6.60, {'fadeOut': 0.15}),
    'tsHereItIs': (75238, 2.48, 3.50, {}),
    'tsGetThere': (75238, 6.36, 7.50, {}),
    'tsScr1':     (661407, 0.06, 0.28, {}),
    'tsScr2':     (661407, 0.55, 0.83, {}),
    'tsScr3':     (661407, 1.02, 1.16, {}),
    'tsScr4':     (661407, 1.36, 1.87, {}),
    'tsScr5':     (661407, 1.86, 2.18, {}),
    'tsBrk':      (615773, 0.0, 4 * 4 * 60 / 105, {'raw': True, 'shift': -4.3}),
    'tsTrumpet':  (374161, 0.0, 1.9, {'root': 77, 'fadeOut': 0.35}),
    # ---- Block Party Panic: a party's shouts, LiftPizzas's scratches, Robo9418's break, trombone
    'bpHeyCrowd': (527740, 0.0, 0.64, {}),
    'bpBigHey':   (653386, 0.0, 0.95, {'fadeOut': 0.2}),
    'bpOw':       (509882, 0.0, 0.6, {}),
    'bpAhh':      (509881, 0.0, 1.15, {'fadeOut': 0.25}),
    'bpWoah':     (653024, 0.0, 1.31, {'fadeOut': 0.2}),
    'bpYeah':     (617625, 0.0, 0.37, {}),
    'bpScr1':     (610676, 0.11, 0.50, {}),
    'bpScr2':     (610676, 0.49, 0.68, {}),
    'bpScr3':     (610676, 1.30, 1.88, {}),
    'bpScr4':     (610676, 2.65, 3.18, {}),
    'bpBrk':      (863446, 0.0, 4 * 4 * 60 / 100, {'raw': True, 'shift': -4.25}),
    'bpBone':     (468909, 0.12, 1.1, {'root': 48, 'fadeOut': 0.15}),
    # ---- Talkbox Turnpike: the Sadiquecat shouts no other tune uses, hello_flowers's scratches
    'tbDropIt':   (802511, 0.0, 0.56, {}),
    'tbGetUp':    (802515, 0.0, 0.33, {}),
    'tbBoom':     (802505, 0.0, 0.48, {}),
    'tbLose':     (802528, 0.0, 0.9, {}),
    'tbGetReady': (802514, 0.0, 0.78, {}),
    'tbBassDrop': (802503, 0.0, 0.8, {}),
    'tbWhoot':    (802537, 0.0, 0.59, {}),
    'tbScr1':     (28683, 0.0, 0.66, {}),
    'tbScr2':     (28676, 0.0, 0.5, {}),
    'tbScr3':     (28676, 1.0, 1.5, {}),
    'tbScr4':     (28676, 2.0, 2.7, {}),
    # ---- Crossfader Chaos: Bratok999, metrostock99, qubodup and slamaxu's shouts, PuzzleAndy's
    #      scratches, msx2plus's break, josefpres's funk guitar, a piano chord
    'cfDnb':      (173572, 0.0, 1.62, {}),
    'cfHurry':    (345083, 0.0, 0.57, {}),
    'cfEyoh':     (859347, 0.0, 1.3, {'fadeOut': 0.3}),
    'cfWho':      (509885, 0.0, 0.5, {}),
    'cfAh':       (509884, 0.0, 0.5, {}),
    'cfScr1':     (751099, 0.0, 0.95, {}),
    'cfScr2':     (751126, 3.10, 4.13, {}),
    'cfScr3':     (751126, 4.12, 4.46, {}),
    'cfScr4':     (751126, 4.50, 4.81, {}),
    'cfScr5':     (751126, 4.90, 5.28, {}),
    'cfScr6':     (751126, 0.10, 1.20, {}),
    'cfBrk':      (678304, 0.0, 4 * 60 / 95.011, {'raw': True, 'shift': -5.8}),
    'cfGtr':      (483627, 0.0, 4 * 4 * 60 / 110, {'raw': True, 'shift': -6.27}),
    'cfPiano':    (528025, 0.0, 2.0, {'root': 65, 'fadeOut': 0.4}),
    # ---- Last Train Loco: jackieAZ's "kick it" takes, Artmasterrich's shouts, primoferal and
    #      templeofhades's scratches, druidbloke's break, a harmonica, an old-school brass stab
    'ltKickIt1':  (400630, 0.0, 0.55, {}),
    'ltKickIt2':  (400630, 0.80, 1.75, {}),
    'ltKickIt3':  (400630, 2.18, 3.30, {}),
    'ltHey':      (345431, 0.0, 0.81, {}),
    'ltYeah':     (345424, 0.0, 0.56, {}),
    'ltOk':       (345468, 0.0, 0.53, {}),
    'ltScr1':     (607040, 0.0, 0.33, {}),
    'ltScr2':     (151822, 0.0, 0.18, {}),
    'ltScr3':     (151822, 0.23, 0.35, {}),
    'ltScr4':     (151822, 0.56, 0.92, {}),
    'ltScr5':     (151822, 1.19, 1.58, {}),
    'ltBrk':      (256901, 0.0, 4 * 4 * 60 / 120, {'raw': True, 'shift': -3.2}),
    'ltHarp':     (214298, 0.05, 2.2, {'root': 70.86, 'fadeOut': 0.35}),
    'ltBrass':    (730339, 0.0, 0.27, {}),
    # ---- Side C: Sneaker Scramble, Rooftop Reckoning, Graffiti Groove Patrol, Concrete Jungle Jive,
    #      Tokyo Tollbooth
    'snReady':    (529843, 0.0, 1.45, {}),
    'rfAlright':  (389182, 0.0, 0.83, {}),
    'rfWhee':     (638130, 0.0, 0.95, {'fadeOut': 0.2}),
    'ptDude':     (818910, 0.0, 0.78, {}),
    'ptYeah':     (345087, 0.0, 0.9, {'fadeOut': 0.2}),
    'jgWoo':      (215341, 0.0, 0.6, {}),
    'jgGetGo':    (704176, 0.0, 1.3, {}),
    'ptDropBeat': (794477, 0.0, 1.52, {'fadeOut': 0.15}),
    'ptOhWow':    (794479, 0.0, 1.8, {'fadeOut': 0.2}),
    'ptYo':       (818149, 0.0, 0.4, {}),
    'jgOohBaby':  (794480, 0.0, 1.68, {'fadeOut': 0.2}),
    'jgHey':      (363588, 0.2, 0.5, {}),
    # chop fodder for older tunes whose voices are shared with other tunes
    'cvLalala':   (794478, 0.0, 2.99, {'fadeOut': 0.2}),
    'sdAhh':      (794482, 0.26, 1.86, {'fadeOut': 0.3}),
    'okEeh':      (794484, 0.37, 1.9, {'fadeOut': 0.3}),
    'skIhh':      (794486, 0.34, 1.89, {'fadeOut': 0.3}),
    'sdYuh':      (730085, 0.0, 0.69, {'fadeOut': 0.1}),
    'okWoop':     (563387, 0.0, 0.37, {}),
    'tlOkay':     (648637, 0.0, 0.7, {}),
    'tlGo':       (180723, 0.0, 0.5, {}),
    # Kenney's voices: the male one for Sneaker Scramble, the female for Rooftop Reckoning, the
    # fighting-game announcer for Tokyo Tollbooth
    'snGoGoGo':   (M + 'war_go_go_go', 0.0, 1.0, {}),
    'snHurry':    (M + 'hurry_up', 0.0, 0.7, {}),
    'snGetDown':  (M + 'war_get_down', 0.0, 0.86, {}),
    'snLookOut':  (M + 'war_look_out', 0.0, 0.62, {}),
    'snOne':      (M + '1', 0.0, 0.66, {}),
    'snTwo':      (M + '2', 0.0, 0.64, {}),
    'snThree':    (M + '3', 0.0, 0.78, {}),
    'snFour':     (M + '4', 0.0, 0.75, {}),
    'rfLevelUp':  (F + 'level_up', 0.0, 0.79, {}),
    'rfPowerUp':  (F + 'power_up', 0.0, 0.77, {}),
    'rfHighscore': (F + 'new_highscore', 0.0, 1.14, {}),
    'rfGo':       (F + 'go', 0.0, 0.6, {}),
    'rfWatch':    (F + 'war_watch_my_back', 0.0, 0.88, {}),
    'tlCombo':    (X + 'combo', 0.0, 1.17, {'fadeOut': 0.2}),
    'tlBreaker':  (X + 'combo_breaker', 0.0, 1.6, {'fadeOut': 0.2}),
    'tlReady':    (X + 'ready', 0.0, 1.04, {'fadeOut': 0.2}),
    'tlBegin':    (X + 'begin', 0.0, 1.23, {'fadeOut': 0.2}),
    'tlWinner':   (X + 'winner', 0.0, 1.43, {'fadeOut': 0.2}),
    'tlPlayer1':  (X + 'player_1', 0.0, 1.34, {'fadeOut': 0.2}),
    'tlPrepare':  (X + 'prepare_yourself', 0.0, 1.7, {'fadeOut': 0.2}),
}


def fetch(i):
    if isinstance(i, str):
        # a line from Kenney's CC0 voiceover packs (unzipped into tools/.cache/kenney, see KENNEY)
        path = os.path.join(CACHE, 'kenney', i.split(':', 1)[1] + '.ogg')
        raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                             check=True, capture_output=True).stdout
        return np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    os.makedirs(CACHE, exist_ok=True)
    mp3 = os.path.join(CACHE, f'{i}.mp3')
    if not os.path.exists(mp3) or os.path.getsize(mp3) == 0:
        print('download', i)
        open(mp3, 'wb').write(urllib.request.urlopen(SOURCES[i][0], timeout=60).read())
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', mp3, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def shift(seg, semis):
    """pitch-shift by `semis` semitones keeping the length (so the loop still sits on its bars)"""
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f64le', '-ar', str(SR), '-ac', '1', '-i', '-',
                        '-af', f'rubberband=pitch={2 ** (semis / 12):.6f}:transients=crisp', '-f', 'f64le', '-'],
                       input=seg.astype('<f8').tobytes(), check=True, capture_output=True).stdout
    out = np.frombuffer(r, dtype='<f8').copy()
    n = len(seg)
    return out[:n] if len(out) >= n else np.concatenate([out, np.zeros(n - len(out))])


def main():
    mpath = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(mpath))
    cache = {}
    for name, (sid, a, b, opt) in CUTS.items():
        if sid not in cache: cache[sid] = fetch(sid)
        if opt.get('raw'):
            seg = cache[sid][int(a * SR):int(b * SR)].copy()
            if len(seg) < int((b - a) * SR): seg = np.concatenate([seg, np.zeros(int((b - a) * SR) - len(seg))])
            if opt.get('shift'): seg = shift(seg, opt['shift'])
            seg *= 0.89 / max(1e-9, np.abs(seg).max())
        else:
            seg = cut(cache[sid], a, b, opt)
        write_wav(os.path.join(OUT, f'{name}.wav'), seg)
        entry = {'file': f'{name}.wav', 'dur': round(len(seg) / SR, 3)}
        if 'root' in opt: entry['root'] = opt['root']
        manifest[name] = entry
        print(f'{name:11s} {entry["dur"]:.2f}s')
    json.dump(manifest, open(mpath, 'w'), indent=1)
    open(mpath, 'a').write('\n')
    cpath = os.path.join(OUT, 'CREDITS.md')
    credits = open(cpath).read()
    if KENNEY not in credits: credits = credits.rstrip('\n') + '\n' + KENNEY + '\n'
    for sid, (_, title, author) in SOURCES.items():
        line = f'- "{title}" by {author} — https://freesound.org/s/{sid}/'
        if f'/s/{sid}/' not in credits: credits = credits.rstrip('\n') + '\n' + line + '\n'
    open(cpath, 'w').write(credits)


if __name__ == '__main__':
    main()
