import { FONTS, ICONS, PRESETS, STYLES, STYLE_LABEL, cleanText, drawTag, fontReady, randomDesign, sanitize, type FontId, type Icon, type PieceStyle, type TagDesign } from '../game/tagdesign';

// The tag maker: pick a ready-made design or build your own. Word, lettering, style, five colours,
// 3D depth, lean and tilt, drips, sparkles, haze, a swoosh and an icon, with a live preview of the
// big piece on a wall and the quick tag beside it.

const SWATCHES = ['#ff2e88', '#ff3d3d', '#ff6a00', '#ffd400', '#c6ff00', '#5cff6a', '#3cd38a', '#1ee3ff', '#2fb0ff', '#7a2cff', '#a75cff', '#ff9de0', '#ffffff', '#f4f6ff', '#9aa4c8', '#1a0f3d', '#0a0a14', '#7a3a1a'];
const COLOURS: [keyof TagDesign, string][] = [['fill', 'FILL'], ['fill2', 'FADE'], ['outline', 'OUTLINE'], ['shine', 'SHINE'], ['shadow', '3D']];
const ICON_LABEL: Record<Icon, string> = { none: '—', crown: '♛', star: '★', heart: '♥', halo: '◯', bolt: 'ϟ', arrow: '➜', eye: '◉' };

