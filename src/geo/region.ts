// Regional character: what the houses, cars and animals of a place tend to look like. Worked out
// from the coordinates alone (coarse boxes, no lookups), so it's instant and the same for everyone.
// These are broad strokes for a cartoon city, not a survey.

import type { LatLon } from './project';

export type RegionId =
  | 'na' | 'latam' | 'uk' | 'nordic' | 'eu' | 'med' | 'mena' | 'africa'
  | 'south_asia' | 'se_asia' | 'japan' | 'east_asia' | 'oceania';

export type HouseStyle = 'siding' | 'render' | 'brick' | 'timber' | 'panel';
export type RoofKind = 'tiles' | 'tin';

export interface Region {
  id: RegionId;
  // ---- architecture
  /** wall finishes for houses, with weights */
  houseStyles: [HouseStyle, number][];
  /** wall colours for painted houses (brick ignores them) */
  houseTints: string[];
  /** wall colours for apartment blocks and shops */
  flatTints: string[];
  roofTints: string[];
  roofKinds: [RoofKind, number][];
  /** roof rise per metre of half-width: low tropical tin to steep northern gables */
  pitch: [number, number];
  /** how often a long house gets a gable rather than a hip */
  gable: number;
  /** share of houses with flat roofs (courtyard and concrete-block regions) */
  flatHouses: number;
  // ---- vehicles
  /** fleet mix by vehicle type id */
  fleet: Record<string, number>;
  carPaint: number[];
  taxiPaint: number[];
  busPaint: number[];
  // ---- animals (species ids from fauna.ts)
  fauna: string[];
}

// shared palettes
const PASTEL = ['#fff1c9', '#ffd9b0', '#c9e8ff', '#ffcfe0', '#cdf3d2', '#e2d4ff', '#fff6e0', '#ffc9a8', '#bff0e8', '#f6f0b8', '#d6e0ff', '#ffb8b8', '#ffe08a'];
const WHITEWASH = ['#ffffff', '#fbf6ea', '#f6ecd6', '#fff3dc', '#f2e6cf', '#ffe9c4', '#e9f2ff'];
const GREY_CARS = [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0x2a2838, 0x7a8ca8];
const BRIGHT_CARS = [0xff3b4e, 0x2f8bff, 0x8fd0ff, 0xffd24a, 0x3cd38a, 0xa75cff, 0xff8a3c, 0xff7ac0];

const R = (id: RegionId, r: Omit<Region, 'id'>): Region => ({ id, ...r });

