// Unified input: keyboard + mouse, gamepad and touch all feed the same action state.
import { handheld } from './device';

export type Action = 'jump' | 'shoot' | 'pass' | 'boost' | 'trick' | 'spray' | 'power' | 'ladder' | 'rocket' | 'feet' | 'map' | 'pause' | 'confirm' | 'back' | 'camReset' | 'track';

export interface Frame {
  moveX: number; moveY: number; // -1..1, y = forward
  listY: number; // up and down a list: as moveY, and a gamepad's d-pad too (its up and down do something else skating)
  camX: number; camY: number; // camera delta (radians-ish) this frame
  down: Record<Action, boolean>;
  pressed: Record<Action, boolean>;
  released: Record<Action, boolean>;
}

const ACTIONS: Action[] = ['jump', 'shoot', 'pass', 'boost', 'trick', 'spray', 'power', 'ladder', 'rocket', 'feet', 'map', 'pause', 'confirm', 'back', 'camReset', 'track'];
const blank = (): Record<Action, boolean> => Object.fromEntries(ACTIONS.map((a) => [a, false])) as Record<Action, boolean>;

// ---------------------------------------------------------------------------
// Keyboard layouts (Settings > KEYBOARD). Every layout also keeps Enter = confirm, Esc = pause/back,
// Backspace = back, and the arrow keys for menu navigation.
// ---------------------------------------------------------------------------

/** keyboard-only camera turning (for layouts without the mouse) */
export type CamKey = 'camLeft' | 'camRight';
export interface KeyLayout {
  id: string; name: string; blurb: string;
  move: { up: string[]; down: string[]; left: string[]; right: string[] };
  keys: Record<string, (Action | CamKey)[]>;
  /** mouse look + left click shoot / right click pass */
  mouse: boolean;
}

export const LAYOUTS: KeyLayout[] = [
  {
    id: 'mouse', name: 'KEYS + MOUSE', mouse: true,
    blurb: 'WASD skate, Space jump, Shift boost (AIR DASH in the air), left click or Q trick (or HITCH behind a car), F or middle click spray paint, E fires a power-up, G puts up a ladder, C fires the rocket jump, X takes the blades off (and puts them on), mouse looks, R recentres the camera, T skips to the next tune on the Walkman.',
    move: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] },
    keys: {
      Space: ['jump', 'confirm'], ShiftLeft: ['boost'], KeyQ: ['trick'], KeyR: ['camReset'], KeyT: ['track'], KeyE: ['power'], KeyG: ['ladder'], KeyC: ['rocket'], KeyX: ['feet'], KeyF: ['spray'], KeyP: ['pause'],
    },
  },
  {
    id: 'twohand', name: 'TWO-HAND', mouse: false,
    blurb: 'Both hands on the keys. Left: WASD skate, Space jump, Shift boost (AIR DASH in the air). Right: J or I trick, K or L spray paint, H power-up, N ladder, Y rocket jump, B blades off and on, U / O turn the camera, ; recentres, T next tune.',
    move: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] },
    keys: {
      Space: ['jump', 'confirm'], ShiftLeft: ['boost'], KeyJ: ['trick'], KeyI: ['trick'], KeyK: ['spray'], KeyL: ['spray'], KeyH: ['power'], KeyN: ['ladder'], KeyY: ['rocket'], KeyB: ['feet'], KeyT: ['track'],
      KeyU: ['camLeft'], KeyO: ['camRight'], Semicolon: ['camReset'], KeyP: ['pause'],
    },
  },
  {
    id: 'arrows', name: 'ARROWS', mouse: false,
    blurb: 'Classic arcade. Arrow keys skate; Space jump, Shift boost (AIR DASH in the air), Z or A trick, C or S spray paint, V power-up, B ladder, D rocket jump, F blades off and on, Q / E turn the camera, W recentres, T next tune.',
    move: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] },
    keys: {
      KeyZ: ['trick'], KeyA: ['trick'], KeyX: ['trick'], KeyC: ['spray'], KeyS: ['spray'], KeyV: ['power'], KeyB: ['ladder'], KeyD: ['rocket'], KeyF: ['feet'], Space: ['jump', 'confirm'], ShiftLeft: ['boost'], KeyT: ['track'],
      KeyQ: ['camLeft'], KeyE: ['camRight'], KeyW: ['camReset'], KeyP: ['pause'],
    },
  },
];
const ALWAYS: Record<string, Action[]> = { Escape: ['pause', 'back'], Enter: ['confirm'], Backspace: ['back'], Tab: ['map'], KeyM: ['map'] };

