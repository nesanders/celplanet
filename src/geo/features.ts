import { ringArea, ringCentroid, type Pts } from './geom';

// Everything else the map knows how to say about a place that's worth building: ski runs and lifts,
// tanks, pipelines and dockside cranes, castle walls, race tracks, quarries, pylons and wind farms,
// zoos and what's in them, golf courses, lifeguards, lock gates, geysers. They're only sorted here;
// world/venues builds each kind.

type Tags = Record<string, string>;
export type FeatKind =
  | 'piste' | 'lift' | 'pylon' | 'snowgun' | 'tank' | 'silo' | 'pipe' | 'belt' | 'yard' | 'fort' | 'gate' | 'cannon'
  | 'race' | 'stand' | 'quarry' | 'wires' | 'turbine' | 'solar' | 'substation' | 'zoo' | 'animal' | 'golf' | 'guard' | 'lock' | 'geyser' | 'spring';
export interface Feat {
  kind: FeatKind; sub: string; shape: 'point' | 'line' | 'area';
  /** the point, the line or the outline */
  pts: Pts; holes: Pts[]; x: number; z: number; area: number; name?: string; h?: number; w?: number;
  /** a line cut off by the edge of the square, at its start and its end */
  cut: [boolean, boolean];
  /** a few of its own tags */
  t: Tags;
}

