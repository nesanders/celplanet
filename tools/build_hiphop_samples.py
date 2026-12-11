#!/usr/bin/env python3
"""
Add the boom-bap / lo-fi hip-hop samples (Rhodes, vibraphone, flute, upright bass, alto sax, an 808,
vintage drum hits, record scratches, "yeah" shouts, a vinyl bed) to public/samples, all CC0
recordings from freesound.org (each checked to be CC0 on its freesound page).

  python3 tools/build_hiphop_samples.py && python3 tools/encode_samples.py

Same recipe as build_regional_samples.py: download each preview once into tools/.cache, cut, trim,
fade, normalise, write mono 16-bit WAVs, merge into manifest.json and CREDITS.md.
"""
import json, os, subprocess, sys, urllib.request
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_regional_samples import cut, write_wav, CACHE, OUT, SR  # noqa: E402

P = 'https://cdn.freesound.org/previews/'
# id: (preview url, title, author)
SOURCES = {
    536266: (P + '536/536266_3797507-hq.mp3', 'random chromatic Rhodes.wav', 'Logicogonist'),
    593548: (P + '593/593548_11059300-hq.mp3', 'EP-322_One_Shot_Vibraphone_C_Low_mp_stacato_02.wav', 'jonwalter43'),
    258199: (P + '258/258199_4783743-hq.mp3', 'overall quality of single note - flute - D4', 'sastesty'),
    383711: (P + '383/383711_394391-hq.mp3', 'Standup_Bass_Normal_F4.wav', 'pjcohen'),
    584383: (P + '584/584383_7958168-hq.mp3', 'Alto Sax C#5', 'totalaj'),
    516736: (P + '516/516736_5582978-hq.mp3', 'void - 808 .wav', 'rorymceachan'),
    509597: (P + '509/509597_7473420-hq.mp3', 'Boom Bap Kick 1', 'tripjazz'),
    509601: (P + '509/509601_7473420-hq.mp3', 'Boom Bap Snare', 'tripjazz'),
    82281: (P + '82/82281_1299633-hq.mp3', 'acoustic snare rimshot.wav', 'KEVOY'),
    509972: (P + '509/509972_8033171-hq.mp3', 'Hi-Hat Closed 8.mp3', 'blakengouda'),
    509985: (P + '509/509985_8033171-hq.mp3', 'Hi-Hat Open 2.mp3', 'blakengouda'),
    454739: (P + '454/454739_7005313-hq.mp3', 'SCRATCH_TRANSFORM_012.aif', 'G_M_D_THREE'),
    320739: (P + '320/320739_2559395-hq.mp3', 'Yeah!', 'druki'),
    682194: (P + '682/682194_10938187-hq.mp3', 'Vinyl Crackle Analogue 2.wav', 'HenKonen'),
    635543: (P + '635/635543_2639871-hq.mp3', 'funk guitar loop', 'tombrcz'),
    78422: (P + '78/78422_455649-hq.mp3', 'wah_funky_a1.wav', 'craqs'),
    184280: (P + '184/184280_1038806-hq.mp3', 'Scat-05 (fast happy)', 'unfa'),
}

# name: (source id, start s, end s, options); root = MIDI note of a pitched sample
CUTS = {
    'rhodesG':  (536266, 13.6, 14.55, {'root': 55, 'fadeOut': 0.25}),
    'vibes':    (593548, 0.0, 1.2, {'root': 60, 'fadeOut': 0.3}),
    'flute':    (258199, 0.15, 1.9, {'root': 62, 'fadeOut': 0.3}),
    'upbass':   (383711, 0.0, 1.1, {'root': 65, 'fadeOut': 0.15}),
    'sax':      (584383, 0.1, 2.4, {'root': 73.9, 'fadeOut': 0.4}),
    'sub808':   (516736, 0.0, 1.7, {'root': 36, 'fadeOut': 0.25}),
    'bbKick':   (509597, 0.0, 0.22, {}),
    'bbSnare':  (509601, 0.0, 0.45, {}),
    'rimS':     (82281, 0.0, 0.25, {}),
    'hatC':     (509972, 0.0, 0.33, {}),
    'hatO':     (509985, 0.0, 0.7, {'fadeOut': 0.2}),
    'scratchA': (454739, 0.05, 0.34, {}),
    'scratchB': (454739, 0.60, 0.90, {}),
    'scratchC': (454739, 1.69, 2.0, {}),
    'yeahA':    (320739, 0.02, 0.95, {}),
    'yeahB':    (320739, 0.99, 1.55, {}),
    'yeahC':    (320739, 1.59, 2.4, {}),
    'vinylBed': (682194, 0.0, 4.0, {'fadeOut': 0.3}),
    # two-bar loops at 120 BPM, cut raw (no trimming) so the slices stay on the grid
    'gtrLoop':  (635543, 0.18, 4.18, {'raw': True}),
    'wahLoop':  (78422, 0.0, 4.0, {'raw': True}),
    'wahLoopB': (78422, 4.0, 8.0, {'raw': True}),
    # scat chops
    'scat1':    (184280, 0.60, 1.0, {}),
    'scat2':    (184280, 4.86, 5.25, {}),
    'scat3':    (184280, 8.50, 9.08, {}),
    'scat4':    (184280, 9.08, 9.47, {}),
    'scat5':    (184280, 9.47, 9.86, {}),
    'scat6':    (184280, 12.82, 13.43, {}),
    'scat7':    (184280, 13.43, 13.81, {}),
    'scat8':    (184280, 16.73, 17.4, {}),
}


def fetch(i):
    os.makedirs(CACHE, exist_ok=True)
    mp3 = os.path.join(CACHE, f'{i}.mp3')
    if not os.path.exists(mp3) or os.path.getsize(mp3) == 0:
        print('download', i)
        open(mp3, 'wb').write(urllib.request.urlopen(SOURCES[i][0], timeout=60).read())
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', mp3, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def main():
    mpath = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(mpath))
    cache = {}
    for name, (sid, a, b, opt) in CUTS.items():
        if sid not in cache: cache[sid] = fetch(sid)
        if opt.get('raw'):
            seg = cache[sid][int(a * SR):int(b * SR)].copy()
            seg *= 0.89 / max(1e-9, np.abs(seg).max())
        else:
            seg = cut(cache[sid], a, b, opt)
        write_wav(os.path.join(OUT, f'{name}.wav'), seg)
        entry = {'file': f'{name}.wav', 'dur': round(len(seg) / SR, 3)}
        if 'root' in opt: entry['root'] = opt['root']
        manifest[name] = entry
        print(f'{name:10s} {entry["dur"]:.2f}s')
    json.dump(manifest, open(mpath, 'w'), indent=1)
    cpath = os.path.join(OUT, 'CREDITS.md')
    credits = open(cpath).read()
    for sid, (_, title, author) in SOURCES.items():
        line = f'- "{title}" by {author} — https://freesound.org/s/{sid}/'
        if f'/s/{sid}/' not in credits: credits = credits.rstrip('\n') + '\n' + line + '\n'
    open(cpath, 'w').write(credits)


if __name__ == '__main__':
    main()
