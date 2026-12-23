import * as THREE from 'three';
import { toon } from '../render/toon';

// Faces, cel shaded: flat tones, hard-edged shadow and ink line, with whatever the wearer has had
// done to theirs in light. Everything on a face is a list of flat shapes (marks), worked out once:
// the skaters paint them on a texture, the crowd has them as a few triangles on an instanced head,
// so both are the same hand. Marks are in millimetres from the middle of the head, y down.

type Pt = [number, number];
/** (glow is light over a bigger patch, turned down so it keeps its colour) */
export type Ink = 'ink' | 'shade' | 'white' | 'light' | 'glow';
export interface Mark { k: Ink; p: Pt[] }
export type Expr = 'open' | 'blink' | 'effort' | 'joy' | 'ouch';
/** none: a drawn face; some: lit irises and a seam of light; full: ink shadow over the eyes and only the light in it */
export type Augment = 'none' | 'some' | 'full';

export interface FaceSpec {
  aug: Augment;
  /** which pattern the light runs in (SEAMS), and the edge the shadow has (MASKS) */
  seam: number;
  brow: number; mouth: 'grin' | 'smirk' | 'flat';
  /** 0 wide awake .. 0.5 heavy-lidded */
  lids: number;
  /** a lash and a rounder eye */
  lash: boolean;
  /** everything a little lower, for hair that comes down over the forehead */
  drop: number;
}

// ---- the head ------------------------------------------------------------------

const N = 2.45, HW = 0.148, HH = 0.168, HD = 0.147, EX = 51;
const g1 = (v: number, s: number) => Math.exp(-((v / s) ** 2));
const sm = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const wide = (jaw: number, y: number) => HW * (1 - jaw * sm(-0.005, 0.18, -y)) * (1 + 0.035 * g1(y + 0.02, 0.05));
/** what the front of the head has on it: a wedge of nose, a chin, cheeks, the dip of the eyes */
const relief = (x: number, y: number, z: number, nose: number) => sm(0, 0.09, z) * (
  nose * 0.021 * sm(0.03, -0.05, y) * (1 - sm(-0.052, -0.068, y)) * g1(x, 0.008 + 0.006 * sm(0.02, -0.05, y))
  + 0.008 * g1(y + 0.142, 0.02) * g1(x, 0.036) + 0.004 * g1(Math.abs(x) - 0.085, 0.025) * g1(y + 0.02, 0.02)
  - 0.005 * g1(Math.abs(x) - 0.05, 0.035) * g1(y - 0.004, 0.02));

/** a rounded head narrowing to the jaw (0.1 square .. 0.45 pointed), its middle at the origin, about 0.3 m wide */
export function skull(jaw = 0.3, nose = 1, seg = 36): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.max(5, Math.round(seg * 0.75))), p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = (Math.abs(x) ** N + Math.abs(y) ** N + Math.abs(z) ** N) ** (-1 / N);
    const Y = y * r * HH, X = x * r * wide(jaw, Y), Z = z * r * HD;
    p.setXYZ(i, X, Y, Z + relief(X, Y, Z, nose));
  }
  g.computeVertexNormals();
  return g;
}

/** how far forward the skin is at (x, y), metres from the middle of the head */
function skinZ(x: number, y: number, jaw: number, nose: number) {
  const z = HD * Math.max(0, 1 - Math.abs(x / wide(jaw, y)) ** N - Math.abs(y / HH) ** N) ** (1 / N);
  return z + relief(x, y, z, nose);
}

// ---- the marks -----------------------------------------------------------------

/** a line of width w, as one quad a segment (they overlap at the corners) */
function line(k: Ink, w: number, pts: Pt[]): Mark[] {
  const out: Mark[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay) || 1, dx = ((bx - ax) / l) * w * 0.5, dy = ((by - ay) / l) * w * 0.5;
    // (run on at a corner only, so a line's own ends stay where they were put)
    const a = i > 1 ? 0.8 : 0, b = i < pts.length - 1 ? 0.8 : 0;
    out.push({ k, p: [[ax - dx * a - dy, ay - dy * a + dx], [bx + dx * b - dy, by + dy * b + dx], [bx + dx * b + dy, by + dy * b - dx], [ax - dx * a + dy, ay - dy * a - dx]] });
  }
  return out;
}

/** the part of `p` inside the convex shape `c` */
function clip(p: Pt[], c: Pt[]): Pt[] {
  let area = 0;
  for (let i = 0; i < c.length; i++) { const [ax, ay] = c[i], [bx, by] = c[(i + 1) % c.length]; area += ax * by - bx * ay; }
  let out = p;
  for (let i = 0; i < c.length && out.length; i++) {
    const [ax, ay] = c[i], [bx, by] = c[(i + 1) % c.length], src = out;
    const side = ([x, y]: Pt) => ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * Math.sign(area);
    out = [];
    src.forEach((q, j) => {
      const r = src[(j + 1) % src.length], a = side(q), b = side(r);
      if (a >= 0) out.push(q);
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
    });
  }
  return out;
}
const oval = (x: number, y: number, a: number, b: number, n = 14): Pt[] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * a, y + Math.sin((i / n) * Math.PI * 2) * b] as Pt);
const mirror = (f: (s: number) => Pt[][]) => [...f(-1), ...f(1)];