/** Human-readable name for a key code. */
export function keyLabel(code: string): string {
  const named: Record<string, string> = {
    Space: 'SPACE', ShiftLeft: 'SHIFT', ShiftRight: 'R-SHIFT', Semicolon: ';', Quote: "'", Enter: 'ENTER', Escape: 'ESC',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: 'BKSP',
  };
  return named[code] ?? code.replace(/^Key/, '').replace(/^Digit/, '');
}

/** The keys bound to an action (or camera turn) in a layout, as labels. */
export function keysFor(layout: KeyLayout, act: Action | CamKey | 'move'): string[] {
  if (act === 'move') {
    const m = layout.move;
    return [m.up[0], m.left[0], m.down[0], m.right[0]].map(keyLabel);
  }
  return Object.entries(layout.keys).filter(([, a]) => a.includes(act)).map(([k]) => keyLabel(k));
}

export type Device = 'keyboard' | 'gamepad' | 'touch';

// ---------------------------------------------------------------------------
// Gamepads. Buttons go by where they are (the browser's standard numbering): 0 is the bottom one of the
// four, whatever's printed on it. What to call each depends on whose pad it is.
// ---------------------------------------------------------------------------
export const PAD = { down: 0, right: 1, left: 2, up: 3, l1: 4, r1: 5, l2: 6, r2: 7, view: 8, start: 9, l3: 10, r3: 11, dUp: 12, dDown: 13, dLeft: 14, dRight: 15 } as const;
type PadKind = 'xbox' | 'ps' | 'nin';
const PAD_NAMES: Record<PadKind, string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'VIEW', 'MENU', 'L3', 'R3'],
  ps: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'SHARE', 'OPTIONS', 'L3', 'R3'],
  nin: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3'],
};
const DPAD = ['D-PAD UP', 'D-PAD DOWN', 'D-PAD LEFT', 'D-PAD RIGHT'];
const padKind = (id: string): PadKind => (/054c|playstation|dualsense|dualshock|^wireless controller/i.test(id) ? 'ps' : /057e|nintendo|joy-?con|switch pro|^pro controller/i.test(id) ? 'nin' : 'xbox');
/** the pad as it is this frame, for the screens round the game (ui/padnav.ts) */
export class PadState {
  lx = 0; ly = 0; rx = 0; ry = 0; lt = 0; rt = 0;
  down: boolean[] = Array(16).fill(false);
  /** gone down since the last look */
  pressed: boolean[] = Array(16).fill(false);
  kind: PadKind = 'xbox';
  /** one's been used since the page opened */
  seen = false;
  /** anything on it held or pushed */
  get busy() { return this.down.some(Boolean) || Math.abs(this.lx) + Math.abs(this.ly) + Math.abs(this.rx) + Math.abs(this.ry) > 0; }
  /** yes and no: the bottom button and the right one, but on a Nintendo pad the other way about */
  get ok(): number { return this.kind === 'nin' ? PAD.right : PAD.down; }
  get no(): number { return this.kind === 'nin' ? PAD.down : PAD.right; }
  name(i: number) { return PAD_NAMES[this.kind][i] ?? DPAD[i - 12] ?? ''; }
}
/** a pad the browser has no standard layout for: most of those on Linux have the triggers and the d-pad among the sticks */
function readPad(p: Gamepad) {
  const ax = (i: number) => p.axes[i] ?? 0, b: number[] = [];
  const raw = (i: number) => { const x = p.buttons[i]; return x ? Math.max(x.value, x.pressed ? 1 : 0) : 0; };
  if (p.mapping === 'standard' || p.axes.length < 8) {
    for (let i = 0; i < 16; i++) b.push(raw(i));
    return { ax: [ax(0), ax(1), ax(2), ax(3)], b };
  }
  for (const i of [0, 1, 2, 3, 4, 5]) b.push(raw(i));
  b.push((ax(2) + 1) / 2, (ax(5) + 1) / 2, raw(6), raw(7), raw(9), raw(10), +(ax(7) < -0.5), +(ax(7) > 0.5), +(ax(6) < -0.5), +(ax(6) > 0.5));
  return { ax: [ax(0), ax(1), ax(3), ax(4)], b };
}

