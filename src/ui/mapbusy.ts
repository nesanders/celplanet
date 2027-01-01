// Telling the player about the map servers. BusyPanel: on the loading screen, what's being waited for
// and the choice of skipping to the quick map. FullMapWatch: once skating on the quick
// map, a word about it, a few quiet tries for the full one, and the offer to swap when it arrives.

import type { MapWait } from '../geo/mapwait';
import { fetchFullMap } from '../geo/overpass';

const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const set = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };

export class BusyPanel {
  readonly el = document.createElement('div');
  private wait: MapWait | null = null;
  private timer = 0;
  private title: HTMLElement; private line: HTMLElement; private more: HTMLElement;
  private simple: HTMLButtonElement; private keep: HTMLButtonElement;

  constructor(private onShow: (on: boolean) => void) {
    this.el.className = 'gbusy hidden';
    this.el.setAttribute('role', 'status');
    this.el.innerHTML = '<b></b><p class="bl"></p><p class="bm"></p><div><button class="chip simple"></button><button class="chip keep">KEEP WAITING</button></div>';
    [this.title, this.line, this.more, this.simple, this.keep] = ['b', '.bl', '.bm', '.simple', '.keep'].map((q) => this.el.querySelector(q)!) as [HTMLElement, HTMLElement, HTMLElement, HTMLButtonElement, HTMLButtonElement];
    this.simple.addEventListener('click', () => { this.wait?.takeSimple(); this.draw(); });
    this.keep.addEventListener('click', () => { this.wait?.keepWaiting(); this.draw(); });
  }

  watch(w: MapWait) { this.stop(); this.wait = w; this.timer = window.setInterval(() => this.draw(), 200); }
  stop() { clearInterval(this.timer); this.wait = null; this.toggle(false); }
  private toggle(on: boolean) { if (this.el.classList.contains('hidden') === on) { this.el.classList.toggle('hidden', !on); this.onShow(on); } }

  private draw() {
    const w = this.wait;
    if (!w || w.done) { this.stop(); return; }
    this.toggle(w.show);
    if (!w.show) return;
    const off = !navigator.onLine, busy = w.refused >= w.of, name = w.saved ? 'SAVED MAP' : 'QUICK MAP';
    set(this.title, off ? "YOU'RE OFFLINE" : w.wantsSimple ? `GETTING THE ${name}` : busy ? 'THE MAP SERVERS ARE BUSY' : 'GETTING THE FULL MAP');
    set(this.line, w.wantsSimple ? 'Nearly there…'
      : `${w.server ? `Asking server ${w.server} of ${w.of}` : 'All busy: next try in a few seconds'} · ${clock(w.elapsed)}`);
    set(this.more, w.simple === 'failed' ? "The quick map isn't answering either. Still trying for the full one."
      : w.wantsSimple ? 'The full map can still take its place while you skate.'
      : `${busy ? 'Still trying. ' : ''}In a hurry? ${w.saved ? 'The quick map saved on this device is ready' : 'The quick map takes seconds'}: the same streets and buildings, but some walls, parks, rides and monuments are missing.`);
    // (left alone, the quick map starts when the wait is up)
    set(this.simple, `SKIP TO THE ${name}${w.soon ? ` · ${Math.ceil(w.left / 1000)}` : ''}`);
    this.simple.classList.toggle('hidden', w.simple === 'failed' || w.wantsSimple);
    this.keep.classList.toggle('hidden', !w.soon);
  }
}

/** when to try again for the full map, in minutes since the skate began: free servers, so not often */
const TRIES = [1, 3, 7];
/** the offer steps aside after this long (the pause menu keeps it) */
const OFFER_SECS = 25;

export class FullMapWatch {
  state: 'simple' | 'trying' | 'ready' = 'simple';
  /** the last try asked for by hand came back empty */
  private missed = false;
  private timers: number[] = [];
  private note: HTMLElement | null = null;
  private offer: HTMLElement | null = null;
  private ctl = new AbortController();

