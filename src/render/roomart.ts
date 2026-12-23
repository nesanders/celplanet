import * as THREE from 'three';
import { GPU } from '../core/gpu';
import { BIG_ART, BIG_NAMES } from './bigart';
import { keepAlive } from './dispose';
import { Layers, pixels } from './layers';
import { KIT_LAYERS, kitLayer, paintKit } from './roomkits';
import { paintOn } from './roompaint';

// The pictures of what's behind the windows, painted once into one texture array: the room kits'
// layers, then the things that hang from ceilings (roomkits.ts), then the big rooms' (bigart.ts).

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

/** paints them all, one to a step */
function* steps(): Generator<void, Layers> {
  const S = side(), out = new Layers(S, S, N), c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < N; i++) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, S, S);
    g.setTransform(S / 3, 0, 0, -S / 3.2, 0, S);
    paintOn(g);
    if (i < KIT_LAYERS) paintKit(i); else BIG_ART[BIG_NAMES[i - KIT_LAYERS]]();
    out.set(i, pixels(g));
    yield;
  }
  out.tex.wrapS = out.tex.wrapT = THREE.ClampToEdgeWrapping;
  out.tex.anisotropy = 1;
  return out;
}

let art: THREE.DataArrayTexture | null = null, going: Generator<void, Layers> | null = null;
function step() {
  going ??= steps();
  const r = going.next();
  if (r.done) { art = keepAlive(r.value.tex); going = null; }
}
/** paints them a picture at a time while something else is waited for */
export async function paintRooms(pause: () => Promise<unknown>, stop?: AbortSignal) {
  while (!art && GPU.safe < 2 && !stop?.aborted) { step(); await pause(); }
}
/** the pictures, any still missing painted now */
export function roomArt(): THREE.DataArrayTexture {
  while (!art) step();
  return art;
}
