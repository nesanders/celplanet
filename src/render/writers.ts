import * as THREE from 'three';
import { still } from './squeeze';
import { mulberry32 } from '../core/math';
import { localeAt, scriptFont, type Locale } from '../geo/locale';
import { countryAt } from '../geo/country';
import { crewsOf, CREW_DICE, type Crew } from '../sim/gangs';
import { lay, run, type Hand, type Word } from './letters';
import { INK } from './style';
import { seedFor } from '../geo/seed';

// The people who paint a town, and what they paint. A square has eight writers, in three crews (the
// ones who skate there, sim/gangs.ts); each has a name, a hand (letters.ts), three colours, a number
// and a character of their own, and everything about them comes from the square's seed. All they ever
// paint there is on one sheet, drawn once: tags, bubble throw-ups, whole pieces, roller letters,
// characters, stickers, stencils, paste-ups, a few murals. world/streetpaint.ts puts it on the walls.

type R = () => number;
type G = CanvasRenderingContext2D;
const pick = <T>(r: R, l: readonly T[]) => l[Math.floor(r() * l.length)];

/** how a town likes its paint: what share of what goes up, and in what letters */
export interface Scene { id: string; roller: number; chrome: number; stencil: number; paste: number; sticker: number; script: number; tall: boolean; brush: boolean; angular: number }
const SCENE: Scene = { id: 'mixed', roller: 1, chrome: 0.25, stencil: 0.6, paste: 0.6, sticker: 1, script: 0.12, tall: false, brush: false, angular: 0.3 };
const S = (id: string, o: Partial<Scene>): Scene => ({ ...SCENE, id, ...o });
export function sceneAt(lat: number, lon: number, loc: Locale): Scene {
  const c = countryAt(lat, lon) ?? '';
  // tall thin black letters up the whole of a building; chrome by the railway; paper and stencils; stickers on everything; sign painters' brushwork
  if (c === 'BR' || loc.id === 'pt-BR') return S('pixo', { tall: true, roller: 2, angular: 0.8, chrome: 0.1 });
  if (/^(DE|AT|CH|PL|CZ|DK|SE|NO|FI)$/.test(c) || /^(de|pl|cs|da|sv|no|fi)$/.test(loc.id)) return S('chrome', { chrome: 0.65, roller: 1.8, paste: 0.8 });
  if (c === 'FR' || loc.id === 'fr') return S('paper', { paste: 1.8, stencil: 1.2 });
  if (c === 'GB' || c === 'IE') return S('stencil', { stencil: 1.8, paste: 1 });
  if (/^(JP|KR|TW)$/.test(c) || /^(ja|ko|zh-Hant)$/.test(loc.id)) return S('stickers', { sticker: 2.4, script: 0.22, roller: 0.5 });
  if (/^(MX|IN|PK|BD|ID|PH|GT|CO|PE|EC|BO)$/.test(c) || /^(es-MX|hi|id)$/.test(loc.id)) return S('brush', { brush: true, stencil: 0.8, script: 0.2 });
  if (/^(ar|fa|he|el|th|ru|uk)$/.test(loc.id)) return S('script', { script: 0.35 });
  return SCENE;
}

export interface Look { head: number; eyes: number; mouth: number; hat: number; limbs: number; ear: boolean }
export interface Writer {
  id: number; name: string; short: string; crew: Crew; initials: string; number: string;
  hand: Hand; /** the marker's own hand: looser */ marker: Hand; fat: number; ink: number; depth: [number, number]; fill: number; chisel: boolean;
  /** main, second, and the 3D's colour */ colours: [string, string, string]; look: Look; script?: string;
}

// ---- names ------------------------------------------------------------------------------------------

const START: Record<string, string> = { ja: 'K S T N H M R Z Y SH CH TS', ko: 'K S J D M B H G N Y', zh: 'L X Z J F Q H SH W Y', it: 'B V Z G F SC P R T M', es: 'B CH R V M T P L G Z', fr: 'B CL J R V T M Z G F', de: 'K Z KR ST B G R F T W', ru: 'K Z B V D GR ST M R', ar: 'K Z R S M F N B T', other: 'B D K Z SK R T M V J SN CR FL GR PH W N H' };
const VOWEL: Record<string, string> = { ja: 'A I U E O', it: 'A E I O U', es: 'A E I O U', fr: 'A E I O U Y', other: 'A E I O U OO A E O' };
const END: Record<string, string> = { ja: 'O A I U KO MI TA RO N', ko: 'N K M O A NG I', zh: 'NG N O I A', it: 'O A I RO NI TTO', es: 'O A S N RO CO', other: 'X K Z ZE NE T R S CK M NK O Y ER P SE N' };
// what no wall says: rude words in the big languages, slurs and the like, and names that real writers and brands are known by
const NEVER = /FUC|FUK|FCK|SHIT|CUN|KUN|KNT|COCK|COK|KOK|DIC|DIK|TIT|ASS|ARS|SEX|SEKS|POO|PIS|PUT|PUSS|POL|CUL|KUL|MERD|CON|CAZ|FIG|TROI|TETT|JOD|COJ|VERG|CHOCH|FICK|FOTZ|HUR|HOE|HOR|WANK|TWAT|SLUT|SLAG|NIG|NEG|FAG|FAGG|GOOK|KIK|KYK|SPIC|PAKI|CHIN|COON|JAP|ZOG|NAZ|HEIL|HIT|SS|KKK|ISIS|RAPE|ANAL|ANUS|TARD|GAY|HOMO|DYK|TRAN|BLYA|SUKA|HUI|XUI|XUY|PIZD|EBAT|KUSO|BAKA|SHINE|MANKO|CHINKO|KOS|KUS|ZEB|ZOB|TEZ|NIK|DIE|DEAD|KILL|GUN|BOMB|DRUG|METH|COCA|WEED|TET|PED|JIP|GYP|WAP|WOP|WOG|DAGO|DAK|MUZ|ABO|BOCH|SKAN|GIMP|LESB|CHOT|CHING|BIT|BIC|PENE|PEN|PIP|KAK|KAC|CAC|SCAT|PRIC|BUT|NUT|FOT|WIX|MOS|MOM|PHAL|PHUK|PHUC|PHOK|GRAP|ZIP|SAT|SUK|SUC|JER|KKE|BLOW|HOOK|PIM|PORN|XXX|FOC|FOK|FUQ|PHUQ|PHAK|WANG|DONG|SCHL|CL[IU]T|FLIC|CLIC|SLIC|JEW|JUD|YID|GOY|NIP|DINK|FOOK|FOOZ|BOOB|DUC|DUX|DUK|SEM|MOF|PUS|KUK|KUT|KUX|KUR|FIT|JEB|YEB|EBA|GAND|LUND|CHOD|CHUD|CHUT|RAND|MARIC|COG|KOG|MONG|NOOS|NOOZ|PHAG|KOON|CRIP|CRAC|CRAK|KRAK|BONG|HASH|HEEB|MUF|CIP|VITT|MEC|HEK|ZIT|MUT|ROHYP|NUD|SMUT|CRAP|TURD|FART|BUM|PUK|VOM/;
/** numbers that say something no wall here says */
const BAD_NUMBERS = new Set(['88', '14', '18', '13', '28', '69', '74', '83', '84', '19', '20', '33', '44', '66']);
const TAKEN = new Set('JA IZ TAKI SEEN DONDI FUTURA COPE REVS COST SKEME MEAR BANKSY OBEY KAWS BLADE ZEPHYR PHASE DAIM LOOMIT SMASH RETNA BLEK INVADER STIK NUNCA ZEUS HORFE SABER REVOK TOTEM UTAH ETHER NEKST KATSU SANE SMITH QUIK KEL MODE BANDO HONDO CRASH DAZE LADY PINK LEE STAY HIGH TRACY SHOE DELTA CES CAP SKREW CAN KASE KETO REMI SHAME TATS SWOON ROA SOFLES DEKO BERST CANTWO NYCHOS ESPO POWER NECK SKKI KRINK SUSO KIDULT ZEVS MISS VAN JONONE NOC RISK SLICK HEX DREAM ESCAPE SONIC RASTA NIKE PUMA SONY ZARA IKEA NOKIA LEXUS ROLEX TESLA KIA MAZDA SKODA'.split(' '));
const good = (n: string) => n.length >= 3 && n.length <= 6 && !NEVER.test(n) && !NEVER.test(n.replace(/0/g, 'O').replace(/Z/g, 'S')) && !TAKEN.has(n) && !/(.)\1\1/.test(n);