export const REGIONS: Record<RegionId, Region> = {
  na: R('na', {
    houseStyles: [['siding', 6], ['brick', 2], ['render', 1]],
    houseTints: ['#fff6e6', '#f6ead0', '#cfe0f0', '#f6e7a8', '#d7e8c8', '#ececf2', '#c9d8e8', '#ffffff', '#e6d6f0', '#f2d0c4'],
    flatTints: PASTEL, roofTints: ['#4a4a55', '#5c5048', '#3a3a44', '#6b5a4a', '#3e5a4a', '#7a6a5a', '#8a3a3a'], roofKinds: [['tiles', 1]],
    pitch: [0.45, 0.7], gable: 0.7, flatHouses: 0,
    fleet: { sedan: 0.28, suv: 0.25, pickup: 0.18, hatch: 0.05, van: 0.08, taxi: 0.06, bus: 0.05 },
    carPaint: [...GREY_CARS, 0xd8323c, 0x2f63d8, 0x3a4a6a, 0x8a1c2c], taxiPaint: [0xffd23a], busPaint: [0xffc21a, 0xf6f6f2, 0x2f63d8],
    fauna: ['pigeon', 'squirrel', 'goose', 'duck', 'deer', 'crow', 'cow'],
  }),
  latam: R('latam', {
    houseStyles: [['render', 1]],
    houseTints: ['#ff9ac8', '#7fd8ff', '#ffd24a', '#a8f0b0', '#ffb070', '#c2a3ff', '#ffffff', '#ff7a7a', '#5ce1e6'],
    flatTints: ['#ffd9b0', '#ffcfe0', '#c9e8ff', '#fff1c9', '#cdf3d2', '#ffffff', '#ffb8b8'], roofTints: ['#c8553d', '#d0683f', '#b5442f', '#8a8a96'], roofKinds: [['tiles', 2], ['tin', 1]],
    pitch: [0.3, 0.45], gable: 0.5, flatHouses: 0.5,
    fleet: { hatch: 0.3, sedan: 0.24, pickup: 0.1, van: 0.1, taxi: 0.12, bus: 0.08, scooter: 0.06 },
    carPaint: [...GREY_CARS, ...BRIGHT_CARS.slice(0, 4)], taxiPaint: [0xffd23a, 0xf6f6f2, 0x3cd38a, 0xff7ac0], busPaint: [0x3cd38a, 0xff5a5a, 0x2fb0ff, 0xffd24a],
    fauna: ['pigeon', 'dog', 'capybara', 'parrot', 'vulture', 'chicken'],
  }),
  uk: R('uk', {
    houseStyles: [['brick', 5], ['render', 3]],
    houseTints: ['#ffffff', '#f6ecd6', '#fff3dc', '#e9f2ff', '#f2e6cf', '#d7e8c8', '#ffe9c4'],
    flatTints: ['#f2e6cf', '#e8dccb', '#d9d2e8', '#ffffff', '#cfe3e0', '#f6e7a8'], roofTints: ['#4a4e5e', '#5a5f6e', '#3e4250', '#8a4a3a', '#7a3b2e'], roofKinds: [['tiles', 1]],
    pitch: [0.6, 0.85], gable: 0.65, flatHouses: 0,
    fleet: { hatch: 0.35, sedan: 0.24, suv: 0.1, van: 0.12, cab: 0.09, bus: 0.07 },
    carPaint: [...GREY_CARS, 0x2f63d8, 0xd8323c, 0x3a5a3a], taxiPaint: [0x1c1828, 0x1c1828, 0xf6f6f2], busPaint: [0xe0202a],
    fauna: ['pigeon', 'squirrel', 'duck', 'swan', 'fox', 'rabbit', 'gull', 'sheep'],
  }),
  nordic: R('nordic', {
    houseStyles: [['timber', 5], ['render', 1]],
    houseTints: ['#a8322d', '#a8322d', '#e0a93a', '#ffffff', '#c9d8e8', '#3e6e5a', '#f6e7a8'],
    flatTints: ['#e0a93a', '#f2e6cf', '#ffffff', '#c9d8e8', '#d98a5a', '#f6e7a8'], roofTints: ['#2a2a33', '#3a3a48', '#8a2a2a', '#4a4e5e'], roofKinds: [['tiles', 1], ['tin', 1]],
    pitch: [0.8, 1.1], gable: 0.85, flatHouses: 0,
    fleet: { sedan: 0.32, hatch: 0.3, suv: 0.12, van: 0.12, taxi: 0.06, bus: 0.08 },
    carPaint: GREY_CARS, taxiPaint: [0xf6f6f2, 0x2a2838], busPaint: [0xe0202a, 0x2f63d8, 0x3cd38a],
    fauna: ['pigeon', 'duck', 'swan', 'moose', 'squirrel', 'gull', 'crow'],
  }),
  eu: R('eu', {
    houseStyles: [['render', 4], ['brick', 2], ['siding', 1]],
    houseTints: ['#fff6e6', '#f6ead0', '#ffffff', '#f6e7a8', '#f2d0c4', '#ececf2', '#ffe9c4', '#d7e8c8'],
    flatTints: PASTEL, roofTints: ['#b5442f', '#c8553d', '#3a3a48', '#8a3a2a', '#a0522d', '#4a4e5e'], roofKinds: [['tiles', 1]],
    pitch: [0.7, 1.0], gable: 0.6, flatHouses: 0.05,
    fleet: { hatch: 0.4, sedan: 0.24, suv: 0.1, van: 0.12, taxi: 0.06, bus: 0.06, scooter: 0.02 },
    carPaint: [...GREY_CARS, 0x2f63d8, 0xd8323c], taxiPaint: [0xf2e6c0, 0x2a2838, 0xf6f6f2], busPaint: [0xffd24a, 0xf6f6f2, 0x2f8bff, 0xe0202a],
    fauna: ['pigeon', 'squirrel', 'duck', 'swan', 'rabbit', 'deer', 'fox', 'crow', 'cow'],
  }),
  med: R('med', {
    houseStyles: [['render', 1]],
    houseTints: WHITEWASH.concat(['#f6c87a', '#f2b08a']),
    flatTints: ['#fff3dc', '#f6e0b0', '#f2c89a', '#ffffff', '#f6d6b8', '#e8d0a0'], roofTints: ['#d0683f', '#c8553d', '#d9773a', '#b5442f'], roofKinds: [['tiles', 1]],
    pitch: [0.3, 0.45], gable: 0.4, flatHouses: 0.25,
    fleet: { hatch: 0.45, sedan: 0.18, van: 0.1, suv: 0.05, taxi: 0.08, bus: 0.05, scooter: 0.09 },
    carPaint: [...GREY_CARS, 0x2f63d8, 0xd8323c, 0xffd24a], taxiPaint: [0xf6f6f2, 0xffd23a, 0x2a2838], busPaint: [0xf6f6f2, 0xff8a3c, 0x2f8bff],
    fauna: ['pigeon', 'cat', 'gull', 'goat', 'sheep', 'duck'],
  }),
  mena: R('mena', {
    houseStyles: [['render', 1]],
    houseTints: ['#f2e0bc', '#e8d0a0', '#f6e6c8', '#ffffff', '#e0c89a', '#f0d8b0'],
    flatTints: ['#f2e0bc', '#e8d0a0', '#f6e6c8', '#ffffff', '#e0c89a'], roofTints: ['#c8b090', '#b8a080'], roofKinds: [['tiles', 1]],
    pitch: [0.25, 0.35], gable: 0.4, flatHouses: 0.9,
    fleet: { sedan: 0.35, suv: 0.25, pickup: 0.1, hatch: 0.1, taxi: 0.1, bus: 0.05, van: 0.05 },
    carPaint: [0xf6f6f2, 0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0xe8d8b8], taxiPaint: [0xffd23a, 0xf6f6f2, 0xff8a3c], busPaint: [0xf6f6f2, 0x2f8bff],
    fauna: ['pigeon', 'cat', 'goat', 'camel', 'crow'],
  }),
  africa: R('africa', {
    houseStyles: [['render', 1]],
    houseTints: ['#f2e0bc', '#ffb070', '#7fd8ff', '#ffd24a', '#ffffff', '#a8f0b0', '#ff9ac8', '#e8a878'],
    flatTints: ['#f2e0bc', '#ffd9b0', '#ffffff', '#c9e8ff', '#ffcfe0', '#cdf3d2'], roofTints: ['#8a8a96', '#a03a2a', '#2f7a6a', '#3a6a9a', '#b0b0b8'], roofKinds: [['tin', 3], ['tiles', 1]],
    pitch: [0.25, 0.4], gable: 0.5, flatHouses: 0.35,
    fleet: { sedan: 0.24, hatch: 0.15, van: 0.25, pickup: 0.15, suv: 0.1, bus: 0.06, scooter: 0.05 },
    carPaint: [...GREY_CARS, 0xd8323c, 0x2f63d8], taxiPaint: [0xffd23a], busPaint: [0xffd24a, 0x3cd38a, 0xf6f6f2],
    fauna: ['pigeon', 'goat', 'chicken', 'ibis', 'dog', 'monkey'],
  }),
  south_asia: R('south_asia', {
    houseStyles: [['render', 1]],
    houseTints: ['#ffb070', '#7fd8ff', '#ffd24a', '#ff9ac8', '#a8f0b0', '#ffffff', '#c2a3ff', '#5ce1e6', '#f2e0bc'],
    flatTints: ['#f2e0bc', '#ffd9b0', '#ffffff', '#c9e8ff', '#ffcfe0', '#fff1c9'], roofTints: ['#8a8a96', '#a03a2a', '#2f7a6a', '#c8553d'], roofKinds: [['tin', 2], ['tiles', 1]],
    pitch: [0.25, 0.4], gable: 0.5, flatHouses: 0.7,
    fleet: { tuktuk: 0.3, scooter: 0.25, hatch: 0.2, sedan: 0.1, bus: 0.08, van: 0.07 },
    carPaint: [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xd8323c, 0x2f63d8, 0x2a2838], taxiPaint: [0x1c1828], busPaint: [0xd8323c, 0x2f8bff, 0x3cd38a],
    fauna: ['pigeon', 'cow', 'dog', 'monkey', 'crow', 'goat'],
  }),
  se_asia: R('se_asia', {
    houseStyles: [['render', 3], ['panel', 1]],
    houseTints: ['#ffffff', '#ffd9b0', '#c9e8ff', '#fff1c9', '#ffcfe0', '#cdf3d2', '#ffb070', '#5ce1e6'],
    flatTints: ['#ffffff', '#fff1c9', '#ffd9b0', '#c9e8ff', '#ffcfe0', '#f2e0bc'], roofTints: ['#8a8a96', '#a03a2a', '#2f7a6a', '#3a6a9a', '#c8553d'], roofKinds: [['tin', 2], ['tiles', 1]],
    pitch: [0.3, 0.45], gable: 0.5, flatHouses: 0.3,
    fleet: { scooter: 0.35, hatch: 0.15, sedan: 0.14, tuktuk: 0.1, van: 0.1, taxi: 0.08, bus: 0.04, pickup: 0.04 },
    carPaint: [...GREY_CARS, 0xd8323c, 0x2f63d8], taxiPaint: [0xff7ac0, 0x2f8bff, 0x3cd38a, 0xffd23a], busPaint: [0x2f8bff, 0xff5a5a, 0xf6f6f2],
    fauna: ['pigeon', 'dog', 'chicken', 'monkey', 'lizard', 'buffalo', 'crow'],
  }),
  japan: R('japan', {
    houseStyles: [['panel', 4], ['siding', 1], ['render', 1]],
    houseTints: ['#ffffff', '#f2efe8', '#e8e4dc', '#dcd8d0', '#f0e8d8', '#e0e4ea', '#c8c4bc'],
    flatTints: ['#ffffff', '#f2efe8', '#e8e4dc', '#e0e4ea', '#f0e8d8', '#ffe9c4', '#d6e0ff'], roofTints: ['#4a5060', '#3a4050', '#2f4a6a', '#5a6070', '#6a4a3a', '#3a3a44'], roofKinds: [['tiles', 3], ['tin', 1]],
    pitch: [0.45, 0.6], gable: 0.4, flatHouses: 0.1,
    fleet: { kei: 0.34, hatch: 0.2, sedan: 0.18, van: 0.1, taxi: 0.12, bus: 0.06 },
    carPaint: [0xf6f6f2, 0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0x2a2838, 0x8fd0ff, 0xfff1c8, 0xff9ac8], taxiPaint: [0x2a2838, 0x2a5a3a, 0xffd23a, 0xff8a3c, 0xf6f6f2], busPaint: [0xf6f6f2, 0x3cd38a, 0x2f8bff],
    fauna: ['pigeon', 'crow', 'cat', 'duck', 'sika', 'macaque'],
  }),
  east_asia: R('east_asia', {
    houseStyles: [['render', 2], ['panel', 1], ['brick', 1]],
    houseTints: ['#ffffff', '#f2efe8', '#e8e4dc', '#f0e8d8', '#ffe9c4', '#e0e4ea'],
    flatTints: ['#ffffff', '#f2efe8', '#e8e4dc', '#e0e4ea', '#f0e8d8', '#ffd9b0'], roofTints: ['#4a5060', '#3a4050', '#2f4a6a', '#8a3a3a', '#3e6e5a'], roofKinds: [['tiles', 1]],
    pitch: [0.45, 0.6], gable: 0.5, flatHouses: 0.3,
    fleet: { sedan: 0.34, suv: 0.15, hatch: 0.15, van: 0.1, taxi: 0.1, bus: 0.08, scooter: 0.08 },
    carPaint: GREY_CARS, taxiPaint: [0xffd23a, 0x3cd38a, 0x2f8bff, 0xff8a3c], busPaint: [0x3cd38a, 0x2f8bff, 0xf6f6f2],
    fauna: ['pigeon', 'cat', 'duck', 'crow', 'dog'],
  }),
  oceania: R('oceania', {
    houseStyles: [['brick', 3], ['siding', 2], ['render', 2]],
    houseTints: ['#fff6e6', '#ffffff', '#f6ead0', '#cfe0f0', '#d7e8c8', '#ececf2', '#f6e7a8'],
    flatTints: PASTEL, roofTints: ['#3a3f4a', '#6a7a6a', '#8a8a80', '#b5442f', '#2f3a4a', '#c8553d'], roofKinds: [['tin', 2], ['tiles', 1]],
    pitch: [0.35, 0.5], gable: 0.3, flatHouses: 0,
    fleet: { sedan: 0.25, suv: 0.25, pickup: 0.2, hatch: 0.15, van: 0.07, taxi: 0.04, bus: 0.04 },
    carPaint: [...GREY_CARS, 0x2f63d8, 0xd8323c], taxiPaint: [0xf6f6f2, 0xffd23a], busPaint: [0xf6f6f2, 0x3cd38a, 0x2f8bff],
    fauna: ['ibis', 'cockatoo', 'kangaroo', 'magpie', 'sheep', 'duck', 'gull'],
  }),
};

