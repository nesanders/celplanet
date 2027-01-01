import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import type { Room } from '../world/interiors';
import { apart, everyMate } from './progress';
import type { Mate } from './recruits';
import type { Look } from './character';
import { ringCentroid } from '../geo/geom';
import type { FeatKind } from '../geo/features';
import { ANIMALS, byTheSea, homeOf, rangeOf, type Fauna } from '../sim/fauna';
import { BOAT_KINDS, type BoatKind } from '../sim/boatkit';
import type { PlaneKind } from '../sim/planekit';
import { TRAIN_SORTS, type Trains } from '../sim/trains';
import { CHARACTERS, type Locals, type SpotKind } from '../sim/locals';
import { CREWS, type Gangs } from '../sim/gangs';
import { KINDS, type Boomboxes } from '../sim/boomboxes';
import type { Boats } from '../sim/boats';
import type { Flights } from '../sim/flights';
import type { Crowd } from '../sim/crowd';

// The field guide: every kind of thing there is to come across, ticked off by getting close to one
// and looking at it for a moment. There's a list for each square mile (what's really about there,
// to be found from scratch, with something to show for finding all of it) and one for the whole
// world, which only ever grows. Both are kept on this device between visits.

export type Cat = 'animal' | 'folk' | 'crew' | 'radio' | 'scene' | 'boat' | 'train' | 'plane' | 'room' | 'art' | 'big' | 'place';
export const CATS: [Cat, string][] = [['animal', 'ANIMALS'], ['folk', 'CHARACTERS'], ['crew', 'SKATE CREWS'], ['radio', 'BOOM BOXES'], ['scene', 'STREET LIFE'], ['boat', 'BOATS'], ['train', 'TRAINS'], ['plane', 'PLANES'],
  ['room', 'ROOMS'], ['art', 'ART & MONUMENTS'], ['big', 'BIG THINGS'], ['place', 'PLACES']];
export interface Entry { id: string; cat: Cat; key: string; name: string; clue: string }
/** the ones whose picture is a photo of the real thing, taken as you find it; the rest pose for theirs */
export const SNAPPED = new Set<Cat>(['scene', 'room', 'art', 'big', 'place']);