export function makeName(r: R, loc: Locale): string {
  const id = loc.id.split('-')[0], of = (t: Record<string, string>) => (t[id] ?? t.other).split(' ');
  for (let k = 0; k < 60; k++) {
    let n = pick(r, of(START)) + pick(r, of(VOWEL));
    if (r() < 0.45) n += pick(r, of(START))[0] + pick(r, of(VOWEL))[0];
    n += pick(r, of(END));
    if (good(n)) return n;
  }
  return 'ZEFO';
}

// ---- the writers ------------------------------------------------------------------------------------

const SETS: [string, string, string][] = [['#ff2e88', '#ffd400', '#5a1fb8'], ['#1ee3ff', '#ffffff', '#1f3cff'], ['#ff6a00', '#ffe600', '#c01050'], ['#5cff6a', '#fffbe0', '#00807a'], ['#ff3d3d', '#ff9de0', '#7a1030'], ['#c6ff00', '#ff00c8', '#2a1a7a'], ['#a75cff', '#1ee3ff', '#ff2e88'], ['#ffd400', '#ff6a00', '#1f3cff'], ['#ffffff', '#ff2e88', '#1ee3ff'], ['#00a878', '#ffd400', '#1a2a6a'], ['#ff9ec9', '#ffffff', '#d01c6a'], ['#ffb21e', '#18c3a0', '#8a1a5a']];

export function makeWriters(lat: number, lon: number, seed: number): { list: Writer[]; crews: Crew[]; loc: Locale; scene: Scene } {
  const r = mulberry32(seed ^ 0x9a17), loc = localeAt(lat, lon), scene = sceneAt(lat, lon, loc), crews = crewsOf(mulberry32(seed ^ CREW_DICE)), sets = SETS.slice();
  for (let i = sets.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [sets[i], sets[j]] = [sets[j], sets[i]]; }
  const list: Writer[] = [], used = new Set<string>();
  for (let i = 0; i < 8; i++) {
    let name = makeName(r, loc); for (let k = 0; k < 20 && [...used].some((u) => u.slice(0, 2) === name.slice(0, 2)); k++) name = makeName(r, loc);
    used.add(name);
    const crew = crews[i % 3], s = Math.floor(r() * 1e9), angular = r() < scene.angular;
    const hand: Hand = { wide: scene.tall ? 0.34 + r() * 0.12 : 0.62 + r() * 0.42, lean: (r() - 0.35) * 0.4, lap: r() * 0.22, stray: 0.03 + r() * 0.12, bounce: r() * 0.2, foot: (r() - 0.4) * 0.5, angular, flick: r() < 0.5 ? r() * 0.3 : 0, arrow: r() < 0.35, seed: s };
    const marker: Hand = { ...hand, wide: scene.tall ? 0.32 : 0.5 + r() * 0.4, lean: hand.lean + 0.1, lap: r() * 0.35, stray: 0.1 + r() * 0.12, bounce: 0.1 + r() * 0.3, foot: 0, angular: angular && r() < 0.7, flick: 0.1 + r() * 0.5, arrow: r() < 0.4 };
    const d = r() < 0.5 ? 1 : -1;
    list.push({
      id: i, name, short: ((n) => (n.length > 1 && !NEVER.test(n) && !TAKEN.has(n) ? n : name))(name.length > 3 ? name.slice(0, r() < 0.35 ? 2 : 3) : name), crew, initials: crew.name === 'MANGO SQUAD' ? 'MGO' : crew.name.split(' ').map((w) => w[0]).join(''), number: ((n) => (BAD_NUMBERS.has(n) ? n[0] : n))(String(1 + Math.floor(r() * 9)) + (r() < 0.5 ? String(Math.floor(r() * 9)) : '')),
      hand, marker, fat: 0.24 + r() * 0.1, ink: 0.045 + r() * 0.04, depth: [d * (0.06 + r() * 0.12), 0.06 + r() * 0.12], fill: Math.floor(r() * 5), chisel: r() < 0.45,
      colours: sets[i], look: { head: Math.floor(r() * 6), eyes: Math.floor(r() * 5), mouth: Math.floor(r() * 5), hat: Math.floor(r() * 7), limbs: Math.floor(r() * 3), ear: r() < 0.4 },
      script: loc.script && loc.tags.length && r() < scene.script * 2 ? pick(r, loc.tags) : undefined,
    });
  }
  return { list, crews: crews.slice(0, 3), loc, scene };
}

