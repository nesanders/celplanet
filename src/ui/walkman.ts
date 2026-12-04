import type { AudioEngine } from '../audio/engine';
import { Sequencer, type Track } from '../audio/sequencer';
import { TAPE, REGION_TRACKS } from '../audio/tracks';

// The player's Walkman: a little cassette deck in the corner of the HUD. Tape reels turn while it
// plays, the label scrolls the track, and the buttons (or T / RB) skip through the tape.

export class Walkman {
  readonly root: HTMLElement;
  readonly seq: Sequencer;
  private idx = 0;
  private titleEl: HTMLElement;
  private reels: HTMLElement[];
  private flash: HTMLElement;
  playing = false;
  private order: number[];

  constructor(parent: HTMLElement, private audio: AudioEngine | null, public tracks: Track[] = TAPE) {
    this.seq = audio ? new Sequencer(audio) : (null as unknown as Sequencer);
    this.order = tracks.map((_, i) => i);
    this.root = document.createElement('div');
    this.root.className = 'walkman';
    this.root.innerHTML = `
      <div class="wm-body">
        <div class="wm-brand">CEL-MAN <i>AUTO REVERSE</i></div>
        <div class="wm-window"><b class="reel"></b><div class="wm-label"><span></span></div><b class="reel"></b></div>
        <div class="wm-btns"><button data-a="prev" aria-label="previous">⏮</button><button data-a="play" aria-label="play or pause">⏯</button><button data-a="next" aria-label="next">⏭</button></div>
      </div>
      <button class="wm-mini" aria-label="Walkman"><b class="reel"></b><span>♪</span><b class="reel"></b></button>
      <div class="wm-flash"></div>`;
    parent.appendChild(this.root);
    this.titleEl = this.root.querySelector('.wm-label span')!;
    this.reels = [...this.root.querySelectorAll<HTMLElement>('.reel')];
    this.flash = this.root.querySelector('.wm-flash')!;
    this.root.querySelectorAll('button').forEach((b) => {
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const a = (b as HTMLElement).dataset.a;
        if (a === 'next') this.next();
        else if (a === 'prev') this.prev();
        else this.toggle();
      });
    });
    // on touch screens the deck folds into a little cassette button: tap it to open, it folds itself away again
    let fold = 0;
    this.root.querySelector('.wm-mini')!.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      clearTimeout(fold);
      this.root.classList.toggle('open');
      if (this.root.classList.contains('open')) fold = window.setTimeout(() => this.root.classList.remove('open'), 4500);
    });
    this.root.querySelector('.wm-btns')!.addEventListener('pointerdown', () => {
      clearTimeout(fold);
      fold = window.setTimeout(() => this.root.classList.remove('open'), 4500);
    });
    this.label();
  }

  get track() { return this.tracks[this.order[this.idx]]; }

  private label() {
    const t = this.track;
    this.titleEl.textContent = `${String(this.idx + 1).padStart(2, '0')}  ${t.title} — ${t.artist}   ✦   `;
  }

  private click(rate = 1) { this.audio?.fx('tick', 0.5, rate); this.audio?.fx('thump', 0.25, 2.2); }

  play() {
    if (!this.audio || !this.seq) return;
    this.audio.resume();
    this.seq.start(this.track);
    this.playing = true;
    this.root.classList.add('on');
    this.label();
    this.flash.textContent = `▶ ${this.track.title}`;
    this.flash.classList.remove('show'); void this.flash.offsetWidth; this.flash.classList.add('show');
  }
  stop() { this.seq?.stop(); this.playing = false; this.root.classList.remove('on'); }
  toggle() { this.click(); if (this.playing) this.stop(); else this.play(); }
  next() { this.click(1.2); this.idx = (this.idx + 1) % this.tracks.length; if (this.playing || this.audio) this.play(); else this.label(); }
  prev() { this.click(0.9); this.idx = (this.idx + this.tracks.length - 1) % this.tracks.length; if (this.playing || this.audio) this.play(); else this.label(); }
  /** Shuffle, then put a tune first: any of them can come up, but the region's favourites are three times as likely. */
  shuffleFor(region: string) {
    this.shuffle();
    const fav = REGION_TRACKS[region] ?? [];
    const w = this.order.map((i) => (fav.includes(this.tracks[i].id) ? 3 : 1));
    let r = Math.random() * w.reduce((x, y) => x + y, 0), k = 0;
    while (k < w.length - 1 && (r -= w[k]) >= 0) k++;
    const [pick] = this.order.splice(k, 1);
    this.order.unshift(pick);
    this.idx = 0; this.label();
  }
  shuffle() {
    for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]]; }
    this.idx = 0; this.label();
  }

  /** advance to the next tune at the end of a full pass through the song */
  update() {
    if (!this.playing || !this.seq) return;
    const b = this.seq.beats;
    for (const r of this.reels) r.style.transform = `rotate(${(b * 90) % 360}deg)`;
    const t = this.track;
    const total = t.song.reduce((n, s) => n + s.bars, 0);
    const loopBars = t.song.slice(t.loopTo).reduce((n, s) => n + s.bars, 0);
    // play each song through once, plus one loop of its body, then move on
    if (b / 4 >= total + loopBars) this.next();
  }

  show(on: boolean) { this.root.classList.toggle('hidden', !on); }
}
