import { PAD, type PadState } from '../core/input';

// Getting round the menus with a gamepad. Everything that can be clicked on the screen in front can be
// gone to with the stick or the d-pad (a ring shows where you are) and pressed; nothing on those screens
// has to know about it. A few things want more than a press: sliders go left and right, and the little
// map and the colour pickers are taken hold of, moved, and let go again.

const CAN = 'button, a[href], input, [role=button], .chip, .gw, .gres, .who, .grclose, .gp-tog b, .pname.mine, [data-nav]';

/** a stick or the d-pad as steps: one at once, then a run of them while it's held */
export class Steps {
  private wait = 0; private was = '';
  read(p: PadState, dt: number): [number, number] {
    let x = p.down[PAD.dRight] ? 1 : p.down[PAD.dLeft] ? -1 : 0, y = p.down[PAD.dDown] ? 1 : p.down[PAD.dUp] ? -1 : 0;
    if (!x && !y && Math.max(Math.abs(p.lx), Math.abs(p.ly)) > 0.5) { if (Math.abs(p.lx) > Math.abs(p.ly)) x = Math.sign(p.lx); else y = Math.sign(p.ly); }
    if (x) y = 0;
    const way = `${x},${y}`;
    if (!x && !y) { this.was = ''; return [0, 0]; }
    if (way !== this.was) { this.was = way; this.wait = 0.36; return [x, y]; }
    this.wait -= dt;
    if (this.wait > 0) return [0, 0];
    this.wait = 0.09;
    return [x, y];
  }
}

export interface NavScope {
  /** what it's called: where you were on it is remembered under this */
  id: string;
  roots: (HTMLElement | null)[];
  /** where to begin */
  start?: string;
}
export interface NavHooks {
  /** a text box has been pressed: type into it */
  type(el: HTMLInputElement): void;
  /** a link out of the game */
  link(a: HTMLAnchorElement): void;
  /** the little map's being dragged, in css pixels */
  drag(x: number, y: number): void;
  tick(): void;
}

const words = (el: HTMLElement) => `${el.tagName}|${el.title}|${el.dataset.k ?? el.dataset.c ?? ''}|${el.textContent}`;

export class PadNav {
  cur: HTMLElement | null = null;
  /** what's been taken hold of (the sticks move it, not you) */
  held: HTMLElement | null = null;
  /** go here as soon as there is one */
  want = '';
  private ring = document.createElement('div');
  private steps = new Steps();
  private scope: NavScope | null = null;
  private left = new Map<string, HTMLElement>();
  /** where the one you were on was, and what it said: a list drawn again is a new lot of elements */
  private at = { x: 0, y: 0, w: '' };
  private hsl: [number, number, number] = [0, 1, 0.5];

  constructor(host: HTMLElement, private hooks: NavHooks) {
    this.ring.className = 'padring hidden';
    host.appendChild(this.ring);
  }

  hide() {
    if (!this.scope && !this.cur) return;
    if (this.scope && this.cur) this.left.set(this.scope.id, this.cur);
    this.scope = null; this.cur = null; this.held = null;
    this.ring.classList.add('hidden');
  }

  private seen(el: HTMLElement) {
    if ((el as HTMLButtonElement).disabled || el.tabIndex < -1) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden';
  }
  private all(): HTMLElement[] {
    return (this.scope?.roots ?? []).flatMap((r) => (r && r.isConnected ? [...r.querySelectorAll<HTMLElement>(CAN)] : [])).filter((e) => this.seen(e));
  }
  /** the part of the screen that scrolls with it */
  private scroller(el: HTMLElement): HTMLElement | null {
    for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
    return null;
  }