export type Town = ReturnType<typeof makeWriters>;
let known: { key: string; town: Town } | null = null;
/** the writers of the square at a place (once the borders are loaded: geo/country.ts) */
export function townAt(lat: number, lon: number): Town {
  const seed = seedFor(lat, lon), key = `${seed}`;
  if (known?.key !== key) known = { key, town: makeWriters(lat, lon, seed) };
  return known.town;
}

// ---- the paint --------------------------------------------------------------------------------------

/** a word laid to fit a box */
function fit(g: G, word: string, hand: Hand, w: number, h: number, pad: number, font: string): Word {
  let d = lay(word, hand, h, font, g); const k = Math.min(1, (w - pad) / (d.w + pad * 0.2));
  if (k < 1) d = lay(word, { ...hand, wide: hand.wide * Math.max(0.72, k) }, h, font, g);
  const k2 = Math.min(1, (w - pad) / d.w);
  return k2 < 1 ? lay(word, { ...hand, wide: hand.wide * Math.max(0.72, k) }, h * k2, font, g) : d;
}
const joins = (g: G, round: boolean) => { g.lineCap = round ? 'round' : 'butt'; g.lineJoin = round ? 'round' : 'miter'; g.miterLimit = 3; };

/** a letter's fill: flat bands with hard edges */
function filling(g: G, w: Writer, h: number, kind: number, a: string, b: string): string | CanvasGradient {
  if (kind === 0) return a;
  const gr = g.createLinearGradient(0, -h * 0.5, kind === 3 ? h * 0.35 : 0, h * 0.5), stop = (from: number, to: number, c: string) => { gr.addColorStop(from, c); gr.addColorStop(to, c); };
  if (kind === 1) { stop(0, 0.52, a); stop(0.52, 1, b); }
  else if (kind === 2) { stop(0, 0.3, b); stop(0.3, 0.68, a); stop(0.68, 1, w.colours[2]); }
  else if (kind === 3) for (let i = 0; i < 10; i++) stop(i / 10, (i + 1) / 10, i % 2 ? a : b);
  else if (kind === 4) { stop(0, 0.14, b); stop(0.14, 0.2, a); stop(0.2, 0.28, b); stop(0.28, 1, a); }
  // chrome: sky, a hard horizon, ground
  else { stop(0, 0.3, '#ffffff'); stop(0.3, 0.5, '#b8bccc'); stop(0.5, 0.64, '#4a4f78'); stop(0.64, 1, '#dfe2f0'); }
  return gr;
}

function drip(g: G, r: R, x: number, y: number, len: number, wide: number, col: string) { g.fillStyle = col; g.fillRect(x - wide / 2, y, wide, len); g.beginPath(); g.arc(x, y + len, wide * 0.75, 0, 7); g.fill(); void r; }

/** a marker tag: the name in one line, and whatever goes with it */
function tag(g: G, w: Writer, r: R, W: number, H: number, word: string, col: string, font: string) {
  const d = fit(g, word, w.marker, W * 0.84, H * 0.5, H * 0.1, font), wide = H * (0.055 + w.fat * 0.09);
  g.translate(0, H * 0.04); g.rotate(-0.06 + (r() - 0.5) * 0.1); joins(g, true);
  for (const l of d.letters) {
    // a flat-ended marker: the line's wide one way and thin the other
    if (w.chisel && !l.text) for (let k = -3; k <= 3; k++) run(g, d, l, wide * 0.42, col, k * wide * 0.2, -k * wide * 0.16);
    else run(g, d, l, wide, col);
  }
  g.strokeStyle = col; g.lineWidth = wide * 0.8; const x = d.w / 2, y = d.h * 0.5, k = w.id % 5;
  g.beginPath();
  if (k === 0) { g.moveTo(-x, y + H * 0.1); g.quadraticCurveTo(0, y + H * 0.2, x * 1.05, y + H * 0.02); }
  else if (k === 1) { for (const s of [-1, 1]) { g.moveTo(s * x * 1.1, -y); g.lineTo(s * x * 1.1, -y + H * 0.1); g.moveTo(s * (x * 1.1 - H * 0.05), -y); g.lineTo(s * (x * 1.1 - H * 0.05), -y + H * 0.1); } }
  else if (k === 2) { const q = H * 0.14, cx = -x * 0.6, cy = -y - q * 0.9; g.moveTo(cx - q, cy); g.lineTo(cx - q * 0.7, cy - q); g.lineTo(cx - q * 0.2, cy - q * 0.3); g.lineTo(cx + q * 0.2, cy - q); g.lineTo(cx + q * 0.5, cy - q * 0.3); g.lineTo(cx + q, cy - q); g.lineTo(cx + q, cy); g.closePath(); }
  else if (k === 3) { g.moveTo(-x, y + H * 0.12); g.lineTo(x, y + H * 0.08); g.moveTo(-x * 0.7, y + H * 0.2); g.lineTo(x * 0.6, y + H * 0.17); }
  else { const q = H * 0.09, cx = x + q, cy = -y; for (let i = 0; i < 5; i++) { const a = (i * 4 * Math.PI) / 5 - Math.PI / 2; if (i) g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); else g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } g.closePath(); }
  g.stroke();
  // the number after the name, small
  if (r() < 0.45) { const n = lay(w.number, w.marker, H * 0.17, font, g); g.save(); g.translate(x - n.w * 0.3, y + H * 0.08); for (const l of n.letters) run(g, n, l, wide * 0.6, col); g.restore(); }
  if (r() < 0.5) for (let i = 0; i < 3; i++) drip(g, r, (r() - 0.5) * d.w * 0.8, y * 0.5, H * (0.1 + r() * 0.2), wide * 0.34, col);
}

