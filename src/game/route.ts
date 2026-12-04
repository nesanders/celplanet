import type { Actor, Session } from './session';
import type { Proj } from '../geo/project';

// Your route, as a GPS track: where you skated in the square, with real latitude, longitude,
// height above sea level and the time you were there. It records by default, can be switched off
// and on from the street map (each switch-on starts a new segment), downloads as GPX, and the last
// few routes are kept in the browser's storage so the globe screen can list them.

const KEY = 'celplanet.routes';
const PREF = 'celplanet.routeRec';
/** how many routes are kept */
export const ROUTES_KEPT = 8;
/** points per route at most (older detail is thinned to make room) */
const MAX_PTS = 6000;

/** a point: latitude, longitude, metres above sea level, seconds since the route began */
type Pt = [number, number, number, number];

export interface SavedRoute {
  id: string;
  /** the square's name */
  name: string;
  /** the square's centre, to skate it again */
  lat: number; lon: number;
  /** wall-clock start and end (ms since 1970) */
  t0: number; t1: number;
  /** metres skated */
  dist: number;
  segs: Pt[][];
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

export class RouteRecorder implements Actor {
  private route: SavedRoute;
  private seg: Pt[] | null = null;
  private lx = 0; private lz = 0; private lt = -1e9;
  private savedAt = 0;
  /** local x, z of the points, for drawing on the street map */
  private local: number[] = [];
  recording: boolean;

  constructor(private proj: Proj, private base: number, name: string, lat: number, lon: number) {
    const now = Date.now();
    this.route = { id: now.toString(36), name, lat, lon, t0: now, t1: now, dist: 0, segs: [] };
    this.recording = localStorage.getItem(PREF) !== 'off';
  }

  get dist() { return this.route.dist; }
  get points() { return this.route.segs.reduce((n, s) => n + s.length, 0); }
  get seconds() { return (this.route.t1 - this.route.t0) / 1000; }
  /** the route's local x, z pairs (a NaN pair breaks the line between segments) */
  get path() { return this.local; }

  setRecording(on: boolean) {
    this.recording = on;
    localStorage.setItem(PREF, on ? 'on' : 'off');
    if (!on) { this.seg = null; this.save(); }
  }

  update(dt: number, s: Session) {
    if (!this.recording) return;
    const p = s.player.pos, now = Date.now();
    const d = Math.hypot(p.x - this.lx, p.z - this.lz), since = (now - this.lt) / 1000;
    // a rescue or a respawn: don't draw a line through the buildings, start a new segment
    if (this.seg && d > 60) this.seg = null;
    if (this.seg && d < 4 && !(since > 10 && d > 0.5)) return;
    if (!this.seg) {
      this.seg = []; this.route.segs.push(this.seg);
      if (this.local.length) this.local.push(NaN, NaN);
    } else this.route.dist += d;
    this.seg.push([r6(this.proj.lat(p.z)), r6(this.proj.lon(p.x)), Math.round((this.base + p.y) * 10) / 10, Math.round((now - this.route.t0) / 100) / 10]);
    this.local.push(p.x, p.z);
    this.lx = p.x; this.lz = p.z; this.lt = now; this.route.t1 = now;
    if (this.points > MAX_PTS) this.thin();
    if (now - this.savedAt > 30000) this.save();
  }

  /** drop every other point of the oldest half, keeping each segment's ends */
  private thin() {
    for (const sg of this.route.segs) {
      if (sg.length < 4) continue;
      const keep = sg.filter((_, i) => i === 0 || i === sg.length - 1 || i % 2 === 0);
      sg.splice(0, sg.length, ...keep);
    }
    this.local = [];
    for (const sg of this.route.segs) {
      if (this.local.length) this.local.push(NaN, NaN);
      for (const [la, lo] of sg) this.local.push((lo - this.proj.lon0) * this.proj.mLon, (this.proj.lat0 - la) * this.proj.mLat);
    }
  }

  /** keep it in the browser (routes shorter than 20 m aren't worth a slot) */
  save() {
    this.savedAt = Date.now();
    if (this.route.dist < 20) return;
    const list = RouteRecorder.saved().filter((r) => r.id !== this.route.id);
    list.unshift({ ...this.route, segs: this.route.segs.filter((s) => s.length > 1) });
    RouteRecorder.store(list);
  }

  gpx() { return RouteRecorder.gpx(this.route); }
  download() { RouteRecorder.download({ ...this.route, segs: this.route.segs.filter((s) => s.length > 1) }); }

  static saved(): SavedRoute[] {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  }

  private static store(list: SavedRoute[]) {
    list = list.slice(0, ROUTES_KEPT);
    // full storage: let the oldest go until it fits
    while (list.length) {
      try { localStorage.setItem(KEY, JSON.stringify(list)); return; } catch { list.pop(); }
    }
  }

  static remove(id: string) { RouteRecorder.store(RouteRecorder.saved().filter((r) => r.id !== id)); }

  static gpx(r: SavedRoute) {
    const esc = (t: string) => t.replace(/[<>&'"]/g, (c) => `&${{ '<': 'lt', '>': 'gt', '&': 'amp', "'": 'apos', '"': 'quot' }[c]};`);
    const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const segs = r.segs.map((sg) => `    <trkseg>\n${sg.map(([la, lo, el, t]) =>
      `      <trkpt lat="${la.toFixed(6)}" lon="${lo.toFixed(6)}"><ele>${el.toFixed(1)}</ele><time>${iso(r.t0 + t * 1000)}</time></trkpt>`).join('\n')}\n    </trkseg>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Cel Planet" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata><name>${esc(r.name)}</name><desc>Skated in Cel Planet</desc><time>${iso(r.t0)}</time></metadata>
  <trk>
    <name>${esc(r.name)} · ${esc(new Date(r.t0).toLocaleString())}</name>
    <type>inline_skating</type>
${segs}
  </trk>
</gpx>
`;
  }

  static fileName(r: SavedRoute) {
    const d = new Date(r.t0), p = (n: number) => String(n).padStart(2, '0');
    const slug = r.name.split(',')[0].normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'route';
    return `celplanet-${slug}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.gpx`;
  }

  static download(r: SavedRoute) {
    const url = URL.createObjectURL(new Blob([RouteRecorder.gpx(r)], { type: 'application/gpx+xml' }));
    const a = document.createElement('a');
    a.href = url; a.download = RouteRecorder.fileName(r);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

/** "1.4 KM" / "320 M" */
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} KM` : `${Math.round(m)} M`);
/** "12:05" / "1:02:30" */
export const fmtTime = (s: number) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60, p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
};
