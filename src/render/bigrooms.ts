import * as THREE from 'three';
import { artLayer } from './roomart';
import { BIG_NAMES } from './bigart';
import { C, F, HANG_LAYER, KIT_COUNT, KIT_LAYERS, L, kitRows, shellRow, type Shell } from './roomkits';
import { liveRows } from './roomlive';
import { SCENE_COUNT, sceneRows } from './windowscenes';

// Big rooms: the lobbies, halls, shops, restaurants, studios and stations behind some buildings'
// lower windows (and behind the shop fronts). Each kind of room is a recipe: its floor, ceiling,
// colours and strip of light (as a room kit has, see roomkits.ts), the pictures on its back wall
// (one that makes the place, and one that fills the bays either side of it), what stands on the
// three cards at different depths in the room and who is about there, how many bays wide and
// storeys high it runs, how it's dressed at the window, whether it's lit at night, what's on the
// floors above and which other rooms the same building mixes in. The pictures are in bigart.ts
// (and some are a kit's: 'den.m1'); the recipes go to the shader as one small float texture, a row
// per kind.

/** what the people on a card do; BACK: they're behind what's on it, not in front */
export const P = { none: 0, stand: 1, walk: 2, sit: 3, dance: 4, run: 5, watch: 6, kids: 7, swim: 8, yoga: 9, play: 10 } as const;
const BACK = 20;
/** how the windows are dressed: clear glass, café curtains, blinds at one height, frosted lower panes, window posters */
export const D = { clear: 0, cafe: 1, blinds: 2, frosted: 3, posters: 4 } as const;

/** a card: its picture (or none), what the people there do, how full of them it is (0..1), and the share of bays the picture's in */
type Card = [string, number, number, number?];
export interface Recipe extends Shell {
  /** the back wall: the picture that makes the place, and the one in the other bays */
  back: string; fill: string;
  /** a picture that runs on from bay to bay the same way round (else every other one is mirrored) */
  runs?: boolean;
  /** staff behind the back wall's counter: how full it is */
  staff?: number;
  rows: Card[];
  /** the walls of the storeys above the first, for a tall room */
  up?: string;
  /** bays wide (3 m each) and storeys high (3.2 m each), each a range picked per wall */
  bays: [number, number]; storeys: [number, number];
  depth: number;
  /** the share of these rooms still lit at night */
  night: number;
  dress: number;
  /** the rooms on the floors above, or none (ordinary rooms) */
  upper?: string;
  /** other rooms the same building has now and then, and how often one turns up */
  mix?: string[]; mixP?: number;
}
const r = (o: Omit<Recipe, 'bays' | 'storeys' | 'depth' | 'night' | 'dress'> & Partial<Recipe>): Recipe => ({ bays: [4, 6], storeys: [1, 1], depth: 9, night: 0.3, dress: D.clear, ...o });
const none: Card = ['', P.none, 0];
const about: Card = ['', P.walk, 1];