const HOME: Partial<Record<string, string>> = {
  park: 'in the parks', grass: 'on open grass', wood: 'among the trees', scrub: 'in the scrub', water: 'on the water', wetland: 'in the marshes', sand: 'on the sand', plaza: 'on the squares', farmland: 'out in the fields',
};
const LANDS: Record<string, string> = {
  na: 'North America', latam: 'Latin America', uk: 'Britain & Ireland', nordic: 'the Nordics', eu: 'Europe', med: 'the Mediterranean', mena: 'the Middle East', africa: 'Africa', south_asia: 'South Asia',
  se_asia: 'Southeast Asia', japan: 'Japan', east_asia: 'East Asia', oceania: 'Australia & New Zealand',
};
const SPOT: Record<SpotKind, string> = {
  plaza: 'a square', park: 'a park', ped: 'a street without cars', street: 'an ordinary street', crossing: 'a crossing', food: 'somewhere to eat', water: 'the water', beach: 'the beach', tall: 'a tall building', wild: 'the wilds', station: 'a station', arena: 'a stadium',
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const NAMES: Record<string, string> = { sika: 'Sika deer', lizard: 'Monitor lizard', heron: 'Heron', buffalo: 'Water buffalo', polarbear: 'Polar bear', piper: 'Sandpiper', shell: 'Seashells' };

type Row = [key: string, name: string, clue: string];
const BOAT: Record<BoatKind, [string, string]> = {
  row: ['Rowing boat', 'Two oars, going backwards'], swan: ['Swan pedalo', 'A big white bird with seats in it'], canoe: ['Canoe', 'One paddle, two ends'], kayak: ['Kayak', 'Low in the water, and quick to turn'],
  dinghy: ['Sailing dinghy', 'One small sail'], yacht: ['Yacht', 'A tall sail, where the water is deep'], speed: ['Speedboat', 'Listen for the engine'], jetski: ['Jet ski', 'A motorbike, more or less'],
  fishing: ['Fishing boat', 'Gulls follow it home'], taxi: ['Water taxi', 'A ride with no wheels'], tour: ['Tour boat', 'Rows of seats, all facing the view'], barge: ['Barge', 'Long, slow and flat'], tug: ['Tug', 'Small and very strong'],
  ferry: ['Ferry', 'Over and back, all day'], ship: ['Container ship', 'The biggest thing afloat'], steamer: ['Paddle steamer', 'Look for the wheel at the back'], motoryacht: ['Motor yacht', "Somebody's very large toy"],
  gondola: ['Gondola', 'Black, slim, and in one city above all'], longtail: ['Longtail boat', 'Its engine is on a stick, in Southeast Asia'], junk: ['Junk', 'Red ribbed sails, in the South China Sea'], dhow: ['Dhow', 'A leaning sail, in Arabia and East Africa'],
};
const PLANE: Record<PlaneKind, [string, string]> = {
  light: ['Light aircraft', 'One propeller, buzzing over almost anywhere'], prop: ['Turboprop', 'Two propellers, on short hops'], biz: ['Business jet', 'Small, sharp, and parked by itself'], regional: ['Regional jet', 'The smaller one at the gate'],
  jet: ['Airliner', 'At nearly every airport'], wide: ['Wide-body jet', 'Needs a very long runway'], jumbo: ['Jumbo', 'Two decks, at the biggest airports'],
};
const TRAIN: Record<string, [string, string]> = {
  tram: ['Tram', 'On rails, in the road'], light_rail: ['Light rail', 'Something between a tram and a train'], subway: ['Metro train', 'It comes up for air here and there'], rail: ['Passenger train', 'On the main line'],
  narrow_gauge: ['Little train', 'On a narrow track, taking its time'], monorail: ['Monorail', 'One rail, well overhead'], goods: ['Goods train', 'A long one, that stops for nobody'],
};
const SCENE: Row[] = [
  ['cypher', 'Dance cypher', 'A ring of people round somebody spinning'], ['capoeira', 'Capoeira', 'A fight that is really a dance'], ['speech', 'Speaker', 'Somebody has a lot to say'], ['protest', 'March', 'Follow the placards'],
  ['taichi', 'Tai chi', 'Everybody moving very slowly at once'], ['drums', 'Drum circle', 'You will hear it first'], ['dance', 'Dance class', 'All in step, out in the open'], ['picnic', 'Picnic', 'A blanket on the grass'],
  ['beach', 'Beach day', 'Towels and parasols'], ['yard', 'Playtime', 'Children, running'], ['pickup', 'Pickup game', 'Ten players and one ball'], ['cafe', 'Café tables', 'Coffee on the pavement'], ['yoga', 'Yoga', 'Mats in the park'],
  ['busstop', 'Bus queue', 'A line, waiting'], ['chess', 'Chess', 'Two thinking, some watching'], ['market', 'Street market', 'Stalls, and people picking things over'], ['fishing', 'Fishing', 'Rods over the water'],
];
const ROOM: Row[] = [
  ['station', 'Station hall', 'A great room with trains to catch'], ['gallery', 'Gallery', 'Pictures on white walls'], ['market', 'Arcade', 'A way through, with shops along it'], ['warehouse', 'Loading bay', 'Crates and ramps, behind a roller door'], ['depot', 'Warehouse', 'Racks to the roof, and a belt going up'],
  ['garage', 'Parking garage', 'Round and round, up and up'], ['mall', 'Mall', 'Escalators and a fountain under glass'], ['lobby', 'Lobby', 'At the foot of a very tall building'],
  ['skate', 'Skate hall', 'Ramps, with a roof on'], ['bowling', 'Bowling alley', 'Ten pins to a lane, and no rule about how'], ['games', 'Game centre', 'Dark, loud and flashing'], ['court', 'Sports hall', 'A hoop at each end and a game going'], ['baths', 'Empty baths', 'Somebody let the water out'],
  ['food', 'Food hall', 'Long tables under lanterns'], ['theatre', 'Picture house', 'Red seats and one film'], ['garden', 'Winter garden', 'Palms under glass'], ['servers', 'Data centre', 'Rows of machines, winking'], ['library', 'Library', 'Shelves, lamps and quiet'], ['secret', 'Secret room', 'A lamp and an arrow, where there should be nothing'],
];
const ART: Row[] = [
  ['statue', 'Statue', 'Somebody important, holding still'], ['bust', 'Bust', 'Head and shoulders only'], ['sculpture', 'Sculpture', 'Nobody agrees what it is'], ['mural', 'Mural', 'A whole wall, painted by somebody else'], ['obelisk', 'Obelisk', 'Four sides and a point'],
  ['column', 'Column', 'Very tall, with somebody on top'], ['cross', 'Cross', 'On a hill, or by a road'], ['monument', 'Monument', 'A stone with names on it'], ['carving', 'Cliff carving', 'A mountain with a face'],
];
const BIG: Row[] = [
  ['crane', 'Tower crane', 'Over a building site'], ['water_tower', 'Water tower', 'A tank on legs'], ['chimney', 'Chimney', 'The tallest brick thing around'], ['lighthouse', 'Lighthouse', 'Where the land stops'], ['cooling', 'Cooling tower', 'It makes its own clouds'],
  ['needle', 'Observation tower', 'The view from the top is the point of it'], ['tower', 'Lattice tower', 'All steel, and you can see through it'], ['mast', 'Mast', 'Thin, tall, and held up by wires'], ['windmill', 'Windmill', 'Sails, on land'],
  ['falls', 'Waterfall', 'The river goes over the edge'], ['coaster', 'Roller coaster', 'Screaming, then a pause, then screaming'], ['wheel', 'Ferris wheel', 'Slow, round and high'], ['carousel', 'Carousel', 'Horses that go nowhere'], ['drop', 'Drop tower', 'Up slowly, down fast'],
  ['swings', 'Swing ride', 'Chairs on chains'], ['ship', 'Pirate ship', 'It sails without water'], ['pendulum', 'Pendulum ride', 'A swing for people who dislike breakfast'], ['cups', 'Teacups', 'Spinning crockery'], ['planes', 'Little planes', 'Round and round, for small pilots'], ['bumper', 'Bumper cars', 'Bad driving, on purpose'],
];
const PLACE: Row[] = [
  ['skatepark', 'Skatepark', 'Built for you'], ['court', 'Court', 'Lines on the ground and a net or a hoop'], ['track', 'Running track', 'Red, and round'], ['pool', 'Swimming pool', 'Blue, with lanes'], ['site', 'Building site', 'Fences, sand and cement'], ['gym', 'Outdoor gym', 'Bars to hang from'],
  ['dogs', 'Dog park', 'A fence, and a lot of opinions'], ['graves', 'Graveyard', 'Quiet, in rows'], ['marina', 'Marina', 'Masts, close together'], ['farm', 'Farmland', 'Crops, in lines'], ['playground', 'Playground', 'Slides and swings'],
  ['ruins', 'Ruins', 'What is left of somewhere old'], ['dig', 'Dig', 'String, trowels and a square hole'], ['slope', 'Ski slope', 'White, and all downhill'], ['lift', 'Ski lift', 'The easy way up a mountain'], ['port', 'Container port', 'Boxes on boxes, and tall cranes'], ['tank', 'Storage tank', 'Round, with a stair up the outside'],
  ['castle', 'Castle walls', 'Battlements, and a walk along the top'], ['race', 'Race track', 'Red and white at the corners'], ['quarry', 'Quarry', 'A hill cut into steps'], ['wind', 'Wind turbine', 'Three blades, on a windy day'], ['pylon', 'Pylon', 'Wires, striding off over the fields'], ['solar', 'Solar farm', 'Rows and rows, facing the sun'],
  ['zoo', 'Zoo', 'Follow the signs with a paw on'], ['golf', 'Golf course', 'A flag in a very neat lawn'], ['seaside', 'Beach', 'Where the sand meets the waves'], ['lock', 'Lock', 'Gates across a canal'], ['geyser', 'Geyser', 'Wait for it'], ['spring', 'Hot spring', 'A rainbow in the ground'],
];
/** which of those each kind of thing on the map is (geo/features.ts), and how near you have to be */
const FEAT: Partial<Record<FeatKind, [id: string, near: number, up?: number]>> = { piste: ['slope', 26], lift: ['lift', 34, 6], yard: ['port', 60, 5], tank: ['tank', 32, 4], fort: ['castle', 45, 4], gate: ['castle', 32, 5], race: ['race', 26], quarry: ['quarry', 55, 3], turbine: ['wind', 95, 30], wires: ['pylon', 55, 16], solar: ['solar', 34], animal: ['zoo', 24], golf: ['golf', 28], lock: ['lock', 32], geyser: ['geyser', 26], spring: ['spring', 22] };

const row = (cat: Cat, l: Row[]): Entry[] => l.map(([key, name, clue]) => ({ id: `${cat}:${key}`, cat, key, name, clue }));
const range = (id: string) => { const r = rangeOf(id); return r.length > 6 ? 'many parts of the world' : r.map((x) => LANDS[x] ?? x).join(', ').replace(/, ([^,]*)$/, ' and $1'); };
export const ENTRIES: Entry[] = [
  ...row('animal', ANIMALS.map((id) => { if (!rangeOf(id).length) return [id, NAMES[id] ?? cap(id), byTheSea(id) ? 'On a beach, near the waves' : 'In a zoo'] as Row; const h = [...new Set(homeOf(id).map((k) => HOME[k]).filter(Boolean))].slice(0, 2); return [id, NAMES[id] ?? cap(id), `${cap(h.join(' or '))}, in ${range(id)}`] as Row; })),
  ...row('folk', CHARACTERS.map((c) => [c.id, c.name.replace(/^The /, ''), `Try ${c.where.slice(0, 2).map((w) => SPOT[w]).join(' or ')}`] as Row)),
  ...row('crew', CREWS.map((c) => [c.name, cap(c.name.toLowerCase()).replace(/ \w/g, (m) => m.toUpperCase()), `“${cap(c.motto)}”`] as Row)),
  ...row('radio', KINDS.map((k) => [k.id, ({ strutter: 'Box on the shoulder', cruiser: 'Rolling tube', holder: 'Box in the air', backpack: 'Speaker stack', carrier: 'Box by the handle' } as Record<string, string>)[k.id] ?? cap(k.id), k.skates ? 'Music, coming past on skates' : 'Follow the music'] as Row)),
  ...row('scene', SCENE), ...row('boat', BOAT_KINDS.map((k) => [k, ...BOAT[k]] as Row)), ...row('train', TRAIN_SORTS.map((k) => [k, ...(TRAIN[k] ?? [cap(k), 'On the rails'])] as Row)),
  ...row('plane', (Object.keys(PLANE) as PlaneKind[]).map((k) => [k, ...PLANE[k]] as Row)), ...row('room', ROOM), ...row('art', ART), ...row('big', BIG), ...row('place', PLACE),
];
export const ENTRY = new Map(ENTRIES.map((e) => [e.id, e]));

// ---- what's kept -----------------------------------------------------------------------------

const KEY = 'celplanet.guide', MAX = 250;
/** squares whose middles are this near each other are the same map (m) */
const SAME = 400;
export interface GuidePlace { lat: number; lon: number; name: string; ids: string[]; t: number; /** how many there were when the last was found, and when that was */ done?: number; of?: number }
/** somebody who's ridden with you (recruits.ts): who they are, where you met, and what you did for them */
export interface Friend { id: string; name: string; crew: string; look: Look; at: string; lat: number; lon: number; t: number; did?: Mate['did'] | 'favour' }
export interface GuideBook { all: Record<string, { t: number; at: string }>; places: GuidePlace[]; friends: Friend[] }
const FRIENDS = 150;
/** (anybody kept from before it was written down did have something done for them) */
const owing = (m: Mate): Friend['did'] => m.did ?? (m.mark ? 'mark' : 'favour');
/** all of them, newest first: those joined before the guide kept them too */
export function friends(book = readGuide()): Friend[] {
  const out = book.friends.slice(), had = new Set(out.map((f) => f.id));
  for (const m of everyMate()) if (!had.has(m.id)) { had.add(m.id); out.push({ id: m.id, name: m.name, crew: m.crew, look: m.look, at: '', lat: m.at?.[0] ?? 0, lon: m.at?.[1] ?? 0, t: 0, did: owing(m) }); }
  return out.sort((a, b) => b.t - a.t);
}
export function readGuide(): GuideBook {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      all: s.all && typeof s.all === 'object' ? s.all : {},
      places: Array.isArray(s.places) ? s.places.filter((p: GuidePlace) => p && isFinite(p.lat) && isFinite(p.lon) && Array.isArray(p.ids)) : [],
      friends: Array.isArray(s.friends) ? s.friends.filter((f: Friend) => f && typeof f.id === 'string' && typeof f.name === 'string' && typeof f.crew === 'string' && f.look && typeof f.look === 'object') : [],
    };
  } catch { return { all: {}, places: [], friends: [] }; }
}