/** bubble letters, done fast: a fill, an outline, a shine */
function throwUp(g: G, w: Writer, r: R, W: number, H: number, word: string, chrome: boolean, font: string) {
  const fat = w.fat * 1.12, d = fit(g, word, { ...w.hand, wide: Math.max(0.6, w.hand.wide), angular: false, flick: 0, arrow: false, lap: w.hand.lap * 0.3, gap: fat * 0.95, stray: w.hand.stray * 0.6 }, W * 0.8, H * 0.5, H * fat * 0.7, font), F = d.h * fat * 1.15, O = d.h * 0.075 * 2, [dx, dy] = w.depth, a = chrome ? '#dfe2f0' : w.colours[0];
  g.rotate((r() - 0.5) * 0.12); joins(g, true);
  // a line of the second colour round the lot, the block behind, then the letters, each over the last
  for (const l of d.letters) run(g, d, l, F + O * 3, chrome ? '#ffffff' : w.colours[1]);
  for (let k = 5; k >= 0; k--) for (const l of d.letters) run(g, d, l, F + O, INK, (dx * d.h * k) / 5, (dy * d.h * k) / 5);
  const paint = filling(g, w, d.h + F, chrome ? 9 : w.fill === 3 ? 1 : w.fill, a, w.colours[1]);
  for (const l of d.letters) { run(g, d, l, F + O, INK); run(g, d, l, F, paint); }
  g.setLineDash([d.h * 0.12, d.h * 0.14, d.h * 0.03, d.h * 9]);
  for (const l of d.letters) if (!l.text) run(g, d, l, F * 0.16, '#ffffff', -F * 0.2, -F * 0.24);
  g.setLineDash([]);
}

/** a piece: a cloud behind, blocks in 3D, a full fill, a bright line round it, arrows, stars */
function piece(g: G, w: Writer, r: R, W: number, H: number, word: string, chrome: boolean, font: string) {
  const fat = w.fat * 0.95, d = fit(g, word, { ...w.hand, wide: Math.max(0.52, w.hand.wide), stray: w.hand.stray * 1.2, flick: Math.max(0.16, w.hand.flick), lap: w.hand.lap * 0.3, gap: fat * 0.95 }, W * 0.74, H * 0.56, H * 0.22, font), F = d.h * fat, O = d.h * w.ink * 2, [dx, dy] = w.depth, [a, b, c] = w.colours, round = !w.hand.angular;
  // the cloud: round dabs of one colour, inked
  const back = c === '#1f3cff' ? '#1ee3ff' : b, N = 9, dabs = Array.from({ length: N }, (_, i) => [((i + 0.5) / N - 0.5) * W * 0.8, (i % 2 ? 1 : -1) * H * (0.1 + r() * 0.1), H * (0.2 + r() * 0.09)]);
  for (const [x, col] of [[H * 0.022, INK], [0, back]] as const) { g.fillStyle = col; g.beginPath(); for (const q of dabs) { g.moveTo(q[0] + q[2] + x, q[1]); g.arc(q[0], q[1], q[2] + x, 0, 7); } g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.75)'; for (let i = 0; i < 7; i++) { g.beginPath(); g.arc((r() - 0.5) * W * 0.78, (r() - 0.5) * H * 0.5, H * (0.012 + r() * 0.025), 0, 7); g.fill(); }
  g.rotate((r() - 0.5) * 0.06); joins(g, round);
  for (let k = 8; k >= 0; k--) for (const l of d.letters) run(g, d, l, F + O, INK, (dx * d.h * k) / 8, (dy * d.h * k) / 8);
  g.save(); g.lineCap = round ? 'round' : 'square'; for (let k = 8; k > 0; k--) for (const l of d.letters) run(g, d, l, F, c, (dx * d.h * k) / 8, (dy * d.h * k) / 8); g.restore();
  const paint = filling(g, w, d.h * 1.15, chrome ? 9 : w.fill || 1, a, b === back ? '#ffffff' : b);
  for (const l of d.letters) { run(g, d, l, F + O, INK); run(g, d, l, F + O * 0.3, '#ffffff'); run(g, d, l, F * 0.86, paint); }
  g.fillStyle = '#ffffff'; for (const l of d.letters) for (let k = 0; k < 2; k++) { const x = l.x + (k ? 0.3 : -0.3) * l.w, y = -d.h * (0.42 - k * 0.2), q = d.h * 0.075; g.beginPath(); for (let i = 0; i < 8; i++) { const t = (i / 8) * Math.PI * 2, s = i % 2 ? q * 0.25 : q; g.lineTo(x + Math.cos(t) * s, y + Math.sin(t) * s); } g.fill(); }
}

/** a roller on a pole: big square letters in one colour, a line round them */
function roller(g: G, w: Writer, r: R, W: number, H: number, word: string, tall: boolean, font: string) {
  const d = fit(g, word, { ...w.hand, wide: tall ? 0.36 : 0.6 + w.hand.wide * 0.25, lean: 0, lap: 0, stray: 0.02, bounce: 0.02, foot: 0, angular: true, flick: 0, arrow: false }, W * 0.92, H * 0.7, H * 0.2, font), F = d.h * (tall ? 0.1 : 0.2), a = tall ? INK : w.colours[0] === '#ffffff' ? w.colours[1] : w.colours[0];
  joins(g, false); g.lineCap = 'square';
  if (!tall) for (const l of d.letters) run(g, d, l, F + d.h * 0.14, w.id % 2 ? INK : '#ffffff');
  for (const l of d.letters) run(g, d, l, F, a);
  if (r() < 0.6) for (const l of d.letters) for (const q of l.lines) for (let i = 1; i < q.p.length; i += 2) if (q.p[i] > d.h * 0.4 && r() < 0.5) drip(g, r, l.x + q.p[i - 1], l.y + q.p[i], H * (0.08 + r() * 0.14), H * 0.022, a);
}

