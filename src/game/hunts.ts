import * as THREE from 'three';
import type { City } from '../world/city';

// Photo hunts players set for each other. One is nothing but numbers: where the camera stood, which
// way it looked, which of the clues below goes with it and whose it is (a made-up name, by number).
// Whoever plays it draws the photo afresh from their own copy of the square. So there are no pictures
// to store, and nothing anyone could write for others to read.

export interface Hunt {
  /** the cloud's name for it ('' for one that came in a link) */
  id: string;
  lat: number; lon: number;
  /** the camera's height above the ground, metres */
  h: number;
  /** which way it looks, degrees: round from south, and up */
  yaw: number; pitch: number; fov: number;
  clue: number; who: number;
  /** when it was set (ms), which with the id says which hunt this is; how many have found it */
  n: number; found: number;
}

/** what a player can say about where it is */
export const CLUES = ['', 'Look up.', 'Look down.', 'By the water.', 'Near the tracks.', 'Up high.', 'Round a corner.', 'Among the trees.', 'You’ll hear it first.', 'Easy to skate past.', 'Best from the middle of the road.', 'There’s something famous near.', 'Ask a local.', 'Closer to the edge than you’d think.', 'It’s in the details.'];

const ONE = ['NEON', 'TURBO', 'VELVET', 'COSMIC', 'LUCKY', 'SOLAR', 'ELECTRIC', 'MIDNIGHT', 'RUBBER', 'CHROME', 'PAPER', 'THUNDER', 'SUGAR', 'LUNAR', 'GOLDEN', 'STATIC', 'COPPER', 'SILENT', 'PIXEL', 'MANGO', 'ARCTIC', 'CRIMSON', 'ROCKET', 'JELLY', 'MARBLE', 'COBALT', 'WILD', 'PEPPER', 'SONIC', 'AMBER', 'TANGERINE', 'DOUBLE'];
const TWO = ['HERON', 'BADGER', 'COMET', 'NOODLE', 'FALCON', 'OTTER', 'WAFFLE', 'TIGER', 'LANTERN', 'GECKO', 'ROBOT', 'PIGEON', 'CACTUS', 'PANDA', 'WALRUS', 'KITE', 'LEMUR', 'BISCUIT', 'DRAGON', 'TOUCAN', 'MOOSE', 'PICKLE', 'JACKAL', 'MAGPIE', 'DOLPHIN', 'RACCOON', 'YETI', 'MANTIS', 'FERRET', 'CORGI', 'NARWHAL', 'BANDIT'];
export const NAMES = ONE.length * TWO.length * 100;
/** a skater's name, by number */
export const nameOf = (who: number) => `${ONE[who % ONE.length]} ${TWO[Math.floor(who / ONE.length) % TWO.length]} ${Math.floor(who / (ONE.length * TWO.length)) % 100}`;

const KEY = 'celplanet.name';
/** yours: given the first time it's asked for */
export function myName(): number {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (Number.isInteger(v) && v >= 0 && v < NAMES) return v; } catch { /* a new one */ }
  return newName();
}
export function newName(): number { const v = Math.floor(Math.random() * NAMES); try { localStorage.setItem(KEY, String(v)); } catch { /* private browsing */ } return v; }

/** as it should be, whatever was sent; null if it's no hunt */
export function tidyHunt(v: Partial<Record<keyof Hunt, unknown>>): Hunt | null {
  const n = (k: keyof Hunt, lo: number, hi: number) => { const x = Number(v[k]); return isFinite(x) && x >= lo && x <= hi ? x : NaN; };
  const h: Hunt = {
    id: typeof v.id === 'string' ? v.id.slice(0, 200) : '', lat: n('lat', -85, 85), lon: n('lon', -180, 180), h: n('h', 0, 900), yaw: n('yaw', -360, 360), pitch: n('pitch', -80, 80), fov: n('fov', 20, 80),
    clue: Math.floor(n('clue', 0, 1e3)) % CLUES.length || 0, who: Math.floor(n('who', 0, NAMES - 1)) || 0, n: n('n', 0, 1e14) || 0, found: n('found', 0, 1e9) || 0,
  };
  return [h.lat, h.lon, h.h, h.yaw, h.pitch, h.fov].some(isNaN) ? null : h;
}