// ---- spotting --------------------------------------------------------------------------------

/** something there is to see, just now: where its middle is, how big it is, how near is near enough */
export interface Thing { id: string; x: number; y: number; z: number; r: number; near: number; /** its room, which you have to be in */ room?: Room; /** nothing can be in the way */ sky?: boolean }
export interface GuideSources { city: City; fauna: Fauna | null; crowd: Crowd | null; locals: Locals | null; gangs: Gangs | null; boomboxes: Boomboxes | null; boats: Boats | null; trains: Trains | null; flights: Flights | null }
const TICK = 0.16, DWELL = 0.45;
const v = new THREE.Vector3();

export class Guide implements Actor {
  /** the kinds of thing there are in this square (and whatever else has turned up in it) */
  readonly here: Entry[];
  readonly place: GuidePlace;
  private book = readGuide();
  private got: Set<string>;
  private want = new Set<string>();
  private fixed: Thing[] = [];
  private t = 0;
  private seenFor = new Map<string, number>();

  constructor(private src: GuideSources, at: { lat: number; lon: number; name: string },
    private onSpot: (e: Entry, first: boolean, n: number, of: number, thing: Thing) => void, private onDone: (of: number) => void) {
    let best: GuidePlace | null = null, bd = SAME;
    for (const p of this.book.places) { const d = apart(p.lat, p.lon, at.lat, at.lon); if (d < bd) { bd = d; best = p; } }
    this.place = best ?? { lat: at.lat, lon: at.lon, name: at.name, ids: [], t: Date.now() };
    if (at.name) this.place.name = at.name;
    this.place.ids = this.place.ids.filter((id) => ENTRY.has(id));
    this.got = new Set(this.place.ids);
    this.fixed = this.standing();
    const ids = new Set<string>(this.got), { fauna, crowd, locals, gangs, boomboxes, boats, trains, city } = src;
    for (const t of this.fixed) ids.add(t.id);
    for (const a of fauna?.animals ?? []) ids.add(`animal:${a.sp.id}`);
    for (const c of locals?.list ?? []) ids.add(`folk:${c.def.id}`);
    for (const g of gangs?.gangs ?? []) ids.add(`crew:${g.crew.name}`);
    for (const b of boomboxes?.list ?? []) ids.add(`radio:${b.kind.id}`);
    for (const g of crowd?.gatherings ?? []) if (!g.g.room) ids.add(`scene:${g.g.kind}`);
    for (const b of boats?.list ?? []) ids.add(`boat:${b.st.kind}`);
    for (const t of trains?.trains ?? []) ids.add(`train:${sortOf(t)}`);
    // (parked, so sure to be there: the ones that fly over are extra)
    for (const p of city.field.parked) ids.add(`plane:${p.kind}`);
    this.here = ENTRIES.filter((e) => ids.has(e.id));
    for (const e of ENTRIES) if (!this.got.has(e.id)) this.want.add(e.id);
  }

