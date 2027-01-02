import { freeNow } from '../core/free';
import * as THREE from 'three';
import { still } from './squeeze';

/**
 * A texture array painted a layer at a time from canvases: every facade design is a layer of its
 * own, so all of a neighbourhood's walls can be one mesh with one material, and a design repeats
 * and shrinks (mipmaps) without its neighbours bleeding in.
 */
export class Layers {
  readonly tex: THREE.DataArrayTexture;
  private data: Uint8Array<ArrayBuffer>;
  private bytes: number;
  constructor(readonly w: number, readonly h: number, readonly n: number, o: { srgb?: boolean; clampT?: boolean; two?: boolean } = {}) {
    this.bytes = o.two ? 2 : 4;
    this.data = new Uint8Array(w * h * n * this.bytes);
    const t = (this.tex = still(new THREE.DataArrayTexture(this.data, w, h, n)));
    t.format = o.two ? THREE.RGFormat : THREE.RGBAFormat;
    t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = o.clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    // (once it's on the GPU the painted copy goes)
    t.onUpdate = () => { const was = this.data; (t.image as { data: Uint8Array | null }).data = null; this.data = NONE; t.onUpdate = null; queueMicrotask(() => freeNow(was)); };
  }
  set(k: number, px: Uint8Array) { this.data.set(px, k * this.w * this.h * this.bytes); }
}

const NONE = new Uint8Array(0);

/** a canvas's pixels as a layer: its top row last (as three.js flips a canvas texture); two: only red and green */
export function pixels(g: CanvasRenderingContext2D, two = false): Uint8Array {
  const { width: w, height: h } = g.canvas, B = two ? 2 : 4;
  const src = g.getImageData(0, 0, w, h).data, s32 = new Uint32Array(src.buffer), out = new Uint8Array(w * h * B);
  if (!two) {
    const o32 = new Uint32Array(out.buffer);
    for (let y = 0; y < h; y++) o32.set(s32.subarray((h - 1 - y) * w, (h - y) * w), y * w);
  } else {
    // (little-endian, as every machine WebGL runs on: red and green are the low half)
    const o16 = new Uint16Array(out.buffer);
    for (let y = 0; y < h; y++) for (let x = 0, f = (h - 1 - y) * w, t = y * w; x < w; x++) o16[t + x] = s32[f + x];
  }
  freeNow(src);
  return out;
}

/** what a wall material reads: the painted walls, their lit windows, and where the glass is */
export interface WallSet { map: Layers; lit: Layers; glass: Layers }
/** one facade design's pixels, painted before the array it goes in exists */
export interface Design { map: Uint8Array; lit: Uint8Array; glass: Uint8Array }
