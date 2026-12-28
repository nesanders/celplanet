import { COAL } from '../render/style';
import * as THREE from 'three';
import { bake, box, sphere, taper } from './meshes';
import { climateAt as landClimate } from '../geo/climate';

// What the street wears and how it moves, by the weather and the hour. The temperature is a rough
// guess from the latitude, the date and the time of day (equator warm all year; the higher the
// latitude, the colder the mean and the bigger the swing between summer and winter, the other way
// round south of the equator). The hour picks who's out: commuters with coffee in the morning,
// joggers at either end of the day, kids after school, people heading out for the night, and late
// on, fewer people and a few who've had a good night.

export type DayPart = 'dawn' | 'morning' | 'day' | 'evening' | 'night' | 'late';
export interface Climate { temp: number; hour: number; part: DayPart }

export function dayPart(hour: number): DayPart {
  return hour < 5 ? 'late' : hour < 7 ? 'dawn' : hour < 10 ? 'morning' : hour < 17 ? 'day' : hour < 20.5 ? 'evening' : 'night';
}

/** a rough air temperature (°C) for a place, a day of the year and an hour */
export function climateAt(lat: number, lon: number, hour: number, date = new Date()): Climate {
  const a = Math.abs(lat);
  // deserts run hotter, with bigger swings between day and night
  const arid = landClimate(lat, lon).arid;
  const mean = 27.5 - 0.0072 * a * a;
  const amp = 0.32 * Math.max(0, a - 8);
  const doy = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  // northern summer peaks in late July, southern in late January
  const season = Math.cos(((doy - 202) / 365.25) * Math.PI * 2) * (lat >= 0 ? 1 : -1);
  // coolest just before dawn, warmest mid-afternoon
  const diurnal = Math.cos(((hour - 15) / 24) * Math.PI * 2) * (4 + arid * 6);
  return { temp: mean + arid * 4 + amp * season + diurnal, hour, part: dayPart(hour) };
}

/** who someone is, beyond a face in the crowd */
export type Archetype = 'none' | 'jogger' | 'elder' | 'suit' | 'stroller' | 'dog' | 'tourist' | 'courier' | 'kid' | 'shopper' | 'party' | 'phone' | 'coffee';
/** what they've got in their hands */
export type Carry = 'none' | 'cane' | 'case' | 'cup' | 'phone' | 'parcel' | 'bags' | 'stroller' | 'leash' | 'camera';

const W: Record<DayPart, Partial<Record<Archetype, number>>> = {
  dawn: { jogger: 5, suit: 2, coffee: 3, dog: 3, courier: 1, party: 1 },
  morning: { jogger: 3, suit: 5, coffee: 6, dog: 2, stroller: 1.5, courier: 2, elder: 2, phone: 2, kid: 1.5 },
  day: { jogger: 1, suit: 2, coffee: 1, dog: 2, stroller: 2.5, courier: 2.5, elder: 3, tourist: 4, kid: 2, shopper: 4, phone: 3 },
  evening: { jogger: 3, suit: 2.5, dog: 3, stroller: 1, courier: 1.5, elder: 1, tourist: 2, kid: 1, shopper: 2.5, party: 2.5, phone: 3 },
  night: { jogger: 0.5, dog: 1.5, courier: 1.5, tourist: 1, shopper: 0.5, party: 6, phone: 3 },
  late: { dog: 1, courier: 1, party: 7, phone: 2 },
};
/** of the walkers, how many are one of the above (the rest are plain passers-by) */
const SHARE: Record<DayPart, number> = { dawn: 0.45, morning: 0.45, day: 0.4, evening: 0.42, night: 0.4, late: 0.45 };
/** how busy the pavements are at this hour, as a share of the daytime crowd */
export const BUSY: Record<DayPart, number> = { dawn: 0.35, morning: 0.9, day: 1, evening: 0.95, night: 0.6, late: 0.25 };

export function pickArchetype(c: Climate, rnd: () => number): Archetype {
  if (rnd() >= SHARE[c.part]) return 'none';
  const w = { ...W[c.part] };
  // nobody runs in a heatwave at noon or in a hard frost; fewer prams out in the cold
  if (c.temp > 31 && c.part === 'day') w.jogger = 0;
  if (c.temp < -8) { w.jogger = 0; w.stroller = (w.stroller ?? 0) * 0.3; w.tourist = (w.tourist ?? 0) * 0.4; }
  if (c.temp > 24) w.tourist = (w.tourist ?? 0) * 1.4;
  let tot = 0;
  for (const k in w) tot += w[k as Archetype]!;
  let r = rnd() * tot;
  for (const k in w) { r -= w[k as Archetype]!; if (r <= 0) return k as Archetype; }
  return 'none';
}