/** a sign painter's brush: fat and thin strokes, a hard shadow, a ribbon under it */
function brush(g: G, w: Writer, r: R, W: number, H: number, word: string, font: string) {
  const d = fit(g, word, { ...w.hand, wide: 0.62, lean: 0.22, lap: 0.02, stray: 0.03, bounce: 0.03, angular: false, flick: 0.12, arrow: false, foot: 0 }, W * 0.8, H * 0.5, H * 0.2, font), a = w.colours[0], c = w.colours[2]; void r;
  joins(g, true);
  for (const [col, wide, off] of [[c, 0.16, 0.09], [INK, 0.19, 0], [a, 0.1, 0]] as const) for (const l of d.letters) for (let k = -3; k <= 3; k++) run(g, d, l, d.h * wide * 0.75, col, (off + k * 0.018) * d.h, (off - k * 0.012) * d.h);
  g.strokeStyle = c; g.lineWidth = H * 0.05; g.beginPath(); g.moveTo(-d.w * 0.52, d.h * 0.78); g.quadraticCurveTo(0, d.h * 0.62, d.w * 0.52, d.h * 0.78); g.stroke();
}

/** a writer's character, put together from parts: `s` is how tall, `mono` for a stencil's two tones */
export function figure(g: G, w: Writer, r: R, s: number, mono?: string) {
  const L = w.look, line = s * 0.028, H = s * 0.25, cy = -s * 0.18, a = mono ? INK : w.colours[0], b = mono ?? w.colours[1], c = mono ? INK : w.colours[2], skin = mono ? '#ffffff' : a;
  g.lineWidth = line; g.strokeStyle = INK; joins(g, true);
  const both = (col: string) => { g.fillStyle = col; g.fill(); g.stroke(); };
  // arms and legs like rope, big shoes, a can in the hand
  const limb = (p: number[], wide: number, col: string) => { for (const [k, q] of [[wide + line * 2, INK], [wide, col]] as const) { g.strokeStyle = q; g.lineWidth = k; g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(p[2], p[3], p[4], p[5]); g.stroke(); } g.strokeStyle = INK; g.lineWidth = line; };
  const wave = r() < 0.5 ? -1 : 1, wide = s * [0.05, 0.075, 0.04][L.limbs];
  for (const e of [-1, 1]) { limb([e * s * 0.07, s * 0.2, e * s * (0.14 + r() * 0.05), s * 0.3, e * s * 0.1, s * 0.42], wide, c); g.beginPath(); g.ellipse(e * s * 0.14, s * 0.45, s * 0.085, s * 0.045, 0, 0, 7); both(b); }
  limb([-wave * s * 0.12, s * 0.1, -wave * s * 0.3, s * 0.1, -wave * s * 0.24, s * 0.24], wide, skin);
  g.beginPath(); g.roundRect(-s * 0.13, s * 0.02, s * 0.26, s * 0.22, s * 0.06); both(c);
  limb([wave * s * 0.12, s * 0.08, wave * s * 0.32, s * 0.12, wave * s * 0.33, -s * 0.06], wide, skin);
  { const x = wave * s * 0.33, y = -s * 0.1; g.beginPath(); g.roundRect(x - s * 0.035, y - s * 0.09, s * 0.07, s * 0.14, s * 0.015); both(b); g.beginPath(); g.roundRect(x - s * 0.018, y - s * 0.12, s * 0.036, s * 0.03, s * 0.005); both('#ffffff'); }
  // the head
  if (L.ear) for (const e of [-1, 1]) { g.beginPath(); if (L.head % 2) { g.moveTo(e * H * 0.9, cy - H * 0.2); g.lineTo(e * H * 0.95, cy - H * 1.35); g.lineTo(e * H * 0.2, cy - H * 0.8); g.closePath(); } else g.arc(e * H * 0.8, cy - H * 0.75, H * 0.36, 0, 7); both(skin); }
  g.beginPath();
  if (L.head === 0) g.ellipse(0, cy, H * 1.08, H, 0, 0, 7);
  else if (L.head === 1) g.roundRect(-H, cy - H * 0.9, H * 2, H * 1.8, H * 0.3);
  else if (L.head === 2) { g.moveTo(-H, cy + H * 0.8); g.quadraticCurveTo(-H * 0.9, cy - H * 1.2, 0, cy - H * 1.2); g.quadraticCurveTo(H * 0.9, cy - H * 1.2, H, cy + H * 0.8); g.closePath(); }
  else if (L.head === 3) { g.moveTo(-H * 0.8, cy - H * 0.9); g.lineTo(H * 0.8, cy - H * 0.9); g.quadraticCurveTo(H * 1.3, cy + H * 0.3, 0, cy + H); g.quadraticCurveTo(-H * 1.3, cy + H * 0.3, -H * 0.8, cy - H * 0.9); g.closePath(); }
  else if (L.head === 4) { g.ellipse(0, cy - H * 0.15, H, H * 0.85, 0, 0, 7); }
  else for (let i = 0; i <= 18; i++) { const t = (i / 18) * Math.PI * 2, q = i % 2 ? H * 0.86 : H * 1.12; g.lineTo(Math.cos(t) * q, cy + Math.sin(t) * q); }
  both(skin);
  if (L.head === 4) { g.beginPath(); g.roundRect(-H * 0.55, cy + H * 0.4, H * 1.1, H * 0.6, H * 0.15); both(skin); }
  // eyes
  const eye = (x: number, q: number) => { g.beginPath(); g.ellipse(x, cy - H * 0.12, q, q * 1.2, 0, 0, 7); both('#ffffff'); g.fillStyle = INK; g.beginPath(); g.arc(x + wave * q * 0.3, cy - H * 0.06, q * 0.45, 0, 7); g.fill(); };
  if (L.eyes === 0) for (const e of [-1, 1]) eye(e * H * 0.38, H * 0.3);
  else if (L.eyes === 1) eye(0, H * 0.46);
  else if (L.eyes === 2) for (const e of [-1, 1]) { eye(e * H * 0.38, H * 0.3); g.fillStyle = c; g.beginPath(); g.ellipse(e * H * 0.38, cy - H * 0.12, H * 0.3, H * 0.36, 0, Math.PI, 0); g.fill(); g.stroke(); }
  else if (L.eyes === 3) { g.beginPath(); g.roundRect(-H * 0.8, cy - H * 0.42, H * 1.6, H * 0.5, H * 0.16); both(INK); g.fillStyle = b; g.fillRect(-H * 0.6, cy - H * 0.3, H * 0.4, H * 0.1); g.fillRect(H * 0.1, cy - H * 0.3, H * 0.2, H * 0.1); }
  else { g.lineWidth = line * 1.6; for (const e of [-1, 1]) { const x = e * H * 0.38, q = H * 0.17; g.beginPath(); g.moveTo(x - q, cy - H * 0.12 - q); g.lineTo(x + q, cy - H * 0.12 + q); g.moveTo(x + q, cy - H * 0.12 - q); g.lineTo(x - q, cy - H * 0.12 + q); g.stroke(); } g.lineWidth = line; }
  // a mouth
  const my = cy + H * 0.45; g.beginPath();
  if (L.mouth === 0) { g.moveTo(-H * 0.5, my - H * 0.1); g.quadraticCurveTo(0, my + H * 0.65, H * 0.5, my - H * 0.1); g.closePath(); both('#ffffff'); g.beginPath(); for (let i = -1; i < 2; i++) { g.moveTo(i * H * 0.2, my - H * 0.1); g.lineTo(i * H * 0.18, my + H * 0.22); } g.stroke(); }
  else if (L.mouth === 1) { g.arc(0, my - H * 0.15, H * 0.32, 0.3, Math.PI - 0.3); g.stroke(); }
  else if (L.mouth === 2) { g.moveTo(-H * 0.4, my); g.lineTo(H * 0.4, my); g.stroke(); g.beginPath(); g.moveTo(H * 0.02, my); g.lineTo(H * 0.02, my + H * 0.2); g.arc(H * 0.17, my + H * 0.2, H * 0.15, Math.PI, 0, true); g.lineTo(H * 0.32, my); both(mono ?? '#ff5a7a'); }
  else if (L.mouth === 3) { g.moveTo(-H * 0.45, my); for (let i = 1; i <= 6; i++) g.lineTo(-H * 0.45 + i * H * 0.15, my + (i % 2 ? H * 0.12 : 0)); g.stroke(); }
  else { g.ellipse(0, my, H * 0.18, H * 0.22, 0, 0, 7); both(INK); }
  // and a hat, or not
  const top = cy - H * 0.86; g.beginPath();
  if (L.hat === 1) { g.moveTo(-H * 0.85, top + H * 0.2); g.quadraticCurveTo(-H * 0.7, top - H * 0.55, 0, top - H * 0.55); g.quadraticCurveTo(H * 0.7, top - H * 0.55, H * 0.85, top + H * 0.2); g.closePath(); both(b); g.beginPath(); g.roundRect(wave > 0 ? 0 : -H * 1.5, top + H * 0.06, H * 1.5, H * 0.2, H * 0.1); both(b); }
  else if (L.hat === 2) { g.moveTo(-H * 0.6, top + H * 0.1); g.lineTo(-H * 0.7, top - H * 0.6); g.lineTo(-H * 0.3, top - H * 0.2); g.lineTo(0, top - H * 0.7); g.lineTo(H * 0.3, top - H * 0.2); g.lineTo(H * 0.7, top - H * 0.6); g.lineTo(H * 0.6, top + H * 0.1); g.closePath(); both('#ffd400'); }
  else if (L.hat === 3) { g.roundRect(-H * 0.8, top - H * 0.5, H * 1.6, H * 0.75, H * 0.35); both(b); g.beginPath(); g.roundRect(-H * 0.88, top + H * 0.02, H * 1.76, H * 0.26, H * 0.1); both(c); }
  else if (L.hat === 4) { g.moveTo(0, top); g.quadraticCurveTo(H * 0.2, top - H * 0.4, 0, top - H * 0.7); g.stroke(); g.beginPath(); g.arc(0, top - H * 0.78, H * 0.16, 0, 7); both(b); }
  else if (L.hat === 5) for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * H * 0.24 - H * 0.12, top + H * 0.12); g.lineTo(i * H * 0.36, top - H * (0.65 - Math.abs(i) * 0.12)); g.lineTo(i * H * 0.24 + H * 0.12, top + H * 0.12); both(b); }
}

