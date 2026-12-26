import type { RegionId } from '../geo/region';

// Hand-picked squares with good skating: dense streets, plazas, bridges, hills or water. Each has
// a slug: its map is bundled with the game (public/presets/<slug>.json.gz, made by
// tools/fetch_presets.ts), so the menu's picks load at once without waiting on a map server.

export type PlaceType = 'downtown' | 'landmark' | 'water' | 'skate' | 'wild';

export const PLACE_TYPES: { id: PlaceType; label: string }[] = [
  { id: 'downtown', label: 'Downtown buzz' },
  { id: 'landmark', label: 'Plazas & landmarks' },
  { id: 'water', label: 'Waterfronts & beaches' },
  { id: 'skate', label: 'Skate spots' },
  { id: 'wild', label: 'Wild places' },
];

export interface Place {
  slug: string; name: string; sub: string; lat: number; lon: number;
  types: PlaceType[];
  /** nothing much is mapped: go straight to the bare hills */
  bare?: boolean;
  /** the landmark to start out looking at [lat, lon] */
  at?: [number, number];
  /** which side of it to stand (compass bearing from it, degrees) and how far back (m) */
  dir?: number; d?: number;
  /** its height, where the map doesn't build it (an arch, an obelisk) */
  h?: number;
}

export const PLACES: Place[] = [
  { slug: 'shibuya', name: 'Shibuya', sub: 'Tokyo, Japan', lat: 35.6595, lon: 139.7005, types: ['downtown'], at: [35.65844, 139.70213], dir: 300, d: 190 },
  { slug: 'times-square', name: 'Times Square', sub: 'New York, USA', lat: 40.758, lon: -73.9855, types: ['downtown', 'landmark'], at: [40.75645, -73.98625], dir: 20, d: 240 },
  { slug: 'macba', name: 'MACBA', sub: 'Barcelona, Spain', lat: 41.3833, lon: 2.1667, types: ['skate', 'landmark'], at: [41.38325, 2.16665], dir: 185, d: 75 },
  { slug: 'universal-orlando', name: 'Universal Orlando', sub: 'Orlando, USA', lat: 28.4733, lon: -81.4697, types: ['landmark', 'water'], at: [28.47285, -81.4698], dir: 160, d: 112, h: 18 },
  { slug: 'niagara-falls', name: 'Niagara Falls', sub: 'Canada & USA', lat: 43.0838, lon: -79.0762, types: ['water', 'landmark', 'wild'], at: [43.0846, -79.0712], dir: 262, d: 420, h: 45 },
  { slug: 'maho-beach', name: 'Maho Beach', sub: 'Sint Maarten', lat: 18.0412, lon: -63.116, types: ['water', 'landmark'], at: [18.0394, -63.1197], dir: 262, d: 95, h: 3 },
  { slug: 'southbank', name: 'Southbank', sub: 'London, UK', lat: 51.5065, lon: -0.1165, types: ['skate', 'water'], at: [51.50071, -0.12456], dir: 95, d: 260 },
  { slug: 'venice-beach', name: 'Venice Beach', sub: 'Los Angeles, USA', lat: 33.985, lon: -118.4695, types: ['skate', 'water'] },
  { slug: 'embarcadero', name: 'Embarcadero', sub: 'San Francisco, USA', lat: 37.7955, lon: -122.3937, types: ['skate', 'water'], at: [37.79545, -122.39362], dir: 205, d: 130, h: 75 },
  { slug: 'republique', name: 'République', sub: 'Paris, France', lat: 48.8675, lon: 2.3637, types: ['skate', 'landmark'], at: [48.86745, 2.36355], dir: 95, d: 55, h: 25 },
  { slug: 'mong-kok', name: 'Mong Kok', sub: 'Hong Kong', lat: 22.3193, lon: 114.1694, types: ['downtown'] },
  { slug: 'gangnam', name: 'Gangnam', sub: 'Seoul, South Korea', lat: 37.4979, lon: 127.0276, types: ['downtown'] },
  { slug: 'copacabana', name: 'Copacabana', sub: 'Rio de Janeiro, Brazil', lat: -22.9711, lon: -43.1822, types: ['water'], at: [-22.9711, -43.1785], dir: 275, d: 300, h: 2 },
  { slug: 'circular-quay', name: 'Circular Quay', sub: 'Sydney, Australia', lat: -33.8611, lon: 151.2111, types: ['water', 'landmark'] },
  { slug: 'alexanderplatz', name: 'Alexanderplatz', sub: 'Berlin, Germany', lat: 52.5219, lon: 13.4132, types: ['landmark', 'downtown'], at: [52.52085, 13.40945], dir: 70, d: 230, h: 368 },
  { slug: 'the-loop', name: 'The Loop', sub: 'Chicago, USA', lat: 41.8819, lon: -87.6278, types: ['downtown'], at: [41.8789, -87.6359], dir: 55, d: 330 },
  { slug: 'zocalo', name: 'Zócalo', sub: 'Mexico City, Mexico', lat: 19.4326, lon: -99.1332, types: ['landmark'], at: [19.43445, -99.13325], dir: 180, d: 170 },
  { slug: 'marina-bay', name: 'Marina Bay', sub: 'Singapore', lat: 1.2834, lon: 103.8607, types: ['water', 'downtown'], at: [1.2834, 103.8607], dir: 290, d: 380 },
  { slug: 'taksim', name: 'Taksim', sub: 'Istanbul, Türkiye', lat: 41.0369, lon: 28.985, types: ['landmark'], at: [41.03695, 28.98505], dir: 340, d: 45, h: 12 },
  { slug: 'dotonbori', name: 'Dotonbori', sub: 'Osaka, Japan', lat: 34.6687, lon: 135.5013, types: ['downtown', 'water'] },
  { slug: 'amsterdam-canals', name: 'Canals', sub: 'Amsterdam, Netherlands', lat: 52.3731, lon: 4.8926, types: ['water'], at: [52.37455, 4.88395], dir: 95, d: 140 },
  { slug: 'obelisco', name: 'Obelisco', sub: 'Buenos Aires, Argentina', lat: -34.6037, lon: -58.3816, types: ['landmark', 'downtown'], at: [-34.60372, -58.38159], dir: 0, d: 110, h: 67 },
  { slug: 'colosseo', name: 'Colosseo', sub: 'Rome, Italy', lat: 41.8902, lon: 12.4922, types: ['landmark'], at: [41.8902, 12.4922], dir: 305, d: 170 },
  { slug: 'acropolis', name: 'Acropolis', sub: 'Athens, Greece', lat: 37.9715, lon: 23.7257, types: ['landmark'], at: [37.97153, 23.72664], dir: 265, d: 90, h: 20 },
  { slug: 'burj-khalifa', name: 'Burj Khalifa', sub: 'Dubai, UAE', lat: 25.1972, lon: 55.2744, types: ['landmark', 'downtown'], at: [25.19715, 55.27435], dir: 130, d: 340, h: 828 },
  { slug: 'red-square', name: 'Red Square', sub: 'Moscow, Russia', lat: 55.7539, lon: 37.6208, types: ['landmark', 'water'], at: [55.75253, 37.62308], dir: 335, d: 210 },
  { slug: 'forbidden-city', name: 'Forbidden City', sub: 'Beijing, China', lat: 39.9163, lon: 116.3972, types: ['landmark'], at: [39.91582, 116.39078], dir: 180, d: 120, h: 37 },
  { slug: 'vancouver', name: 'Downtown', sub: 'Vancouver, Canada', lat: 49.2827, lon: -123.1207, types: ['downtown', 'water'] },
  { slug: 'mumbai-fort', name: 'Fort', sub: 'Mumbai, India', lat: 18.9322, lon: 72.8335, types: ['downtown', 'landmark'], at: [18.93025, 72.83065], dir: 270, d: 180, h: 85 },
  { slug: 'cape-town', name: 'City Bowl', sub: 'Cape Town, South Africa', lat: -33.9249, lon: 18.4241, types: ['downtown'] },
  { slug: 'tahrir', name: 'Tahrir', sub: 'Cairo, Egypt', lat: 30.0444, lon: 31.2357, types: ['landmark', 'downtown'], at: [30.04782, 31.23355], dir: 180, d: 130, h: 20 },
  { slug: 'jemaa-el-fnaa', name: 'Jemaa el-Fnaa', sub: 'Marrakech, Morocco', lat: 31.6258, lon: -7.9891, types: ['landmark'], at: [31.62375, -7.99355], dir: 70, d: 250, h: 77 },
  { slug: 'lagos-island', name: 'Lagos Island', sub: 'Lagos, Nigeria', lat: 6.4541, lon: 3.3947, types: ['downtown', 'water'] },
  { slug: 'dakar-plateau', name: 'Plateau', sub: 'Dakar, Senegal', lat: 14.668, lon: -17.4331, types: ['downtown', 'water'] },
  { slug: 'nairobi-cbd', name: 'CBD', sub: 'Nairobi, Kenya', lat: -1.2841, lon: 36.8233, types: ['downtown'] },
  { slug: 'durban-beachfront', name: 'Golden Mile', sub: 'Durban, South Africa', lat: -29.855, lon: 31.0389, types: ['water', 'skate'] },
  { slug: 'lalbagh', name: 'Lalbagh', sub: 'Bengaluru, India', lat: 12.9716, lon: 77.5946, types: ['downtown'] },
  { slug: 'national-mall', name: 'National Mall', sub: 'Washington, DC, USA', lat: 38.8895, lon: -77.0353, types: ['landmark'], at: [38.88947, -77.03525], dir: 90, d: 260, h: 169 },
  { slug: 'gateway-arch', name: 'Gateway Arch', sub: 'St. Louis, USA', lat: 38.6247, lon: -90.1848, types: ['landmark', 'water'], at: [38.62465, -90.18475], dir: 270, d: 220, h: 192 },
  { slug: 'las-campanas', name: 'Las Campanas', sub: 'Atacama Desert, Chile', lat: -29.0146, lon: -70.6926, types: ['wild'] },
  { slug: 'everest', name: 'Mount Everest', sub: 'Nepal / China', lat: 27.9881, lon: 86.925, types: ['wild'], bare: true },
];

/** the preset at this point, if any (lat/lon as the game rounds them, to 5 places) */
export function presetAt(lat: number, lon: number): Place | undefined {
  return PLACES.find((p) => Math.abs(p.lat - lat) < 2e-5 && Math.abs(p.lon - lon) < 2e-5);
}

/** the menu's names for the world regions (src/geo/region.ts), in the order the menu lists them */
export const REGION_LABELS: [RegionId, string][] = [
  ['na', 'North America'], ['latam', 'Latin America'], ['uk', 'Britain & Ireland'], ['nordic', 'Nordics'],
  ['eu', 'Europe'], ['med', 'Mediterranean'], ['mena', 'Middle East & North Africa'], ['africa', 'Africa'],
  ['south_asia', 'South Asia'], ['se_asia', 'Southeast Asia'], ['japan', 'Japan'], ['east_asia', 'East Asia'], ['oceania', 'Oceania'],
];
