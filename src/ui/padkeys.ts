import { PAD, type PadState } from '../core/input';
import { Steps } from './padnav';

// A keyboard on the screen, for typing with a gamepad: a place to look for, a name, the word on your tag.
// It writes into the text box it was opened for, a letter at a time, so whatever that box does about what's
// typed in it still happens.

const ROWS = ['1234567890', 'QWERTYUIOP', "ASDFGHJKL'", 'ZXCVBNM,.-', '!?&*$#@+ÉÑ'];
const LAST = [['SHIFT', 'shift'], ['SPACE', 'space'], ['⌫', 'back'], ['DONE', 'done']] as const;

export class PadKeys {
  private el = document.createElement('div');
  private box: HTMLInputElement | null = null;
  private then: (ok: boolean) => void = () => {};
  private r = 1; private c = 0;
  private steps = new Steps();
  private caps = false;
  private wipe = 0;

  constructor(host: HTMLElement) {
    this.el.className = 'padkeys hidden';
    host.appendChild(this.el);
    for (const ev of ['pointerdown', 'pointerup', 'click', 'touchstart', 'wheel']) this.el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => { const k = (e.target as HTMLElement).closest<HTMLElement>('[data-r]'); if (k) { this.r = Number(k.dataset.r); this.c = Number(k.dataset.c); this.hit(); } });
  }
  get isOpen() { return !!this.box; }
  /** type into this; `then` hears whether you finished or thought better of it */
  open(box: HTMLInputElement, then: (ok: boolean) => void) {
    this.box = box; this.then = then; this.r = 1; this.c = 0; this.caps = !box.value;
    box.blur();
    this.el.classList.remove('hidden'); this.draw();
  }
  close(ok: boolean) {
    if (!this.box) return;
    this.box = null; this.el.classList.add('hidden');
    this.then(ok);
  }
  private row(r: number) { return r < ROWS.length ? [...ROWS[r]] : LAST.map((l) => l[0]); }
  private put(v: string) {
    const b = this.box!;
    if (b.maxLength > 0) v = v.slice(0, b.maxLength);
    b.value = v; b.dispatchEvent(new Event('input', { bubbles: true }));
  }
  private add(ch: string) { this.put(this.box!.value + ch); this.caps = ch === ' '; }
  private hit() {
    if (!this.box) return;
    if (this.r < ROWS.length) { const ch = this.row(this.r)[this.c]; this.add(this.caps ? ch : ch.toLowerCase()); }
    else {
      const what = LAST[this.c][1];
      if (what === 'done') { this.close(true); return; }
      if (what === 'shift') this.caps = !this.caps; else if (what === 'space') this.add(' '); else this.put(this.box.value.slice(0, -1));
    }
    this.draw();
  }
  update(p: PadState, dt: number) {
    if (!this.box) return;
    // (the box went away underneath it)
    if (!this.box.isConnected) { this.close(false); return; }
    const [dx, dy] = this.steps.read(p, dt), n = ROWS.length + 1;
    let moved = !!(dx || dy);
    if (dy) { const was = this.row(this.r).length; this.r = (this.r + dy + n) % n; const now = this.row(this.r).length; if (now !== was) this.c = Math.min(now - 1, Math.floor(((this.c + 0.5) / was) * now)); }
    if (dx) { const l = this.row(this.r).length; this.c = (this.c + dx + l) % l; }
    if (p.pressed[p.ok]) { this.hit(); return; }
    if (p.pressed[p.no]) { this.close(false); return; }
    if (p.pressed[PAD.start]) { this.close(true); return; }
    if (p.pressed[PAD.l1] || p.pressed[PAD.r1]) { this.caps = !this.caps; moved = true; }
    if (p.pressed[PAD.up]) { this.add(' '); moved = true; }
    // (held, it goes on rubbing out)
    if (p.pressed[PAD.left]) { this.put(this.box.value.slice(0, -1)); this.wipe = 0.4; moved = true; }
    else if (p.down[PAD.left]) { this.wipe -= dt; if (this.wipe <= 0) { this.wipe = 0.07; this.put(this.box.value.slice(0, -1)); moved = true; } }
    if (moved) this.draw();
  }
  private draw() {
    const key = (t: string, r: number, c: number) => `<button type="button" data-r="${r}" data-c="${c}"${r === this.r && c === this.c ? ' class="on"' : t === 'SHIFT' && this.caps ? ' class="lit"' : ''}>${r < ROWS.length && !this.caps ? t.toLowerCase() : t}</button>`;
    this.el.innerHTML = `<div class="pktext"><span></span><i></i></div>${[...ROWS.keys(), ROWS.length].map((r) => `<div class="pkrow">${this.row(r).map((t, c) => key(t, r, c)).join('')}</div>`).join('')}`;
    this.el.querySelector('.pktext span')!.textContent = this.box!.value;
  }
}