export class Input {
  frame: Frame = { moveX: 0, moveY: 0, listY: 0, camX: 0, camY: 0, down: blank(), pressed: blank(), released: blank() };
  /** what's being played with now; `onDevice` hears when it changes */
  get lastDevice(): Device { return this.device; }
  private device: Device = 'keyboard';
  onDevice: ((d: Device) => void) | null = null;
  private use(d: Device) { if (d === this.device) return; this.device = d; this.onDevice?.(d); }
  /** when a finger was last on the screen: the browser sends a pretend mouse click after a tap, which isn't a mouse */
  private fingerAt = -1e9;
  /** how each gamepad's sticks sat when it was first seen, till something on it's been moved */
  private idlePads = new Map<string, number[] | null>();
  private keys = new Set<string>();
  /** keys pressed since the last poll: a tap shorter than one frame still registers */
  private taps = new Set<string>();
  private mouseBtn = new Set<number>();
  private mouseTaps = new Set<number>();
  private mouseDX = 0; private mouseDY = 0;
  private prevDown = blank();
  private touchMove = { x: 0, y: 0 };
  private touchCam = { x: 0, y: 0 };
  private touchBtns = new Set<Action>();
  /** touch presses since the last poll: a tap shorter than a frame still counts */
  private touchTaps = new Set<Action>();
  pointerLocked = false;
  layout: KeyLayout = LAYOUTS[0];
  private lastPoll = performance.now();
  mouseSensitivity = 0.0028;
  invertY = false;
  /** how fast the right stick turns the camera (1: as it comes), and whether the pad shakes */
  stickSpeed = 1;
  shake = true;
  readonly pad = new PadState();
  touchUI: HTMLElement | null = null;

