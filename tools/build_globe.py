#!/usr/bin/env python3
"""
Rebuild public/globe/earth.json (the start screen's land and borders) from Natural Earth 1:10m
(public domain), simplified to about a third of a texel of the 8192 x 4096 globe texture.

  python3 tools/build_globe.py

Downloads ne_10m_land and ne_10m_admin_0_boundary_lines_land once into tools/.cache. The country
label list ("countries") in the existing file is kept as it is.
"""
import json, os, urllib.request
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools', '.cache')
OUT = os.path.join(ROOT, 'public', 'globe', 'earth.json')
URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{}.geojson'
TOL = 0.016          # degrees: ~0.36 px at 8192 px per 360 degrees
MIN_AREA = 0.006     # square degrees: smaller islets only bead the coastline stroke


def load(name):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, name + '.geojson')
    if not os.path.exists(p):
        print('download', name)
        open(p, 'wb').write(urllib.request.urlopen(URL.format(name), timeout=120).read())
    return json.load(open(p))


def dp(pts, tol):
    """Douglas-Peucker, iterative."""
    n = len(pts)
    if n < 3: return pts
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        A, B = pts[a], pts[b]
        seg = B - A; L = np.hypot(*seg)
        P = pts[a + 1:b]
        d = np.abs(seg[0] * (P[:, 1] - A[1]) - seg[1] * (P[:, 0] - A[0])) / L if L > 0 else np.hypot(*(P - A).T)
        i = int(np.argmax(d))
        if d[i] > tol:
            k = a + 1 + i; keep[k] = True
            stack += [(a, k), (k, b)]
    return pts[keep]


def area(r):
    x, y = r[:, 0], r[:, 1]
    return abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2


def flat(r):
    return [round(float(v), 2) for p in r for v in p]


def rings(geo, polys):
    out = []
    for ft in geo['features']:
        g = ft['geometry']; cs = g['coordinates']
        if ft['properties'].get('FEATURECLA') in ('Overlay limit', 'Lease limit'): continue
        if polys:
            for poly in ([cs] if g['type'] == 'Polygon' else cs):
                for ring in poly:
                    r = np.array(ring, float)
                    if area(r) < MIN_AREA: continue
                    s = dp(r, TOL)
                    if len(s) >= 4: out.append(flat(s))
        else:
            for line in ([cs] if g['type'] == 'LineString' else cs):
                s = dp(np.array(line, float), TOL)
                if len(s) >= 2: out.append(flat(s))
    return out


def main():
    old = json.load(open(OUT))
    land = rings(load('ne_10m_land'), True)
    borders = rings(load('ne_10m_admin_0_boundary_lines_land'), False)
    data = {'land': land, 'borders': borders, 'countries': old['countries']}
    json.dump(data, open(OUT, 'w'), separators=(',', ':'))
    print(len(land), 'land rings', sum(len(r) for r in land) // 2, 'pts;', len(borders), 'borders', sum(len(r) for r in borders) // 2, 'pts;', os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main()
