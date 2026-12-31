import * as THREE from 'three';
import { bake, box, sphere } from './meshes';
import { COAL } from '../render/style';

// What people have in their hands while they're at something (acts.ts says what, the crowd holds it):
// a fork, a book, a pan, a ball. All a size up from life, so they read across a room. The hand's at the
// origin, up is up and +z is away from whoever's holding it; white parts take the instance's colour.

export const HELD = ['fork', 'forkful', 'book', 'paper', 'tome', 'pen', 'board', 'tub', 'glass', 'plate', 'ticket', 'shoes', 'prize', 'cloth', 'pan', 'patty', 'cleaver', 'ladle', 'shaker', 'bottle', 'ball', 'cans', 'driver', 'carton', 'tape', 'crate', 'fruit', 'gift', 'flag', 'bun', 'mobile', 'snap'] as const;
export type Held = (typeof HELD)[number];
/**
 * how it's held: 'up' stands in the hand; 'out' points away in front (tipped by the pose's tilt);
 * 'mouth' points where they're looking till it's near the mouth, and then at that; 'two' is between
 * both hands; 'body' is in front of them, as high as their hands are
 */
export const GRIP: Record<Held, 'up' | 'out' | 'mouth' | 'two' | 'body'> = {
  fork: 'mouth', forkful: 'mouth', book: 'body', paper: 'body', tome: 'up', pen: 'up', board: 'up', tub: 'up', glass: 'up', plate: 'up', ticket: 'up', shoes: 'up', prize: 'up', cloth: 'up', pan: 'out', patty: 'out', cleaver: 'out',
  ladle: 'up', shaker: 'two', bottle: 'out', ball: 'up', cans: 'up', driver: 'out', carton: 'body', tape: 'out', crate: 'body', fruit: 'up', gift: 'up', flag: 'up', bun: 'up', mobile: 'up', snap: 'two',
};
/** tipped back so whoever's reading it can */
export const TIP: Partial<Record<Held, number>> = { book: 0.75, paper: 0.3, board: 0.8, mobile: 0.6, pen: -0.5, tome: 0.3 };
const PLAIN = [0xffffff], CLOTH = [0x2f5fb0, 0xd8323c, 0x1f8a62, 0xffc21a, 0x8a4ac8, 0xff7a1a];
export const TINT: Partial<Record<Held, number[]>> = {
  book: CLOTH, tome: CLOTH, glass: [0xff5a7a, 0xffb02a, 0x4ad8e8, 0x7ae05a, 0xc85aff], prize: [0xff8ac0, 0x7fc8ff, 0xffd24a, 0xa8794a], cloth: [0xfff4d0, 0x8fe0ff, 0xff9ac8], ball: [0x2f5fd0, 0xd8285a, 0x18a878, 0xff7a1a, 0x7a3ad0],
  carton: [0xd8a060, 0xc89050, 0xe0b070], crate: [0xa8683a, 0xc88a4a], fruit: [0xe8322c, 0xff8a1a, 0x7ac83a, 0xffd22a], gift: [0xff3b6e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xa75cff], flag: [0xff2e88, 0xffd400, 0x1ea8ff], mobile: [0x302a5c, 0xf6f6f2, 0xff8ac0], bottle: [0x2f9a5a, 0x3a7ad0, 0xb0582a],
};
export const tints = (k: Held) => TINT[k] ?? PLAIN;

