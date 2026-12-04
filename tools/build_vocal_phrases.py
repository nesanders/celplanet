#!/usr/bin/env python3
"""
Add the sentence-length vocal phrases ("Come on, shake it off, come with me", "Drop it to the floor
after the three and four", "Party people, put your hands up"…) used by the second Walkman tape.
All CC0 recordings from freesound.org.

  python3 tools/build_vocal_phrases.py

Same pipeline as build_regional_samples.py: downloads each preview once into tools/.cache, cuts
the phrase out of the take (start/end found from a word-timed transcript), trims silence, fades and
normalises, writes mono 16-bit WAVs and merges manifest.json and CREDITS.md. Every source was
checked to be CC0 on its freesound page.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_regional_samples as B

SOURCES = {
    802507: ('https://cdn.freesound.org/previews/802/802507_5287430-hq.mp3', 'Comon shake it off come with me', 'Sadiquecat'),
    802510: ('https://cdn.freesound.org/previews/802/802510_5287430-hq.mp3', 'Drop it to the floor after the three and four', 'Sadiquecat'),
    802523: ('https://cdn.freesound.org/previews/802/802523_5287430-hq.mp3', 'Its about to go down', 'Sadiquecat'),
    802529: ('https://cdn.freesound.org/previews/802/802529_5287430-hq.mp3', 'Make some noise', 'Sadiquecat'),
    802533: ('https://cdn.freesound.org/previews/802/802533_5287430-hq.mp3', 'One more time', 'Sadiquecat'),
    802506: ('https://cdn.freesound.org/previews/802/802506_5287430-hq.mp3', 'Bring it back', 'Sadiquecat'),
    802513: ('https://cdn.freesound.org/previews/802/802513_5287430-hq.mp3', 'Feel the bass', 'Sadiquecat'),
    802500: ('https://cdn.freesound.org/previews/802/802500_5287430-hq.mp3', 'Are you ready (readee)', 'Sadiquecat'),
    802527: ('https://cdn.freesound.org/previews/802/802527_5287430-hq.mp3', 'Lets ride', 'Sadiquecat'),
    802539: ('https://cdn.freesound.org/previews/802/802539_5287430-hq.mp3', 'turn it up', 'Sadiquecat'),
    802517: ('https://cdn.freesound.org/previews/802/802517_5287430-hq.mp3', 'Hold up', 'Sadiquecat'),
    802535: ('https://cdn.freesound.org/previews/802/802535_5287430-hq.mp3', 'Wait for it', 'Sadiquecat'),
    802516: ('https://cdn.freesound.org/previews/802/802516_5287430-hq.mp3', 'Go crazy', 'Sadiquecat'),
    802534: ('https://cdn.freesound.org/previews/802/802534_5287430-hq.mp3', 'Right now', 'Sadiquecat'),
    802524: ('https://cdn.freesound.org/previews/802/802524_5287430-hq.mp3', 'Lets get it', 'Sadiquecat'),
    216534: ('https://cdn.freesound.org/previews/216/216534_1038806-hq.mp3', 'Party People, Put You Hands Up For DJ DaLexus', 'unfa'),
    427418: ('https://cdn.freesound.org/previews/427/427418_8082093-hq.mp3', 'Get Down', 'thef1like'),
    835681: ('https://cdn.freesound.org/previews/835/835681_15551003-hq.mp3', 'Acapella Spanish Latin America Vocal Sample-89 bpm', 'Billyguiro'),
    436453: ('https://cdn.freesound.org/previews/436/436453_7048224-hq.mp3', 'DJ drops - dj strawbs.wav', 'ellenmentor'),
    701671: ('https://cdn.freesound.org/previews/701/701671_340588-hq.mp3', 'BOBARA 2, CHORUSED.wav', 'beautifuldaymonster1968'),
    264881: ('https://cdn.freesound.org/previews/264/264881_4833715-hq.mp3', 'Male announcer', 'scotcampbell'),
}

# name: (source id, start s, end s, options) — the words each one says are in the comment
CUTS = {
    'shakeIt':     (802507, 0.0, 2.04, {'fadeOut': 0.06}),    # come on, shake it off, come with me
    'dropFloor':   (802510, 0.0, 2.85, {'fadeOut': 0.08}),    # drop it to the floor after the three and four
    'goDown':      (802523, 0.0, 2.14, {'fadeOut': 0.08}),    # it's about to go down
    'makeNoise':   (802529, 0.0, 1.17, {'fadeOut': 0.06}),    # make some noise
    'oneMore':     (802533, 0.0, 0.87, {}),                   # one more time
    'bringBack':   (802506, 0.0, 0.98, {}),                   # bring it back
    'feelBass':    (802513, 0.0, 1.49, {'fadeOut': 0.06}),    # feel the bass
    'ready':       (802500, 0.0, 1.22, {'fadeOut': 0.06}),    # are you ready
    'letsRide':    (802527, 0.0, 1.14, {}),                   # let's ride
    'turnUp':      (802539, 0.0, 0.45, {}),                   # turn it up
    'holdUp':      (802517, 0.0, 0.64, {}),                   # hold up
    'waitForIt':   (802535, 0.0, 0.91, {}),                   # wait for it
    'goCrazy':     (802516, 0.0, 0.93, {}),                   # go crazy
    'rightNow':    (802534, 0.0, 0.90, {}),                   # right now
    'letsGetIt':   (802524, 0.0, 0.68, {}),                   # let's get it
    'handsUp':     (216534, 9.60, 12.22, {'fadeOut': 0.04}),  # party people, put your hands up
    'getDown':     (427418, 4.60, 6.45, {'fadeOut': 0.1}),    # get down!
    'quieroVolar': (835681, 5.70, 9.95, {'fadeOut': 0.25}),   # quiero volar, quiero volar sobre tu piel (sung)
    'turnThisWay': (436453, 85.85, 89.85, {'fadeOut': 0.1}),  # hey, hey, hey, turn it up and turn this way
    'lookThisWay': (436453, 75.60, 79.35, {'fadeOut': 0.1}),  # hey, hey, hey, turn it on and look this way
    'rightOn':     (436453, 48.30, 50.45, {'fadeOut': 0.08}), # right on, right on
    'welcome':     (436453, 41.50, 42.70, {'fadeOut': 0.06}), # welcome tonight
    'danceFloor':  (701671, 14.95, 17.24, {'fadeOut': 0.06}), # take me to the dance floor
    'everybody':   (264881, 0.0, 0.70, {'fadeOut': 0.05}),    # everybody
}

if __name__ == '__main__':
    B.SOURCES = SOURCES
    B.CUTS = CUTS
    B.main()
