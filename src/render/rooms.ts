import * as THREE from 'three';
import { keepAlive } from './dispose';
import type { WallSet } from './layers';
import { GPU } from '../core/gpu';
import { SCENE_COUNT } from './windowscenes';
import { KIT_ROW, LIVE_ROW, SCENE_ROW, STORE_GENERIC, RECIPE_NAMES, bigIndex, bigRoomTexture } from './bigrooms';
import { HANG_LAYER, HOME_KITS, KIT_COUNT } from './roomkits';
import { FOLK_ART, ROOM_ART, SCENE_ART } from './roomart';
import { FH, FRAME, FRAMES, FW, FX, FY, SILL0, SILL_KINDS } from './roomfolk';

const F = (name: string) => FRAME[name].toFixed(1);

// Interior mapping: the rooms behind the windows. Every 3 x 3.2 m bay of a facade texture is the
// front of an imaginary box-shaped room; the fragment shader casts the view ray into it and paints
// whichever surface it meets (back wall, side walls, floor, ceiling) in flat cel colours, with a
// piece of furniture standing in the room (ten kinds, some that glow: a telly, a lamp, a fish tank)
// and the ceiling light on or off. Rooms vary in depth and size (one to six bays wide, the odd two-storey loft,
// and big lobbies, school halls, restaurants and reading rooms on some buildings' lower floors),
// some lit rooms have someone at something in them (roomfolk.ts), and very rarely a window shows one of the
// painted slices of life from windowscenes.ts instead. No extra geometry: the
// parallax comes from the ray maths, so the rooms shift correctly as you skate past. The facade
// texture's glass mask (streetart.ts) says where the windows are; the pane's own reflection streak
// stays on top, stronger at grazing angles.

/**
 * Shared by every wall material: night (0..1) lights the rooms up, on (0/1) switches them off for
 * comparison, time drives the little motions, sceneRate is the share of rooms showing a slice of
 * life (windowscenes.ts), and sceneForce (>= 0) shows that one scene in every room that has one.
 */
export const ROOMS = {
  uRoomNight: { value: 0 }, uRoomsOn: { value: 1 }, uRoomTime: { value: 0 },
  uSceneRate: { value: 1 / 1500 }, uSceneForce: { value: -1 },
};

/**
 * Which special cases a wall can meet: corner rooms (world/cornerrooms.ts), big rooms (bigrooms.ts), or
 * that it's a shop front. Each has its own shader: with all of it in one, every pixel of plain brick paid
 * for the corners and the shops, and a phone's chip ran out of registers and kept the rest in memory.
 */
export interface RoomKind { corner: boolean; big: boolean; store: boolean }
export const ROOM_KINDS: Record<string, RoomKind> = {
  plain: { corner: false, big: false, store: false },
  any: { corner: true, big: true, store: false },
  store: { corner: false, big: true, store: true },
  'store corner': { corner: true, big: true, store: true },
};

// (what looks into a corner's room, see world/cornerrooms.ts: where in it, its two walls' headings, how
// far it goes along each, and the texture's place at the corner on either wall, and on a third if any)
const VERT_DECL = (k: RoomKind) => `attribute float aLayer; flat varying float vLayer; varying vec3 vRWPos; varying vec3 vRWNrm; flat varying vec3 vWallC;
${k.corner ? 'attribute vec4 aCorner, aCornerBox; varying vec2 vCorner; flat varying vec4 vCornerWay, vCornerBox; flat varying float vCornerEnd;' : ''}`;
// (the wall's colour as it was given, not as it's blended across it: what's coded in its last bits would come out as noise)
const VERT = (k: RoomKind) => `
#ifdef USE_COLOR
vWallC = color.rgb;
#else
vWallC = vec3(1.0);
#endif
vLayer = aLayer;
${k.corner ? `vCorner = aCorner.xy * 0.001; vCornerEnd = aCornerBox.w * 0.01;
{ vec2 ch = aCorner.zw * ${((2 * Math.PI) / 65536).toFixed(12)}; vCornerWay = vec4(cos(ch.x), sin(ch.x), cos(ch.y), sin(ch.y)); vCornerBox = vec4(floor(aCornerBox.x / 256.0) * 0.1, mod(aCornerBox.x, 256.0) * 0.1, aCornerBox.yz * 0.01); }` : ''}
 vRWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vRWNrm = normalize(mat3(modelMatrix) * objectNormal);`;

