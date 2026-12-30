import type { Input, Action } from '../core/input';

/** On-screen controls: floating stick on the left, JUMP / TRICK (SPRAY by a wall) / BOOST on the right, drag anywhere else to look. */
export class TouchControls {
  root: HTMLElement;
  private stick: HTMLElement;
  private knob: HTMLElement;
  private stickId: number | null = null;
  private camId: number | null = null;
  private origin = { x: 0, y: 0 };
  private camLast = { x: 0, y: 0 };

  private holdTimer = 0;
  private act: HTMLElement;
  private feet: HTMLElement;
  private jump: HTMLElement;
  private spray = false;
  private holdAt = { x: 0, y: 0 };

  /** `onHold`: a finger left in one place on the view (not on a button) for over a second, with the other thumb off the stick */
  constructor(private parent: HTMLElement, private input: Input, onPause: () => void, private onHold?: (x: number, y: number) => void) {
    this.root = document.createElement('div');
    this.root.className = 'touch hidden';
    parent.appendChild(this.root);
    const zone = document.createElement('div');
    zone.className = 'tzone';
    this.root.appendChild(zone);
    this.stick = document.createElement('div');
    this.stick.className = 'tstick';
    this.knob = document.createElement('div');
    this.knob.className = 'tknob';
    this.stick.appendChild(this.knob);
    this.root.appendChild(this.stick);
    // each button remembers what it pressed, so a label that changes under the thumb lets go of the right action
    const btn = (a: Action | (() => Action), label: string, cls: string) => {
      const b = document.createElement('div');
      b.className = `tbtn ${cls}`;
      b.textContent = label;
      let held: Action | null = null;
      b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); held = typeof a === 'function' ? a() : a; this.input.setTouchButton(held, true); b.classList.add('on'); }, { passive: false });
      const off = (e: TouchEvent) => { e.preventDefault(); if (held) this.input.setTouchButton(held, false); held = null; b.classList.remove('on'); };
      b.addEventListener('touchend', off, { passive: false });
      b.addEventListener('touchcancel', off, { passive: false });
      this.root.appendChild(b);
      return b;
    };
    this.jump = btn('jump', 'JUMP', 'b-jump');
    // TRICK, or SPRAY when there's a wall to paint in reach (or a piece under way)
    this.act = btn(() => (this.spray ? 'spray' : 'trick'), 'TRICK', 'b-trick');
    btn('boost', 'BOOST', 'b-boost');
    btn('power', 'MAG', 'b-mag');
    btn('ladder', 'LADDER', 'b-ladder');
    btn('rocket', 'ROCKET', 'b-rocket');
    this.feet = btn('feet', 'ON FOOT', 'b-feet');
    const pause = document.createElement('div');
    pause.className = 'tpause';
    pause.textContent = 'II';
    pause.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); onPause(); }, { passive: false });
    this.root.appendChild(pause);

    // a finger we never heard the last of (a call came in, the app went away): forget it, or the stick's stuck
    const gone = () => { this.stickId = this.camId = null; clearTimeout(this.holdTimer); this.knob.style.transform = ''; this.stick.classList.remove('on'); for (const b of this.root.querySelectorAll('.tbtn.on')) b.classList.remove('on'); this.input.letGo(); };
    this.reset = gone;
    document.addEventListener('visibilitychange', gone); window.addEventListener('blur', gone); window.addEventListener('pagehide', gone);
    zone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const here = new Set(Array.from(e.touches, (t) => t.identifier));
      if (this.stickId !== null && !here.has(this.stickId)) { this.stickId = null; this.input.setTouchMove(0, 0); }
      if (this.camId !== null && !here.has(this.camId)) this.camId = null;
      for (const t of Array.from(e.changedTouches)) {
        if (t.clientX < innerWidth * 0.45 && this.stickId === null) {
          this.stickId = t.identifier;
          this.origin = { x: t.clientX, y: t.clientY };
          this.stick.style.left = `${t.clientX}px`; this.stick.style.top = `${t.clientY}px`;
          this.stick.classList.add('on');
        } else if (this.camId === null) {
          this.camId = t.identifier;
          this.camLast = { x: t.clientX, y: t.clientY };
          this.holdAt = { x: t.clientX, y: t.clientY };
          clearTimeout(this.holdTimer);
          const id = t.identifier;
          if (this.onHold && this.stickId === null) this.holdTimer = window.setTimeout(() => {
            if (this.camId !== id || this.stickId !== null) return;
            this.camId = null;
            navigator.vibrate?.(20);
            this.onHold!(this.holdAt.x, this.holdAt.y);
          }, 1200);
        }
      }
    }, { passive: false });
    zone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) {
          const R = 56;
          let dx = t.clientX - this.origin.x, dy = t.clientY - this.origin.y;
          const l = Math.hypot(dx, dy);
          if (l > R) { dx *= R / l; dy *= R / l; }
          this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
          this.input.setTouchMove(dx / R, -dy / R);
        } else if (t.identifier === this.camId) {
          if (Math.hypot(t.clientX - this.holdAt.x, t.clientY - this.holdAt.y) > 8) clearTimeout(this.holdTimer);
          this.input.addTouchCam((t.clientX - this.camLast.x) * 0.007, (t.clientY - this.camLast.y) * 0.005);
          this.camLast = { x: t.clientX, y: t.clientY };
        }
      }
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) {
          this.stickId = null;
          this.input.setTouchMove(0, 0);
          this.knob.style.transform = '';
          this.stick.classList.remove('on');
        } else if (t.identifier === this.camId) { this.camId = null; clearTimeout(this.holdTimer); }
      }
    };
    zone.addEventListener('touchend', end);
    zone.addEventListener('touchcancel', end);
  }

  /** the action button reads SPRAY while there's paint work in reach */
  setSpray(on: boolean) {
    if (on === this.spray) return;
    this.spray = on;
    this.act.textContent = on ? 'SPRAY' : 'TRICK';
    this.act.classList.toggle('spray', on);
  }

  /** on foot there are no tricks: the button's only there when there's something to spray, or somebody to answer */
  setIdle(on: boolean) { this.act.classList.toggle('idle', on); }

  /** painting a piece: only the stick, SPRAY, and a way out of it */
  setPainting(on: boolean) { const t = on ? 'LEAVE' : 'JUMP'; if (this.jump.textContent !== t) this.jump.textContent = t; }

  setFeet(foot: boolean) {
    const t = foot ? 'BLADES' : 'ON FOOT';
    if (this.feet.textContent !== t) this.feet.textContent = t;
  }

  private reset = () => {};
  show(on: boolean) { if (!on) this.reset(); this.root.classList.toggle('hidden', !on); this.parent.classList.toggle('touch-on', on); }
}
