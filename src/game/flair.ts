import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Look } from './character';

// Costume flair: things a skater earns by spraying pieces in a square mile, kept for that square
// (in the browser) and worn from the pause menu, one per slot, mixed and matched. Each is a handful
// of primitives added to the character's joints before they're merged, so wearing flair costs no
// extra draw calls.

export type FlairSlot = 'head' | 'face' | 'neck' | 'back' | 'arms' | 'feet';
export const FLAIR_SLOTS: FlairSlot[] = ['head', 'face', 'neck', 'back', 'arms', 'feet'];

/** what a flair item gets to build with: the character's joints and its part helpers */
export interface FlairKit {
  look: Look;
  head: THREE.Group; torso: THREE.Group; body: THREE.Group;
  armL: THREE.Group; armR: THREE.Group; foreL: THREE.Group; foreR: THREE.Group;
  shinL: THREE.Group; shinR: THREE.Group; footL: THREE.Group; footR: THREE.Group;
  /** a rigid part on a joint */
  P(j: THREE.Object3D, geo: THREE.BufferGeometry, color: number, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number, glow?: boolean): THREE.Mesh;
  /** a part that swings on a spring (capes, ribbons), positioned in the parent's space */
  swing(parent: THREE.Object3D, at: [number, number, number], o: { drag?: number; grav?: number; stiff?: number; damp?: number; maxX?: [number, number]; maxZ?: number; flutter?: number }): (geo: THREE.BufferGeometry, color: number, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number) => void;
  /** how high the hair reaches (hats sit on it) */
  top: number;
}

export interface FlairItem { id: string; name: string; slot: FlairSlot; build(k: FlairKit): void }

const rbox = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2));
const GOLD = 0xffc84a, INK = 0x1c1240, WHITE = 0xfffbf2, PINK = 0xff2e88, CYAN = 0x1ee3ff, LIME = 0x9dff3a;

/** the height the top of each hair style reaches */
export function hairTop(L: Look) {
  return ({ afro: 0.66, spikes: 0.55, mohawk: 0.6, buns: 0.52, topknot: 0.57, beanie: 0.56, cap: 0.46 } as Record<string, number>)[L.hairStyle] ?? 0.45;
}

/** a pair of lenses on a bridge, in front of the eyes */
function specs(k: FlairKit, lens: (sx: number) => [THREE.BufferGeometry, number, boolean?], frame = INK) {
  for (const sx of [-1, 1]) {
    const [g, c, glow] = lens(sx);
    k.P(k.head, g, c, sx * 0.068, 0.27, 0.16, Math.PI / 2, 0, 0, glow);
  }
  k.P(k.head, rbox(0.05, 0.015, 0.015, 0.006), frame, 0, 0.28, 0.165);
  for (const sx of [-1, 1]) k.P(k.head, rbox(0.012, 0.015, 0.16, 0.005), frame, sx * 0.152, 0.28, 0.08);
}

/** a heart outline as a flat shape, for the heart shades */
function heartGeo(s: number) {
  const sh = new THREE.Shape();
  sh.moveTo(0, -s);
  sh.bezierCurveTo(s * 1.4, -s * 0.1, s * 0.8, s * 1.1, 0, s * 0.45);
  sh.bezierCurveTo(-s * 0.8, s * 1.1, -s * 1.4, -s * 0.1, 0, -s);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}