// (Half precision, mediump, from where it says so: a phone does two of those at a time and keeps them in
// half the room. It's good to a few millimetres anywhere inside a room, and finer than the eye for colour.
// Places in the world, the clock and what the dice are thrown with need the whole of it, and say highp)
const FRAG_DECL = (k: RoomKind) => `
flat varying vec3 vWallC; varying vec3 vRWPos; varying vec3 vRWNrm;
${k.corner ? 'varying vec2 vCorner; flat varying vec4 vCornerWay, vCornerBox; flat varying float vCornerEnd;' : 'const vec2 vCorner = vec2(0.0); const vec4 vCornerWay = vec4(0.0), vCornerBox = vec4(0.0); const float vCornerEnd = 0.0;'}
uniform mediump sampler2DArray uWalls, uLit, uGlass; flat varying float vLayer; uniform vec2 uDeep; uniform mediump float uRoomNight; uniform float uRoomsOn; uniform float uRoomDepth; uniform float uRoomTime;
const float uStore = ${k.store ? '1.0' : '0.0'};
uniform int uRoomIter;
uniform mediump sampler2DArray uKits; uniform float uKitPx;
uniform float uStoreKinds[24];
uniform sampler2D uKindSigns;
${k.store ? 'mediump vec3 signCol = vec3(0.0); mediump float signHit = 0.0, menuOpen = 0.0;' : 'const mediump vec3 signCol = vec3(0.0); const mediump float signHit = 0.0, menuOpen = 0.0;'}
uniform mediump sampler2DArray uScenes; uniform float uSceneRate; uniform float uSceneForce;
mediump vec3 roomEmit = vec3(0.0), paneCol = vec3(0.0); mediump float roomMask = 0.0, paneLit = -1.0; // (paneLit: a curtain's glow; 0 for none, less than nothing for as it's painted)
precision mediump float;
float rh(highp vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float box2(vec2 p, vec2 lo, vec2 hi) { return step(lo.x, p.x) * step(p.x, hi.x) * step(lo.y, p.y) * step(p.y, hi.y); }
float capD(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r; }
float boxD(vec2 p, vec2 c, vec2 h) { vec2 d = abs(p - c) - h; return max(d.x, d.y); }
const mediump vec3 R_INK = vec3(0.012, 0.003, 0.03);
// ---- the painted room kits (roomkits.ts): layer l at a point in metres, lod from the ray's footprint
// (from 1000 up, a slice of life's: windowscenes.ts)
float kitLod = 0.0;
uniform highp sampler2D uBig;
vec4 bigP(float k, int c) { return texelFetch(uBig, ivec2(c, int(k + 0.5)), 0); }
// (its colours, and the small whole numbers beside them)
mediump vec4 bigC(mediump float k, int c) { mediump vec4 v = texelFetch(uBig, ivec2(c, int(k + 0.5)), 0); return v; }
// (what moves in a picture: roomlive.ts. Where to look for what's at m; livePh sets one room off from the next)
float livePh = 0.0;
vec2 live(float l, vec2 m) {
  float row = ${LIVE_ROW}.0 + floor(l / 4.0); int c = int(mod(l, 4.0) + 0.5) * 4;
  for (int i = 0; i < 2; i++) {
    vec4 a = bigP(row, c + i * 2);
    if (a.x < 0.5) return m;
    vec4 b = bigP(row, c + i * 2 + 1);
    highp float t = uRoomTime * b.z + livePh; vec2 q = m - a.yz;
    if (abs(a.x - 3.0) < 0.5) {
      if (b.x > 0.0) q.x -= clamp(floor(q.x / b.x + 0.5), 0.0, b.y) * b.x;
      if (dot(q, q) > a.w * a.w) continue;
      float cs = cos(t), sn = sin(t);
      return m - q + vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
    }
    if (q.x < 0.0 || q.y < 0.0 || q.x > a.w || q.y > b.x) continue;
    // (still at its edges, so the frame it's in doesn't bend)
    float still = clamp(min(min(q.x, a.w - q.x), min(q.y, b.x - q.y)) * 4.0, 0.0, 1.0);
    if (a.x < 1.5) q.x += sin(t + m.x * 2.0) * b.y * q.y;
    else if (a.x < 2.5) q = clamp(q + vec2(sin(t + m.y * 4.0), sin(t * 1.4 + m.x * 3.0) * 0.6) * b.y * still, vec2(0.0), vec2(a.w, b.x));
    else if (a.x < 4.5) q.y = mod(q.y - t, b.x);
    else if (a.x < 5.5) q.x = mod(q.x + t, a.w);
    else if (a.x < 6.5) q.y = clamp(q.y - (0.5 + 0.5 * sin(t)) * b.y, 0.0, b.x);
    else if (a.x < 7.5) { float n = floor(q.x / b.y); q.y = clamp(b.x * 0.5 + (q.y - b.x * 0.5) / (0.45 + 0.55 * abs(sin(t + n * 2.1) * sin(t * 0.7 + n))), 0.0, b.x); }
    else if (a.x < 8.5) { q.x = clamp(q.x + sin(t + m.y * 9.0) * b.y * q.y / b.x, 0.0, a.w); q.y = min(q.y * (1.08 + 0.1 * sin(t * 1.3)), b.x); }
    else if (a.x < 9.5) q.x = clamp(q.x + sin(t + floor(m.x * 1.5)) * b.y * (b.x - q.y), 0.0, a.w);
    else if (a.x < 10.5) { float n = floor(q.x / b.y); q.y = min(q.y / (0.4 + 0.6 * abs(sin(t * 0.6 + n * 1.9) * cos(t * 0.37 + n))), b.x); }
    else if (a.x < 11.5) q.y = mod(q.y + floor(t) * b.x / b.y, b.x);
    else q.x = clamp(q.x + sin(t + m.y * 3.0 + m.x * 2.0) * b.y * min(1.0, still * 2.0), 0.0, a.w);
    return a.yz + q;
  }
  return m;
}
mediump vec4 kit(float l, vec2 m, float flip) {
  if (flip > 0.5) m.x = 3.0 - m.x;
  if (l < 999.0 && kitLod < 3.2) m = live(l, m); // (nobody sees a fish swim from across the square)
  vec2 uv = clamp(m / vec2(3.0, 3.2), 0.004, 0.996);
  if (l > 999.0) return textureLod(uScenes, vec3(uv, l - 1000.0), kitLod + log2(float(textureSize(uScenes, 0).x) / float(textureSize(uKits, 0).x)));
  return textureLod(uKits, vec3(uv, l), kitLod);
}
/** how much of a painted colour is light rather than paint */
mediump float kitGlow(mediump vec3 c) { return smoothstep(0.76, 0.9, max(c.r, max(c.g, c.b))); }
// whether a room (its corner's bay, the wall's seed) shows a slice of life
// (two dice, each against the square root: a single sin-hash is only good to about 1/256 in
// float, so one roll against 1/1500 came up either never or far too often depending on the GPU)
bool slice(highp vec2 id, highp vec2 seed) {
  float sr = sqrt(uSceneRate);
  return rh(id * 0.71 + 19.0 + seed * 2.9) < sr && rh(id.yx * 1.93 + 41.0 + seed * 0.37) < sr;
}
mediump vec3 hueR(mediump vec3 c, mediump float a) {
  mediump float cs = cos(a); const mediump vec3 k = vec3(0.57735);
  return max(c * cs + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cs), 0.0);
}
// how near a line at 0 (w wide, never under a pixel), 0 or 1
float ln(float d, float w, float ft) { return step(abs(d), max(w, ft * 0.6)); }
mediump float kGlow = 0.0;
mediump vec3 kitFloor(mediump float st, mediump vec3 a, mediump vec3 b, vec2 c, float ft) {
  kGlow = 0.0;
  if (st < 0.5) { vec2 f = fract(c / 1.2 + vec2(0.5 * step(0.5, fract(c.y / 2.4)), 0.0)); vec3 k = rh(floor(c / 1.2)) < 0.5 ? a : b; return min(f.x, f.y) * 1.2 < max(0.03, ft) ? R_INK : f.x + f.y < 0.35 ? k * 1.25 : k; }
  if (st < 1.5) { float x = c.x * 3.4, r = rh(vec2(floor(x), 2.0)); return fract(x) < max(0.07, ft * 3.4) || fract(c.y / 1.9 + r) < 0.018 ? R_INK + a * 0.3 : mix(a, b, step(0.5, r)); }
  if (st < 2.5) { const vec2 s = vec2(1.0, 1.7321); vec2 u = c / 0.55, ha = mod(u, s) - s * 0.5, hb = mod(u - s * 0.5, s) - s * 0.5, g = dot(ha, ha) < dot(hb, hb) ? ha : hb, n = floor((u - g) * 2.0 + 0.5); g = abs(g); return max(g.x, dot(g, s * 0.5)) > 0.5 - max(0.035, ft) ? a * 0.45 : rh(n) < 0.18 ? b : a; }
  if (st < 3.5) return mix(a, b, step(0.5, fract(floor(c.x * 1.6) * 0.5 + floor(c.y * 1.6) * 0.5)));
  if (st < 4.5) { vec2 f = abs(fract(c / vec2(1.8, 0.9)) - 0.5) * vec2(1.8, 0.9); return f.y > 0.39 ? b : f.x > 0.88 ? R_INK : fract(c.y * 9.0) < 0.5 ? a : a * 0.9; }
  if (st > 6.5) { // a swimming pool: a tiled edge, lanes, the light in the water
    if (c.x < 0.7 || c.y < 0.8) return fract(c.x * 3.0) < 0.07 || fract(c.y * 3.0) < 0.07 ? a * 0.8 : vec3(0.75, 0.78, 0.85);
    float lane = abs(fract((c.x - 0.7) / 2.4) - 0.5) * 2.4;
    if (lane > 1.13) return fract(c.y * 1.4) < 0.5 ? vec3(1.0, 0.05, 0.2) : vec3(0.8);
    vec2 u = c * 0.8 + vec2(sin(c.y * 2.3 + uRoomTime), sin(c.x * 2.1 - uRoomTime * 0.8)) * 0.35;
    return abs(length(fract(u) - 0.5) - 0.42) < 0.035 ? vec3(0.65, 0.95, 1.0) : lane < 0.12 ? a * 0.4 : mix(a, b, step(0.5, fract(u.x * 0.5)));
  }
  if (st > 5.5) { // a dance floor, its tiles lighting in turn
    vec2 q = floor(c / 0.8), e = abs(fract(c / 0.8) - 0.5);
    if (max(e.x, e.y) > 0.5 - max(0.03, ft)) return R_INK;
    float on = rh(q + floor(uRoomTime * 1.6));
    kGlow = step(0.55, on);
    return kGlow < 0.5 ? a : on < 0.7 ? vec3(1.0, 0.05, 0.3) : on < 0.85 ? vec3(0.02, 0.75, 1.0) : vec3(1.0, 0.7, 0.0);
  }
  vec2 g = abs(fract(c / 0.75) - 0.5) * 0.75;
  kGlow = step(0.375 - max(0.022, ft * 0.7), max(g.x, g.y));
  return mix(a, b, kGlow);
}
// a ceiling's fittings: how much of a light is here (the colour is the caller's), or ink at 2
mediump float kitCeil(mediump float st, vec2 c, float ft) {
  vec2 g = vec2((fract(c.x / 3.0) - 0.5) * 3.0, (fract(c.y / 2.4) - 0.5) * 2.4);
  float d;
  if (st < 0.5) d = abs(length(g) - 0.62) - 0.09;
  else if (st < 1.5) d = max(abs(abs(g.x) - 0.75) - 0.11, abs(g.y) - 0.95);
  else if (st < 2.5) { vec2 q = abs(g); d = max(q.x * 0.866 + q.y * 0.5, q.y); d = min(d - 0.42, abs(d - 0.74) - 0.045); }
  else if (st < 3.5) {
    float du = abs(g.y - 0.55);
    if (du < 0.3) return abs(du - 0.27) < max(0.03, ft) || abs(fract(c.x / 1.5) - 0.5) < 0.02 ? 2.0 : du > 0.1 && g.y > 0.55 ? 3.0 : 4.0;
    d = length(g - vec2(0.0, -0.45)) - 0.17; d = min(d, length(vec2(abs(g.x) - 1.0, g.y + 0.45)) - 0.17);
  } else d = max(abs(g.x) - 0.95, abs(g.y) - 0.5);
  return d < 0.0 ? 1.0 : d < max(0.035, ft) ? 2.0 : 0.0;
}
// (the game's own colours, evenly: a hue wheel gave a crowd all in lilac and lime)
mediump vec3 clothCol(float k) {
  mediump float i = floor(k * 7.999);
  return i < 1.0 ? vec3(1.0, 0.05, 0.25) : i < 2.0 ? vec3(0.02, 0.5, 0.75) : i < 3.0 ? vec3(0.95, 0.6, 0.02) : i < 4.0 ? vec3(0.72, 0.7, 0.82) : i < 5.0 ? vec3(0.28, 0.12, 0.62) : i < 6.0 ? vec3(0.95, 0.25, 0.08) : i < 7.0 ? vec3(0.06, 0.5, 0.33) : vec3(0.09, 0.07, 0.2);
}
// ---- who's about (roomfolk.ts): painted people, their tops in pure green and their legs in pure
// blue for dyeing here. f: which picture of theirs; l: where on it, from their feet
uniform mediump sampler2DArray uFolk;
mediump vec4 folk(float f, vec2 l, float px) {
  vec2 uv = (l + vec2(${FX}, ${FY})) / vec2(${FW}, ${FH});
  if (uv.x < 0.01 || uv.x > 0.99 || uv.y < 0.0 || uv.y > 0.995) return vec4(0.0);
  return textureLod(uFolk, vec3(uv, f), log2(max(px * float(textureSize(uFolk, 0).x) / ${FW}, 1e-3)));
}
mediump vec3 dye(mediump vec3 c, float k) {
  mediump float a = max(0.0, c.g - max(c.r, c.b)), b = max(0.0, c.b - max(c.r, c.g)); float k2 = fract(k * 113.0);
  mediump vec3 legs = k2 < 0.3 ? vec3(0.08, 0.06, 0.24) : k2 < 0.6 ? vec3(0.1, 0.18, 0.5) : k2 < 0.8 ? vec3(0.75, 0.68, 0.8) : vec3(0.75, 0.32, 0.1);
  return c - vec3(0.0, a, b) + a * clothCol(fract(k * 57.0)) + b * legs;
}
// Who's on a card: people stand, sit, dance… in slots along it, each there or not by the dice. Sets
// where the one in q's slot is (pAt: x, y, size, which way they face), which picture they're in and
// whose looks (pWho: picture, dice, cut off below), and says whether q is anywhere near them
vec4 pAt = vec4(0.0); vec3 pWho = vec3(0.0);
bool peep(float m, vec2 q, float full, float salt, float W, float h) {
  highp float tm = uRoomTime;
  float sw = m < 1.5 ? 1.15 : m < 2.5 ? W / ceil(W / 7.0) : m < 3.5 ? 1.5 : m < 4.5 ? 0.95 : m < 5.5 ? 1.5 : m < 6.5 ? 0.66 : m < 7.5 ? 0.8 : m < 8.5 ? 1.8 : m < 9.5 ? 1.5 : m < 10.5 ? 2.4 : m < 11.5 ? 2.6 : W;
  float n = floor(q.x / sw), hh = rh(vec2(n + 0.5, salt) + h * 7.0);
  if (hh > full) return false;
  float x = (n + 0.5) * sw, y = 0.0, s = mix(0.95, 1.06, fract(hh * 7.0)), f = 0.0, d = 1.0, cut = -1.0, h2 = fract(hh * 17.0);
  float on = step(0.5, fract(tm * 0.45 + hh * 9.0)), sip = step(0.72, fract(tm * 0.16 + hh * 5.0));
  // (someone at home, or at work: one thing or another, by the room)
  if (m > 11.5) { float g = fract(h * 91.7); m = m > 12.5 ? (g < 0.4 ? 2.0 : 1.0) : g < 0.26 ? 2.0 : g < 0.5 ? 14.0 : g < 0.68 ? 15.0 : g < 0.8 ? 4.0 : g < 0.88 ? 9.0 : 1.0; x += (h2 - 0.5) * max(0.0, W - 1.6); if (m < 1.5) h2 *= 0.6; }
  if (m < 1.5) { // stood about: on the phone, talking, with a drink, or with their back to us
    x += (fract(hh * 13.0) - 0.5) * 0.3; d = fract(hh * 23.0) < 0.5 ? -1.0 : 1.0;
    f = h2 < 0.2 ? ${F('phone')} + on : h2 < 0.42 ? ${F('chat')} + on : h2 < 0.6 ? ${F('mug')} + sip : ${F('back')} + step(0.8, fract(tm * 0.2 + hh * 3.0));
  } else if (m < 2.5) { // to and fro, a stride while they cross, stood still at either end
    highp float ph = tm * (0.12 + 0.1 * hh) + hh * 40.0;
    x = (n + 0.5) * sw + sin(ph) * (sw * 0.5 - 0.6); d = cos(ph) < 0.0 ? -1.0 : 1.0;
    f = abs(cos(ph)) > 0.3 ? ${F('walk')} + floor(fract(tm * 1.5 + hh) * 4.0) : (h2 < 0.5 ? ${F('phone')} : ${F('chat')}) + on;
  } else if (m < 3.5) { // sat, two to a table, talking across it
    d = mod(n, 2.0) < 0.5 ? 1.0 : -1.0; x -= d * 0.2;
    f = h2 < 0.65 ? ${F('side')} + on : ${F('sit')} + sip;
  } else if (m < 4.5) { highp float b = tm * 0.95 + floor(hh * 4.0) * 0.25; f = ${F('dance')} + floor(fract(b) * 4.0); y = abs(sin(b * 12.566)) * 0.05; d = fract(hh * 23.0) < 0.5 ? -1.0 : 1.0; }
  else if (m < 5.5) { x += 0.08; highp float b = tm * 2.4 + n * 0.37; y = 0.2 + abs(sin(b * 6.283)) * 0.06; f = ${F('run')} + step(0.5, fract(b)); }
  else if (m < 6.5) { y = -0.1; f = ${F('seen')} + sip; }
  else if (m < 7.5) { s *= 0.68; float j = step(0.55, fract(tm * 0.8 + hh * 9.0)); f = ${F('kid')} + j; y = j * abs(sin(tm * 6.0 + hh * 9.0)) * 0.12; }
  else if (m < 8.5) { y = -1.36 + sin(tm * 1.7 + hh * 9.0) * 0.04; cut = 0.0; x += sin(tm * 0.3 + hh * 9.0) * 0.4; f = ${F('swim')} + step(0.5, fract(tm * 0.8 + hh)); }
  else if (m < 9.5) f = ${F('yoga')} + step(0.5, fract(tm * 0.09));
  else if (m < 10.5) { float j = max(0.0, sin(tm * 2.2 + hh * 9.0)) * step(0.4, h2); x += sin(tm * 0.9 + hh * 20.0) * 0.7; y = j * 0.35; f = ${F('play')} + step(0.05, j); }
  else if (m < 13.5) { x += sin(tm * 0.3 + hh * 9.0) * 0.7; cut = 1.06; highp float w = floor(tm * 0.35 + hh * 9.0); f = ${F('staff')} + floor(fract(sin(w * 7.7 + hh * 40.0) * 91.7) * 2.99); }
  else if (m < 14.5) f = ${F('read')} + step(0.8, fract(tm * 0.12 + hh));
  else { x += sin(tm * 0.25 + hh * 9.0) * 0.35; f = ${F('sweep')} + step(0.5, fract(tm * 0.9)); }
  pAt = vec4(x, y, s, d); pWho = vec3(floor(fract(hh * 31.7 + n * 0.37) * 3.999) * ${FRAMES}.0 + f, fract(hh * 5.3 + n * 0.61), cut);
  vec2 l = (q - vec2(x, y)) / s;
  return abs(l.x) < 0.6 && l.y > -0.06 && l.y < 2.14;
}
const float STORE_GEN[12] = float[12](${STORE_GENERIC.map((n) => bigIndex(n).toFixed(1)).join(', ')});
precision highp float;
`;

