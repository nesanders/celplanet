// Settings > PERFORMANCE LOG (off unless asked for): a row a second of how fast it's going and what's
// being asked of the phone, and a line for every frame that took far too long. It's kept on this device,
// in a store of its own. Where the browser lets a page write to a file you've picked, switching it on asks
// which, and the log's added to that as it goes, and carried on with next time; elsewhere SAVE THE LOG makes
// a file of it. Either way it's your file, to pass on or not. (tools/readlog.mjs reads one.) Nothing says who
// you are; it does say where in the game you skated.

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
/** the file it's going into: what's in it is the entries after `from`, up to `upto`, and that came to `size` bytes, the last of them from `build` */
interface Into { handle: FileSystemFileHandle; from: number; upto: number; size: number; build: string }
/** no file; written to as it goes; waiting to be let; or it can't be got at (moved, or the disk's full) */
export type FileState = 'none' | 'ok' | 'ask' | 'bad';
// (not in TypeScript's own list yet)
type Ask = { mode: 'readwrite' };
type Handle = FileSystemFileHandle & { queryPermission?(o: Ask): Promise<PermissionState>; requestPermission?(o: Ask): Promise<PermissionState> };
type Picker = (o: { id?: string; suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;
const picker = () => (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;

const DB = 'celplanet.perflog', STORE = 'log', FILE = 'file';
/** kept: about this many seconds (the oldest go first); written down this often, and into the file every other time */
const MOST = 5400, WRITE = 15, FILL = 28;
const one = (v: number) => Math.round(v * 10) / 10;
/** the same sum, every time: how long it takes says how fast the phone itself is running just now, whatever the game's doing (ms) */
const BENCH = new Float32Array(4096).map((_, i) => i % 97);
let sink = 0;
function sumOf() { const t = performance.now(); let s = 0; for (let k = 0; k < 40; k++) for (let i = 0; i < 4096; i++) s = s * 0.999 + BENCH[(i * 31 + k) & 4095]; sink = s; return Math.round((performance.now() - t + sink * 0) * 100) / 100; }
const heap = () => ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576;

let db: Promise<IDBDatabase | null> | null = null;
const open = () => (db ??= new Promise((ok) => {
  try {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => { const has = r.result.objectStoreNames; if (!has.contains(STORE)) r.result.createObjectStore(STORE, { autoIncrement: true }); if (!has.contains(FILE)) r.result.createObjectStore(FILE); };
    // (a newer version of the game in another tab mustn't be kept waiting)
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); };
    r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); }
}));
async function ask<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>, where = STORE): Promise<T | undefined> {
  const d = await open(); if (!d) return undefined;
  return new Promise((ok) => { try { const r = f(d.transaction(where, mode).objectStore(where)); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); } catch { ok(undefined); } });
}

