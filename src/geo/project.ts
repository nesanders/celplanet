// Local tangent-plane projection for one square mile: metres east (x) and south (z) of the centre.
// Over 1.6 km an equirectangular projection with the local metres-per-degree is accurate to
// centimetres, which is all a skate park needs.

export interface LatLon { lat: number; lon: number }

/** a longitude as the rest of the world writes it: -180 to 180 */
export const wrapLon = (lon: number) => (lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon);

export class Proj {
  readonly mLat: number;
  readonly mLon: number;
  constructor(public lat0: number, public lon0: number) {
    const p = (lat0 * Math.PI) / 180;
    this.mLat = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
    this.mLon = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  }
  // (across the date line the other side of the street is 360 degrees away)
  x(lon: number) { return wrapLon(lon - this.lon0) * this.mLon; }
  z(lat: number) { return -(lat - this.lat0) * this.mLat; }
  /** (a little past 180 over the date line: see wrapLon) */
  lon(x: number) { return this.lon0 + x / this.mLon; }
  lat(z: number) { return this.lat0 - z / this.mLat; }
  /** lat/lon box covering the square (plus a margin in metres) */
  bbox(half: number) {
    return { s: this.lat(half), n: this.lat(-half), w: this.lon(-half), e: this.lon(half) };
  }
}

/** great-circle distance in km */
export function haversineKm(a: LatLon, b: LatLon) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** countries that drive on the left, as rough lat/lon boxes (good enough to pick a lane) */
const LEFT_BOXES: [number, number, number, number][] = [
  // [south, west, north, east]
  [49.8, -8.7, 60.9, 1.8], // UK
  [51.4, -10.6, 55.4, -5.9], // Ireland
  [24, 122.9, 45.6, 146], // Japan
  [-44, 112, -10, 154], // Australia
  [-47.5, 166, -34, 179], // New Zealand
  [6.5, 68, 35.5, 97.4], // India (west of Myanmar)
  [26.3, 80, 30.5, 88.2], // Nepal
  [20.6, 88, 26.7, 92.7], // Bangladesh
  [5.9, 79.5, 9.9, 82], // Sri Lanka
  [23.6, 60.8, 37.1, 77.9], // Pakistan
  [-35, 16.4, -22, 33], // South Africa, Lesotho, eSwatini
  [-27, 19.9, -17.7, 29.4], // Botswana
  [-22.5, 25.2, -15.6, 33.1], // Zimbabwe
  [-18, 32.2, -10.4, 41], // Mozambique
  [-4.8, 33.8, 4.7, 42], // Kenya
  [-11.8, 29.3, -0.9, 40.5], // Tanzania
  [-1.5, 29.5, 4.3, 35.1], // Uganda
  [-18.1, 21.9, -8.2, 33.8], // Zambia
  [-29, 11.7, -16.9, 25.3], // Namibia
  [0.8, 99.5, 7.5, 119.3], // Malaysia & Singapore
  [-11.1, 95, 6, 141], // Indonesia
  [5.6, 97.3, 20.5, 105.7], // Thailand
  [22.1, 113.8, 22.6, 114.5], // Hong Kong
  [22.1, 113.5, 22.22, 113.6], // Macau
  [10, -62, 11.4, -60.4], // Trinidad and Tobago
  [17.6, -78.4, 18.6, -76.1], // Jamaica
  [12.9, -59.7, 13.4, -59.4], // Barbados
  [20.9, -79.5, 27.3, -72.7], // Bahamas
  [1.2, -61.5, 8.6, -56.4], // Guyana & Suriname
  [34.5, 32.2, 35.8, 34.7], // Cyprus
  [35.7, 14.1, 36.1, 14.6], // Malta
];

export function drivesOnLeft(ll: LatLon) {
  // Myanmar sits inside the India / Thailand boxes but drives on the right
  if (ll.lat > 9.5 && ll.lat < 28.6 && ll.lon > 92.2 && ll.lon < 101.2) return false;
  return LEFT_BOXES.some(([s, w, n, e]) => ll.lat >= s && ll.lat <= n && ll.lon >= w && ll.lon <= e);
}
