import * as THREE from 'three';
import { BIG_GLSL, BIG_BACK, BIG_ROWS } from './bigrooms.glsl';

// Big rooms: the lobbies, halls, shops, restaurants, studios and stations behind some buildings'
// lower windows (and behind the shop fronts). Each kind of room is a recipe: which wall, floor
// and ceiling, what stands against the back wall, what is on the three cards at different depths
// in the room (furniture, fittings, people), its colours, how many bays wide and storeys high it
// runs, how it's dressed at the window, whether it's lit at night, what's on the floors above
// and which other rooms the same building mixes in. The recipes go to the shader as one small
// float texture (a row per kind); the drawing kit is in bigrooms.glsl.ts.

/** wall finishes */
export const W = { paint: 0, stone: 1, wood: 2, tiles: 3, brick: 4, wainscot: 5, concrete: 6, mirror: 7, books: 8, goods: 9, paper: 10, dark: 11, marble: 12, gallery: 13, metal: 14, clinic: 15, mural: 16 } as const;
/** floors */
export const F = { stone: 0, lino: 1, boards: 2, court: 3, planks: 4, carpet: 5, concrete: 6, terrazzo: 7, rubber: 8, pool: 9, dance: 10, gloss: 11, hex: 12, cobble: 13 } as const;
/** ceilings */
export const C = { coffer: 0, bulbs: 1, strips: 2, girders: 3, chandelier: 4, track: 5, disco: 6, ducts: 7, skylight: 8 } as const;
/** what stands against the back wall */
export const B = {
  none: 0, lifts: 1, serving: 2, board: 3, hoop: 4, bar: 5, keys: 6, tellers: 7, screen: 8, stage: 9, departures: 10, aisleSigns: 11, clothes: 12,
  paintings: 13, kitchen: 14, menuBox: 15, dj: 16, tvWall: 17, fireplace: 18, lockers: 19, machines: 20, cross: 21, washers: 22, bread: 23,
  conveyor: 24, neon: 25, sign: 26, coffee: 27, poolClock: 28, racks: 29, mural: 30,
} as const;
/** what stands on a card in the room */
export const R = {
  none: 0, walkers: 1, longTables: 2, desks: 3, dining: 4, reading: 5, planters: 6, reception: 7, bookcases: 8, aisle: 9, checkout: 10,
  racks: 11, mannequins: 12, plinths: 13, visitors: 14, seats: 15, treadmills: 16, benches: 17, beds: 18, queue: 19, lounge: 20, swimmers: 21,
  dancers: 22, arcade: 23, booths: 24, barStools: 25, stalls: 26, cars: 27, salon: 28, racking: 29, kids: 30, yoga: 31, travellers: 32,
  washers: 33, cafe: 34, display: 35, chairs: 36, teacher: 37, players: 38, forklift: 39, waiting: 40, machines: 41, cowork: 42,
} as const;
/** how the windows are dressed: clear glass, café curtains, blinds at one height, frosted lower panes, window posters */
export const D = { clear: 0, cafe: 1, blinds: 2, frosted: 3, posters: 4 } as const;

export interface Recipe {
  wall: number; floor: number; ceil: number; back: number;
  rows: [number, number, number];
  /** wall paint and the accent (seats, signs, lino, carpet) */
  paint: string; accent: string;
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
  /** how far each room's paint wanders toward the cel pastels */
  vary?: number;
}

const r = (o: Partial<Recipe> & Pick<Recipe, 'wall' | 'floor' | 'ceil' | 'back' | 'rows'>): Recipe => ({
  paint: '#e8e2d6', accent: '#d9415c', bays: [4, 6], storeys: [1, 1], depth: 9, night: 0.3, dress: D.clear, vary: 0.15, ...o,
});

