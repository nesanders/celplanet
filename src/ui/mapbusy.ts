// Telling the player about the map servers. BusyPanel: on the loading screen, what's being waited for
// and the choice of skating the simpler map now or waiting. FullMapWatch: once skating on the simple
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
    const off = !navigator.onLine, sec = Math.ceil(w.left / 1000), map = w.saved ? 'SAVED MAP' : 'SIMPLE MAP';
    set(this.title, off ? "YOU'RE OFFLINE" : w.waiting ? 'STILL TRYING' : w.again ? 'STILL BUSY' : w.refused ? 'THE MAP SERVERS ARE BUSY' : 'THE MAP SERVERS ARE SLOW');
    set(this.line, w.wantsSimple ? 'Getting the simple map…'
      : `${w.server ? `Asking server ${w.server} of ${w.of}` : w.waiting ? 'All busy: next try in a few seconds' : `All ${w.of} servers turned us away`} · ${clock(w.elapsed)}${w.waiting ? ` · asking you again in ${clock(w.left)}` : ''}`);
    set(this.more, w.simple === 'failed' ? "The backup map isn't answering either."
      : w.simple === 'loading' ? 'A simpler backup map is on its way.'
      : `${w.saved ? 'The simple map saved on this device is ready' : 'The simple map is ready'}: the same streets and buildings, with less detail (no lamps, mapped trees or rides).`);
    // (left alone, the simple map starts when the wait is up)
    const auto = !w.waiting && !w.wantsSimple && w.simple === 'ready';
    set(this.simple, `SKATE THE ${map}${auto ? ` · ${sec}` : ''}`);
    this.simple.classList.toggle('hidden', w.simple === 'failed');
    this.simple.disabled = w.wantsSimple;
    this.keep.classList.toggle('hidden', w.waiting || w.wantsSimple || (w.simple === 'failed' && !w.exhausted && w.left > 0));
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
   * `auto`: try by itself; `touch`: is a finger what's playing (no keys to name);
   * `onChange`: the pause menu's line has changed
   */
  constructor(private lat: number, private lon: number, private root: HTMLElement, auto: boolean, private touch: () => boolean, private onSwitch: () => void, private onChange: () => void) {
    this.say('SIMPLE MAP', `The map servers were busy: less detail here. ${auto ? 'Still trying for the full map.' : 'Try again from the pause menu.'}`, 7);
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

  /** for the pause menu */
  get label() { return this.state === 'ready' ? 'SWITCH TO THE FULL MAP' : 'TRY FOR THE FULL MAP'; }
  get value() { return this.state === 'ready' ? 'READY' : this.state === 'trying' ? 'TRYING…' : !navigator.onLine ? 'OFFLINE' : this.missed ? 'STILL BUSY' : 'SIMPLE MAP'; }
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
    const o = this.offer = document.createElement('div'), t = this.touch();
    o.className = 'mapnote offer';
    o.innerHTML = `<b>FULL MAP READY</b><div><button class="chip yes">${t ? '' : '<kbd>1</kbd> '}SWITCH NOW</button><button class="chip no">${t ? '' : '<kbd>2</kbd> '}LATER</button></div>`;
    // (not through to the game underneath, where a click or a tap skates)
    for (const ev of ['pointerdown', 'mousedown', 'touchstart']) o.addEventListener(ev, (e) => e.stopPropagation());
    o.querySelector('.yes')!.addEventListener('click', () => this.onSwitch());
    o.querySelector('.no')!.addEventListener('click', () => this.later());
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
