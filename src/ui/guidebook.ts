import type * as THREE from 'three';
import { esc } from '../core/html';
import { CATS, ENTRIES, SNAPPED, friends, readGuide, type Entry, type Friend, type Guide } from '../game/guide';
import { getPic } from '../core/pics';
import { sitter, thumb, restThumbs } from './thumbs';

// The field guide's pages: what's to be found in this square, what's been found anywhere, and the
// photos you've taken. Opened from the pause menu (or, without a square, from the select screen).

export interface AlbumPhoto { key: string; name: string; at: string }
type Tab = 'here' | 'all' | 'friends' | 'photos';
const DID: Record<string, string> = { mark: 'You put their mark up', things: 'You found what they’d lost', photo: 'You took their picture', favour: 'You did them a favour' };
const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild as HTMLElement; };

export class GuideView {
  private root: HTMLElement;
  private body: HTMLElement;
  private tab: Tab = 'here';
  private guide: Guide | null = null;
  private album: AlbumPhoto[] = [];
  private urls: string[] = [];
  private queue: { e: Entry; box: HTMLElement }[] = [];
  private busy = false;
  private watch: IntersectionObserver;
  /** the people on the page, as pictures to be taken */
  private pals = new Map<string, Entry>();
  onClose: () => void = () => {};

  constructor(parent: HTMLElement, private renderer: THREE.WebGLRenderer) {
    this.root = el(`<div class="guide hidden" role="dialog" aria-label="Field guide"><div class="gdbook">
      <div class="gdtop"><b>FIELD GUIDE</b><div class="gdtabs"></div><button class="gdclose" title="Close" aria-label="Close">✕</button></div>
      <div class="gdbody" tabindex="-1"></div></div></div>`);
    parent.appendChild(this.root);
    this.body = this.root.querySelector('.gdbody')!;
    this.root.querySelector('.gdclose')!.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) { this.close(); return; }
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (t) this.show(t.dataset.tab as Tab);
    });
    // (pictures are made as they come into sight)
    this.watch = new IntersectionObserver((l) => {
      for (const i of l) if (i.isIntersecting) { this.watch.unobserve(i.target); const id = (i.target as HTMLElement).dataset.id, e = ENTRIES.find((q) => q.id === id) ?? this.pals.get(id ?? ''); if (e) this.queue.push({ e, box: i.target as HTMLElement }); }
      this.work();
    }, { root: this.body, rootMargin: '120px' });
  }

  get isOpen() { return !this.root.classList.contains('hidden'); }
  open(guide: Guide | null, album: AlbumPhoto[], tab?: Tab) {
    this.guide = guide; this.album = album;
    this.root.classList.remove('hidden');
    this.show(tab ?? (guide ? 'here' : 'all'));
    this.body.focus({ preventScroll: true });
  }
  close() {
    if (!this.isOpen) return;
    this.root.classList.add('hidden');
    this.clear(); this.guide = null; this.album = [];
    restThumbs();
    this.onClose();
  }
  /** keys and pads: left and right for the pages, up and down to scroll */
  turn(d: number) { const l = this.tabs(), i = l.indexOf(this.tab); this.show(l[(i + d + l.length) % l.length]); }
  scroll(px: number) { this.body.scrollTop += px; }

  private tabs(): Tab[] { return [...(this.guide ? ['here' as const] : []), 'all', 'friends', 'photos']; }
  private clear() {
    this.watch.disconnect(); this.queue = []; this.body.textContent = '';
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
  }

  private show(tab: Tab) {
    this.tab = tab; this.clear();
    const g = this.guide, book = g ? { all: g.all, places: g.places } : readGuide(), all = ENTRIES.filter((e) => book.all[e.id]).length, pals = g ? g.friends : friends();
    const label: Record<Tab, string> = { here: `THIS MAP <i>${g?.found ?? 0}/${g?.total ?? 0}</i>`, all: `EVERYWHERE <i>${all}/${ENTRIES.length}</i>`, friends: `YOUR CREW <i>${pals.length}</i>`, photos: `PHOTOS <i>${this.album.length}</i>` };
    this.root.querySelector('.gdtabs')!.innerHTML = this.tabs().map((t) => `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${label[t]}</button>`).join('');
    if (tab === 'photos') this.photos();
    else if (tab === 'friends') {
      if (pals.length) this.people(pals, 'RIDDEN WITH YOU', true); else this.body.appendChild(el('<p class="gdnone">Nobody yet. Skate up to one of the crews and press TRICK: do them a favour and they’ll ride with you.</p>'));
    } else {
      const here = tab === 'here' && g, list = here ? g.here : ENTRIES, got = (e: Entry) => (here ? g.has(e.id) : !!book.all[e.id]);
      if (here && g.place.done) this.body.appendChild(el(`<div class="gddone"><span>COMPLETE</span><small>everything there is to see in ${esc(g.place.name || 'this square mile')}</small></div>`));
      if (!here) {
        const full = book.places.filter((p) => p.done);
        this.body.appendChild(el(full.length ? `<div class="gdplaces"><b>${full.length} ${full.length === 1 ? 'MAP' : 'MAPS'} COMPLETE</b>${full.map((p) => `<span>${esc(p.name || `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`)}</span>`).join('')}</div>`
          : '<div class="gdplaces"><small>Find everything on a map and it’s listed here.</small></div>'));
      }
      if (here && g.met.length) this.people(g.met, 'YOUR CREW', false);
      for (const [cat, title] of CATS) {
        const l = list.filter((e) => e.cat === cat);
        if (!l.length) continue;
        const sec = el(`<section><h3>${title}<i>${l.filter(got).length}/${l.length}</i></h3><div class="gdgrid"></div></section>`), grid = sec.lastElementChild!;
        // (found first)
        for (const e of [...l.filter(got), ...l.filter((q) => !got(q))]) grid.appendChild(this.card(e, got(e), !!book.all[e.id], here ? '' : book.all[e.id]?.at ?? ''));
        this.body.appendChild(sec);
      }
      if (here && !list.length) this.body.appendChild(el('<p class="gdnone">Nothing but you and the hills.</p>'));
    }
    this.body.scrollTop = 0;
  }

  /** the ones who've ridden with you */
  private people(l: Friend[], title: string, where: boolean) {
    const sec = el(`<section><h3>${title}<i>${l.length}</i></h3><div class="gdgrid"></div></section>`), grid = sec.lastElementChild!;
    for (const f of l) {
      const e = sitter(f.id, f.look); this.pals.set(e.id, e);
      const line = [DID[f.did ?? ''] ?? 'Came along for the asking', where && f.at ? `Met in ${f.at}` : ''].filter(Boolean).join('. ');
      const c = el(`<div class="gdcard got"><div class="gdpic" data-id="${esc(e.id)}"></div><b>${esc(f.name)}</b><small>${esc(f.crew)}</small><small>${esc(line)}</small></div>`);
      this.watch.observe(c.firstElementChild!); grid.appendChild(c);
    }
    this.body.appendChild(sec);
  }

  private card(e: Entry, got: boolean, ever: boolean, at: string) {
    const c = el(`<div class="gdcard${got ? ' got' : ''}"><div class="gdpic" data-id="${esc(e.id)}"></div><b>${got ? esc(e.name) : '? ? ?'}</b><small>${got ? (at ? `First seen in ${esc(at)}` : '') : esc(e.clue)}</small></div>`), pic = c.firstElementChild as HTMLElement;
    // (one you've met elsewhere shows here too, faintly: you know what you're looking for)
    if (!got && ever) { c.classList.add('ever'); c.querySelector('b')!.textContent = e.name; }
    if (SNAPPED.has(e.cat) && !ever) pic.innerHTML = '<span>?</span>'; else this.watch.observe(pic);
    return c;
  }

  private photos() {
    if (!this.album.length) { this.body.appendChild(el('<p class="gdnone">No photos yet. Somebody with a camera may have a job for you: skate up to them and press TRICK.</p>')); return; }
    const grid = el('<div class="gdalbum"></div>');
    for (const p of [...this.album].reverse()) {
      const f = el(`<figure><img alt="${esc(p.name)}"><figcaption>${esc(p.name)}<small>${esc(p.at)}</small></figcaption></figure>`);
      void this.fill(f.querySelector('img')!, p.key);
      grid.appendChild(f);
    }
    this.body.appendChild(grid);
  }
  private async fill(img: HTMLImageElement, key: string) {
    const b = await getPic(key);
    if (!b || !this.isOpen) return false;
    const u = URL.createObjectURL(b); this.urls.push(u); img.src = u;
    return true;
  }

  /** a picture at a time, so the page can still be scrolled meanwhile */
  private work() {
    if (this.busy) return;
    const n = this.queue.shift();
    if (!n) return;
    this.busy = true;
    const next = () => { this.busy = false; setTimeout(() => this.work(), 0); };
    if (!this.isOpen || !n.box.isConnected) { next(); return; }
    if (SNAPPED.has(n.e.cat)) {
      const img = document.createElement('img'); img.alt = '';
      void this.fill(img, `guide:${n.e.id}`).then((ok) => { if (ok) n.box.appendChild(img); else n.box.innerHTML = '<span>✓</span>'; next(); });
    } else {
      const t = thumb(this.renderer, n.e);
      if (t) { const c = document.createElement('canvas'); c.width = t.width; c.height = t.height; c.getContext('2d')!.drawImage(t, 0, 0); n.box.appendChild(c); } else n.box.innerHTML = '<span>?</span>';
      next();
    }
  }
}

