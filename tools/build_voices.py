#!/usr/bin/env python3
"""
Build the made-up language the townsfolk speak: a handful of voices, each a bag of single syllables
that src/audio/babble.ts strings together into chatter. All CC0 recordings from freesound.org.

  pip install numpy praat-parselmouth
  python3 tools/build_voices.py            # needs ffmpeg with libopus

Downloads each preview once into tools/.cache, splits the takes into syllables at the dips in their
loudness, drops the ones that are noisy, breathy or too long, and gives every syllable of a voice the
same pitch and loudness (with a little of its own lilt left in), so the game can put the tune of a
sentence on top. Then each voice is shaped with a formant shift: a bigger or smaller head on the same
throat. One file per voice in public/samples/voices, with voices.json saying where each syllable is.
"""
import json, os, subprocess, sys, urllib.request
import numpy as np
import parselmouth
from parselmouth.praat import call

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache')
OUT = os.path.join(HERE, '..', 'public', 'samples', 'voices')
SR, RATE = 44100, 24000

SOURCES = {
    832122: ('https://cdn.freesound.org/previews/832/832122_2667221-hq.mp3', 'Expressive Gibberish', 'dergraph'),
    800349: ('https://cdn.freesound.org/previews/800/800349_17223158-hq.mp3', 'Female Gibberish', 'cloyen'),
    565930: ('https://cdn.freesound.org/previews/565/565930_6371307-hq.mp3', 'great goblin giving speech.wav', 'Fenodyrie'),
    609794: ('https://cdn.freesound.org/previews/609/609794_4085012-hq.mp3', 'Wise Man Noises.mp3', 'Volvion'),
}

