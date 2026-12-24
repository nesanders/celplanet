// Settings > FPS MONITOR: the frame rate and a sparkline of the last few seconds (one step a frame,
// so a dip is a hitch), small, under the place's name.

/** frames kept: three seconds at 60 a second */
const N = 180, W = 90, H = 16;

export class FpsMeter {
  private box = document.createElement('div');
  private num = document.createElement('span');
  private line = document.createElement('canvas');
  /** how long each frame took, ms: a ring */
  private ms = new Float32Array(N);
  private n = 0;
  private last = 0;
  private told = 0;
  private isOn = false;

  constructor(parent: HTMLElement) {
    this.box.className = 'fps hidden';
    this.line.style.width = `${W}px`; this.line.style.height = `${H}px`;
    this.box.append(this.num, this.line);
    parent.appendChild(this.box);
  }

  get on() { return this.isOn; }
  set on(v: boolean) {
    this.isOn = v;
    this.box.classList.toggle('hidden', !v);
    this.n = 0; this.told = 0;
    this.gap();
  }

  /** nothing was being drawn (paused, loading): the time since isn't a slow frame */
  gap() { this.last = 0; }

  /** a played frame; `now` is the browser's time for it */
  tick(now: number) {
    if (!this.isOn) return;
    if (this.last && now > this.last) this.ms[this.n++ % N] = now - this.last;
    this.last = now;
    if (!this.n) return;
    this.draw();
    if (now - this.told < 250) return;
    this.told = now;
    // the rate over the last half second or so
    let t = 0, k = 0;
    for (const have = Math.min(this.n, N); k < have && t < 500; k++) t += this.ms[(this.n - 1 - k) % N];
    this.num.textContent = String(Math.round((k * 1000) / t));
  }

  private draw() {
    const c = this.line, k = Math.min(2, devicePixelRatio || 1), w = Math.round(W * k), h = Math.round(H * k);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d')!, have = Math.min(this.n, N);
    g.clearRect(0, 0, w, h);
    // up to 60, or as fast as the screen goes
    let quick = Infinity;
    for (let i = 0; i < have; i++) quick = Math.min(quick, this.ms[i]);
    const top = 1000 / quick > 75 ? Math.min(240, 1000 / quick) : 62;
    g.beginPath();
    for (let i = 0; i < have; i++) {
      const fps = 1000 / this.ms[(this.n - have + i) % N];
      g.lineTo(w - ((have - 1 - i) * w) / (N - 1), h - 2 * k - Math.min(1, fps / top) * (h - 4 * k));
    }
    // (a dark line under the light one, to read on any background)
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,8,43,0.55)'; g.lineWidth = 3 * k; g.stroke();
    g.strokeStyle = '#fffbe0'; g.lineWidth = 1.1 * k; g.stroke();
  }
}