/** the little stamp for each thing found, one after another */
export class Stamps {
  private el: HTMLElement;
  private list: { name: string; n: string; first: boolean }[] = [];
  private t = 0;
  constructor(hud: HTMLElement) { this.el = document.createElement('div'); this.el.className = 'gdstamp'; hud.appendChild(this.el); }
  add(name: string, n: string, first: boolean) { this.list.push({ name, n, first }); }
  clear() { this.list = []; this.t = 0; this.el.classList.remove('show'); }
  update(dt: number) {
    if (this.t > 0) { this.t -= dt; if (this.t < 0.35) this.el.classList.remove('show'); if (this.t > 0) return; }
    const s = this.list.shift();
    if (!s) return;
    this.el.innerHTML = `<svg viewBox="0 0 24 16" width="20" height="14" aria-hidden="true"><path d="M1 8C5 1 19 1 23 8C19 15 5 15 1 8Z" fill="#fffbe0" stroke="#14082b" stroke-width="2"/><circle cx="12" cy="8" r="3.6" fill="#14082b"/></svg><b></b><i></i>${s.first ? '<em>NEW</em>' : ''}`;
    this.el.querySelector('b')!.textContent = s.name; this.el.querySelector('i')!.textContent = s.n;
    this.el.classList.add('show');
    // (quicker when there are more waiting)
    this.t = this.list.length > 2 ? 1.3 : 2.3;
  }
}