/** in a link: its numbers in a row */
export const huntText = (h: Hunt) => [h.lat.toFixed(6), h.lon.toFixed(6), h.h.toFixed(1), h.yaw.toFixed(0), h.pitch.toFixed(0), h.fov.toFixed(0), h.clue, h.who].join();
export function readHunt(s: string | null): Hunt | null {
  const p = (s ?? '').split(',').map(Number);
  return p.length < 6 ? null : tidyHunt({ lat: p[0], lon: p[1], h: p[2], yaw: p[3], pitch: p[4], fov: p[5], clue: p[6] ?? 0, who: p[7] ?? 0 });
}
/** what one's known by, in what you've done */
export const huntId = (h: Hunt) => `hunt@${h.id ? `${h.id}@${h.n}` : `${h.lat.toFixed(5)},${h.lon.toFixed(5)},${Math.round(h.yaw)}`}`;

// ---- where they are on the map: in cells, so a square can ask for its own -------------------------
const CELL = 0.02;
export const cellOf = (lat: number, lon: number) => `${Math.floor((lat + 90) / CELL)}_${Math.floor((lon + 180) / CELL)}`;
/** the cells a square's in (half: its half side, metres) */
export function cellsOf(lat: number, lon: number, half: number): string[] {
  const dy = half / 110574, dx = half / (111320 * Math.cos((lat * Math.PI) / 180)), out: string[] = [];
  for (let y = Math.floor((lat - dy + 90) / CELL); y <= Math.floor((lat + dy + 90) / CELL); y++) for (let x = Math.floor((lon - dx + 180) / CELL); x <= Math.floor((lon + dx + 180) / CELL); x++) out.push(`${y}_${x}`);
  return out.slice(0, 30);
}

const _p = new THREE.Vector3();
/** the hunt a photo from here would make */
export function huntFrom(city: City, eye: THREE.Vector3, dir: THREE.Vector3, fov: number): Hunt {
  const { proj } = city.md;
  return {
    id: '', lat: proj.lat(eye.z), lon: proj.lon(eye.x), h: Math.max(0, eye.y - city.world.terrainAt(eye.x, eye.z)), yaw: (Math.atan2(dir.x, dir.z) * 180) / Math.PI, pitch: THREE.MathUtils.clamp((Math.asin(dir.y) * 180) / Math.PI, -80, 80),
    fov, clue: 0, who: myName(), n: 0, found: 0,
  };
}
/** where to put the camera for it here, and what's in the middle of it; null if it can't be taken in this square */
export function huntView(city: City, q: Hunt): { eye: THREE.Vector3; at: THREE.Vector3; fov: number; d: number } | null {
  const { md, world } = city, x = md.proj.x(q.lon), z = md.proj.z(q.lat);
  if (Math.abs(x) > md.half - 12 || Math.abs(z) > md.half - 12) return null;
  const eye = new THREE.Vector3(x, world.terrainAt(x, z) + q.h, z), g = world.groundAt(x, z, eye.y);
  // (something to stand on, under the camera: the roof it was taken from may not be on this map)
  if (eye.y - g > 3 || eye.y - g < 0.8) return null;
  const a = (q.yaw * Math.PI) / 180, b = (q.pitch * Math.PI) / 180, dir = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
  let d = 6;
  for (; d < 70; d += 1.5) { _p.copy(eye).addScaledVector(dir, d); if (world.groundAt(_p.x, _p.z, _p.y) > _p.y) break; }
  return { eye, at: eye.clone().addScaledVector(dir, d), fov: q.fov, d };
}
/** a square to go and look for it in: round about, and not with it in the very middle */
export function squareFor(q: Hunt): { lat: number; lon: number } {
  const s = Math.abs(Math.sin(q.lat * 9173.1 + q.lon * 2741.7)) * 6.283, r = 260 + 190 * Math.abs(Math.sin(q.lon * 5113.3));
  return { lat: q.lat + (Math.cos(s) * r) / 110574, lon: q.lon + (Math.sin(s) * r) / (111320 * Math.cos((q.lat * Math.PI) / 180)) };
}