  get found() { return this.got.size; }
  get total() { return this.here.length; }
  has(id: string) { return this.got.has(id); }
  get all() { return this.book.all; }
  get places() { return this.book.places; }
  /** everyone who's ridden with you, and those of them you met on this map */
  get friends() { return friends(this.book); }
  get met() { return this.friends.filter((f) => apart(f.lat, f.lon, this.place.lat, this.place.lon) < SAME); }
  /** somebody's joined you: written in, and their crew with them (you've certainly seen it). True if they're new to the book */
  befriend(m: Mate, before: boolean): boolean {
    const id = `crew:${m.crew}`, fresh = !this.book.friends.some((f) => f.id === m.id);
    if (fresh) { const here = apart(m.at[0], m.at[1], this.place.lat, this.place.lon) < SAME; this.book.friends = [{ id: m.id, name: m.name, crew: m.crew, look: m.look, at: here ? this.place.name : '', lat: m.at[0], lon: m.at[1], t: before ? 0 : Date.now(), did: before ? owing(m) : m.did }, ...this.book.friends].slice(0, FRIENDS); }
    if (ENTRY.has(id) && !this.got.has(id)) this.find({ id, x: 0, y: 0, z: 0, r: 1, near: 1 }); else if (fresh) this.save();
    return fresh && !before;
  }

