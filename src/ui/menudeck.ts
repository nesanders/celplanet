import type { Walkman } from './walkman';
import type { AudioEngine } from '../audio/engine';
import { SIDES } from '../audio/tracks';

// The select screen's music: a little tape deck in the bottom corner that plays the Walkman's tape
// while you pick a place (so the tune carries straight on into the skate). Play / pause, skip either
// way, a level meter off the master bus, and the whole tape listed by side to cue any tune you like.

export class MenuDeck {
  readonly root: HTMLElement;
  private now: HTMLElement;
  private pos: HTMLElement;
  private list: HTMLElement;
  private bars: HTMLElement[];
  private playBtn: HTMLButtonElement;
  private buf: Uint8Array<ArrayBuffer> | null = null;
  /** called when the player switches the music on or off here (main remembers it for next time) */
  onToggle: ((on: boolean) => void) | null = null;

  constructor(parent: HTMLElement, private wm: Walkman, private audio: AudioEngine | null) {
    this.root = document.createElement('div');
    this.root.className = 'gbgm';
    this.root.innerHTML = `
      <div class="gb-list hidden" role="dialog" aria-label="Track list"></div>
      <div class="gb-deck">
        <div class="gb-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="gb-now"><small><b>BGM</b> <span class="gb-pos"></span></small><div class="gb-title"><span></span></div></div>
        <div class="gb-btns">
          <button data-a="prev" aria-label="Previous tune" title="Previous tune">⏮</button>
          <button data-a="play" aria-label="Play or pause the music" title="Play / pause">▶</button>
          <button data-a="next" aria-label="Next tune" title="Next tune (T)">⏭</button>
          <button data-a="list" aria-label="Track list" title="Track list">☰</button>
        </div>
      </div>`;
    parent.appendChild(this.root);
    this.now = this.root.querySelector('.gb-title span')!;
    this.pos = this.root.querySelector('.gb-pos')!;
    this.list = this.root.querySelector('.gb-list')!;
    this.bars = [...this.root.querySelectorAll<HTMLElement>('.gb-meter i')];
    this.playBtn = this.root.querySelector('[data-a="play"]')!;
    this.root.querySelectorAll<HTMLButtonElement>('.gb-btns button').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = b.dataset.a;
      if (a === 'list') return this.showList(this.list.classList.contains('hidden'));
      if (a === 'play') { this.wm.toggle(); this.onToggle?.(this.wm.playing); }
      else if (a === 'next') { this.wm.next(); this.onToggle?.(true); }
      else if (a === 'prev') { this.wm.prev(); this.onToggle?.(true); }
    }));
    // a tap outside the list folds it away
    document.addEventListener('pointerdown', (e) => { if (!this.root.contains(e.target as Node)) this.showList(false); });
    this.buildList();
    this.refresh();
  }

  private buildList() {
    this.list.innerHTML = `<div class="gb-lhead">THE TAPE <button class="gb-shuf" title="Shuffle the tape">⤨ SHUFFLE</button></div>` + SIDES.map((s) => `
      <div class="gb-side"><b>SIDE ${s.side}</b> <i>${s.blurb}</i></div>
      ${s.tracks.map((t) => `<button class="gb-track" data-id="${t.id}"><span class="t">${t.title}</span><span class="a">${t.artist}</span><span class="b">${t.bpm}</span></button>`).join('')}`).join('');
    this.list.querySelectorAll<HTMLButtonElement>('.gb-track').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.wm.playTrack(b.dataset.id!);
      this.onToggle?.(true);
    }));
    this.list.querySelector('.gb-shuf')!.addEventListener('click', (e) => {
      e.stopPropagation();
      const was = this.wm.playing;
      this.wm.shuffle();
      if (was) this.wm.play();
    });
  }

  showList(on: boolean) {
    this.list.classList.toggle('hidden', !on);
    this.root.classList.toggle('listing', on);
    if (on) this.list.querySelector<HTMLElement>('.gb-track.cur')?.scrollIntoView({ block: 'center' });
  }

  /** redraw the title, position, play button and the list's highlight */
  refresh() {
    const t = this.wm.track, [i, n] = this.wm.position;
    this.now.textContent = `${t.title} — ${t.artist} · ${t.bpm} BPM   ✦   `;
    this.pos.textContent = `${String(i).padStart(2, '0')}/${n}`;
    this.playBtn.textContent = this.wm.playing ? '⏸' : '▶';
    this.root.classList.toggle('on', this.wm.playing);
    this.root.classList.toggle('mute', !this.audio);
    this.list.querySelectorAll<HTMLElement>('.gb-track').forEach((b) => b.classList.toggle('cur', b.dataset.id === t.id));
  }

  show(on: boolean) {
    this.root.classList.toggle('hidden', !on);
    if (!on) this.showList(false);
  }

  /** the level meter, from the master bus (called each frame while the select screen is up) */
  update() {
    const an = this.audio?.analyser;
    if (!an || !this.wm.playing) { for (const b of this.bars) b.style.transform = 'scaleY(.08)'; return; }
    if (!this.buf || this.buf.length !== an.frequencyBinCount) this.buf = new Uint8Array(an.frequencyBinCount);
    an.getByteFrequencyData(this.buf);
    // five bands, roughly log-spaced: kick, bass, mids, presence, air
    const edges = [1, 3, 8, 20, 50, 120];
    for (let k = 0; k < 5; k++) {
      let m = 0;
      for (let j = edges[k]; j < edges[k + 1]; j++) m = Math.max(m, this.buf[j]);
      this.bars[k].style.transform = `scaleY(${Math.max(0.08, (m / 255) ** 1.6).toFixed(2)})`;
    }
  }
}