// Is an ordinary room lit, by the same dice as it is below (keep the two the same)? And its light's colour.
const LIT_ROOM = `
precision mediump float;
vec4 roomLight(highp vec2 id, highp vec2 seed, float depth, out highp vec2 rid, out float span, out float dup) {
  bool officeB = rh(seed * 0.173 + 9.1) < (depth > 4.5 ? 0.75 : 0.1);
  float bx = floor(id.x / 6.0);
  bool duplex = !officeB && rh(vec2(bx, floor(id.y * 0.5)) + seed * 2.1) < 0.1;
  float ry = duplex ? floor(id.y * 0.5) * 2.0 : id.y, sp = rh(vec2(bx, ry) + seed * 1.3);
  span = officeB ? (sp < 0.3 ? 1.0 : sp < 0.55 ? 2.0 : sp < 0.8 ? 3.0 : 6.0) : (sp < 0.6 ? 1.0 : sp < 0.85 ? 2.0 : 3.0);
  rid = vec2(floor(id.x / span) * span, ry); dup = duplex ? 1.0 : 0.0;
  float h2 = rh(rid.yx + 7.3 + seed * 0.7), h3 = rh(rid * 1.7 + 3.1 + seed * 0.3);
  vec4 k4 = bigP(${KIT_ROW}.0 + (officeB ? ${HOME_KITS}.0 + floor(h2 * ${(KIT_COUNT - HOME_KITS).toFixed(1)} * 0.9999) : floor(h2 * ${HOME_KITS}.0 * 0.9999)), 4);
  return vec4(k4.rgb, h3 < mix(0.8, k4.a, uRoomNight) ? 1.0 : 0.0);
}
precision highp float;
`;