function starGeo(r: number, depth = 0.012) {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    if (i) sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

export const FLAIR: FlairItem[] = [
  // ---- head --------------------------------------------------------------------
  { id: 'crown', name: 'GOLD CROWN', slot: 'head', build: (k) => {
    k.P(k.head, new THREE.CylinderGeometry(0.15, 0.14, 0.08, 10, 1, true), GOLD, 0, k.top + 0.02, 0);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; k.P(k.head, new THREE.ConeGeometry(0.035, 0.09, 4), GOLD, Math.sin(a) * 0.14, k.top + 0.1, Math.cos(a) * 0.14); }
    k.P(k.head, new THREE.OctahedronGeometry(0.03), PINK, 0, k.top + 0.03, 0.15, 0, 0, 0, true);
  } },
  { id: 'halo', name: 'HALO', slot: 'head', build: (k) => {
    k.P(k.head, new THREE.TorusGeometry(0.15, 0.018, 5, 20), 0xfff3a0, 0, k.top + 0.13, -0.02, Math.PI / 2, 0, 0, true);
  } },
  { id: 'partyhat', name: 'PARTY HAT', slot: 'head', build: (k) => {
    k.P(k.head, new THREE.ConeGeometry(0.09, 0.26, 10), PINK, 0.03, k.top + 0.1, 0.02, 0, 0, -0.15);
    k.P(k.head, new THREE.SphereGeometry(0.035, 6, 4), CYAN, 0.05, k.top + 0.24, 0.02);
    k.P(k.head, new THREE.TorusGeometry(0.075, 0.012, 4, 10), GOLD, 0.025, k.top + 0.04, 0.02, Math.PI / 2, 0, -0.15);
  } },
  { id: 'buckethat', name: 'BUCKET HAT', slot: 'head', build: (k) => {
    const c = k.look.jacketAlt;
    k.P(k.head, new THREE.CylinderGeometry(0.15, 0.18, 0.13, 12), c, 0, Math.max(0.42, k.top - 0.04), 0);
    k.P(k.head, new THREE.CylinderGeometry(0.25, 0.25, 0.015, 14), c, 0, Math.max(0.36, k.top - 0.1), 0, -0.12);
  } },
  { id: 'propeller', name: 'PROPELLER CAP', slot: 'head', build: (k) => {
    k.P(k.head, new THREE.SphereGeometry(0.17, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0xe8453c, 0, Math.max(0.33, k.top - 0.12), 0);
    k.P(k.head, new THREE.CylinderGeometry(0.012, 0.012, 0.08, 5), INK, 0, Math.max(0.33, k.top - 0.12) + 0.2, 0);
    for (const s of [-1, 1]) k.P(k.head, rbox(0.17, 0.012, 0.04, 0.006), s > 0 ? GOLD : CYAN, s * 0.085, Math.max(0.33, k.top - 0.12) + 0.24, 0, 0, 0, s * 0.15);
  } },
  { id: 'catears', name: 'CAT EARS', slot: 'head', build: (k) => {
    for (const sx of [-1, 1]) {
      k.P(k.head, new THREE.ConeGeometry(0.06, 0.12, 4), INK, sx * 0.11, k.top + 0.02, 0, 0, Math.PI / 4, -sx * 0.25);
      k.P(k.head, new THREE.ConeGeometry(0.035, 0.08, 4), PINK, sx * 0.11, k.top + 0.01, 0.02, 0, Math.PI / 4, -sx * 0.25);
    }
  } },
  { id: 'conehat', name: 'TRAFFIC CONE', slot: 'head', build: (k) => {
    k.P(k.head, new THREE.ConeGeometry(0.12, 0.3, 10), 0xff7a1a, 0, k.top + 0.12, 0);
    k.P(k.head, new THREE.CylinderGeometry(0.075, 0.09, 0.05, 10), WHITE, 0, k.top + 0.1, 0);
    k.P(k.head, rbox(0.26, 0.02, 0.26, 0.01), 0xff7a1a, 0, k.top - 0.02, 0);
  } },
  { id: 'beret', name: 'BERET', slot: 'head', build: (k) => {
    k.P(k.head, new THREE.CylinderGeometry(0.2, 0.17, 0.06, 14), 0x2a2a3a, 0.03, Math.max(0.42, k.top - 0.02), 0, 0, 0, -0.2);
    k.P(k.head, new THREE.CylinderGeometry(0.01, 0.01, 0.04, 4), 0x2a2a3a, 0.04, Math.max(0.42, k.top - 0.02) + 0.05, 0);
  } },
  // ---- face --------------------------------------------------------------------
  { id: 'shades', name: 'ROUND SHADES', slot: 'face', build: (k) => specs(k, () => [new THREE.CylinderGeometry(0.05, 0.05, 0.012, 12), INK]) },
  { id: 'starshades', name: 'STAR SHADES', slot: 'face', build: (k) => specs(k, (sx) => [starGeo(0.065), sx > 0 ? GOLD : PINK], PINK) },
  { id: 'heartshades', name: 'HEART SHADES', slot: 'face', build: (k) => specs(k, () => [heartGeo(0.055), PINK], PINK) },
  { id: 'respirator', name: 'RESPIRATOR', slot: 'face', build: (k) => {
    k.P(k.head, new THREE.SphereGeometry(0.09, 8, 5).scale(1.3, 0.8, 0.7), 0x3a3a48, 0, 0.18, 0.15);
    for (const sx of [-1, 1]) {
      k.P(k.head, new THREE.CylinderGeometry(0.045, 0.045, 0.05, 10), 0xe8c82a, sx * 0.09, 0.16, 0.18, Math.PI / 2, sx * 0.5);
      k.P(k.head, new THREE.CylinderGeometry(0.03, 0.03, 0.052, 8), INK, sx * 0.1, 0.16, 0.19, Math.PI / 2, sx * 0.5);
    }
    k.P(k.head, new THREE.TorusGeometry(0.16, 0.012, 4, 14), INK, 0, 0.2, 0, Math.PI / 2 + 0.1);
  } },
  { id: 'bandana', name: 'BANDANA MASK', slot: 'face', build: (k) => {
    // over the nose and mouth, knotted behind, a point hanging under the chin
    k.P(k.head, rbox(0.32, 0.13, 0.31, 0.05), 0xd8323c, 0, 0.165, 0.0);
    k.P(k.head, new THREE.ConeGeometry(0.1, 0.12, 3).scale(1.4, 1, 0.35), 0xd8323c, 0, 0.06, 0.13, Math.PI, 0, 0);
    k.P(k.head, new THREE.SphereGeometry(0.03, 6, 4), 0xb02028, 0, 0.18, -0.16);
    for (let i = 0; i < 5; i++) k.P(k.head, new THREE.SphereGeometry(0.011, 4, 3), WHITE, -0.1 + i * 0.05, 0.165 + (i % 2) * 0.03 - 0.015, 0.158);
  } },
  // ---- neck --------------------------------------------------------------------
  { id: 'canchain', name: 'SPRAY-CAN CHAIN', slot: 'neck', build: (k) => {
    k.P(k.torso, new THREE.TorusGeometry(0.13, 0.014, 4, 16), GOLD, 0, 0.47, 0.06, Math.PI / 2 - 0.6);
    k.P(k.torso, new THREE.CylinderGeometry(0.028, 0.028, 0.08, 8), GOLD, 0, 0.36, 0.165, -0.2);
    k.P(k.torso, new THREE.CylinderGeometry(0.012, 0.018, 0.02, 6), PINK, 0, 0.41, 0.175, -0.2);
  } },
  { id: 'lei', name: 'FLOWER LEI', slot: 'neck', build: (k) => {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, c = [PINK, 0xffd400, WHITE, 0xff7a1a][i % 4];
      k.P(k.torso, new THREE.IcosahedronGeometry(0.045, 0), c, Math.cos(a) * 0.22, 0.55 - Math.max(0, Math.sin(a)) * 0.09, Math.sin(a) * 0.19);
    }
  } },
  { id: 'bowtie', name: 'BOW TIE', slot: 'neck', build: (k) => {
    for (const sx of [-1, 1]) k.P(k.torso, new THREE.ConeGeometry(0.045, 0.08, 4), PINK, sx * 0.045, 0.53, 0.14, 0, 0, sx * Math.PI / 2);
    k.P(k.torso, new THREE.SphereGeometry(0.022, 6, 4), PINK, 0, 0.53, 0.145);
  } },
  { id: 'medal', name: 'GOLD MEDAL', slot: 'neck', build: (k) => {
    for (const sx of [-1, 1]) k.P(k.torso, rbox(0.03, 0.2, 0.01, 0.005), CYAN, sx * 0.04, 0.46, 0.15, -0.2, 0, sx * 0.25);
    k.P(k.torso, new THREE.CylinderGeometry(0.05, 0.05, 0.015, 12), GOLD, 0, 0.35, 0.17, Math.PI / 2 - 0.2);
    k.P(k.torso, starGeo(0.025, 0.004), 0xffe9a0, 0, 0.35, 0.18, Math.PI / 2 - 0.2 - Math.PI / 2);
  } },
  { id: 'spikecollar', name: 'SPIKED COLLAR', slot: 'neck', build: (k) => {
    k.P(k.torso, new THREE.TorusGeometry(0.135, 0.03, 4, 14), INK, 0, 0.58, -0.01, Math.PI / 2 + 0.2);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.P(k.torso, new THREE.ConeGeometry(0.018, 0.05, 4), 0xd8e0f0, Math.cos(a) * 0.16, 0.58 + Math.sin(a) * 0.03, Math.sin(a) * 0.15, Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4); }
  } },
  // ---- back --------------------------------------------------------------------
  { id: 'cape', name: 'HERO CAPE', slot: 'back', build: (k) => {
    k.P(k.torso, new THREE.TorusGeometry(0.14, 0.02, 4, 12), GOLD, 0, 0.56, -0.02, Math.PI / 2 + 0.2);
    const c = k.swing(k.torso, [0, 0.55, -0.15], { drag: 1.4, grav: 0.8, stiff: 7, maxX: [-0.1, 1.4], maxZ: 0.5, flutter: 1.6 });
    c(rbox(0.46, 0.7, 0.025, 0.01), k.look.jacketAlt === 0xffffff ? PINK : k.look.jacketAlt, 0, 0.22, -0.18);
  } },
  { id: 'wings', name: 'ANGEL WINGS', slot: 'back', build: (k) => {
    for (const sx of [-1, 1]) {
      const w = k.swing(k.torso, [sx * 0.08, 0.42, -0.2], { drag: 0.3, grav: 0, stiff: 14, maxX: [-0.2, 0.3], maxZ: 0.2, flutter: 1.5 });
      for (let i = 0; i < 3; i++) w(new THREE.SphereGeometry(0.11 - i * 0.02, 7, 5).scale(1.6, 0.6, 0.25), WHITE, sx * (0.2 + i * 0.12), 0.48 + i * 0.03 - i * i * 0.02, -0.25 - i * 0.03, 0, sx * 0.3, sx * (0.3 + i * 0.15));
    }
  } },
  { id: 'batwings', name: 'BAT WINGS', slot: 'back', build: (k) => {
    for (const sx of [-1, 1]) {
      const w = k.swing(k.torso, [sx * 0.08, 0.45, -0.2], { drag: 0.3, grav: 0, stiff: 14, maxX: [-0.2, 0.3], maxZ: 0.2, flutter: 1.8 });
      w(new THREE.ConeGeometry(0.2, 0.42, 3).scale(1, 1, 0.12), 0x4a2a6a, sx * 0.28, 0.5, -0.24, 0, 0, sx * 1.9);
      w(new THREE.ConeGeometry(0.12, 0.3, 3).scale(1, 1, 0.12), 0x6a3a8a, sx * 0.24, 0.36, -0.25, 0, 0, sx * 2.4);
    }
  } },
  { id: 'canpack', name: 'CAN BACKPACK', slot: 'back', build: (k) => {
    k.P(k.torso, rbox(0.3, 0.32, 0.14, 0.04), 0x2a6a4a, 0, 0.3, -0.25);
    for (let i = 0; i < 4; i++) {
      const x = -0.1 + i * 0.066, c = [PINK, CYAN, 0xffd400, LIME][i];
      k.P(k.torso, new THREE.CylinderGeometry(0.028, 0.028, 0.14, 8), c, x, 0.5, -0.25);
      k.P(k.torso, new THREE.CylinderGeometry(0.01, 0.015, 0.025, 6), WHITE, x, 0.585, -0.25);
    }
    for (const sx of [-1, 1]) k.P(k.torso, rbox(0.04, 0.4, 0.02, 0.01), INK, sx * 0.11, 0.34, 0.15, -0.15);
  } },
  { id: 'jetpack', name: 'JETPACK', slot: 'back', build: (k) => {
    for (const sx of [-1, 1]) {
      k.P(k.torso, new THREE.CylinderGeometry(0.07, 0.07, 0.34, 10), 0xc8d0e0, sx * 0.09, 0.34, -0.26);
      k.P(k.torso, new THREE.SphereGeometry(0.07, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0xe8453c, sx * 0.09, 0.51, -0.26);
      k.P(k.torso, new THREE.ConeGeometry(0.06, 0.12, 8), 0xff9a2e, sx * 0.09, 0.1, -0.26, Math.PI, 0, 0, true);
    }
  } },
  { id: 'deckback', name: 'DECK ON THE BACK', slot: 'back', build: (k) => {
    k.P(k.torso, rbox(0.2, 0.72, 0.03, 0.06), 0xffd400, 0, 0.32, -0.24, 0.1, 0, 0.35);
    k.P(k.torso, rbox(0.16, 0.18, 0.01, 0.03), PINK, 0.01, 0.34, -0.26, 0.1, 0, 0.35);
    for (const t of [-1, 1]) for (const sx of [-1, 1]) k.P(k.torso, new THREE.CylinderGeometry(0.025, 0.025, 0.03, 8), WHITE, sx * 0.07 + t * 0.1, 0.32 + t * 0.25, -0.28, Math.PI / 2, 0, 0.35);
  } },
  // ---- arms --------------------------------------------------------------------
  { id: 'sweatbands', name: 'SWEATBANDS', slot: 'arms', build: (k) => {
    for (const f of [k.foreL, k.foreR]) k.P(f, new THREE.CylinderGeometry(0.068, 0.068, 0.07, 10), PINK, 0, -0.15, 0);
  } },
  { id: 'spikebands', name: 'SPIKED CUFFS', slot: 'arms', build: (k) => {
    for (const f of [k.foreL, k.foreR]) {
      k.P(f, new THREE.CylinderGeometry(0.07, 0.07, 0.08, 10), INK, 0, -0.15, 0);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.P(f, new THREE.ConeGeometry(0.015, 0.04, 4), 0xd8e0f0, Math.cos(a) * 0.08, -0.15, Math.sin(a) * 0.08, Math.sin(a) * Math.PI / 2, 0, -Math.cos(a) * Math.PI / 2); }
    }
  } },
  { id: 'glowsticks', name: 'GLOW BANGLES', slot: 'arms', build: (k) => {
    for (const f of [k.foreL, k.foreR]) for (let i = 0; i < 3; i++) k.P(f, new THREE.TorusGeometry(0.062, 0.01, 4, 12), [CYAN, LIME, PINK][i], 0, -0.1 - i * 0.04, 0, Math.PI / 2, 0, 0, true);
  } },
  { id: 'foamfinger', name: 'FOAM FINGER', slot: 'arms', build: (k) => {
    k.P(k.foreR, rbox(0.17, 0.2, 0.08, 0.04), 0x2f7fd8, 0, -0.34, 0.02);
    k.P(k.foreR, rbox(0.06, 0.2, 0.06, 0.03), 0x2f7fd8, 0.02, -0.5, 0.02);
    k.P(k.foreR, rbox(0.1, 0.04, 0.01, 0.005), WHITE, 0, -0.32, 0.065);
  } },
  // ---- feet --------------------------------------------------------------------
  { id: 'flames', name: 'FLAME DECALS', slot: 'feet', build: (k) => {
    for (const ft of [k.footL, k.footR]) for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      k.P(ft, new THREE.ConeGeometry(0.03, 0.12 - i * 0.02, 3).scale(0.3, 1, 1), i % 2 ? 0xffd400 : 0xff5a1a, sx * 0.088, -0.05, 0.1 - i * 0.07, -1.2, 0, 0);
    }
  } },
  { id: 'anklewings', name: 'ANKLE WINGS', slot: 'feet', build: (k) => {
    for (const ft of [k.footL, k.footR]) for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      k.P(ft, rbox(0.012, 0.035, 0.13 - i * 0.03, 0.006), WHITE, sx * 0.1, 0.06 + i * 0.035, -0.06 - i * 0.01, -0.5 - i * 0.2);
    }
  } },
  { id: 'legwarmers', name: 'LEG WARMERS', slot: 'feet', build: (k) => {
    for (const s of [k.shinL, k.shinR]) for (let i = 0; i < 4; i++) k.P(s, new THREE.CylinderGeometry(0.115 + i * 0.004, 0.12 + i * 0.004, 0.05, 10), i % 2 ? PINK : CYAN, 0, -0.08 - i * 0.05, 0);
  } },
];