  /** what stays put */
  private standing(): Thing[] {
    const { city } = this.src, { md, world } = city, out: Thing[] = [], lim = md.half - 4;
    const add = (id: string, x: number, y: number, z: number, r: number, near: number, more: Partial<Thing> = {}) => { if (ENTRY.has(id) && Math.abs(x) < lim && Math.abs(z) < lim) out.push({ id, x, y, z, r, near, ...more }); };
    const ART_KEYS = new Set(ART.map((a) => a[0]));
    for (const w of city.features.works) add(`${ART_KEYS.has(w.what) ? 'art' : 'big'}:${w.what}`, w.x, w.y + w.h * 0.5, w.z, Math.max(w.r, w.h * 0.5), w.r + (ART_KEYS.has(w.what) ? 13 + w.h * 0.6 : 25 + w.h * 1.4));
    for (const s of city.parks.rides?.sites ?? []) add(`big:${s.kind}`, s.x, world.terrainAt(s.x, s.z) + s.r * 0.6, s.z, s.r, s.r + 28);
    for (const t of city.parks.tracks) for (let i = 0; i < t.n; i += 12) if (!t.hid[i]) add('big:coaster', t.pos[i].x, t.pos[i].y, t.pos[i].z, 3, 45);
    for (const f of city.falls.list) if (f.drop > 2.5) add('big:falls', f.x, f.low + f.drop * 0.6, f.z, Math.max(3, f.drop * 0.6, Math.min(25, f.len * 0.4)), 30 + f.drop * 2 + Math.min(60, f.len * 0.5));
    for (const w of md.venues) if (!w.roof) { 
      const [x, z] = ringCentroid(w.outer), id = `place:${w.kind}`, put = (a: number, b: number, near: number) => { const y = world.terrainAt(a, b); if (world.groundAt(a, b) < y + 2) add(id, a, y + 1, b, 6, near); };
      // (indoors, there's nothing to see)
      put(x, z, 26);
      // (and round the edge of a big one: the middle of a marina is no place to skate to)
      let lx = x, lz = z; for (let i = 0; i < w.outer.length; i += 2) { const a = w.outer[i], b = w.outer[i + 1]; if (Math.hypot(a - lx, b - lz) > 24) { lx = a; lz = b; put(a, b, 22); } }
    }
    const at = (id: string, x: number, z: number, near: number, up = 1) => add(`place:${id}`, x, world.terrainAt(x, z) + up, z, 6, near);
    for (const f of md.feats) {
      const q = FEAT[f.kind]; if (!q || f.kind === 'wires' && f.sub !== 'line' || f.kind === 'solar' && f.shape !== 'area' || f.kind === 'piste' && !md.snow) continue;
      // (a long one's there all the way along it, a wide one at its edges too)
      let lx = f.x, lz = f.z; at(q[0], lx, lz, q[1], q[2]); if (f.shape !== 'point') for (let i = 0; i < f.pts.length; i += 2) if (Math.hypot(f.pts[i] - lx, f.pts[i + 1] - lz) > q[1]) { lx = f.pts[i]; lz = f.pts[i + 1]; at(q[0], lx, lz, q[1], q[2]); }
    }
    for (const p of md.pens ?? []) at('zoo', ...ringCentroid(p.outer), 24);
    for (const b of md.barriers) if (b.whole) at('castle', b.pts[0], b.pts[1], 32, 4);
    { let lx = 1e9, lz = 1e9; for (const r of md.old.ruins) if (r.kind !== 'mound' && Math.hypot(r.x - lx, r.z - lz) > 20) { lx = r.x; lz = r.z; at('ruins', lx, lz, 24); } }
    for (const p of world.pits) if (p.name === 'trench') at('dig', (p.minX + p.maxX) / 2, (p.minZ + p.maxZ) / 2, 22, 0);
    for (const a of md.areas) if (a.beach) { let lx = 1e9, lz = 1e9; for (let i = 0; i < a.outer.length; i += 2) if (Math.hypot(a.outer[i] - lx, a.outer[i + 1] - lz) > 26) { lx = a.outer[i]; lz = a.outer[i + 1]; at('seaside', lx, lz, 26); } }
    for (const p of md.playgrounds) { const [x, z] = ringCentroid(p.outer); add('place:playground', x, world.terrainAt(x, z) + 1.2, z, 4, 22); }
    for (const r of world.rooms) add(`room:${r.secret ? 'secret' : r.look}`, (r.minX + r.maxX) / 2, r.y0 + 1, (r.minZ + r.maxZ) / 2, 5, 0, { room: r });
    return out;
  }