const FRAG = (k: RoomKind) => `
#ifdef USE_MAP
if (uRoomsOn > 0.5) {
  precision mediump float;
  // red: glass; green: a curtain or blind over it, which a big room takes down (see undress())
  vec2 gmm = texture(uGlass, vec3(wUv, vLayer)).rg;
  gmm.r = max(gmm.r, menuOpen);
  highp vec3 V = vRWPos - cameraPosition;
  float dist = length(V), far = 1.0 - smoothstep(180.0, 260.0, dist);
  roomMask = smoothstep(0.45, 0.55, roomCls > 0.5 ? max(gmm.r, gmm.g) : gmm.r) * far;
  vec3 N = normalize(vec3(vRWNrm.x, 0.0, vRWNrm.z));
  highp vec2 cell = wUv * 4.0, id = floor(cell); vec2 f = fract(cell);
  // the building's tint seeds the dice, so neighbouring towers differ (and its walls don't: the
  // bays run on round it, each wall's are others, and a room at a bend is the same on both sides)
  // (rounded: the interpolated colour wobbles in the last bits, and the hash would amplify that)
  highp vec3 bc = floor(vWallC * 255.0 + 0.5) / 255.0;
  highp vec2 seed = bc.rg * 91.0 + bc.b * 37.0;
  // a room at the building's corner, looked into from both its walls, and what the dice know it by
  ${k.corner ? 'bool cnr = vCornerBox.x > 0.0;' : 'const bool cnr = false;'}
  float cid = 300.0 + vCornerBox.z * 7.0 + vCornerBox.w * 3.0;
  // (a slice of life draws its curtains back too)
  if (roomMask < 1.0 && gmm.g > 0.5 && roomCls < 0.5 && !cnr && slice(id, seed)) roomMask = far;
  // Curtains and blinds at night: they glow with the light in the room behind them, or don't; now and
  // then with the shadow on them of whoever's in there
  if (uRoomNight > 0.01 && uStore < 0.5 && roomMask < 1.0 && far > 0.5) {
    paneLit = 0.12; // (its frame and bars stand dark against it)
    // (a corner's, and those over a big room, are worked out with the room itself, below)
    if (gmm.g > 0.5 && cnr) roomMask = far;
    else if (gmm.g > 0.5 && roomCls < 0.5) {
      highp vec2 rid; float span, dup; vec4 L = roomLight(id, seed, roomDepth, rid, span, dup);
      paneLit = 0.0;
      if (L.a > 0.5) {
        paneLit = 1.0; paneCol = diffuseColor.rgb * mix(vec3(1.0, 0.86, 0.62), 0.25 + L.rgb, 0.4) * 1.05;
        float hs = rh(rid * 0.83 + 2.3 + seed * 1.7), W = span * 3.0;
        if (hs < 0.4 && dup < 0.5) {
          highp float ph = uRoomTime * (0.1 + 0.2 * hs) + hs * 90.0; float go = step(0.35, abs(cos(ph)));
          vec2 l = vec2((id.x - rid.x + f.x) * 3.0 - W * 0.5 - sin(ph) * (W * 0.5 - 0.5), f.y * 3.2 - 0.3) / 1.12;
          if (cos(ph) < 0.0) l.x = -l.x;
          if (folk((go > 0.5 ? ${F('walk')} + floor(fract(uRoomTime * 1.4) * 4.0) : ${F('chat')} + step(0.5, fract(uRoomTime * 0.5))) + floor(hs * 9.99) * ${FRAMES}.0, l, 0.02).a > 0.5) paneCol *= vec3(0.34, 0.26, 0.42);
        }
      }
    }
  }
  if (roomMask > 0.0) {
    V /= dist;
    // the wall's own frame: T along increasing u (from screen derivatives, so mirrored walls work), up, into the room
    highp vec3 dp1 = dFdx(vRWPos), dp2 = dFdy(vRWPos);
    highp vec2 du1 = dFdx(wUv), du2 = dFdy(wUv);
    highp float det = du1.x * du2.y - du2.x * du1.y;
    // the along-wall direction comes from the geometry; the derivatives only say which way u runs
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    T *= dot((dp1 * du2.y - dp2 * du1.y) * det, T) < 0.0 ? -1.0 : 1.0;
    vec3 d = vec3(dot(V, T), V.y, -dot(V, N));
    d.z = max(d.z, 1e-3);
    // (along a corner room's own two walls, which needn't be square to each other)
    if (cnr) { vec4 w = vCornerWay; float q = 1.0 / (w.x * w.w - w.y * w.z); d = vec3((V.x * w.w - V.z * w.z) * q, V.y, (w.x * V.z - w.y * V.x) * q); }
    // a pixel's width on the wall, in metres: behind it, it grows with the distance
    float px0 = 0.5 * (length(dp1) + length(dp2));
    // From across the square a tower of these is a thousand bright specks: as a window comes down to
    // a few dozen pixels its room loses its ink and its lights' glare, and the glass takes over
    float afar = smoothstep(0.03, 0.13, px0);
    // ---- the big rooms (bigrooms.ts): which kind, from the wall's vertex colour (a coded wall has
    // its kind in the red's fraction below the 8-bit step and a building number in the green's)
    float bType = 0.0, bVar = 0.0;
    if (uStore > 0.5 || roomCls > 0.5) {
      bType = floor((fract(vWallC.r * 255.0) - 0.25) * 128.0 + 0.5);
      bVar = floor((fract(vWallC.g * 255.0) - 0.25) * 128.0 + 0.5);
      bc = floor(vWallC * 255.0 + 0.1) / 255.0;
      seed = bc.rg * 91.0 + bc.b * 37.0 + bVar * 1.37;
    }
    vec2 bay = vec2(3.0, 3.2), gsz = vec2(1.0);
    if (uStore > 0.5) {
      // behind a shop front: a 6 m bay, 4.2 m high; the strip's own tile says shop or café
      bay = vec2(6.0, 4.2);
      float row = 1.0 - floor(wUv.y * 2.0), ti = mod(floor(wUv.x * 12.0), 12.0);
      cell = vec2(wUv.x * 12.0, fract(wUv.y * 2.0)); id = vec2(floor(cell.x), 0.0); f = fract(cell);
      if (bType < 0.5) {
        // (the strip's own sign says what's behind each window: see storefrontTextures)
        bType = abs(uStoreKinds[int(row * 12.0 + ti)]);
        if (bType < 0.5) bType = STORE_GEN[int(rh(vec2(id.x, row) + seed * 0.37) * 11.99)];
      }
    } else if (bType > 0.5) {
      // how many bays wide and storeys high (each building picks within the kind's range), what's
      // on the floors above, and now and then another of the building's rooms instead
      vec4 c4 = bigP(bType, 5);
      float sa = rh(seed * 0.71 + 1.7), sb = rh(seed * 0.53 + 2.9);
      gsz = vec2(floor(mix(c4.x, c4.y + 0.999, sa)), floor(mix(c4.z, c4.w + 0.999, sb)));
      if (id.y >= gsz.y) {
        bType = bigP(bType, 6).y;
        if (bType > 0.5) { c4 = bigP(bType, 5); gsz = vec2(floor(mix(c4.x, c4.y + 0.999, sa)), 1.0); }
      }
      if (bType > 0.5) {
        vec4 c5 = bigP(bType, 6), c6 = bigP(bType, 7);
        highp vec2 gid = floor(id / gsz); if (cnr) gid.x = cid;
        float mr = rh(gid + seed * 1.1 + 5.0);
        if (mr < c5.z) { float w3 = floor(fract(mr * 7.31) * 3.0); float alt = w3 < 0.5 ? c6.x : w3 < 1.5 ? c6.y : c6.z; if (alt < 0.5) alt = c6.x; if (alt > 0.5) bType = alt; }
      }
    }
    float mode = bType;
    bool big = mode > 0.5, lit, isScene = false, officeB = false, duplex = false;
    vec3 sz, p; float t; vec3 col = vec3(0.0); float glow = 0.0, scene = -1.0;
    // (worked out while the wall's own directions are still to hand)
    float fres = pow(1.0 - abs(dot(V, N)), 3.0);
    // only the big rooms and the slices of life take the curtains down: an ordinary room keeps its own
    bool undressed = gmm.r < 0.5 && gmm.g > 0.5;
    if (!big) roomMask = smoothstep(0.45, 0.55, gmm.r) * far;
    // ---- the room: which, how big, and where in its window the ray comes in
    highp vec2 rid; float h1, h2 = 0.0, h3, h4 = 0.0, h5, span = 1.0;
    if (big) {
      rid = floor(id / gsz) * gsz; if (cnr) rid.x = cid;
      h1 = rh(rid + seed); h3 = rh(rid * 1.7 + 3.1 + seed * 0.3); h5 = rh(rid * 0.37 + 5.7 + seed * 1.9);
      sz = vec3(gsz.x * bay.x, gsz.y * bay.y, bigP(mode, 6).x * mix(0.85, 1.15, h3) * (uStore > 0.5 ? 0.75 : 1.0));
      p = vec3((id - rid + f) * bay, 0.0);
    } else {
      // offices in most towers and the odd block of flats; homes everywhere else
      officeB = rh(seed * 0.173 + 9.1) < (roomDepth > 4.5 ? 0.75 : 0.1);
      // rooms come in many sizes: in each block of six bays a floor splits into rooms one, two or
      // three bays wide (offices also open-plan floors all six wide), and now and then a home is a
      // loft two storeys high, a gallery across the back and stairs up the side
      float bx = floor(id.x / 6.0);
      duplex = !officeB && !cnr && rh(vec2(bx, floor(id.y * 0.5)) + seed * 2.1) < 0.1;
      float ry = duplex ? floor(id.y * 0.5) * 2.0 : id.y;
      float sp = rh(vec2(bx, ry) + seed * 1.3);
      span = officeB ? (sp < 0.3 ? 1.0 : sp < 0.55 ? 2.0 : sp < 0.8 ? 3.0 : 6.0) : (sp < 0.6 ? 1.0 : sp < 0.85 ? 2.0 : 3.0);
      if (cnr) span = 1.0;
      rid = vec2(cnr ? cid : floor(id.x / span) * span, ry);
      h1 = rh(rid + seed); h2 = rh(rid.yx + 7.3 + seed * 0.7); h3 = rh(rid * 1.7 + 3.1 + seed * 0.3);
      h4 = rh(rid * 2.3 + 11.0 + seed); h5 = rh(rid * 0.37 + 5.7 + seed * 1.9);
      // a slice of life (rare): one of the painted scenes instead of an ordinary room
      if (span < 1.5 && !duplex && !cnr && slice(rid, seed))
        scene = uSceneForce >= 0.0 ? uSceneForce : floor(rh(rid * 1.37 + 3.3 + seed * 0.5) * ${SCENE_COUNT}.0 * 0.9999);
      isScene = scene >= 0.0;
      if (isScene) roomMask = smoothstep(0.45, 0.55, max(gmm.r, gmm.g)) * far;
      // (floors sit higher than the storey's own, so from the street you see what's in the room, not
      // just its ceiling; where the glass comes down that far, the slab shows)
      float lift = isScene ? 0.6 : 0.3;
      sz = vec3(span * 3.0, (duplex ? 6.4 : 3.2) - (isScene ? 0.0 : lift), isScene ? 3.6 : roomDepth * mix(0.7, 1.4, h4) * (span > 2.5 ? 1.4 : 1.0));
      p = vec3((id.x - rid.x + f.x) * 3.0, (id.y - ry + f.y) * 3.2 - lift, 0.0);
    }
    if (cnr) { sz.xz = vCornerBox.xy; p.xz = clamp(vCorner, vec2(0.0), sz.xz); }
    float tx = d.x > 0.0 ? (sz.x - p.x) / max(d.x, 1e-3) : -p.x / min(d.x, -1e-3);
    float ty = d.y > 0.0 ? (sz.y - p.y) / max(d.y, 1e-3) : -p.y / min(d.y, -1e-3);
    float tz = d.z > 0.0 ? (sz.z - p.z) / max(d.z, 1e-3) : -p.z / min(d.z, -1e-3);
    t = min(tx, min(ty, tz));
    // (which that was: 0 the back, 1 a side, 2 the floor or the ceiling)
    float side = t == tz ? 0.0 : t == tx ? 1.0 : 2.0;
    {
      // ---- a painted room: a big one (bigrooms.ts), or a kit (roomkits.ts), its two back walls and
      // two sets of furniture, a pair to a bay, turned about and with the colours leaning one way
      // or another. The table's first five texels are the same for both
      float kd = officeB ? ${HOME_KITS}.0 + floor(h2 * ${(KIT_COUNT - HOME_KITS).toFixed(1)} * 0.9999) : floor(h2 * ${HOME_KITS}.0 * 0.9999), kl = kd * 4.0, row = big ? mode : ${KIT_ROW}.0 + kd;
      if (isScene) row = ${SCENE_ROW}.0 + scene;
      // (each looked up where it's wanted: held on to all the way through, they'd fill a phone's registers.
      // Texels 5 to 7 of a slice of life's: its pictures, how they move, and its side walls)
      float hang = bigC(row, 2).a, dim = bigC(row, 4).a;
      // (by day most have a light on)
      lit = isScene || h3 < mix(big ? 0.92 : 0.8, dim, uRoomNight);
      if (!big && !isScene && gmm.r < 0.5 && gmm.g > 0.5 && uRoomNight > 0.01) { paneLit = lit ? 1.0 : 0.0; paneCol = diffuseColor.rgb * mix(vec3(1.0, 0.86, 0.62), 0.25 + bigC(row, 4).rgb, 0.4) * 1.05; }
      float hue = isScene ? 0.0 : big ? (h1 - 0.5) * 0.36 : (floor(fract(h1 * 17.3) * 4.0) - 1.5) * 0.3, v0 = floor(fract(h4 * 9.7) * 2.0);
      livePh = isScene ? 0.0 : h1 * 60.0;
      float hit = 0.0; float tm = sz.z * 0.55 / d.z, tf = !big && !isScene && lit && h5 > 0.68 ? sz.z * mix(0.3, 0.8, fract(h5 * 31.0)) / d.z : 6e4;
      // What stands in it, nearest first: what hangs from the ceiling, then a big room's three cards
      // and the staff behind its counter, or a kit's furniture with someone about before or behind
      // it. (The loop's bound is a uniform, so a compiler can't copy the figure out five times)
      // (nothing's left of the furniture in a window a dozen pixels wide)
      int its = afar > 0.99 ? 0 : big ? uRoomIter : cnr ? min(uRoomIter, 4) : isScene || tf < 5e4 ? 3 : 2;
      // (a cat, some plants, a goldfish: on a low shelf just inside, in the odd bay)
      vec2 q = (p + d * (0.16 / d.z)).xy;
      if (!big && !isScene && !cnr && its > 0 && p.y > -0.02 && q.y < 1.35) {
        float bi = floor(q.x / 3.0), sh = rh(vec2(bi + 0.7, rid.y) + h4 * 11.0);
        if (sh < 0.24 && q.x > 0.0 && q.x < sz.x) {
          float k = floor(fract(sh * 91.0) * ${SILL_KINDS}.0 * 0.999), b = step(0.6, fract(uRoomTime * 0.3 + sh * 50.0));
          vec4 c = folk(${SILL0}.0 + k * 2.0 + b, vec2(q.x - (bi + 0.5) * 3.0 - (fract(sh * 37.0) - 0.5) * 0.5, q.y), px0);
          if (c.a > 0.5) { col = c.rgb; glow = lit ? kitGlow(col) : 0.0; t = 0.16 / d.z; hit = 2.0; its = 0; }
        }
      }
      for (int it = 0; it < its; it++) {
        float lay = -1.0, who = 0.0, full = 1.0, tc = 6e4, share = 1.0;
        vec2 q = vec2(0.0); float hh = 0.0;
        if (cnr) {
          // (seen from two sides: what stands there stands along the two far walls, and what hangs and
          // whoever's about, in the middle, are turned to whoever's looking. The nearest is kept)
          if (it == 1 || it == 2) {
            if (big) { vec4 cr = bigP(mode, it == 1 ? 12 : 11); if (cr.x < -0.5) cr = bigP(mode, 10); lay = cr.x; share = cr.a; } else lay = kl + 1.0;
            bool one = it == 1;
            float far1 = one ? sz.z : sz.x, dd = one ? d.z : d.x;
            tc = abs(dd) < 1e-3 ? 6e4 : (far1 - min(0.95, far1 * 0.27) - (one ? p.z : p.x)) / dd;
            q = vec2(one ? p.x + d.x * tc : p.z + d.z * tc, p.y + d.y * tc);
          } else {
            vec2 at = sz.xz * 0.5;
            if (it == 0) lay = hang > -0.5 && h5 < 0.75 ? ${HANG_LAYER}.0 + hang : -1.0;
            else {
              hh = rh(vec2(float(it) * 1.7, rid.y * 0.31) + h5 * 9.0);
              highp float ph = uRoomTime * (0.14 + 0.1 * hh) + hh * 40.0;
              who = lit && hh < (big ? 0.85 : it == 3 ? 0.4 : 0.15) ? 1.0 : 0.0;
              at = sz.xz * (0.3 + 0.32 * vec2(fract(hh * 7.0), fract(hh * 13.0))) + vec2(sin(ph), cos(ph)) * 0.35;
            }
            vec2 w = vCornerWay.xy * (at.x - p.x) + vCornerWay.zw * (at.y - p.z), n = normalize(w + V.xz * dist);
            tc = dot(w, n) / max(dot(V.xz, n), 1e-3);
            q = vec2(dot(V.xz * tc - w, vec2(-n.y, n.x)), p.y + d.y * tc);
            if (it == 0) { q.x += 1.5; if (q.x < 0.0 || q.x > 3.0) lay = -1.0; }
          }
          if (tc < 0.0) tc = 6e4;
        } else if (isScene) {
          // who it's about, in one pose or the other, what hangs behind them, what stands behind that
          vec4 s0 = bigP(row, 5), s2 = bigP(row, 7);
          lay = it == 0 ? (fract(uRoomTime * s2.x + h4) < s2.y ? s0.w : s0.z) : it == 1 ? (hang > -0.5 ? ${HANG_LAYER}.0 + hang : -1.0) : s0.y;
          tc = sz.z * (it == 0 ? 0.18 : it == 1 ? 0.36 : 0.52) / d.z;
        } else if (it == 0) { if (hang > -0.5 && h5 < 0.75) { lay = ${HANG_LAYER}.0 + hang; tc = sz.z * (big ? 0.18 : 0.3) / d.z; } }
        else if (big) {
          if (it < 4) { vec4 cr = bigP(mode, 9 + it); lay = cr.x; who = cr.y; full = cr.z; share = cr.a; tc = sz.z * (0.05 + 0.25 * float(it)) / d.z; }
          else if (side < 0.5) { full = bigP(mode, 7).a; if (full > 0.0) { who = 11.0; tc = t * 0.998; } }
        } else if ((it == 1) == (tf < tm)) { who = officeB ? 13.0 : 12.0; tc = tf; }
        else { lay = kl + 1.0; tc = tm; }
        if (tc >= t || (lay < -0.5 && who < 0.5)) continue;
        if (!cnr) q = (p + d * tc).xy;
        float bi = floor(q.x / 3.0), rb = rh(vec2(bi, rid.y + float(it)) + seed * 0.9 + (cnr ? h5 : 0.0));
        // (some pictures aren't in every bay; whoever sits there or stands behind them goes too)
        if (share < 0.99 && rh(vec2(bi + 0.3, float(it)) + h5 * 5.0) > share) { lay = -1.0; if (who > 2.5) who = 0.0; }
        vec4 c = vec4(0.0);
        if (lay > -0.5) {
          vec2 m = vec2(q.x - bi * 3.0, it == 0 ? q.y + 3.2 - sz.y : q.y);
          if (isScene) { vec4 s1 = bigP(row, 6); if (it == 0) m -= vec2(sin(uRoomTime * s1.z + h4 * 6.28) * s1.x, (0.5 + 0.5 * sin(uRoomTime * s1.z * 0.7 + h1 * 6.28)) * s1.y); }
          else if (!big && it > 0) lay += 2.0 * mod(bi + v0, 2.0);
          if (!isScene && it == 0 && abs(hang - 4.0) < 0.5) m += vec2(sin(uRoomTime * 0.5 + rb * 30.0) * 0.5, sin(uRoomTime * 1.7 + rb * 9.0) * 0.09); // a drone, hovering
          kitLod = log2(max(px0 * (dist + tc) / dist * uKitPx, 1e-3));
          if (m.y > 0.02 && m.y < 3.18 && m.x > 0.0 && m.x < 3.0) c = kit(lay, m, isScene ? step(h5, 0.5) : mod(who, 20.0) > 4.5 && mod(who, 20.0) < 5.5 ? 0.0 : step(0.5, rb));
        }
        bool near1 = false;
        if (cnr) { near1 = who > 0.5 && abs(q.x) < 0.6 && q.y < 2.2; float k = fract(hh * 17.0);
          pAt = vec4(0.0, 0.0, mix(0.95, 1.06, fract(hh * 7.0)), 1.0);
          pWho = vec3(floor(fract(hh * 31.7) * 3.999) * ${FRAMES}.0 + (k < 0.35 ? ${F('phone')} : k < 0.7 ? ${F('chat')} : ${F('mug')}) + step(0.55, fract(uRoomTime * 0.4 + hh * 9.0)), fract(hh * 5.3), -1.0); }
        else near1 = who > 0.5 && (who < 19.5 || c.a < 0.5) && peep(mod(who, 20.0), q, full, float(it), sz.x, h5);
        if (near1) {
          vec4 fc = q.y < pWho.z ? vec4(0.0) : folk(pWho.x, (q - pAt.xy) / vec2(pAt.z * pAt.w, pAt.z), px0 * (dist + tc) / dist);
          if (fc.a > 0.5) { col = dye(fc.rgb, pWho.y); t = tc; hit = 2.0; glow = 0.0; if (cnr) continue; break; }
        }
        if (c.a > 0.5) { col = c.rgb; glow = kitGlow(col); t = tc; hit = 1.0; if (!cnr) break; }
      }
      if (!big && p.y < 0.0) { col = p.y > -0.05 ? R_INK : vec3(0.13, 0.11, 0.24); t = 0.0; glow = 0.0; hit = 2.0; }
      if (hit < 0.5) {
        // the shell: each surface inked where it meets the next, a strip of light round it
        vec3 hp = p + d * t; float ft = px0 * (dist + max(t, 0.0)) / dist, edge;
        float strip = 0.0;
        vec4 k0 = bigC(row, 0), k1 = bigC(row, 1), k2 = bigC(row, 2), k4 = bigC(row, 4);
        kitLod = log2(ft * uKitPx);
        if (side < 1.5) {
          float a = side > 0.5 ? hp.z : hp.x, wd = side > 0.5 ? sz.z : sz.x, bi = floor(a / 3.0), up = floor(hp.y / 3.2), lay, my = hp.y - up * 3.2, fl;
          if (big) {
            // the picture that makes the place in the middle, the other either side and round the sides
            vec4 c8 = bigP(mode, 8);
            bool main = side < 0.5 && bi == floor((sz.x / 3.0 - 1.0) * 0.5);
            lay = up > 0.5 ? c8.z : main ? c8.x : c8.y; fl = c8.a > 0.5 || main ? 0.0 : mod(bi, 2.0);
          } else if (isScene) { lay = side > 0.5 ? bigC(row, 7).z : bigC(row, 5).x; fl = step(h5, 0.5); }
          else {
            // (the side walls wear the other version, and a loft's upper floor too)
            lay = kl + 2.0 * mod(bi + v0 + up + (side > 0.5 ? 1.0 : 0.0), 2.0); fl = step(0.5, fract(h4 * 3.3 + bi * 0.5 + (side > 0.5 ? 0.3 : 0.0)));
            if (!duplex) my *= ${(3.2 / 2.9).toFixed(4)};
          }
          col = kit(lay, vec2(a - bi * 3.0, my), fl).rgb;
          // over a shop's own height, a bulkhead up to the ceiling
          if (uStore > 0.5 && up > 0.5) col = hp.y < 3.26 ? R_INK : k0.rgb * 0.8;
          // a loft's gallery: its floor edge and railing across the back, and the stairs up the side
          if (duplex && side < 0.5 && hp.y > 2.95 && hp.y < 4.1) { float rl = hp.y - 2.95; col = rl < 0.2 ? (rl < 0.035 || rl > 0.165 ? R_INK : k1.rgb) : rl > 1.05 ? k4.rgb : fract(hp.x * 2.5) < 0.09 ? R_INK : rl > 0.98 ? R_INK : col; strip = step(1.05, rl); }
          if (duplex && side > 0.5 && hp.z < 4.0) { float e = hp.y - (hp.z - 0.5) * 0.91; if (abs(e) < 0.24) col = abs(e) > 0.19 || fract(hp.z * 3.6) < 0.12 ? R_INK : k2.rgb; }
          glow = kitGlow(col);
          float ex = min(a, wd - a), ey = sz.y - hp.y;
          edge = min(min(ex, ey), hp.y);
          float st = k0.a, sd = st < 0.5 ? 9.0 : st < 1.5 ? abs(ey - 0.13) : st < 2.5 ? abs(hp.y - 0.24) : abs(ex - 0.12);
          // out through the windows on the corner's other wall, from inside: the same ones as outside
          bool out1 = cnr && (side > 0.5 ? d.x < 0.0 && vCornerBox.w < 600.0 : d.z < 0.0 ? vCornerBox.z < 600.0 : vCornerEnd < 600.0);
          if (out1) {
            float U = side > 0.5 ? vCornerBox.w + a : d.z < 0.0 ? vCornerBox.z - a : vCornerEnd + a, up1 = hp.y - p.y;
            vec2 gu = uStore > 0.5 ? vec2((floor(cell.x) + fract(U / 6.0)) / 12.0, wUv.y + up1 / 8.5) : vec2(U / 12.0, wUv.y + up1 / 12.8);
            if (uStore > 0.5) { float r0 = floor(wUv.y * 2.0) * 0.5; gu.y = clamp(gu.y, r0 + 0.01, r0 + 0.49); }
            vec2 g2 = textureLod(uGlass, vec3(gu, vLayer), log2(max(ft * float(textureSize(uGlass, 0).x) / (uStore > 0.5 ? 72.0 : 12.0), 1.0))).rg;
            float open = big ? max(g2.r, g2.g) : g2.r;
            glow = 0.0; fl = 0.0;
            col = open > 0.55 ? mix(hp.y > 1.25 ? vec3(0.42, 0.74, 1.0) : vec3(0.34, 0.42, 0.72), vec3(0.035, 0.025, 0.14), uRoomNight) : open > 0.2 ? R_INK : g2.g > 0.5 ? k2.rgb * (fract(a * 3.2) < 0.5 ? 0.8 : 1.0) : k0.rgb * 0.82;
          }
          if (!out1 && sd < 0.075) { bool on = sd < 0.042; col = on ? k4.rgb : R_INK; glow = 0.0; strip = on ? 1.0 : 0.0; }
          // the shade in hard bands: into the corners, and the whole of a side wall
          if (glow < 0.5 && strip < 0.5) col *= (side > 0.5 ? vec3(0.66, 0.6, 0.82) : vec3(1.0)) * (ex < 0.28 + 0.1 * hp.y / sz.y ? vec3(0.8, 0.76, 0.92) : vec3(1.0));
        } else if (d.y < 0.0) {
          col = kitFloor(k1.a, k1.rgb, k2.rgb, hp.xz, ft); glow = kGlow;
          edge = min(min(hp.x, sz.x - hp.x), sz.z - hp.z);
          // a pool of shade under what stands there, the ceiling's lights in the shine, daylight by the window
          float zi = cnr ? 1.0 : big ? clamp(floor((hp.z / sz.z - 0.3) / 0.25 + 0.5), 0.0, 2.0) : 1.0;
          vec2 fs = vec2((fract(hp.x / 3.0) - 0.5) * 3.0, hp.z - sz.z * (0.3 + 0.25 * zi));
          if (cnr) fs = vec2(0.0, (min(sz.x - hp.x, sz.z - hp.z) - 0.8) * 0.42);
          bool under = length(fs * vec2(0.85, 3.2)) < 1.0 && (!big || cnr || bigP(mode, 10 + int(zi)).x > -0.5);
          if (glow < 0.5) col *= under ? vec3(0.55, 0.48, 0.72) : cnr ? min(hp.x, hp.z) < 1.1 ? vec3(1.18) : vec3(1.0) : hp.z < 1.1 + 0.5 * hp.x / sz.x ? vec3(1.18) : lit && abs(kitCeil(bigC(row, 3).a, hp.xz + vec2(0.0, 0.5), ft) - 1.0) < 0.5 ? vec3(1.22) : vec3(1.0);
        } else {
          vec4 k3 = bigC(row, 3);
          float cf = kitCeil(k3.a, hp.xz, ft);
          col = k3.rgb; edge = min(min(hp.x, sz.x - hp.x), sz.z - hp.z);
          if (cf > 3.5) col *= 0.7; else if (cf > 2.5) col *= 0.5; else if (cf > 1.5) col = R_INK; else if (cf > 0.5) { col = lit ? mix(k4.rgb, vec3(1.0, 0.98, 0.92), 0.72) : col * 0.55; strip = lit ? 1.0 : 0.0; }
          if (afar > 0.0) { col = mix(col, k3.rgb * (lit ? 1.12 : 0.9), afar * (cf > 0.5 && cf < 1.5 ? 0.75 : 1.0)); strip *= 1.0 - afar; }
        }
        if (strip > 0.0) glow = lit ? strip : 0.0;
        if (edge < max(0.024, ft * 0.7)) { col = mix(R_INK, col, afar); glow *= afar; }
      }
      if (hit < 1.5) col = hueR(col, hue);
      // screens show a band rolling down them; an unlit room's are mostly off
      if (glow > 0.5) {
        if (!lit && fract(h5 * 7.7) < 0.6) { glow = 0.0; col *= vec3(0.3, 0.28, 0.42); }
        else if (col.b > col.r) col *= 0.86 + 0.14 * step(0.25, fract((p.y + d.y * t) * 1.3 + uRoomTime * 0.22 + h5));
      }
      if (big) {
        // the windows dressed alike all along the room, as suits it
        // (on a corner room's walls, how far round from the corner)
        if (cnr) p.x += p.z;
        vec4 k2 = bigC(row, 2), k4 = bigC(row, 4);
        float dr = bigP(mode, 6).a, py = mod(p.y, bay.y), lw = max(0.02, px0);
        vec3 cc = vec3(-1.0);
        if (dr > 0.5 && dr < 1.5 && py < 1.32) {
          // café curtains on a rail: plain, or in checks
          cc = h1 < 0.5 ? vec3(0.8, 0.76, 0.66) : mix(k2.rgb, vec3(0.8, 0.78, 0.74), step(0.5, fract(floor(p.x * 6.0) * 0.5 + floor(py * 6.0) * 0.5)));
          float fold = fract(p.x * 3.0);
          cc = py > 1.27 ? k4.rgb * 0.8 : py > 1.27 - 2.0 * lw || fold < lw * 3.0 ? R_INK : fold < 0.4 ? cc * vec3(0.72, 0.68, 0.84) : cc;
        } else if (dr > 1.5 && dr < 2.5 && py > bay.y * 0.67 + 0.35 * h1) {
          cc = py < bay.y * 0.67 + 0.35 * h1 + 2.0 * lw || fract(py * 8.0) < max(0.14, px0 * 8.0) ? R_INK : fract(py * 8.0) < 0.5 ? vec3(0.62, 0.58, 0.78) : vec3(0.78, 0.76, 0.86);
        } else if (dr > 2.5 && dr < 3.5 && py < 1.5) {
          // frosted glass, its edge a line of light, stripes let through it
          float fs = fract((p.x + py) * 1.2);
          if (py > 1.45) { cc = k4.rgb; } else col = mix(col, vec3(0.7, 0.76, 0.86), fs < 0.12 ? 0.35 : 0.72);
          glow *= 0.3;
        } else if (dr > 3.5) {
          vec2 pq = vec2(fract(p.x / bay.x) * bay.x, py);
          float pk = rh(floor(p.x / bay.x) + rid + seed), pe = boxD(pq, vec2(0.75 + pk, 1.1), vec2(0.4, 0.52));
          if (pk < 0.6 && pe < 0.0) cc = pe > -lw * 1.6 ? R_INK : pq.y > 1.12 ? (length(pq - vec2(0.75 + pk, 1.34)) < 0.17 ? vec3(0.8, 0.78, 0.86) : clothCol(fract(pk * 9.0))) : fract(pq.y * 7.0) < 0.5 && pq.x < 0.98 + pk ? vec3(0.8, 0.78, 0.86) : clothCol(fract(pk * 9.0 + 0.4));
        }
        if (cc.x >= 0.0) { col = cc; t = 0.0; glow = 0.0; }
      }
    }
    vec3 raw = col;
    // rooms go dim toward the back, in two steps; unlit rooms are darker still
    // (not a corner's, that's as far from one side as from the other)
    float dk = cnr ? 0.0 : t / (sz.z * (big ? 1.25 : 1.6));
    col *= (lit ? vec3(1.0) : vec3(0.58, 0.53, 0.74)) * (dk > 0.55 ? 0.84 : 1.0);
    // seen through tinted glass
    col *= vec3(0.9, 0.94, 1.0);
    // at night the lit rooms shine, the rest go nearly black (but a screen or a lamp still shows)
    col *= mix(1.0, lit ? 1.0 : 0.18, uRoomNight);
    glow = clamp(glow, 0.0, 1.0);
    col = mix(col, raw * vec3(0.92, 0.96, 1.0), glow);
    // (a light shows by day too; never so bright that its colour burns out)
    roomEmit = col * mix(lit ? 0.85 : 0.0, 1.15, glow) * uRoomNight * roomMask;
    roomEmit += col * glow * 0.55 * (1.0 - uRoomNight) * (1.0 - 0.8 * afar) * roomMask;
    // the glass: its painted reflection streak on top, stronger at grazing angles
    // (where a curtain came down, the painted curtain isn't the reflection: plain glass instead)
    vec3 refl = undressed && (mode > 0.5 || isScene) ? vec3(0.5, 0.58, 0.82) : diffuseColor.rgb;
    float streak = smoothstep(0.82, 0.95, dot(refl, vec3(0.333)));
    vec3 glassC = mix(col, refl, clamp(0.12 + 0.55 * fres + 0.42 * afar * (1.0 - uRoomNight) + streak * 0.35 * (1.0 - uRoomNight), 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, glassC, roomMask);
  }
}
#endif
`;

