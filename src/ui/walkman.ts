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

  /** called whenever the tune or the play state changes (the select screen's deck listens) */
  onChange: (() => void) | null = null;
  /** where the tape is: 1-based position and the tape length */
  get position() { return [this.idx + 1, this.tracks.length] as const; }

  /** Cue a particular tune (from the track list) and play it; the rest of the tape plays on after it. */
  playTrack(id: string) {
    const i = this.tracks.findIndex((t) => t.id === id);
    if (i < 0) return;
    const at = this.order.indexOf(i);
    // swap it into the current slot, so nothing else drops out of this pass through the tape
    [this.order[this.idx], this.order[at]] = [this.order[at], this.order[this.idx]];
    this.click(1.1);
    this.play();
  }

  play() {
    if (!this.audio || !this.seq) return;
    this.audio.resume();
    this.seq.start(this.track);
    this.playing = true;
    this.root.classList.add('on');
    this.label();
    this.flash.textContent = `▶ ${this.track.title}`;
    this.flash.classList.remove('show'); void this.flash.offsetWidth; this.flash.classList.add('show');
    this.onChange?.();
  }
  stop() { this.seq?.stop(); this.playing = false; this.root.classList.remove('on'); this.onChange?.(); }
  toggle() { this.click(); if (this.playing) this.stop(); else this.play(); }
  next() { this.click(1.2); this.step(1); if (this.playing || this.audio) this.play(); else { this.label(); this.onChange?.(); } }
  prev() { this.click(0.9); this.step(-1); if (this.playing || this.audio) this.play(); else { this.label(); this.onChange?.(); } }
  private step(d: number) {
    const n = this.tracks.length;
    // off the end of the tape: deal a fresh shuffle rather than replaying the same order
    if (d > 0 && this.idx === n - 1) { const last = this.order[this.idx]; this.deal(0, last); this.idx = 0; return; }
    this.idx = (this.idx + d + n) % n;
  }
  /** the region the deck is biased toward; set by shuffleFor */
  private region = '';
  /** weight of each track for the current region: its favourites come up about three times as often */
  private weight(i: number) { return (REGION_TRACKS[this.region] ?? []).includes(this.tracks[i].id) ? 3 : 1; }
  /** Weighted shuffle of order[from..]: every tune is in there and the order is random, but the
   *  region's favourites tend to sit nearer the front (sort by u^(1/w), Efraimidis–Spirakis). `avoid`
   *  is kept out of the first slot so a reshuffle never repeats the tune that just played. */
  private deal(from: number, avoid = -1) {
    const rest = this.order.slice(from).map((i) => ({ i, k: Math.random() ** (1 / this.weight(i)) }));
    rest.sort((a, b) => b.k - a.k);
    if (rest.length > 1 && rest[0].i === avoid) [rest[0], rest[1]] = [rest[1], rest[0]];
    this.order.splice(from, rest.length, ...rest.map((r) => r.i));
  }
  /** Random tape order biased toward the region's sound. Called at each new place: if a tune is
   *  already playing it carries on and only what's queued after it is re-dealt. */
  shuffleFor(region: string) {
    this.region = region;
    if (this.playing) { this.deal(this.idx + 1); return; }
    this.deal(0); this.idx = 0; this.label(); this.onChange?.();
  }
  shuffle() {
    this.region = '';
    this.deal(0); this.idx = 0; this.label(); this.onChange?.();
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
