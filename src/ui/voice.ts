import { esc } from '../core/html';

// One voice. Everything the game has to say while you skate comes up in the same place, one thing at
// a time, so two messages can't land on top of each other on any screen. What gets said is a matter
// of rank:
//
//   chat    a tune's title, a crew's name, a landmark's: said only into a silence, or not at all
//   news    somebody met, a gap linked: waits its turn for a few seconds, then it's old news
//   win     a secret found, new flair: always gets its turn, in bigger letters
//   reply   the answer to a button you just pressed: now, over whatever's up (a win goes on after it)
//
// Under those is what stands: the spray prompt, a tip. It's not said but true for as long as it's
// true, and shows whenever nothing else has the floor. A prompt (there's a wall right here) also
// keeps chat and news quiet.

export type Rank = 'chat' | 'news' | 'win' | 'reply';
/** something to say: the words, their colour, a second line, and how much it matters */
export type Say = (text: string, color: string, sub?: string, rank?: Rank) => void;

interface Msg { text: string; color: string; sub: string; rank: Rank; secs: number; age: number }

const SECS: Record<Rank, number> = { chat: 2.2, news: 2.4, win: 3.2, reply: 1.3 };
/** how long one waits for its turn before it isn't worth saying */
const KEEPS: Record<Rank, number> = { chat: 0, news: 5, win: 40, reply: 0 };
const ORDER: Record<Rank, number> = { chat: 0, news: 1, win: 2, reply: 3 };
/** the quiet after a message before chat speaks up */
const HUSH = 5;
/** no more than this many waiting */
const LINE = 4;
/** letters don't shrink below this to fit on one line: they take two */
const SMALLEST = 0.62;

export class Voice {
  readonly el: HTMLElement;
  private line: HTMLElement;
  private queue: Msg[] = [];
  private cur: Msg | null = null;
  private t = 0;
  /** since anything was last said */
  private quiet = 0;
  private stands: { prompt: string; tip: string } = { prompt: '', tip: '' };
  private drawn = '';
  private timer = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'voice';
    this.line = document.createElement('div');
    this.line.className = 'vline';
    this.line.setAttribute('role', 'status');
    this.el.appendChild(this.line);
    parent.appendChild(this.el);
  }

  say(text: string, color = '#ffd400', sub = '', rank: Rank = 'news', secs = SECS[rank]) {
    const m: Msg = { text, color, sub, rank, secs, age: 0 };
    clearTimeout(this.timer);
    if (rank === 'reply') {
      if (this.cur?.rank === 'win' && this.t < this.cur.secs * 0.6) this.queue.unshift({ ...this.cur, secs: Math.max(1.4, this.cur.secs - this.t) });
      this.start(m);
      // (the game's clock stands still on the pause menu: this one's own runs on)
      this.timer = window.setTimeout(() => { if (this.cur === m) { this.cur = null; this.draw(); } }, secs * 1000 + 600);
      return;
    }
    // the same again: it's already been said, or is about to be
    if (this.cur?.text === text || this.queue.some((o) => o.text === text)) return;
    if (rank === 'chat') { if (!this.cur && !this.queue.length && !this.stands.prompt && this.quiet > HUSH) this.start(m); return; }
    this.queue.push(m);
    this.queue.sort((a, b) => ORDER[b.rank] - ORDER[a.rank]);
    if (this.queue.length > LINE) this.queue.length = LINE;
    // (a win doesn't wait for small talk to finish)
    if (!this.cur || (rank === 'win' && ORDER[this.cur.rank] < ORDER.win && this.t > 0.6)) this.next();
  }

  /** what's true just now, as HTML ('' for nothing): the spray prompt, or a tip */
  stand(what: 'prompt' | 'tip', html: string) {
    if (this.stands[what] === html) return;
    this.stands[what] = html;
    if (!this.cur) this.draw();
  }

  /** everything dropped (a new square) */
  clear() { this.queue = []; this.cur = null; this.quiet = HUSH; this.stands = { prompt: '', tip: '' }; clearTimeout(this.timer); this.draw(); }

  get busy() { return !!this.cur; }
  /** anything up at all, the map's own notes included (they stack above the line: ui/mapbusy.ts) */
  get showing() { return this.drawn !== '' || this.el.childElementCount > 1; }

  /** `hold`: hands full (spraying to the beat), nothing new now */
  update(dt: number, hold = false) {
    for (const m of this.queue) m.age += dt;
    if (this.queue.some((m) => m.age > KEEPS[m.rank])) this.queue = this.queue.filter((m) => m.age <= KEEPS[m.rank]);
    if (this.cur) {
      this.t += dt;
      if (this.t < this.cur.secs) return;
      this.cur = null; this.quiet = 0;
    } else this.quiet += dt;
    if (!hold) this.next();
    this.draw();
  }

  private next() {
    const m = this.queue[0];
    if (!m || (this.stands.prompt && m.rank !== 'win')) return;
    this.queue.shift();
    this.start(m);
  }

  private start(m: Msg) { this.cur = m; this.t = 0; this.draw(true); }

  private draw(anew = false) {
    const m = this.cur, stand = this.stands.prompt || this.stands.tip;
    const html = m ? `<b style="color:${m.color}">${esc(m.text)}</b>${m.sub ? `<small>${esc(m.sub)}</small>` : ''}` : stand;
    const kind = m ? m.rank : this.stands.prompt ? 'prompt' : 'tip';
    const l = this.line;
    if (!html) { if (l.classList.contains('show')) l.classList.remove('show'); this.drawn = ''; return; }
    if (html === this.drawn && !anew) return;
    const same = !anew && this.drawn !== '' && !m && l.dataset.k === kind;
    this.drawn = html;
    l.innerHTML = html;
    l.dataset.k = kind;
    // a pop as it comes in; what stands only changes its numbers
    if (!same) { l.classList.remove('show'); void l.offsetWidth; }
    l.classList.add('show');
    this.fit(m ? l.querySelector('b')! : null);
  }

  /** long names in smaller letters, so they stay on one line */
  private fit(b: HTMLElement | null) {
    if (!b) return;
    b.style.whiteSpace = 'nowrap';
    const room = this.el.clientWidth - 30, w = b.scrollWidth;
    if (!room || w <= room) return;
    b.style.fontSize = `${Math.max(SMALLEST, room / w)}em`;
    if (room / w < SMALLEST) b.style.whiteSpace = '';
  }
}