// A shop front whose shop the map knows (its kind rides in the vertex colour, as on the walls)
// wears that kind's sign over every shop window's board, so the sign says what's inside.
const SIGN_FRAG = `
if (uStore > 0.5) {
  float sk = floor((fract(vWallC.r * 255.0) - 0.25) * 128.0 + 0.5);
  float srow = 1.0 - floor(wUv.y * 2.0), sti = mod(floor(wUv.x * 12.0), 12.0);
  vec2 sf = vec2(fract(wUv.x * 12.0), fract(wUv.y * 2.0));
  vec2 bu = vec2((sf.x - 14.0 / 512.0) / (484.0 / 512.0), (sf.y - (1.0 - 100.0 / 360.0)) / (74.0 / 360.0));
  float sn = ${RECIPE_NAMES.length + 1}.0;
  vec2 suv = vec2(bu.x, (sn - max(sk, 0.0) - 1.0 + clamp(bu.y, 0.02, 0.98)) / sn);
  vec2 sk2 = vec2(12.0 * 512.0 / 484.0, 2.0 * 360.0 / 74.0 / sn);
  vec4 sc = textureGrad(uKindSigns, suv, dFdx(wUv) * sk2, dFdy(wUv) * sk2);
  float tk = uStoreKinds[int(srow * 12.0 + sti)];
  // (a café front's painted menu board goes when the map says the shop is something else: glass there)
  if (sk > 0.5 && tk < -0.5 && sf.x > 0.074 && sf.x < 0.258 && sf.y > 0.3 && sf.y < 0.506) { menuOpen = 1.0; diffuseColor.rgb = vec3(0.16, 0.19, 0.4); }
  if (sk > 0.5 && abs(tk) > 0.5 && bu.x > 0.0 && bu.x < 1.0 && bu.y > 0.0 && bu.y < 1.0) {
    diffuseColor.rgb = sc.rgb; signCol = sc.rgb; signHit = 1.0;
  }
}
`;