  focus(el: HTMLElement | null) {
    if (el !== this.cur) this.held = null;
    this.cur = el;
    if (!el) return;
    const s = this.scroller(el);
    if (s && getComputedStyle(el).position !== 'sticky') {
      const r = el.getBoundingClientRect(), b = s.getBoundingClientRect(), m = Math.min(64, b.height / 4);
      if (r.top < b.top + m) s.scrollTop -= b.top + m - r.top; else if (r.bottom > b.bottom - m) s.scrollTop += Math.min(r.bottom - b.bottom + m, r.top - b.top - m);
    }
    // (rows that run off sideways, on a phone)
    for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollWidth > p.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(p).overflowX)) {
      const r = el.getBoundingClientRect(), b = p.getBoundingClientRect(), m = 24;
      if (r.left < b.left + m) p.scrollLeft -= b.left + m - r.left; else if (r.right > b.right - m) p.scrollLeft += Math.min(r.right - b.right + m, r.left - b.left - m);
      break;
    }
    this.mark();
  }
  private mark() {
    const el = this.cur;
    this.ring.classList.toggle('hidden', !el);
    if (!el) return;
    const r = el.getBoundingClientRect(), g = 5;
    this.at = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: words(el) };
    this.ring.classList.toggle('held', !!this.held);
    this.ring.style.transform = `translate(${Math.round(r.left - g)}px, ${Math.round(r.top - g)}px)`;
    this.ring.style.width = `${Math.round(r.width + g * 2)}px`; this.ring.style.height = `${Math.round(r.height + g * 2)}px`;
  }
  /** to the first of these, if there's one to be seen */
  to(sel: string): boolean { const e = this.all().find((q) => q.matches(sel)); if (e) this.focus(e); return !!e; }
  /** to where you were in this part, or its first thing */
  into(part: HTMLElement): boolean { const l = this.all().filter((q) => part.contains(q)), e = l.find((q) => q === this.left.get(part.className)) ?? l[0]; if (e) this.focus(e); return !!e; }
  /** leaving a part of the screen for another */
  leave(part: HTMLElement) { if (this.cur && part.contains(this.cur)) this.left.set(part.className, this.cur); }

  /** the one that way: on the same scrolling list if there is one, then anywhere in sight */
  private next(dx: number, dy: number): HTMLElement | null {
    const cur = this.cur!, c = cur.getBoundingClientRect(), home = this.scroller(cur), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best: HTMLElement | null = null, bd = Infinity;
    for (const el of this.all()) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect(), s = this.scroller(el);
      let t = r.top, b = r.bottom;
      if (s && s !== home) { const q = s.getBoundingClientRect(); t = Math.max(t, q.top); b = Math.min(b, q.bottom); if (b - t < 6) continue; }
      const x = r.left + r.width / 2, y = (t + b) / 2, ahead = dx ? (x - cx) * dx : (y - cy) * dy;
      if (ahead < 3) continue;
      const gap = Math.max(0, dx > 0 ? r.left - c.right : dx < 0 ? c.left - r.right : dy > 0 ? t - c.bottom : c.top - b);
      const off = dx ? Math.max(0, t - c.bottom, c.top - b) : Math.max(0, r.left - c.right, c.left - r.right);
      // (along a row stays on the row; a button that floats over the end of a list comes after the list)
      const d = gap * 3 + off * (dx ? 8 : 1.2) + (dx ? Math.abs(y - cy) : Math.abs(x - cx)) * 0.15 + (s === home ? 0 : 400 + (dx ? 0 : 600)) + (dy && getComputedStyle(el).position === 'sticky' ? 5000 : 0) + (dx && off > 0 && s === home ? 1200 : 0);
      if (d < bd) { bd = d; best = el; }
    }
    return best;
  }

  /** this is the screen in front now (before asking to go anywhere on it) */
  enter(scope: NavScope) {
    if (this.scope?.id !== scope.id) {
      this.hide(); this.scope = scope;
      const was = this.left.get(scope.id);
      if (was?.isConnected && this.seen(was)) this.focus(was);
    }
    this.scope = scope;
  }
  /** a turn on this screen; true if something was pressed */
  update(scope: NavScope, p: PadState, dt: number): boolean {
    this.enter(scope);
    if (this.want && this.to(this.want)) this.want = '';
    if (!this.cur || !this.cur.isConnected || !this.seen(this.cur)) {
      const l = this.all(), had = !!this.at.w && !!this.cur, far = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - this.at.x, r.top + r.height / 2 - this.at.y); };
      const same = had ? l.filter((e) => words(e) === this.at.w) : [], from = same.length ? same : l;
      this.focus((had ? from.reduce<HTMLElement | null>((a, e) => (!a || far(e) < far(a) ? e : a), null) : scope.start ? l.find((e) => e.matches(scope.start!)) : null) ?? l[0] ?? null);
    }
    const el = this.cur, [dx, dy] = this.steps.read(p, dt);
    if (!el) { this.mark(); return false; }
    if (dx || dy) this.want = '';
    if (this.held) {
      if (p.pressed[p.ok] || p.pressed[p.no]) { this.held = null; this.mark(); return true; }
      this.move(el, p, dt); this.mark();
      return true;
    }
    if (dx && el instanceof HTMLInputElement && el.type === 'range') {
      const st = Number(el.step) || 1; el.value = String(Number(el.value) + dx * st);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (dx || dy) { const n = this.next(dx, dy); if (n) { this.focus(n); this.hooks.tick(); } }
    // the right stick scrolls whatever you're in
    if (Math.abs(p.ry) > 0.1) { const s = this.scroller(this.cur!); if (s) s.scrollTop += p.ry * 900 * dt; }
    if (p.pressed[p.ok]) { this.press(this.cur!); if (this.cur?.isConnected) this.mark(); return true; }
    this.mark();
    return false;
  }

  private press(el: HTMLElement) {
    if (el instanceof HTMLAnchorElement) { this.hooks.link(el); return; }
    if (el instanceof HTMLInputElement) {
      if (el.type === 'color') { this.held = el; this.hsl = toHsl(el.value); return; }
      if (el.type !== 'range') this.hooks.type(el);
      return;
    }
    if (el.dataset.nav === 'grab') { this.held = el; return; }
    el.click();
  }
  private move(el: HTMLElement, p: PadState, dt: number) {
    const x = p.lx + (p.down[PAD.dRight] ? 0.4 : 0) - (p.down[PAD.dLeft] ? 0.4 : 0), y = p.ly + (p.down[PAD.dDown] ? 0.4 : 0) - (p.down[PAD.dUp] ? 0.4 : 0);
    if (!x && !y && !p.rx) return;
    if (!(el instanceof HTMLInputElement)) { this.hooks.drag(x * 220 * dt, y * 220 * dt); return; }
    // a colour: round the hues and up and down in lightness; the other stick for how strong it is
    const h = this.hsl; h[0] = (h[0] + x * 0.35 * dt + 1) % 1; h[2] = Math.min(1, Math.max(0, h[2] - y * 0.6 * dt)); h[1] = Math.min(1, Math.max(0, h[1] + p.rx * 0.7 * dt));
    el.value = toHex(h);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function toHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  if (!d) return [0, 1, l];
  const h = hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function toHex([h, s, l]: [number, number, number]) {
  const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h * 12) % 12; return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** what the buttons do just now, along the bottom */
export class PadBar {
  private el = document.createElement('div');
  private was = '';
  constructor(host: HTMLElement) { this.el.className = 'padbar hidden'; host.appendChild(this.el); }
  show(l: [string, string][], top = false) {
    this.el.classList.toggle('top', top);
    const html = l.map(([k, t]) => `<span><kbd>${k}</kbd>${t}</span>`).join('');
    if (html === this.was) return;
    this.was = html; this.el.innerHTML = html; this.el.classList.toggle('hidden', !l.length);
    document.body.classList.toggle('padhelp', !!l.length);
  }
}
