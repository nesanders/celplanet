// Which country a point is in, from a 0.05-degree grid of the world's countries (Natural Earth,
// built by tools/build_countries.py). The grid is its own chunk, loaded once before the first map
// is built; until then (and if it can't load) callers fall back to rough lat/lon boxes.

interface Grid { res: number; w: number; h: number; codes: string[]; rows: Uint16Array[]; vals: Uint8Array[] }
let grid: Grid | null = null;
let loading: Promise<void> | null = null;

/** fetch and unpack the country grid (once); resolves even if it fails */
export function loadCountries(): Promise<void> {
  return (loading ??= import('./countrygrid').then(({ GRID, CODES, RUNS }) => {
    const bin = atob(RUNS), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const rows: Uint16Array[] = [], vals: Uint8Array[] = [];
    let k = 0;
    for (let y = 0; y < GRID.h; y++) {
      const starts: number[] = [], vs: number[] = [];
      let x = 0;
      while (x < GRID.w) {
        const v = bytes[k++];
        let n = 0, sh = 0, b: number;
        do { b = bytes[k++]; n |= (b & 0x7f) << sh; sh += 7; } while (b & 0x80);
        starts.push(x); vs.push(v); x += n;
      }
      rows.push(Uint16Array.from(starts)); vals.push(Uint8Array.from(vs));
    }
    grid = { res: GRID.res, w: GRID.w, h: GRID.h, codes: CODES, rows, vals };
  }).catch(() => { /* boxes it is */ }));
}

export const countriesReady = () => !!grid;

function cell(x: number, y: number): string {
  const g = grid!;
  x = ((x % g.w) + g.w) % g.w;
  if (y < 0 || y >= g.h) return '';
  const st = g.rows[y], vs = g.vals[y];
  let lo = 0, hi = st.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (st[m] <= x) lo = m; else hi = m - 1; }
  return g.codes[vs[lo]];
}

/** ISO 3166 alpha-2 code at a point ('' at sea, null before the grid has loaded) */
export function countryAt(lat: number, lon: number): string | null {
  if (!grid) return null;
  return cell(Math.floor((lon + 180) * grid.res), Math.floor((90 - lat) * grid.res));
}

/**
 * The countries around a point and how much of the land near it each has, within about
 * `km` kilometres (weights sum to 1; empty if there's no land in reach). A city on a border, or a
 * coast where the point itself is at sea, gets its neighbours too.
 */
export function countriesNear(lat: number, lon: number, km = 25): [string, number][] | null {
  if (!grid) return null;
  const g = grid, cx = (lon + 180) * g.res, cy = (90 - lat) * g.res;
  const ry = (km / 111) * g.res, rx = ry / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const w = new Map<string, number>();
  const N = 6;
  for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++) {
    const d = Math.hypot(i, j) / N;
    if (d > 1) continue;
    const c = cell(Math.floor(cx + (i / N) * rx), Math.floor(cy + (j / N) * ry));
    if (!c) continue;
    // nearer counts for more: the point's own country dominates unless it's right on the line
    w.set(c, (w.get(c) ?? 0) + (1 - d * 0.85) * (i === 0 && j === 0 ? 4 : 1));
  }
  const tot = [...w.values()].reduce((a, b) => a + b, 0);
  return [...w].map(([c, v]) => [c, v / tot] as [string, number]).sort((a, b) => b[1] - a[1]);
}
