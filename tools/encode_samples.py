#!/usr/bin/env python3
"""Encodes public/samples/*.wav as Ogg Opus beside them and lists each in manifest.json as "opus".

The game loads the .opus file first and falls back to the .wav where the browser can't decode it
(Safari before 18.4 has no Ogg Opus in Web Audio), so the WAVs stay as they are. Rerun after the
sample builders change a WAV:  python3 tools/encode_samples.py   (needs ffmpeg with libopus)
"""
import json, os, subprocess, sys

D = os.path.join(os.path.dirname(__file__), '..', 'public', 'samples')
man_path = os.path.join(D, 'manifest.json')
man = json.load(open(man_path))
before = after = 0
for name, m in man.items():
    wav = os.path.join(D, m['file'])
    out = os.path.splitext(m['file'])[0] + '.opus'
    dst = os.path.join(D, out)
    if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(wav):
        # 80 kbit/s mono: transparent for one-shot drums and vocals; -application audio keeps transients
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '80k',
                        '-application', 'audio', '-map_metadata', '-1', dst], check=True)
    m['opus'] = out
    before += os.path.getsize(wav); after += os.path.getsize(dst)
json.dump(man, open(man_path, 'w'), indent=1)
open(man_path, 'a').write('\n')
print(f'{len(man)} samples: {before / 1e6:.1f} MB of WAV -> {after / 1e6:.1f} MB of Opus', file=sys.stderr)
