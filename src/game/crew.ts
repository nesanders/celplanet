import { COAL } from '../render/style';
import type { SkaterDef } from './skater';
import { CREW_TRICKS, DEFAULT_STYLE, type TrickStyle } from './tricks';

// The Cel Planet crew: four original skaters who go anywhere on Earth with a Walkman and a pair of skates.

const W = 0xffffff;
const style = (crew: keyof typeof CREW_TRICKS, extra: Partial<TrickStyle> = {}): TrickStyle =>
  ({ ...DEFAULT_STYLE, weights: CREW_TRICKS[crew].weights, grab: CREW_TRICKS[crew].grab, ...extra });

export interface CrewMember extends SkaterDef { blurb: string; css: string }

export const CREW: CrewMember[] = [
  {
    name: 'ORBIT', blurb: 'Map-head. Has skated every capital on the globe twice.', css: '#22e4ff',
    tricks: style('raiders', { signature: 'airflare' }),
    look: { skin: 0xf0c098, hair: 0x22e4ff, jacket: 0xff3d8b, jacketAlt: 0xffe14a, pants: 0x241a5e, skate: W, wheel: 0x22e4ff, hairStyle: 'spikes', headphones: true, goggles: false, number: 1, eyes: 0x22e4ff, brow: 0.35, mouth: 'grin', aug: 'full', seam: 0, glow: 0x38e8ff, jaw: 0.36, fine: true, outfit: 'bboy', dances: ['toprock', 'runningman'] },
  },
  {
    name: 'MERIDIAN', blurb: 'Cool head, long lines. Grinds the whole rail, every time.', css: '#ffb21e',
    tricks: style('kites', { mirror: true }),
    look: { skin: 0x8a5636, hair: COAL, jacket: 0xffb21e, jacketAlt: 0x1b6bff, pants: 0x1b2a52, skate: 0x1b6bff, wheel: 0xffb21e, hairStyle: 'afro', headphones: true, goggles: false, number: 0, eyes: 0x5a3a1a, brow: 0.05, mouth: 'smirk', aug: 'full', seam: 1, glow: 0xffc04a, jaw: 0.27, nose: 1.1, lids: 0.3, fine: true, outfit: 'track', scarf: 0x1b6bff, dances: ['wave', 'twostep'] },
  },
  {
    name: 'PIXIE', blurb: 'Tiny, loud, airborne. Spring pads are a lifestyle.', css: '#b4ff3a',
    tricks: style('foxes'),
    look: { skin: 0xffd6b4, hair: 0xb4ff3a, jacket: 0x7a2cff, jacketAlt: 0xb4ff3a, pants: 0x2b0e4a, skate: 0xb4ff3a, wheel: 0xff3d8b, hairStyle: 'twintails', headphones: false, goggles: false, number: 8, eyes: 0x7a2cff, brow: -0.1, mouth: 'grin', aug: 'full', seam: 2, glow: 0xb9ff52, jaw: 0.42, nose: 0.85, lids: 0, lash: true, fine: true, outfit: 'happi', build: 0.92, dances: ['hops', 'cheer'] },
  },
  {
    name: 'DUNE', blurb: 'Rolled in from the desert. Rides walls like they owe him money.', css: '#ff6a3d',
    tricks: style('koi'),
    look: { skin: 0xc68a5e, hair: 0xfff1d6, jacket: 0x1d2b3a, jacketAlt: 0xff6a3d, pants: 0xff6a3d, skate: COAL, wheel: 0xfff1d6, hairStyle: 'beanie', headphones: true, goggles: false, number: 42, eyes: 0xffb000, brow: 0.45, mouth: 'flat', aug: 'full', seam: 3, glow: 0xff7038, jaw: 0.2, nose: 1.1, lids: 0.36, fine: true, outfit: 'flight', build: 1.06, bulk: 1.1, dances: ['nod', 'robot'] },
  },
];
