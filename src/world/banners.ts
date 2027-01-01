import * as THREE from 'three';
import { still } from '../render/squeeze';
import type { MapData } from '../geo/mapdata';
import type { World } from './collision';
import type { BuildingInfo } from './buildings';
import type { Batcher } from './batcher';
import { RoadIndex, openGround } from './props';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { pointInRing } from '../geo/geom';
import { localeAt, scriptFont, nonLatin, type Locale } from '../geo/locale';
import { FONT_BLOCK, FONT_MONO } from '../render/textures';

// Tall printed banners hung down the street front of museums, galleries, theatres, opera houses and
// libraries: a made-up exhibition or show in the local language over bold cel art, two to four in
// a row on brackets off the wall, the same design repeated as real ones are. The museum is found by
// its name or a point inside it (tourism=museum|gallery, amenity=theatre|arts_centre|library…). This
// is the old-world counterpart of the billboards: it goes where they don't.

const MAX = 10, SLOTS = 8, CW = 256, CH = 1024;
const NAME = /museum|museo|musée|museu|muzeum|múzeum|museet|museu|musei|mus[eé]e|gallery|galerie|galleria|galería|kunsthalle|pinacoteca|theat(er|re)|teatro|théâtre|opera|opéra|oper\b|library|biblioth|bibliotec|kunsthaus|美術館|博物館|博物馆|美术馆|劇場|剧院|미술관|박물관|музей|театр/i;
const POI = /^(museum|gallery|theatre|arts_centre|library|concert_hall|opera)$/;

const WORDS: Record<string, { kind: string[]; titles: string[] }> = {
  en: { kind: ['EXHIBITION', 'NOW ON', 'NEW SEASON'], titles: ['MOON & TIDE', 'NEON GARDENS', 'CITY OF GLASS', 'ECHOES', 'WILD COLOUR', 'PAPER SKIES', 'THE BLUE HOUR', 'SALT & GOLD'] },
  fr: { kind: ['EXPOSITION'], titles: ['LUMIÈRE', 'JARDINS NÉON', 'LA VILLE BLEUE', 'ÉCHOS', 'CIEL DE PAPIER'] },
  de: { kind: ['AUSSTELLUNG'], titles: ['LICHT', 'NEONGARTEN', 'DIE BLAUE STUNDE', 'ECHO', 'SALZ & GOLD'] },
  es: { kind: ['EXPOSICIÓN'], titles: ['LUZ Y SOMBRA', 'JARDÍN NEÓN', 'LA HORA AZUL', 'ECOS', 'CIELO DE PAPEL'] },
  'es-MX': { kind: ['EXPOSICIÓN'], titles: ['LUZ Y SOMBRA', 'JARDÍN NEÓN', 'LA HORA AZUL', 'ECOS'] },
  it: { kind: ['MOSTRA'], titles: ['LUCE', 'GIARDINI NEON', "L'ORA BLU", 'ECHI'] },
  pt: { kind: ['EXPOSIÇÃO'], titles: ['LUZ', 'JARDIM NEON', 'A HORA AZUL', 'ECOS'] },
  'pt-BR': { kind: ['EXPOSIÇÃO'], titles: ['LUZ', 'JARDIM NEON', 'A HORA AZUL', 'ECOS'] },
  nl: { kind: ['EXPO', 'NU TE ZIEN'], titles: ['LICHT', 'NEONTUIN', 'HET BLAUWE UUR', 'ECHO'] },
  pl: { kind: ['WYSTAWA'], titles: ['ŚWIATŁO', 'NIEBIESKA GODZINA', 'ECHO'] },
  cs: { kind: ['VÝSTAVA'], titles: ['SVĚTLO', 'MODRÁ HODINA'] },
  sv: { kind: ['UTSTÄLLNING'], titles: ['LJUS', 'BLÅ TIMMEN'] },
  tr: { kind: ['SERGİ'], titles: ['IŞIK VE GÖLGE', 'MAVİ SAAT'] },
  ja: { kind: ['特別展', '企画展'], titles: ['光と影', '青の時間', '紙の空', '月と潮'] },
  'zh-Hans': { kind: ['特展'], titles: ['光与影', '蓝色时刻', '纸的天空'] },
  'zh-Hant': { kind: ['特展'], titles: ['光與影', '藍色時刻', '紙的天空'] },
  ko: { kind: ['특별전'], titles: ['빛과 그림자', '푸른 시간', '종이 하늘'] },
  ru: { kind: ['ВЫСТАВКА'], titles: ['СВЕТ И ТЕНЬ', 'СИНИЙ ЧАС', 'ЭХО'] },
  uk: { kind: ['ВИСТАВКА'], titles: ['СВІТЛО', 'СИНЯ ГОДИНА'] },
  el: { kind: ['ΕΚΘΕΣΗ'], titles: ['ΦΩΣ', 'ΓΑΛΑΖΙΑ ΩΡΑ'] },
  ar: { kind: ['معرض'], titles: ['ضوء وظل', 'الساعة الزرقاء'] },
  he: { kind: ['תערוכה'], titles: ['אור וצל', 'השעה הכחולה'] },
};
const BG = ['#e94f37', '#1b2a49', '#ffd23f', '#2ec4b6', '#ff6fa8', '#f4f1ea', '#3a86ff', '#14213d', '#9b5de5', '#06a77d'];
const INKS = ['#ffffff', '#111522', '#ffd23f', '#ff6fa8'];

