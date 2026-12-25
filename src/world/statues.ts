import * as THREE from 'three';

// The figures statues are made of. The map says what a statue is of (its name, its subject), how
// tall it is and what it's cast in; `figureFor` reads that into one of the kinds below, and
// `buildFigure` models it at any size, from a park bench companion to a colossus over a harbour.
// Every figure faces +z with its feet at y = 0 and is drawn in metres, a person being 1.8 m.

export type FigureKind = 'torch' | 'arms' | 'buddha' | 'veiled' | 'sword' | 'rider' | 'angel' | 'seated' | 'bust' | 'sphinx' | 'person' | Beast;
type Beast = 'lion' | 'bull' | 'horse' | 'elephant' | 'bear' | 'dog';

/** what each part is made of: the statue's own colour, a deeper shade of it, or lit */
export type Slot = 'main' | 'shade' | 'glow';
export interface FigurePart { g: THREE.BufferGeometry; slot: Slot }

// most particular first: a general on a horse is a rider, Saint George's lion comes after the saint
const WORDS: [FigureKind, RegExp][] = [
  ['bust', /\bbust\b|büste|\bbuste\b|\bbusto\b/],
  ['sphinx', /sphinx|sphynx|esfinge|sfinx/],
  ['torch', /statue of liberty|\bliberty\b|libert[éeàa]d?\b|freiheit|freedom|columbia|marianne|\brepublic\b|r[ée]publique|república|自由/],
  ['buddha', /buddh?a|bouddha|\bbuda\b|budda|будд|daibutsu|大仏|大佛|佛|仏像|พระพุทธ|amitabha|vairocana|maitreya/],
  ['arms', /\bchrist\b|\bcristo\b|\bkristus|\bchristus|\bjesus\b|jesús|\byesus\b|redeemer|redentor|chrystus|христос|sacred heart|sacré.c(œ|oe)ur/],
  ['sword', /motherland|родина|warrior|guerr(ier|er[oa])|krieger|\bsword|victory mother|swordsman|gladiator|knight|ritter|samurai|(saint|st\.?|sankt|são|san) (george|georges|georg|jordi|giorgio)\b/],
  ['rider', /equestrian|horseback|horseman|[àa] cheval|a caballo|a cavallo|reiter|jezdec|конн|всадник|genghis|chinggis|чингис|騎馬/],
  ['angel', /\bangels?\b|\bengel\b|\bange\b|\bángel\b|\bangelo\b|archangel|\bnike\b|cupid|\beros\b|winged|(saint|st\.?|sankt|são|san) (michael|michel|michele|miguel)\b|ангел/],
  ['veiled', /virgin|virgen|vierge|madonna|\bmary\b|\bmaria\b|\bmaría\b|notre.dame|our lady|nossa senhora|guan ?yin|kannon|観音|观音|觀音|quan (âm|the am)|\bsaint\b|\bst\.? |\bsanta?\b(?! claus)|\bsão\b|\bsankt\b|mother of|goddess|\bnun\b/],
  ['elephant', /elephant|elefant|\bganesh/], ['lion', /\blions?(ess)?\b|\bl[eö]we\b|\bleón\b|\bleone\b|\bleão\b|merlion|\btiger\b|panther|石獅|石狮|狛犬|komainu/],
  ['bull', /\bbull\b|\btoro\b|\bstier\b|taureau|\bbuffalo\b|\bbison\b|\bcow\b|\box\b/], ['bear', /\bbear\b|\bbär\b|\boso\b|\bours\b|\borso\b|медвед/],
  ['horse', /\bhorses?\b|\bpferd|\bcaballo\b|\bcavallo\b|\bcheval\b|mustang|\bpony\b|\bstallion\b/], ['dog', /\bdogs?\b|\bhund\b|\bperro\b|\bchien\b|\bwolf\b|hachiko|ハチ公|greyfriars|\bfox\b|coyote|\blouve\b|\bloup\b|\blupa\b|\blobo\b/],
  ['seated', /\bseated\b|\bsitting\b|\bsits\b|\bthinker\b|penseur|mermaid|sirenita|havfrue|enthroned|on a bench|\bassise?\b|\bsitzend|\bsentad[oa]\b|\bsedut[oa]\b|lincoln memorial/],
];

/** the kind of figure a statue is, from what the map says it shows (`words`: name, subject…, in order of trust) */
export function figureFor(words: (string | undefined)[], bust = false): FigureKind {
  if (bust) return 'bust';
  for (const w of words) {
    if (!w) continue;
    const s = w.toLowerCase();
    for (const [k, re] of WORDS) if (re.test(s)) return k;
  }
  return 'person';
}