/** where the light runs. The first four are the crew's own */
const SEAMS: Pt[][][] = [
  mirror((s) => [[[s * 128, 14], [s * 100, 27], [s * 74, 30], [s * 62, 44], [s * 62, 70]]]),
  mirror((s) => [[[s * 24, 25], [s * 54, 33], [s * 84, 24], [s * 122, 6]], [[s * 40, 45], [s * 66, 48]]]),
  mirror((s) => [[[s * 88, -8], [s * 102, -18], [s * 124, -18]], [[s * 86, 6], [s * 104, 10], [s * 126, 8]], [[s * 51, 24], [s * 51, 38]]]),
  [[[-76, -62], [-64, -34]], [[-56, 20], [-48, 48], [-60, 84], [-52, 118]], [[70, 50], [70, 34]], [[82, 47], [82, 31]], [[94, 44], [94, 28]]],
  // and quieter ones: a cheek, a chin, a temple, under the eyes
  [[[124, 26], [92, 38], [72, 60]]],
  [[[0, 112], [0, 142]], [[-14, 118], [-14, 134]], [[14, 118], [14, 134]]],
  [[[-88, -10], [-104, -22], [-126, -22]], [[-88, 2], [-126, 2]]],
  mirror((s) => [[[s * 36, 24], [s * 68, 24]]]),
];
export const SEAM_COUNT = SEAMS.length;

/** the lower edge of the shadow over the eyes, and the light in it */
const MASKS: { edge: Pt[]; lit: Pt[][] }[] = [
  { edge: [[170, 0], [112, 24], [74, 30], [60, 62], [36, 28], [14, 22], [0, 40], [-14, 22], [-36, 28], [-60, 62], [-74, 30], [-112, 24], [-170, 0]], lit: mirror((s) => [[[s * 122, 8], [s * 90, 18], [s * 66, 22], [s * 60, 42]]]) },
  { edge: [[170, 40], [104, 26], [70, 36], [22, 22], [0, 30], [-22, 22], [-70, 36], [-104, 26], [-170, 40]], lit: mirror((s) => [[[s * 30, 18], [s * 68, 25], [s * 104, 14]]]) },
  { edge: [[170, 30], [96, 22], [58, 24], [51, 46], [44, 24], [16, 14], [0, 22], [-16, 14], [-44, 24], [-51, 46], [-58, 24], [-96, 22], [-170, 30]], lit: mirror((s) => [[[s * 51, 20], [s * 51, 38]]]) },
  { edge: [[170, 40], [100, 18], [60, 26], [18, 18], [0, 28], [-18, 24], [-42, 44], [-52, 84], [-46, 124], [-64, 180], [-170, 180]], lit: [[[-86, 30], [-70, 54], [-76, 96], [-66, 120]]] },
];