export const CARRY: Record<Archetype, Carry> = {
  none: 'none', jogger: 'none', elder: 'cane', suit: 'case', stroller: 'stroller', dog: 'leash', tourist: 'camera', courier: 'parcel', kid: 'none', shopper: 'bags', party: 'none', phone: 'phone', coffee: 'cup',
};

/** palettes: strong, plain colours, few of them dark (the ink's the darkest thing there is) */
const P = {
  summer: [0xfffbf0, 0xffe08a, 0x8fe0ff, 0xff9ac8, 0xa8f0b0, 0xffb070, 0xf6f6f2, 0x7fc8ff, 0xffd24a, 0xd8f080],
  winter: [0x302a5c, 0x6a3a9a, 0x3f6ec0, 0xb02a4a, 0x1f8a62, 0xb0743a, 0x9aa4d0, 0x302a5c, 0xd0542a, 0x2a86c8],
  coats: [0x302a5c, 0xa85a34, 0xd0934a, 0x2f5fb0, 0x9a2a58, 0xe6cf9c, 0x2f7a4a, 0xd8403a, 0x6a62a8],
  scarves: [0xd8323c, 0xffd24a, 0x3cb0a0, 0xff8ac0, 0xf6f6f2, 0x8a5ad8, 0xff8a3c],
  suits: [0x302a5c, 0x2f4a90, 0x5a5488, 0x6a4a80],
  courier: [0xffc21a, 0xd8323c, 0x7a5030, 0x2fb07a, 0xff7a1a],
  party: [0xff2e88, 0x1ee3ff, 0xffd400, 0xa75cff, 0x5cff6a, 0xf6f6f2, 0x302a5c],
  sport: [0xff3b4e, 0x2f8bff, 0x3cd38a, 0xffd24a, 0xff8a3c, 0xa75cff, 0x302a5c],
  greys: [0xe8e8ec, 0xc8c8d0, 0xa8a8b4, 0x8a8a96],
  hats: [0xf2e0b0, 0xfaf8f0, 0xe8c88a, 0x302a5c, 0xd8a060],
  kid: [0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xff8ac0, 0xff8a3c],
  dogs: [0xc89050, 0x3a2a20, 0xf2e8d8, 0x8a6a4a, 0x1c1820, 0xd8b080, 0x9a9aa4],
  pram: [0x2f5fb0, 0xb02a6a, 0x1f8a62, 0x302a5c, 0xe6dcc4],
};
export const PAL = P;

/**
 * A walker's clothes for the weather: short sleeves and shorts in the heat, coats, scarves,
 * beanies and gloves in the cold. Each person feels the cold a little differently.
 */
export interface Outfit {
  bareArms: boolean; bareLegs: boolean; skirt: boolean; coat: boolean; scarf: boolean; sunhat: boolean; beanie: boolean; gloves: boolean; hood: boolean;
}

export function dressFor(temp: number, a: Archetype, rnd: () => number): Outfit {
  const t = temp + (rnd() - 0.5) * 8 + (a === 'jogger' ? 10 : a === 'kid' ? 2 : a === 'elder' ? -5 : a === 'suit' ? -3 : 0);
  const o: Outfit = { bareArms: false, bareLegs: false, skirt: false, coat: false, scarf: false, sunhat: false, beanie: false, gloves: false, hood: false };
  if (t >= 24) {
    o.bareArms = rnd() < 0.85; o.bareLegs = rnd() < 0.55; o.skirt = o.bareLegs && rnd() < 0.35;
    o.sunhat = rnd() < (a === 'tourist' ? 0.6 : 0.14);
  } else if (t >= 15) {
    o.bareArms = rnd() < 0.4; o.bareLegs = rnd() < 0.15; o.skirt = o.bareLegs && rnd() < 0.5;
  } else if (t >= 5) {
    o.coat = rnd() < 0.22; o.scarf = rnd() < 0.18;
  } else {
    o.coat = rnd() < 0.6; o.scarf = rnd() < 0.55; o.beanie = rnd() < 0.42; o.gloves = rnd() < 0.5; o.hood = !o.beanie && rnd() < 0.15;
  }
  if (a === 'jogger') { o.coat = false; o.scarf = false; o.skirt = false; o.sunhat = false; o.bareLegs = t >= 8; o.bareArms = t >= 14; }
  if (a === 'suit') { o.bareLegs = false; o.skirt = false; o.bareArms = false; o.sunhat = false; }
  if (a === 'courier') { o.coat = false; o.skirt = false; }
  return o;
}