// Each facade design is a layer of a texture array, which one said by the vertex (see soup.ts), so
// the walls of every family share this one material and a neighbourhood's walls are one mesh.
const WALL_MAP = (k: RoomKind) => `
vec2 wUv = vec2(0.0); ${k.big ? '' : 'const '}float roomCls = 0.0; float roomDepth = 0.0;
#ifdef USE_MAP
{
  // (the building's interior class rides on u as a whole multiple of 1024: see buildings.ts)
  ${k.big ? 'roomCls = floor(vMapUv.x / 1024.0 + 0.5);' : ''}
  wUv = vec2(vMapUv.x - roomCls * 1024.0, vMapUv.y);
  // (office towers' floors go deeper)
  roomDepth = vLayer >= uDeep.x && vLayer < uDeep.y ? 5.0 : uRoomDepth;
  diffuseColor *= texture(uWalls, vec3(wUv, vLayer));
}
#endif
`;
const WALL_EMISSIVE = `
// (by day the windows' glow is turned right down: nothing to look up)
if (emissive.r > 0.0) { totalEmissiveRadiance *= texture(uLit, vec3(wUv, vLayer)).rgb; if (paneLit > -0.5) totalEmissiveRadiance = paneLit > 0.5 ? paneCol * uRoomNight : totalEmissiveRadiance * paneLit; }
`;