export class TagMaker {
  readonly root: HTMLElement;
  private d: TagDesign = { ...PRESETS[0] };
  private onDone: (d: TagDesign) => void = () => {};
  private piece: HTMLCanvasElement;
  private tag: HTMLCanvasElement;
  private queued = false;
  private seed = 3;
  isOpen = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'tagmaker hidden';
    this.root.innerHTML = `
      <div class="tm-panel">
        <div class="tm-head"><b>TAG MAKER</b><span>every wall you hit shows this</span><button class="tm-x" aria-label="close">✕</button></div>
        <div class="tm-body">
          <div class="tm-left">
            <div class="tm-wall"><canvas class="tm-piece" width="1024" height="512"></canvas>
              <div class="tm-quick"><canvas class="tm-tag" width="512" height="256"></canvas><span>QUICK TAG</span></div></div>
            <div class="tm-label">READY-MADE</div>
            <div class="tm-presets"></div>
          </div>
          <div class="tm-right">
            <div class="tm-label">WORD</div>
            <input class="tm-text" maxlength="10" spellcheck="false" autocomplete="off" aria-label="tag word" />
            <div class="tm-label">LETTERING</div><div class="tm-chips tm-fonts"></div>
            <div class="tm-label">STYLE</div><div class="tm-chips tm-styles"></div>
            <div class="tm-label">COLOURS</div><div class="tm-colours"></div>
            <div class="tm-label">SHAPE</div>
            <div class="tm-sliders">
              <label>3D DEPTH <input type="range" min="0" max="1" step="0.05" data-k="depth" /></label>
              <label>LEAN <input type="range" min="-1" max="1" step="0.05" data-k="slant" /></label>
              <label>TILT <input type="range" min="-1" max="1" step="0.05" data-k="tilt" /></label>
            </div>
            <div class="tm-label">EXTRAS</div><div class="tm-chips tm-toggles"></div>
            <div class="tm-label">ICON</div><div class="tm-chips tm-icons"></div>
          </div>
        </div>
        <div class="tm-foot"><button class="tm-rand">🎲 SURPRISE ME</button><button class="tm-done">SPRAY IT</button></div>
      </div>`;
    parent.appendChild(this.root);
    const $ = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    this.piece = $('.tm-piece');
    this.tag = $('.tm-tag');
    $('.tm-x').addEventListener('click', () => this.close(true));
    $('.tm-done').addEventListener('click', () => this.close(true));
    $('.tm-rand').addEventListener('click', () => { this.d = randomDesign((Math.random() * 1e9) | 0, this.d.text); this.seed = (Math.random() * 1000) | 0; void this.refresh(); });
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.close(true); });
    const text = $<HTMLInputElement>('.tm-text');
    text.addEventListener('input', () => {
      const v = cleanText(text.value);
      if (v !== text.value) text.value = v;
      if (v.trim()) { this.d.text = v.trim(); this.draw(); }
    });
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter') text.blur(); if (e.key === 'Escape') this.close(true); e.stopPropagation(); });
    // lettering chips, each in its own font
    const fonts = $('.tm-fonts');
    for (const [id, f] of Object.entries(FONTS)) {
      const b = this.chip(fonts, f.label, () => { this.d.font = id as FontId; void this.refresh(); });
      b.style.fontFamily = f.css; b.dataset.v = id;
    }
    const styles = $('.tm-styles');
    for (const st of STYLES) this.chip(styles, STYLE_LABEL[st], () => { this.d.style = st as PieceStyle; this.draw(); this.mark(); }).dataset.v = st;
    // colours: a row of swatches and a full picker per colour
    const cols = $('.tm-colours');
    for (const [k, label] of COLOURS) {
      const row = document.createElement('div');
      row.className = 'tm-crow';
      row.innerHTML = `<span>${label}</span><div class="tm-sw"></div><input type="color" data-k="${k}" aria-label="${label} colour" />`;
      const sw = row.querySelector<HTMLElement>('.tm-sw')!;
      for (const c of SWATCHES) {
        const b = document.createElement('button');
        b.style.background = c; b.title = c; b.dataset.c = c;
        b.addEventListener('click', () => { (this.d[k] as string) = c; this.draw(); this.mark(); });
        sw.appendChild(b);
      }
      row.querySelector<HTMLInputElement>('input')!.addEventListener('input', (e) => { (this.d[k] as string) = (e.target as HTMLInputElement).value; this.draw(); this.mark(false); });
      cols.appendChild(row);
    }
    this.root.querySelectorAll<HTMLInputElement>('.tm-sliders input').forEach((inp) => inp.addEventListener('input', () => { (this.d[inp.dataset.k as 'depth'] as number) = +inp.value; this.draw(); }));
    const tog = $('.tm-toggles');
    for (const [k, label] of [['drips', 'DRIPS'], ['sparkle', 'SPARKLES'], ['haze', 'SPRAY HAZE'], ['underline', 'SWOOSH']] as const) {
      this.chip(tog, label, () => { this.d[k] = !this.d[k]; this.draw(); this.mark(); }).dataset.t = k;
    }
    const icons = $('.tm-icons');
    for (const ic of ICONS) {
      const b = this.chip(icons, ICON_LABEL[ic], () => { this.d.icon = ic; this.draw(); this.mark(); });
      b.dataset.v = ic; b.title = ic;
    }
  }

  private chip(parent: HTMLElement, label: string, on: () => void) {
    const b = document.createElement('button');
    b.className = 'tm-chip';
    b.textContent = label;
    b.addEventListener('click', on);
    parent.appendChild(b);
    return b;
  }

  async open(d: TagDesign, onDone: (d: TagDesign) => void) {
    this.d = sanitize(d);
    this.onDone = onDone;
    this.isOpen = true;
    this.root.classList.remove('hidden');
    // the preset thumbnails need every font
    await Promise.all(PRESETS.map((p) => fontReady(p)));
    const pre = this.root.querySelector<HTMLElement>('.tm-presets')!;
    if (!pre.children.length) {
      PRESETS.forEach((p, i) => {
        const b = document.createElement('button');
        b.className = 'tm-pre';
        b.title = p.name;
        const c = drawTag(p, 'piece', 320, 160, i + 1);
        b.appendChild(c);
        b.addEventListener('click', () => { this.d = { ...p, text: this.d.text && this.d.text !== PRESETS.find((x) => x.name === this.d.name)?.text ? this.d.text : p.text }; void this.refresh(); });
        pre.appendChild(b);
      });
    }
    await this.refresh();
  }

  close(save: boolean) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.add('hidden');
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (save) this.onDone(sanitize({ ...this.d, name: this.d.name || 'MINE' }));
  }

  private async refresh() {
    await fontReady(this.d);
    this.root.querySelector<HTMLInputElement>('.tm-text')!.value = this.d.text;
    this.root.querySelectorAll<HTMLInputElement>('.tm-sliders input').forEach((inp) => { inp.value = String(this.d[inp.dataset.k as 'depth']); });
    this.mark();
    this.draw();
  }

  /** highlight the current choices */
  private mark(pickers = true) {
    const on = (sel: string, v: string) => this.root.querySelectorAll<HTMLElement>(sel).forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    on('.tm-fonts .tm-chip', this.d.font);
    on('.tm-styles .tm-chip', this.d.style);
    on('.tm-icons .tm-chip', this.d.icon);
    this.root.querySelectorAll<HTMLElement>('.tm-toggles .tm-chip').forEach((b) => b.classList.toggle('on', !!this.d[b.dataset.t as 'drips']));
    this.root.querySelectorAll<HTMLElement>('.tm-crow').forEach((row) => {
      const inp = row.querySelector<HTMLInputElement>('input')!, k = inp.dataset.k as 'fill';
      if (pickers) inp.value = this.d[k];
      row.querySelectorAll<HTMLElement>('.tm-sw button').forEach((b) => b.classList.toggle('on', b.dataset.c?.toLowerCase() === this.d[k].toLowerCase()));
    });
  }

  private draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      void fontReady(this.d).then(() => {
        for (const [cv, kind] of [[this.piece, 'piece'], [this.tag, 'tag']] as const) {
          const g = cv.getContext('2d')!;
          g.clearRect(0, 0, cv.width, cv.height);
          g.drawImage(drawTag(this.d, kind, cv.width, cv.height, this.seed), 0, 0);
        }
      });
    });
  }
}
