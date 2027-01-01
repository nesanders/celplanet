import type { MapData } from '../geo/mapdata';

// The page somebody new lands on from a link: where it goes, a picture of it, and what this is. The
// square is built behind it meanwhile, on their own device, so the picture's the real thing: streets
// roughed out as soon as the map's here, then a screenshot from the very spot in the link.

export interface Sent { name: string; /** the link has a photo to find in it: who took it, and what they had to say */ photo?: { by: string; clue: string } | null }

const W = 960, H = 540;
export class Landing {
  private el = document.createElement('div');
  private pic: HTMLCanvasElement; private note: HTMLElement; private bar: HTMLElement; private place: HTMLElement; private btn: HTMLButtonElement;
  ready = false;
  constructor(parent: HTMLElement, title: string, private sent: Sent, private go: () => void) {
    const p = sent.photo;
    this.el.className = `landing${p ? ' photo' : ''}`;
    this.el.innerHTML = `<div class="ldin">
      <div class="logo"><div class="l1">${title}</div></div>
      <div class="ldcard"><canvas width="${W}" height="${p ? W * 0.75 : H}"></canvas><div class="ldwait"><i></i><span></span></div><div class="ldplace"></div></div>
      <div class="ldtext"><h1>${p ? 'CAN YOU FIND THIS SPOT?' : 'YOU’VE BEEN SENT A PLACE TO SKATE'}</h1>
        ${p ? '<p class="ldby"></p>' : ''}
        <p>Any square mile on Earth, turned into a cartoon skate city from its real streets, buildings and hills. Grind the rails, ride the walls, spray the town, climb to the rooftops.</p>
        <button class="ldgo">SKATE IT</button><small>Free, right here in the browser. Nothing to install, nobody to sign up with.</small></div></div>`;
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!;
    this.pic = $('canvas'); this.note = $('.ldwait span'); this.bar = $('.ldwait i'); this.place = $('.ldplace'); this.btn = $('.ldgo');
    // (what came in the link is only ever text)
    if (p) $('.ldby').textContent = `${p.by} took this photo somewhere in the square. ${p.clue ? `“${p.clue}” ` : ''}Find where they stood, and take it again.`;
    this.name(sent.name); this.status('fetching the streets…', 0.03);
    this.btn.addEventListener('click', () => this.leave());
    // nothing here is for the game underneath
    for (const ev of ['pointerdown', 'pointerup', 'click', 'wheel', 'touchstart', 'touchmove', 'keydown', 'keyup']) this.el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    parent.appendChild(this.el);
    this.btn.focus({ preventScroll: true });
  }
  get root() { return this.el; }
  name(n: string) { this.place.textContent = n || 'Somewhere on Earth'; }
  status(m: string, p?: number) { this.note.textContent = m; if (p !== undefined) this.bar.style.transform = `scaleX(${p})`; }

  /** the streets round (x, z), roughed out */
  sketch(md: MapData, x: number, z: number) {
    const g = this.pic.getContext('2d')!, w = this.pic.width, h = this.pic.height, k = w / 620, X = (v: number) => (v - x) * k + w / 2, Y = (v: number) => (v - z) * k + h / 2;
    const path = (p: ArrayLike<number>) => { g.moveTo(X(p[0]), Y(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(X(p[i]), Y(p[i + 1])); };
    const near = (p: ArrayLike<number>) => { for (let i = 0; i < p.length; i += 2) if (Math.abs(p[i] - x) < 330 && Math.abs(p[i + 1] - z) < 330) return true; return false; };
    g.fillStyle = '#b9a7ef'; g.fillRect(0, 0, w, h);
    g.lineCap = g.lineJoin = 'round';
    for (const [c, add] of [['#14082b', 7], ['#fffbe0', 0]] as [string, number][]) { g.strokeStyle = c; for (const r of md.roads) if (r.layer >= 0 && near(r.pts)) { g.lineWidth = Math.max(3, r.width * k * 0.8) + add; g.beginPath(); path(r.pts); g.stroke(); } }
    const C = ['#ff2e88', '#22e4ff', '#ffd400', '#7a2cff', '#ff8a3d']; g.strokeStyle = '#14082b'; g.lineWidth = 2.5;
    md.buildings.forEach((b, i) => { if (!near(b.outer)) return; g.fillStyle = C[(i * 7) % 5]; g.beginPath(); path(b.outer); g.closePath(); g.fill(); g.stroke(); });
    this.el.classList.add('sketched');
  }
  /** the real thing */
  picture(c: HTMLCanvasElement) {
    this.pic.width = c.width; this.pic.height = c.height; this.pic.getContext('2d')!.drawImage(c, 0, 0);
    this.ready = true; this.el.classList.add('ready');
  }
  get size(): [number, number] { return this.sent.photo ? [W, W * 0.75] : [W, H]; }
  /** it can't be built just now: the loading screen underneath says why, and what can be done */
  failed(why: string) { this.status(`${why}: press the button to try again`, 0); }
  private leave() { this.el.classList.add('gone'); setTimeout(() => this.el.remove(), 350); this.go(); }
}