const NO_KINDS = new Array(24).fill(0);
let noSigns: THREE.DataTexture | null = null;
/** stands in for `map`, so three.js hands on the uv; the shader reads the arrays instead */
const NO_MAP = keepAlive(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1));
NO_MAP.needsUpdate = true;

/**
 * Make a material a wall: its painted designs, its lit windows, and the rooms behind the glass.
 * deep: the layers from..to whose rooms are office floors; store: a shop front's strip, which also
 * says what's behind each window and has the sign boards for known shops.
 */
export function addRooms(m: THREE.MeshToonMaterial, set: WallSet, depth = 3.6, deep: [number, number] = [0, 0], store?: { kinds: number[]; signs: THREE.Texture }, kind: RoomKind = store ? ROOM_KINDS['store corner'] : ROOM_KINDS.any) {
  m.map = NO_MAP;
  if (store) ((m.userData.textures ??= []) as THREE.Texture[]).push(store.signs);
  noSigns ??= new THREE.DataTexture(new Uint8Array(4), 1, 1);
  noSigns.needsUpdate = true;
  // (only the shader sees these: listed here so disposing the material frees them too)
  ((m.userData.textures ??= []) as THREE.Texture[]).push(set.map.tex, set.lit.tex, set.glass.tex);
  // (dear to paint: see gather.ts)
  m.userData.first = true;
  // (vertices it has no use for)
  if (!kind.corner) m.userData.without = ['aCorner', 'aCornerBox'];
  const prev = m.onBeforeCompile, plain = !GPU.rooms;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    shader.uniforms.uWalls = { value: set.map.tex };
    shader.uniforms.uLit = { value: set.lit.tex };
    shader.uniforms.uGlass = { value: set.glass.tex };
    shader.uniforms.uDeep = { value: new THREE.Vector2(...deep) };
    shader.uniforms.uRoomIter = { value: 5 };
    shader.uniforms.uStoreKinds = { value: store ? store.kinds : NO_KINDS };
    shader.uniforms.uKindSigns = { value: store ? store.signs : noSigns };
    shader.uniforms.uBig = { value: plain ? noSigns : bigRoomTexture() };
    const art = plain ? null : ROOM_ART.get();
    shader.uniforms.uKits = { value: art };
    // (texels to the metre, for the pictures' mipmaps)
    shader.uniforms.uKitPx = { value: art ? art.image.width / 3 : 1 };
    shader.uniforms.uRoomNight = ROOMS.uRoomNight;
    shader.uniforms.uRoomsOn = ROOMS.uRoomsOn;
    shader.uniforms.uRoomDepth = { value: depth };
    shader.uniforms.uRoomTime = ROOMS.uRoomTime;
    shader.uniforms.uScenes = { value: plain ? null : SCENE_ART.get() };
    shader.uniforms.uFolk = { value: plain ? null : FOLK_ART.get() };
    shader.uniforms.uSceneRate = ROOMS.uSceneRate;
    shader.uniforms.uSceneForce = ROOMS.uSceneForce;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL(kind)}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT(kind)}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL(kind)}\n${plain ? '' : LIT_ROOM}`)
      .replace('#include <map_fragment>', WALL_MAP(kind))
      .replace('#include <color_fragment>', `#include <color_fragment>\n${kind.store ? SIGN_FRAG : ''}\n${plain ? '' : FRAG(kind)}`)
      // lit rooms replace the old flat lit-window glow on the glass
      .replace('#include <emissivemap_fragment>', `${WALL_EMISSIVE}\ntotalEmissiveRadiance = totalEmissiveRadiance * (1.0 - roomMask) + roomEmit;\nif (signHit > 0.5) totalEmissiveRadiance = emissive * signCol;`);
  };
  m.customProgramCacheKey = () => `${plain ? 'walls' : 'rooms'}|${kind.corner ? 'c' : ''}${kind.big ? 'b' : ''}${kind.store ? 's' : ''}`;
}