/** every kind of big room; the order is the index the buildings pass to the shader (0 is none) */
export const RECIPES: Record<string, Recipe> = {
  lobby: r({ wall: '#5a6ac0', floor: [F.plates, '#c8cce8', '#a8aed8'], ceil: [C.ring, '#8a94d8'], strip: [L.cove, '#22e4ff'], back: 'emblem', fill: 'lifts', up: 'upWindows', rows: [['planters', P.none, 0, 0.45], ['reception', P.stand + BACK, 0.7, 0.55], about], storeys: [2, 3], depth: 10, night: 1, mix: ['cafe', 'cowork'], mixP: 0.2 }),
  hotel: r({ wall: '#7a2a52', floor: [F.hex, '#d8a04a', '#8a2a4a'], ceil: [C.ring, '#c86a7a'], strip: [L.cove, '#ffd98a'], hang: 'rings', back: 'keywall', fill: 'wood', staff: 0.8, up: 'upPanels', rows: [['settee', P.sit, 0.4, 0.7], ['cases', P.stand, 0.4, 0.5], about], storeys: [2, 2], depth: 10, night: 1, mix: ['bistro', 'pub'], mixP: 0.35 }),
  bank: r({ wall: '#2f8a8c', floor: [F.checks, '#e4e0f4', '#5ab0b0'], ceil: [C.hex, '#6ac0c0'], strip: [L.cove, '#ffd400'], back: 'vault.b0', fill: 'tellers', staff: 0.7, up: 'upBanner', rows: [['rope', P.stand, 0.5], ['planters', P.none, 0, 0.5], about], storeys: [2, 2], depth: 11, night: 0.15, dress: D.frosted }),
  post: r({ wall: '#2f8a8c', floor: [F.plates, '#e8d8a8', '#d8c088'], ceil: [C.bars, '#ffe0a0'], strip: [L.cove, '#ffd400'], back: 'mecha.b1', fill: 'tellers', staff: 0.7, rows: [['rope', P.stand, 0.5], ['crates', P.none, 0, 0.5], about], bays: [3, 5], depth: 8, night: 0.1 }),
  cafeteria: r({ wall: '#f0a03c', floor: [F.checks, '#f4e8d0', '#e0a86a'], ceil: [C.bars, '#ffd8a0'], strip: [L.none, '#fff0c0'], hang: 'pendants', back: 'servery', fill: 'canteen.b0', staff: 0.7, rows: [['benches', P.kids + BACK, 0.7], ['benches', P.kids + BACK, 0.7], about], night: 0.2 }),
  schoolGym: r({ wall: '#3a5ac0', floor: [F.planks, '#e0a05a', '#d8944c'], ceil: [C.ducts, '#5a7ad8'], strip: [L.none, '#ffffff'], back: 'hoop', fill: 'bars', up: 'upTruss', rows: [['', P.play, 0.6], ['', P.play, 0.6], about], storeys: [2, 2], depth: 12, night: 0.2 }),
  classroom: r({ wall: '#5cb890', floor: [F.checks, '#d8e8dc', '#a8d8c0'], ceil: [C.panel, '#c0ecd8'], strip: [L.none, '#ffffff'], hang: 'mobile', back: 'smartboard', fill: 'cosmos.b1', rows: [['desks', P.kids + BACK, 0.7], ['desks', P.kids + BACK, 0.7], ['', P.stand, 0.2]], bays: [2, 3], depth: 7, night: 0.1, dress: D.blinds }),
  school: r({ wall: '#f0a03c', floor: [F.checks, '#f4e8d0', '#6ab0d8'], ceil: [C.bars, '#ffd8a0'], strip: [L.none, '#fff0c0'], back: 'servery', fill: 'lockers', staff: 0.7, rows: [['benches', P.kids + BACK, 0.7], ['benches', P.kids + BACK, 0.7], about], night: 0.2, upper: 'classroom', mix: ['schoolGym', 'classroom', 'library'], mixP: 0.55 }),
  kindergarten: r({ wall: '#8fd8ea', floor: [F.checks, '#ffe08a', '#8ae0a8'], ceil: [C.panel, '#c8f0f8'], strip: [L.none, '#ffffff'], hang: 'mobile', back: 'rainbow', fill: 'cosmos.b0', rows: [['toys', P.kids, 0.6, 0.7], ['cosmos.m1', P.kids, 0.5, 0.7], ['', P.stand, 0.2]], bays: [3, 4], depth: 7, night: 0.05 }),
  bistro: r({ wall: '#4a2458', floor: [F.planks, '#8a4a4a', '#743c44'], ceil: [C.panel, '#8a4a7a'], strip: [L.cove, '#ff5ab0'], hang: 'bulbs', back: 'bottles', fill: 'artB', staff: 0.7, rows: [['dining', P.sit + BACK, 0.8], ['dining', P.sit + BACK, 0.8], about], bays: [2, 4], depth: 8, night: 0.95, dress: D.cafe }),
  trattoria: r({ wall: '#d8603c', floor: [F.hex, '#f4e4d0', '#d87a5a'], ceil: [C.ducts, '#f0a878'], strip: [L.none, '#ffd98a'], hang: 'pendants', back: 'oven', fill: 'bricks', staff: 0.8, rows: [['dining', P.sit + BACK, 0.8], ['booth', P.sit + BACK, 0.7], about], bays: [2, 4], depth: 8, night: 0.95, dress: D.cafe }),
  noodle: r({ wall: '#c83a3c', floor: [F.planks, '#6a3a4a', '#5a3044'], ceil: [C.bars, '#d86a5a'], strip: [L.floor, '#ffb35a'], back: 'noren', fill: 'noren', staff: 0.8, rows: [['stools', P.sit, 0.8], ['canteen.m1', P.sit + BACK, 0.6], none], bays: [2, 3], depth: 7, night: 0.95 }),
  cafe: r({ wall: '#2f7a78', floor: [F.planks, '#d8a878', '#c89468'], ceil: [C.ducts, '#5aa8a0'], strip: [L.none, '#ffd98a'], hang: 'pendants', back: 'espresso', fill: 'zen.b1', staff: 0.9, rows: [['canteen.m0', P.sit + BACK, 0.7], ['canteen.m1', P.sit + BACK, 0.7], about], bays: [2, 4], depth: 7, night: 0.5 }),
  pub: r({ wall: '#4a2458', floor: [F.planks, '#6a3a4a', '#583044'], ceil: [C.panel, '#6a3a6a'], strip: [L.floor, '#22e4ff'], hang: 'bulbs', back: 'synth.b1', fill: 'bottles', staff: 0.8, rows: [['', P.stand, 0.45], ['canteen.m1', P.sit + BACK, 0.7], ['stools', P.sit, 0.6]], bays: [3, 5], depth: 9, night: 1 }),
  diner: r({ wall: '#f4e8d8', floor: [F.checks, '#f4f0ff', '#e83a4a'], ceil: [C.ring, '#ffc0c8'], strip: [L.cove, '#ff2e5a'], back: 'menus', fill: 'menus', staff: 0.8, rows: [['booth', P.sit + BACK, 0.8], ['booth', P.sit + BACK, 0.8], ['', P.stand, 0.4]], bays: [3, 5], depth: 8, night: 0.9, dress: D.posters }),
  club: r({ wall: '#24104a', floor: [F.dance, '#1c0c3a', '#ff2e88'], ceil: [C.hex, '#2c1458'], strip: [L.corners, '#ff2e88'], hang: 'cables', back: 'dj', fill: 'ledwall', staff: 0.9, up: 'den.b0', rows: [['', P.dance, 0.6], ['speakers', P.dance, 0.7, 0.4], ['', P.dance, 0.7]], storeys: [1, 2], depth: 11, night: 1 }),
  library: r({ wall: '#5a2f4a', floor: [F.planks, '#8a4a4a', '#743c44'], ceil: [C.ring, '#9a5a6a'], strip: [L.none, '#ffd98a'], hang: 'rings', back: 'archive.b1', fill: 'archive.b0', up: 'upMezz', rows: [['reading', P.sit + BACK, 0.6], ['bookcase', P.stand, 0.35, 0.65], about], bays: [6, 6], storeys: [2, 3], depth: 11, night: 0.25 }),
  bookshop: r({ wall: '#5a2f4a', floor: [F.planks, '#d8a878', '#c89468'], ceil: [C.panel, '#9a5a6a'], strip: [L.none, '#ffd98a'], hang: 'bulbs', back: 'archive.b1', fill: 'archive.b0', rows: [['archive.m0', P.none, 0, 0.5], ['bookcase', P.stand, 0.4, 0.75], ['', P.stand, 0.4]], bays: [2, 4], depth: 8, night: 0.4 }),
  supermarket: r({ wall: '#3a4a9c', floor: [F.plates, '#e8e8f8', '#d0d4f0'], ceil: [C.bars, '#b8c4f0'], strip: [L.none, '#ffffff'], back: 'fridges', fill: 'goods', rows: [['checkout', P.stand + BACK, 0.7], ['aisle', P.stand, 0.4], ['aisle', P.stand, 0.4]], depth: 14, night: 0.7, dress: D.posters }),
  boutique: r({ wall: '#e4dcec', floor: [F.hex, '#f4f0ff', '#e0b8e0'], ceil: [C.panel, '#f0e0f4'], strip: [L.cove, '#ff5ab0'], hang: 'rings', back: 'kicks.b0', fill: 'kicks.b1', rows: [['mannequins', P.none, 0, 0.6], ['clothes', P.stand, 0.35, 0.8], ['', P.stand, 0.4]], bays: [2, 4], depth: 8, night: 0.6 }),
  electronics: r({ wall: '#2a2c5a', floor: [F.grid, '#22244c', '#22e4ff'], ceil: [C.hex, '#4a4e88'], strip: [L.cove, '#22e4ff'], back: 'tvwall', fill: 'tvwall', rows: [['gadgets', P.stand + BACK, 0.4], ['gadgets', P.stand + BACK, 0.4], ['', P.stand, 0.4]], bays: [2, 4], depth: 9, night: 0.7 }),
  pharmacy: r({ wall: '#e4f4ec', floor: [F.hex, '#f0fff8', '#8ad8b0'], ceil: [C.panel, '#d8f4e8'], strip: [L.cove, '#3cff7a'], back: 'cross', fill: 'biolab.b1', staff: 0.9, rows: [['rope', P.stand, 0.4], ['aisle', P.stand, 0.3], none], bays: [2, 3], depth: 8, night: 0.6, dress: D.posters }),
  bakery: r({ wall: '#f0b45a', floor: [F.checks, '#f4e8d0', '#d87a6a'], ceil: [C.panel, '#ffe0a8'], strip: [L.none, '#fff0c0'], hang: 'pendants', back: 'loaves', fill: 'loaves', staff: 0.9, rows: [['', P.stand, 0.45], ['canteen.m0', P.sit + BACK, 0.6], none], bays: [2, 3], depth: 6, night: 0.3 }),
  salon: r({ wall: '#e86a9c', floor: [F.checks, '#f4f0ff', '#f0a0c0'], ceil: [C.ring, '#ffb8d4'], strip: [L.cove, '#ffffff'], back: 'mirrors', fill: 'mirrors', rows: [['waiting', P.sit, 0.4], ['barber', P.stand, 0.5], none], bays: [2, 4], depth: 7, night: 0.4, dress: D.frosted }),
  laundromat: r({ wall: '#2fa0c0', floor: [F.checks, '#d8f0f8', '#5ac0d8'], ceil: [C.bars, '#8ad8ec'], strip: [L.cove, '#ffd400'], back: 'drums', fill: 'drums', rows: [['waiting', P.sit, 0.5], ['washers', P.stand + BACK, 0.4], none], bays: [2, 3], depth: 7, night: 0.9 }),
  florist: r({ wall: '#2f8a5a', floor: [F.plates, '#a8c8a0', '#8ab890'], ceil: [C.panel, '#a8e0b8'], strip: [L.none, '#ffe0f0'], hang: 'plants', back: 'blooms', fill: 'blooms', rows: [['grow.m1', P.none, 0, 0.6], ['', P.stand, 0.5], ['grow.m0', P.none, 0, 0.6]], bays: [2, 3], depth: 6, night: 0.2 }),
  museum: r({ wall: '#d6d0ea', floor: [F.plates, '#b8b0d8', '#a49cc8'], ceil: [C.panel, '#e4e0f4'], strip: [L.cove, '#ffffff'], hang: 'drone', back: 'artA', fill: 'artB', up: 'upBanner', rows: [['sculpture', P.stand, 0.25, 0.65], ['', P.stand, 0.4], ['', P.stand, 0.4]], storeys: [2, 3], depth: 12, night: 0.2, mix: ['gallery', 'cafe'], mixP: 0.3 }),
  gallery: r({ wall: '#d6d0ea', floor: [F.planks, '#b89ac0', '#a888b4'], ceil: [C.ducts, '#d0c8e8'], strip: [L.floor, '#ff5ab0'], back: 'mural.b0', fill: 'artA', up: 'upBanner', rows: [['', P.stand, 0.4], ['sculpture', P.stand, 0.25, 0.65], ['', P.stand, 0.4]], bays: [3, 6], storeys: [1, 2], depth: 10, night: 0.3 }),
  cinema: r({ wall: '#2a1038', floor: [F.checks, '#5a1f4a', '#4a183e'], ceil: [C.ducts, '#3a1a4e'], strip: [L.floor, '#ff5a7a'], back: 'film', fill: 'film', runs: true, up: 'upPanels', rows: [['stalls2', P.watch + BACK, 0.75], ['stalls2', P.watch + BACK, 0.75], ['stalls2', P.watch + BACK, 0.7]], storeys: [2, 2], depth: 14, night: 1, mix: ['cafe'], mixP: 0.25 }),
  theatre: r({ wall: '#7a1f3c', floor: [F.checks, '#8a2a4a', '#6a1f3a'], ceil: [C.ring, '#b85a5a'], strip: [L.cove, '#ffd98a'], hang: 'rings', back: 'stage', fill: 'curtain', staff: 0.8, up: 'upPanels', rows: [['stalls2', P.watch + BACK, 0.8], ['stalls2', P.watch + BACK, 0.8], ['stalls2', P.watch + BACK, 0.7]], storeys: [2, 3], depth: 15, night: 0.9 }),
  hall: r({ wall: '#b8683c', floor: [F.planks, '#d8a060', '#c89054'], ceil: [C.hex, '#e0a878'], strip: [L.cove, '#ffd98a'], back: 'stage', fill: 'wood', up: 'upBanner', rows: [['waiting', P.sit, 0.5], ['waiting', P.sit, 0.5], about], storeys: [2, 2], depth: 12, night: 0.3, mix: ['library', 'cafe'], mixP: 0.3 }),
  fitness: r({ wall: '#3a4a6a', floor: [F.plates, '#3c4470', '#343a62'], ceil: [C.ducts, '#4a5a88'], strip: [L.floor, '#5cff6a'], hang: 'bars', back: 'dojo.b1', fill: 'dojo.b0', rows: [['treadmill', P.run + BACK, 0.8], ['dojo.m1', P.stand, 0.3, 0.7], ['dojo.m0', P.none, 0, 0.7]], depth: 10, night: 0.8, mix: ['studio'], mixP: 0.35 }),
  studio: r({ wall: '#8a5ac8', floor: [F.planks, '#e0b080', '#d8a474'], ceil: [C.panel, '#b890e0'], strip: [L.cove, '#ff8fbc'], back: 'dojo.b0', fill: 'dojo.b0', rows: [['mats', P.yoga, 0.9], ['', P.dance, 0.5], none], bays: [3, 4], depth: 9, night: 0.6 }),
  pool: r({ wall: '#3ab0d0', floor: [F.pool, '#2a90d8', '#5ad0f0'], ceil: [C.bars, '#8adcf0'], strip: [L.cove, '#ffffff'], back: 'waves', fill: 'waves', runs: true, up: 'upWindows', rows: [['', P.swim, 0.7], ['', P.swim, 0.7], ['', P.walk, 1]], bays: [6, 6], storeys: [2, 2], depth: 16, night: 0.6, dress: D.frosted }),
  clinic: r({ wall: '#d8e4f0', floor: [F.hex, '#f0f4f8', '#a8d8d0'], ceil: [C.panel, '#e8f0f8'], strip: [L.cove, '#3cffb0'], back: 'cross', fill: 'biolab.b1', staff: 0.9, rows: [['waiting', P.sit, 0.6], about, none], bays: [3, 5], depth: 8, night: 0.9, dress: D.frosted, upper: 'ward' }),
  ward: r({ wall: '#d8e4f0', floor: [F.hex, '#f0f4f8', '#a8c8e8'], ceil: [C.panel, '#e8f0f8'], strip: [L.cove, '#8ff2ff'], back: 'biolab.b1', fill: 'plainA', rows: [['bed', P.none, 0], about, none], bays: [3, 4], depth: 7, night: 0.8, dress: D.blinds }),
  station: r({ wall: '#d8a878', floor: [F.plates, '#c8b8d0', '#b0a0c0'], ceil: [C.hex, '#e8c8a0'], strip: [L.cove, '#ffc04a'], back: 'board', fill: 'arches', up: 'upWindows', rows: [['cases', P.stand, 0.5, 0.5], ['', P.stand, 0.5], about], bays: [6, 6], storeys: [2, 3], depth: 16, night: 1, mix: ['cafe', 'bookshop'], mixP: 0.25 }),
  factory: r({ wall: '#5a7aa0', floor: [F.plates, '#5a5f80', '#4c5174'], ceil: [C.ducts, '#6a88b0'], strip: [L.none, '#ffb35a'], hang: 'bars', back: 'mecha.b0', fill: 'machine', up: 'upTruss', rows: [['workshop.m0', P.stand + BACK, 0.5], ['bigarm', P.none, 0, 0.7], ['forklift', P.stand, 0.2, 0.5]], storeys: [1, 2], depth: 14, night: 0.3 }),
  warehouse: r({ wall: '#4a4e78', floor: [F.plates, '#6a6e98', '#5c608a'], ceil: [C.bars, '#5c628e'], strip: [L.none, '#ffd98a'], hang: 'drone', back: 'pallets', fill: 'pallets', up: 'pallets', rows: [['forklift', P.none, 0, 0.45], ['crates', P.stand, 0.25, 0.7], ['crates', P.stand, 0.2, 0.7]], storeys: [2, 3], depth: 16, night: 0.2 }),
  market: r({ wall: '#8a4a3a', floor: [F.hex, '#c8b0a0', '#a89090'], ceil: [C.panel, '#d8a078'], strip: [L.none, '#ffd98a'], hang: 'bulbs', back: 'awnings', fill: 'awnings', up: 'upTruss', rows: [['', P.stand, 0.45], ['stall', P.stand + BACK, 0.5], ['stall', P.stand + BACK, 0.5]], storeys: [2, 2], depth: 14, night: 0.3 }),
  showroom: r({ wall: '#2c2f58', floor: [F.grid, '#2a2c54', '#22e4ff'], ceil: [C.ring, '#4a4e88'], strip: [L.cove, '#ff2e88'], back: 'neoncar', fill: 'neoncar', up: 'upPanels', rows: [['car', P.none, 0, 0.6], ['', P.stand, 0.35], ['car', P.none, 0, 0.7]], storeys: [1, 2], depth: 12, night: 0.8 }),
  arcade: r({ wall: '#241446', floor: [F.grid, '#2a1650', '#ff2e88'], ceil: [C.hex, '#3a2068'], strip: [L.corners, '#22e4ff'], hang: 'cables', back: 'invaders', fill: 'den.b0', rows: [['den.m1', P.stand, 0.35, 0.6], ['', P.stand, 0.45], ['den.m1', P.none, 0]], bays: [3, 5], depth: 9, night: 1 }),
  cowork: r({ wall: '#48b0a0', floor: [F.planks, '#c8a890', '#b89880'], ceil: [C.ducts, '#8ad8c8'], strip: [L.none, '#fff0c0'], hang: 'plants', back: 'bricks', fill: 'pods.b0', rows: [['settee', P.sit, 0.5, 0.6], ['pods.m1', P.stand, 0.3, 0.8], ['drawing', P.sit + BACK, 0.4]], depth: 11, night: 0.5 }),
  locker: r({ wall: '#2f5ac0', floor: [F.hex, '#d8e0f4', '#8aa8e0'], ceil: [C.bars, '#8aa8f0'], strip: [L.cove, '#ffd400'], back: 'lockers', fill: 'lockers', rows: [about, ['stools', P.none, 0], none], bays: [2, 3], depth: 7, night: 0.2 }),
  hearth: r({ wall: '#6a3a3a', floor: [F.planks, '#a86a4a', '#985c42'], ceil: [C.panel, '#a8604a'], strip: [L.none, '#ffb35a'], hang: 'bulbs', back: 'fire', fill: 'wood', rows: [['settee', P.sit, 0.6], ['sunset.m0', P.sit, 0.5], about], bays: [3, 4], depth: 8, night: 0.9 }),
};
export const RECIPE_NAMES = Object.keys(RECIPES);
/** a room kind's index for the shader (1-based: 0 is an ordinary building) */
export const bigIndex = (name: string) => RECIPE_NAMES.indexOf(name) + 1;