# name: source(s) as (id, from s, to s), the pitch to sit at (Hz), formant shift, how much of the
# syllable's own lilt to keep, how many syllables, and the longest one wanted (s)
VOICES = {
    # quick, high and nasal: an excitable inventor
    'boffin':  dict(src=[(832122, 0, 60)], hz=285, formant=1.2, lilt=0.55, n=34, longest=0.27, nasal=5),
    # deep, slow, half to himself
    'mumble':  dict(src=[(832122, 60, 118), (609794, 0, 11)], hz=92, formant=0.9, lilt=0.5, n=28, longest=0.36),
    # an easy, friendly chat
    'chatty':  dict(src=[(800349, 0, 13)], hz=205, formant=1.04, lilt=0.7, n=28, longest=0.32),
    # small and bright
    'sprout':  dict(src=[(800349, 11, 22.5)], hz=345, formant=1.27, lilt=0.6, n=28, longest=0.26),
    # an old rasp with an opinion about everything
    'gravel':  dict(src=[(565930, 0, 34)], hz=175, formant=1.0, lilt=0.6, n=28, longest=0.34),
    # more augment than person: dead level, with a second voice a fifth of a tone off
    'wired':   dict(src=[(832122, 20, 95)], hz=150, formant=1.08, lilt=0.0, n=26, longest=0.26, wired=True),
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


def band(x, lo, hi):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / (1 + np.exp(-(f - lo) / (lo * 0.12))) / (1 + np.exp((f - hi) / (hi * 0.08)))
    return np.fft.irfft(X, len(x))


def syllables(x):
    """(start, end) of each: between dips of 4 dB or more in the vowels' loudness, or silence"""
    h = int(0.005 * SR)
    def level(y):
        n = len(y) // h
        r = (y[:n * h].reshape(n, h) ** 2).mean(1)
        return 10 * np.log10(np.convolve(r, np.hanning(7) / np.hanning(7).sum(), 'same') + 1e-12)
    v, a = level(band(x, 250, 3200)), level(x)
    n = len(v)
    top = np.array([np.percentile(v[max(0, i - 160):i + 160], 96) for i in range(n)])
    out, i = [], 0
    peaks = [k for k in range(4, n - 4) if v[k] == v[k - 4:k + 5].max() and v[k] > top[k] - 14]
    # peaks with no real dip between them are one syllable
    keep = []
    for k in peaks:
        while keep and v[keep[-1]:k].min() > min(v[keep[-1]], v[k]) - 4:
            if v[keep[-1]] >= v[k]: k = None; break
            keep.pop()
        if k is not None: keep.append(k)
    for j, k in enumerate(keep):
        lo = keep[j - 1] if j else 0
        hi = keep[j + 1] if j + 1 < len(keep) else n - 1
        s = lo + int(np.argmin(v[lo:k])) if k > lo else k
        e = k + int(np.argmin(v[k:hi])) if hi > k else k
        # no further out than the sound itself goes (its consonant included)
        m = k
        while m > s and a[m] > a[k] - 26: m -= 1
        s = m; m = k
        while m < e and a[m] > a[k] - 22: m += 1
        e = m
        if e > s: out.append((s * h, e * h))
    return out


def rms(x): return np.sqrt((x ** 2).mean() + 1e-12)


def shape(s, V):
    """the syllable at the voice's pitch and size of head, or None if it's no good"""
    pad = np.zeros(int(0.03 * SR))
    snd = parselmouth.Sound(np.concatenate([pad, s, pad]), SR)
    man = call(snd, 'To Manipulation', 0.005, 62, 700)
    tier = call(man, 'Extract pitch tier')
    n = call(tier, 'Get number of points')
    if n < 6: return None
    t = np.array([call(tier, 'Get time from index', k + 1) for k in range(n)])
    f = np.array([call(tier, 'Get value at index', k + 1) for k in range(n)])
    med = np.median(f)
    if n * 0.005 < 0.35 * len(s) / SR: return None          # mostly breath
    dev = np.clip(12 * np.log2(f / med), -7, 7) * V['lilt']
    # slide the pitch first by resampling as far as the formant shift goes, then PSOLA does the rest
    call(tier, 'Remove points between', 0, 99)
    for a, d in zip(t, dev): call(tier, 'Add point', float(a), float(V['hz'] / V['formant'] * 2 ** (d / 12)))
    call([tier, man], 'Replace pitch tier')
    y = call(man, 'Get resynthesis (overlap-add)').values[0]
    k = V['formant'] * SR / RATE                             # speeding it up moves the formants
    y = np.interp(np.arange(0, len(y) - 1, k), np.arange(len(y)), lowpass(y, 0.46 * SR / k))
    return y


def lowpass(x, hz):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    X[f > hz] = 0
    return np.fft.irfft(X, len(x))


def colour(y, V):
    X = np.fft.rfft(y); f = np.fft.rfftfreq(len(y), 1 / RATE)
    g = 1 / (1 + np.exp(-(f - 75) / 12))
    if V.get('nasal'):                                       # pinch the nose: up at 1.1 and 2.6 kHz, down between
        g = g * 10 ** ((V['nasal'] * (np.exp(-((f - 1150) / 300) ** 2) + np.exp(-((f - 2700) / 500) ** 2)) - 4 * np.exp(-((f - 500) / 180) ** 2)) / 20)
    y = np.fft.irfft(X * g, len(y))
    if V.get('wired'):
        t = np.arange(len(y)) / RATE
        up = np.interp(np.arange(len(y)) * 1.0116, np.arange(len(y)), y, right=0)
        y = 0.62 * y + 0.5 * up + 0.3 * y * np.sign(np.sin(2 * np.pi * V['hz'] * t)) * (0.6 + 0.4 * np.sin(2 * np.pi * 31 * t))
        d = int(0.006 * RATE); y[d:] += 0.45 * y[:-d]
        y = np.tanh(y / (rms(y) * 3.5)) * rms(y) * 3.5
    return y


def tidy(y):
    """trim, level, and round the ends off"""
    e = np.convolve(y ** 2, np.ones(96) / 96, 'same'); on = np.where(e > e.max() * 0.0012)[0]
    y = y[max(0, on[0] - 60):on[-1] + 120].copy()
    y *= 0.16 / rms(y[np.abs(y) > 0.05 * np.abs(y).max()])
    a, b = int(0.004 * RATE), min(len(y) // 4, int(0.022 * RATE))
    y[:a] *= np.linspace(0, 1, a); y[-b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    pk = np.abs(y).max()
    return np.tanh(y / pk * 1.4) / np.tanh(1.4) * 0.9 if pk > 0.9 else y


def signature(y):
    """a coarse picture of how it sounds, to keep a voice's syllables unlike each other"""
    out = []
    for p in np.array_split(y, 3):
        S = np.abs(np.fft.rfft(p * np.hanning(len(p)), 1024)) ** 2
        ed = np.geomspace(5, 480, 13).astype(int)
        out += [np.log(S[a:b].mean() + 1e-5) for a, b in zip(ed[:-1], ed[1:])]
    out = np.array(out); return out - out.mean()


def pick(c, n):
    """n of them, as different from one another as they come"""
    S = np.array([signature(y) for y in c]); left = list(range(len(c))); got = [int(np.argmin(((S - S.mean(0)) ** 2).sum(1)))]
    left.remove(got[0])
    while left and len(got) < n:
        d = np.array([((S[got] - S[i]) ** 2).sum(1).min() for i in left])
        got.append(left.pop(int(np.argmax(np.minimum(d, np.percentile(d, 85))))))
    return [c[i] for i in sorted(got)]


def main():
    os.makedirs(OUT, exist_ok=True)
    raw = {i: fetch(i) for i in SOURCES}
    index = {}
    for name, V in VOICES.items():
        c = []
        for i, a, b in V['src']:
            x = band(raw[i], 70, 11000)[int(a * SR):int(b * SR)]
            floor = np.percentile(np.abs(x), 50)
            for s, e in syllables(x):
                if not 0.075 <= (e - s) / SR <= V['longest'] * V['formant'] * 1.02: continue
                if rms(x[s:e]) < 0.18 * np.percentile([rms(x[k:k + 2205]) for k in range(0, len(x) - 2205, 2205)], 95): continue
                y = shape(x[s:e], V)
                if y is None or len(y) < 0.05 * RATE: continue
                c.append(tidy(colour(y, V)))
        took = pick(c, V['n'])
        gap = np.zeros(int(0.03 * RATE)); parts, at, where = [gap], len(gap), []
        for y in took:
            where.append([round(at / RATE, 4), round(len(y) / RATE, 4)])
            parts += [y, gap]; at += len(y) + len(gap)
        y = np.concatenate(parts)
        wav = os.path.join(OUT, f'{name}.wav')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'pcm_s16le', wav],
                       input=y.astype(np.float32).tobytes(), check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '56k', '-map_metadata', '-1', wav[:-4] + '.opus'], check=True)
        index[name] = where
        d = [w[1] for w in where]
        print(f'{name}: {len(took)} of {len(c)} syllables, {min(d):.2f}-{max(d):.2f} s, {at / RATE:.1f} s in all')
    with open(os.path.join(OUT, 'voices.json'), 'w') as f:
        f.write('{\n' + ',\n'.join(f' "{k}": {json.dumps(v, separators=(",", ":"))}' for k, v in index.items()) + '\n}\n')


if __name__ == '__main__':
    main()