  /**
   * `auto`: try by itself; `note`: say so at the start; `device`: what's playing (so the right way to answer is named);
   * `onChange`: the pause menu's line has changed
   */
  constructor(private lat: number, private lon: number, private root: HTMLElement, auto: boolean, note: boolean, private device: () => 'keyboard' | 'gamepad' | 'touch', private onSwitch: () => void, private onChange: () => void) {
    if (note) this.say('QUICK MAP', auto ? 'The full map is on its way.' : 'The full map: from the pause menu.', 5);
    if (auto) for (const m of TRIES) this.timers.push(window.setTimeout(() => this.due(), m * 60_000));
    addEventListener('keydown', this.key, true);
  }

  dispose() {
    this.timers.forEach(clearTimeout);
    this.ctl.abort();
    removeEventListener('keydown', this.key, true);
    removeEventListener('online', this.back);
    this.note?.remove(); this.offer?.remove();
    this.note = this.offer = null;
  }

  /** the offer's up now */
  get offering() { return !!this.offer; }
  /** for the pause menu */
  get label() { return this.state === 'ready' ? 'SWITCH TO THE FULL MAP' : 'TRY FOR THE FULL MAP'; }
  get value() { return this.state === 'ready' ? 'READY' : this.state === 'trying' ? 'TRYING…' : !navigator.onLine ? 'OFFLINE' : this.missed ? 'STILL BUSY' : 'QUICK MAP'; }
  act() { if (this.state === 'ready') this.onSwitch(); else void this.look(true); }

  private back = () => { void this.look(false); };
  /** a try by the clock; offline, it waits for the connection instead */
  private due() {
    if (navigator.onLine) void this.look(false);
    else { removeEventListener('online', this.back); addEventListener('online', this.back, { once: true }); }
  }

  private async look(byHand: boolean) {
    if (this.state !== 'simple' || (byHand && !navigator.onLine)) return;
    this.state = 'trying'; this.missed = false; this.onChange();
    const ok = await fetchFullMap(this.lat, this.lon, this.ctl.signal);
    if (this.ctl.signal.aborted) return;
    this.state = ok ? 'ready' : 'simple';
    this.missed = byHand && !ok;
    this.onChange();
    if (ok) this.propose();
  }

  private say(title: string, text: string, secs: number) {
    this.note?.remove();
    const n = this.note = document.createElement('div');
    n.className = 'mapnote';
    n.innerHTML = '<b></b><span></span>';
    n.querySelector('b')!.textContent = title;
    n.querySelector('span')!.textContent = text;
    this.root.appendChild(n);
    this.timers.push(window.setTimeout(() => n.remove(), secs * 1000));
  }

  private propose() {
    this.note?.remove();
    const o = this.offer = document.createElement('div'), by = this.device(), t = by === 'touch';
    o.className = 'mapnote offer';
    o.innerHTML = `<b>FULL MAP READY</b><div><button class="chip yes">${t ? '' : '<kbd>1</kbd> '}SWITCH NOW</button><button class="chip no">${t ? '' : '<kbd>2</kbd> '}LATER</button></div>`;
    // (every button on a pad does something already: pausing goes straight to it)
    if (by === 'gamepad') o.innerHTML = '<b>FULL MAP READY</b><span>Pause to switch to it.</span>';
    // (not through to the game underneath, where a click or a tap skates)
    for (const ev of ['pointerdown', 'mousedown', 'touchstart']) o.addEventListener(ev, (e) => e.stopPropagation());
    o.querySelector('.yes')?.addEventListener('click', () => this.onSwitch());
    o.querySelector('.no')?.addEventListener('click', () => this.later());
    this.root.appendChild(o);
    this.timers.push(window.setTimeout(() => this.later(), OFFER_SECS * 1000));
  }
  private later() {
    if (!this.offer) return;
    this.offer.remove(); this.offer = null;
    this.say('FULL MAP SAVED', "Switch any time from the pause menu, or it'll be there next time you load this square.", 5);
  }

  private key = (e: KeyboardEvent) => {
    if (!this.offer || e.repeat || e.target instanceof HTMLInputElement) return;
    if (e.code === 'Digit1') this.onSwitch(); else if (e.code === 'Digit2') this.later();
  };
}
