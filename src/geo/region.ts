// Regional character: what the houses, cars and animals of a place tend to look like. Thirteen
// broad families (the ids the rest of the game keys on) and, inside them, finer profiles picked by
// country (src/geo/country.ts): Moscow's green tin roofs and yellow taxis, Cairo's bare red brick,
// Nairobi's matatus. Near a border the two sides are blended. Before the country grid has loaded
// (and in the tools) the families come from coarse lat/lon boxes. Broad strokes for a cartoon
// city, not a survey.

import type { LatLon } from './project';
import { countriesNear, countryAt } from './country';

export type RegionId =
  | 'na' | 'latam' | 'uk' | 'nordic' | 'eu' | 'med' | 'mena' | 'africa'
  | 'south_asia' | 'se_asia' | 'japan' | 'east_asia' | 'oceania';

export type HouseStyle = 'siding' | 'render' | 'brick' | 'timber' | 'panel';
export type RoofKind = 'tiles' | 'tin';

export interface Region {
  /** the broad family (what music, sports, gatherings and so on key on) */
  id: RegionId;
  /** the finer profile within it (a family's own id when there's none), and its name */
  sub: string;
  label: string;
  // ---- architecture
  /** wall finishes for houses, with weights */
  houseStyles: [HouseStyle, number][];
  /** wall colours for painted houses (brick ignores them) */
  houseTints: string[];
  /** wall colours for apartment blocks and shops */
  flatTints: string[];
  /** apartment-block designs, commonest first (src/render/facades.ts FLATS_BY_REGION when not set) */
  flats?: ('modern' | 'walkup' | 'block' | 'haussmann' | 'stucco' | 'deco' | 'canal')[];
  /** narrow terraced houses with their gable on the street (stepped parapets, steep roofs): the Low Countries */
  gableFronts?: boolean;
  roofTints: string[];
  roofKinds: [RoofKind, number][];
  /** roof rise per metre of half-width: low tropical tin to steep northern gables */
  pitch: [number, number];
  /** how often a long house gets a gable rather than a hip */
  gable: number;
  /** share of houses with flat roofs (courtyard and concrete-block regions) */
  flatHouses: number;
  /** share of low apartment blocks (up to about six floors) under a pitched roof, as in most of Europe */
  pitchedFlats?: number;
  // ---- vehicles
  /** fleet mix by vehicle type id */
  fleet: Record<string, number>;
  carPaint: number[];
  taxiPaint: number[];
  busPaint: number[];
  /** minibuses and vans, where they're a livery of their own (matatus, danfos); else car paint */
  vanPaint?: number[];
  // ---- animals (species ids from fauna.ts)
  fauna: string[];
}

// shared palettes
const PASTEL = ['#fff1c9', '#ffd9b0', '#c9e8ff', '#ffcfe0', '#cdf3d2', '#e2d4ff', '#fff6e0', '#ffc9a8', '#bff0e8', '#f6f0b8', '#d6e0ff', '#ffb8b8', '#ffe08a'];
const WHITEWASH = ['#ffffff', '#fbf6ea', '#f6ecd6', '#fff3dc', '#f2e6cf', '#ffe9c4', '#e9f2ff'];
const GREY_CARS = [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0x2a2838, 0x7a8ca8];
const BRIGHT_CARS = [0xff3b4e, 0x2f8bff, 0x8fd0ff, 0xffd24a, 0x3cd38a, 0xa75cff, 0xff8a3c, 0xff7ac0];

