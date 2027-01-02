// Settings > PERFORMANCE LOG (off unless asked for): a row a second of how fast it's going and what's
// being asked of the phone, and a line for every frame that took far too long. It's kept on this device,
// in a store of its own, and goes nowhere by itself: SAVE THE LOG makes a file of it, to pass on or not.
// (tools/readlog.mjs reads one.) Nothing says who you are; it does say where in the game you skated.

/** what each row holds, in order (ms unless it says) */
export const COLS = ['t', 'frames', 'avg', 'worst', 'cpu', 'step', 'hud', 'ground', 'cull', 'draw', 'gpu', 'ratio', 'every', 'calls', 'ktri', 'kcity', 'pieces', 'x', 'y', 'z', 'yaw', 'pitch', 'speed', 'state', 'flags', 'peds', 'cars', 'heap', 'textures', 'geometries', 'programs', 'slowest', 'slowestMs', 'sum'] as const;
/** and each slow frame */
export const SLOW = ['t', 'ms', 'cpu', 'step', 'hud', 'ground', 'cull', 'draw', 'outside', 'x', 'z', 'newPrograms', 'newTextures', 'newGeometries', 'heapChange', 'painting', 'slowest', 'slowestMs'] as const;
/** the parts of a frame, in the order they're done */
export type Lap = 'step' | 'hud' | 'ground' | 'cull' | 'draw';
const LAPS: Lap[] = ['step', 'hud', 'ground', 'cull', 'draw'];
/** once a second: what it's like out there */
export interface Scene { ratio: number; every: number; calls: number; tris: number; city: number; pieces: number; x: number; y: number; z: number; yaw: number; pitch: number; speed: number; state: string; flags: string; peds: number; cars: number; textures: number; geometries: number; programs: number }
interface Square { k: 'square'; id: number; at: string; place: string; lat: number; lon: number; device: Record<string, unknown>; settings: Record<string, unknown>; load: [string, number][]; names: string[] }
interface Rows { k: 'rows'; id: number; rows: (number | string)[][]; slow: number[][]; parts: [string, number, number, number][] }
interface Note { k: 'note'; id: number; t: number; what: string }
type Entry = Square | Rows | Note;

const DB = 'celplanet.perflog', STORE = 'log';
/** kept: about this many seconds (the oldest go first); and written down this often */
const MOST = 5400, WRITE = 15;
const one = (v: number) => Math.round(v * 10) / 10;
/** the same sum, every time: how long it takes says how fast the phone itself is running just now, whatever the game's doing (ms) */
const BENCH = new Float32Array(4096).map((_, i) => i % 97);
let sink = 0;
function sumOf() { const t = performance.now(); let s = 0; for (let k = 0; k < 40; k++) for (let i = 0; i < 4096; i++) s = s * 0.999 + BENCH[(i * 31 + k) & 4095]; sink = s; return Math.round((performance.now() - t + sink * 0) * 100) / 100; }
const heap = () => ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576;

let db: Promise<IDBDatabase | null> | null = null;
const open = () => (db ??= new Promise((ok) => {
  try {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { autoIncrement: true }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); }
}));
async function ask<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await open(); if (!d) return undefined;
  return new Promise((ok) => { try { const r = f(d.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); } catch { ok(undefined); } });
}

export class PerfLog {
  on = false;
  private id = 0;
  private t0 = 0;
  private rows: (number | string)[][] = [];
  private slow: number[][] = [];
  /** this frame: when it began, the last mark, and how long each part took; and the second's sums */
  private began = 0; private mark = 0;
  private now = new Float64Array(LAPS.length); private sum = new Float64Array(LAPS.length);
  private frames = 0; private took = 0; private worst = 0; private cpu = 0; private next = 0; private wrote = 0;
  /** how long a frame has been taking, lately: what's slow is slow next to that */
  private usual = 0;
  private was = { programs: 0, textures: 0, geometries: 0, heap: 0 };
  /** each thing that moves: how long it took this frame, over the second, in all, and at worst */
  private names: string[] = [];
  private who = -1; private whoMs = 0;
  /** the frame before: how long this thread was over each part of it, and what took longest */
  private pre = new Float64Array(LAPS.length); private preCpu = 0; private preWho = -1; private preMs = 0;
  private part = new Float64Array(0); private whole = new Float64Array(0); private peak = new Float64Array(0);
  /** the GPU's own clock, where the browser lets it be read */
  private gl: WebGL2RenderingContext | null = null; private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private asked: WebGLQuery | null = null; private timing = false; private gpu = 0; private gpuN = 0; private turn = 0;