  /** everything not yet found that's near enough to somebody at (x, y, z) */
  private *about(x: number, y: number, z: number): Generator<Thing> {
    const want = this.want, { fauna, crowd, locals, gangs, boomboxes, boats, trains, flights, city } = this.src, in2 = (o: { x: number; z: number }, d: number) => Math.hypot(o.x - x, o.z - z) < d;
    for (const t of this.fixed) if (want.has(t.id) && (t.room ? in2(t, 200) : in2(t, t.near))) yield t;
    for (const a of fauna?.animals ?? []) { const id = `animal:${a.sp.id}`; if (want.has(id) && in2(a, 24)) yield { id, x: a.x, y: a.y + 0.3, z: a.z, r: 0.6, near: 24 }; }
    for (const c of locals?.list ?? []) { const id = `folk:${c.def.id}`; if (c.on && want.has(id) && in2(c, 16)) yield { id, x: c.x, y: c.y + 1.2, z: c.z, r: 1, near: 16 }; }
    for (const g of gangs?.gangs ?? []) { const id = `crew:${g.crew.name}`; if (want.has(id)) for (const r of g.riders) if (r.visible && in2(r, 20)) yield { id, x: r.x, y: r.y + 1, z: r.z, r: 0.8, near: 20 }; }
    for (const b of boomboxes?.list ?? []) { const id = `radio:${b.kind.id}`; if (b.on && want.has(id) && in2(b, 16)) yield { id, x: b.x, y: b.y + 1.2, z: b.z, r: 0.8, near: 16 }; }
    for (const s of crowd?.gatherings ?? []) { const g = s.g, id = `scene:${g.kind}`; if (s.on && !g.room && want.has(id) && in2(g, g.r + 14)) yield { id, x: g.x, y: g.y + 1, z: g.z, r: Math.max(2, g.r), near: g.r + 14 }; }
    for (const b of boats?.list ?? []) { const id = `boat:${b.st.kind}`, far = 28 + b.st.len * 2; if (want.has(id) && in2(b, far)) yield { id, x: b.x, y: b.y + 1, z: b.z, r: b.st.len * 0.4, near: far }; }
    for (const t of trains?.trains ?? []) { const id = `train:${sortOf(t)}`; if (want.has(id)) for (const c of t.coaches) if (c.on && in2(c, 80)) yield { id, x: c.x, y: c.y + 2.5, z: c.z, r: 9, near: 80 }; }
    for (const p of city.field.parked) { const id = `plane:${p.kind}`; if (want.has(id) && in2(p.pose, 90)) yield { id, x: p.pose.x, y: p.pose.y + 3, z: p.pose.z, r: 8, near: 90 }; }
    for (const p of flights?.planes ?? []) { const id = `plane:${p.st.kind}`; if (want.has(id) && in2(p.pose, 90 + p.st.len * 3)) yield { id, x: p.pose.x, y: p.pose.y + 3, z: p.pose.z, r: p.st.len * 0.4, near: 90 + p.st.len * 3, sky: p.pose.y > y + 25 }; }
  }