export const FLAIR_BY_ID = new Map(FLAIR.map((f) => [f.id, f]));

/** wear the given items (one per slot: a later one in the same slot wins) */
export function wearFlair(k: FlairKit, ids: string[]) {
  const by = new Map<FlairSlot, FlairItem>();
  for (const id of ids) { const f = FLAIR_BY_ID.get(id); if (f) by.set(f.slot, f); }
  for (const f of by.values()) f.build(k);
}

// ---- what's earned, per square mile ------------------------------------------------------

export interface FlairState { have: string[]; wear: string[] }

const keyFor = (seed: number) => `celplanet.flair.${(seed >>> 0).toString(16)}`;

export function loadFlair(seed: number): FlairState {
  try {
    const s = JSON.parse(localStorage.getItem(keyFor(seed)) ?? 'null');
    if (s && Array.isArray(s.have)) return { have: s.have.filter((id: string) => FLAIR_BY_ID.has(id)), wear: (s.wear ?? []).filter((id: string) => FLAIR_BY_ID.has(id) && s.have.includes(id)) };
  } catch { /* fresh */ }
  return { have: [], wear: [] };
}
export function saveFlair(seed: number, s: FlairState) {
  try { localStorage.setItem(keyFor(seed), JSON.stringify(s)); } catch { /* private mode */ }
}

/**
 * The order a square hands its flair out in: a shuffle seeded by the square, so each square mile
 * has its own run (and the same one for everyone).
 */
export function flairOrder(seed: number): FlairItem[] {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  const r = () => { h = (h + 0x6d2b79f5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const a = FLAIR.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** the next item this square gives (null when it's all been earned) */
export function nextFlair(seed: number, s: FlairState): FlairItem | null {
  return flairOrder(seed).find((f) => !s.have.includes(f.id)) ?? null;
}