  constructor() {
    const keep = () => { if (document.hidden) void this.write(); };
    document.addEventListener('visibilitychange', keep);
    addEventListener('pagehide', () => void this.write());
  }

  /** a square's loaded: what it is, what it's on, and the names of what moves in it */
  square(s: Omit<Square, 'k' | 'id' | 'at'>, gl: WebGL2RenderingContext) {
    void this.write();
    this.id = Date.now(); this.t0 = this.wrote = performance.now(); this.next = 0;
    this.names = s.names; this.part = new Float64Array(s.names.length); this.whole = new Float64Array(s.names.length); this.peak = new Float64Array(s.names.length);
    if (this.gl !== gl) { this.gl = gl; this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.timer; this.asked = null; }
    this.gap();
    void ask('readwrite', (st) => st.add({ k: 'square', id: this.id, at: new Date().toISOString(), ...s, device: { ...s.device, gpuClock: !!this.timer } } satisfies Square));
  }
  /** something worth knowing happened */
  note(what: string) { if (this.on && this.id) void ask('readwrite', (st) => st.add({ k: 'note', id: this.id, t: Math.round(performance.now() - this.t0) / 1000, what } satisfies Note)); }
  /** nothing was being drawn (paused): start the second again */
  gap() { this.frames = this.took = this.worst = this.cpu = this.gpu = this.gpuN = 0; this.sum.fill(0); this.part.fill(0); this.next = 0; this.began = 0; }

