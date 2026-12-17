import { pointInRing } from '../geo/geom';
import type { Lines, LineGap, LineRoof } from '../world/lines';
import type { World } from '../world/collision';
import type { Actor, Session } from './session';

// Named gaps, Tony Hawk style. Every hop of a line (lines.ts) is a gap between two "places": a
// roof (`R<k>`), a line rail (`L<n>`) or the street. Leaving one place through the air (or along a
// rail) and arriving at another scores the gap between them, inside the running combo. Linking
// most of one line's gaps in a single combo scores the whole line.

const C = 32;
const LINE_BONUS = 1000;

export class GapScorer implements Actor {
  private grid = new Map<number, number[]>();
  /** where we last were in contact, and whether we have been through the air since */
  private from: string | null = null;
  private flew = 0;
  /** gaps hit in the running combo, by line */
  private hit = new Map<number, Set<LineGap>>();
  private done = new Set<number>();
  private wasActive = false;

  constructor(private lines: Lines, private world: World, private onLine: (name: string, colour: string, n: number, of: number) => void) {
    lines.roofs.forEach((r, i) => {
      for (let gx = Math.floor(r.x0 / C); gx <= Math.floor(r.x1 / C); gx++) for (let gz = Math.floor(r.z0 / C); gz <= Math.floor(r.z1 / C); gz++) {
        const k = gx * 100003 + gz; let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(i);
      }
    });
  }

  private roofAt(x: number, z: number, y: number) {
    for (const i of this.grid.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) ?? []) {
      const r: LineRoof = this.lines.roofs[i];
      if (Math.abs(y - r.top) < 0.8 && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && pointInRing(x, z, r.ring)) return `R${i}`;
    }
    return null;
  }

  /** the place the skater is touching now, or null in the air */
  private place(s: Session) {
    const p = s.player;
    if (p.rail) return this.lines.railKey.get(p.rail) ?? 'rail';
    if (!p.grounded) return null;
    const roof = this.roofAt(p.pos.x, p.pos.z, p.pos.y);
    if (roof) return roof;
    return p.pos.y - this.world.terrainAt(p.pos.x, p.pos.z) < 1.2 ? 'street' : 'ground';
  }

  update(dt: number, s: Session) {
    if (!this.lines.gaps.size) return;
    const p = s.player, active = p.combo.active;
    if (!active && this.wasActive) { this.hit.clear(); this.done.clear(); }
    this.wasActive = active;
    const here = this.place(s);
    if (here === null) { this.flew += dt; return; }
    const from = this.from;
    if (from !== null && here !== from) {
      // a rail counts as the far side as soon as you lock on; rolling across touching roofs doesn't
      const rails = here[0] === 'L' || from[0] === 'L';
      const g = (this.flew > 0.25 || rails) ? this.lines.gaps.get(`${from}>${here}`) : undefined;
      if (g) this.score(g, s);
    }
    if (here !== from) this.from = here;
    this.flew = 0;
  }

  private score(g: LineGap, s: Session) {
    const p = s.player;
    p.addTrick(s, g.name, g.pts);
    let set = this.hit.get(g.line);
    if (!set) this.hit.set(g.line, set = new Set());
    set.add(g);
    const line = this.lines.lines[g.line], total = line.gaps.length;
    const need = Math.min(total, Math.max(3, Math.ceil(total * 0.6)));
    if (!this.done.has(g.line) && set.size >= need) {
      this.done.add(g.line);
      p.addTrick(s, line.name, LINE_BONUS + total * 100);
      this.onLine(line.name, line.colour, set.size, total);
    }
  }
}
