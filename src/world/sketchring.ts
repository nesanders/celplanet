// The strip just past the square's edge, drawn as a sketch nobody has coloured in yet: the map
// download and the topography already reach EDGE_MARGIN past the edge, so this is the real next
// bit of street. Paper-toned ground and blocks, ink for kerbs, floors and shading, all of it
// breaking up into loose strokes before the data runs out. Look only: nothing here collides.
import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { bounds, pointInRing, type Pts } from '../geo/geom';
import type { OsmData } from '../geo/overpass';
import type { Proj } from '../geo/project';
import { obb, type BuildingInfo } from './buildings';
import type { World } from './collision';

/** how far past the edge the map and the topography are fetched */
export const EDGE_MARGIN = 40;

const VERT = /* glsl */ `
  attribute vec2 kind; // x: 0 paper, 1 ink; y: 1 water
  attribute vec3 wall; // which way a wall faces, and how far along it this is; 0,0,0 for anything flat
  varying vec3 vP, vW; varying vec2 vK;
  void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vK = kind; vW = wall; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;

const FRAG = /* glsl */ `
  uniform float uHalf, uReach, uNight; uniform vec3 uSun;
  varying vec3 vP, vW; varying vec2 vK;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  // a stroke of width w at every whole number of v, antialiased and dropped once too fine to see
  float stroke(float v, float w) { float fw = fwidth(v); return (1.0 - smoothstep(w, w + fw * 1.3, abs(fract(v - 0.5) - 0.5))) * (1.0 - smoothstep(0.25, 0.6, fw)); }
  void main() {
    vec2 a = abs(vP.xz) - uHalf;
    float d = max(a.x, a.y);
    if (d < 0.0) discard;
    bool up = dot(vW.xy, vW.xy) > 0.25;
    vec3 n = up ? vec3(vW.x, 0.0, vW.y) : vec3(0.0, 1.0, 0.0);
    // along the wall and up it, or across the ground
    vec2 q = up ? vec2(vW.z, vP.y) : vP.xz;
    // the brush: long slanted strokes, so the paper ends in dabs and not in a line
    float brush = n2(vec2((q.x + q.y) * 0.9, (q.x - q.y) * 0.12)) * 0.65 + n2(q * 0.22) * 0.35;
    float t = d / uReach;
    if (vK.x > 0.5) { if (n2(vec2(q.x + q.y, q.x - q.y) * 0.35) < smoothstep(0.6, 1.02, t)) discard; }
    else if (brush < smoothstep(up ? 0.6 : 0.5, 1.0, t) * 0.95) discard;
    vec3 paper = mix(vec3(0.86, 0.80, 0.67), vec3(0.10, 0.11, 0.25), uNight);
    vec3 ink = mix(vec3(0.078, 0.031, 0.169), vec3(0.45, 0.50, 0.85), uNight);
    vec3 c = paper * (0.95 + 0.08 * n2(q * 3.0));
    float line = 0.0;
    if (vK.x > 0.5) line = 0.92;
    else if (up) {
      float shade = clamp(0.5 - dot(n, uSun) * 0.9, 0.0, 1.0);
      c *= 1.0 - shade * 0.2;
      float wob = (n2(q * 0.5) - 0.5) * 0.12;
      line = stroke(vP.y / 3.4 + wob, 0.018) * step(0.25, n2(vec2(q.x * 0.35, floor(vP.y / 3.4)))) * 0.6;
      line = max(line, stroke((q.x + q.y) / 1.1 + wob, 0.05) * smoothstep(0.35, 0.6, shade) * step(0.35, n2(q * vec2(0.16, 0.1))) * 0.5);
    } else if (vK.y > 0.5) {
      c = mix(c, mix(vec3(0.42, 0.68, 0.80), vec3(0.06, 0.12, 0.32), uNight), 0.55);
      line = stroke(vP.z / 3.2 + sin(vP.x * 0.9 + floor(vP.z / 3.2 + 0.5) * 2.4) * 0.07, 0.03) * step(0.55, n2(vec2(vP.x * 0.16, floor(vP.z / 3.2 + 0.5) * 7.3))) * 0.6;
    }
    c = mix(c, ink, line);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

/** the part of a download that reaches past the square: all that needs reading again for the ring */
export function pastEdge(osm: OsmData, proj: Proj, half: number): OsmData {
  const b = proj.bbox(half);
  const out = (p: { lat: number; lon: number } | null | undefined) => !p || p.lat < b.s || p.lat > b.n || p.lon < b.w || p.lon > b.e;
  return { ...osm, elements: osm.elements.filter((e) => e.type === 'way' ? e.geometry?.some(out) : e.type === 'relation' ? e.members?.some((m) => m.type === 'way' && m.geometry?.some(out)) : false) };
}

export interface SketchRing { mesh: THREE.Group; setNight(n: number): void }

/** `ring` is the same map read again with EDGE_MARGIN more on every side. */
export function sketchRing(world: World, ring: MapData, built: BuildingInfo[], sunDir: THREE.Vector3): SketchRing {
  const half = world.half, R = half + EDGE_MARGIN, hf = world.terrain;
  const pos: number[] = [], kind: number[] = [];
  const out = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) - half;
  const inside = (v: number) => Math.max(-half + 0.5, Math.min(half - 0.5, v));
  const walls: number[] = [];
  const v = (x: number, y: number, z: number, ink: number, wet = 0, nx = 0, nz = 0, u = 0) => { pos.push(x, y, z); kind.push(ink, wet); walls.push(nx, nz, u); };
  const touches = (p: Pts) => { for (let i = 0; i < p.length; i += 2) if (out(p[i], p[i + 1]) > 0) return true; return false; };

  // ground: the topography, or the water's level where the map has water
  const waters = ring.areas.filter((a) => a.kind === 'water' && touches(a.outer));
  // (open sea often comes from the topography alone, with no outline on the map)
  const waterBox = waters.map((w) => bounds(w.outer));
  const wet = (x: number, z: number) => isFinite(world.waterAt(x, z)) || waters.some((w, i) => x >= waterBox[i].minX && x <= waterBox[i].maxX && z >= waterBox[i].minZ && z <= waterBox[i].maxZ && pointInRing(x, z, w.outer) && !w.holes.some((h) => pointInRing(x, z, h)));
  const level = (x: number, z: number) => { const o = world.waterAt(x, z), w = isFinite(o) ? o : world.waterAt(inside(x), inside(z)); return isFinite(w) ? w : hf.at(x, z); };
  const seen = new Map<string, [number, number]>();
  const at = (x: number, z: number): [number, number] => {
    const k = `${x},${z}`;
    let r = seen.get(k);
    if (!r) { const w = wet(x, z); r = [w ? level(x, z) : hf.at(x, z), w ? 1 : 0]; seen.set(k, r); }
    return r;
  };
  // (on the topography's own grid, so it meets the square's ground without a crack)
  const grid: number[] = [-half, half, R];
  for (let c = hf.x0; c < R - 0.01; c += hf.step) if (Math.abs(Math.abs(c) - half) > 0.01) grid.push(c);
  grid.sort((a, b) => a - b);
  const m = grid.indexOf(-half), last = grid.length - 1, end = grid.indexOf(half);
  for (let j = 0; j < last; j++) for (let i = 0; i < last; i++) {
    if (i >= m && i < end && j >= m && j < end) { i = end - 1; continue; }
    const x0 = grid[i], x1 = grid[i + 1], z0 = grid[j], z1 = grid[j + 1];
    const a = at(x0, z0), b = at(x1, z0), c = at(x0, z1), d = at(x1, z1), w = a[1] + b[1] + c[1] + d[1] >= 2 ? 1 : 0;
    v(x0, a[0], z0, 0, w); v(x0, c[0], z1, 0, w); v(x1, b[0], z0, 0, w);
    v(x1, b[0], z0, 0, w); v(x0, c[0], z1, 0, w); v(x1, d[0], z1, 0, w);
  }

  // kerbs and shores: a ribbon of ink along the line, laid on the ground
  const ribbon = (p: Pts, off: number, width: number, y: (x: number, z: number) => number, skip?: (x: number, z: number) => boolean) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      const ux = dx / L, uz = dz / L, n = Math.max(1, Math.ceil(L / 2));
      for (let k = 0; k < n; k++) {
        const s = (k / n) * L, e = ((k + 1) / n) * L, h = width / 2;
        const X = (t: number, o: number) => p[i] + ux * t - uz * o, Z = (t: number, o: number) => p[i + 1] + uz * t + ux * o;
        const mx = X((s + e) / 2, off), mz = Z((s + e) / 2, off);
        if (out(mx, mz) < -2 || out(mx, mz) > EDGE_MARGIN || skip?.(mx, mz)) continue;
        const q = ([[s, off - h], [e, off - h], [s, off + h], [e, off + h]] as const).map(([t, o]) => { const x = X(t, o), z = Z(t, o); return [x, y(x, z) + 0.16, z]; });
        for (const c of [0, 1, 2, 2, 1, 3]) v(q[c][0], q[c][1], q[c][2], 1);
      }
    }
  };
  const roads = ring.roads.filter((r) => r.layer >= 0 && touches(r.pts));
  const near = (x: number, z: number, p: Pts) => {
    let best = Infinity;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2));
      best = Math.min(best, Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t));
    }
    return best;
  };
  const ground = (x: number, z: number) => hf.at(x, z);
  // each stretch of road within reach of a spot, filed by 16 m squares: only what's past the edge matters
  const C = 16, cells = new Map<number, Set<(typeof roads)[number]>>(), key = (x: number, z: number) => Math.floor((x + 1000) / C) * 1000 + Math.floor((z + 1000) / C);
  for (const r of roads) for (let i = 0; i + 3 < r.pts.length; i += 2) {
    const w = Math.max(1.2, r.width) / 2, p = r.pts;
    const x0 = Math.min(p[i], p[i + 2]) - w, x1 = Math.max(p[i], p[i + 2]) + w, z0 = Math.min(p[i + 1], p[i + 3]) - w, z1 = Math.max(p[i + 1], p[i + 3]) + w;
    if (Math.max(Math.abs(x0), Math.abs(x1), Math.abs(z0), Math.abs(z1)) < half - 3) continue;
    for (let x = Math.floor(x0 / C) * C; x <= x1 + C; x += C) for (let z = Math.floor(z0 / C) * C; z <= z1 + C; z += C) {
      const k = key(x, z);
      if (!cells.has(k)) cells.set(k, new Set());
      cells.get(k)!.add(r);
    }
  }
  for (const r of roads) {
    // a deck carries on at the height it has at the edge
    const deck = (x: number, z: number) => Math.max(world.groundAt(inside(x), inside(z)), hf.at(x, z));
    const y = r.bridge ? deck : ground, w = Math.max(1.2, r.width) / 2;
    const joins = (x: number, z: number) => [...cells.get(key(x, z)) ?? []].some((o) => o !== r && o.bridge === r.bridge && near(x, z, o.pts) < Math.max(1.2, o.width) / 2 - 0.15);
    for (const s of [-1, 1]) ribbon(r.pts, s * w, r.car ? 0.32 : 0.16, y, joins);
    if (r.car && r.width > 6) ribbon(r.pts, 0, 0.18, y, (x, z) => Math.floor((x + z) / 3) % 2 === 0 || joins(x, z));
  }
  for (const w of waters) for (const o of [w.outer, ...w.holes]) {
    const p = [...o, o[0], o[1]];
    ribbon(p as Pts, 0, 0.35, level, (x, z) => out(x, z) > EDGE_MARGIN - 1);
  }

  // buildings: plain blocks at their real footprint and height
  // (one that straddles the edge meets its other half; one with no mapped height takes after its nearest neighbour)
  const halves = new Map(built.map((i) => [`${i.b.id}:${i.b.minHeight}`, i]));
  const edgeOnes = built.filter((i) => !i.b.part && -out(i.b.outer[0], i.b.outer[1]) < 120);
  for (const b of ring.buildings) {
    if (!touches(b.outer)) continue;
    let base = Infinity;
    for (let i = 0; i < b.outer.length; i += 2) base = Math.min(base, hf.at(b.outer[i], b.outer[i + 1]));
    const half2 = halves.get(`${b.id}:${b.minHeight}`);
    let height = b.height, best = Infinity, next: BuildingInfo | undefined;
    if (!half2) for (const i of edgeOnes) { const d = Math.hypot(i.b.outer[0] - b.outer[0], i.b.outer[1] - b.outer[1]); if (d < best) { best = d; next = i; } }
    if (!isFinite(height)) {
      height = next?.height ?? 9;
      height = Math.max(4, height * (0.8 + ((b.id * 7919) % 97) / 240));
    }
    if (half2) { base = half2.base; height = half2.top - half2.base; }
    const y0 = base + b.minHeight - (b.minHeight ? 0 : 2), y1 = base + height;
    for (const o of [b.outer, ...b.holes]) for (let i = 0; i < o.length; i += 2) {
      const j = (i + 2) % o.length, ax = o[i], az = o[i + 1], bx = o[j], bz = o[j + 1];
      if (out(ax, az) < 0 && out(bx, bz) < 0) continue;
      // the cut where the data stops isn't a wall
      if (Math.abs(ax) > R - 0.1 && Math.abs(bx) > R - 0.1 || Math.abs(az) > R - 0.1 && Math.abs(bz) > R - 0.1) continue;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      // which side is out: the one a point just off the middle isn't inside from
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, sg = pointInRing(mx + uz * 0.1, mz - ux * 0.1, b.outer) === (o === b.outer) ? -1 : 1;
      const nx = uz * sg, nz = -ux * sg, u0 = ax * ux + az * uz;
      // a panel of wall from s to e along it, y a to b, standing `off` proud
      const panel = (s: number, e: number, ya: number, yb: number, ink: number, off: number) => {
        const p = (t: number, y: number) => v(ax + ux * t + nx * off, y, az + uz * t + nz * off, ink, 0, nx, nz, u0 + t);
        p(s, ya); p(e, ya); p(s, yb); p(s, yb); p(e, ya); p(e, yb);
      };
      panel(0, L, y0, y1, 0, 0);
      const pen = 0.22;
      panel(0, L, y1 - pen, y1, 1, 0.04);
      if (L > 1.5) { panel(0, pen, y0, y1, 1, 0.04); panel(L - pen, L, y0, y1, 1, 0.04); }
    }
    // a pitched roof, where its other half or its neighbour has one and the footprint is near enough a box
    const box = !b.holes.length && b.area < 1400 ? obb(b.outer) : null;
    const like = half2 ?? next;
    if (like?.pitched && like.ridge && box && box.hw > 1.6 && b.area / box.area > 0.7) {
      const rise = half2 ? like.ridge - like.top : Math.min(box.hw * 0.8, like.ridge - like.top), c = Math.cos(box.ang), s = Math.sin(box.ang);
      const W = (u: number, t: number, y: number) => [box.cx + u * c - t * s, y, box.cz + u * s + t * c];
      const e = box.hl - Math.min(box.hw, box.hl * 0.6), top = y1 + rise;
      const A = W(-box.hl, -box.hw, y1), B = W(box.hl, -box.hw, y1), C = W(box.hl, box.hw, y1), D = W(-box.hl, box.hw, y1), E = W(-e, 0, top), F = W(e, 0, top);
      for (const f of [[A, B, F], [A, F, E], [C, D, E], [C, E, F], [B, C, F], [D, A, E]]) for (const p of f) v(p[0], p[1], p[2], 0);
      continue;
    }
    const P = (o: Pts) => { const r: THREE.Vector2[] = []; for (let i = 0; i < o.length; i += 2) r.push(new THREE.Vector2(o[i], o[i + 1])); return r; };
    const outer = P(b.outer), holes = b.holes.map(P), all = [outer, ...holes].flat();
    for (const f of THREE.ShapeUtils.triangulateShape(outer, holes)) for (const k of f) v(all[k].x, y1, all[k].y, 0);
  }

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
    uniforms: { uHalf: { value: half }, uReach: { value: EDGE_MARGIN }, uNight: { value: 0 }, uSun: { value: sunDir.clone().normalize() } },
  });
  // a mesh for each side, so the ones behind you aren't drawn
  const side: number[][] = [[], [], [], []];
  for (let t = 0; t < kind.length / 2; t += 3) {
    const x = (pos[t * 3] + pos[t * 3 + 3] + pos[t * 3 + 6]) / 3, z = (pos[t * 3 + 2] + pos[t * 3 + 5] + pos[t * 3 + 8]) / 3;
    side[Math.abs(x) > Math.abs(z) ? (x > 0 ? 0 : 1) : z > 0 ? 2 : 3].push(t);
  }
  const mesh = new THREE.Group();
  mesh.name = 'sketch ring';
  for (const ts of side) {
    if (!ts.length) continue;
    const n = ts.length * 3, P = new Float32Array(n * 3), W = new Float32Array(n * 3), K = new Uint8Array(n * 2);
    ts.forEach((t, i) => {
      for (let k = 0; k < 9; k++) { P[i * 9 + k] = pos[t * 3 + k]; W[i * 9 + k] = walls[t * 3 + k]; }
      for (let k = 0; k < 6; k++) K[i * 6 + k] = kind[t * 2 + k];
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('wall', new THREE.BufferAttribute(W, 3));
    geo.setAttribute('kind', new THREE.BufferAttribute(K, 2));
    geo.computeBoundingSphere();
    mesh.add(new THREE.Mesh(geo, mat));
  }
  return { mesh, setNight: (n) => { mat.uniforms.uNight.value = n; } };
}