export interface Banners { count: number; where: { kind: string; x: number; z: number; ang: number }[] }

function paint(g: CanvasRenderingContext2D, x0: number, k: number, seed: number, loc: Locale, theatre: boolean) {
  const r = mulberry32(seed * 131 + k * 977);
  const words = WORDS[loc.id] ?? WORDS.en;
  const bg = BG[Math.floor(r() * BG.length)];
  let ink = INKS[Math.floor(r() * INKS.length)];
  if (ink === bg || (bg === '#f4f1ea' && ink === '#ffffff') || (bg === '#ffd23f' && ink === '#ffd23f')) ink = '#111522';
  if ((bg === '#1b2a49' || bg === '#14213d') && ink === '#111522') ink = '#ffffff';
  g.save();
  g.beginPath(); g.rect(x0, 0, CW, CH); g.clip();
  g.fillStyle = bg; g.fillRect(x0, 0, CW, CH);
  // the art: one of a few bold motifs in the top half
  const acc = BG[Math.floor(r() * BG.length)] === bg ? INKS[(Math.floor(r() * 3) + 1) % 4] : BG[Math.floor(r() * BG.length)];
  const m = Math.floor(r() * 4), cx = x0 + CW / 2;
  g.fillStyle = acc; g.strokeStyle = acc;
  if (m === 0) { g.beginPath(); g.arc(cx, 300, 110, 0, Math.PI * 2); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(cx + 40, 270, 70, 0, Math.PI * 2); g.fill(); }
  else if (m === 1) { g.lineWidth = 22; for (let i = 0; i < 5; i++) { g.beginPath(); for (let x = 0; x <= CW; x += 8) { const y = 160 + i * 60 + Math.sin(x / 34 + i) * 22; x ? g.lineTo(x0 + x, y) : g.moveTo(x0 + x, y); } g.stroke(); } }
  else if (m === 2) { for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? acc : ink; g.beginPath(); g.moveTo(x0 + r() * CW, 120 + r() * 340); g.lineTo(x0 + r() * CW, 120 + r() * 340); g.lineTo(x0 + r() * CW, 120 + r() * 340); g.fill(); } }
  else { g.fillRect(x0 + 40, 140, CW - 80, 330); g.fillStyle = bg; g.beginPath(); g.ellipse(cx, 305, 62, 110, 0.3, 0, Math.PI * 2); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(cx + 10, 280, 24, 0, Math.PI * 2); g.fill(); }
  // the words
  const kind = theatre ? loc.tonight : words.kind[Math.floor(r() * words.kind.length)];
  const title = words.titles[Math.floor(r() * words.titles.length)];
  const font = (w: string, base: string) => (nonLatin(w) ? scriptFont(loc, base) : base);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  const fitFont = (w: string, px: number, base: string) => { g.font = `${px}px ${font(w, base)}`; const tw = g.measureText(w).width; if (tw > CW - 44) g.font = `${Math.floor(px * (CW - 44) / tw)}px ${font(w, base)}`; };
  fitFont(kind, 30, FONT_MONO); g.fillText(kind, cx, 70);
  g.fillRect(x0 + 40, 100, CW - 80, 5);
  // the title, a word a line (a character a line in CJK, read downwards)
  const lines = loc.script === 'cjk' ? [...title.replace(/\s/g, '')] : title.split(' ');
  const lh = Math.min(120, 430 / lines.length);
  lines.forEach((w, i) => { fitFont(w, Math.floor(lh * 0.9), FONT_BLOCK); g.fillText(w, cx, 540 + lh * (i + 0.5)); });
  // dates
  const d0 = 1 + Math.floor(r() * 27), m0 = 1 + Math.floor(r() * 12), m1 = ((m0 + 2 + Math.floor(r() * 4)) % 12) + 1;
  const dates = `${String(d0).padStart(2, '0')}.${String(m0).padStart(2, '0')} — ${String(28 - (d0 % 9)).padStart(2, '0')}.${String(m1).padStart(2, '0')}`;
  fitFont(dates, 26, FONT_MONO);
  g.fillText(dates, cx, CH - 60);
  g.restore();
}