  constructor(private canvas: HTMLElement) {
    const typing = (e: Event) => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'); };
    window.addEventListener('keydown', (e) => {
      if (e.repeat || typing(e)) return;
      this.keys.add(e.code);
      this.taps.add(e.code);
      if (e.code && !/^(Audio|Media|Browser|Volume|Power|Launch)/.test(e.code)) this.use('keyboard'); // (a phone's volume buttons are keys too)
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseBtn.clear(); this.taps.clear(); this.mouseTaps.clear(); });
    canvas.addEventListener('mousedown', (e) => {
      if (performance.now() - this.fingerAt < 1500) return; // (a tap's echo)
      this.mouseBtn.add(e.button);
      this.mouseTaps.add(e.button);
    });
    window.addEventListener('mouseup', (e) => { this.mouseBtn.delete(e.button); if (e.button === 3 || e.button === 4) e.preventDefault(); /* side buttons: no browser back */ });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; }
    });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === canvas; });
    if (handheld() || 'ontouchstart' in window) this.device = 'touch';
    // (a real mouse: a tap's echo never calls itself one here)
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') this.use('keyboard'); }, { passive: true, capture: true });
    // (caught on the way down, so nothing on the page can keep it from us)
    window.addEventListener('touchstart', () => { this.fingerAt = performance.now(); this.use('touch'); }, { passive: true, capture: true });
    for (const t of ['touchend', 'touchcancel'] as const) window.addEventListener(t, () => { this.fingerAt = performance.now(); }, { passive: true, capture: true });
  }

  requestPointerLock() {
    if (this.lastDevice === 'touch') return;
    try { (this.canvas as HTMLCanvasElement).requestPointerLock?.(); } catch { /* ignore */ }
  }
  exitPointerLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  // --- touch hooks (wired by TouchControls)
  letGo() { this.touchMove.x = this.touchMove.y = 0; this.touchBtns.clear(); }
  setTouchMove(x: number, y: number) { this.touchMove.x = x; this.touchMove.y = y; }
  addTouchCam(dx: number, dy: number) { this.touchCam.x += dx; this.touchCam.y += dy; }
  setTouchButton(a: Action, on: boolean) { if (on) { this.touchBtns.add(a); this.touchTaps.add(a); } else this.touchBtns.delete(a); }

  poll() {
    const f = this.frame;
    const down = blank();
    let mx = 0, my = 0;
    const k = new Set([...this.keys, ...this.taps]);
    this.taps.clear();
    const L = this.layout, any = (codes: string[]) => codes.some((c) => k.has(c));
    // the arrow keys always steer too (menus, and a fallback for every layout)
    if (any(L.move.up) || k.has('ArrowUp')) my += 1;
    if (any(L.move.down) || k.has('ArrowDown')) my -= 1;
    if (any(L.move.right) || k.has('ArrowRight')) mx += 1;
    if (any(L.move.left) || k.has('ArrowLeft')) mx -= 1;
    let camTurn = 0;
    for (const code of k) {
      for (const a of L.keys[code] ?? []) {
        if (a === 'camLeft') camTurn -= 1; else if (a === 'camRight') camTurn += 1; else down[a] = true;
      }
      for (const a of ALWAYS[code] ?? []) down[a] = true;
    }
    const mb = new Set([...this.mouseBtn, ...this.mouseTaps]);
    this.mouseTaps.clear();
    if (mb.has(0) && this.pointerLocked) down.trick = true;
    if (mb.has(2) && this.pointerLocked) down.boost = true;
    if (mb.has(1) && this.pointerLocked) down.spray = true;
    
    let cx = this.mouseDX * this.mouseSensitivity;
    let cy = this.mouseDY * this.mouseSensitivity * (this.invertY ? -1 : 1);
    // keyboard camera turning: ~2 rad/s
    const now = performance.now(), pdt = Math.min(0.1, (now - this.lastPoll) / 1000);
    this.lastPoll = now;
    cx += camTurn * 2.0 * pdt;
    this.mouseDX = this.mouseDY = 0;

    // gamepads (any that are plugged in, together)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [], P = this.pad, held = Array<number>(16).fill(0);
    P.lx = P.ly = P.rx = P.ry = 0;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      // some phones say they've a gamepad when they haven't: one doesn't count till something on it's moved
      const was = this.idlePads.get(p.id);
      if (was === undefined) { this.idlePads.set(p.id, [...p.axes]); continue; }
      if (was) { if (!p.buttons.some((x) => x.pressed) && !p.axes.some((v, i) => Math.abs(v - (was[i] ?? 0)) > 0.35)) continue; this.idlePads.set(p.id, null); }
      const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : Math.min(1, Math.max(-1, (v - Math.sign(v) * 0.18) / 0.82))), { ax, b } = readPad(p);
      const [lx, ly, rx, ry] = ax.map(dz);
      if (Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0 || b.some((v) => v > 0.5)) { this.use('gamepad'); P.kind = padKind(p.id); P.seen = true; }
      P.lx += lx; P.ly += ly; P.rx += rx; P.ry += ry;
      b.forEach((v, i) => { held[i] = Math.max(held[i], v); });
    }
    P.lt = held[PAD.l2]; P.rt = held[PAD.r2];
    for (let i = 0; i < 16; i++) { const on = held[i] > 0.5; P.pressed[i] = on && !P.down[i]; P.down[i] = on; }
    {
      const b = P.down;
      mx += P.lx; my -= P.ly;
      cx += P.rx * 3.3 * pdt * this.stickSpeed; cy += P.ry * 2.4 * pdt * this.stickSpeed * (this.invertY ? -1 : 1);
      if (b[P.ok]) down.confirm = true;
      if (b[P.no]) down.back = true;
      if (b[PAD.down]) down.jump = true;
      if (b[PAD.right]) down.spray = true;
      if (b[PAD.left] || b[PAD.l1]) down.trick = true;
      if (b[PAD.up]) down.power = true; // fires a power-up
      if (b[PAD.l2] || b[PAD.r2]) down.boost = true;
      if (b[PAD.r1]) down.track = true;
      if (b[PAD.start]) down.pause = true;
      if (b[PAD.view]) down.map = true; // hold for the map
      if (b[PAD.r3]) down.camReset = true;
      if (b[PAD.l3]) down.ladder = true;
      if (b[PAD.dUp]) down.rocket = true; // rocket jump
      if (b[PAD.dDown]) down.feet = true; // blades off, blades on
      if (b[PAD.dLeft]) mx -= 1;
      if (b[PAD.dRight]) mx += 1;
    }

    // touch
    mx += this.touchMove.x; my += this.touchMove.y;
    cx += this.touchCam.x; cy += this.touchCam.y;
    this.touchCam.x = this.touchCam.y = 0;
    for (const a of this.touchBtns) down[a] = true;
    for (const a of this.touchTaps) down[a] = true;
    this.touchTaps.clear();

    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    // edges and camera deltas accumulate until consumed by a simulation step
    f.moveX = mx; f.moveY = my; f.listY = this.pad.down[PAD.dUp] ? 1 : this.pad.down[PAD.dDown] ? -1 : my; f.camX += cx; f.camY += cy;
    for (const a of ACTIONS) {
      f.pressed[a] = f.pressed[a] || (down[a] && !this.prevDown[a]);
      f.released[a] = f.released[a] || (!down[a] && this.prevDown[a]);
      f.down[a] = down[a];
    }
    this.prevDown = down;
  }

  /** After a fixed-step update consumed this frame's edges, clear them so extra substeps don't repeat them. */
  consumeEdges() {
    const f = this.frame;
    for (const a of ACTIONS) { f.pressed[a] = false; f.released[a] = false; }
    f.camX = 0; f.camY = 0;
  }

  /** shake the pad, if that's what's being played with */
  rumble(strength = 0.5, ms = 120) {
    if (!this.shake || this.device !== 'gamepad') return;
    for (const p of navigator.getGamepads?.() ?? []) {
      const act = (p as Gamepad | null)?.vibrationActuator as unknown as { playEffect?: (t: string, o: object) => Promise<unknown> } | undefined;
      act?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) })?.catch?.(() => { /* not one that shakes */ });
    }
  }
}