const STEEL = 0xd4d8ea, WHITE = 0xfaf8ff, GOLD = 0xffc83a, WOOD = 0xa8623a;
export function heldParts(): Record<Held, THREE.BufferGeometry> {
  const f = (g: THREE.BufferGeometry, c: number) => ({ g, c, paint: false }), t = (g: THREE.BufferGeometry) => ({ g, c: 0xffffff });
  const cyl = (a: number, b: number, h: number, x: number, y: number, z: number, n = 9) => new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z);
  const fork = () => [f(box(0.018, 0.012, 0.17, 0, 0, 0.09), STEEL), f(box(0.052, 0.012, 0.03, 0, 0, 0.18), STEEL), ...[-0.02, 0, 0.02].map((x) => f(box(0.01, 0.012, 0.06, x, 0, 0.215), STEEL))];
  const leaf = (g: number, w: number, h: number, c: number, a: number, cover: boolean) => [...(cover ? [t(box(w, h, 0.014, (g * w) / 2, 0, 0.012).rotateY(-g * a))] : []), f(box(w * 0.94, h * 0.92, 0.012, (g * w) / 2, 0, 0).rotateY(-g * a), c), ...[0.28, 0.12, -0.04, -0.2].map((y) => f(box(w * 0.68, h * 0.04, 0.004, (g * w) / 2, y * h, -0.009).rotateY(-g * a), 0x9a94b8))];
  const puffs = (n: number, r: number, y: number, c: number, s: number) => Array.from({ length: n }, (_, i) => f(sphere(s, Math.cos(i * 2.4) * r * Math.sqrt((i + 0.5) / n), y + (i % 3) * 0.012, Math.sin(i * 2.4) * r * Math.sqrt((i + 0.5) / n) + 0.03, 1, 1, 1, 5), c));
  return {
    fork: bake(fork()), forkful: bake([...fork(), f(sphere(0.034, 0, 0.012, 0.22, 1, 0.8, 1.1, 6), 0xffa02a)]),
    book: bake([...leaf(1, 0.17, 0.23, 0xfff6e0, 0.3, true), ...leaf(-1, 0.17, 0.23, 0xfff6e0, 0.3, true)]),
    paper: bake([...leaf(1, 0.27, 0.38, 0xf2eee6, 0.35, false), ...leaf(-1, 0.27, 0.38, 0xf2eee6, 0.35, false), f(box(0.16, 0.1, 0.004, 0.14, 0.02, -0.055).rotateY(-0.1), 0x6a6488)]),
    tome: bake([t(box(0.17, 0.23, 0.05, 0, 0.05, 0.05)), f(box(0.155, 0.234, 0.034, 0.012, 0.05, 0.05), 0xfff6e0), f(box(0.09, 0.03, 0.054, 0, 0.1, 0.05), GOLD)]),
    pen: bake([f(cyl(0.011, 0.011, 0.15, 0, 0.03, 0.03, 6), 0x2f5fd0), f(new THREE.ConeGeometry(0.011, 0.03, 6).rotateX(Math.PI).translate(0, -0.06, 0.03), COAL)]),
    board: bake([f(box(0.22, 0.3, 0.014, 0, 0.06, 0.05), WOOD), f(box(0.19, 0.25, 0.006, 0, 0.05, 0.04), WHITE), f(box(0.08, 0.03, 0.02, 0, 0.2, 0.04), STEEL), ...[0.12, 0.07, 0.02, -0.03].map((y) => f(box(0.13, 0.012, 0.004, 0, y, 0.035), 0x8a84b0))]),
    tub: bake([f(cyl(0.085, 0.06, 0.16, 0, 0.05, 0.03, 10), 0xe8283c), ...[0, 1, 2, 3, 4].map((i) => f(box(0.03, 0.155, 0.012, 0, 0.05, 0.074).rotateX(-0.15).translate(0, 0.0, 0).rotateY((i / 5) * Math.PI * 2).translate(0, 0, 0.03), WHITE)), ...puffs(9, 0.08, 0.145, 0xffe48a, 0.032)]),
    glass: bake([t(cyl(0.042, 0.034, 0.11, 0, 0.035, 0.04, 9)), f(cyl(0.046, 0.044, 0.025, 0, 0.1, 0.04, 9), 0xe8f6ff), f(cyl(0.007, 0.007, 0.16, 0.02, 0.12, 0.04, 5).rotateZ(-0.12), 0xff3a6a), f(sphere(0.024, -0.03, 0.12, 0.05, 1, 1, 1, 6), 0xffe03a)]),
    plate: bake([f(cyl(0.16, 0.1, 0.03, 0, 0.03, 0.12, 14), WHITE), f(sphere(0.075, 0.03, 0.055, 0.12, 1, 0.6, 1, 8), 0xffa02a), f(sphere(0.05, -0.06, 0.055, 0.14, 1, 0.7, 1, 7), 0x5ac04a), f(sphere(0.045, -0.01, 0.055, 0.05, 1, 0.7, 1, 7), 0xe8322c)]),
    ticket: bake([f(box(0.13, 0.075, 0.008, 0, 0.03, 0.05), 0xffe06a), f(box(0.012, 0.075, 0.01, 0.035, 0.03, 0.05), 0xe8283c)]),
    shoes: bake([-0.055, 0.055].flatMap((x) => [f(box(0.085, 0.075, 0.2, x, 0.0, 0.08), x < 0 ? 0xe8283c : 0x2f5fd0), f(box(0.09, 0.025, 0.21, x, -0.045, 0.08), WHITE), f(box(0.05, 0.012, 0.09, x, 0.04, 0.12), WHITE)])),
    prize: bake([t(sphere(0.085, 0, -0.01, 0.06, 1, 1.1, 0.9, 8)), t(sphere(0.07, 0, 0.12, 0.06, 1, 1, 1, 8)), ...[-1, 1].flatMap((g) => [t(sphere(0.028, g * 0.055, 0.18, 0.06, 1, 1, 0.7, 6)), t(sphere(0.032, g * 0.09, 0.02, 0.06, 1, 1, 1, 6)), t(sphere(0.036, g * 0.05, -0.09, 0.08, 1, 1, 1.2, 6)), f(sphere(0.011, g * 0.025, 0.135, 0.125, 1, 1, 1, 5), COAL)]), f(sphere(0.026, 0, 0.105, 0.12, 1.1, 0.8, 1, 6), 0xfff0d8)]),
    cloth: bake([t(box(0.17, 0.025, 0.13, 0, -0.04, 0.03)), t(box(0.1, 0.05, 0.09, 0.01, -0.02, 0.02))]),
    pan: bake([f(box(0.026, 0.022, 0.2, 0, 0, 0.1), COAL), f(cyl(0.15, 0.12, 0.045, 0, 0.0, 0.33, 14), 0x4a4668), f(cyl(0.135, 0.135, 0.006, 0, 0.022, 0.33, 14), 0x2a2644)]),
    patty: bake([f(cyl(0.085, 0.085, 0.026, 0, 0, 0, 10), 0xffe9a0), f(sphere(0.036, 0.01, 0.012, 0, 1, 0.55, 1, 7), 0xffa81a)]),
    cleaver: bake([f(box(0.028, 0.034, 0.11, 0, 0, 0.03), WOOD), f(box(0.014, 0.11, 0.2, 0, -0.03, 0.18), STEEL), f(box(0.016, 0.02, 0.2, 0, -0.08, 0.18), WHITE)]),
    ladle: bake([f(cyl(0.012, 0.012, 0.36, 0, -0.1, 0.04, 6), STEEL), f(sphere(0.055, 0, -0.29, 0.07, 1, 0.7, 1, 8), STEEL)]),
    shaker: bake([f(cyl(0.075, 0.055, 0.22, 0, 0.03, 0.02, 10), STEEL), f(cyl(0.04, 0.075, 0.07, 0, 0.175, 0.02, 10), 0xff4a8a), f(cyl(0.034, 0.04, 0.06, 0, 0.24, 0.02, 8), STEEL)]),
    bottle: bake([{ g: cyl(0.045, 0.045, 0.17, 0, -0.01, 0.03, 9), c: 0xffffff }, { g: cyl(0.017, 0.04, 0.06, 0, 0.105, 0.03, 9), c: 0xffffff }, { g: cyl(0.017, 0.017, 0.07, 0, 0.165, 0.03, 7), c: 0xffffff }, f(cyl(0.047, 0.047, 0.07, 0, -0.01, 0.03, 9), 0xfff0c0)]),
    ball: bake([t(sphere(0.115, 0, 0.02, 0.04, 1, 1, 1, 12)), ...[[-0.022, 0.03], [0.022, 0.03], [0, -0.012]].map(([x, z]) => f(sphere(0.014, x, 0.127, 0.04 + z, 1, 0.5, 1, 5), COAL))]),
    cans: bake([f(new THREE.TorusGeometry(0.1, 0.014, 5, 12, Math.PI).translate(0, 0.02, 0), COAL), ...[-1, 1].map((g) => f(cyl(0.045, 0.045, 0.04, 0, 0, 0, 10).rotateZ(Math.PI / 2).translate(g * 0.1, 0.01, 0), g > 0 ? 0xff2e88 : 0x1ee3ff))]),
    driver: bake([f(new THREE.CylinderGeometry(0.02, 0.022, 0.1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.02), 0xff7a1a), f(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6).rotateX(Math.PI / 2).translate(0, 0, 0.14), STEEL)]),
    carton: bake([t(box(0.42, 0.3, 0.32, 0, 0.05, 0)), f(box(0.07, 0.306, 0.326, 0, 0.05, 0), 0xf2dca8), f(box(0.12, 0.08, 0.006, 0.13, 0.08, 0.162), WHITE), f(box(0.12, 0.08, 0.006, 0.13, 0.08, -0.162), WHITE)]),
    tape: bake([f(box(0.04, 0.09, 0.05, 0, -0.02, 0.01), 0xff7a1a), f(new THREE.TorusGeometry(0.055, 0.024, 6, 12).rotateY(Math.PI / 2).translate(0, 0.05, 0.08), 0xf2dca8), f(box(0.055, 0.02, 0.12, 0, 0.01, 0.1), 0xff7a1a)]),
    crate: bake([t(box(0.46, 0.05, 0.03, 0, 0.1, 0.15)), t(box(0.46, 0.05, 0.03, 0, 0.1, -0.15)), t(box(0.46, 0.05, 0.03, 0, 0.02, 0.15)), t(box(0.46, 0.05, 0.03, 0, 0.02, -0.15)), t(box(0.03, 0.15, 0.3, 0.22, 0.05, 0)), t(box(0.03, 0.15, 0.3, -0.22, 0.05, 0)), t(box(0.44, 0.02, 0.3, 0, -0.015, 0)), ...Array.from({ length: 10 }, (_, i) => f(sphere(0.052, -0.16 + (i % 5) * 0.08, 0.1 + (i % 2) * 0.015, i < 5 ? -0.06 : 0.06, 1, 1, 1, 6), [0xe8322c, 0xff8a1a, 0x7ac83a][i % 3]))]),
    fruit: bake([t(sphere(0.066, 0, 0.05, 0.045, 1, 0.95, 1, 9)), f(cyl(0.007, 0.007, 0.04, 0, 0.125, 0.045, 5), 0x7a4a2a), f(sphere(0.026, 0.025, 0.13, 0.045, 1.2, 0.35, 0.7, 5), 0x4ab04a)]),
    gift: bake([t(box(0.17, 0.14, 0.14, 0, 0.07, 0.07)), f(box(0.03, 0.144, 0.144, 0, 0.07, 0.07), WHITE), f(sphere(0.026, -0.025, 0.155, 0.07, 1.3, 0.8, 0.8, 6), WHITE), f(sphere(0.026, 0.025, 0.155, 0.07, 1.3, 0.8, 0.8, 6), WHITE)]),
    flag: bake([f(cyl(0.01, 0.01, 0.56, 0, 0.2, 0.02, 6), WHITE), t(new THREE.ConeGeometry(0.1, 0.26, 3).scale(1, 1, 0.12).rotateZ(-Math.PI / 2).translate(0.13, 0.39, 0.02))]),
    bun: bake([f(sphere(0.07, 0, 0.055, 0.05, 1, 0.65, 1, 9), 0xe8a04a), f(cyl(0.074, 0.074, 0.018, 0, 0.045, 0.05, 10), 0x5ac04a), f(cyl(0.068, 0.068, 0.025, 0, 0.026, 0.05, 10), 0x7a3a24), f(cyl(0.066, 0.06, 0.028, 0, 0.0, 0.05, 10), 0xe8a04a)]),
    mobile: bake([t(box(0.085, 0.16, 0.016, 0, 0.04, 0.04)), f(box(0.072, 0.135, 0.004, 0, 0.04, 0.031), 0x7fe8ff)]),
    snap: bake([f(box(0.2, 0.11, 0.016, 0, 0.05, 0.05), COAL), f(box(0.175, 0.09, 0.004, 0, 0.05, 0.041), 0x7fe8ff), f(cyl(0.016, 0.016, 0.01, 0, 0, 0, 7).rotateX(Math.PI / 2).translate(0.06, 0.075, 0.06), 0x8a84b0)]),
  };
}