  update(dt: number, s: Session) {
    this.t -= dt;
    if (this.t > 0) return;
    const step = TICK - this.t; this.t = TICK;
    if (!s.canAct()) return;
    const P = s.player.pos, cam = s.camera.cam, w = this.src.city.world, inside = w.roomAt(P.x, P.y + 0.3, P.z), now = new Set<string>();
    for (const t of this.about(P.x, P.y, P.z)) {
      if (now.has(t.id)) continue;
      if (t.room ? inside !== t.room : !!inside || !this.looking(cam, t)) continue;
      now.add(t.id);
      const k = (this.seenFor.get(t.id) ?? 0) + step;
      this.seenFor.set(t.id, k);
      if (k > DWELL) { this.find(t); now.delete(t.id); }
    }
    for (const id of this.seenFor.keys()) if (!now.has(id)) this.seenFor.delete(id);
  }

  /** is it well inside the view, with nothing in the way? */
  private looking(cam: THREE.PerspectiveCamera, t: Thing) {
    v.set(t.x, t.y, t.z).project(cam);
    if (v.z > 1 || v.z < -1) return false;
    const c = cam.position, dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z, L = Math.hypot(dx, dz), slack = Math.min(0.5, t.r / Math.max(1, L));
    if (Math.abs(v.x) > 0.62 + slack || Math.abs(v.y) > 0.8 + slack) return false;
    if (t.sky) return true;
    const w = this.src.city.world, end = Math.max(0, L - t.r - 0.5), n = Math.min(30, Math.ceil(end / 3));
    for (let i = 1; i < n; i++) { const f = (i / n) * (end / Math.max(0.01, L)); const y = c.y + dy * f; if (w.groundAt(c.x + dx * f, c.z + dz * f, y) > y + 0.5) return false; }
    const m = Math.max(0, L - t.r) / Math.max(0.01, L);
    return !this.src.city.props.leaves(c, v.set(c.x + dx * m, c.y + dy * m, c.z + dz * m));
  }