  // ---- a frame ------------------------------------------------------------------------------------
  begin(at: number) { this.began = this.mark = at; this.now.fill(0); this.who = -1; this.whoMs = 0; }
  /** that part's done */
  lap(l: Lap) { if (!this.began) return; const t = performance.now(), i = LAPS.indexOf(l); this.now[i] += t - this.mark; this.mark = t; }
  /** one of the things that move took this long */
  moved(i: number, ms: number) { if (i >= this.part.length) return; this.part[i] += ms; this.whole[i] += ms; if (ms > this.peak[i]) this.peak[i] = ms; if (ms > this.whoMs) { this.whoMs = ms; this.who = i; } }
  /** round the drawing: now and then, the GPU's asked how long it took over it */
  drawing(on: boolean) {
    const { gl, timer } = this; if (!gl || !timer) return;
    if (!on) { if (this.timing) { gl.endQuery(timer.TIME_ELAPSED_EXT); this.timing = false; } return; }
    if (this.asked) {
      if (!gl.getQueryParameter(this.asked, gl.QUERY_RESULT_AVAILABLE)) return;
      const ok = !gl.getParameter(timer.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(this.asked, gl.QUERY_RESULT) as number;
      gl.deleteQuery(this.asked); this.asked = null;
      if (ok && ns > 0) { this.gpu += ns / 1e6; this.gpuN++; }
    }
    if (this.turn++ % 6 || !(this.asked = gl.createQuery())) return;
    gl.beginQuery(timer.TIME_ELAPSED_EXT, this.asked); this.timing = true;
  }
  /** the frame's done; `since`: ms from the one before. `look`: asked for once a second */
  end(since: number, painting: boolean, counts: { programs: number; textures: number; geometries: number }, look: () => Scene) {
    if (!this.began) return;
    const t = performance.now(), cpu = t - this.began, secs = (t - this.t0) / 1000;
    // (the time that's gone by is the last frame's, which this one waited for)
    if (!this.next) { this.next = t + 1000; this.was = { ...counts, heap: heap() }; if (!this.usual) this.usual = Math.min(250, since); return; }
    this.frames++; this.took += since; this.cpu += cpu; if (since > this.worst) this.worst = since;
    for (let i = 0; i < LAPS.length; i++) this.sum[i] += this.now[i];
    const long = since > Math.max(70, this.usual * 2.2);
    if (long && this.slow.length < 400) {
      const h = heap(), w = this.was, s = look();
      this.slow.push([one(secs), one(since), ...[this.preCpu, ...this.pre, Math.max(0, since - this.preCpu)].map(one), one(s.x), one(s.z), counts.programs - w.programs, counts.textures - w.textures, counts.geometries - w.geometries, one(h - w.heap), painting ? 1 : 0, this.preWho, one(this.preMs)]);
    }
    this.pre.set(this.now); this.preCpu = cpu; this.preWho = this.who; this.preMs = this.whoMs;
    if (!long) this.usual += (since - this.usual) * 0.05; else this.usual += (Math.min(since, 400) - this.usual) * 0.04;
    if (this.was.programs !== counts.programs || this.was.textures !== counts.textures || this.was.geometries !== counts.geometries) { this.was.programs = counts.programs; this.was.textures = counts.textures; this.was.geometries = counts.geometries; }
    if (t < this.next) return;
    const s = look(), n = this.frames, L = this.sum, mem = heap();
    let w = -1; for (let i = 0; i < this.part.length; i++) if (w < 0 || this.part[i] > this.part[w]) w = i;
    this.rows.push([Math.round(secs), n, one(this.took / n), one(this.worst), one(this.cpu / n), one(L[0] / n), one(L[1] / n), one(L[2] / n), one(L[3] / n), one(L[4] / n), this.gpuN ? one(this.gpu / this.gpuN) : -1,
      s.ratio, s.every, s.calls, Math.round(s.tris / 1000), Math.round(s.city / 1000), s.pieces, one(s.x), one(s.y), one(s.z), Math.round(s.yaw * 57.3), Math.round(s.pitch * 57.3), one(s.speed), s.state, s.flags, s.peds, s.cars, one(mem), s.textures, s.geometries, s.programs, w, w < 0 ? 0 : one(this.part[w] / n), sumOf()]);
    this.was.heap = mem; this.next = t + 1000;
    this.frames = this.took = this.worst = this.cpu = this.gpu = this.gpuN = 0; L.fill(0); this.part.fill(0);
    if (t - this.wrote > WRITE * 1000) { this.wrote = t; void this.write(); }
  }

  // ---- kept -----------------------------------------------------------------------------------------
  private async write() {
    if (!this.id || !this.rows.length) return;
    const e: Rows = { k: 'rows', id: this.id, rows: this.rows, slow: this.slow, parts: this.names.map((n, i) => [n, one(this.whole[i]), one(this.peak[i]), this.rows.length]) };
    this.rows = []; this.slow = []; this.whole.fill(0); this.peak.fill(0);
    await ask('readwrite', (s) => s.add(e));
    // (an hour and a half is plenty)
    const keys = (await ask('readonly', (s) => s.getAllKeys())) ?? [], over = keys.length - MOST / WRITE;
    if (over > 0) await ask('readwrite', (s) => s.delete(IDBKeyRange.upperBound(keys[over - 1])));
  }
  private async all() { await this.write(); return ((await ask('readonly', (s) => s.getAll())) ?? []) as Entry[]; }
  /** how many seconds of it there are */
  async length() { return (await this.all()).reduce((n, e) => n + (e.k === 'rows' ? e.rows.length : 0), 0); }
  async clear() { this.rows = []; this.slow = []; await ask('readwrite', (s) => s.clear()); }
  /** the whole of it, as a file */
  async file(build: string): Promise<File> {
    const all = await this.all(), by = new Map<number, { square?: Square; rows: Rows['rows']; slow: Rows['slow']; parts: Map<string, [number, number, number]>; notes: [number, string][] }>();
    for (const e of all) {
      let q = by.get(e.id); if (!q) by.set(e.id, (q = { rows: [], slow: [], parts: new Map(), notes: [] }));
      if (e.k === 'square') q.square = e; else if (e.k === 'note') q.notes.push([e.t, e.what]);
      else { q.rows.push(...e.rows); q.slow.push(...e.slow); for (const [n, ms, top, secs] of e.parts) { const p = q.parts.get(n) ?? [0, 0, 0]; q.parts.set(n, [p[0] + ms, Math.max(p[1], top), p[2] + secs]); } }
    }
    const squares = [...by.values()].map((q) => ({ ...q.square, k: undefined, notes: q.notes, parts: [...q.parts].map(([n, [ms, top, secs]]) => [n, one(ms / Math.max(1, secs)), top]), rows: q.rows, slow: q.slow }));
    // (a row to a line: it's to be read by people too)
    const body = JSON.stringify({ celplanet: 'performance log', v: 1, build, made: new Date().toISOString(), cols: COLS, slowCols: SLOW, partCols: ['name', 'msPerSecond', 'worstFrame'], squares }).replace(/\],\[/g, '],\n[');
    const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
    return new File([body], `celplanet-performance-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.txt`, { type: 'text/plain' });
  }
}

/** hand a file over: the phone's own share sheet if it takes files, or else a download */
export async function handOver(f: File): Promise<'shared' | 'saved' | 'stopped'> {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: f.name }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'stopped'; }
  }
  const url = URL.createObjectURL(f), a = document.createElement('a');
  a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
}