/** the font a town's own script is painted in */
const paintFont = (loc: Locale) => (loc.script ? scriptFont(loc, '"Bungee", sans-serif') : '"Bungee", sans-serif');
/** one of a writer's things straight onto a picture (the shop fronts, streetart.ts), its middle in a box */
export function sprayed(g: G, town: Town, w: Writer, what: 'tag' | 'throw' | 'piece' | 'figure' | 'stencil', r: R, x: number, y: number, W: number, H: number) {
  const font = paintFont(town.loc), chrome = r() < town.scene.chrome, bright = w.colours[0] === '#ffffff' ? w.colours[1] : w.colours[0], word = w.script && r() < 0.5 ? w.script : w.name;
  g.save(); g.translate(x + W / 2, y + H / 2);
  if (what === 'tag') tag(g, w, r, W, H, word, r() < 0.45 ? INK : bright, font);
  else if (what === 'throw') { if (town.scene.brush && w.id % 2) brush(g, w, r, W, H, w.name, font); else throwUp(g, w, r, W, H, r() < 0.55 ? w.short : r() < 0.4 && w.script ? w.script : w.name.length < 6 ? w.name : w.initials, chrome, font); }
  else if (what === 'piece') piece(g, w, r, W, H, word, chrome && r() < 0.4, font);
  else { g.translate(0, H * 0.04); figure(g, w, r, Math.min(H * 0.84, W * 1.2), what === 'stencil' ? pick(r, ['#ff3d3d', '#ffd400', '#1ee3ff', '#ff2e88']) : undefined); }
  g.restore();
}

// ---- the sheet --------------------------------------------------------------------------------------

export type What = 'piece' | 'throw' | 'tag' | 'roll' | 'figure' | 'sticker' | 'stencil' | 'paste' | 'mural' | 'crew' | 'buff' | 'cross';
/** where something is on the sheet, how wide it is for its height, and whose it is */
export interface Cell { what: What; by: Writer | null; u0: number; v0: number; u1: number; v1: number; aspect: number }