const inBox = (ll: LatLon, s: number, w: number, n: number, e: number) => ll.lat >= s && ll.lat <= n && ll.lon >= w && ll.lon <= e;

export function regionOf(ll: LatLon): Region {
  const { lat, lon } = ll;
  const id = ((): RegionId => {
    // the Americas
    if (lon < -30) {
      if (lat > 49 || (lat > 31.3 && lon <= -100) || (lat > 25.9 && lon > -100) || (lon > -87.7 && lat > 24.4 && lat < 31)) {
        if (lat < 24.4 && lon > -85) return 'latam'; // Caribbean
        return 'na';
      }
      return 'latam';
    }
    // Europe
    if (inBox(ll, 49.8, -10.7, 60.9, 1.8) && !(lat < 51.2 && lon > 1.4)) return 'uk';
    if (inBox(ll, 63, -24.6, 66.6, -13)) return 'nordic'; // Iceland
    if (inBox(ll, 54.5, 4.5, 71.5, 31.6) && !(lat < 57.8 && lon > 15.2 && lon < 21) && !(lat < 54.9 && lon < 8)) return 'nordic';
    if ((inBox(ll, 35, -9.6, 44.5, 28) && !inBox(ll, 41.5, 19, 44.5, 28)) || inBox(ll, 35.8, 26, 42.1, 45)) return 'med';
    if (inBox(ll, 35, -10.7, 72, 45)) return 'eu';
    if (inBox(ll, 41, 45, 75, 180)) return 'eu'; // Russia and the Caucasus, broadly
    // Asia
    if (inBox(ll, 24, 122.9, 46, 146) && !(lon < 130.9 && lat > 34.4)) return 'japan';
    if (inBox(ll, 5, 60.5, 37, 92.5) && !(lat > 28.6 && lon > 88)) return 'south_asia';
    if (inBox(ll, -11, 92.5, 28.6, 141) && !(lat > 21.5 && lon > 108)) return 'se_asia';
    if (inBox(ll, 18, 73, 54, 135)) return 'east_asia';
    // Middle East, Africa, Oceania
    if (inBox(ll, 12, -17.5, 41, 63)) return 'mena';
    if (inBox(ll, -35, -18, 12, 52)) return 'africa';
    if (inBox(ll, -48, 112, -10, 179.9)) return 'oceania';
    if (lon < -150 || lon > 150) return 'oceania'; // Pacific islands
    return 'eu';
  })();
  return REGIONS[id];
}

/** Weighted pick from [value, weight] pairs with a 0..1 random number. */
export function pickWeighted<T>(pairs: [T, number][], r: number): T {
  const total = pairs.reduce((s, p) => s + p[1], 0);
  let x = r * total;
  for (const [v, w] of pairs) { x -= w; if (x <= 0) return v; }
  return pairs[pairs.length - 1][0];
}

/** The region for a map centre. `?region=<id>` in the URL overrides it (for comparing styles). */
export function regionAt(lat: number, lon: number): Region {
  const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('region') : null;
  if (forced && forced in REGIONS) return REGIONS[forced as RegionId];
  return regionOf({ lat, lon });
}
