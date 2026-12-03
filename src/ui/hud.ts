import type { MapData } from '../geo/mapdata';
import type { Session } from '../game/session';
import { CAN_MAX, type Graffiti } from '../game/graffiti';

const el = (tag: string, cls: string, parent?: HTMLElement, html = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
};

/** In-game overlay: where you are, boost, trick feed, combo, style points and a rotating minimap. */
export class HUD {
  root: HTMLElement;
  private place: HTMLElement;
  private coords: HTMLElement;
  private boostFill: HTMLElement;
  private tricks: HTMLElement;
  private comboEl: HTMLElement;
  private scoreEl: HTMLElement;
  private announceEl: HTMLElement;
  private hintEl: HTMLElement;
  private map: HTMLCanvasElement;
  private mapBase: HTMLCanvasElement | null = null;
  /** street names for the big map: [text, x, z, angle] in world metres */
  private labels: { text: string; x: number; z: number; a: number; major: boolean }[] = [];
  private half = 804;
  private shownScore = 0;
  private hintT = 0;
  private paint: HTMLElement;
  private cansEl: HTMLElement;
  private wallsEl: HTMLElement;
  private promptEl: HTMLElement;
  private beatBar: HTMLCanvasElement;
  private shownCans = -1;
  /** the graffiti layer of the current square */
  graffiti: Graffiti | null = null;
  /** what to call the spray button on the current device */
  sprayKey = 'F';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud hidden', parent);
    const loc = el('div', 'loc', this.root);
    this.place = el('div', 'lplace', loc);
    this.coords = el('div', 'lcoord', loc);
    this.scoreEl = el('div', 'style', this.root, '0');
    const meters = el('div', 'meters', this.root);
    const bm = el('div', 'meter boost', meters);
    el('div', 'mlabel', bm, 'BOOST');
    const bt = el('div', 'mtrack', bm);
    this.boostFill = el('div', 'mfill', bt);
    this.tricks = el('div', 'tricks', this.root);
    this.comboEl = el('div', 'combo', this.root);
    this.announceEl = el('div', 'announce', this.root);
    this.hintEl = el('div', 'hint', this.root);
    this.map = el('canvas', 'minimap', this.root) as HTMLCanvasElement;
    this.map.width = this.map.height = 320;
    this.paint = el('div', 'paint', this.root);
    this.cansEl = el('div', 'cans', this.paint);
    this.wallsEl = el('div', 'walls', this.paint);
    this.promptEl = el('div', 'sprayprompt', this.root);
    this.beatBar = el('canvas', 'beatbar', this.root) as HTMLCanvasElement;
    this.beatBar.width = 640; this.beatBar.height = 150;
  }

  show(on: boolean) { this.root.classList.toggle('hidden', !on); }

  setPlace(name: string, lat: number, lon: number) {
    this.place.textContent = name;
    this.coords.textContent = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
  }

  /** draw the whole square once: water, parks, roads, buildings */
  setMap(md: MapData) {
    this.half = md.half;
    const S = 1024, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const k = S / (md.half * 2);
    const P = (x: number, z: number): [number, number] => [(x + md.half) * k, (z + md.half) * k];
    g.fillStyle = '#2a1d5c'; g.fillRect(0, 0, S, S);
    const poly = (r: number[]) => { g.beginPath(); for (let i = 0; i < r.length; i += 2) { const [x, y] = P(r[i], r[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); };
    for (const a of md.areas) {
      const col = a.kind === 'water' ? '#2fb0ff' : /^(park|grass|wood|pitch)$/.test(a.kind) ? '#3e8a5a' : /^(plaza|parking)$/.test(a.kind) ? '#4a3a7a' : '';
      if (!col) continue;
      g.fillStyle = col;
      poly(a.outer); g.fill();
    }
    g.strokeStyle = '#2fb0ff'; g.lineCap = 'round';
    for (const w of md.waterlines) { g.lineWidth = Math.max(2, w.width * k); g.beginPath(); for (let i = 0; i < w.pts.length; i += 2) { const [x, y] = P(w.pts[i], w.pts[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
    for (const r of md.roads) {
      g.strokeStyle = r.car ? '#fffbe0' : 'rgba(255,251,224,0.45)';
      g.lineWidth = Math.max(1.2, r.width * k * (r.car ? 1 : 0.8));
      g.beginPath();
      for (let i = 0; i < r.pts.length; i += 2) { const [x, y] = P(r.pts[i], r.pts[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
    g.fillStyle = '#7a5ad8';
    for (const b of md.buildings) { poly(b.outer); g.fill(); }
    this.mapBase = c;
    // street names: the longest-running names first, each placed on its longest straight stretch
    const byName = new Map<string, { len: number; best: number; x: number; z: number; a: number; major: boolean }>();
    for (const r of md.roads) {
      if (!r.name) continue;
      const e = byName.get(r.name) ?? { len: 0, best: 0, x: 0, z: 0, a: 0, major: false };
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3];
        const l = Math.hypot(bx - ax, bz - az);
        e.len += l;
        if (l > e.best && Math.abs(ax) < md.half * 0.95 && Math.abs(az) < md.half * 0.95) {
          let a = Math.atan2(bz - az, bx - ax);
          if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI; // keep text upright
          Object.assign(e, { best: l, x: (ax + bx) / 2, z: (az + bz) / 2, a });
        }
      }
      e.major ||= r.car && /motorway|trunk|primary|secondary/.test(r.cls);
      byName.set(r.name, e);
    }
    const placed: { x: number; z: number }[] = [];
    this.labels = [];
    for (const [text, e] of [...byName].sort((a, b) => b[1].len - a[1].len)) {
      if (e.best < 30 || placed.some((p) => Math.hypot(p.x - e.x, p.z - e.z) < 150)) continue;
      placed.push(e);
      this.labels.push({ text, x: e.x, z: e.z, a: e.a, major: e.major });
      if (this.labels.length >= 60) break;
    }
  }

  /** The whole square, north up, with street names and where you are (pause menu). */
  drawBigMap(c: HTMLCanvasElement, s: Session) {
    const W = c.width, g = c.getContext('2d')!;
    g.fillStyle = '#140b33'; g.fillRect(0, 0, W, W);
    if (this.mapBase) g.drawImage(this.mapBase, 0, 0, W, W);
    const k = W / (this.half * 2), f = W / 1000; // type scales with the canvas
    const P = (x: number, z: number): [number, number] => [(x + this.half) * k, (z + this.half) * k];
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const l of this.labels) {
      const [x, y] = P(l.x, l.z);
      g.save(); g.translate(x, y); g.rotate(l.a);
      g.font = `${l.major ? 'bold ' : ''}${Math.round((l.major ? 22 : 18) * f)}px "Rubik Mono One", "Arial Black", sans-serif`;
      g.lineWidth = 6 * f; g.strokeStyle = '#140b33'; g.lineJoin = 'round';
      g.strokeText(l.text.toUpperCase(), 0, 0);
      g.fillStyle = l.major ? '#ffd400' : '#fffbe0';
      g.fillText(l.text.toUpperCase(), 0, 0);
      g.restore();
    }
    // tag spots: open ones as pins, yours filled in
    const gr = this.graffiti;
    if (gr) {
      for (const c of gr.cans) { if (c.away > 0) continue; const [x, y] = P(c.pos.x, c.pos.z); g.fillStyle = '#5cff6a'; g.strokeStyle = '#140b33'; g.lineWidth = 3 * f; g.beginPath(); g.arc(x, y, 6 * f, 0, 7); g.fill(); g.stroke(); }
      for (const sp of gr.spots) {
        const [x, y] = P(sp.c.x, sp.c.z), r = (sp.kind === 'tag' ? 11 : 15) * f;
        g.save(); g.translate(x, y); g.rotate(Math.PI / 4);
        g.fillStyle = sp.tagged ? '#ffd400' : sp.kind === 'tag' ? '#ff2e88' : sp.kind === 'piece' ? '#ffd400' : '#1ee3ff';
        g.strokeStyle = '#140b33'; g.lineWidth = 4 * f;
        if (sp.tagged) { g.globalAlpha = 0.55; }
        g.fillRect(-r, -r, r * 2, r * 2); g.strokeRect(-r, -r, r * 2, r * 2);
        g.restore(); g.globalAlpha = 1;
        if (sp.tagged) { g.strokeStyle = '#140b33'; g.lineWidth = 4 * f; g.beginPath(); g.moveTo(x - r * 0.6, y); g.lineTo(x - r * 0.1, y + r * 0.5); g.lineTo(x + r * 0.7, y - r * 0.5); g.stroke(); }
      }
      g.font = `${Math.round(24 * f)}px "Rubik Mono One", sans-serif`; g.textAlign = 'right'; g.fillStyle = '#fffbe0'; g.strokeStyle = '#140b33'; g.lineWidth = 6 * f;
      const txt = `WALLS ${gr.done}/${gr.spots.length}`;
      g.strokeText(txt, W - 30 * f, W - 40 * f); g.fillText(txt, W - 30 * f, W - 40 * f);
      g.textAlign = 'center';
    }
    // you
    const p = s.player, [px, py] = P(p.pos.x, p.pos.z);
    g.fillStyle = 'rgba(255,46,136,0.3)'; g.beginPath(); g.arc(px, py, 34 * f, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(px, py); g.rotate(Math.PI - p.facing); g.scale(1.4 * f, 1.4 * f);
    g.fillStyle = '#ffd400'; g.strokeStyle = '#14082b'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, -20); g.lineTo(13, 15); g.lineTo(0, 8); g.lineTo(-13, 15); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // north and a 200 m scale bar
    g.font = `bold ${Math.round(42 * f)}px Bungee, sans-serif`; g.fillStyle = '#ff2e88'; g.lineWidth = 8 * f; g.strokeStyle = '#140b33';
    g.strokeText('N', W - 40 * f, 44 * f); g.fillText('N', W - 40 * f, 44 * f);
    const bar = 200 * k;
    g.fillStyle = '#fffbe0'; g.fillRect(30 * f, W - 40 * f, bar, 10 * f);
    g.strokeStyle = '#140b33'; g.lineWidth = 4 * f; g.strokeRect(30 * f, W - 40 * f, bar, 10 * f);
    g.font = `${Math.round(22 * f)}px "Rubik Mono One", sans-serif`; g.textAlign = 'left'; g.lineWidth = 6 * f;
    g.strokeText('200 M', 30 * f, W - 62 * f); g.fillText('200 M', 30 * f, W - 62 * f);
  }

  private updatePaint() {
    const gr = this.graffiti;
    this.paint.classList.toggle('hidden', !gr);
    if (!gr) { this.promptEl.classList.remove('show'); this.beatBar.classList.remove('show'); return; }
    if (gr.held !== this.shownCans) {
      this.cansEl.innerHTML = Array.from({ length: CAN_MAX }, (_, i) => `<i class="${i < gr.held ? 'on' : ''}"></i>`).join('');
      if (this.shownCans >= 0 && gr.held > this.shownCans) { this.cansEl.classList.remove('pop'); void this.cansEl.offsetWidth; this.cansEl.classList.add('pop'); }
      this.shownCans = gr.held;
    }
    this.wallsEl.innerHTML = `WALLS <b>${gr.done}</b>/${gr.spots.length}`;
    // the prompt when a spot is in reach
    const n = gr.near;
    if (n && !gr.rhythm) {
      const cost = n.kind === 'tag' ? 1 : 3, ok = gr.held >= cost;
      this.promptEl.innerHTML = `<kbd>${this.sprayKey}</kbd> ${n.kind === 'tag' ? 'TAG IT' : n.kind === 'roof' ? 'ROOFTOP PIECE' : 'PIECE'} <small class="${ok ? '' : 'short'}">${cost} CAN${cost > 1 ? 'S' : ''}${ok ? '' : ' · NEED MORE PAINT'}</small>`;
      this.promptEl.classList.add('show');
    } else this.promptEl.classList.remove('show');
    // the beat bar while spraying a piece: notes slide in from the right to the line
    const r = gr.rhythm;
    this.beatBar.classList.toggle('show', !!r);
    if (!r) return;
    const c = this.beatBar, g = c.getContext('2d')!, W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(20,11,51,0.85)'; g.strokeStyle = '#fffbe0'; g.lineWidth = 5;
    g.beginPath(); g.roundRect(6, 40, W - 12, 80, 16); g.fill(); g.stroke();
    const lineX = 110, px = 120; // pixels per beat
    g.font = '22px "Rubik Mono One", sans-serif'; g.textAlign = 'center'; g.fillStyle = '#ffd400';
    g.fillText(r.label, W / 2, 28);
    g.save(); g.beginPath(); g.roundRect(9, 43, W - 18, 74, 14); g.clip();
    for (const nt of r.notes) {
      const x = lineX + nt.d * px;
      if (x < 0 || x > W + 30) continue;
      const col = nt.j === 2 ? '#5cff6a' : nt.j === 1 ? '#1ee3ff' : nt.j === 0 ? '#6a5a8a' : '#ffd400';
      g.fillStyle = col; g.strokeStyle = '#140b33'; g.lineWidth = 5;
      g.beginPath(); g.arc(x, 80, nt.j < 0 ? 24 : 18, 0, 7); g.fill(); g.stroke();
      // a spray can on the open notes
      if (nt.j < 0) { g.fillStyle = '#140b33'; g.fillRect(x - 6, 70, 12, 20); g.fillRect(x - 3, 64, 6, 6); }
    }
    g.restore();
    // the target: notes slot into this ring
    g.strokeStyle = '#14082b'; g.lineWidth = 10; g.beginPath(); g.arc(lineX, 80, 31, 0, 7); g.stroke();
    g.strokeStyle = '#ff2e88'; g.lineWidth = 5; g.beginPath(); g.arc(lineX, 80, 31, 0, 7); g.stroke();
  }

  trick(text: string, pts: number) {
    if (text === 'BAIL!') { this.announce('BAIL!', '#ff4d2e'); return; }
    const t = el('div', 'trick', this.tricks, `${text}${pts ? ` <b>+${pts}</b>` : ''}`);
    setTimeout(() => t.remove(), 1700);
    while (this.tricks.children.length > 5) this.tricks.firstElementChild!.remove();
  }

  combo(names: string[], pts: number) {
    if (pts <= 0) return;
    const mult = 1 + Math.max(0, names.length - 1) * 0.5;
    this.comboEl.innerHTML = `<i>${names.length > 1 ? `${names.length}-HIT COMBO ×${mult.toFixed(1)}` : 'NICE'}</i><b>+${pts}</b>`;
    this.comboEl.classList.remove('show'); void this.comboEl.offsetWidth; this.comboEl.classList.add('show');
  }

  announce(text: string, color = '#ffd400', sub = '') {
    this.announceEl.innerHTML = `<span style="color:${color}">${text}</span>${sub ? `<small>${sub}</small>` : ''}`;
    this.announceEl.classList.remove('show'); void this.announceEl.offsetWidth; this.announceEl.classList.add('show');
  }

  hint(text: string, secs = 6) { this.hintEl.innerHTML = text; this.hintEl.classList.add('show'); this.hintT = secs; }

  update(dt: number, s: Session) {
    const p = s.player;
    this.boostFill.style.transform = `scaleX(${p.boost.toFixed(3)})`;
    this.boostFill.parentElement!.parentElement!.classList.toggle('on', p.boosting);
    const live = s.styleTotal + (p.combo.active ? Math.round(p.combo.points) : 0);
    this.shownScore += (live - this.shownScore) * Math.min(1, dt * 8);
    this.scoreEl.textContent = Math.round(this.shownScore).toLocaleString();
    this.scoreEl.classList.toggle('live', p.combo.active);
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.hintEl.classList.remove('show'); }
    this.updatePaint();
    // minimap: ~360 m across, rotated so the camera looks up the screen
    const c = this.map, g = c.getContext('2d')!, W = c.width;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#140b33'; g.fillRect(0, 0, W, W);
    if (this.mapBase) {
      const S = this.mapBase.width, k = S / (this.half * 2);
      const span = 360, scale = W / (span * k);
      g.translate(W / 2, W / 2);
      g.rotate(-(Math.PI - s.camera.yaw));
      g.scale(scale, scale);
      g.drawImage(this.mapBase, -(p.pos.x + this.half) * k, -(p.pos.z + this.half) * k);
      const gr = this.graffiti;
      if (gr) {
        const u = 1 / scale, lim = span * 0.6;
        for (const c of gr.cans) {
          if (c.away > 0 || Math.abs(c.pos.x - p.pos.x) > lim || Math.abs(c.pos.z - p.pos.z) > lim) continue;
          g.fillStyle = '#5cff6a'; g.strokeStyle = '#140b33'; g.lineWidth = 2.5 * u;
          g.beginPath(); g.arc((c.pos.x - p.pos.x) * k, (c.pos.z - p.pos.z) * k, 5 * u, 0, 7); g.fill(); g.stroke();
        }
        for (const sp of gr.spots) {
          if (sp.tagged || Math.abs(sp.c.x - p.pos.x) > lim || Math.abs(sp.c.z - p.pos.z) > lim) continue;
          const r = (sp.kind === 'tag' ? 7 : 10) * u;
          g.save(); g.translate((sp.c.x - p.pos.x) * k, (sp.c.z - p.pos.z) * k); g.rotate(Math.PI / 4);
          g.fillStyle = sp.kind === 'tag' ? '#ff2e88' : sp.kind === 'piece' ? '#ffd400' : '#1ee3ff'; g.strokeStyle = '#140b33'; g.lineWidth = 3 * u;
          g.fillRect(-r, -r, r * 2, r * 2); g.strokeRect(-r, -r, r * 2, r * 2);
          g.restore();
        }
      }
    }
    g.restore();
    // the edge of the world
    g.strokeStyle = '#14082b'; g.lineWidth = 8; g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2); g.stroke();
    // player arrow
    g.save();
    g.translate(W / 2, W / 2);
    g.rotate(-(p.facing - s.camera.yaw));
    g.fillStyle = '#ffd400'; g.strokeStyle = '#14082b'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, -18); g.lineTo(12, 14); g.lineTo(0, 7); g.lineTo(-12, 14); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // north marker
    const na = -Math.PI / 2 + s.camera.yaw - Math.PI, nr = W / 2 - 26;
    g.fillStyle = '#ff2e88'; g.font = 'bold 26px Bungee, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', W / 2 + Math.cos(na) * nr, W / 2 + Math.sin(na) * nr);
  }
}