/** what a statue is cast or carved in when the map gives no colour */
export function statueColour(material: string | undefined, kind: FigureKind, k: number): number {
  const m = (material ?? '').toLowerCase();
  if (/gold|gilt|gilded/.test(m)) return 0xffcc44;
  if (/copper/.test(m)) return 0x86c9b4;
  if (/bronze|brass/.test(m)) return 0x8f7a58;
  if (/marble|plaster|fibreglass|fiberglass|porcelain/.test(m)) return 0xf6f2ea;
  if (/granite/.test(m)) return 0xbdb4b4;
  if (/steel|alumin|metal|iron/.test(m)) return 0xb4c0d4;
  if (/sandstone|terracotta|clay/.test(m)) return 0xe0b98a;
  if (/wood/.test(m)) return 0xa9744a;
  if (/stone|concrete|cement/.test(m)) return 0xe2dccf;
  if (kind === 'arms' || kind === 'veiled') return 0xeee8dc;
  if (kind === 'sphinx') return 0xe6c890;
  return [0x6fa088, 0x6fa088, 0x8f7a58, 0xe2dccf][Math.floor(k * 4) % 4];
}

type P3 = [number, number, number];

/** the parts of a figure. `seg`: how round (8 for a small one far away, 18 for a colossus); `k`: 0..1, which pose */
export function buildFigure(kind: FigureKind, seg: number, k: number): FigurePart[] {
  const out: FigurePart[] = [];
  const put = (g: THREE.BufferGeometry, slot: Slot = 'main') => { out.push({ g, slot }); };
  const n = seg, few = Math.max(5, Math.round(seg * 0.6));
  const ball = (p: P3, r: number, s: P3 = [1, 1, 1], slot: Slot = 'main', q = few + 2) => put(new THREE.SphereGeometry(r, q, Math.max(5, Math.round(q * 0.7))).scale(...s).translate(...p), slot);
  /** a tapered limb from a to b */
  const limb = (a: P3, b: P3, ra: number, rb: number, slot: Slot = 'main', q = few) => {
    const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), len = D.length();
    put(new THREE.CylinderGeometry(rb, ra, len, q).translate(0, len / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize())).translate(...a), slot);
  };
  const box = (w: number, h: number, d: number, p: P3, r: P3 = [0, 0, 0], slot: Slot = 'main') => put(new THREE.BoxGeometry(w, h, d).rotateX(r[0]).rotateY(r[1]).rotateZ(r[2]).translate(...p), slot);
  /** cloth: rings of [height, half-width, half-depth], pleated more toward the hem */
  const robe = (rings: P3[], pleats = 9, deep = 0.09, slot: Slot = 'main') => {
    const q = Math.max(n, pleats * 2), g = new THREE.CylinderGeometry(1, 1, 1, q, rings.length - 1, false), pos = g.getAttribute('position') as THREE.BufferAttribute;
    const lo = rings[0][0], hi = rings[rings.length - 1][0];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), v = Math.round((pos.getY(i) + 0.5) * (rings.length - 1)), [y, rx, rz] = rings[v], a = Math.atan2(z, x), r = Math.min(1, Math.hypot(x, z));
      const f = r * (1 + deep * Math.cos(a * pleats) * (1 - (y - lo) / (hi - lo)) ** 0.7);
      pos.setXYZ(i, Math.cos(a) * f * rx, y, Math.sin(a) * f * rz);
    }
    const flat = g.toNonIndexed(); flat.computeVertexNormals(); put(flat, slot);
  };
  const arm = (sh: P3, el: P3, ha: P3, r = 0.065, sleeve = 0) => {
    ball(sh, r * 1.35); limb(sh, el, r * 1.15 + sleeve, r + sleeve * 1.3); ball(el, r * 1.02 + sleeve); limb(el, ha, r + sleeve * 0.6, r * 0.75); ball(ha, r * 0.95, [0.9, 1.15, 0.8]);
  };
  /** neck, face and hair; y: the middle of the head */
  const head = (y: number, z = 0, hair: 'short' | 'long' | 'bun' | 'none' = 'short', x = 0) => {
    limb([x, y - 0.24, z - 0.01], [x, y - 0.06, z], 0.062, 0.055);
    ball([x, y, z], 0.115, [0.86, 1.14, 0.95], 'main', few + 4);
    put(new THREE.ConeGeometry(0.022, 0.06, 4).rotateX(-1.25).translate(x, y - 0.012, z + 0.115));
    box(0.13, 0.018, 0.03, [x, y + 0.032, z + 0.098], [0, 0, 0], 'shade');
    if (hair === 'none') return;
    ball([x, y + 0.03, z - 0.022], 0.122, [0.93, 1.05, 0.95], 'shade');
    if (hair === 'long') { limb([x, y + 0.02, z - 0.06], [x, y - 0.26, z - 0.075], 0.1, 0.12, 'shade'); }
    if (hair === 'bun') ball([x, y + 0.06, z - 0.13], 0.055, [1, 1, 1], 'shade');
  };
  const legs = (spread = 0.1, step = 0.08) => {
    for (const s of [-1, 1]) {
      limb([s * spread * 0.8, 0.92, 0], [s * spread, 0.48, s * step * 0.5 + 0.02], 0.1, 0.075); limb([s * spread, 0.48, s * step * 0.5 + 0.02], [s * spread, 0.08, s * step], 0.075, 0.055);
      box(0.1, 0.09, 0.26, [s * spread, 0.045, s * step + 0.05]);
    }
  };
  const chest = (slot: Slot = 'main') => robe([[0.88, 0.17, 0.13], [1.02, 0.155, 0.12], [1.28, 0.2, 0.14], [1.42, 0.19, 0.12], [1.49, 0.075, 0.07]], 6, 0, slot);

  switch (kind) {
    case 'torch': {
      box(0.86, 0.06, 0.8, [0, 0.03, 0]);
      robe([[0.05, 0.36, 0.33], [0.2, 0.33, 0.3], [0.62, 0.28, 0.25], [0.98, 0.225, 0.2], [1.2, 0.235, 0.18], [1.38, 0.22, 0.15], [1.48, 0.08, 0.075]], 11, 0.12);
      // the stola, slung from the left shoulder to the right hip
      robe([[0.72, 0.31, 0.27], [0.95, 0.262, 0.23], [1.06, 0.246, 0.21]], 8, 0.1);
      limb([0.16, 1.42, 0.09], [-0.2, 0.98, 0.17], 0.05, 0.075, 'shade'); limb([0.17, 1.42, -0.08], [-0.2, 0.98, -0.15], 0.05, 0.075, 'shade');
      head(1.62, 0.01, 'bun');
      put(new THREE.TorusGeometry(0.118, 0.022, 5, n).rotateX(Math.PI / 2 - 0.25).translate(0, 1.7, 0.005));
      for (let i = 0; i < 7; i++) {
        const a = (i / 6 - 0.5) * 2.7;
        put(new THREE.ConeGeometry(0.018, 0.2, 4).translate(0, 0.2, 0).rotateZ(-a).rotateX(0.22).translate(0, 1.7, 0.02));
      }
      arm([-0.2, 1.4, 0], [-0.31, 1.66, 0.02], [-0.3, 1.94, 0.06], 0.07, 0.02);
      limb([-0.3, 1.86, 0.06], [-0.3, 2.08, 0.06], 0.022, 0.045, 'shade');
      put(new THREE.CylinderGeometry(0.095, 0.05, 0.06, n).translate(-0.3, 2.1, 0.06)); put(new THREE.TorusGeometry(0.095, 0.012, 4, n).rotateX(Math.PI / 2).translate(-0.3, 2.15, 0.06));
      put(new THREE.SphereGeometry(0.066, few + 2, 6).scale(1, 1.1, 1).translate(-0.3, 2.19, 0.06), 'glow'); put(new THREE.ConeGeometry(0.055, 0.16, few + 1).translate(-0.29, 2.3, 0.06), 'glow');
      arm([0.2, 1.4, 0], [0.31, 1.14, 0.03], [0.25, 1.06, 0.24], 0.07, 0.025);
      box(0.24, 0.38, 0.05, [0.27, 1.22, 0.24], [-0.25, 0.5, 0], 'shade');
      break;
    }
    case 'arms': {
      robe([[0, 0.26, 0.24], [0.3, 0.235, 0.21], [0.8, 0.2, 0.17], [1.1, 0.2, 0.16], [1.36, 0.225, 0.15], [1.48, 0.08, 0.075]], 9, 0.1);
      robe([[0.5, 0.235, 0.21], [0.8, 0.222, 0.19], [1.0, 0.212, 0.17]], 7, 0.1);
      head(1.63, 0.01, 'long'); ball([0, 1.53, 0.075], 0.055, [0.9, 1.2, 0.7], 'shade');
      for (const s of [-1, 1]) {
        ball([s * 0.2, 1.4, 0], 0.1); limb([s * 0.18, 1.4, 0], [s * 0.72, 1.41, 0.02], 0.095, 0.085); limb([s * 0.72, 1.41, 0.02], [s * 0.92, 1.42, 0.03], 0.042, 0.03);
        box(0.13, 0.075, 0.03, [s * 0.98, 1.42, 0.035]);
        // the sleeves hang
        for (let i = 0; i < 4; i++) box(0.12, 0.2 - i * 0.012, 0.07, [s * (0.3 + i * 0.12), 1.29, 0.005 + (i % 2) * 0.012]);
      }
      break;
    }
    case 'buddha': {
      put(new THREE.CylinderGeometry(0.62, 0.68, 0.1, n * 2).translate(0, 0.05, 0));
      for (let r = 0; r < 2; r++) for (let i = 0; i < 14; i++) {
        const a = ((i + r / 2) / 14) * Math.PI * 2;
        put(new THREE.SphereGeometry(0.13, 6, 5).scale(0.95, 0.75, 0.42).rotateX(-0.35).translate(0, 0.16 + r * 0.07, 0.57 - r * 0.03).rotateY(a), r ? 'main' : 'shade');
      }
      put(new THREE.CylinderGeometry(0.56, 0.6, 0.12, n * 2).translate(0, 0.24, 0));
      for (const s of [-1, 1]) { ball([s * 0.36, 0.42, 0.14], 0.17, [1, 0.72, 1.05]); limb([s * 0.4, 0.4, 0.14], [-s * 0.12, 0.37, 0.4], 0.14, 0.1); }
      ball([0, 0.4, 0.02], 0.3, [1.35, 0.5, 1]);
      robe([[0.4, 0.26, 0.21], [0.62, 0.22, 0.17], [0.9, 0.27, 0.185], [1.04, 0.23, 0.15], [1.12, 0.085, 0.08]], 8, 0.05);
      limb([0.2, 1.06, 0.06], [-0.18, 0.6, 0.18], 0.04, 0.07, 'shade');
      for (const s of [-1, 1]) arm([s * 0.25, 0.98, 0], [s * 0.36, 0.68, 0.06], [s * 0.05, 0.5, 0.32], 0.075, 0.01);
      ball([0, 1.29, 0.01], 0.155, [0.93, 1.1, 0.95], 'main', few + 5); limb([0, 1.06, 0], [0, 1.2, 0], 0.09, 0.08);
      put(new THREE.ConeGeometry(0.026, 0.07, 4).rotateX(-1.25).translate(0, 1.275, 0.155)); box(0.17, 0.014, 0.03, [0, 1.315, 0.135], [0, 0, 0], 'shade');
      for (const s of [-1, 1]) ball([s * 0.148, 1.25, 0], 0.045, [0.5, 1.8, 0.8]);
      ball([0, 1.34, -0.025], 0.16, [0.96, 1, 0.95], 'shade'); ball([0, 1.5, -0.03], 0.075, [1, 0.9, 1], 'shade');
      break;
    }
    case 'veiled': {
      robe([[0, 0.3, 0.27], [0.25, 0.265, 0.24], [0.8, 0.215, 0.19], [1.1, 0.215, 0.18], [1.36, 0.215, 0.15], [1.48, 0.085, 0.08]], 10, 0.11);
      head(1.62, 0.02, 'none');
      // the veil: over the head and down the back
      ball([0, 1.645, -0.015], 0.142, [0.98, 1.08, 0.98], 'shade');
      robe([[0.35, 0.29, 0.13], [0.9, 0.26, 0.12], [1.36, 0.23, 0.11], [1.6, 0.13, 0.09]].map(([y, a, b]) => [y, a, b] as P3), 7, 0.14, 'shade');
      out[out.length - 1].g.translate(0, 0, -0.11);
      for (const s of [-1, 1]) arm([s * 0.19, 1.38, 0], [s * 0.25, 1.12, 0.08], [s * 0.025, 1.24, 0.24], 0.062, 0.025);
      break;
    }
    case 'sword': {
      box(0.9, 0.06, 0.9, [0, 0.03, 0]);
      robe([[0.05, 0.34, 0.36], [0.3, 0.29, 0.3], [0.75, 0.215, 0.2], [0.98, 0.17, 0.145], [1.2, 0.21, 0.16], [1.38, 0.2, 0.14], [1.48, 0.08, 0.075]], 9, 0.16);
      // a scarf streaming behind
      for (let i = 0; i < 5; i++) box(0.34 - i * 0.03, 0.05, 0.24, [0.12 + i * 0.07, 1.36 - i * 0.05 + (i % 2) * 0.03, -0.16 - i * 0.2], [0.2 - (i % 2) * 0.4, 0.3, 0.25], 'shade');
      head(1.62, 0.01, 'long');
      arm([-0.2, 1.4, 0], [-0.33, 1.64, 0.02], [-0.36, 1.9, 0.03], 0.07);
      limb([-0.36, 1.84, 0.03], [-0.37, 1.98, 0.03], 0.022, 0.022, 'shade'); box(0.24, 0.035, 0.05, [-0.37, 1.99, 0.03], [0, 0, 0], 'shade');
      put(new THREE.CylinderGeometry(0.02, 0.05, 1.0, 4).scale(1, 1, 0.35).translate(-0.38, 2.5, 0.03));
      arm([0.2, 1.4, 0], [0.46, 1.38, -0.04], [0.7, 1.46, 0.06], 0.068);
      break;
    }
    case 'angel': {
      robe([[0, 0.29, 0.26], [0.25, 0.25, 0.23], [0.75, 0.195, 0.17], [1.0, 0.165, 0.14], [1.26, 0.2, 0.15], [1.4, 0.19, 0.13], [1.48, 0.08, 0.07]], 9, 0.13);
      head(1.62, 0.01, 'bun');
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
        const l = 0.95 - i * 0.1;
        put(new THREE.BoxGeometry(0.13, l, 0.035).translate(0, l / 2 - 0.12, 0).rotateZ(-s * (0.35 + i * 0.33)).rotateY(s * 0.35).translate(s * 0.12, 1.32 - i * 0.015, -0.17 - i * 0.012), i % 2 ? 'shade' : 'main');
      }
      arm([-0.19, 1.4, 0], [-0.3, 1.62, 0.1], [-0.27, 1.88, 0.16], 0.06);
      put(new THREE.TorusGeometry(0.1, 0.022, 5, n).translate(-0.27, 2.02, 0.17), 'shade');
      arm([0.19, 1.4, 0], [0.31, 1.14, 0.04], [0.27, 0.94, 0.16], 0.06);
      break;
    }
    case 'seated': {
      box(0.86, 0.5, 0.72, [0, 0.25, -0.06]); box(0.86, 0.86, 0.14, [0, 0.9, -0.36]);
      for (const s of [-1, 1]) {
        box(0.15, 0.3, 0.62, [s * 0.36, 0.64, -0.06], [0, 0, 0], 'shade');
        limb([s * 0.12, 0.6, -0.06], [s * 0.14, 0.62, 0.36], 0.11, 0.09); limb([s * 0.14, 0.62, 0.36], [s * 0.14, 0.08, 0.4], 0.088, 0.062); box(0.11, 0.08, 0.27, [s * 0.14, 0.04, 0.46]);
        arm([s * 0.21, 1.14, -0.1], [s * 0.34, 0.86, -0.06], [s * 0.35, 0.83, 0.22], 0.066, 0.012);
      }
      robe([[0.52, 0.2, 0.18], [0.75, 0.18, 0.15], [1.0, 0.215, 0.15], [1.16, 0.2, 0.13], [1.23, 0.08, 0.075]], 6, 0.03); out[out.length - 1].g.translate(0, 0, -0.1);
      head(1.37, -0.08);
      break;
    }
    case 'bust': {
      robe([[0, 0.13, 0.12], [0.1, 0.1, 0.09], [0.16, 0.13, 0.1], [0.36, 0.27, 0.16], [0.46, 0.22, 0.13], [0.52, 0.085, 0.08]], 5, 0);
      head(0.67, 0.01, k < 0.5 ? 'short' : 'long');
      break;
    }
    case 'rider': {
      const y = 1.42;
      ball([0, y, 0], 0.34, [0.78, 0.86, 1.75], 'main', n); ball([0, y + 0.06, 0.42], 0.27, [0.85, 1.05, 0.9]); ball([0, y + 0.04, -0.42], 0.29, [0.9, 1, 0.9]);
      limb([0, y + 0.12, 0.5], [0, y + 0.66, 0.8], 0.2, 0.12); limb([0, y + 0.7, 0.76], [0, y + 0.5, 1.12], 0.125, 0.07); for (const s of [-1, 1]) put(new THREE.ConeGeometry(0.03, 0.1, 4).translate(s * 0.05, y + 0.86, 0.74));
      for (let i = 0; i < 5; i++) box(0.05, 0.17, 0.13, [0, y + 0.34 + i * 0.11, 0.46 + i * 0.065], [0.5, 0, 0], 'shade');
      limb([0, y + 0.12, -0.68], [0, y - 0.55, -0.92], 0.07, 0.1, 'shade');
      const leg = (x: number, z: number, up: number) => {
        const kn: P3 = up ? [x, y - 0.42, z + 0.34] : [x, y - 0.68, z + 0.03], ft: P3 = up ? [x, y - 0.86, z + 0.24] : [x, 0.08, z];
        limb([x, y - 0.12, z], kn, 0.12, 0.066); limb(kn, ft, 0.066, 0.05); put(new THREE.CylinderGeometry(0.06, 0.08, 0.1, few).translate(ft[0], ft[1] - 0.03, ft[2]), 'shade');
      };
      leg(-0.15, 0.44, 1); leg(0.15, 0.42, 0); leg(-0.16, -0.5, 0); leg(0.16, -0.42, 0);
      box(0.5, 0.05, 0.56, [0, y + 0.3, -0.04], [0, 0, 0], 'shade');
      for (const s of [-1, 1]) { limb([s * 0.12, y + 0.36, 0], [s * 0.31, y + 0.06, 0.2], 0.1, 0.078); limb([s * 0.31, y + 0.06, 0.2], [s * 0.31, y - 0.36, 0.08], 0.075, 0.055); box(0.09, 0.08, 0.24, [s * 0.31, y - 0.39, 0.14]); }
      const at0 = out.length; chest(); for (let i = at0; i < out.length; i++) out[i].g.translate(0, y - 0.58, -0.04);
      head(y + 1.04, -0.03, 'none'); put(new THREE.CylinderGeometry(0.09, 0.125, 0.1, few + 2).translate(0, y + 1.15, -0.03), 'shade'); box(0.36, 0.025, 0.22, [0, y + 1.1, -0.01], [0, 0, 0], 'shade');
      arm([0.2, y + 0.8, -0.04], [0.28, y + 0.56, 0.06], [0.1, y + 0.5, 0.34], 0.062);
      if (k < 0.6) arm([-0.2, y + 0.8, -0.04], [-0.3, y + 0.94, 0.16], [-0.32, y + 1.12, 0.42], 0.062); else arm([-0.2, y + 0.8, -0.04], [-0.32, y + 0.56, -0.02], [-0.24, y + 0.38, 0.14], 0.062);
      // a cloak over the horse's back
      robe([[y + 0.2, 0.3, 0.2], [y + 0.5, 0.25, 0.13], [y + 0.82, 0.21, 0.09]], 6, 0.12, 'shade'); out[out.length - 1].g.translate(0, 0, -0.2);
      break;
    }
    case 'sphinx': {
      box(0.95, 0.12, 2.5, [0, 0.06, 0.1]);
      ball([0, 0.5, -0.25], 0.4, [0.85, 0.92, 2.1], 'main', n); ball([0, 0.45, -0.95], 0.36, [1.05, 0.95, 0.9]);
      for (const s of [-1, 1]) { limb([s * 0.24, 0.27, 0.3], [s * 0.24, 0.22, 1.2], 0.13, 0.1); box(0.2, 0.14, 0.2, [s * 0.24, 0.19, 1.24]); }
      limb([0, 0.6, 0.35], [0, 1.0, 0.5], 0.3, 0.2); ball([0, 1.16, 0.54], 0.2, [0.9, 1.1, 0.95], 'main', few + 4); put(new THREE.ConeGeometry(0.035, 0.09, 4).rotateX(-1.25).translate(0, 1.14, 0.74));
      // the striped headcloth
      ball([0, 1.2, 0.47], 0.235, [1.05, 1, 0.95], 'shade'); for (const s of [-1, 1]) limb([s * 0.2, 1.16, 0.46], [s * 0.26, 0.74, 0.56], 0.08, 0.13, 'shade');
      break;
    }
    case 'person': {
      legs();
      chest();
      const pose = Math.floor(k * 5);
      if (pose === 4) { // a gown or a toga
        robe([[0.04, 0.25, 0.22], [0.5, 0.215, 0.18], [0.95, 0.19, 0.155], [1.12, 0.185, 0.15]], 9, 0.12); limb([0.15, 1.42, 0.07], [-0.17, 0.98, 0.14], 0.05, 0.07, 'shade');
      } else robe([[0.42, 0.25, 0.2], [0.7, 0.21, 0.17], [0.95, 0.185, 0.145], [1.05, 0.18, 0.14]], 6, 0.08, pose === 2 ? 'shade' : 'main'); // a frock coat
      head(1.62, 0.01, pose === 4 ? 'long' : 'short');
      if (pose !== 4) { box(0.05, 0.42, 0.03, [0, 1.2, 0.145], [-0.06, 0, 0], 'shade'); for (const s of [-1, 1]) box(0.08, 0.2, 0.03, [s * 0.075, 1.35, 0.135], [-0.15, 0, s * 0.35], 'shade'); }
      if (pose === 0) { arm([-0.2, 1.4, 0], [-0.33, 1.6, 0.14], [-0.28, 1.84, 0.26]); arm([0.2, 1.4, 0], [0.36, 1.16, -0.03], [0.2, 0.98, 0.06]); }
      else if (pose === 1) { arm([-0.2, 1.4, 0], [-0.3, 1.14, 0.03], [-0.32, 0.92, 0.12]); arm([0.2, 1.4, 0], [0.27, 1.12, 0.1], [0.06, 1.18, 0.26]); limb([-0.32, 0, 0.18], [-0.32, 0.92, 0.12], 0.018, 0.022, 'shade'); }
      else if (pose === 2) { arm([-0.2, 1.4, 0], [-0.27, 1.12, 0.1], [-0.07, 1.14, 0.29]); arm([0.2, 1.4, 0], [0.27, 1.12, 0.1], [0.07, 1.14, 0.29]); for (const s of [-1, 1]) box(0.15, 0.02, 0.2, [s * 0.07, 1.2, 0.32], [0.4, 0, s * 0.22], 'shade'); }
      else if (pose === 3) { arm([-0.2, 1.4, 0], [-0.36, 1.16, -0.03], [-0.2, 0.98, 0.06]); arm([0.2, 1.4, 0], [0.29, 1.14, 0.02], [0.28, 0.9, 0.1]); put(new THREE.CylinderGeometry(0.1, 0.115, 0.15, few + 2).translate(0, 1.78, 0), 'shade'); put(new THREE.CylinderGeometry(0.19, 0.19, 0.02, n).translate(0, 1.71, 0), 'shade'); }
      else { arm([-0.2, 1.4, 0], [-0.29, 1.14, 0.06], [-0.2, 1.0, 0.28]); arm([0.2, 1.4, 0], [0.32, 1.16, 0.04], [0.22, 1.12, 0.24]); put(new THREE.CylinderGeometry(0.035, 0.035, 0.3, few).rotateZ(0.5).translate(-0.18, 1.04, 0.3), 'shade'); }
      break;
    }
    default: beast(kind);
  }
  return out;

  function beast(b: Beast) {
    const S: Record<Beast, { y: number; r: number; len: number; leg: number }> = {
      lion: { y: 0.78, r: 0.24, len: 1.9, leg: 0.085 }, bull: { y: 0.95, r: 0.36, len: 1.7, leg: 0.1 }, horse: { y: 1.25, r: 0.31, len: 1.75, leg: 0.075 },
      elephant: { y: 1.55, r: 0.68, len: 1.35, leg: 0.2 }, bear: { y: 0.8, r: 0.37, len: 1.55, leg: 0.14 }, dog: { y: 0.5, r: 0.16, len: 1.8, leg: 0.045 },
    };
    const { y, r, len, leg } = S[b], hz = r * len;
    ball([0, y, 0], r, [0.82, 0.95, len], 'main', n);
    ball([0, y + r * 0.1, hz * 0.55], r * 0.82, [0.95, 1.1, 1]); ball([0, y, -hz * 0.58], r * 0.82, [0.95, 1, 1]);
    const step = b === 'lion' || b === 'dog' || b === 'bull' ? 1 : 0.4;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const x = sx * r * 0.5, z = sz * hz * 0.62, f = z + sx * sz * step * r * 0.4;
      limb([x, y - r * 0.2, z], [x, y * 0.45, (z + f) / 2 + (sz < 0 ? -0.05 : 0.03) * y], leg * 1.5, leg); limb([x, y * 0.45, (z + f) / 2 + (sz < 0 ? -0.05 : 0.03) * y], [x, leg * 0.4, f], leg, leg * 0.85);
      box(leg * 2.1, leg * 0.8, leg * 2.6, [x, leg * 0.4, f + leg * 0.4], [0, 0, 0], b === 'bull' || b === 'horse' ? 'shade' : 'main');
    }
    const nz = hz * 0.85;
    if (b === 'horse') {
      limb([0, y + r * 0.35, nz], [0, y + 0.62, nz + 0.28], 0.18, 0.11); limb([0, y + 0.66, nz + 0.24], [0, y + 0.46, nz + 0.6], 0.115, 0.065);
      for (const s of [-1, 1]) put(new THREE.ConeGeometry(0.03, 0.1, 4).translate(s * 0.05, y + 0.8, nz + 0.22));
      for (let i = 0; i < 5; i++) box(0.045, 0.16, 0.12, [0, y + 0.3 + i * 0.1, nz - 0.03 + i * 0.05], [0.45, 0, 0], 'shade');
      limb([0, y + 0.1, -hz * 0.95], [0, y - 0.6, -hz * 1.25], 0.06, 0.09, 'shade');
    } else if (b === 'elephant') {
      ball([0, y + 0.28, nz + 0.2], 0.42, [0.85, 1.05, 0.9]);
      const T: P3[] = [[0, y + 0.18, nz + 0.52], [0, y - 0.35, nz + 0.72], [0, y - 0.85, nz + 0.7], [0, y - 1.02, nz + 0.95]];
      for (let i = 0; i < 3; i++) { limb(T[i], T[i + 1], 0.16 - i * 0.035, 0.125 - i * 0.03); ball(T[i + 1], 0.125 - i * 0.03); }
      for (const s of [-1, 1]) { ball([s * 0.46, y + 0.25, nz + 0.05], 0.42, [0.75, 1.1, 0.14], 'shade'); limb([s * 0.2, y - 0.02, nz + 0.52], [s * 0.26, y - 0.22, nz + 0.98], 0.05, 0.015); }
      limb([0, y + 0.1, -hz], [0, y - 0.7, -hz - 0.12], 0.04, 0.02);
    } else {
      const hy = y + r * (b === 'bull' ? 0.35 : b === 'bear' ? 0.5 : 1.15), hr = r * (b === 'bear' ? 0.62 : b === 'bull' ? 0.55 : 0.72), z = nz + r * (b === 'bull' ? 0.75 : 0.6);
      limb([0, y + r * 0.2, nz * 0.8], [0, hy, z], r * 0.75, hr * 0.8); ball([0, hy, z], hr, [0.9, 1, 1]);
      limb([0, hy - hr * 0.15, z + hr * 0.5], [0, hy - hr * 0.3, z + hr * 1.45], hr * 0.6, hr * 0.42); ball([0, hy - hr * 0.2, z + hr * 1.5], hr * 0.2, [1.2, 0.8, 0.8], 'shade');
      for (const s of [-1, 1]) {
        if (b === 'bull') { limb([s * hr * 0.6, hy + hr * 0.5, z], [s * hr * 1.5, hy + hr * 0.8, z + hr * 0.2], hr * 0.2, hr * 0.14, 'shade'); limb([s * hr * 1.5, hy + hr * 0.8, z + hr * 0.2], [s * hr * 1.6, hy + hr * 1.6, z + hr * 0.6], hr * 0.14, 0.01, 'shade'); }
        else if (b === 'dog') put(new THREE.ConeGeometry(hr * 0.3, hr * 0.8, 4).translate(s * hr * 0.5, hy + hr * 1.05, z - hr * 0.1), 'shade');
        else ball([s * hr * 0.7, hy + hr * 0.75, z - hr * 0.2], hr * 0.28, [1, 1, 0.6], 'shade');
      }
      if (b === 'lion') { for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; put(new THREE.ConeGeometry(hr * 0.42, hr * 1.2, 5).rotateZ(-a + Math.PI / 2 - Math.PI / 2).translate(Math.sin(a) * hr * 0.85, hy + Math.cos(a) * hr * 0.95, z - hr * 0.35), 'shade'); } ball([0, hy - hr * 0.6, z - hr * 0.7], hr * 1.15, [0.95, 1.2, 1], 'shade'); }
      const tl = b === 'bear' ? 0.12 : b === 'bull' ? 0.6 : r * 2.4;
      limb([0, y + r * 0.3, -hz * 0.95], [0, y + (b === 'dog' ? r * 1.4 : -tl * 0.7), -hz - tl * 0.45], leg * 0.5, leg * 0.35); if (b === 'lion' || b === 'bull') ball([0, y - tl * 0.72, -hz - tl * 0.46], leg * 0.8, [1, 1.6, 1], 'shade');
    }
  }
}
