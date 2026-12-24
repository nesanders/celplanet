import type * as THREE from 'three';

// Settings > FPS MONITOR: the frame rate, a sparkline of the last few seconds (one column a frame, so
// a dip is a hitch), and what the frame cost, under the place's name.

/** frames kept: three seconds at 60 a second */
const N = 180, W = 130, H = 30;
const INK = '#14082b', GOOD = '#5cff6a', FAIR = '#ffd400', POOR = '#ff2e88';
const colour = (fps: number) => (fps >= 50 ? GOOD : fps >= 28 ? FAIR : POOR);

export class FpsMeter {
  private box = document.createElement('div');
  private num = document.createElement('b');
  private low = document.createElement('span');
  private cost = ['JS ', 'DRAWS ', 'TRIS ', 'RES ×'].map((name) => { const e = document.createElement('i'); e.dataset.name = name; return e; });
  private line = document.createElement('canvas');
  /** how long each frame took, ms: a ring */
  private ms = new Float32Array(N);
  private n = 0;
  private last = 0;
  private from = 0;
  private js = 0;
  private told = 0;
  private isOn = false;

  constructor(parent: HTMLElement, private renderer: THREE.WebGLRenderer) {
    this.box.className = 'fps hidden';
    const top = document.createElement('div');
    top.append(this.num, ' FPS', this.low);
    this.line.style.width = `${W}px`; this.line.style.height = `${H}px`;
    const cost = document.createElement('div');
    cost.className = 'cost'; cost.append(...this.cost);
    this.box.append(top, this.line, cost);
    parent.appendChild(this.box);
  }

  get on() { return this.isOn; }
  set on(v: boolean) {
    this.isOn = v;
    this.box.classList.toggle('hidden', !v);
    // (a frame is several passes: the counts are kept going through all of them)
    this.renderer.info.autoReset = !v;
    this.n = 0; this.told = 0; this.js = 0;
    this.gap();
  }

  /** nothing was being drawn (paused, loading): the time since isn't a slow frame */
  gap() { this.last = 0; }

  /** a played frame starts; `now` is the browser's time for it */
  begin(now: number) {
    if (!this.isOn) return;
    if (this.last && now > this.last) this.ms[this.n++ % N] = now - this.last;
    this.last = now;
    this.from = performance.now();
    this.renderer.info.reset();
  }

  /** ...and has been sent to the GPU */
  end() {
    if (!this.isOn || !this.n) return;
    const js = performance.now() - this.from;
    this.js += (js - this.js) * (this.js ? 0.1 : 1);
    this.draw();
    if (this.from - this.told < 250) return;
    this.told = this.from;
    // the rate over the last half second or so, and the slowest frame on the line
    let t = 0, k = 0, worst = 0;
    const have = Math.min(this.n, N);
    for (; k < have && t < 500; k++) t += this.ms[(this.n - 1 - k) % N];
    for (let i = 0; i < have; i++) worst = Math.max(worst, this.ms[i]);
    const fps = (k * 1000) / t, r = this.renderer.info.render, tris = r.triangles;
    this.num.textContent = String(Math.round(fps)); this.num.style.color = colour(fps);
    this.low.textContent = `LOW ${Math.round(1000 / worst)}`; this.low.style.color = colour(1000 / worst);
    const say = [`${this.js.toFixed(1)}ms`, String(r.calls), tris >= 1e6 ? `${(tris / 1e6).toFixed(2)}M` : `${Math.round(tris / 1000)}K`, this.renderer.getPixelRatio().toFixed(2)];
    this.cost.forEach((e, i) => { e.textContent = e.dataset.name + say[i]; });
  }

  private draw() {
    const c = this.line, k = Math.min(2, devicePixelRatio || 1), w = Math.round(W * k), h = Math.round(H * k);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d')!, have = Math.min(this.n, N);
    g.fillStyle = 'rgba(20,8,43,0.72)'; g.fillRect(0, 0, w, h);
    // to 60, or as fast as the screen goes
    let quick = Infinity;
    for (let i = 0; i < have; i++) quick = Math.min(quick, this.ms[i]);
    const top = 1000 / quick > 75 ? Math.min(240, 1000 / quick) * 1.05 : 66;
    const y = (fps: number) => h - Math.min(1, fps / top) * (h - k);
    g.fillStyle = 'rgba(255,251,224,0.28)';
    for (const mark of [30, 60]) g.fillRect(0, Math.round(y(mark)), w, Math.max(1, k / 2));
    g.lineWidth = 1.5 * k; g.lineJoin = 'round';
    let was = '', px = 0, py = 0;
    for (let i = 0; i < have; i++) {
      const fps = 1000 / this.ms[(this.n - have + i) % N], x = w - ((have - 1 - i) * w) / (N - 1), at = y(fps), col = colour(fps);
      if (col !== was) { if (was) g.stroke(); g.strokeStyle = was = col; g.beginPath(); g.moveTo(i ? px : x, i ? py : at); }
      g.lineTo(x, at); px = x; py = at;
    }
    if (was) g.stroke();
    g.strokeStyle = INK; g.lineWidth = 2 * k; g.strokeRect(0, 0, w, h);
  }
}