export const metres = (v?: string): number | undefined => {
  if (!v) return undefined;
  // (2-15 ft: the most it does)
  const m = v.match(/[\d.]+/g); if (!m) return undefined;
  const n = Math.max(...m.map(Number)); return isFinite(n) && n > 0 ? (/ft|feet|'/.test(v) ? n * 0.3048 : n) : undefined;
};
const no = (v?: string) => !v || v === 'no';
const under = (t: Tags) => /^(underground|underwater|indoor)$/.test(t.location ?? '') || t.tunnel === 'yes' || t.indoor === 'yes' || parseFloat(t.layer) < 0;

/** what kind these tags make; `take`: nothing else is to be made of it */
export function featOf(t: Tags, shape: Feat['shape']): { kind: FeatKind; sub: string; take: boolean } | null {
  const area = shape === 'area', line = shape === 'line', b = !no(t.building) && t.building !== 'roof', f = (kind: FeatKind, sub = '', take = true) => ({ kind, sub, take });
  const p = t['piste:type'];
  if (p && shape !== 'point' && /^(downhill|snow_park|sled|sleigh|playground)$/.test(p.split(';')[0])) return f('piste', p.split(';')[0], line);
  if (t.aerialway) {
    if (t.aerialway === 'pylon') return shape === 'point' ? f('pylon') : null;
    if (/^(cable_car|gondola|mixed_lift|chair_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet|zip_line)$/.test(t.aerialway)) return line ? f('lift', t.aerialway) : null;
    return null;
  }
  const m = t.man_made ?? '';
  if (m === 'snow_cannon') return f('snowgun');
  if (/^(storage_tank|gasometer)$/.test(m) || /^(storage_tank|gasometer)$/.test(t.building ?? '')) return shape !== 'line' && !under(t) ? f('tank', t.content ?? '') : null;
  if (m === 'silo' || m === 'bunker_silo' && false || t.building === 'silo') return shape !== 'line' ? f('silo', t.content ?? '') : null;
  if (m === 'pipeline') return line && !under(t) && !/^(underground|underwater)$/.test(t.location ?? 'overground') && (!!t.location || t.bridge === 'yes') ? f('pipe', t.substance ?? '') : line ? f('pipe', 'buried') : null;
  if (m === 'goods_conveyor' || m === 'conveyor') return line ? f('belt') : null;
  if (t.highway === 'raceway') return shape === 'point' ? null : f('race', t.sport ?? 'motor');
  if (area && t.building === 'grandstand') return f('stand');
  if (area && !b && (t.landuse === 'quarry')) return f('quarry', t.resource ?? '', false);
  if (area && !b && (t.landuse === 'port' || /^(port|container_terminal|shipyard|container|harbour)$/.test(t.industrial ?? '') || t.landuse === 'industrial' && /container|terminal|\bport\b|dock|shipyard|wharf/i.test(t.name ?? '') || /^(container_terminal)$/.test(t['seamark:harbour:category'] ?? ''))) return f('yard', t.industrial ?? 'port', false);
  if (t.power) {
    if (/^(line|minor_line)$/.test(t.power)) return line ? f('wires', t.power) : null;
    if (/^(tower|pole|portal|catenary_mast)$/.test(t.power)) return null;
    const src = `${t['generator:source'] ?? ''} ${t['plant:source'] ?? ''}`;
    if (t.power === 'generator' && /wind/.test(src)) return /vertical/.test(t['generator:type'] ?? '') ? null : f('turbine');
    if (/^(generator|plant)$/.test(t.power) && /solar/.test(src)) return area && !b && t.location !== 'roof' && t['generator:place'] !== 'roof' ? f('solar', t.power, t.power === 'generator') : f('solar', 'roof');
    if (t.power === 'substation') return area && !b && !under(t) ? f('substation', '', false) : null;
    return null;
  }
  if (t.golf) return shape === 'line' ? (/^(hole|cartpath|path)$/.test(t.golf) ? f('golf', t.golf, t.golf === 'hole') : null) : b ? null : /^(bunker|green|tee|fairway|rough|pin|driving_range|putting|putting_green)$/.test(t.golf) ? f('golf', t.golf, shape === 'point' || t.golf !== 'driving_range') : null;
  if (t.tourism === 'zoo' && !b) return area ? f('zoo', '', false) : null;
  if (t.attraction === 'animal' || /^(enclosure|aviary|petting_zoo|birds|falconry|wildlife_park)$/.test(t.zoo ?? '')) return shape === 'line' ? null : f('animal', animalIn(t), !b);
  if (t.emergency === 'lifeguard' || t.emergency === 'lifeguard_tower' || t.emergency === 'lifeguard_base' || t.lifeguard) return shape === 'point' ? f('guard') : null;
  if (t.waterway === 'lock_gate') return shape === 'area' ? f('lock', 'block') : f('lock', shape);
  if (t.natural === 'geyser') return f('geyser');
  if (t.natural === 'hot_spring') return shape === 'line' ? null : f('spring', t.leisure === 'swimming_pool' ? 'bath' : '');
  const h = t.historic ?? '';
  if (h === 'cannon') return f('cannon');
  if (h === 'city_gate' || h === 'castle_gate') return b || shape === 'line' ? null : f('gate', '', shape === 'point');
  if (area && !b && (/^(fort|fortress)$/.test(h) || h === 'castle' && /fort|citadel|star/.test(t.castle_type ?? ''))) return f('fort', '', false);
  return null;
}

/** which animal it says, or '' */
export function animalIn(t: Tags): string {
  return `${t.animal ?? ''} ${t['name:en'] ?? ''} ${t.name ?? ''} ${t.species ?? t.taxon ?? t.genus ?? ''} ${t['species:en'] ?? ''} ${t.zoo ?? ''}`.trim().toLowerCase();
}

const KEEP = /^(piste:|aerialway|content|resource|height|width|diameter|rotor|generator:|golf|par|ref|sport|name|raceway|geyser|bridge|layer|oneway|service|surface|voltage|crane|cables|substance|duration)/;
export function makeFeat(t: Tags, q: { kind: FeatKind; sub: string }, shape: Feat['shape'], pts: Pts, holes: Pts[] = [], cut: [boolean, boolean] = [false, false]): Feat {
  const n = pts.length >> 1, [x, z] = shape === 'area' ? ringCentroid(pts) : [pts[(n >> 1) * 2], pts[(n >> 1) * 2 + 1]], k: Tags = {};
  for (const a in t) if (KEEP.test(a)) k[a] = t[a];
  return { kind: q.kind, sub: q.sub, shape, pts, holes, x, z, area: shape === 'area' ? Math.abs(ringArea(pts)) : 0, name: t.name, h: metres(t.height), w: metres(t.width) ?? metres(t.diameter), cut, t: k };
}

/** is this a place people ski? (then it's winter there) */
export const skiing = (l: Feat[]) => l.filter((f) => f.kind === 'piste' && f.sub === 'downhill').length >= 3;

/** the same thing given twice (a run as a line and as an outline keeps both: one's the way down it) */
export function settleFeats(l: Feat[]): Feat[] {
  const seen = new Set<string>();
  return l.filter((f) => { const k = `${f.kind}${f.sub}${f.shape}${Math.round(f.x)},${Math.round(f.z)},${Math.round(f.area)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