/** everything on a face, back to front */
export function faceMarks(f: FaceSpec, e: Expr = 'open'): Mark[] {
  const out: Mark[] = [], add = (k: Ink, ...p: Pt[]) => { out.push({ k, p }); }, stroke = (k: Ink, w: number, pts: Pt[]) => { out.push(...line(k, w, pts)); };
  const full = f.aug === 'full', lit = f.aug !== 'none', hot = e === 'effort' ? 1.5 : e === 'blink' ? 0.75 : 1;
  const lid = { blink: 1, joy: 0.55, ouch: 1, effort: Math.max(0.4, f.lids), open: f.lids }[e], shut = lid >= 0.9;
  // the side of the face away from the light
  add('shade', [160, full ? 0 : -60], [112, full ? 20 : -30], [106, 22], [78, 50], [68, 94], [36, 140], [30, 180], [160, 180]);
  if (!full) for (const s of [-1, 1]) add('shade', [s * 24, -30], [s * 86, -26], [s * 78, -10], [s * 28, -2]);
  const from = out.length;
  if (full) add('ink', [-170, -160], [170, -160], ...MASKS[f.seam % MASKS.length].edge);
  // seams: a strip of light set in an ink line
  const runs = !lit ? [] : full ? MASKS[f.seam % MASKS.length].lit : SEAMS[f.seam % SEAMS.length];
  if (!full) for (const r of runs) stroke('ink', 9, r);
  for (const r of runs) stroke('light', 3.6 * hot, r);
  // eyes and brows
  const up = (f.lash ? 19 : 16) * (1 - lid), tilt = f.lash ? -5 : -3 + f.lids * 5, W = f.lash ? 26 : 25;
  const b = e === 'effort' ? 11 : e === 'ouch' ? -9 : e === 'joy' ? -4 : 1 + f.brow * 11, by = -33 - (e === 'joy' ? 5 : 0), bt = f.lash ? 8 : 11;
  for (const s of [-1, 1]) {
    const X = EX * s, top: Pt[] = [[X - s * W, 5], [X - s * W * 0.45, -up + (e === 'effort' ? 6 : 0)], [X + s * W * 0.35, -up - 1 + tilt * 0.5], [X + s * W, -2 + tilt]];
    const low: Pt[] = [[X + s * W * 0.55, 8], [X - s * W * 0.35, 10]], eye = [...top, ...low];
    if (shut) {
      const k: Ink = full ? 'light' : 'ink';
      if (e === 'ouch') stroke(k, 5.5, [[X + s * 21, -10], [X - s * 17, 2], [X + s * 19, 13]]);
      else if (full) stroke(k, 5, [[X - s * 24, 3], [X, 7], [X + s * 24, 1]]);
      else add(k, [X - s * 25, 3], [X - s * 2, 11], [X + s * 27, 1], [X, 5]);
    } else if (full) add('glow', ...eye);
    else {
      add('white', ...eye);
      const iris = clip(oval(X - s, -3, 11, 14), eye);
      // (flat, like the lit ones: no pupil, no shine)
      if (iris.length > 2) add(lit ? 'glow' : 'ink', ...iris);
      add('ink', [top[0][0] - s * 2, 6], [top[0][0] - s, 2], [top[1][0], top[1][1] - 6], [top[2][0], top[2][1] - 7], [top[3][0] + s * 9, top[3][1] - 6], [top[3][0], top[3][1] + 3], [top[2][0], top[2][1] + 1], [top[1][0], top[1][1] + 1]);
    }
    if (full) stroke('light', 2.6 * hot, [[s * 26, by + 2 + b * 0.8], [s * 60, by - 5 - b * 0.2], [s * 84, by + 4 - b * 0.3]]);
    else add('ink', [s * 22, by + b], [s * 54, by - 8 - b * 0.2], [s * 82, by + 1 - b * 0.3], [s * 55, by - 8 - b * 0.2 + bt], [s * 23, by + b + bt * 0.9]);
  }
  // nose and mouth
  add('shade', [3, full ? 34 : 14], [15, 54], [2, 59], [5, 46]);
  stroke('ink', 3.2, [[-7, 58], [1, 61], [12, 56]]);
  const Y = 91, d = e === 'joy' ? 5 : 0;
  if (e === 'joy') { add('ink', [-31, Y - 7], [0, Y - 2], [31, Y - 9], [19, Y + 13], [-14, Y + 14]); add('white', [-25, Y - 4], [0, Y + 1], [25, Y - 6], [21, Y + 2], [0, Y + 6], [-20, Y + 4]); }
  else if (e === 'effort') { add('ink', [-25, Y - 6], [26, Y - 8], [22, Y + 8], [-20, Y + 9]); add('white', [-21, Y - 3], [22, Y - 5], [19, Y + 5], [-17, Y + 6]); stroke('ink', 2, [[-19, Y + 1.5], [20, Y]]); }
  else if (e === 'ouch') add('ink', [-11, Y - 6], [8, Y - 8], [13, Y + 5], [2, Y + 13], [-10, Y + 8]);
  else stroke('ink', 4.6, { grin: [[-25, Y - 3], [-6, Y + 2], [14, Y], [28, Y - 8]] as Pt[], smirk: [[-19, Y + 1], [6, Y + 2], [27, Y - 9]] as Pt[], flat: [[-20, Y], [21, Y]] as Pt[] }[f.mouth]);
  add('shade', [-13, Y + 17 + d], [14, Y + 16 + d], [7, Y + 22 + d], [-8, Y + 22 + d]);
  if (f.drop) for (let i = from; i < out.length; i++) out[i].p = out[i].p.map(([x, y]) => [x, y + f.drop] as Pt);
  return out;
}

// ---- on a skater: a texture ----------------------------------------------------------------

/** the patch of head the texture covers (mm): x either side of the middle, y from the top */
const SX = 128, TOP = -118, SY = 288;
/**
 * The texture holds what's where, not colours: red goes skin, shade, ink (so an ink line's soft edge
 * passes through the shade), green is light, blue is white. The material does the colouring.
 */
const CODE: Record<Ink, string> = { ink: '#ff0000', shade: '#800000', white: '#0000ff', light: '#00ff00', glow: '#009c00' };