/**
 * What's behind a shop-front sign: every word the storefront texture paints (the international set
 * and each locale's, see geo/locale.ts) and the room kind it opens onto, so a bakery's sign has
 * bread behind it and a bar's sign a bar.
 */
const SIGN_WORDS: Record<string, string> = {
  noodle: 'RAMEN,NOODLES,ラーメン,寿司,うどん,餃子,面馆,饺子,麵家,餃子,粥麵,ก๋วยเตี๋ยว,PHỞ,BÚN CHẢ,BAKSO,MIE AYAM',
  cafe: 'CAFE,カフェ,喫茶,咖啡,奶茶,涼茶,카페,กาแฟ,ชาไทย,CÀ PHÊ,KOPI,चाय,CHAI,مقهى,عصير,کافه,آبمیوه,קפה,KAHVE,КАФЕ,КАВА,ΚΑΦΕ,CRÊPERIE,CAFETERÍA,CHURROS,PALETERÍA,JUGOS,GELATERIA,AÇAÍ,SORVETERIA,KAWIARNIA,KAVÁRNA,KAFFE,KAHVILA',
  supermarket: '24H,便利店,超市,편의점,TẠP HÓA,TOKO,किराना,بقالة,מכולת,BAKKAL,ПРОДУКТЫ,ПРОДУКТИ,ΠΕΡΙΠΤΕΡΟ,KIOSK,SPÄTI,TABAC,ÉPICERIE,FRUTERÍA,ABARROTES,MERCADO,TABACCHI,ALIMENTARI,MERCEARIA,MERCADINHO,SKLEP,POTRAVINY,KAUPPA,DUKA,MAMA MBOGA',
  bookshop: 'RECORDS,BOOKS,VINYL,本屋,书店,書店,서점,КНИГИ,BÜCHER,LIBRAIRIE,LIBRERÍA,LIBRERIA,LIVRARIA,BOEKHANDEL,KSIĘGARNIA,KNIHY,BOKHANDEL,BOGHANDEL,KIRJAKAUPPA',
  laundromat: 'LAUNDRY',
  bakery: 'DELI,DONUTS,パン,包子,빵집,BÁNH MÌ,MARTABAK,मिठाई,SWEETS,مخبز,حلويات,نانوایی,شیرینی,מאפייה,BÖREK,SİMİT,ПЕКАРНЯ,ΦΟΥΡΝΟΣ,BÄCKEREI,METZGEREI,BOULANGERIE,FROMAGERIE,PANADERÍA,PANIFICIO,PADARIA,PASTELARIA,BAKKERIJ,KAAS,PIEKARNIA,PEKÁRNA,BAGERI,KONDITORI,BAKERI,LEIPOMO',
  arcade: 'ARCADE,PC방',
  salon: 'TATTOO,นวด,BERBER,FRISEUR,KAPPER,FRISÖR,FRISØR,PARTURI,KINYOZI',
  trattoria: 'PIZZA,פיצה,ΤΑΒΕΡΝΑ,PIZZERIA,TRATTORIA',
  electronics: 'GAMES,PHOTO,MOBILE',
  club: 'KARAOKE,カラオケ,노래방',
  boutique: 'SKATE,SNEAKERS,古着,金舖,TAILOR,FIETSEN',
  diner: 'TACOS,DINER,KEBAB,たこ焼き,小吃,茶餐廳,燒臘,치킨,분식,떡볶이,ข้าวมันไก่,ส้มตำ,CƠM TẤM,WARUNG,NASI GORENG,SATE,DHABA,شاورما,فلافل,کباب,פלאפל,BÜFE,KEBAP,ШАУРМА,ΣΟΥΒΛΑΚΙ,ΓΥΡΟΣ,IMBISS,TAQUERÍA,TORTAS,ELOTES,LANCHONETE,PASTEL,SNACKBAR,FRIETEN,HOTELI',
  pub: 'BAR,居酒屋,호프,BIA HƠI,בירה,ПИВО,БАР,KNEIPE,CERVECERÍA,BODEGA,ENOTECA,CERVEJARIA,BOTECO,HOSPODA,PIVO',
  bistro: 'CURRY,焼肉,火锅,烧烤,火鍋,茶樓,고기,مطعم,LOKANTA,ПЕЛЬМЕНИ,ВАРЕНИКИ,BRASSERIE,TAPAS,TASCA,CHURRASCO,PIEROGI,SMØRREBRØD,NYAMA CHOMA',
  pharmacy: '薬局,药房,藥房,약국,ร้านยา,NHÀ THUỐC,APOTEK,दवाखाना,CHEMIST,صيدلية,داروخانه,ECZANE,АПТЕКА,ΦΑΡΜΑΚΕΙΟ,APOTHEKE,PHARMACIE,FARMACIA,FARMÁCIA,APOTHEEK,APTEKA,LÉKÁRNA,APTEEKKI,DAWA',
  florist: 'FLOWERS,פרחים,ЦВЕТЫ,КВІТИ,FLEURISTE,KWIACIARNIA',
};
const WORD_KIND = new Map<string, string>();
for (const [k, ws] of Object.entries(SIGN_WORDS)) for (const w of ws.split(',')) WORD_KIND.set(w, k);
/** the room kind behind a shop sign's word ('' if it isn't one) */
export const signKind = (word: string) => WORD_KIND.get(word) ?? '';
/** the street kinds' fallback sign words, where the locale has none of its own */
export const KIND_WORD: Record<string, string> = {
  bistro: 'BISTRO', trattoria: 'TRATTORIA', noodle: 'NOODLES', cafe: 'CAFE', pub: 'BAR', diner: 'DINER', club: 'CLUB', bookshop: 'BOOKS',
  supermarket: 'MARKET', boutique: 'FASHION', electronics: 'ELECTRONICS', pharmacy: 'PHARMACY', bakery: 'BAKERY', salon: 'SALON',
  laundromat: 'LAUNDRY', showroom: 'MOTORS', arcade: 'ARCADE', post: 'POST', bank: 'BANK', gallery: 'GALLERY', florist: 'FLOWERS',
};