/** every kind of big room; the order is the index the buildings pass to the shader (0 is none) */
export const RECIPES: Record<string, Recipe> = {
  lobby: r({ wall: W.stone, floor: F.stone, ceil: C.coffer, back: B.lifts, rows: [R.planters, R.reception, R.walkers], bays: [4, 6], storeys: [2, 3], depth: 10, night: 1, paint: '#e6dccb', mix: ['cafe', 'cowork'], mixP: 0.2 }),
  hotel: r({ wall: W.paper, floor: F.carpet, ceil: C.chandelier, back: B.keys, rows: [R.lounge, R.reception, R.travellers], bays: [4, 6], storeys: [2, 2], depth: 10, night: 1, paint: '#e9d6b4', accent: '#7a2234', mix: ['bistro', 'pub'], mixP: 0.35 }),
  bank: r({ wall: W.marble, floor: F.stone, ceil: C.coffer, back: B.tellers, rows: [R.queue, R.planters, R.walkers], bays: [4, 6], storeys: [2, 2], depth: 11, night: 0.15, dress: D.frosted, paint: '#ece6da', accent: '#1f4e8c' }),
  post: r({ wall: W.paint, floor: F.terrazzo, ceil: C.strips, back: B.tellers, rows: [R.queue, R.display, R.walkers], bays: [3, 5], depth: 8, night: 0.1, paint: '#f0e6c8', accent: '#d8a01c', vary: 0.3 }),
  cafeteria: r({ wall: W.tiles, floor: F.lino, ceil: C.strips, back: B.serving, rows: [R.longTables, R.longTables, R.walkers], bays: [4, 6], depth: 9, night: 0.2, accent: '#4a8fd9', vary: 0.5 }),
  schoolGym: r({ wall: W.paint, floor: F.court, ceil: C.girders, back: B.hoop, rows: [R.none, R.players, R.walkers], bays: [4, 6], storeys: [2, 2], depth: 12, night: 0.2, paint: '#e4e4dc', accent: '#2e5fb8' }),
  classroom: r({ wall: W.paint, floor: F.boards, ceil: C.strips, back: B.board, rows: [R.desks, R.desks, R.teacher], bays: [2, 3], depth: 7, night: 0.1, dress: D.blinds, vary: 0.6 }),
  school: r({ wall: W.tiles, floor: F.lino, ceil: C.strips, back: B.serving, rows: [R.longTables, R.longTables, R.walkers], bays: [4, 6], depth: 9, night: 0.2, accent: '#4a8fd9', vary: 0.5, upper: 'classroom', mix: ['schoolGym', 'classroom', 'library'], mixP: 0.55 }),
  kindergarten: r({ wall: W.mural, floor: F.carpet, ceil: C.strips, back: B.mural, rows: [R.kids, R.kids, R.teacher], bays: [3, 4], depth: 7, night: 0.05, paint: '#fff2c8', accent: '#5fb86a', vary: 0.6 }),
  bistro: r({ wall: W.wainscot, floor: F.planks, ceil: C.bulbs, back: B.bar, rows: [R.dining, R.dining, R.walkers], bays: [2, 4], depth: 8, night: 0.95, dress: D.cafe, paint: '#9c3a30', accent: '#e8d8b0', vary: 0.35 }),
  trattoria: r({ wall: W.brick, floor: F.hex, ceil: C.bulbs, back: B.kitchen, rows: [R.dining, R.booths, R.walkers], bays: [2, 4], depth: 8, night: 0.95, dress: D.cafe, paint: '#d8b080', accent: '#2f7a3c' }),
  noodle: r({ wall: W.wood, floor: F.boards, ceil: C.bulbs, back: B.conveyor, rows: [R.cafe, R.barStools, R.none], bays: [2, 3], depth: 7, night: 0.95, paint: '#d9b98a', accent: '#c8302c' }),
  cafe: r({ wall: W.paint, floor: F.boards, ceil: C.bulbs, back: B.coffee, rows: [R.cafe, R.cafe, R.walkers], bays: [2, 4], depth: 7, night: 0.5, paint: '#efe2cc', accent: '#3d6e5a', vary: 0.4 }),
  pub: r({ wall: W.wood, floor: F.planks, ceil: C.bulbs, back: B.bar, rows: [R.visitors, R.dining, R.barStools], bays: [3, 5], depth: 9, night: 1, paint: '#5a3a2a', accent: '#2f5a3a' }),
  diner: r({ wall: W.tiles, floor: F.lino, ceil: C.strips, back: B.menuBox, rows: [R.booths, R.booths, R.queue], bays: [3, 5], depth: 8, night: 0.9, dress: D.posters, accent: '#e23a3a', vary: 0.2 }),
  club: r({ wall: W.dark, floor: F.dance, ceil: C.disco, back: B.dj, rows: [R.dancers, R.dancers, R.dancers], bays: [4, 6], storeys: [1, 2], depth: 11, night: 1, paint: '#2a1f3c', accent: '#ff3fa8' }),
  library: r({ wall: W.books, floor: F.carpet, ceil: C.coffer, back: B.none, rows: [R.reading, R.bookcases, R.walkers], bays: [6, 6], storeys: [2, 3], depth: 11, night: 0.25, accent: '#8c2a30' }),
  bookshop: r({ wall: W.books, floor: F.boards, ceil: C.track, back: B.none, rows: [R.display, R.bookcases, R.visitors], bays: [2, 4], depth: 8, night: 0.4, accent: '#2f5a8c' }),
  supermarket: r({ wall: W.goods, floor: F.terrazzo, ceil: C.strips, back: B.aisleSigns, rows: [R.checkout, R.aisle, R.aisle], bays: [4, 6], depth: 14, night: 0.7, dress: D.posters, paint: '#f2f2ee', accent: '#e8432f', vary: 0 }),
  boutique: r({ wall: W.gallery, floor: F.gloss, ceil: C.track, back: B.clothes, rows: [R.mannequins, R.racks, R.visitors], bays: [2, 4], depth: 8, night: 0.6, accent: '#1c1c24', vary: 0.1 }),
  electronics: r({ wall: W.gallery, floor: F.gloss, ceil: C.track, back: B.tvWall, rows: [R.display, R.display, R.visitors], bays: [2, 4], depth: 9, night: 0.7, accent: '#2f6fe8', vary: 0 }),
  pharmacy: r({ wall: W.goods, floor: F.hex, ceil: C.strips, back: B.cross, rows: [R.queue, R.aisle, R.none], bays: [2, 3], depth: 8, night: 0.6, dress: D.posters, paint: '#f2f6f2', accent: '#2fa04a', vary: 0 }),
  bakery: r({ wall: W.tiles, floor: F.hex, ceil: C.bulbs, back: B.bread, rows: [R.queue, R.cafe, R.none], bays: [2, 3], depth: 6, night: 0.3, paint: '#f4e4c4', accent: '#b8763a' }),
  salon: r({ wall: W.mirror, floor: F.hex, ceil: C.track, back: B.none, rows: [R.waiting, R.salon, R.none], bays: [2, 4], depth: 7, night: 0.4, dress: D.frosted, accent: '#e86fa8' }),
  laundromat: r({ wall: W.tiles, floor: F.lino, ceil: C.strips, back: B.washers, rows: [R.waiting, R.washers, R.none], bays: [2, 3], depth: 7, night: 0.9, accent: '#3ab8d8', vary: 0.3 }),
  florist: r({ wall: W.tiles, floor: F.cobble, ceil: C.bulbs, back: B.none, rows: [R.planters, R.queue, R.planters], bays: [2, 3], depth: 6, night: 0.2, paint: '#e4efe0', accent: '#3a9a4a' }),
  museum: r({ wall: W.marble, floor: F.stone, ceil: C.skylight, back: B.paintings, rows: [R.plinths, R.visitors, R.visitors], bays: [4, 6], storeys: [2, 3], depth: 12, night: 0.2, paint: '#efe9dc', mix: ['gallery', 'cafe'], mixP: 0.3 }),
  gallery: r({ wall: W.gallery, floor: F.boards, ceil: C.track, back: B.paintings, rows: [R.visitors, R.plinths, R.visitors], bays: [3, 6], storeys: [1, 2], depth: 10, night: 0.3, vary: 0 }),
  cinema: r({ wall: W.dark, floor: F.carpet, ceil: C.track, back: B.screen, rows: [R.seats, R.seats, R.seats], bays: [4, 6], storeys: [2, 2], depth: 14, night: 1, paint: '#3a1f2c', accent: '#7a1c2c', mix: ['cafe'], mixP: 0.25 }),
  theatre: r({ wall: W.wood, floor: F.carpet, ceil: C.chandelier, back: B.stage, rows: [R.seats, R.seats, R.seats], bays: [4, 6], storeys: [2, 3], depth: 15, night: 0.9, paint: '#7a3a2c', accent: '#a81c2c' }),
  hall: r({ wall: W.wood, floor: F.boards, ceil: C.chandelier, back: B.stage, rows: [R.chairs, R.chairs, R.walkers], bays: [4, 6], storeys: [2, 2], depth: 12, night: 0.3, paint: '#c8a878', accent: '#1f4e8c', mix: ['library', 'cafe'], mixP: 0.3 }),
  fitness: r({ wall: W.mirror, floor: F.rubber, ceil: C.ducts, back: B.none, rows: [R.treadmills, R.treadmills, R.walkers], bays: [4, 6], depth: 10, night: 0.8, accent: '#e8d02f', mix: ['studio'], mixP: 0.35 }),
  studio: r({ wall: W.mirror, floor: F.boards, ceil: C.strips, back: B.none, rows: [R.yoga, R.dancers, R.none], bays: [3, 4], depth: 9, night: 0.6, accent: '#8c5fd8' }),
  pool: r({ wall: W.tiles, floor: F.pool, ceil: C.skylight, back: B.poolClock, rows: [R.swimmers, R.swimmers, R.walkers], bays: [6, 6], storeys: [2, 2], depth: 16, night: 0.6, dress: D.frosted, paint: '#dceef4', accent: '#2f8fd8' }),
  clinic: r({ wall: W.clinic, floor: F.lino, ceil: C.strips, back: B.cross, rows: [R.waiting, R.walkers, R.none], bays: [3, 5], depth: 8, night: 0.9, dress: D.frosted, paint: '#cfe8dc', accent: '#3a9a7a', upper: 'ward', vary: 0 }),
  ward: r({ wall: W.clinic, floor: F.lino, ceil: C.strips, back: B.none, rows: [R.beds, R.walkers, R.none], bays: [3, 4], depth: 7, night: 0.8, dress: D.blinds, paint: '#d8eee4', accent: '#5a8acf', vary: 0 }),
  station: r({ wall: W.stone, floor: F.terrazzo, ceil: C.skylight, back: B.departures, rows: [R.travellers, R.travellers, R.walkers], bays: [6, 6], storeys: [2, 3], depth: 16, night: 1, paint: '#e4dccc', mix: ['cafe', 'bookshop'], mixP: 0.25 }),
  factory: r({ wall: W.metal, floor: F.concrete, ceil: C.girders, back: B.machines, rows: [R.benches, R.machines, R.forklift], bays: [4, 6], storeys: [1, 2], depth: 14, night: 0.3, paint: '#9aa8b8', accent: '#e8b82f' }),
  warehouse: r({ wall: W.metal, floor: F.concrete, ceil: C.girders, back: B.racks, rows: [R.forklift, R.racking, R.racking], bays: [4, 6], storeys: [2, 3], depth: 16, night: 0.2, paint: '#a8a49a', accent: '#e8702f' }),
  market: r({ wall: W.brick, floor: F.cobble, ceil: C.skylight, back: B.sign, rows: [R.visitors, R.stalls, R.stalls], bays: [4, 6], storeys: [2, 2], depth: 14, night: 0.3, accent: '#2f8a4a' }),
  showroom: r({ wall: W.gallery, floor: F.gloss, ceil: C.track, back: B.sign, rows: [R.cars, R.visitors, R.cars], bays: [4, 6], storeys: [1, 2], depth: 12, night: 0.8, accent: '#c8202c', vary: 0 }),
  arcade: r({ wall: W.dark, floor: F.carpet, ceil: C.disco, back: B.neon, rows: [R.arcade, R.visitors, R.arcade], bays: [3, 5], depth: 9, night: 1, paint: '#24183a', accent: '#3a2f8c' }),
  cowork: r({ wall: W.brick, floor: F.concrete, ceil: C.ducts, back: B.neon, rows: [R.lounge, R.cowork, R.cowork], bays: [4, 6], storeys: [1, 1], depth: 11, night: 0.5, paint: '#e0d6c8', accent: '#2fb88c' }),
  locker: r({ wall: W.tiles, floor: F.rubber, ceil: C.strips, back: B.lockers, rows: [R.walkers, R.none, R.none], bays: [2, 3], depth: 7, night: 0.2, accent: '#2f6fe8' }),
  hearth: r({ wall: W.wood, floor: F.carpet, ceil: C.bulbs, back: B.fireplace, rows: [R.lounge, R.lounge, R.walkers], bays: [3, 4], depth: 8, night: 0.9, accent: '#6a2a2a' }),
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

let tex: THREE.DataTexture | null = null;
/** the recipes as a float texture: a row per kind, seven RGBA texels of parameters */
export function bigRoomTexture() {
  if (tex) return tex;
  const n = RECIPE_NAMES.length + 1, w = 8, a = new Float32Array(w * n * 4);
  const col = (h: string) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
  RECIPE_NAMES.forEach((name, i) => {
    const q = RECIPES[name], o = (i + 1) * w * 4;
    const mix = (q.mix ?? []).map(bigIndex);
    const v = [
      q.wall, q.floor, q.ceil, q.back,
      ...q.rows, 0,
      ...col(q.paint), q.night,
      ...col(q.accent), q.dress,
      q.bays[0], q.bays[1], q.storeys[0], q.storeys[1],
      q.depth, q.upper ? bigIndex(q.upper) : 0, q.mixP ?? 0, q.vary ?? 0.15,
      mix[0] ?? 0, mix[1] ?? 0, mix[2] ?? 0, 0,
      0, 0, 0, 0,
    ];
    a.set(v, o);
  });
  tex = new THREE.DataTexture(a, w, n, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

const defs = (pre: string, o: Record<string, number>) => Object.entries(o).map(([k, v]) => `#define ${pre}_${k} ${v.toFixed(1)}`).join('\n');
/** the big rooms' shader code, with the kit's names defined to match the recipes */
export const BIG_DECL = [defs('W', W), defs('F', F), defs('C', C), defs('B', B), defs('R', R), defs('D', D), BIG_GLSL, BIG_BACK, BIG_ROWS].join('\n');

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
