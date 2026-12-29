import type { Ctx } from './kit';
import { power } from './power';
import { snow } from './snow';
import { port } from './port';
import { castles } from './castle';
import { races } from './race';
import { quarries } from './quarry';
import { golf } from './golf';
import { zoos } from './zoo';
import { shore } from './shore';
import { waters } from './waters';

// Every kind of place that comes from geo/features.ts, one after another.

export function* buildFeats(c: Ctx, seed: number): Generator<void> {
  if (!c.md.feats.length && !c.md.areas.some((a) => a.beach) && !c.md.barriers.some((b) => b.whole)) return;
  for (const f of [snow, races, golf, quarries, port, castles, zoos, waters, shore, power]) { yield* f(c, seed); yield; }
}