export interface OutfitParts {
  armBare: THREE.BufferGeometry; shinBare: THREE.BufferGeometry; coat: THREE.BufferGeometry; skirt: THREE.BufferGeometry; scarf: THREE.BufferGeometry;
  sunhat: THREE.BufferGeometry; hood: THREE.BufferGeometry;
  cane: THREE.BufferGeometry; case: THREE.BufferGeometry; cup: THREE.BufferGeometry; phone: THREE.BufferGeometry; parcel: THREE.BufferGeometry;
  shopbag: THREE.BufferGeometry; stroller: THREE.BufferGeometry; dog: THREE.BufferGeometry; leash: THREE.BufferGeometry; camera: THREE.BufferGeometry;
}

const WHITE = 0xfaf8ff;

export function outfitParts(): OutfitParts {
  const fixed = (g: THREE.BufferGeometry, c: number) => ({ g, c, paint: false });
  // a bare forearm and a bare shin: the sleeve and trouser shapes without the cuff and the bunching
  const armBare = bake([{ g: taper(new THREE.CapsuleGeometry(0.05, 0.2, 3, 8).translate(0, -0.12, 0), (y) => 0.85 + (y + 0.25) * 0.3), c: 0xffffff }]);
  const shinBare = bake([
    { g: taper(new THREE.CapsuleGeometry(0.068, 0.28, 3, 10).translate(0, -0.16, 0), (y) => 0.9 + (y + 0.2) * 0.2), c: 0xffffff },
    fixed(new THREE.CylinderGeometry(0.06, 0.062, 0.06, 8).translate(0, -0.3, 0), WHITE), // socks
  ]);
  // a coat's skirt from the waist to the knee (hung off the hips), with its front edge
  const coat = bake([
    { g: taper(new THREE.CylinderGeometry(0.2, 0.25, 0.62, 12, 1, true).translate(0, -0.25, 0), () => 1, () => 0.78), c: 0xffffff },
    fixed(box(0.018, 0.6, 0.01, 0, -0.25, 0.196), COAL),
  ]);
  coat.computeVertexNormals();
  const skirt = bake([{ g: taper(new THREE.CylinderGeometry(0.19, 0.27, 0.34, 12, 1, true).translate(0, -0.1, 0), () => 1, () => 0.8), c: 0xffffff }]);
  // a scarf: a loop round the neck and an end hanging down the front (in chest space)
  const scarf = bake([
    { g: new THREE.TorusGeometry(0.1, 0.045, 6, 12).rotateX(Math.PI / 2).translate(0, 0.58, 0.0), c: 0xffffff },
    { g: box(0.08, 0.3, 0.035, 0.06, 0.42, 0.14).rotateX(-0.08), c: 0xffffff },
    fixed(box(0.082, 0.02, 0.037, 0.06, 0.29, 0.135), WHITE),
  ]);
  // a straw sun hat and a hood (in neck space, like hair)
  const sunhat = bake([
    { g: new THREE.CylinderGeometry(0.13, 0.15, 0.13, 12).translate(0, 0.32, -0.01), c: 0xffffff },
    { g: new THREE.CylinderGeometry(0.3, 0.3, 0.018, 16).translate(0, 0.265, -0.01), c: 0xffffff },
    fixed(new THREE.CylinderGeometry(0.152, 0.152, 0.035, 12).translate(0, 0.28, -0.01), 0xd83a3a),
  ]);
  const hood = bake([{ g: sphere(0.2, 0, 0.19, -0.04, 1, 1.05, 1.08, 12), c: 0xffffff }, fixed(sphere(0.13, 0, 0.16, 0.06, 1, 1.1, 0.5, 10), COAL)]);
  // in-hand things, upright, with the hand at the origin
  const cane = bake([
    { g: new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, -0.5, 0), c: 0xffffff },
    { g: new THREE.TorusGeometry(0.05, 0.018, 5, 8, Math.PI).translate(0.05, 0, 0), c: 0xffffff },
  ]);
  const kase = bake([
    { g: box(0.42, 0.3, 0.1, 0, -0.2, 0), c: 0xffffff },
    fixed(box(0.12, 0.05, 0.02, 0, -0.03, 0), COAL),
    fixed(box(0.43, 0.02, 0.105, 0, -0.12, 0), 0xc8a050),
  ]);
  const cup = bake([
    { g: new THREE.CylinderGeometry(0.042, 0.032, 0.13, 8).translate(0, 0.02, 0.04), c: 0xffffff },
    fixed(new THREE.CylinderGeometry(0.045, 0.045, 0.025, 8).translate(0, 0.095, 0.04), 0x3a2418),
    fixed(new THREE.CylinderGeometry(0.044, 0.04, 0.04, 8).translate(0, 0.01, 0.04), 0x8a5a3a),
  ]);
  const phone = bake([{ g: box(0.075, 0.14, 0.015, 0, 0, 0.03), c: 0xffffff }, fixed(box(0.065, 0.12, 0.002, 0, 0, 0.039), 0x7fd8ff)]);
  const camera = bake([
    { g: box(0.16, 0.1, 0.07, 0, 0, 0), c: 0xffffff },
    fixed(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 10).rotateX(Math.PI / 2).translate(0.02, 0, 0.06), COAL),
    fixed(box(0.03, 0.02, 0.01, -0.05, 0.03, 0.04), WHITE),
  ]);
  const parcel = bake([
    { g: box(0.42, 0.3, 0.32, 0, 0, 0), c: 0xffffff },
    fixed(box(0.43, 0.04, 0.33, 0, 0, 0), 0xe8d8a0),
    fixed(box(0.12, 0.08, 0.005, 0.1, 0.06, 0.163), WHITE),
  ]);
  const shopbag = bake([
    { g: box(0.26, 0.32, 0.12, 0, -0.26, 0), c: 0xffffff },
    fixed(new THREE.TorusGeometry(0.06, 0.01, 4, 8, Math.PI).translate(0, -0.1, 0), COAL),
    fixed(box(0.1, 0.1, 0.002, 0, -0.24, 0.061), WHITE),
  ]);
  // a pushchair: handle at the back, the seat and hood ahead, four wheels (origin on the ground under the handle)
  const wheel = (x: number, z: number) => fixed(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 10).rotateZ(Math.PI / 2).translate(x, 0.09, z), COAL);
  const stroller = bake([
    { g: box(0.42, 0.28, 0.5, 0, 0.5, 0.48), c: 0xffffff },
    { g: new THREE.SphereGeometry(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.9, 0.85, 0.7).rotateX(-0.7).translate(0, 0.64, 0.66), c: 0xffffff },
    fixed(box(0.44, 0.03, 0.03, 0, 0.98, 0.02), COAL),
    fixed(box(0.03, 0.62, 0.03, 0.2, 0.66, 0.2).rotateX(0.55), 0x8a8a96),
    fixed(box(0.03, 0.62, 0.03, -0.2, 0.66, 0.2).rotateX(0.55), 0x8a8a96),
    fixed(box(0.03, 0.4, 0.03, 0.2, 0.3, 0.55), 0x8a8a96),
    fixed(box(0.03, 0.4, 0.03, -0.2, 0.3, 0.55), 0x8a8a96),
    wheel(0.22, 0.18), wheel(-0.22, 0.18), wheel(0.22, 0.72), wheel(-0.22, 0.72),
  ]);
  // a dog (origin on the ground under its middle, facing +z)
  const leg = (x: number, z: number) => ({ g: new THREE.CylinderGeometry(0.035, 0.03, 0.26, 6).translate(x, 0.13, z), c: 0xffffff });
  const dog = bake([
    { g: new THREE.CapsuleGeometry(0.1, 0.3, 3, 8).rotateX(Math.PI / 2).translate(0, 0.33, 0), c: 0xffffff },
    { g: sphere(0.1, 0, 0.46, 0.26, 0.95, 0.9, 1.1, 8), c: 0xffffff },
    { g: sphere(0.05, 0, 0.43, 0.36, 0.9, 0.8, 1.2, 6), c: 0xffffff },
    { g: new THREE.ConeGeometry(0.04, 0.1, 4).rotateX(-0.3).translate(0.06, 0.56, 0.22), c: 0xffffff },
    { g: new THREE.ConeGeometry(0.04, 0.1, 4).rotateX(-0.3).translate(-0.06, 0.56, 0.22), c: 0xffffff },
    { g: new THREE.CylinderGeometry(0.018, 0.03, 0.22, 5).rotateX(-0.9).translate(0, 0.42, -0.26), c: 0xffffff },
    leg(0.06, 0.14), leg(-0.06, 0.14), leg(0.06, -0.14), leg(-0.06, -0.14),
    fixed(sphere(0.022, 0, 0.45, 0.41), COAL),
    fixed(new THREE.TorusGeometry(0.075, 0.014, 4, 10).rotateX(Math.PI / 2 - 0.4).translate(0, 0.42, 0.18), 0xd8323c),
  ]);
  // a leash: unit length up +y, stretched between hand and collar
  const leash = bake([{ g: new THREE.CylinderGeometry(0.008, 0.008, 1, 4).translate(0, 0.5, 0), c: 0xffffff }]);
  return { armBare, shinBare, coat, skirt, scarf, sunhat, hood, cane, case: kase, cup, phone, parcel, shopbag, stroller, dog, leash, camera };
}
