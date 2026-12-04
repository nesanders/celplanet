#!/usr/bin/env python3
"""
Add the regional instrument samples (oud, ney, darbuka, djembe, agogo, kalimba, tabla, gamelan,
erhu, bansuri, cuica, berimbau) to public/samples, all CC0 recordings from freesound.org.

  python3 tools/build_regional_samples.py

Downloads each preview once into tools/.cache, cuts, trims silence, fades and normalises, writes
mono 16-bit WAVs, and merges the entries into manifest.json and CREDITS.md (existing entries are
kept). Needs ffmpeg and numpy. Every source was checked to be CC0 on its freesound page.
"""
import json, os, subprocess, urllib.request, wave
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools', '.cache')
OUT = os.path.join(ROOT, 'public', 'samples')
SR = 44100

# id: (preview url, title, author)
SOURCES = {
    328871: ('https://cdn.freesound.org/previews/328/328871_5703749-hq.mp3', 'Oud_A2a.wav', 'MG_NYC'),
    580759: ('https://cdn.freesound.org/previews/580/580759_13091829-hq.mp3', 'Ankara-110-Amin - Ney.wav', 'aliaref'),
    757913: ('https://cdn.freesound.org/previews/757/757913_4603329-hq.mp3', 'Darbuka2', 'PareeKatti'),
    54018: ('https://cdn.freesound.org/previews/54/54018_512432-hq.mp3', 'DJEMBE_LO_2.wav', 'domingus'),
    158969: ('https://cdn.freesound.org/previews/158/158969_2394766-hq.mp3', 'Djembe Hit 6 Hi Rim.wav', 'carlmartin'),
    659910: ('https://cdn.freesound.org/previews/659/659910_8499836-hq.mp3', 'Djembe Slap.wav', 'PanPiper5'),
    99851: ('https://cdn.freesound.org/previews/99/99851_29308-hq.mp3', 'agogh.wav', 'menegass'),
    99852: ('https://cdn.freesound.org/previews/99/99852_29308-hq.mp3', 'agogl.wav', 'menegass'),
    441143: ('https://cdn.freesound.org/previews/441/441143_2007100-hq.mp3', 'Kalimba G5.wav', 'nemaavla'),
    418377: ('https://cdn.freesound.org/previews/418/418377_8324755-hq.mp3', 'tabla_na.wav', 'Ninad_P'),
    487741: ('https://cdn.freesound.org/previews/487/487741_8348052-hq.mp3', 'demung 5.wav', 'duniapanggung'),
    467482: ('https://cdn.freesound.org/previews/467/467482_5876986-hq.mp3', '006-Erhu-F5.wav', 'tarane468'),
    490826: ('https://cdn.freesound.org/previews/490/490826_10350281-hq.mp3', 'bansuri grave', 'PhonosUPF'),
    629398: ('https://cdn.freesound.org/previews/629/629398_13920089-hq.mp3', 'Cuica Low.wav', 'karch'),
    21707: ('https://cdn.freesound.org/previews/21/21707_117392-hq.mp3', 'berimbau-single-trippy.wav', 'matiasromero'),
}

# name: (source id, start s, end s, options); root = MIDI note of a pitched sample
CUTS = {
    'oud':      (328871, 0.0, 2.2, {'root': 45, 'fadeOut': 0.3}),
    'ney':      (580759, 12.0, 13.6, {'root': 71, 'fadeOut': 0.25}),
    'darbDum':  (757913, 2.04, 2.32, {}),
    'darbTek':  (757913, 0.85, 0.98, {}),
    'djLo':     (54018, 0.0, 0.13, {}),
    'djHi':     (158969, 0.0, 0.12, {}),
    'djSlap':   (659910, 0.0, 0.4, {}),
    'agogoH':   (99851, 0.0, 0.14, {}),
    'agogoL':   (99852, 0.0, 0.11, {}),
    'kalimba':  (441143, 0.0, 2.0, {'root': 79, 'fadeOut': 0.4}),
    'tablaNa':  (418377, 0.0, 1.2, {'root': 53, 'fadeOut': 0.3}),
    'demung':   (487741, 0.0, 2.5, {'root': 69, 'fadeOut': 0.5}),
    'erhu':     (467482, 0.0, 2.5, {'root': 77, 'fadeOut': 0.3}),
    'bansuri':  (490826, 0.6, 2.7, {'root': 61, 'fadeOut': 0.3}),
    'cuica':    (629398, 0.0, 0.18, {}),
    'berimbau': (21707, 0.0, 0.38, {}),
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


def cut(x, a, b, opt):
    seg = x[int(a * SR):int(b * SR)].copy()
    hop = 128
    env = np.array([np.sqrt(np.mean(seg[k:k + hop] ** 2) + 1e-12) for k in range(0, max(1, len(seg) - hop), hop)])
    pk = env.max()
    on = np.where(env > pk * 0.05)[0]
    s = max(0, on[0] * hop - int(0.003 * SR))
    e = min(len(seg), (np.where(env > pk * 0.02)[0][-1] + 1) * hop + int(0.03 * SR))
    seg = seg[s:e]
    fi = int(0.002 * SR)
    seg[:fi] *= np.linspace(0, 1, fi)
    fo = min(int(opt.get('fadeOut', 0.03) * SR), len(seg) // 2)
    seg[-fo:] *= np.linspace(1, 0, fo) ** 1.5
    seg *= 0.89 / max(1e-9, np.abs(seg).max())
    return seg


def write_wav(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())


def main():
    mpath = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(mpath))
    cache = {}
    for name, (sid, a, b, opt) in CUTS.items():
        if sid not in cache: cache[sid] = fetch(sid)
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