/** everything written down after this, and what it's numbered */
async function after(n: number): Promise<[number, Entry][]> {
  const d = await open(); if (!d) return [];
  return new Promise((ok) => {
    try {
      const t = d.transaction(STORE, 'readonly'), s = t.objectStore(STORE), past = IDBKeyRange.lowerBound(n, true), k = s.getAllKeys(past), v = s.getAll(past);
      t.oncomplete = () => ok((k.result as number[]).map((key, i) => [key, v.result[i] as Entry])); t.onerror = t.onabort = () => ok([]);
    } catch { ok([]); }
  });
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

  /** how it stands with the file; and told when that changes */
  state: FileState = 'none'; changed: () => void = () => {};
  private into: Into | null = null; private filled = 0; private begged = false; private line: Promise<unknown> = Promise.resolve();

  constructor(private build: string) {
    const keep = () => { if (document.hidden) void this.flush(); };
    document.addEventListener('visibilitychange', keep);
    addEventListener('pagehide', () => void this.flush());
  }

  /** a square's loaded: what it is, what it's on, and the names of what moves in it */
  square(s: Omit<Square, 'k' | 'id' | 'at'>, gl: WebGL2RenderingContext) {
    void this.write();
    this.id = Date.now(); this.t0 = this.wrote = performance.now(); this.next = 0;
    this.names = s.names; this.part = new Float64Array(s.names.length); this.whole = new Float64Array(s.names.length); this.peak = new Float64Array(s.names.length);
    if (this.gl !== gl) { this.gl = gl; this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.timer; this.asked = null; }
    this.gap();
    this.here = { k: 'square', id: this.id, at: new Date().toISOString(), ...s, device: { ...s.device, gpuClock: !!this.timer } }; void this.say();
  }
  /** where you are goes down as you get there, and again if that's been thrown away since: the rows are no use without it */
  private here: Square | null = null; private hereAt = 0;
  private async say() { const q = this.here; if (q) this.hereAt = ((await ask('readwrite', (s) => s.add(q))) as number | undefined) ?? 0; }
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
    if (t - this.wrote > WRITE * 1000) { this.wrote = t; void (t - this.filled > FILL * 1000 ? this.flush() : this.write()); }
  }

  // ---- kept -----------------------------------------------------------------------------------------
  private async write() {
    if (!this.id || !this.rows.length) return;
    const e: Rows = { k: 'rows', id: this.id, rows: this.rows, slow: this.slow, parts: this.names.map((n, i) => [n, one(this.whole[i]), one(this.peak[i]), this.rows.length]) };
    this.rows = []; this.slow = []; this.whole.fill(0); this.peak.fill(0);
    await ask('readwrite', (s) => s.add(e));
    // (an hour and a half is plenty)
    const keys = (await ask('readonly', (s) => s.getAllKeys())) ?? [], over = keys.length - MOST / WRITE;
    if (over > 0) { await ask('readwrite', (s) => s.delete(IDBKeyRange.upperBound(keys[over - 1]))); if (this.hereAt && this.hereAt <= (keys[over - 1] as number)) await this.say(); }
  }
  /** how many seconds of it there are */
  async length() { await this.write(); return (await after(0)).reduce((n, [, e]) => n + (e.k === 'rows' ? e.rows.length : 0), 0); }
  async clear() { this.rows = []; this.slow = []; await ask('readwrite', (s) => s.clear()); if (this.on) await this.say(); }
  /** what goes at the top: what the numbers in it are */
  private head() { return JSON.stringify({ celplanet: 'performance log', v: 2, build: this.build, made: new Date().toISOString(), cols: COLS, slowCols: SLOW, partCols: ['name', 'ms', 'worstFrame', 'seconds'] }) + '\n'; }
  private name() { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `celplanet-performance-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.txt`; }
  /** the whole of it, as a file */
  async file(): Promise<File> { await this.write(); return new File([this.head(), ...(await after(0)).map(lineOf)], this.name(), { type: 'text/plain' }); }

  // ---- a file of your own, added to as it goes ------------------------------------------------------
  /** does this browser let a page do that? */
  get can() { return !!picker(); }
  /** what it's called */
  get called() { return this.into?.handle.name ?? ''; }
  private is(s: FileState) { if (s === this.state) return; this.state = s; this.changed(); }
  private keep() { const f = this.into; return f ? ask('readwrite', (s) => s.put(f, FILE), FILE) : ask('readwrite', (s) => s.delete(FILE), FILE); }
  /** ask where it's to go (from a tap, or the browser won't): 'picked', 'stopped' if they thought better of it, or 'no' where it can't be done */
  async choose(): Promise<'picked' | 'stopped' | 'no'> {
    const pick = picker(); if (!pick) return 'no';
    let handle: FileSystemFileHandle;
    try { handle = await pick.call(window, { id: 'celplanet-log', suggestedName: this.name(), types: [{ description: 'Text', accept: { 'text/plain': ['.txt'] } }] }); } catch (e) { return (e as Error).name === 'AbortError' ? 'stopped' : 'no'; }
    // (what the last one never got goes into this one; and if there wasn't one, all there is)
    await this.line;
    const from = (await ask<number | undefined>('readonly', (s) => s.get('upto'), FILE)) ?? 0;
    this.into = { handle, from, upto: from, size: 0, build: this.build }; await this.keep();
    this.is('ok'); await this.flush();
    return 'picked';
  }
  /** pick up with the file there was the last time the game was open, if it's still allowed */
  async again() {
    const f = await ask<Into | undefined>('readonly', (s) => s.get(FILE), FILE); if (!f?.handle || this.into) return;
    this.into = f; this.is((await allowed(f.handle, false)) ? 'ok' : 'ask');
    if (this.state === 'ok') await this.flush();
  }
  /** ask to be let write to it again (from a tap). `unasked`: nobody pressed for it, so only the once */
  async allow(unasked = false) {
    if (this.state !== 'ask' || !this.into || (unasked && this.begged)) return;
    const yes = await allowed(this.into.handle, true); if (yes === undefined) return;
    this.begged = true; if (yes) { this.is('ok'); await this.flush(); }
  }
  /** that's the end of that file: everything so far goes into it, and it's let go of */
  async finish() {
    await this.flush();
    this.into = null; await this.keep(); this.is('none');
  }
  /** write down what there is, and add it to the file */
  async flush() {
    this.filled = performance.now(); await this.write();
    return (this.line = this.line.then(() => this.fill()));
  }
  private async fill() {
    const f = this.into; if (!f || this.state === 'ask') return;
    try {
      const at = (await f.handle.getFile()).size;
      // (it's been emptied, or there's no telling how long it is: all of it again, rather than make a mess of it)
      const whole = !f.size || at < f.size, l = await after(whole ? f.from : f.upto); if (!l.length && !whole) { this.is('ok'); return; }
      // (a file begun part way through a square: what it was, and on what, comes first)
      const ids = new Set(l.map(([, e]) => e.id)).add(this.id), been = whole ? (await after(0)).filter(([n, e]) => n <= f.from && e.k === 'square' && ids.has(e.id)) : [];
      const text = new TextEncoder().encode((whole || f.build !== this.build ? this.head() : '') + [...been, ...l].map(lineOf).join('')), w = await f.handle.createWritable({ keepExistingData: !whole });
      try { await w.write({ type: 'write', position: whole ? 0 : at, data: text }); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
      f.size = (whole ? 0 : at) + text.length; f.build = this.build; if (l.length) f.upto = l[l.length - 1][0];
      await this.keep(); await ask('readwrite', (s) => s.put(f.upto, 'upto'), FILE);
      this.is('ok');
    } catch (e) { this.is((e as Error).name === 'NotAllowedError' ? 'ask' : 'bad'); }
  }
}
/** one entry, on a line of its own, with its number: if the same one's ever written twice, it's counted once */
const lineOf = ([n, e]: [number, Entry]) => JSON.stringify({ n, ...e }) + '\n';
/** may it be written to? `beg`: ask, if not. (Nothing back: it couldn't be asked just then) */
async function allowed(h: Handle, beg: boolean) {
  const o: Ask = { mode: 'readwrite' };
  try { return !h.queryPermission || (await (beg ? h.requestPermission!(o) : h.queryPermission(o))) === 'granted'; } catch { return undefined; }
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