/** the shop-front rooms picked when the map doesn't say what the shop is (see the shader's store mode) */
export const STORE_GENERIC = ['supermarket', 'boutique', 'bookshop', 'electronics', 'pharmacy', 'bakery', 'salon', 'laundromat', 'diner', 'cafe', 'boutique', 'arcade'];

/** the row the room kits' numbers start at (see roomkits.ts) */
export const KIT_ROW = RECIPE_NAMES.length + 1;
/** and the one the slices of life start at (windowscenes.ts) */
export const SCENE_ROW = KIT_ROW + KIT_COUNT;
/** and the one that says what moves in each picture (roomlive.ts), four to a row */
export const LIVE_ROW = SCENE_ROW + SCENE_COUNT;
let tex: THREE.DataTexture | null = null;
/** the recipes as a float texture: a row per kind, thirteen RGBA texels of numbers; then a row per room kit, then one per slice of life */
export function bigRoomTexture() {
  if (tex) return tex;
  const kits = [...kitRows(), ...sceneRows(), ...liveRows(HANG_LAYER, KIT_LAYERS + BIG_NAMES.length)], n = KIT_ROW + kits.length, w = 16, a = new Float32Array(w * n * 4);
  RECIPE_NAMES.forEach((name, i) => {
    const q = RECIPES[name], mix = (q.mix ?? []).map(bigIndex);
    a.set([
      ...shellRow(q, q.night), // texels 0..4
      q.bays[0], q.bays[1], q.storeys[0], q.storeys[1],
      q.depth, q.upper ? bigIndex(q.upper) : 0, q.mixP ?? 0, q.dress,
      mix[0] ?? 0, mix[1] ?? 0, mix[2] ?? 0, q.staff ?? 0,
      artLayer(q.back), artLayer(q.fill), artLayer(q.up ?? q.fill), q.runs ? 1 : 0,
      0, 0, 0, 0,
      ...q.rows.flatMap(([pic, who, full, share]) => [artLayer(pic), who, full, share ?? 1]), // 10..12
    ], (i + 1) * w * 4);
  });
  kits.forEach((v, i) => a.set(v, (KIT_ROW + i) * w * 4));
  tex = new THREE.DataTexture(a, w, n, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Which big room a building has, from what the map says it's for (its own tags, or a shop, café,
 * museum… mapped inside it), its kind, and its size. Returns a RECIPES name or ''.
 */
export function roomKindFor(b: { kind: string; use?: string; inside?: string; height: number; area: number }, inside: string[], hash: number, facade: string, height: number): string {
  const tags = [b.inside ?? '', ...inside];
  const has = (re: RegExp) => tags.some((t) => re.test(t));
  const k = b.kind;
  if (has(/^(cinema)$/)) return 'cinema';
  if (has(/^(theatre|concert_hall|opera)$/) || k === 'theatre') return 'theatre';
  if (has(/^(nightclub|stripclub)$/)) return 'club';
  if (has(/^(casino|amusement_arcade|adult_gaming_centre|bowling_alley)$/)) return 'arcade';
  if (has(/^(swimming_pool|water_park)$/)) return 'pool';
  if (has(/^(fitness_centre|sports_centre|sports_hall)$/) || /^(sports_hall|sports_centre)$/.test(k)) return hash < 0.3 ? 'studio' : 'fitness';
  if (has(/^(dance|yoga)$/)) return 'studio';
  if (has(/^(museum)$/) || k === 'museum') return 'museum';
  if (has(/^(gallery|arts_centre)$/)) return 'gallery';
  if (has(/^(library)$/) || k === 'library') return 'library';
  if (has(/^(townhall|community_centre|courthouse|social_centre|conference_centre|events_venue)$/) || /^(civic|public|government|townhall)$/.test(k)) return 'hall';
  if (has(/^(bank|bureau_de_change)$/)) return 'bank';
  if (has(/^(post_office)$/)) return 'post';
  if (has(/^(kindergarten|childcare)$/) || k === 'kindergarten') return 'kindergarten';
  if (b.use === 'school' || has(/^(school|college|university)$/) || /^(school|college|university)$/.test(k)) return 'school';
  if (b.use === 'hospital' || has(/^(hospital|clinic|doctors|dentist|hospital)$/) || k === 'hospital') return 'clinic';
  if (has(/^(hotel|hostel|motel|guest_house)$/) || k === 'hotel') return 'hotel';
  if (/^(train_station|transportation)$/.test(k) || has(/^(station)$/)) return 'station';
  if (has(/^(marketplace)$/) || b.use === 'market' && b.area > 1500 && hash < 0.5) return 'market';
  if (has(/^(supermarket|convenience|department_store|mall|greengrocer|variety_store|general|wholesale|hardware|doityourself)$/) || k === 'supermarket' || b.use === 'market') return 'supermarket';
  if (has(/^(car|motorcycle|car_parts|bicycle)$/)) return 'showroom';
  if (has(/^(clothes|shoes|fashion|boutique|jewelry|bag|sports|fashion_accessories|gift|cosmetics|perfumery)$/)) return 'boutique';
  if (has(/^(books|stationery|newsagent)$/)) return 'bookshop';
  if (has(/^(electronics|mobile_phone|computer|hifi|video_games|camera)$/)) return 'electronics';
  if (has(/^(chemist|pharmacy|optician|medical_supply)$/)) return 'pharmacy';
  if (has(/^(bakery|pastry|confectionery|deli|chocolate)$/)) return 'bakery';
  if (has(/^(hairdresser|beauty|massage|tattoo)$/)) return 'salon';
  if (has(/^(florist|garden_centre)$/)) return 'florist';
  if (has(/^(laundry|dry_cleaning)$/)) return 'laundromat';
  if (has(/^(pub|bar|biergarten)$/)) return 'pub';
  if (has(/^(fast_food|food_court)$/)) return 'diner';
  if (has(/^(cafe|ice_cream|coffee|tea)$/)) return 'cafe';
  if (has(/^(restaurant)$/)) return hash < 0.4 ? 'bistro' : hash < 0.75 ? 'trattoria' : 'noodle';
  if (/^(warehouse)$/.test(k)) return 'warehouse';
  if (/^(industrial|manufacture|factory|workshop)$/.test(k)) return 'factory';
  if (height > 6.6 && (facade === 'glass' || /^(office|commercial|hotel)$/.test(k) && height > 18) || has(/^office$/) && height > 12) return hash < 0.15 ? 'cowork' : 'lobby';
  return '';
}

/** whether a room kind is a shop or eatery (seen through the shop fronts when the building has them) */
export const STREET_LEVEL = new Set(['florist', 'bistro', 'trattoria', 'noodle', 'cafe', 'pub', 'diner', 'club', 'bookshop', 'supermarket', 'boutique', 'electronics', 'pharmacy', 'bakery', 'salon', 'laundromat', 'showroom', 'arcade', 'post', 'bank', 'gallery']);
