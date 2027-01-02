import { freeNow } from '../core/free';

// How big each triangle of a merged mesh looks: not the triangle, but the thing it belongs to (a
// vent, a rail, a dome), so that all of it can stop being drawn once it's under a pixel.

/** corners that are the same, told by four whole numbers each: which is which, and how many there are */
function same(key: Int32Array): { id: Int32Array; count: number } {
  const count = key.length >> 2;
  let size = 16; while (size < count * 2) size *= 2;
  const slot = new Int32Array(size), first = new Int32Array(count), id = new Int32Array(count), mask = size - 1;
  let c = 0;
  for (let v = 0, o = 0; v < count; v++, o += 4) {
    const a = key[o], b = key[o + 1], d = key[o + 2], e = key[o + 3];
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(d, 0xc2b2ae35) ^ Math.imul(e, 0x27d4eb2f);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h = (h ^ (h >>> 13)) & mask;
    for (;;) {
      const q = slot[h] - 1;
      if (q < 0) { slot[h] = ++c; first[c - 1] = o; id[v] = c - 1; break; }
      const f = first[q];
      if (key[f] === a && key[f + 1] === b && key[f + 2] === d && key[f + 3] === e) { id[v] = q; break; }
      h = (h + 1) & mask;
    }
  }
  freeNow(slot, first);
  return { id, count: c };
}

const top = (p: Int32Array, a: number) => { while (p[a] !== a) a = p[a] = p[p[a]]; return a; };
const join = (p: Int32Array, a: number, b: number) => { a = top(p, a); b = top(p, b); if (a !== b) p[a] = b; };
const own = (n: number) => { const p = new Int32Array(n); for (let i = 0; i < n; i++) p[i] = i; return p; };

/** a face this wide (metres) stands for itself, and doesn't join up what's round it */
const WIDE = 1.2;

/** metres, for each triangle: roughly the narrower way across the thing it's part of (and room for `room` of them) */
export function sizes(P: Float32Array, N: Float32Array, ix: ArrayLike<number>, room = 0): Float32Array {
  let V = 0;
  for (let i = 0; i < ix.length; i++) if (ix[i] >= V) V = ix[i] + 1;
  const T = ix.length / 3, out = new Float32Array(Math.max(T, room)), alt = new Float32Array(T), area = new Float32Array(T);
  const pb = new Int32Array(P.buffer, P.byteOffset, P.length), nb = new Int32Array(N.buffer, N.byteOffset, N.length);
  const key = new Int32Array(V * 4);
  for (let v = 0; v < V; v++) { key[v * 4] = pb[v * 3]; key[v * 4 + 1] = pb[v * 3 + 1]; key[v * 4 + 2] = pb[v * 3 + 2]; }
  const place = same(key), pid = place.id;
  for (let v = 0; v < V; v++) { key[v * 4] = nb[v * 3]; key[v * 4 + 1] = nb[v * 3 + 1]; key[v * 4 + 2] = nb[v * 3 + 2]; key[v * 4 + 3] = pid[v]; }
  const facing = same(key), fid = facing.id;
  // a face: triangles that meet at a corner facing the same way. It's as wide as its widest triangle
  const face = own(facing.count), wide = new Float32Array(facing.count);
  for (let t = 0; t < T; t++) {
    const i = ix[t * 3], j = ix[t * 3 + 1], k = ix[t * 3 + 2], a = i * 3, b = j * 3, c = k * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.sqrt(nx * nx + ny * ny + nz * nz), qx = ux - wx, qy = uy - wy, qz = uz - wz;
    area[t] = l / 2;
    alt[t] = l / (Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, wx * wx + wy * wy + wz * wz, qx * qx + qy * qy + qz * qz)) || 1);
    join(face, fid[i], fid[j]); join(face, fid[i], fid[k]);
  }
  for (let t = 0; t < T; t++) { const f = top(face, fid[ix[t * 3]]); if (alt[t] > wide[f]) wide[f] = alt[t]; }
  // the rest join up by their corners into things
  const thing = own(place.count);
  for (let t = 0; t < T; t++) {
    out[t] = wide[top(face, fid[ix[t * 3]])];
    if (out[t] < WIDE) { const a = pid[ix[t * 3]]; join(thing, a, pid[ix[t * 3 + 1]]); join(thing, a, pid[ix[t * 3 + 2]]); }
  }
  // each thing's area, widest face and box
  const nth = new Int32Array(place.count).fill(-1), S: number[] = [];
  for (let t = 0; t < T; t++) {
    if (out[t] >= WIDE) continue;
    const r = top(thing, pid[ix[t * 3]]);
    let s = nth[r];
    if (s < 0) { s = nth[r] = S.length; S.push(0, 0, Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity); }
    S[s] += area[t]; if (out[t] > S[s + 1]) S[s + 1] = out[t];
    for (let k = 0; k < 3; k++) for (let d = 0, a = ix[t * 3 + k] * 3; d < 3; d++) { const x = P[a + d]; if (x < S[s + 2 + d]) S[s + 2 + d] = x; if (x > S[s + 5 + d]) S[s + 5 + d] = x; }
  }
  for (let s = 0; s < S.length; s += 8) {
    const x = S[s + 5] - S[s + 2], y = S[s + 6] - S[s + 3], z = S[s + 7] - S[s + 4], a = S[s];
    // something that fills its box (a tank, a dome, a flight of steps) is as big as that; an edging, a
    // rail or a lattice is only as wide as what it's made of
    if (a > 0.3 * (x * y + y * z + z * x)) S[s + 1] = Math.max(S[s + 1], a / (3 * Math.hypot(x, y, z)));
    // (a mast is a hairline, but it stands against the sky and the ink draws it: how tall it is counts)
    if (y > 3 * Math.hypot(x, z)) S[s + 1] = Math.max(S[s + 1], y / 12);
  }
  for (let t = 0; t < T; t++) if (out[t] < WIDE) out[t] = S[nth[top(thing, pid[ix[t * 3]])] + 1];
  freeNow(alt, area, key, pid, fid, face, wide, thing, nth);
  return out;
}
