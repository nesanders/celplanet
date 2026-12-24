import { minRect, pointInRing, ringArea, ringCentroid, bounds, type Pts } from './geom';

// Places with a use of their own that the map gives as an outline and a tag or two: skateparks,
// courts and pitches, swimming pools, building sites, outdoor gyms, dog parks, graveyards, marinas.
// What stands in them is up to world/venues.

export type VenueKind = 'skatepark' | 'court' | 'track' | 'pool' | 'site' | 'gym' | 'dogs' | 'graves' | 'marina' | 'farm';
export interface Venue {
  kind: VenueKind; outer: Pts; holes: Pts[]; name?: string;
  /** what's played there, lower case, the first that's listed; on a farm, what the land's for: field, vine, orchard, allotment, glass, yard */
  sport?: string;
  /** a pool up on a roof */
  roof?: boolean;
  /** a graveyard's faith, when the map says */
  faith?: string;
  /** beach courts, clay, grass… as mapped; on a farm, the crop */
  surface?: string;
  /** mapped as a point: the outline is a guess */
  guess?: boolean;
}

/** what kind of place these tags make, if it's one that's out in the open */
export function venueOf(t: Record<string, string>): Omit<Venue, 'outer' | 'holes'> | null {
  const le = t.leisure, sp = (t.sport ?? '').toLowerCase().split(/[;,]/).map((s) => s.trim());
  if (t.building && t.building !== 'no') return null;
  const layer = parseFloat(t.layer);
  if (t.location === 'underground' || t.location === 'indoor' || t.indoor === 'yes' || t.covered === 'yes' || t.tunnel === 'yes' || layer < 0) return null;
  const base = { name: t.name, surface: t.surface };
  if (le === 'skatepark' || le === 'skate_park' || (/^(pitch|track|sports_centre|park|playground)$/.test(le ?? '') && sp.some((s) => /^(skateboard|skateboarding|skate|bmx|scooter)$/.test(s)))) return { kind: 'skatepark', ...base };
  if (le === 'pitch') return { kind: 'court', sport: sp[0] || undefined, ...base };
  if (le === 'track') return { kind: 'track', sport: sp[0] || undefined, ...base };
  if (le === 'swimming_pool') return { kind: 'pool', roof: /^(roof|rooftop)$/.test(t.location ?? '') || layer > 0 || undefined, ...base };
  if (t.landuse === 'construction') return { kind: 'site', ...base };
  if (le === 'fitness_station') return { kind: 'gym', ...base };
  if (le === 'dog_park') return { kind: 'dogs', ...base };
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return { kind: 'graves', faith: t.religion, ...base };
  const farm = ({ farmland: 'field', vineyard: 'vine', orchard: 'orchard', allotments: 'allotment', greenhouse_horticulture: 'glass', plant_nursery: 'glass', farmyard: 'yard' } as Record<string, string>)[t.landuse];
  if (farm) return { kind: 'farm', sport: farm, name: t.name, surface: t.crop ?? t.produce ?? t.trees };
  if (le === 'marina') return { kind: 'marina', ...base };
  return null;
}

/** the same place mapped twice (a pitch as an area and as a point, a churchyard inside a cemetery) counts once */
export function settleVenues(list: Venue[]): Venue[] {
  const out: Venue[] = [];
  const A = (v: Venue) => Math.abs(ringArea(v.outer));
  for (const v of list.slice().sort((a, b) => Number(!!a.guess) - Number(!!b.guess) || A(b) - A(a))) {
    const [x, z] = ringCentroid(v.outer);
    if (out.some((o) => o.kind === v.kind && pointInRing(x, z, o.outer) && (v.guess || A(v) > A(o) * 0.7 || v.kind === 'graves'))) continue;
    out.push(v);
  }
  return out;
}

/** how well a rectangle fits an outline: 1 is a perfect box */
export function boxy(outer: Pts) { const r = minRect(outer); return Math.abs(ringArea(outer)) / Math.max(1, r.area); }

/** the middle of the roomiest part of an outline, and how far it is to the nearest edge */
export function roomiest(outer: Pts, holes: Pts[] = []): { x: number; z: number; r: number } {
  const b = bounds(outer), W = Math.max(b.maxX - b.minX, b.maxZ - b.minZ), best = { x: 0, z: 0, r: -1 };
  const edge = (x: number, z: number) => {
    if (!pointInRing(x, z, outer) || holes.some((h) => pointInRing(x, z, h))) return -1;
    let d = Infinity;
    for (const r of [outer, ...holes]) for (let i = 0, n = r.length; i < n; i += 2) {
      const ax = r[i], az = r[i + 1], bx = r[(i + 2) % n] - ax, bz = r[(i + 3) % n] - az, l = bx * bx + bz * bz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l));
      d = Math.min(d, Math.hypot(ax + bx * t - x, az + bz * t - z));
    }
    return d;
  };
  let cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, s = W / 2;
  for (let k = 0; k < 4; k++, s /= 4) {
    for (let i = -7; i <= 7; i++) for (let j = -7; j <= 7; j++) {
      const x = cx + (i / 7) * s, z = cz + (j / 7) * s, r = edge(x, z);
      if (r > best.r) { best.x = x; best.z = z; best.r = r; }
    }
    cx = best.x; cz = best.z;
  }
  return best;
}