export function buildBanners(md: MapData, world: World, infos: BuildingInfo[], roads: RoadIndex, B: Batcher, seed: number): Banners {
  const rnd = mulberry32(seed ^ 0xba22e5);
  const loc = localeAt(md.proj.lat0, md.proj.lon0);
  // which buildings: by name, or holding a museum/theatre point
  const marks = md.pois.filter((p) => POI.test(p.sub ?? '') && (p.kind === 'tourism' || p.kind === 'amenity'));
  const cand: { i: number; theatre: boolean }[] = [];
  infos.forEach((info, i) => {
    const b = info.b;
    if (b.minHeight > 1 || info.top - info.base < 7 || b.area < 250) return;
    let hit = NAME.test(b.name ?? '') ? /theat|teatro|théâtre|opera|opéra|oper\b|劇場|剧院|театр/i.test(b.name ?? '') : null;
    if (hit === null) for (const p of marks) if (Math.abs(p.x - info.cx) < 80 && Math.abs(p.z - info.cz) < 80 && pointInRing(p.x, p.z, b.outer)) { hit = /theatre|concert|opera/.test(p.sub ?? ''); break; }
    if (hit !== null) cand.push({ i, theatre: hit });
  });
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }

  const canvas = document.createElement('canvas');
  canvas.width = CW * SLOTS; canvas.height = CH;
  const g = canvas.getContext('2d')!;
  let tex: THREE.CanvasTexture | null = null, mat: THREE.Material | null = null;
  const pole = toon('#3a3644');
  const placed: { x: number; z: number }[] = [];
  let count = 0, slot = 0;
  const where: Banners['where'] = [];
  for (const { i, theatre } of cand) {
    if (slot >= SLOTS || placed.length >= MAX) break;
    const info = infos[i], ring = info.b.outer, n = ring.length / 2;
    if (placed.some((p) => Math.hypot(p.x - info.cx, p.z - info.cz) < 50)) continue;
    // the longest wall that looks out over open ground to a street
    let best: { ax: number; az: number; ux: number; uz: number; nx: number; nz: number; len: number } | null = null;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 6 || (best && len <= best.len)) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = uz, nz = -ux;
      if (pointInRing(mx + nx * 0.3, mz + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
      if (!openGround(world, mx + nx * 2, mz + nz * 2) || !openGround(world, mx + nx * 6, mz + nz * 6)) continue;
      let street = false;
      for (let o = 3; o <= 30 && !street; o += 1.5) street = roads.clearance(mx + nx * o, mz + nz * o) < 0;
      if (street) best = { ax, az, ux, uz, nx, nz, len };
    }
    if (!best) continue;
    const H = Math.min(10, Math.max(4, (info.top - info.base) * 0.55)), W = Math.min(2.6, Math.max(1.3, H / 4));
    const yTop = Math.min(info.top - 0.8, info.base + 16), y0 = yTop - H;
    if (y0 < info.base + 2.6) continue;
    const k = Math.max(1, Math.min(4, Math.floor(best.len / (W + 2.2))));
    // not across a balcony, a bay or a billboard already on the wall
    {
      const sp = (k - 1) * (W + 2.2), b0 = best.len / 2 - sp / 2, bb = best;
      if (Array.from({ length: k }, (_, j) => b0 + j * (W + 2.2)).some((s) => world.facadeClash(bb.ax + bb.ux * s, bb.az + bb.uz * s, bb.ux, bb.uz, bb.nx, bb.nz, W, 0.7, y0 - 0.1, yTop + 0.1, 0.2))) continue;
    }
    // its design: painted into the atlas on first use
    paint(g, slot * CW, slot, seed, loc, theatre);
    const u0 = slot / SLOTS, u1 = (slot + 1) / SLOTS;
    slot++;
    if (!mat) {
      tex = still(new THREE.CanvasTexture(canvas));
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      mat = toon(0xffffff, { map: tex, bands: 3, side: THREE.DoubleSide });
    }
    const span = (k - 1) * (W + 2.2), s0 = best.len / 2 - span / 2;
    const out = 0.55;
    for (let j = 0; j < k; j++) {
      const s = s0 + j * (W + 2.2);
      const x = best.ax + best.ux * s + best.nx * out, z = best.az + best.uz * s + best.nz * out;
      world.addFacade(best.ax + best.ux * s, best.az + best.uz * s, best.ux, best.uz, best.nx, best.nz, W, 0.7, y0 - 0.1, yTop + 0.1, 'banner');
      const geo = new THREE.PlaneGeometry(W, H);
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) < 0.5 ? u0 : u1);
      // (right-handed, facing out: x = up × out, so the print reads the right way round)
      const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(best.nx, 0, best.nz), X = new THREE.Vector3().crossVectors(Y, Z);
      B.add(geo, mat, new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(x, y0 + H / 2, z));
      // the bracket arms at top and bottom, and the battens
      for (const y of [yTop + 0.05, y0 - 0.05]) {
        const wx = best.ax + best.ux * s, wz = best.az + best.uz * s;
        const len = out + 0.05, m = new THREE.Matrix4().makeBasis(X, Y, Z).scale(new THREE.Vector3(0.06, 0.06, len)).setPosition(wx + best.nx * len / 2, y, wz + best.nz * len / 2);
        B.add(new THREE.BoxGeometry(1, 1, 1), pole, m);
        B.add(new THREE.BoxGeometry(1, 1, 1), pole, new THREE.Matrix4().makeBasis(X, Y, Z).scale(new THREE.Vector3(W + 0.1, 0.07, 0.07)).setPosition(x, y, z));
      }
      count++;
    }
    placed.push({ x: info.cx, z: info.cz });
    // (the middle of the row, facing out)
    where.push({ kind: 'banners', x: best.ax + best.ux * best.len / 2 + best.nx * out, z: best.az + best.uz * best.len / 2 + best.nz * out, ang: Math.atan2(best.nz, best.nx) });
  }
  if (tex) tex.needsUpdate = true;
  return { count, where };
}
