import * as THREE from 'three';
import { GPU } from '../core/gpu';
import { BIG_ART, BIG_NAMES } from './bigart';
import { keepAlive } from './dispose';
import { Layers, pixels } from './layers';
import { KIT_LAYERS, kitLayer, paintKit } from './roomkits';
import { paintOn } from './roompaint';
import { FH, FOLK_LAYERS, FW, paintFolk } from './roomfolk';
import { SCENE_LAYERS, paintScene } from './windowscenes';

// The pictures of what's behind the windows, painted once into one texture array: the room kits'
// layers, then the things that hang from ceilings (roomkits.ts), then the big rooms' (bigart.ts).
// The slices of life (windowscenes.ts) are a second one: an array only has to go to 256 layers.

const N = KIT_LAYERS + BIG_NAMES.length;
/** a picture's layer by name (a big room's own, or a kit's as 'den.b0'); -1 for none */
export function artLayer(name?: string): number {
  if (!name) return -1;
  const i = BIG_NAMES.indexOf(name), l = i < 0 ? kitLayer(name) : KIT_LAYERS + i;
  if (l < 0) throw new Error('no such room picture: ' + name);
  return l;
}

/** a picture's side in texels: a bay is about 100 pixels wide on a phone across a street, 300 on a big screen close up */
const side = () => (GPU.safe ? 96 : matchMedia('(pointer: coarse)').matches ? 144 : 224);

/** paints n pictures, one to a step */
function* steps(n: number, S: number, paint: (i: number) => void, H = S, w = 3, h = 3.2): Generator<void, THREE.DataArrayTexture> {
  const out = new Layers(S, H, n), c = document.createElement('canvas');
  c.width = S; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < n; i++) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, S, H);
    g.setTransform(S / w, 0, 0, -H / h, 0, H);
    paintOn(g);
    paint(i);
    out.set(i, pixels(g));
    yield;
  }
  out.tex.wrapS = out.tex.wrapT = THREE.ClampToEdgeWrapping;
  out.tex.anisotropy = 1;
  return keepAlive(out.tex);
}

/** a set of pictures, painted when first wanted or a step at a time before that */
class Art {
  private tex: THREE.DataArrayTexture | null = null;
  private going: Generator<void, THREE.DataArrayTexture> | null = null;
  constructor(private start: () => Generator<void, THREE.DataArrayTexture>) {}
  get done() { return !!this.tex; }
  step() {
    const r = (this.going ??= this.start()).next();
    if (r.done) { this.tex = r.value; this.going = null; }
  }
  /** the pictures, any still missing painted now */
  get(): THREE.DataArrayTexture {
    while (!this.tex) this.step();
    return this.tex;
  }
}
export const ROOM_ART = new Art(() => steps(N, side(), (i) => { if (i < KIT_LAYERS) paintKit(i); else BIG_ART[BIG_NAMES[i - KIT_LAYERS]](); }));
// (a little smaller on a phone: they're many, and seldom met)
export const SCENE_ART = new Art(() => steps(SCENE_LAYERS, Math.min(side(), side() < 200 ? 128 : 224), paintScene));

// (people are small in a window: half the detail does)
const folkSide = () => Math.round(side() * 0.5 / 8) * 8;
export const FOLK_ART = new Art(() => steps(FOLK_LAYERS, folkSide(), paintFolk, Math.round((folkSide() * FH) / FW), FW, FH));

/** paints them a picture at a time while something else is waited for */
export async function paintRooms(pause: () => Promise<unknown>, stop?: AbortSignal) {
  for (const a of [ROOM_ART, FOLK_ART, SCENE_ART]) while (!a.done && GPU.safe < 2 && !stop?.aborted) { a.step(); await pause(); }
}
