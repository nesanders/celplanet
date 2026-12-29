import type { RegionId } from '../geo/region';

// Hand-picked squares with good skating: dense streets, plazas, bridges, hills or water. Each has
// a slug: its map is bundled with the game (public/presets/<slug>.json.gz, made by
// tools/fetch_presets.ts), so the menu's picks load at once without waiting on a map server.

export type PlaceType = 'city' | 'square' | 'landmark' | 'water' | 'skate' | 'trip';

export const PLACE_TYPES: { id: PlaceType; label: string }[] = [
  { id: 'city', label: 'City centers' },
  { id: 'square', label: 'Famous squares' },
  { id: 'landmark', label: 'Landmarks & monuments' },
  { id: 'water', label: 'Waterfronts & beaches' },
  { id: 'skate', label: 'Skate spots' },
  { id: 'trip', label: 'Day trips & wild places' },
];

export interface Place {
  slug: string;
  /** the one group it's listed in */
  type: PlaceType;
  /** what it's called, and where that is: the city and country, or just the country when the name has the city in it */
  name: string; sub: string;
  lat: number; lon: number;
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
  { slug: 'times-square', type: 'city', name: 'Times Square', sub: 'New York, USA', lat: 40.758, lon: -73.9855, at: [40.75645, -73.98625], dir: 20, d: 240 },
  { slug: 'shibuya', type: 'city', name: 'Shibuya Crossing', sub: 'Tokyo, Japan', lat: 35.6595, lon: 139.7005, at: [35.65844, 139.70213], dir: 300, d: 190 },
  { slug: 'the-loop', type: 'city', name: 'Chicago Loop', sub: 'USA', lat: 41.8819, lon: -87.6278, at: [41.8789, -87.6359], dir: 55, d: 330 },
  { slug: 'mong-kok', type: 'city', name: 'Mong Kok', sub: 'Hong Kong', lat: 22.3193, lon: 114.1694 },
  { slug: 'gangnam', type: 'city', name: 'Gangnam', sub: 'Seoul, South Korea', lat: 37.4979, lon: 127.0276 },
  { slug: 'dotonbori', type: 'city', name: 'Dotonbori', sub: 'Osaka, Japan', lat: 34.6687, lon: 135.5013 },
  { slug: 'vancouver', type: 'city', name: 'Downtown Vancouver', sub: 'Canada', lat: 49.2827, lon: -123.1207 },
  { slug: 'cape-town', type: 'city', name: 'Downtown Cape Town', sub: 'South Africa', lat: -33.9249, lon: 18.4241 },
  { slug: 'nairobi-cbd', type: 'city', name: 'Downtown Nairobi', sub: 'Kenya', lat: -1.2841, lon: 36.8233 },
  { slug: 'dakar-plateau', type: 'city', name: 'Downtown Dakar', sub: 'Senegal', lat: 14.668, lon: -17.4331 },
  { slug: 'lagos-island', type: 'city', name: 'Lagos Island', sub: 'Nigeria', lat: 6.4541, lon: 3.3947 },
  { slug: 'mumbai-fort', type: 'city', name: 'Mumbai Fort', sub: 'India', lat: 18.9322, lon: 72.8335, at: [18.93025, 72.83065], dir: 270, d: 180, h: 85 },
  { slug: 'lalbagh', type: 'city', name: 'Central Bengaluru', sub: 'India', lat: 12.9716, lon: 77.5946 },
  { slug: 'zocalo', type: 'square', name: 'Zócalo', sub: 'Mexico City, Mexico', lat: 19.4326, lon: -99.1332, at: [19.43445, -99.13325], dir: 180, d: 170 },
  { slug: 'red-square', type: 'square', name: 'Red Square', sub: 'Moscow, Russia', lat: 55.7539, lon: 37.6208, at: [55.75253, 37.62308], dir: 335, d: 210 },
  { slug: 'alexanderplatz', type: 'square', name: 'Alexanderplatz', sub: 'Berlin, Germany', lat: 52.5219, lon: 13.4132, at: [52.52085, 13.40945], dir: 70, d: 230, h: 368 },
  { slug: 'taksim', type: 'square', name: 'Taksim Square', sub: 'Istanbul, Türkiye', lat: 41.0369, lon: 28.985, at: [41.03695, 28.98505], dir: 340, d: 45, h: 12 },
  { slug: 'tahrir', type: 'square', name: 'Tahrir Square', sub: 'Cairo, Egypt', lat: 30.0444, lon: 31.2357, at: [30.04782, 31.23355], dir: 180, d: 130, h: 20 },
  { slug: 'jemaa-el-fnaa', type: 'square', name: 'Jemaa el-Fnaa', sub: 'Marrakech, Morocco', lat: 31.6258, lon: -7.9891, at: [31.62375, -7.99355], dir: 70, d: 250, h: 77 },
  { slug: 'burj-khalifa', type: 'landmark', name: 'Burj Khalifa', sub: 'Dubai, UAE', lat: 25.1972, lon: 55.2744, at: [25.19715, 55.27435], dir: 130, d: 340, h: 828 },
  { slug: 'colosseo', type: 'landmark', name: 'Colosseum', sub: 'Rome, Italy', lat: 41.8902, lon: 12.4922, at: [41.8902, 12.4922], dir: 305, d: 170 },
  { slug: 'acropolis', type: 'landmark', name: 'Acropolis', sub: 'Athens, Greece', lat: 37.9715, lon: 23.7257, at: [37.97153, 23.72664], dir: 265, d: 90, h: 20 },
  { slug: 'pompeii', type: 'landmark', name: 'Pompeii', sub: 'Naples, Italy', lat: 40.7503, lon: 14.4869, at: [40.74961, 14.4852], dir: 285, d: 42, h: 9 },
  { slug: 'chichen-itza', type: 'landmark', name: 'Chichén Itzá', sub: 'Yucatán, Mexico', lat: 20.6835, lon: -88.5687, at: [20.683, -88.56864], dir: 20, d: 85, h: 26 },
  { slug: 'carcassonne', type: 'landmark', name: 'Carcassonne', sub: 'Walled city, France', lat: 43.2061, lon: 2.3636, at: [43.2066, 2.36615], dir: 95, d: 75, h: 20 },
  { slug: 'forbidden-city', type: 'landmark', name: 'Forbidden City', sub: 'Beijing, China', lat: 39.9163, lon: 116.3972, at: [39.91582, 116.39078], dir: 180, d: 120, h: 37 },
  { slug: 'national-mall', type: 'landmark', name: 'National Mall', sub: 'Washington, DC, USA', lat: 38.8895, lon: -77.0353, at: [38.88947, -77.03525], dir: 90, d: 260, h: 169 },
  { slug: 'gateway-arch', type: 'landmark', name: 'Gateway Arch', sub: 'St. Louis, USA', lat: 38.6247, lon: -90.1848, at: [38.62465, -90.18475], dir: 270, d: 220, h: 192 },
  { slug: 'obelisco', type: 'landmark', name: 'Obelisco', sub: 'Buenos Aires, Argentina', lat: -34.6037, lon: -58.3816, at: [-34.60372, -58.38159], dir: 0, d: 110, h: 67 },
  { slug: 'copacabana', type: 'water', name: 'Copacabana Beach', sub: 'Rio de Janeiro, Brazil', lat: -22.9711, lon: -43.1822, at: [-22.9711, -43.1785], dir: 275, d: 300, h: 2 },
  { slug: 'circular-quay', type: 'water', name: 'Circular Quay', sub: 'Sydney, Australia', lat: -33.8611, lon: 151.2111 },
  { slug: 'marina-bay', type: 'water', name: 'Marina Bay', sub: 'Singapore', lat: 1.2834, lon: 103.8607, at: [1.2834, 103.8607], dir: 290, d: 380 },
  { slug: 'amsterdam-canals', type: 'water', name: 'Amsterdam Canals', sub: 'Netherlands', lat: 52.3731, lon: 4.8926, at: [52.37455, 4.88395], dir: 95, d: 140 },
  { slug: 'durban-beachfront', type: 'water', name: 'Durban Beachfront', sub: 'South Africa', lat: -29.855, lon: 31.0389 },
  { slug: 'miraflores', type: 'water', name: 'Panama Canal Locks', sub: 'Miraflores, Panama', lat: 8.9966, lon: -79.5915, at: [8.99432, -79.58973], dir: 140, d: 75, h: 8 },
  { slug: 'hamburg-port', type: 'water', name: 'Port of Hamburg', sub: 'Germany', lat: 53.504, lon: 9.932, at: [53.50476, 9.937], dir: 255, d: 120, h: 45 },
  { slug: 'macba', type: 'skate', name: 'MACBA Plaza', sub: 'Barcelona, Spain', lat: 41.3833, lon: 2.1667, at: [41.38325, 2.16665], dir: 185, d: 75 },
  { slug: 'southbank', type: 'skate', name: 'South Bank', sub: 'London, UK', lat: 51.5065, lon: -0.1165, at: [51.50071, -0.12456], dir: 95, d: 260 },
  { slug: 'venice-beach', type: 'skate', name: 'Venice Beach', sub: 'Los Angeles, USA', lat: 33.985, lon: -118.4695 },
  { slug: 'embarcadero', type: 'skate', name: 'Embarcadero', sub: 'San Francisco, USA', lat: 37.7955, lon: -122.3937, at: [37.79545, -122.39362], dir: 205, d: 130, h: 75 },
  { slug: 'republique', type: 'skate', name: 'Place de la République', sub: 'Paris, France', lat: 48.8675, lon: 2.3637, at: [48.86745, 2.36355], dir: 95, d: 55, h: 25 },
  { slug: 'universal-orlando', type: 'trip', name: 'Universal Orlando', sub: 'Florida, USA', lat: 28.4733, lon: -81.4697, at: [28.47285, -81.4698], dir: 160, d: 112, h: 18 },
  { slug: 'maho-beach', type: 'trip', name: 'Maho Beach & Airport', sub: 'Sint Maarten', lat: 18.0412, lon: -63.116, at: [18.0394, -63.1197], dir: 262, d: 95, h: 3 },
  { slug: 'niagara-falls', type: 'trip', name: 'Niagara Falls', sub: 'Canada & USA', lat: 43.0838, lon: -79.0762, at: [43.0846, -79.0712], dir: 262, d: 420, h: 45 },
  { slug: 'las-campanas', type: 'trip', name: 'Las Campanas Observatory', sub: 'Atacama Desert, Chile', lat: -29.0146, lon: -70.6926 },
  { slug: 'val-thorens', type: 'trip', name: 'Val Thorens Ski Resort', sub: 'French Alps', lat: 45.298, lon: 6.58, at: [45.29519, 6.57198], dir: 235, d: 45, h: 30 },
  { slug: 'suzuka', type: 'trip', name: 'Suzuka Circuit', sub: 'Japan', lat: 34.845, lon: 136.538, at: [34.8447, 136.5386], dir: 160, d: 170, h: 14 },
  { slug: 'san-diego-zoo', type: 'trip', name: 'San Diego Zoo', sub: 'California, USA', lat: 32.7353, lon: -117.1505, at: [32.7381, -117.15285], dir: 60, d: 30, h: 5 },
  { slug: 'pebble-beach', type: 'trip', name: 'Pebble Beach Golf Course', sub: 'California, USA', lat: 36.568, lon: -121.949, at: [36.56582, -121.94493], dir: 40, d: 60, h: 6 },
  { slug: 'old-faithful', type: 'trip', name: 'Old Faithful Geysers', sub: 'Yellowstone, USA', lat: 44.464, lon: -110.833, at: [44.46046, -110.82815], dir: 200, d: 42, h: 36 },
  { slug: 'carrara', type: 'trip', name: 'Carrara Marble Quarries', sub: 'Tuscany, Italy', lat: 44.089, lon: 10.136, at: [44.0925, 10.133], dir: 170, d: 200, h: 60 },
  { slug: 'palm-springs-wind', type: 'trip', name: 'Palm Springs Wind Farm', sub: 'California, USA', lat: 33.93, lon: -116.6092, at: [33.93136, -116.61171], dir: 70, d: 75, h: 60 },
  { slug: 'everest', type: 'trip', name: 'Mount Everest', sub: 'Nepal & China', lat: 27.9881, lon: 86.925, bare: true },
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
