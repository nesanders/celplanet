import * as THREE from 'three';
import { freeNow, resize } from '../core/free';

/** Numbers pushed two or three at a time, straight into a typed array that grows as needed. */
export class Buf {
  a = EMPTY;
  length = 0;
  push(x: number, y: number, z?: number) {
    const n = this.length;
    if (n + 3 > this.a.length) this.grow(n + 3);
    const a = this.a;
    a[n] = x; a[n + 1] = y;
    if (z === undefined) { this.length = n + 2; return; }
    a[n + 2] = z; this.length = n + 3;
  }
  append(b: Buf) {
    if (!b.length) return;
    if (this.length + b.length > this.a.length) this.grow(this.length + b.length);
    this.a.set(b.a.subarray(0, b.length), this.length);
    this.length += b.length;
  }
  private grow(need: number) {
    this.a = resize(this.a, Math.max(256, need, this.a.length * 2));
  }
  clear() { freeNow(this.a); this.a = EMPTY; this.length = 0; }
}
const EMPTY = new Float32Array(0);

/** Loose triangles: three vertices each, with a normal, a texture place and a colour. */
export interface Soup {
  pos: Buf; nor: Buf; uv: Buf; col: Buf;
  /** for the few that look into a corner's room: which vertex, and its eight numbers (world/cornerrooms.ts) */
  cor: Buf;
}
export const soup = (): Soup => ({ pos: new Buf(), nor: new Buf(), uv: new Buf(), col: new Buf(), cor: new Buf() });
export function pour(to: Soup, from: Soup) {
  const n = to.pos.length / 3, c = from.cor.a;
  for (let i = 0; i < from.cor.length; i += 9) c[i] += n;
  to.cor.append(from.cor); from.cor.clear();
  for (const k of ['pos', 'nor', 'uv', 'col'] as const) { to[k].append(from[k]); from[k].clear(); }
}

/**
 * One indexed geometry from several soups (which are emptied). A triangle shares the corners it has
 * in common with the one before it, so a wall is four vertices, not six. With `layers`, soup i's
 * designs start at texture layer layers[i]: which design is said by the v (k * 256 + v), which
 * comes off here and becomes the vertex's `aLayer`.
 */
export function weld(parts: Soup[], layers?: number[]): THREE.BufferGeometry | null {
  let N = 0;
  for (const p of parts) N += p.pos.length / 3;
  if (!N) return null;
  const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), uv = new Float32Array(N * 2), col = new Float32Array(N * 3);
  // (a float, though a byte would hold it: some GPUs only fetch four bytes at a time, and convert the rest)
  const lay = layers ? new Float32Array(N) : null, idx = new Uint32Array(N);
  const cor = parts.some((p) => p.cor.length) ? new Uint16Array(N * 8) : null;
  let n = 0, o = 0;
  parts.forEach((part, pi) => {
    const P = part.pos.a, R = part.nor.a, U = part.uv.a, C = part.col.a, V = part.pos.length / 3, start = o, K = part.cor.a, KN = part.cor.length;
    let ck = 0;
    for (let v = 0; v < V; v++) {
      const i = v * 3, j = v * 2, kc = ck < KN && K[ck] === v ? ck + 1 : 0;
      if (kc) ck += 9;
      let L = 0, vv = U[j + 1];
      if (layers) { const k = Math.floor((vv + 64) / 256); vv -= k * 256; L = layers[pi] + k; }
      // one of the last triangle's corners again?
      let at = -1;
      const t0 = v - (v % 3) - 3;
      if (t0 >= 0) for (let t = 0; t < 3 && at < 0; t++) {
        const q = idx[start + t0 + t], a = q * 3, b = q * 2;
        if (pos[a] === P[i] && pos[a + 1] === P[i + 1] && pos[a + 2] === P[i + 2] && nor[a] === R[i] && nor[a + 1] === R[i + 1] && nor[a + 2] === R[i + 2]
          && uv[b] === U[j] && uv[b + 1] === Math.fround(vv) && col[a] === C[i] && col[a + 1] === C[i + 1] && col[a + 2] === C[i + 2] && (!lay || lay[q] === L) && (!cor || same(cor, q * 8, K, kc))) at = q;
      }
      if (at < 0) {
        at = n++;
        const a = at * 3, b = at * 2;
        pos[a] = P[i]; pos[a + 1] = P[i + 1]; pos[a + 2] = P[i + 2];
        nor[a] = R[i]; nor[a + 1] = R[i + 1]; nor[a + 2] = R[i + 2];
        uv[b] = U[j]; uv[b + 1] = vv;
        col[a] = C[i]; col[a + 1] = C[i + 1]; col[a + 2] = C[i + 2];
        if (lay) lay[at] = L;
        if (kc) for (let c = 0; c < 8; c++) cor![at * 8 + c] = K[kc + c];
      }
      idx[o++] = at;
    }
    for (const k of ['pos', 'nor', 'uv', 'col'] as const) part[k].clear();
    part.cor.clear();
  });
  const g = new THREE.BufferGeometry();
  // (there was room for no corner being shared: the rest goes back)
  g.setAttribute('position', new THREE.BufferAttribute(resize(pos, n * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(resize(nor, n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(resize(uv, n * 2), 2));
  g.setAttribute('color', new THREE.BufferAttribute(resize(col, n * 3), 3));
  if (lay) g.setAttribute('aLayer', new THREE.BufferAttribute(resize(lay, n), 1));
  if (cor) {
    const a = new Uint16Array(n * 4), b = new Uint16Array(n * 4);
    for (let v = 0; v < n; v++) for (let c = 0; c < 4; c++) { a[v * 4 + c] = cor[v * 8 + c]; b[v * 4 + c] = cor[v * 8 + 4 + c]; }
    g.setAttribute('aCorner', new THREE.BufferAttribute(a, 4)); g.setAttribute('aCornerBox', new THREE.BufferAttribute(b, 4)); freeNow(cor);
  }
  g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(idx) : idx, 1));
  if (n < 65536) freeNow(idx);
  g.computeBoundingSphere();
  return g;
}

function same(c: Uint16Array, q: number, K: Float32Array, k: number): boolean {
  for (let i = 0; i < 8; i++) if (c[q + i] !== (k ? K[k + i] : 0)) return false;
  return true;
}