export const SHEET = 2048;
/** everything a town's writers paint, on one sheet (`size` across; a frame between things) */
export function* paintSheet(town: ReturnType<typeof makeWriters>, seed: number, size = SHEET): Generator<void, { tex: THREE.CanvasTexture; cells: Cell[] }> {
  const { list, loc, scene } = town, c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!; g.scale(size / SHEET, size / SHEET);
  const font = paintFont(loc), cells: Cell[] = [];
  type Job = { what: What; by: Writer | null; w: number; h: number; draw: (g: G, r: R, w: number, h: number) => void };
  const jobs: Job[] = [], add = (what: What, by: Writer | null, w: number, h: number, draw: Job['draw']) => jobs.push({ what, by, w, h, draw });
  const pr = mulberry32(seed ^ 0x51ee7);
  for (const w of list) {
    const chrome = pr() < scene.chrome, bright = w.colours[0] === '#ffffff' ? w.colours[1] : w.colours[0], word = w.script && pr() < 0.5 ? w.script : w.name;
    add('piece', w, 468, 196, (g, r, W, H) => piece(g, w, r, W, H, word, chrome && pr() < 0.5, font));
    add('throw', w, 256, 142, (g, r, W, H) => scene.brush && w.id % 2 ? brush(g, w, r, W, H, w.name, font) : throwUp(g, w, r, W, H, w.short, chrome, font));
    add('throw', w, 256, 142, (g, r, W, H) => throwUp(g, w, r, W, H, w.script ?? (w.id % 3 === 0 ? w.number : w.id % 3 === 1 && w.name.length < 5 ? w.name : w.initials), !chrome && w.id % 4 === 0, font));
    add('tag', w, 208, 104, (g, r, W, H) => tag(g, w, r, W, H, w.name, w.id % 3 ? INK : bright, font));
    add('tag', w, 208, 104, (g, r, W, H) => tag(g, w, r, W, H, w.script ?? w.name, bright, font));
    add('roll', w, 468, scene.tall ? 124 : 96, (g, r, W, H) => roller(g, w, r, W, H, scene.tall ? w.name + w.number : w.name, scene.tall, font));
    add('figure', w, 160, 200, (g, r, _W, H) => { g.translate(0, H * 0.04); figure(g, w, r, H * 0.8); });
    // stickers: the character's face on a round one, the name on a square one
    add('sticker', w, 84, 84, (g, r, W) => { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, W * 0.47, 0, 7); g.fill(); g.fillStyle = w.colours[2]; g.beginPath(); g.arc(0, 0, W * 0.41, 0, 7); g.fill(); g.save(); g.clip(); g.translate(0, W * 0.24); figure(g, w, r, W * 1.35); g.restore(); });
    add('sticker', w, 84, 84, (g, r, W, H) => {
      const hello = w.id % 2 === 0; g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(-W * 0.47, -H * 0.36, W * 0.94, H * 0.72, 6); g.fill(); g.fillStyle = hello ? w.colours[2] : bright; g.fillRect(-W * 0.43, -H * 0.32, W * 0.86, hello ? H * 0.2 : H * 0.64);
      const d = fit(g, w.short, { ...w.marker, flick: 0 }, W * 0.74, H * 0.3, 6, font); joins(g, true); g.translate(0, hello ? H * 0.1 : 0); for (const l of d.letters) run(g, d, l, hello ? 5 : 9, INK); if (!hello) for (const l of d.letters) run(g, d, l, 4, '#ffffff'); void r;
    });
  }
  for (const w of list.slice(0, 4)) add('stencil', w, 150, 190, (g, r, W, H) => {
    const two = pick(r, ['#ff3d3d', '#ffd400', '#1ee3ff', '#ff2e88']); g.save(); g.translate(0, -H * 0.06); figure(g, { ...w, look: { ...w.look, limbs: 1 } }, r, H * 0.78, two); g.restore();
    // cut from card: bridges across it, and the name in square letters under
    g.globalCompositeOperation = 'destination-out'; for (const x of [-0.16, 0.13]) g.fillRect(W * x, -H * 0.5, 2.5, H * 0.86); g.globalCompositeOperation = 'source-over';
    g.fillStyle = INK; g.font = '24px "Rubik Mono One", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(w.name, 0, H * 0.42, W * 0.9);
  });
  for (let i = 0; i < 6; i++) { const w = list[(i + 2) % 8]; add('paste', w, 150, 210, (g, r, W, H) => {
    // paper, torn at the edges, a sunburst or stripes in two tones, and somebody on it
    const x0 = -W * 0.46, y0 = -H * 0.47, X = W * 0.92, Y = H * 0.94, paper = pick(r, ['#fffbe8', '#ffe0a8', '#d8f0ff', '#ffd6e8']), ink = pick(r, [w.colours[0], w.colours[2], '#ff6a3d']);
    g.beginPath(); for (const [ax, ay, bx, by] of [[x0, y0, x0 + X, y0], [x0 + X, y0, x0 + X, y0 + Y], [x0 + X, y0 + Y, x0, y0 + Y], [x0, y0 + Y, x0, y0]]) for (let k = 0; k < 9; k++) { const t = k / 9; g.lineTo(ax + (bx - ax) * t + (r() - 0.5) * 5, ay + (by - ay) * t + (r() - 0.5) * 5); } g.closePath();
    g.fillStyle = paper; g.fill(); g.save(); g.clip(); g.fillStyle = ink;
    if (i % 2) for (let k = 0; k < 9; k++) { const t = (k / 9) * Math.PI * 2; g.beginPath(); g.moveTo(0, -H * 0.05); g.lineTo(Math.cos(t) * H, Math.sin(t) * H); g.lineTo(Math.cos(t + 0.35) * H, Math.sin(t + 0.35) * H); g.fill(); } else for (let k = -4; k < 5; k += 2) g.fillRect(x0, k * H * 0.11, X, H * 0.11);
    g.translate(0, -H * 0.02); figure(g, w, r, H * 0.74); g.restore();
    const d = fit(g, w.name, { ...w.hand, angular: true, flick: 0, arrow: false, lean: 0 }, W * 0.8, H * 0.1, 8, font); joins(g, false); g.translate(0, H * 0.38); g.fillStyle = INK; g.fillRect(x0 + 4, -H * 0.075, X - 8, H * 0.15); for (const l of d.letters) run(g, d, l, H * 0.028, '#ffffff');
  }); }
  // murals, three storeys of them: a wall painted from edge to edge
  for (let i = 0; i < 3; i++) { const w = list[(i * 3 + 1) % 8], o = list[(i * 3 + 4) % 8]; add('mural', w, 344, 484, (g, r, W, H) => {
    g.beginPath(); g.rect(-W / 2, -H / 2, W, H); g.clip(); const [a, b, c] = w.colours, sky = c === INK ? '#1f3cff' : c; g.fillStyle = sky; g.fillRect(-W / 2, -H / 2, W, H);
    const k = i % 3, sun = a === '#ffffff' ? b : a;
    if (k === 0) { g.fillStyle = sun; for (let q = 0; q < 14; q += 2) { const t = (q / 14) * Math.PI * 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(t) * W * 2, Math.sin(t) * W * 2); g.lineTo(Math.cos(t + 0.45) * W * 2, Math.sin(t + 0.45) * W * 2); g.fill(); } }
    else if (k === 1) { [sun, b, '#ffffff', o.colours[0]].forEach((col, q) => { g.fillStyle = col; g.beginPath(); g.arc(0, H * 0.5, H * (0.92 - q * 0.17), 0, 7); g.fill(); }); }
    else { for (let q = 0; q < 6; q++) { g.fillStyle = [sun, b, o.colours[0]][q % 3]; g.beginPath(); g.moveTo(-W / 2, -H * 0.3 + q * H * 0.17); for (let x = 0; x <= 12; x++) g.lineTo(-W / 2 + (x / 12) * W, -H * 0.3 + q * H * 0.17 + Math.sin(x * 0.9 + q) * H * 0.045); g.lineTo(W / 2, H / 2); g.lineTo(-W / 2, H / 2); g.fill(); } }
    // leaves or stars about, somebody huge, the name along the bottom
    for (let q = 0; q < 9; q++) { const x = (r() - 0.5) * W, y = -H * 0.45 + r() * H * 0.5, s = 10 + r() * 16; g.fillStyle = q % 2 ? '#ffffff' : b; g.beginPath(); for (let j = 0; j < 8; j++) { const t = (j / 8) * Math.PI * 2, m = j % 2 ? s * 0.3 : s; g.lineTo(x + Math.cos(t) * m, y + Math.sin(t) * m); } g.fill(); }
    g.save(); g.translate(0, -H * 0.03); figure(g, { ...w, colours: [w.colours[0] === sun && k === 0 ? '#ffffff' : w.colours[0], w.colours[1], w.colours[2]] }, r, Math.min(H * 0.8, W * 1.15)); g.restore();
    g.translate(0, H * 0.41); throwUp(g, { ...w, depth: [0.03, 0.05] }, r, W * 0.9, H * 0.17, w.name, false, font);
  }); }
  for (const w of list.slice(0, 3)) add('crew', w, 200, 112, (g, r, W, H) => throwUp(g, { ...w, fill: 1, colours: [w.crew.css, '#ffffff', '#5a1fb8'] }, r, W, H, w.initials, false, font));
  // what's gone over: a roller's patch, not quite square (tinted to nearly match the wall), and a name struck out
  for (let i = 0; i < 3; i++) add('buff', null, 132, 92, (g, r, W, H) => { g.fillStyle = '#ffffff'; const n = 6; g.beginPath(); for (let k = 0; k < n; k++) { const y = -H * 0.46 + (k / n) * H * 0.92, x = r() * W * 0.02; g.rect(-W * 0.48 + x, y, W * 0.96 - x - r() * W * 0.02, (H * 0.92) / n + 0.6); } g.fill(); });
  for (let i = 0; i < 2; i++) add('cross', null, 208, 90, (g, r, W, H) => { g.strokeStyle = i ? '#ff3d3d' : INK; g.lineWidth = 7; joins(g, true); g.beginPath(); if (i) { g.moveTo(-W * 0.42, -H * 0.25); g.lineTo(W * 0.4, H * 0.28); g.moveTo(-W * 0.38, H * 0.3); g.lineTo(W * 0.43, -H * 0.22); } else for (let k = 0; k <= 9; k++) g.lineTo(-W * 0.44 + (k / 9) * W * 0.88, (k % 2 ? 1 : -1) * H * (0.12 + r() * 0.16)); g.stroke(); });

  // packed like bricks along a skyline, tallest first
  const order = jobs.map((j, i) => ({ j, i })).sort((a, b) => b.j.h - a.j.h || b.j.w - a.j.w || a.i - b.i), GAP = 5, sky = [{ x: 0, y: GAP, w: SHEET }];
  for (const { j, i } of order) {
    // the lowest place it fits
    const need = j.w + GAP; let at = -1, x = 0, y = Infinity;
    for (let a = 0; a < sky.length; a++) { if (sky[a].x + need > SHEET - GAP) break; let h = 0; for (let b = a, left = need; left > 0 && b < sky.length; left -= sky[b++].w) h = Math.max(h, sky[b].y); if (h < y) { y = h; x = sky[a].x; at = a; } }
    if (at < 0 || y + j.h + GAP > SHEET) { if (import.meta.env.DEV) console.warn('paint sheet is full', j.what); continue; }
    { let b = at, left = need; while (b < sky.length && sky[b].w <= left) left -= sky[b++].w; const rest = b < sky.length && left > 0 ? [{ x: sky[b].x + left, y: sky[b].y, w: sky[b].w - left }] : []; sky.splice(at, b - at + (rest.length ? 1 : 0), { x, y: y + j.h + GAP, w: need }, ...rest); }
    x += GAP;
    g.save(); g.beginPath(); g.rect(x, y, j.w, j.h); g.clip(); g.translate(x + j.w / 2, y + j.h / 2); j.draw(g, mulberry32(seed ^ (i * 7919 + 13)), j.w, j.h); g.restore();
    cells[i] = { what: j.what, by: j.by, u0: x / SHEET, v0: 1 - (y + j.h) / SHEET, u1: (x + j.w) / SHEET, v1: 1 - y / SHEET, aspect: j.w / j.h };
    yield;
  }
  const tex = still(new THREE.CanvasTexture(c)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { tex, cells: cells.filter(Boolean) };
}