const FAMILY_LABEL: Record<RegionId, string> = {
  na: 'North America', latam: 'Latin America', uk: 'Britain & Ireland', nordic: 'Nordics', eu: 'Europe', med: 'Mediterranean',
  mena: 'Middle East & North Africa', africa: 'Africa', south_asia: 'South Asia', se_asia: 'Southeast Asia', japan: 'Japan', east_asia: 'East Asia', oceania: 'Oceania',
};
const R = (id: RegionId, r: Omit<Region, 'id' | 'sub' | 'label'>): Region => ({ id, sub: id, label: FAMILY_LABEL[id], ...r });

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
    pitchedFlats: 0.45,
    houseStyles: [['brick', 5], ['render', 3]],
    houseTints: ['#ffffff', '#f6ecd6', '#fff3dc', '#e9f2ff', '#f2e6cf', '#d7e8c8', '#ffe9c4'],
    flatTints: ['#f2e6cf', '#e8dccb', '#d9d2e8', '#ffffff', '#cfe3e0', '#f6e7a8'], roofTints: ['#4a4e5e', '#5a5f6e', '#3e4250', '#8a4a3a', '#7a3b2e'], roofKinds: [['tiles', 1]],
    pitch: [0.6, 0.85], gable: 0.65, flatHouses: 0,
    fleet: { hatch: 0.35, sedan: 0.24, suv: 0.1, van: 0.12, cab: 0.09, bus: 0.07 },
    carPaint: [...GREY_CARS, 0x2f63d8, 0xd8323c, 0x3a5a3a], taxiPaint: [0x1c1828, 0x1c1828, 0xf6f6f2], busPaint: [0xe0202a],
    fauna: ['pigeon', 'squirrel', 'duck', 'swan', 'fox', 'rabbit', 'gull', 'sheep'],
  }),
  nordic: R('nordic', {
    pitchedFlats: 0.6,
    houseStyles: [['timber', 5], ['render', 1]],
    houseTints: ['#a8322d', '#a8322d', '#e0a93a', '#ffffff', '#c9d8e8', '#3e6e5a', '#f6e7a8'],
    flatTints: ['#e0a93a', '#f2e6cf', '#ffffff', '#c9d8e8', '#d98a5a', '#f6e7a8'], roofTints: ['#2a2a33', '#3a3a48', '#8a2a2a', '#4a4e5e'], roofKinds: [['tiles', 1], ['tin', 1]],
    pitch: [0.8, 1.1], gable: 0.85, flatHouses: 0,
    fleet: { sedan: 0.32, hatch: 0.3, suv: 0.12, van: 0.12, taxi: 0.06, bus: 0.08 },
    carPaint: GREY_CARS, taxiPaint: [0xf6f6f2, 0x2a2838], busPaint: [0xe0202a, 0x2f63d8, 0x3cd38a],
    fauna: ['pigeon', 'duck', 'swan', 'moose', 'squirrel', 'gull', 'crow'],
  }),
  eu: R('eu', {
    pitchedFlats: 0.65,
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

/** the family from coarse boxes (no lookups: the fallback, and what the tools use) */
export function boxRegion(ll: LatLon): Region {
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


// ---- finer profiles, by country: each overrides its family's fields
type Over = Partial<Omit<Region, 'id' | 'sub' | 'label'>>;
const SUBS: Record<string, { family: RegionId; label: string; o: Over }> = {
  // North America
  us: { family: 'na', label: 'United States', o: {} },
  ca: { family: 'na', label: 'Canada', o: {
    houseStyles: [['siding', 4], ['brick', 3], ['render', 1]], taxiPaint: [0xf6f6f2, 0xffd23a, 0x2a2838, 0x2f63d8], busPaint: [0xd8323c, 0xf6f6f2, 0x2f63d8],
    fauna: ['pigeon', 'squirrel', 'goose', 'duck', 'crow', 'deer', 'moose', 'rabbit'] } },
  // Latin America
  mx: { family: 'latam', label: 'Mexico & Central America', o: {
    houseTints: ['#ff9ac8', '#7fd8ff', '#ffd24a', '#a8f0b0', '#ffb070', '#c2a3ff', '#ffffff', '#e8634a', '#5ce1e6', '#f2c48a'],
    fleet: { hatch: 0.26, sedan: 0.26, pickup: 0.14, van: 0.1, taxi: 0.12, bus: 0.08, scooter: 0.04 },
    taxiPaint: [0xff7ac0, 0xf6f6f2, 0xd8323c, 0xffd23a], busPaint: [0x3cd38a, 0xff5a5a, 0xf6f6f2, 0xffd24a],
    fauna: ['pigeon', 'dog', 'cat', 'chicken', 'vulture', 'lizard'] } },
  caribbean: { family: 'latam', label: 'Caribbean', o: {
    houseTints: ['#ff9ac8', '#7fd8ff', '#ffd24a', '#a8f0b0', '#ffb070', '#5ce1e6', '#c2a3ff', '#ff7a7a', '#ffffff'], roofKinds: [['tin', 3], ['tiles', 1]],
    fleet: { sedan: 0.34, hatch: 0.2, van: 0.12, pickup: 0.08, taxi: 0.12, bus: 0.06, scooter: 0.08 },
    carPaint: [...BRIGHT_CARS, 0xf6f6f2, 0x8fd0ff, 0x3a4a6a], taxiPaint: [0xffd23a, 0xf6f6f2, 0x8fd0ff], busPaint: [0xffd24a, 0x2fb0ff, 0xf6f6f2],
    fauna: ['chicken', 'dog', 'cat', 'goat', 'lizard', 'pigeon', 'parrot'] } },
  andes: { family: 'latam', label: 'Andes', o: {
    // self-built houses in bare red brick on the hills round Bogotá, Lima and La Paz
    houseStyles: [['brick', 3], ['render', 2]], flatHouses: 0.7,
    fleet: { hatch: 0.28, sedan: 0.22, suv: 0.08, van: 0.14, taxi: 0.16, bus: 0.1, scooter: 0.02 },
    taxiPaint: [0xffd23a, 0xffd23a, 0xf6f6f2], busPaint: [0xff5a5a, 0x3cd38a, 0x2fb0ff, 0xffd24a, 0xf6f6f2],
    fauna: ['pigeon', 'dog', 'chicken', 'vulture', 'parrot', 'sheep'] } },
  brazil: { family: 'latam', label: 'Brazil', o: {
    houseTints: ['#ffffff', '#ffd24a', '#7fd8ff', '#ff9ac8', '#a8f0b0', '#ffb070', '#f2e0bc', '#5ce1e6'],
    flatTints: ['#ffffff', '#f2efe8', '#ffd9b0', '#c9e8ff', '#fff1c9', '#e0e4ea', '#cdf3d2'],
    fleet: { hatch: 0.34, sedan: 0.22, suv: 0.12, pickup: 0.06, van: 0.06, taxi: 0.1, bus: 0.06, scooter: 0.04 },
    carPaint: [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0x2a2838, 0xd8323c], taxiPaint: [0xffd23a, 0xf6f6f2, 0xf6f6f2], busPaint: [0xf6f6f2, 0xffd24a, 0x3cd38a, 0x2fb0ff],
    fauna: ['pigeon', 'dog', 'parrot', 'capybara', 'monkey', 'vulture'] } },
  southcone: { family: 'latam', label: 'Southern Cone', o: {
    houseStyles: [['render', 3], ['brick', 2]], houseTints: ['#fff6e6', '#f6ead0', '#ffffff', '#f2d0c4', '#e8dccb', '#d7e8c8', '#ffe9c4', '#c9d8e8'],
    flatTints: PASTEL, roofTints: ['#b5442f', '#c8553d', '#4a4e5e', '#8a8a96'], roofKinds: [['tiles', 2], ['tin', 1]], pitch: [0.4, 0.6], flatHouses: 0.4,
    fleet: { hatch: 0.3, sedan: 0.28, suv: 0.1, pickup: 0.08, van: 0.08, taxi: 0.1, bus: 0.06 },
    carPaint: GREY_CARS, taxiPaint: [0xffd23a, 0x1c1828, 0x1c1828], busPaint: [0x2fb0ff, 0xff5a5a, 0xffd24a, 0x3cd38a, 0xff8a3c],
    fauna: ['pigeon', 'dog', 'cat', 'parrot', 'sheep', 'cow'] } },
  // Britain & Ireland
  gb: { family: 'uk', label: 'Britain', o: {} },
  ie: { family: 'uk', label: 'Ireland', o: { houseTints: ['#ffffff', '#ffd24a', '#7fd8ff', '#ff9ac8', '#a8f0b0', '#f6ecd6', '#ffb070', '#e9f2ff'], taxiPaint: [0xf6f6f2, 0x2a2838, 0x2f63d8], busPaint: [0xffd24a, 0x2f63d8] } },
  // Nordics
  nordic: { family: 'nordic', label: 'Nordics', o: {} },
  // Europe
  west: { family: 'eu', label: 'Western Europe', o: {
    // rendered Altbau and Alpine blocks with shutters, under steep roofs (no Paris, no fire escapes)
    flats: ['stucco', 'modern', 'block', 'stucco'], pitchedFlats: 0.75,
    roofTints: ['#8a3a2a', '#a0522d', '#3a3a48', '#4a4e5e', '#b5442f', '#5a5f6e'], taxiPaint: [0xf2e6c0, 0xf2e6c0, 0x2a2838, 0xf6f6f2], busPaint: [0xffd24a, 0xf6f6f2, 0xe0202a, 0x2f8bff] } },
  lowc: { family: 'eu', label: 'Low Countries', o: {
    // canal houses: dark brick, white window frames, steep gables on the street
    houseStyles: [['brick', 5], ['render', 1]], flats: ['canal', 'canal', 'modern', 'block'], gableFronts: true,
    flatTints: ['#ffffff', '#f6efe6', '#f2e6dc', '#ece4f0', '#fff4ec'],
    roofTints: ['#3a3a48', '#4a4e5e', '#8a3a2a', '#5a5f6e', '#2e3038'], taxiPaint: [0x2a2838, 0xf6f6f2], busPaint: [0xffd24a, 0xf6f6f2, 0xe0202a, 0x2f8bff] } },
  fr: { family: 'eu', label: 'France', o: {
    // cream limestone and grey zinc: Paris (no brick walk-ups with fire escapes)
    flats: ['haussmann', 'modern', 'stucco', 'block'], pitchedFlats: 0.15,
    houseTints: ['#efe4cc', '#f6ead0', '#ffffff', '#e8dcc0', '#f2d0c4', '#ececf2', '#ffe9c4'], flatTints: ['#efe4cc', '#e8dcc0', '#f2ead8', '#f6efe0', '#ddd2bc', '#ffffff'],
    roofTints: ['#6a7584', '#5a6372', '#7a8594', '#b5442f', '#4a4e5e'], taxiPaint: [0x2a2838, 0xf6f6f2, 0xc9ccd6], busPaint: [0x3cd38a, 0xf6f6f2, 0x2f8bff] } },
  ceu: { family: 'eu', label: 'Central Europe', o: {
    houseStyles: [['render', 4], ['panel', 1], ['brick', 1]], houseTints: ['#f6e7a8', '#fff6e6', '#f2d0c4', '#d7e8c8', '#c9d8e8', '#ffe9c4', '#f0c8a0', '#ffffff'],
    flatTints: ['#f6e7a8', '#ffe9c4', '#f2d0c4', '#d7e8c8', '#c9d8e8', '#e8dccb', '#f0c8a0', '#ececf2'], roofTints: ['#b5442f', '#c8553d', '#8a3a2a', '#4a4e5e', '#3a3a48'],
    fleet: { hatch: 0.42, sedan: 0.26, suv: 0.08, van: 0.1, taxi: 0.06, bus: 0.08 }, busPaint: [0xe0202a, 0xffd24a, 0x2f8bff, 0xf6f6f2], taxiPaint: [0xffd23a, 0xf6f6f2, 0x2a2838] } },
  balkans: { family: 'eu', label: 'Balkans', o: {
    houseStyles: [['render', 4], ['brick', 2], ['panel', 1]], houseTints: ['#fff6e6', '#f6ead0', '#ffe9c4', '#f2d0c4', '#ffffff', '#f6e7a8', '#d7e8c8'], roofKinds: [['tiles', 1]],
    pitch: [0.45, 0.65], flatHouses: 0.1, fleet: { hatch: 0.4, sedan: 0.28, suv: 0.08, van: 0.1, taxi: 0.08, bus: 0.06 },
    taxiPaint: [0xffd23a, 0xf6f6f2], busPaint: [0xf6f6f2, 0x2f8bff, 0xe0202a], fauna: ['pigeon', 'dog', 'cat', 'crow', 'goat', 'sheep', 'chicken'] } },
  ru: { family: 'eu', label: 'Eastern Europe & Russia', o: {
    // dacha timber and Soviet blocks; stucco in pale yellow, peach and powder blue; green tin roofs
    houseStyles: [['timber', 3], ['panel', 2], ['brick', 2], ['render', 1]], houseTints: ['#5a8ab8', '#6aa86a', '#e0c050', '#c9d8e8', '#f2e2a8', '#ffffff', '#c86a5a', '#e8d8b0'],
    flatTints: ['#f2e2a8', '#e8d8b0', '#f0c8a0', '#c8dcec', '#f0d0d0', '#ffffff', '#d8d4cc', '#e6e0d2'],
    roofTints: ['#3e7a5a', '#4a8a6a', '#4a4e5e', '#8a3a2a', '#a8acb4', '#2f5a4a'], roofKinds: [['tin', 3], ['tiles', 1]], pitch: [0.6, 0.9], gable: 0.7, flatHouses: 0.1,
    fleet: { sedan: 0.32, hatch: 0.2, suv: 0.18, van: 0.1, taxi: 0.1, bus: 0.1 },
    carPaint: [0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0x2a2838, 0x8a1c2c, 0x3a4a6a, 0x7a8ca8], taxiPaint: [0xffd23a], busPaint: [0xf6f6f2, 0xffd24a, 0x3cd38a], vanPaint: [0xf6f6f2, 0xffd24a, 0xc9ccd6],
    fauna: ['pigeon', 'crow', 'magpie', 'dog', 'cat', 'squirrel', 'duck'] } },
  caucasus: { family: 'eu', label: 'Caucasus', o: {
    houseStyles: [['render', 3], ['brick', 2], ['panel', 1]], houseTints: ['#f2e0bc', '#fff6e6', '#e8d0a0', '#ffffff', '#f2d0c4', '#d7e8c8'], roofKinds: [['tin', 2], ['tiles', 1]],
    pitch: [0.4, 0.6], fleet: { sedan: 0.4, hatch: 0.2, suv: 0.15, van: 0.1, taxi: 0.1, bus: 0.05 }, taxiPaint: [0xf6f6f2, 0xffd23a], busPaint: [0xffd24a, 0xf6f6f2],
    fauna: ['pigeon', 'dog', 'cat', 'crow', 'sheep', 'goat', 'cow'] } },
  // Mediterranean
  iberia: { family: 'med', label: 'Iberia', o: { taxiPaint: [0xf6f6f2, 0xf6f6f2, 0x2a2838, 0x3cd38a], busPaint: [0xe0202a, 0xf6f6f2, 0xffd24a, 0x2f8bff] } },
  italy: { family: 'med', label: 'Italy', o: {
    houseTints: ['#e8b070', '#d98a5a', '#f2d090', '#e8c8a0', '#c8705a', '#f6e0b0', '#fff3dc'], flatTints: ['#e8b070', '#f2d090', '#e8c8a0', '#d98a5a', '#f6d6b8', '#fff3dc', '#c8705a'],
    pitch: [0.3, 0.45], flatHouses: 0.15, fleet: { hatch: 0.5, sedan: 0.14, van: 0.1, suv: 0.06, taxi: 0.06, bus: 0.05, scooter: 0.09 },
    taxiPaint: [0xf6f6f2, 0xffd23a], busPaint: [0xff8a3c, 0xf6f6f2, 0xffd24a] } },
  gr: { family: 'med', label: 'Greece & Cyprus', o: { houseTints: WHITEWASH, taxiPaint: [0xffd23a, 0xf6f6f2], busPaint: [0xf6f6f2, 0x2f8bff, 0x3cd38a] } },
  tr: { family: 'med', label: 'Türkiye', o: {
    houseTints: ['#fff3dc', '#f6e0b0', '#f2c89a', '#ffffff', '#f6d6b8', '#e8d0a0', '#d7e8c8'], roofKinds: [['tiles', 1]], flatHouses: 0.3,
    fleet: { sedan: 0.3, hatch: 0.3, van: 0.12, suv: 0.06, taxi: 0.14, bus: 0.06, scooter: 0.02 }, taxiPaint: [0xffd23a], busPaint: [0xf6f6f2, 0x2f8bff, 0xe0202a],
    fauna: ['pigeon', 'cat', 'cat', 'gull', 'dog', 'crow'] } },
  // Middle East & North Africa
  gulf: { family: 'mena', label: 'Gulf', o: {
    houseTints: ['#f6e6c8', '#ffffff', '#f2e0bc', '#e8d0a0', '#efe4cc'], fleet: { suv: 0.36, sedan: 0.34, pickup: 0.1, taxi: 0.1, bus: 0.05, van: 0.05 },
    carPaint: [0xf6f6f2, 0xf6f6f2, 0xf6f6f2, 0xf6f6f2, 0xc9ccd6, 0xc9ccd6, 0x2a2838, 0xe8d8b8], taxiPaint: [0xf2e6c0, 0xf2e6c0, 0xff7ac0], busPaint: [0xf6f6f2, 0x2f8bff, 0xd8323c],
    fauna: ['pigeon', 'cat', 'camel', 'crow'] } },
  levant: { family: 'mena', label: 'Levant & Iran', o: {
    houseTints: ['#e8dcc0', '#efe4cc', '#f2e0bc', '#ffffff', '#ddd2bc', '#e8d0a0'], flatTints: ['#e8dcc0', '#efe4cc', '#f2e0bc', '#ffffff', '#ddd2bc'],
    fleet: { sedan: 0.36, hatch: 0.22, suv: 0.12, van: 0.08, taxi: 0.14, bus: 0.05, scooter: 0.03 }, taxiPaint: [0xffd23a, 0xf6f6f2], busPaint: [0xf6f6f2, 0x3cd38a] } },
  egypt: { family: 'mena', label: 'Egypt & Sudan', o: {
    // Cairo's sea of unfinished red brick, plastered sand-colour downtown
    houseStyles: [['brick', 3], ['render', 2]], flatTints: ['#e8d0a0', '#d8b888', '#f2e0bc', '#c89a70', '#e0c89a', '#ffffff'],
    fleet: { sedan: 0.34, hatch: 0.2, van: 0.12, taxi: 0.14, bus: 0.06, tuktuk: 0.1, scooter: 0.04 }, taxiPaint: [0xf6f6f2, 0x2a2838], busPaint: [0xf6f6f2, 0x2f8bff, 0xd8323c],
    fauna: ['pigeon', 'cat', 'dog', 'goat', 'crow', 'ibis'] } },
  maghreb: { family: 'mena', label: 'Maghreb', o: {
    houseTints: ['#e0a07a', '#d98a6a', '#f2e0bc', '#ffffff', '#e8c8a0', '#f6e6c8'], flatTints: ['#ffffff', '#f6e6c8', '#e0a07a', '#f2e0bc', '#e8d0a0'],
    fleet: { sedan: 0.3, hatch: 0.26, van: 0.1, taxi: 0.16, bus: 0.05, scooter: 0.13 }, taxiPaint: [0xe8d8b8, 0xd8323c, 0x2f8bff], busPaint: [0xf6f6f2, 0xff8a3c],
    fauna: ['pigeon', 'cat', 'dog', 'goat', 'camel', 'crow'] } },
  // Africa
  west_africa: { family: 'africa', label: 'West Africa', o: {
    fleet: { sedan: 0.22, hatch: 0.12, van: 0.28, pickup: 0.08, suv: 0.08, taxi: 0.08, bus: 0.04, scooter: 0.1 },
    taxiPaint: [0xffd23a], busPaint: [0xffd24a, 0xf6f6f2], vanPaint: [0xffd24a, 0xffd24a, 0xf6f6f2, 0x2f8bff] } },
  east_africa: { family: 'africa', label: 'East Africa', o: {
    // matatus: minibuses painted loud
    fleet: { sedan: 0.2, hatch: 0.14, van: 0.3, pickup: 0.1, suv: 0.1, bus: 0.06, tuktuk: 0.05, scooter: 0.05 },
    vanPaint: [0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xa75cff, 0xff8a3c, 0xf6f6f2], busPaint: [0x3cd38a, 0xff5a5a, 0xffd24a],
    fauna: ['pigeon', 'ibis', 'monkey', 'goat', 'chicken', 'crow', 'cow'] } },
  southern_africa: { family: 'africa', label: 'Southern Africa', o: {
    houseStyles: [['brick', 2], ['render', 3]], houseTints: ['#fff6e6', '#f2e0bc', '#ffffff', '#f6ead0', '#ffd9b0', '#cfe0f0'],
    fleet: { sedan: 0.26, hatch: 0.2, van: 0.22, pickup: 0.16, suv: 0.1, bus: 0.06 }, vanPaint: [0xf6f6f2, 0xf6f6f2, 0xf6f6f2, 0xc9ccd6], busPaint: [0xffd24a, 0x2f8bff, 0xf6f6f2],
    fauna: ['pigeon', 'ibis', 'dog', 'goat', 'crow', 'monkey'] } },
  // South Asia
  india: { family: 'south_asia', label: 'India', o: { taxiPaint: [0x1c1828, 0xffd23a, 0xf6f6f2], busPaint: [0xd8323c, 0x2f8bff, 0x3cd38a, 0xff8a3c] } },
  south_asia: { family: 'south_asia', label: 'South Asia', o: {} },
  // Southeast Asia
  sg: { family: 'se_asia', label: 'Singapore', o: {
    // tidy HDB blocks in bright pastels, few scooters, lots of taxis
    flatTints: ['#ffffff', '#fff1c9', '#cdf3d2', '#c9e8ff', '#ffcfe0', '#ffd9b0', '#e2d4ff'], fleet: { sedan: 0.4, hatch: 0.1, suv: 0.12, van: 0.1, taxi: 0.18, bus: 0.08, scooter: 0.02 },
    carPaint: GREY_CARS, taxiPaint: [0x2f8bff, 0xffd23a, 0x1c1828, 0xf6f6f2], busPaint: [0x3cd38a, 0xd8323c, 0xf6f6f2], fauna: ['pigeon', 'crow', 'lizard', 'monkey', 'cat'] } },
  th: { family: 'se_asia', label: 'Thailand', o: {} },
  vn: { family: 'se_asia', label: 'Vietnam & Indochina', o: {
    houseTints: ['#ffd24a', '#ffffff', '#ffd9b0', '#c9e8ff', '#cdf3d2', '#ffb070', '#fff1c9'], fleet: { scooter: 0.6, hatch: 0.1, sedan: 0.12, van: 0.06, taxi: 0.06, bus: 0.04, pickup: 0.02 },
    taxiPaint: [0xf6f6f2, 0x3cd38a, 0x2f8bff], busPaint: [0x3cd38a, 0xffd24a, 0xf6f6f2] } },
  island_sea: { family: 'se_asia', label: 'Malaysia, Indonesia & Philippines', o: {
    fleet: { scooter: 0.32, hatch: 0.18, sedan: 0.16, van: 0.12, taxi: 0.08, bus: 0.06, pickup: 0.04, tuktuk: 0.04 } } },
  // East Asia
  cn: { family: 'east_asia', label: 'China', o: {
    flatTints: ['#f2efe8', '#e8e4dc', '#e0e4ea', '#ffffff', '#f0e8d8', '#d8d4cc'], fleet: { sedan: 0.38, suv: 0.18, hatch: 0.1, van: 0.08, taxi: 0.1, bus: 0.08, scooter: 0.08 },
    taxiPaint: [0xffd23a, 0x3cd38a, 0x2f8bff, 0xf6f6f2], busPaint: [0x3cd38a, 0x2f8bff, 0xf6f6f2, 0xd8323c] } },
  hk: { family: 'east_asia', label: 'Hong Kong & Macau', o: {
    flatTints: ['#f2efe8', '#ffd9b0', '#c9e8ff', '#ffcfe0', '#fff1c9', '#e0e4ea', '#cdf3d2'], fleet: { sedan: 0.3, van: 0.14, taxi: 0.3, bus: 0.16, suv: 0.06, hatch: 0.04 },
    taxiPaint: [0xd8261e, 0xd8261e, 0xd8261e, 0x3cd38a, 0x2f8bff], busPaint: [0xd8323c, 0xf6f6f2, 0xffd24a] } },
  tw: { family: 'east_asia', label: 'Taiwan', o: {
    fleet: { scooter: 0.32, sedan: 0.24, hatch: 0.12, suv: 0.08, van: 0.06, taxi: 0.12, bus: 0.06 }, taxiPaint: [0xffd23a], busPaint: [0xf6f6f2, 0x2f8bff, 0x3cd38a] } },
  kr: { family: 'east_asia', label: 'Korea', o: {
    flatTints: ['#ffffff', '#f2efe8', '#e8e4dc', '#e0e4ea', '#f0e8d8'], fleet: { sedan: 0.36, suv: 0.2, hatch: 0.1, van: 0.1, taxi: 0.14, bus: 0.08, scooter: 0.02 },
    taxiPaint: [0xff8a3c, 0xc9ccd6, 0xf6f6f2, 0x2a2838], busPaint: [0x3cd38a, 0x2f8bff, 0xd8323c] } },
  mn: { family: 'east_asia', label: 'Mongolia', o: { fleet: { suv: 0.3, sedan: 0.34, hatch: 0.1, van: 0.1, taxi: 0.08, bus: 0.08 }, fauna: ['pigeon', 'crow', 'dog', 'sheep', 'goat', 'cow'] } },
  jp: { family: 'japan', label: 'Japan', o: {} },
  // Oceania
  au: { family: 'oceania', label: 'Australia', o: {} },
  nz: { family: 'oceania', label: 'New Zealand', o: {
    // weatherboard villas under painted tin
    houseStyles: [['siding', 5], ['brick', 1], ['render', 1]], roofTints: ['#a8322d', '#3a3f4a', '#6a7a6a', '#2f5a4a', '#8a8a80'], roofKinds: [['tin', 3], ['tiles', 1]],
    fauna: ['sheep', 'duck', 'gull', 'magpie', 'cow', 'rabbit'] } },
  pacific: { family: 'oceania', label: 'Pacific Islands', o: {
    houseTints: ['#7fd8ff', '#ffd24a', '#a8f0b0', '#ffffff', '#ff9ac8', '#ffb070'], roofKinds: [['tin', 1]], flatHouses: 0.2,
    fleet: { pickup: 0.24, van: 0.2, sedan: 0.2, hatch: 0.16, suv: 0.1, bus: 0.06, scooter: 0.04 }, fauna: ['chicken', 'dog', 'gull', 'lizard', 'pigeon'] } },
};

/** ISO country code -> finer profile (countries not listed take their family's default, from the boxes) */
const COUNTRY: Record<string, string> = {};
const put = (sub: string, codes: string) => { for (const c of codes.split(' ')) COUNTRY[c] = sub; };
put('us', 'US PR VI GU AS MP UM');
put('ca', 'CA PM');
put('mx', 'MX GT BZ SV HN NI CR PA');
put('caribbean', 'CU DO HT JM BS TT BB LC VC GD AG KN DM AW CW SX MF BL KY TC VG AI MS BM');
put('andes', 'CO VE EC PE BO GY SR');
put('brazil', 'BR');
put('southcone', 'AR CL UY PY FK');
put('gb', 'GB IM JE GG');
put('ie', 'IE');
put('nordic', 'NO SE FI DK IS FO AX GL');
put('west', 'DE AT CH LI');
put('lowc', 'NL BE LU');
put('fr', 'FR MC');
put('ceu', 'PL CZ SK HU SI LT LV EE');
put('balkans', 'RO BG RS HR BA ME MK AL XK MD');
put('ru', 'RU BY UA KZ');
put('caucasus', 'GE AM AZ KG TJ TM UZ');
put('iberia', 'ES PT AD GI');
put('italy', 'IT SM VA MT');
put('gr', 'GR CY');
put('tr', 'TR');
put('gulf', 'AE QA SA KW BH OM YE');
put('levant', 'LB SY JO IL PS IQ IR');
put('egypt', 'EG SD SS');
put('maghreb', 'MA DZ TN LY EH MR');
put('west_africa', 'NG GH SN CI ML BF NE GN SL LR TG BJ GM GW CV CM TD');
put('east_africa', 'KE TZ UG RW BI ET SO DJ ER');
put('southern_africa', 'ZA NA BW ZW ZM MZ MW LS SZ AO MG MU');
put('india', 'IN');
put('south_asia', 'PK BD NP LK BT MV AF');
put('sg', 'SG');
put('th', 'TH');
put('vn', 'VN LA KH MM');
put('island_sea', 'MY ID PH BN TL');
put('cn', 'CN MO');
put('hk', 'HK');
put('tw', 'TW');
put('kr', 'KR KP');
put('mn', 'MN');
put('jp', 'JP');
put('au', 'AU');
put('nz', 'NZ');
put('pacific', 'FJ PG SB VU NC PF WS TO KI FM MH PW NR TV CK NU WF');
// (Macau reads with Hong Kong more than with the mainland)
COUNTRY.MO = 'hk';

const subCache = new Map<string, Region>();
function subRegion(sub: string): Region {
  let r = subCache.get(sub);
  if (!r) {
    const d = SUBS[sub];
    r = { ...REGIONS[d.family], ...d.o, id: d.family, sub, label: d.label };
    subCache.set(sub, r);
  }
  return r;
}

/** the profile for a country, or null if it has no finer one */
export function regionForCountry(code: string): Region | null {
  const sub = COUNTRY[code];
  return sub ? subRegion(sub) : null;
}

/** mix two weighted lists: `t` of the way from a to b */
export function mixPairs<T>(a: [T, number][], b: [T, number][], t: number): [T, number][] {
  const m = new Map<T, number>();
  const ta = a.reduce((s, p) => s + p[1], 0) || 1, tb = b.reduce((s, p) => s + p[1], 0) || 1;
  for (const [v, w] of a) m.set(v, (m.get(v) ?? 0) + (w / ta) * (1 - t));
  for (const [v, w] of b) m.set(v, (m.get(v) ?? 0) + (w / tb) * t);
  return [...m];
}
/** a palette with roughly a `t` share of b's colours in it */
export function mixPal<T>(a: T[], b: T[], t: number): T[] {
  const nb = Math.round((a.length * t) / Math.max(0.05, 1 - t));
  const out = a.slice();
  for (let i = 0; i < Math.min(nb, b.length * 2); i++) out.push(b[i % b.length]);
  return out;
}

/** a place near a border: mostly its own country's character, with some of the neighbour's */
export function blendRegions(a: Region, b: Region, t: number): Region {
  if (t <= 0 || a.sub === b.sub) return a;
  const fleet: Record<string, number> = {};
  for (const k of new Set([...Object.keys(a.fleet), ...Object.keys(b.fleet)])) fleet[k] = (a.fleet[k] ?? 0) * (1 - t) + (b.fleet[k] ?? 0) * t;
  const L = (x: number, y: number) => x + (y - x) * t;
  return {
    ...a,
    label: `${a.label} (near ${b.label})`,
    houseStyles: mixPairs(a.houseStyles, b.houseStyles, t), roofKinds: mixPairs(a.roofKinds, b.roofKinds, t),
    houseTints: mixPal(a.houseTints, b.houseTints, t), flatTints: mixPal(a.flatTints, b.flatTints, t), roofTints: mixPal(a.roofTints, b.roofTints, t),
    pitch: [L(a.pitch[0], b.pitch[0]), L(a.pitch[1], b.pitch[1])], gable: L(a.gable, b.gable), flatHouses: L(a.flatHouses, b.flatHouses),
    fleet, carPaint: mixPal(a.carPaint, b.carPaint, t),
    // liveries belong to a city's own operators: they stay
    fauna: [...new Set([...a.fauna, ...(t > 0.3 ? b.fauna : [])])],
  };
}

/**
 * The regional character of a place: by country where the country grid is loaded (blended with a
 * neighbour's within ~25 km of a border), else the family from the boxes.
 */
export function regionOf(ll: LatLon): Region {
  const near = countriesNear(ll.lat, ll.lon);
  const box = boxRegion(ll);
  if (!near || !near.length) return box;
  const prof = near.map(([c, w]) => [regionForCountry(c) ?? box, w] as [Region, number]);
  // the country the point is in, if it's on land; else the one with most land near it
  const here = countryAt(ll.lat, ll.lon);
  const own = (here && regionForCountry(here)) || prof[0][0];
  // the strongest neighbour of another character
  const other = prof.find(([r]) => r.sub !== own.sub);
  if (!other || other[1] < 0.12) return own;
  return blendRegions(own, other[0], Math.min(0.45, other[1]));
}

/** Weighted pick from [value, weight] pairs with a 0..1 random number. */
export function pickWeighted<T>(pairs: [T, number][], r: number): T {
  const total = pairs.reduce((s, p) => s + p[1], 0);
  let x = r * total;
  for (const [v, w] of pairs) { x -= w; if (x <= 0) return v; }
  return pairs[pairs.length - 1][0];
}

/** The region for a map centre. `?region=<id>` (a family or a finer profile: `ru`, `hk`…) in the URL overrides it, for comparing styles. */
export function regionAt(lat: number, lon: number): Region {
  const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('region') : null;
  if (forced && forced in SUBS) return subRegion(forced);
  if (forced && forced in REGIONS) return REGIONS[forced as RegionId];
  return regionOf({ lat, lon });
}
