import type { Actor, Session } from './session';
import type { World } from '../world/collision';
import type { Room } from '../world/interiors';
import type { Proj } from '../geo/project';

// The rooms nobody tells you about (world/secret.ts): walk into one, by the door or through the
// roof, and it's found. From then on it's on your map, in this square and in any other it falls in.

const KEY = 'cel.secrets', BONUS = 2500, POINTS = 5;
export const NAMES = { bowl: 'THE HIDDEN BOWL', club: 'THE BACK ROOM' } as const;

/** still nobody's business: not to be shown on a map */
export const unseen = (r: Room | null | undefined) => !!r?.secret && !r.found;

export class Secrets implements Actor {
  readonly rooms: Room[];
  private known: Set<string>;
  private ids = new Map<Room, string>();

  constructor(private world: World, proj: Proj, private onFind: (r: Room, found: number, of: number, points: number) => void) {
    this.rooms = world.rooms.filter((r) => r.secret);
    let had: unknown = null;
    try { had = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { /* (nothing kept) */ }
    this.known = new Set(Array.isArray(had) ? had.filter((s): s is string => typeof s === 'string') : []);
    // (known by where its door is, to ten metres or so: the next square along may draw it a step to one side)
    for (const r of this.rooms) { const lat = proj.lat(r.doors[0].z), lon = proj.lon(r.doors[0].x), id = `${lat.toFixed(4)},${lon.toFixed(4)}`; this.ids.set(r, id); r.found = this.near(lat, lon); }
  }
  private near(lat: number, lon: number) { for (const s of this.known) { const [a, o] = s.split(',').map(Number); if (Math.abs(a - lat) < 2.1e-4 && Math.abs(o - lon) < 2.1e-4 / Math.max(0.2, Math.cos((lat * Math.PI) / 180))) return true; } return false; }

  get found() { return this.rooms.filter((r) => r.found).length; }

  update(_dt: number, s: Session) {
    if (this.found === this.rooms.length) return;
    const p = s.player.pos, r = this.world.roomAt(p.x, p.y + 0.5, p.z);
    if (!r || !unseen(r) || s.player.vel.y < -25) return;
    r.found = true;
    this.known.add(this.ids.get(r)!);
    try { localStorage.setItem(KEY, JSON.stringify([...this.known].slice(-400))); } catch { /* (full, or not allowed) */ }
    s.styleTotal += BONUS;
    s.sfx('secret');
    this.onFind(r, this.found, this.rooms.length, POINTS);
  }
}