export function faceTexture(f: FaceSpec, e: Expr, perMm = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round(SX * 2 * perMm); c.height = Math.round(SY * perMm);
  const x = c.getContext('2d')!;
  x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
  x.setTransform(perMm, 0, 0, perMm, SX * perMm, -TOP * perMm);
  for (const m of faceMarks(f, e)) {
    x.fillStyle = CODE[m.k];
    x.beginPath(); m.p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

const shadeOf = (skin: number) => new THREE.Color(skin).lerp(new THREE.Color(0x5a1f6e), 0.3).multiplyScalar(0.74);
const INK = new THREE.Color(0x14082b), WHITE = new THREE.Color(0xf4f0ea);
/** how strongly the light on people shines */
const LIT = 1.5;

/** the cel material the skaters' skin has, with the marks coloured in */
export function faceMaterial(skin: number, light: number, map: THREE.Texture): THREE.MeshToonMaterial {
  const m = toon(skin, { map, rim: 0.45, rimColor: 0xfff2d0, volume: true, detail: false });
  // (just over the skin it's drawn on)
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4;
  const base = m.onBeforeCompile, uniforms = { uShade: { value: shadeOf(skin) }, uInk: { value: INK }, uWhite: { value: WHITE }, uLight: { value: new THREE.Color(light) } };
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r);
    Object.assign(s.uniforms, uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uShade, uInk, uWhite, uLight;')
      .replace('#include <map_fragment>', `vec3 mark = texture2D(map, vMapUv).rgb;
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, uShade, min(1.0, mark.r * 2.0)), uInk, max(0.0, mark.r * 2.0 - 1.0));
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, uWhite, mark.b), uInk, min(1.0, mark.g * 1.7));`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += uLight * (mark.g * ${LIT.toFixed(1)});`);
  };
  m.customProgramCacheKey = () => 'toon|face';
  return m;
}

/** the front of a skull, a hair proud of it, with the texture laid on from straight ahead */
export function faceSheet(sk: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = sk.clone(), p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal'), uv = g.getAttribute('uv') as THREE.BufferAttribute, ix = g.index!.array, keep: number[] = [];
  for (let i = 0; i < ix.length; i += 3) if (p.getZ(ix[i]) + p.getZ(ix[i + 1]) + p.getZ(ix[i + 2]) > 0.075) keep.push(ix[i], ix[i + 1], ix[i + 2]);
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, (p.getX(i) * 1000 + SX) / (SX * 2), 1 - (-p.getY(i) * 1000 - TOP) / SY);
    p.setXYZ(i, p.getX(i) + n.getX(i) * 0.0012, p.getY(i) + n.getY(i) * 0.0012, p.getZ(i) + n.getZ(i) * 0.0012);
  }
  g.setIndex(keep);
  return g;
}

// ---- on the crowd: triangles ------------------------------------------------------------------

/** marks of the kinds asked for, as triangles lying on a skull of this shape (`off`: metres clear of it; later marks sit on earlier ones) */
export function markGeometry(marks: Mark[], jaw: number, nose: number, off: number, step = 0.0004): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], M = 29;
  marks.forEach((m, i) => {
    const o = off + i * step, pts = m.p.map(([x, y]) => new THREE.Vector2(x, -y));
    const put = (x: number, y: number) => {
      // (what runs off the front of the head stops at its side)
      const Y = Math.max(-HH * 0.97, Math.min(HH * 0.97, y / 1000)), w = wide(jaw, Y) * (1 - Math.abs(Y / HH) ** N) ** (1 / N) * 0.985, X = Math.max(-w, Math.min(w, x / 1000)), z = skinZ(X, Y, jaw, nose);
      const v = new THREE.Vector3(X / w / w, Y / HH / HH, Math.max(0.02, z) / HD / HD).normalize();
      pos.push(X + v.x * o, Y + v.y * o, z + v.z * o); nor.push(v.x, v.y, v.z);
    };
    // (a big one is cut up small enough to follow the head round)
    const tri = (a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2, depth: number) => {
      const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a), l = Math.max(ab, bc, ca);
      if (l <= M || depth > 7) { for (const v of [a, b, c]) put(v.x, v.y); return; }
      if (l === bc) [a, b, c] = [b, c, a]; else if (l === ca) [a, b, c] = [c, a, b];
      const h = a.clone().add(b).multiplyScalar(0.5); tri(a, h, c, depth + 1); tri(h, b, c, depth + 1);
    };
    const flip = THREE.ShapeUtils.area(pts) < 0; if (flip) pts.reverse();
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts, [])) tri(pts[a], pts[b], pts[c], 0);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** light worn by a crowd: takes its colour per instance */
export const glowMaterial = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(LIT, LIT, LIT), vertexColors: true });
/** the colours people have it in */
export const GLOWS = [0x38e8ff, 0xffc04a, 0xb9ff52, 0xff7038, 0xff5ac8, 0x9a8cff];