  /** that's one: into both lists */
  find(t: Thing) {
    const e = ENTRY.get(t.id)!, first = !this.book.all[t.id];
    this.want.delete(t.id); this.got.add(t.id); this.place.ids.push(t.id); this.place.t = Date.now();
    if (!this.here.includes(e)) { this.here.push(e); this.here.sort((a, b) => ENTRIES.indexOf(a) - ENTRIES.indexOf(b)); }
    if (first) this.book.all[t.id] = { t: Date.now(), at: this.place.name };
    const all = this.got.size >= this.here.length, new1 = all && !this.place.done;
    if (all) { this.place.done ??= Date.now(); this.place.of = this.here.length; }
    this.save();
    this.onSpot(e, first, this.got.size, this.here.length, t);
    if (new1) this.onDone(this.here.length);
  }

  private save() {
    // (another tab may have been out too)
    const o = readGuide();
    for (const [id, a] of Object.entries(o.all)) if (!this.book.all[id]) this.book.all[id] = a;
    this.book.friends = [...this.book.friends, ...o.friends.filter((f) => !this.book.friends.some((q) => q.id === f.id))].sort((a, b) => b.t - a.t).slice(0, FRIENDS);
    this.book.places = [this.place, ...o.places.filter((p) => p.lat !== this.place.lat || p.lon !== this.place.lon)].slice(0, MAX);
    try { localStorage.setItem(KEY, JSON.stringify(this.book)); } catch { /* full, or private */ }
  }
}
const sortOf = (t: { l: { kind: string }; coaches: { kind: string }[] }) => (t.coaches[0]?.kind === 'loco' ? 'goods' : TRAIN[t.l.kind] ? t.l.kind : 'rail');
