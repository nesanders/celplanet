import * as THREE from 'three';
import { SCENE_ATLAS, SCENE_COUNT, sceneAnims, sceneAtlas } from './windowscenes';

// Interior mapping: the rooms behind the windows. Every 3 x 3.2 m bay of a facade texture is the
// front of an imaginary box-shaped room; the fragment shader casts the view ray into it and paints
// whichever surface it meets (back wall, side walls, floor, ceiling) in flat cel colours, with a
// piece of furniture standing in the room (ten kinds, some that glow: a telly, a lamp, a fish tank)
// and the ceiling light on or off. Rooms vary in depth and size (one to six bays wide, the odd two-storey loft,
// and big lobbies, school halls, restaurants and reading rooms on some buildings' lower floors),
// some lit rooms have someone walking about in them, and very rarely a window shows one of the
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

const VERT_DECL = 'varying vec3 vRWPos; varying vec3 vRWNrm;';
const VERT = `vRWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vRWNrm = normalize(mat3(modelMatrix) * objectNormal);`;

const FRAG_DECL = `
varying vec3 vRWPos; varying vec3 vRWNrm;
uniform sampler2D uGlass; uniform float uAtlasN; uniform float uRoomNight; uniform float uRoomsOn; uniform float uRoomDepth; uniform float uRoomTime;
uniform sampler2D uScenes; uniform vec4 uSceneAnim[${SCENE_COUNT}]; uniform float uSceneRate; uniform float uSceneForce;
vec3 roomEmit = vec3(0.0); float roomMask = 0.0;
float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 roomPal(float h) {
  // cel pastels for walls
  vec3 a = vec3(1.0, 0.76, 0.56), b = vec3(0.56, 0.76, 1.0), c = vec3(1.0, 0.6, 0.74), d = vec3(0.58, 0.9, 0.68), e = vec3(0.76, 0.64, 1.0), f = vec3(1.0, 0.92, 0.55);
  return h < 0.17 ? a : h < 0.33 ? b : h < 0.5 ? c : h < 0.67 ? d : h < 0.83 ? e : f;
}
float box2(vec2 p, vec2 lo, vec2 hi) { return step(lo.x, p.x) * step(p.x, hi.x) * step(lo.y, p.y) * step(p.y, hi.y); }
float disc(vec2 p, vec2 c, float r) { return step(length(p - c), r); }
// a wall's finish as a shade on its paint, at a point on it in metres
float wallFinish(float fin, vec2 q) {
  if (fin < 1.0 || fin > 4.5) return 1.0;
  if (fin < 2.0) return fract(q.x * 2.5) < 0.5 ? 1.0 : 0.9; // stripes
  if (fin < 3.0) return length(fract(q * vec2(4.0, 4.0) + vec2(step(0.5, fract(q.y * 2.0)) * 0.5, 0.0)) - 0.5) < 0.16 ? 0.85 : 1.0; // a pattern
  if (fin < 4.0) return q.y < 1.0 ? (fract(q.x * 3.0) < 0.05 || fract(q.y * 3.0) < 0.05 ? 0.8 : 1.08) : 1.0; // tiles to waist height
  return q.y < 0.95 ? (fract(q.x * 3.3) < 0.06 ? 0.62 : 0.72) : abs(q.y - 0.97) < 0.03 ? 0.6 : 1.0; // panelling and a rail
}
float capsule(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a, ba = b - a;
  return step(length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)), r);
}
// a piece of furniture on a flat card, in a 3 m wide bay with the floor at y = 0: rgb, coverage;
// glow says the hit is a light source (lamp shade, screen, fish tank) that shines on its own
vec4 furn(float kind, vec2 p, float h, float t, out float glow) {
  glow = 0.0;
  vec3 wood = vec3(0.45, 0.3, 0.25), dark = vec3(0.16, 0.14, 0.2), cloth = roomPal(fract(h * 7.0)) * vec3(0.55, 0.5, 0.85);
  if (kind < 1.0) { // desk and lamp
    if (disc(p, vec2(1.95, 1.22), 0.12) > 0.5) { glow = 1.0; return vec4(1.0, 0.85, 0.5, 1.0); }
    float a = max(box2(p, vec2(0.7, 0.72), vec2(2.3, 0.8)), max(box2(p, vec2(0.75, 0.0), vec2(0.82, 0.8)), box2(p, vec2(2.18, 0.0), vec2(2.25, 0.8))));
    return vec4(wood, max(a, box2(p, vec2(1.93, 0.8), vec2(1.97, 1.2))));
  }
  if (kind < 2.0) { // sofa
    float a = max(box2(p, vec2(0.4, 0.0), vec2(2.4, 0.5)), max(box2(p, vec2(0.5, 0.5), vec2(2.3, 0.9)), max(box2(p, vec2(0.35, 0.0), vec2(0.6, 0.72)), box2(p, vec2(2.2, 0.0), vec2(2.45, 0.72)))));
    return vec4(cloth * (p.y > 0.5 && p.x > 0.6 && p.x < 2.2 ? 0.85 : 1.0), a);
  }
  if (kind < 3.0) { // big plant
    if (box2(p, vec2(0.6, 0.0), vec2(1.0, 0.45)) > 0.5) return vec4(0.75, 0.4, 0.3, 1.0);
    return vec4(vec3(0.25, 0.6, 0.35) * (fract((p.x + p.y) * 4.0) < 0.5 ? 1.0 : 0.8), step(length((p - vec2(0.8, 0.95)) * vec2(1.0, 0.8)), 0.45));
  }
  if (kind < 4.0) { // bed
    if (box2(p, vec2(0.5, 0.55), vec2(0.85, 0.7)) > 0.5) return vec4(0.95, 0.95, 0.92, 1.0);
    if (box2(p, vec2(0.9, 0.4), vec2(2.55, 0.62)) > 0.5) return vec4(cloth * 1.3, 1.0);
    if (box2(p, vec2(0.35, 0.45), vec2(2.55, 0.55)) > 0.5) return vec4(0.95, 0.95, 0.92, 1.0);
    return vec4(wood, max(box2(p, vec2(0.3, 0.08), vec2(2.6, 0.45)), box2(p, vec2(0.3, 0.0), vec2(0.45, 1.0))));
  }
  if (kind < 5.0) { // wardrobe
    float a = box2(p, vec2(1.9, 0.0), vec2(2.75, 2.05));
    vec3 c = roomPal(fract(h * 3.0)) * 0.75;
    if (abs(p.x - 2.325) < 0.015 || (abs(p.x - 2.325) < 0.09 && abs(p.y - 1.1) < 0.12 && abs(p.x - 2.325) > 0.05)) c = dark;
    return vec4(c, a);
  }
  if (kind < 6.0) { // the telly, flickering
    if (box2(p, vec2(1.05, 0.6), vec2(1.95, 1.1)) > 0.5) {
      glow = 1.0;
      float f = 0.75 + 0.25 * sin(t * 9.0 + h * 40.0) * sin(t * 3.7);
      return vec4(mix(vec3(0.4, 0.75, 1.0), vec3(0.9, 0.6, 1.0), step(0.5, fract(t * 0.3 + h))) * f, 1.0);
    }
    return vec4(p.y > 0.5 ? dark : wood, max(box2(p, vec2(0.9, 0.0), vec2(2.1, 0.45)), box2(p, vec2(1.0, 0.55), vec2(2.0, 1.15))));
  }
  if (kind < 7.0) { // armchair and floor lamp
    if (p.y > 1.45 && p.y < 1.75 && abs(p.x - 2.2) < 0.25 - (p.y - 1.45) * 0.4) { glow = 1.0; return vec4(1.0, 0.82, 0.55, 1.0); }
    if (abs(p.x - 2.2) < 0.025 && p.y < 1.5) return vec4(dark, 1.0);
    float a = max(box2(p, vec2(0.5, 0.0), vec2(1.4, 0.5)), max(box2(p, vec2(0.6, 0.5), vec2(1.3, 1.05)), max(box2(p, vec2(0.45, 0.0), vec2(0.62, 0.68)), box2(p, vec2(1.28, 0.0), vec2(1.45, 0.68)))));
    return vec4(cloth, a);
  }
  if (kind < 8.0) { // dining table and chairs
    float tb = max(box2(p, vec2(0.75, 0.72), vec2(2.25, 0.79)), max(box2(p, vec2(0.85, 0.0), vec2(0.91, 0.72)), box2(p, vec2(2.09, 0.0), vec2(2.15, 0.72))));
    float ch = max(max(box2(p, vec2(0.4, 0.0), vec2(0.46, 0.98)), box2(p, vec2(0.4, 0.42), vec2(0.72, 0.48))), max(box2(p, vec2(2.54, 0.0), vec2(2.6, 0.98)), box2(p, vec2(2.28, 0.42), vec2(2.6, 0.48))));
    if (disc(p, vec2(1.5, 0.88), 0.09) > 0.5) return vec4(0.95, 0.45, 0.4, 1.0);
    return vec4(wood * (ch > 0.5 ? 0.8 : 1.0), max(tb, ch));
  }
  if (kind < 9.0) { // fish tank
    if (box2(p, vec2(0.95, 0.72), vec2(2.05, 1.22)) > 0.5) {
      glow = 1.0;
      float fx = 1.5 + sin(t * 0.7 + h * 20.0) * 0.4;
      if (length((p - vec2(fx, 0.95)) * vec2(1.0, 1.6)) < 0.07) return vec4(1.0, 0.55, 0.15, 1.0);
      return vec4(0.35, 0.8, 0.95, 1.0);
    }
    return vec4(p.y > 0.69 ? dark : wood, max(box2(p, vec2(0.9, 0.0), vec2(2.1, 0.7)), box2(p, vec2(0.92, 0.7), vec2(2.08, 1.25))));
  }
  if (kind < 10.0) { // upright piano
  if (box2(p, vec2(0.6, 0.72), vec2(1.9, 0.78)) > 0.5) return vec4(fract(p.x * 12.0) < 0.85 ? vec3(0.95) : dark, 1.0);
  return vec4(vec3(0.12, 0.08, 0.1), max(box2(p, vec2(0.5, 0.0), vec2(2.0, 1.3)), 0.0) * (1.0 - box2(p, vec2(0.6, 0.0), vec2(1.9, 0.6)) * step(0.1, p.y)));
  }
  vec3 grey = vec3(0.62, 0.64, 0.7), screen = mix(vec3(0.45, 0.8, 1.0), vec3(0.6, 1.0, 0.75), step(0.6, fract(h * 5.0)));
  // ---- the office
  if (kind < 11.0) { // desk, monitor, office chair
    if (box2(p, vec2(1.25, 0.86), vec2(2.05, 1.32)) > 0.5) { glow = 1.0; return vec4(screen * (0.85 + 0.15 * step(0.5, fract(p.y * 9.0 + t * 0.2))), 1.0); }
    float a = max(box2(p, vec2(0.6, 0.72), vec2(2.6, 0.78)), max(box2(p, vec2(0.65, 0.0), vec2(0.7, 0.72)), max(box2(p, vec2(2.5, 0.0), vec2(2.55, 0.72)), box2(p, vec2(1.6, 0.78), vec2(1.7, 0.86)))));
    float c = max(box2(p, vec2(0.2, 0.45), vec2(0.6, 0.52)), max(box2(p, vec2(0.18, 0.5), vec2(0.26, 1.05)), box2(p, vec2(0.37, 0.05), vec2(0.43, 0.45))));
    return vec4(c > 0.5 ? dark : mix(vec3(0.85, 0.85, 0.82), wood, step(0.5, fract(h * 3.0))), max(a, max(c, box2(p, vec2(1.2, 0.82), vec2(2.1, 1.36)))));
  }
  if (kind < 12.0) { // cubicle partition, a monitor's top over it
    if (box2(p, vec2(1.4, 1.28), vec2(2.1, 1.45)) > 0.5) { glow = 1.0; return vec4(screen, 1.0); }
    float a = box2(p, vec2(0.0, 0.0), vec2(3.0, 1.28));
    vec3 c = mix(vec3(0.48, 0.55, 0.72), vec3(0.62, 0.6, 0.55), step(0.5, fract(h * 7.0)));
    if (p.y > 1.2) c = grey;
    if (fract(p.x / 1.5) < 0.02) c *= 0.7;
    if (box2(p, vec2(0.4, 0.8), vec2(0.6, 1.05)) > 0.5) c = vec3(1.0, 0.9, 0.4); // a sticky note
    return vec4(c, max(a, box2(p, vec2(1.35, 1.24), vec2(2.15, 1.49))));
  }
  if (kind < 13.0) { // meeting table, chairs round it
    float tb = max(box2(p, vec2(0.3, 0.72), vec2(2.7, 0.8)), box2(p, vec2(1.4, 0.0), vec2(1.6, 0.72)));
    float ch = 0.0;
    for (int i = 0; i < 4; i++) { float x = 0.45 + float(i) * 0.7; ch = max(ch, max(box2(p, vec2(x - 0.18, 0.0), vec2(x + 0.18, 0.5)), box2(p, vec2(x - 0.18, 0.5), vec2(x + 0.18, 0.95)) * step(0.74, p.y) * step(p.y, 0.95))); }
    if (disc(p, vec2(1.1, 0.86), 0.06) > 0.5) return vec4(1.0, 1.0, 1.0, 1.0);
    return vec4(ch > 0.5 && tb < 0.5 ? dark : wood * 1.2, max(tb, ch));
  }
  if (kind < 14.0) { // filing cabinets and a printer
    float a = max(box2(p, vec2(0.3, 0.0), vec2(1.6, 1.3)), box2(p, vec2(1.9, 0.0), vec2(2.7, 0.9)));
    vec3 c = grey;
    if (p.x < 1.6 && (fract(p.y / 0.43) < 0.06 || (abs(fract(p.x / 0.65) - 0.5) < 0.12 && abs(fract(p.y / 0.43) - 0.7) < 0.05))) c = dark;
    if (p.x > 1.9 && p.y > 0.6) c = vec3(0.92, 0.92, 0.9);
    if (box2(p, vec2(2.0, 0.82), vec2(2.25, 0.86)) > 0.5) { glow = 1.0; c = vec3(0.4, 1.0, 0.5); }
    return vec4(c, a);
  }
  if (kind < 15.0) { // water cooler and a tall office plant
    if (box2(p, vec2(0.62, 0.95), vec2(0.98, 1.45)) > 0.5) return vec4(0.55, 0.8, 1.0, 1.0);
    if (box2(p, vec2(0.55, 0.0), vec2(1.05, 0.95)) > 0.5) return vec4(0.92, 0.92, 0.95, 1.0);
    if (box2(p, vec2(2.0, 0.0), vec2(2.4, 0.5)) > 0.5) return vec4(0.3, 0.3, 0.35, 1.0);
    float lf = step(length((p - vec2(2.2, 1.2)) * vec2(1.6, 0.8)), 0.55);
    return vec4(vec3(0.25, 0.6, 0.35) * (fract(p.x * 5.0 - p.y * 3.0) < 0.5 ? 1.0 : 0.78), lf);
  }
  // ---- more of home
  if (kind < 16.0) { // kitchen: counter, cupboards over it, a kettle
    vec3 c = roomPal(fract(h * 11.0)) * 0.85;
    if (box2(p, vec2(0.0, 0.86), vec2(3.0, 0.92)) > 0.5) return vec4(0.92, 0.9, 0.86, 1.0);
    if (disc(p, vec2(2.2, 1.02), 0.1) > 0.5) return vec4(0.85, 0.25, 0.25, 1.0);
    if (fract(p.x / 0.6) < 0.03) c *= 0.7;
    if (abs(fract(p.x / 0.6) - 0.85) < 0.03 && (abs(p.y - 0.7) < 0.1 || abs(p.y - 1.65) < 0.1)) c = dark;
    return vec4(c, max(box2(p, vec2(0.0, 0.0), vec2(3.0, 0.86)), box2(p, vec2(0.0, 1.45), vec2(3.0, 2.15))));
  }
  if (kind < 17.0) { // bunk beds
    float fr = max(max(box2(p, vec2(0.3, 0.0), vec2(0.38, 1.9)), box2(p, vec2(2.6, 0.0), vec2(2.68, 1.9))), max(box2(p, vec2(0.3, 0.3), vec2(2.68, 0.38)), box2(p, vec2(0.3, 1.3), vec2(2.68, 1.38))));
    if (fr > 0.5) return vec4(wood, 1.0);
    if (box2(p, vec2(0.38, 0.38), vec2(2.6, 0.58)) > 0.5) return vec4(cloth * 1.2, 1.0);
    if (box2(p, vec2(0.38, 1.38), vec2(2.6, 1.58)) > 0.5) return vec4(roomPal(fract(h * 17.0)) * 0.9, 1.0);
    return vec4(0.0);
  }
  if (kind < 18.0) { // gaming desk: a big screen, a glowing tower, the chair
    if (box2(p, vec2(1.1, 0.95), vec2(2.3, 1.55)) > 0.5) { glow = 1.0; return vec4(mix(vec3(1.0, 0.4, 0.8), vec3(0.4, 0.9, 1.0), step(0.5, fract(p.x * 2.0 + t * 0.5))), 1.0); }
    if (box2(p, vec2(2.45, 0.0), vec2(2.75, 0.6)) > 0.5) { glow = step(0.45, fract(p.y * 6.0)); return vec4(glow > 0.5 ? vec3(0.6, 1.0, 0.6) : dark, 1.0); }
    float a = max(box2(p, vec2(0.8, 0.72), vec2(2.4, 0.8)), max(box2(p, vec2(1.6, 0.8), vec2(1.8, 0.95)), box2(p, vec2(0.15, 0.0), vec2(0.65, 1.2)) * step(0.4, p.y)));
    return vec4(p.x < 0.7 ? vec3(0.85, 0.2, 0.3) : dark, max(a, box2(p, vec2(0.35, 0.0), vec2(0.45, 0.4))));
  }
  if (kind < 19.0) { // a bike against the wall
    float w = max(step(abs(length(p - vec2(0.75, 0.35)) - 0.32), 0.03), step(abs(length(p - vec2(2.15, 0.35)) - 0.32), 0.03));
    float fr = max(capsule(p, vec2(0.75, 0.35), vec2(1.35, 0.75), 0.03), max(capsule(p, vec2(1.35, 0.75), vec2(2.0, 0.75), 0.03), max(capsule(p, vec2(2.15, 0.35), vec2(2.0, 0.95), 0.03), capsule(p, vec2(0.75, 0.35), vec2(1.45, 0.35), 0.03))));
    fr = max(fr, max(capsule(p, vec2(1.45, 0.35), vec2(1.35, 0.85), 0.03), box2(p, vec2(1.22, 0.85), vec2(1.5, 0.9))));
    return vec4(w > 0.5 ? dark : roomPal(fract(h * 23.0)) * 0.9, max(w, fr));
  }
  // a clothes airer, the washing on it
  float rail = max(box2(p, vec2(0.4, 1.0), vec2(2.6, 1.04)), max(capsule(p, vec2(0.5, 0.0), vec2(1.0, 1.0), 0.02), capsule(p, vec2(2.5, 0.0), vec2(2.0, 1.0), 0.02)));
  if (rail > 0.5) return vec4(0.85, 0.85, 0.9, 1.0);
  float k = floor((p.x - 0.5) / 0.42);
  vec3 cc = roomPal(fract(h * 3.0 + k * 0.37));
  return vec4(cc, step(0.0, k) * step(k, 4.0) * box2(vec2(fract((p.x - 0.5) / 0.42), p.y), vec2(0.1, 1.04 - 0.45 - fract(k * 0.618) * 0.3), vec2(0.9, 1.04)));
}
// someone up and about in the room: a rounded cel figure in clothes. Returns which part was hit
// (0 nothing, 1 skin, 2 top, 3 trousers, 4 hair); w swings the arms and legs as they walk.
float figure(vec2 p, float w) {
  // hair over the top and back of the head, then the face
  if (length((p - vec2(0.0, 1.6)) * vec2(1.0, 1.15)) < 0.125 && p.y > 1.58) return 4.0;
  if (length((p - vec2(0.0, 1.55)) * vec2(1.0, 0.85)) < 0.112) return 1.0;
  if (box2(p, vec2(-0.045, 1.36), vec2(0.045, 1.46)) > 0.5) return 1.0;
  // hands, then sleeves
  vec2 hl = vec2(-0.25 - 0.03 * w, 0.88 + 0.02 * abs(w)), hr = vec2(0.25 - 0.03 * w, 0.88 + 0.02 * abs(w));
  hl.x += 0.08 * w; hr.x -= 0.08 * w;
  if (length(p - hl) < 0.055 || length(p - hr) < 0.055) return 1.0;
  if (capsule(p, vec2(-0.19, 1.3), hl + vec2(0.0, 0.05), 0.058) + capsule(p, vec2(0.19, 1.3), hr + vec2(0.0, 0.05), 0.058) > 0.5) return 2.0;
  // shoulders and a torso narrowing to the waist
  if (length((p - vec2(0.0, 1.3)) * vec2(1.0, 1.9)) < 0.21) return 2.0;
  float hw = mix(0.15, 0.2, clamp((p.y - 0.88) / 0.44, 0.0, 1.0));
  if (p.y > 0.86 && p.y < 1.34 && abs(p.x) < hw) return 2.0;
  // hips and legs, the feet a stride apart
  if (p.y > 0.7 && p.y < 0.9 && abs(p.x) < 0.155) return 3.0;
  if (capsule(p, vec2(-0.08, 0.78), vec2(-0.09 + 0.12 * w, 0.06), 0.072) + capsule(p, vec2(0.08, 0.78), vec2(0.09 - 0.12 * w, 0.06), 0.072) > 0.5) return 3.0;
  return 0.0;
}
// (a scene with no writing in it can be shown mirrored, so two windows with the same scene differ)
float sceneFlip = 0.0;
vec4 scn(float i, vec2 uv, float layer) {
  uv = clamp(uv, vec2(0.004), vec2(0.996));
  if (sceneFlip > 0.5 && uv.y > 0.06 && (uv.x > 0.06 || uv.y < 0.92)) uv.x = 1.0 - uv.x;
  vec2 c = vec2(mod(i, ${SCENE_ATLAS.cols}.0), floor(i / ${SCENE_ATLAS.cols}.0) + layer * ${SCENE_ATLAS.half}.0);
  return texture2D(uScenes, vec2((c.x + uv.x) / ${SCENE_ATLAS.cols}.0, 1.0 - (c.y + 1.0 - uv.y) / ${SCENE_ATLAS.rows}.0));
}
// ---- big rooms behind the lower floors of some buildings: a tower's lobby, a school's cafeteria,
// gym and classrooms, a restaurant, a library's reading room. Several bays (and sometimes two
// storeys) open into one room, with furniture on cards at a few depths and people about.
vec3 figCol(float part, float k, float k2) {
  vec3 skin = mix(vec3(0.96, 0.78, 0.62), vec3(0.45, 0.28, 0.18), k2);
  vec3 top = 0.5 + 0.45 * cos(6.2832 * (k + vec3(0.0, 0.33, 0.67)));
  vec3 legs = mix(vec3(0.16, 0.16, 0.3), vec3(0.42, 0.36, 0.3), step(0.6, k));
  vec3 hair = mix(vec3(0.1, 0.07, 0.06), vec3(0.6, 0.4, 0.2), step(0.75, k2));
  return part < 1.5 ? skin : part < 2.5 ? top : part < 3.5 ? legs : hair;
}
// someone standing at x0 (dy 0) or sitting (dy < 0: only what shows above y = cut); s scales them
// (children); back: seen from behind, all hair. The rgb and whether they were hit.
vec4 person(vec2 q, float x0, float dy, float s, float w, float k, float cut, float back) {
  if (q.y < cut) return vec4(0.0);
  vec2 l = (q - vec2(x0, dy)) / s;
  float part = figure(l, w);
  if (part < 0.5) return vec4(0.0);
  if (back > 0.5 && part < 1.5 && l.y > 1.42) part = 4.0;
  return vec4(figCol(part, fract(k * 57.0), fract(k * 113.0)) * (0.75 + 0.25 * clamp(l.y / 1.6, 0.0, 1.0)), 1.0);
}
// someone crossing a room W wide at their own pace, pausing at either end
vec4 walker(vec2 q, float W, float k, float tm) {
  float ph = tm * (0.12 + 0.1 * k) + k * 40.0;
  float w = sin(tm * 5.0 + k * 9.0) * clamp(abs(cos(ph)) * 2.0, 0.0, 1.0);
  return person(q, W * 0.5 + sin(ph) * (W * 0.5 - 0.5), 0.0, 1.0, w, k, -1.0, 0.0);
}
// a bookcase's face: boards 0.4 apart and the spines of the books on them
vec3 shelf(vec2 q) {
  float fy = fract(q.y / 0.4), hb = rh(vec2(floor(q.x / 0.075), floor(q.y / 0.4)));
  if (fy < 0.08) return vec3(0.5, 0.33, 0.22);
  if (fy > 0.3 + 0.62 * hb || fract(q.x / 0.075) < 0.08) return vec3(0.16, 0.11, 0.09);
  return roomPal(fract(hb * 7.3)) * mix(0.45, 0.8, fract(hb * 3.1));
}
// the room's surfaces (face 0 back wall, 1 side wall, 2 floor, 3 ceiling); mode 1 lobby,
// 2 cafeteria, 3 classroom, 4 gym, 5 restaurant, 6 reading room
vec3 bigSurf(float mode, vec3 hp, vec3 sz, float face, float h, out float glow) {
  glow = 0.0;
  vec3 paint = roomPal(h);
  float W = sz.x;
  if (face > 2.5) {
    vec2 c = hp.xz;
    if (mode < 1.5 || mode > 5.5) { // pendant lights in coffers
      vec2 g = fract(c / 3.0) - 0.5;
      if (length(g) < 0.2) return vec3(1.5, 1.4, 1.2);
      return vec3(0.9, 0.88, 0.85) * (abs(g.x) > 0.46 || abs(g.y) > 0.46 ? 0.8 : 1.0);
    }
    if (mode > 4.5) { // low and dark, warm bulbs hanging
      vec2 g = fract(c / vec2(2.0, 2.4)) - 0.5;
      if (length(g) < 0.09) return vec3(1.7, 1.25, 0.7);
      return vec3(0.32, 0.25, 0.22);
    }
    // school strip lights (the gym's between girders)
    if (abs(fract(c.x / 2.0) - 0.5) < 0.07 && fract(c.y / 1.6) < 0.8) return vec3(1.45, 1.45, 1.4);
    if (mode > 3.5 && fract(c.y / 3.0) < 0.06) return vec3(0.4, 0.42, 0.48);
    return vec3(0.86, 0.86, 0.84);
  }
  if (face > 1.5) {
    vec2 c = hp.xz;
    if (mode < 1.5) return mix(vec3(0.84, 0.82, 0.78), vec3(0.6, 0.58, 0.56), step(0.5, fract(floor(c.x / 1.2) * 0.5 + floor(c.y / 1.2) * 0.5)));
    if (mode < 2.5) return mix(vec3(0.92, 0.9, 0.84), paint * 0.75, step(0.5, fract(floor(c.x * 2.0) * 0.5 + floor(c.y * 2.0) * 0.5)));
    if (mode < 3.5) return mix(vec3(0.6, 0.45, 0.32), vec3(0.54, 0.4, 0.28), step(0.5, fract(c.x * 1.5)));
    if (mode < 4.5) { // boards and court lines
      float l = min(abs(c.x - W * 0.5), min(abs(length(c - vec2(W * 0.5, sz.z * 0.5)) - 1.8), min(abs(c.y - 0.6), min(abs(c.x - 0.6), abs(c.x - W + 0.6)))));
      return l < 0.05 ? vec3(0.96) : mix(vec3(0.85, 0.62, 0.38), vec3(0.8, 0.57, 0.34), step(0.5, fract(c.x * 4.0)));
    }
    if (mode < 5.5) return mix(vec3(0.42, 0.26, 0.18), vec3(0.36, 0.22, 0.15), step(0.5, fract(c.x * 2.5 + step(0.5, fract(c.y * 0.6)) * 0.5)));
    return mix(vec3(0.55, 0.18, 0.2), vec3(0.48, 0.15, 0.18), step(0.5, fract((c.x + c.y) * 2.0)));
  }
  vec2 q = face < 0.5 ? hp.xy : hp.zy;
  if (mode < 1.5) { // stone, wood on the sides, two lifts and the company's name
    if (face > 0.5) return vec3(0.55, 0.38, 0.28) * (fract(q.x / 0.6) < 0.04 ? 0.75 : 1.0);
    for (int i = 0; i < 2; i++) {
      float cx = W * (0.3 + 0.4 * float(i));
      if (abs(q.x - cx) < 0.62 && q.y < 2.4) return abs(q.x - cx) < 0.02 ? vec3(0.3) : vec3(0.7, 0.72, 0.78);
      if (abs(q.x - cx) < 0.3 && abs(q.y - 2.6) < 0.08) { glow = 1.0; return vec3(1.0, 0.7, 0.3); }
    }
    if (abs(q.x - W * 0.5) < 2.6 && abs(q.y - 4.5) < 0.4) return roomPal(fract(h * 5.0)) * (abs(q.y - 4.5) < 0.14 && fract(q.x * 1.3) < 0.6 ? 0.55 : 1.0);
    return vec3(0.88, 0.84, 0.76) * (fract(q.x / 1.5) < 0.015 || fract(q.y / 1.6) < 0.02 ? 0.82 : 1.0);
  }
  if (mode < 2.5) { // the serving counter under its sneeze guard, the menu board
    if (face < 0.5) {
      if (q.x > 1.0 && q.x < W - 1.0) {
        if (q.y < 0.92) return fract(q.x / 1.2) < 0.03 ? vec3(0.45, 0.47, 0.52) : vec3(0.68, 0.7, 0.75);
        if (q.y < 1.02) return roomPal(rh(vec2(floor(q.x / 0.5), 3.0))) * 0.9;
        if (q.y < 1.4 && fract(q.x / 1.2) > 0.04) return vec3(0.75, 0.88, 0.95);
      }
      if (abs(q.x - W * 0.5) < 2.4 && abs(q.y - 2.2) < 0.45) return fract(q.y * 6.0) < 0.12 && fract(q.x * 0.9 + q.y) < 0.7 ? vec3(0.95, 0.95, 0.85) : vec3(0.15, 0.25, 0.2);
    }
    return q.y < 1.3 ? vec3(0.92, 0.94, 0.86) * wallFinish(3.0, q) : paint * 0.95;
  }
  if (mode < 3.5) { // the board, a clock, the alphabet along the top
    if (face < 0.5) {
      if (q.x > 0.9 && q.x < W - 0.9 && q.y > 0.85 && q.y < 2.15) {
        if (q.y < 0.92 || q.y > 2.08 || q.x < 0.97 || q.x > W - 0.97) return vec3(0.55, 0.38, 0.25);
        vec2 r = q - vec2(1.3, 1.6);
        return (abs(r.y - 0.12 * sin(r.x * 7.0 + h * 9.0)) < 0.018 && r.x > 0.0 && r.x < 2.2) || (abs(q.y - 1.25) < 0.015 && q.x > 1.4 && q.x < 3.4) ? vec3(0.92) : vec3(0.14, 0.28, 0.22);
      }
      float cl = length(q - vec2(W - 0.55, 2.55));
      if (cl < 0.2) return cl < 0.17 ? vec3(0.97) : vec3(0.2);
      if (q.y > 2.3 && q.y < 2.62 && q.x < W - 1.0) return roomPal(fract(floor(q.x / 0.36) * 0.17));
    }
    return q.y < 1.0 ? paint * 0.7 : mix(paint, vec3(0.95), 0.45);
  }
  if (mode < 4.5) { // mats, a hoop, the wall bars
    if (face < 0.5) {
      vec2 b = abs(q - vec2(W * 0.5, 3.25));
      if (b.x < 0.24 && abs(q.y - 3.0) < 0.03) return vec3(0.95, 0.45, 0.15);
      if (b.x < 0.9 && abs(q.y - 3.5) < 0.6) return b.x < 0.3 && b.y < 0.22 && (b.x > 0.26 || b.y > 0.18) ? vec3(0.95, 0.45, 0.15) : vec3(0.97);
    }
    if (q.x < 2.6 && q.y < 2.8 && (fract(q.x / 0.65) < 0.08 || fract(q.y / 0.3) < 0.12)) return vec3(0.75, 0.55, 0.35);
    return q.y < 1.8 ? mix(vec3(0.25, 0.45, 0.8), vec3(0.2, 0.38, 0.7), step(0.5, fract(q.x))) : vec3(0.9, 0.9, 0.86);
  }
  if (mode < 5.5) { // deep paint over panelling, pictures, the bar and its bottles
    vec3 warm = mix(vec3(0.62, 0.2, 0.18), vec3(0.3, 0.42, 0.32), step(0.5, h)) * (0.8 + 0.3 * fract(h * 7.0));
    if (face < 0.5) {
      if (q.x > W - 5.0) {
        if (q.y < 1.1) return q.y > 1.04 ? vec3(0.25, 0.15, 0.1) : vec3(0.4, 0.24, 0.15) * (fract(q.x / 0.8) < 0.04 ? 0.7 : 1.0);
        if (q.y > 1.3 && q.y < 2.3) {
          float fy = fract((q.y - 1.3) / 0.5), hb = rh(vec2(floor(q.x / 0.16), floor((q.y - 1.3) / 0.5)));
          if (fy < 0.08) return vec3(0.3, 0.2, 0.15);
          if (fy < 0.5 + 0.35 * hb && abs(fract(q.x / 0.16) - 0.5) < 0.3) { glow = 0.4; return mix(vec3(0.3, 0.7, 0.35), vec3(0.9, 0.6, 0.2), hb); }
          return vec3(0.54, 0.45, 0.27);
        }
      } else {
        vec2 fr = vec2(abs(fract(q.x / 2.0) - 0.5) * 2.0, abs(q.y - 1.75));
        if (fr.x < 0.44 && fr.y < 0.35) return fr.x > 0.38 || fr.y > 0.3 ? vec3(0.8, 0.65, 0.3) : roomPal(fract(floor(q.x / 2.0) * 0.37 + h));
      }
    }
    return warm * wallFinish(4.0, q);
  }
  // shelves floor to ceiling, a gallery rail halfway up
  if (abs(q.y - 3.2) < 0.08) return vec3(0.35, 0.24, 0.18);
  return shelf(q);
}
// the furniture and people on card number layer (0 nearest), at a point q on it in metres
vec4 bigCard(float mode, float layer, vec2 q, float W, float h, float tm, out float glow) {
  glow = 0.0;
  vec4 o = vec4(0.0);
  float k = rh(vec2(layer * 3.1, h * 17.0));
  if (mode < 1.5) {
    if (layer < 0.5) { // planters by the doors, someone coming in
      for (int i = 0; i < 2; i++) {
        float px = i == 0 ? 0.9 : W - 0.9;
        if (box2(q, vec2(px - 0.4, 0.0), vec2(px + 0.4, 0.75)) > 0.5) return vec4(0.3, 0.3, 0.34, 1.0);
        if (length((q - vec2(px, 1.6)) * vec2(1.0, 0.6)) < 0.62) return vec4(vec3(0.25, 0.6, 0.35) * (fract((q.x + q.y) * 3.0) < 0.5 ? 1.0 : 0.8), 1.0);
      }
      return h > 0.3 ? walker(q, W, k, tm) : o;
    }
    if (layer < 1.5) { // the reception desk, someone behind it, a bench
      float c = W * (0.5 + (fract(h * 3.0) - 0.5) * 0.3);
      if (box2(q, vec2(c - 2.2, 0.0), vec2(c + 2.2, 1.1)) > 0.5) return vec4(q.y > 1.03 ? vec3(0.95) : abs(q.y - 0.6) < 0.06 ? roomPal(fract(h * 5.0)) : vec3(0.42, 0.3, 0.24), 1.0);
      o = person(q, c + 0.7, 0.0, 1.0, 0.0, k, 1.1, 0.0);
      if (o.a > 0.5) return o;
      if (box2(q, vec2(c - 6.0, 0.0), vec2(c - 3.6, 0.45)) + box2(q, vec2(c - 6.0, 0.45), vec2(c - 5.85, 0.85)) > 0.5) return vec4(roomPal(fract(h * 11.0)) * 0.6, 1.0);
      return o;
    }
    o = walker(q, W, fract(k * 7.0), tm * 0.8);
    if (o.a > 0.5) return o;
    o = person(q, W * 0.78, 0.0, 1.0, 0.0, fract(k * 13.0), -1.0, 0.0);
    if (o.a > 0.5) return o;
    return person(q, W * 0.78 + 0.55, 0.0, 0.97, 0.0, fract(k * 29.0), -1.0, 0.0);
  }
  if (mode < 2.5) { // long tables and benches, children at lunch, someone with a tray
    if (layer > 1.5) return walker(q, W, k, tm);
    float x = q.x + layer * 1.3, s = mod(x, 4.0), n = floor(x / 0.75);
    float xc = (n + 0.5) * 0.75, sc = mod(xc, 4.0);
    if (s < 0.3 || s > 3.5) return o;
    if (q.y > 0.7 && q.y < 0.76) return vec4(roomPal(fract(h * 3.0 + 0.4)) * 0.85, 1.0);
    if (q.y > 0.76 && q.y < 0.8 && abs(x - xc) < 0.22 && sc > 0.5 && sc < 3.3 && rh(vec2(n, layer + 9.0) + h) < 0.6) return vec4(roomPal(rh(vec2(n, layer))), 1.0);
    if (q.y > 0.4 && q.y < 0.45) return vec4(0.6, 0.62, 0.66, 1.0);
    if (q.y < 0.7 && (abs(s - 0.5) < 0.03 || abs(s - 3.3) < 0.03)) return vec4(0.4, 0.42, 0.46, 1.0);
    if (sc > 0.5 && sc < 3.3 && rh(vec2(n, layer) + h) < 0.6) return person(q, xc - layer * 1.3, -0.2, 0.78, 0.0, rh(vec2(n, layer) * 1.7 + h), 0.76, 0.0);
    return o;
  }
  if (mode < 3.5) { // rows of desks facing the board, the teacher in front of it
    if (layer > 1.5) return person(q, W * 0.5 + sin(tm * 0.15 + h * 20.0) * 1.6, 0.0, 1.0, 0.0, k, -1.0, 0.0);
    float x = q.x + layer * 0.5, n = floor(x / 1.5), s = x - n * 1.5;
    if (s < 0.25 || s > 1.25) return o;
    if (rh(vec2(n, layer) + h) < 0.75) { o = person(q, n * 1.5 + 0.75 - layer * 0.5, -0.25, 0.8, 0.0, rh(vec2(n, layer * 3.0) + h * 1.3), 0.46, 1.0); if (o.a > 0.5) return o; }
    if (q.y > 0.68 && q.y < 0.73) return vec4(0.75, 0.6, 0.42, 1.0);
    if (q.y < 0.68 && (abs(s - 0.32) < 0.025 || abs(s - 1.18) < 0.025)) return vec4(0.45, 0.47, 0.5, 1.0);
    return o;
  }
  if (mode < 4.5) { // someone dribbling, someone running laps
    if (layer < 0.5) return o;
    if (layer < 1.5) {
      float px = W * 0.5 + sin(tm * 0.35 + h * 9.0) * W * 0.35;
      if (length(q - vec2(px + 0.32, 0.15 + abs(sin(tm * 3.5)) * 0.75)) < 0.12) return vec4(0.95, 0.5, 0.15, 1.0);
      return person(q, px, 0.0, 1.0, sin(tm * 7.0), k, -1.0, 0.0);
    }
    return walker(q, W, fract(k * 3.0), tm * 2.0);
  }
  if (mode < 5.5) { // dressed tables with candles, diners either side, the waiter
    if (layer > 1.5) return walker(q, W - 5.5, k, tm * 0.7);
    float x = q.x + layer * 1.2, n = floor(x / 2.4), s = x - n * 2.4 - 1.2, sd = s < 0.0 ? -1.0 : 1.0;
    if (q.y > 0.4 && q.y < 0.78 && abs(s) < 0.5 - max(0.0, 0.76 - q.y) * 0.3) return vec4(0.96, 0.95, 0.92, 1.0);
    if (abs(s) < 0.04 && q.y > 0.78 && q.y < 0.9) { glow = 1.0; return vec4(1.0, 0.8 + 0.1 * sin(tm * 13.0 + n), 0.45, 1.0); }
    if (abs(s) < 0.05 && q.y < 0.4) return vec4(0.16, 0.14, 0.2, 1.0);
    if (rh(vec2(n, layer + sd) + h) < 0.7) { o = person(q, q.x - s + sd * 0.72, -0.38, 1.0, 0.0, rh(vec2(n * 1.3, sd) + h), 0.0, 0.0); if (o.a > 0.5) return o; }
    float cs = abs(s) - 0.72;
    if ((abs(cs) < 0.2 && q.y > 0.42 && q.y < 0.47) || (abs(cs - 0.18) < 0.025 && q.y < 0.95) || (abs(cs + 0.18) < 0.025 && q.y < 0.45)) return vec4(0.35, 0.22, 0.15, 1.0);
    return o;
  }
  if (layer < 0.5) { // reading tables under green lamps, readers
    float n = floor(q.x / 3.0), s = q.x - n * 3.0 - 1.5, sd = s < 0.0 ? -1.0 : 1.0;
    if (abs(s) < 1.2 && q.y > 0.72 && q.y < 0.78) return vec4(0.45, 0.3, 0.2, 1.0);
    if (abs(abs(s) - 1.1) < 0.03 && q.y < 0.72) return vec4(0.35, 0.22, 0.15, 1.0);
    if (q.y > 0.95 && q.y < 1.05 && abs(s) < 0.15 - (q.y - 0.95) * 0.6) { glow = 1.0; return vec4(0.3, 0.85, 0.45, 1.0); }
    if (abs(s) < 0.015 && q.y > 0.78 && q.y < 0.97) return vec4(0.8, 0.7, 0.3, 1.0);
    if (rh(vec2(n, sd) + h) < 0.6) return person(q, q.x - s + sd * 0.65, -0.35, 1.0, 0.0, rh(vec2(n, sd * 3.0) + h), 0.78, 0.0);
    return o;
  }
  if (layer < 1.5) { // free-standing bookcases
    float n = floor(q.x / 4.0), s = q.x - n * 4.0;
    if (rh(vec2(n, 5.0) + h) < 0.6 && s > 0.8 && s < 3.2 && q.y < 2.2) return vec4(q.y > 2.12 || s < 0.86 || s > 3.14 ? vec3(0.45, 0.3, 0.2) : shelf(q), 1.0);
    return o;
  }
  return walker(q, W, k, tm * 0.6);
}
`;

const FRAG = `
#ifdef USE_MAP
if (uRoomsOn > 0.5) {
  // red: glass; green: a curtain or blind over it, which a big room takes down (see undress())
  vec2 gmm = atlasSeam ? textureGrad(uGlass, tuv, tgx, tgy).rg : texture2D(uGlass, tuv).rg;
  vec3 V = vRWPos - cameraPosition;
  float dist = length(V), far = 1.0 - smoothstep(180.0, 260.0, dist);
  roomMask = smoothstep(0.45, 0.55, roomCls > 0.5 ? max(gmm.r, gmm.g) : gmm.r) * far;
  if (roomMask > 0.0) {
    V /= dist;
    // the wall's own frame: T along increasing u (from screen derivatives, so mirrored walls work), up, into the room
    vec3 dp1 = dFdx(vRWPos), dp2 = dFdy(vRWPos);
    vec2 du1 = dFdx(wUv), du2 = dFdy(wUv);
    float det = du1.x * du2.y - du2.x * du1.y;
    vec3 N = normalize(vec3(vRWNrm.x, 0.0, vRWNrm.z));
    // the along-wall direction comes from the geometry; the derivatives only say which way u runs
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    T *= dot((dp1 * du2.y - dp2 * du1.y) * det, T) < 0.0 ? -1.0 : 1.0;
    vec3 d = vec3(dot(V, T), V.y, -dot(V, N));
    d.z = max(d.z, 1e-3);
    vec2 cell = wUv * 4.0, id = floor(cell), f = fract(cell);
    // the building's tint and the wall's heading seed the dice, so neighbouring towers differ
    // (rounded: the interpolated colour wobbles in the last bits, and the hash would amplify that)
    vec3 bc = floor(vColor * 255.0 + 0.5) / 255.0;
    vec2 seed = bc.rg * 91.0 + bc.b * 37.0 + floor(N.xz * 8.0 + 0.5) * 13.0;
    // the building's big rooms, if it has any (see bigSurf): how many bays wide and storeys high
    // (each wall picks its own sizes: a lobby four or six bays wide and two or three storeys high,
    // a restaurant two to four bays, a reading room six bays and two or three storeys)
    float mode = 0.0; vec2 gsz = vec2(1.0);
    float sa = rh(seed * 0.71 + 1.7), sb = rh(seed * 0.53 + 2.9);
    if (roomCls > 0.5 && roomCls < 1.5) { gsz = vec2(sa < 0.5 ? 4.0 : 6.0, sb < 0.35 ? 3.0 : 2.0); mode = id.y < gsz.y ? 1.0 : 0.0; }
    else if (roomCls < 2.5 && roomCls > 0.5) {
      float cw = sa < 0.5 ? 4.0 : 6.0;
      bool gym = rh(vec2(floor(id.x / cw), 3.0) + seed) < 0.3;
      if (gym && id.y < 2.0) { mode = 4.0; gsz = vec2(cw, 2.0); }
      else if (!gym && id.y < 1.0) { mode = 2.0; gsz = vec2(cw, 1.0); }
      else { mode = 3.0; gsz = vec2(sb < 0.5 ? 2.0 : 3.0, 1.0); }
    }
    else if (roomCls < 3.5 && roomCls > 0.5) { gsz = vec2(2.0 + floor(sa * 2.99), 1.0); mode = id.y < 2.0 ? 5.0 : 0.0; }
    else if (roomCls > 0.5) { gsz = vec2(6.0, sb < 0.4 ? 3.0 : 2.0); mode = id.y < gsz.y ? 6.0 : 0.0; }
    if (mode < 0.5) gsz = vec2(1.0);
    vec3 sz, col; float t, glow = 0.0; bool lit, isScene = false;
    // only the big rooms take the curtains down: an ordinary room keeps its own
    bool undressed = gmm.r < 0.5 && gmm.g > 0.5;
    if (mode < 0.5) roomMask = smoothstep(0.45, 0.55, gmm.r) * far;
    if (mode > 0.0) {
      vec2 rid = floor(id / gsz) * gsz;
      float h1 = rh(rid + seed), h3 = rh(rid * 1.7 + 3.1 + seed * 0.3), h5 = rh(rid * 0.37 + 5.7 + seed * 1.9);
      sz = vec3(gsz * vec2(3.0, 3.2), mode > 2.5 && mode < 3.5 ? 5.5 + gsz.x * 0.7 : mode > 3.5 && mode < 4.5 ? 12.0 : mode > 4.5 && mode < 5.5 ? 5.0 + gsz.x * 1.2 : 6.0 + gsz.x * 0.9);
      vec3 p = vec3((id - rid + f) * vec2(3.0, 3.2), 0.0);
      float tx = d.x > 0.0 ? (sz.x - p.x) / max(d.x, 1e-4) : -p.x / min(d.x, -1e-4);
      float ty = d.y > 0.0 ? (sz.y - p.y) / max(d.y, 1e-4) : -p.y / min(d.y, -1e-4);
      float tz = sz.z / d.z;
      t = min(tx, min(ty, tz));
      float face = t == tz ? 0.0 : t == tx ? 1.0 : d.y < 0.0 ? 2.0 : 3.0;
      col = bigSurf(mode, p + d * t, sz, face, h1, glow) * (face == 1.0 ? 0.8 : 1.0);
      for (int i = 0; i < 3; i++) {
        float tc = sz.z * (0.3 + 0.25 * float(i)) / d.z;
        if (tc >= t) break;
        float fg;
        vec4 c = bigCard(mode, float(i), (p + d * tc).xy, sz.x, h5, uRoomTime, fg);
        if (c.a > 0.5) { col = c.rgb; t = tc; glow = fg; break; }
      }
      // the windows dressed alike all along the room, as suits it: cafe curtains across the
      // lower half of a restaurant's, a classroom's roller blinds all pulled to one height (a
      // lobby, a hall or a reading room keeps clear glass)
      if (mode > 4.5 && mode < 5.5 && p.y < 1.35) {
        vec3 cc = h1 < 0.5 ? vec3(0.96, 0.94, 0.88) : mix(vec3(0.85, 0.25, 0.22), vec3(0.97), step(0.5, fract(floor(p.x * 8.0) * 0.5 + floor(p.y * 8.0) * 0.5)));
        col = p.y > 1.3 ? vec3(0.55, 0.4, 0.2) : cc * (fract(p.x * 6.0) < 0.5 ? 1.0 : 0.9); t = 0.0; glow = 0.0;
      } else if (mode > 2.5 && mode < 3.5 && p.y > 2.15 + 0.35 * h1) {
        col = vec3(0.93, 0.9, 0.8) * (fract(p.y * 9.0) < 0.15 ? 0.85 : 1.0); t = 0.0; glow = 0.0;
      }
      // lobbies and restaurants stay lit into the night; schools and libraries mostly close
      lit = mode < 1.5 || (mode > 4.5 && mode < 5.5) || h3 < mix(0.85, 0.25, uRoomNight);
      if (!lit) glow = 0.0;
    } else {
    // offices in most towers and the odd block of flats; homes everywhere else
    bool officeB = rh(seed * 0.173 + 9.1) < (uRoomDepth > 4.5 ? 0.75 : 0.1);
    // rooms come in many sizes: in each block of six bays a floor splits into rooms one, two or
    // three bays wide (offices also open-plan floors all six wide), and now and then a home is a
    // loft two storeys high, a gallery across the back and stairs up the side
    float bx = floor(id.x / 6.0);
    bool duplex = !officeB && rh(vec2(bx, floor(id.y * 0.5)) + seed * 2.1) < 0.1;
    float ry = duplex ? floor(id.y * 0.5) * 2.0 : id.y;
    float sp = rh(vec2(bx, ry) + seed * 1.3);
    float span = officeB ? (sp < 0.3 ? 1.0 : sp < 0.55 ? 2.0 : sp < 0.8 ? 3.0 : 6.0) : (sp < 0.6 ? 1.0 : sp < 0.85 ? 2.0 : 3.0);
    vec2 rid = vec2(floor(id.x / span) * span, ry);
    bool wide = span > 1.5 || duplex;
    float h1 = rh(rid + seed), h2 = rh(rid.yx + 7.3 + seed * 0.7), h3 = rh(rid * 1.7 + 3.1 + seed * 0.3);
    float h4 = rh(rid * 2.3 + 11.0 + seed), h5 = rh(rid * 0.37 + 5.7 + seed * 1.9);
    // a slice of life (rare): one of the painted scenes instead of an ordinary room
    float scene = -1.0;
    // (two dice, each against the square root: a single sin-hash is only good to about 1/256 in
    // float, so one roll against 1/1500 came up either never or far too often depending on the GPU)
    float sr = sqrt(uSceneRate);
    if (!wide && rh(rid * 0.71 + 19.0 + seed * 2.9) < sr && rh(rid.yx * 1.93 + 41.0 + seed * 0.37) < sr)
      scene = uSceneForce >= 0.0 ? uSceneForce : floor(rh(rid * 1.37 + 3.3 + seed * 0.5) * ${SCENE_COUNT}.0 * 0.9999);
    isScene = scene >= 0.0;
    sceneFlip = isScene && uSceneAnim[int(scene)].w >= 5.0 && h5 < 0.5 ? 1.0 : 0.0;
    sz = vec3(span * 3.0, duplex ? 6.4 : 3.2, isScene ? 3.2 : uRoomDepth * mix(0.7, 1.4, h4) * (span > 2.5 ? 1.4 : 1.0));
    // (a scene's floor sits higher than a room's, so from the street you see the people, not the ceiling)
    vec3 p = vec3((id.x - rid.x + f.x) * 3.0, (id.y - ry + f.y) * 3.2 - (isScene ? 0.75 : 0.0), 0.0);
    // where in a wide room its one piece of furniture and its picture are
    float off0 = floor(h4 * span * 0.999) * 3.0;
    float tx = d.x > 0.0 ? (sz.x - p.x) / max(d.x, 1e-4) : -p.x / min(d.x, -1e-4);
    float ty = d.y > 0.0 ? (sz.y - p.y) / max(d.y, 1e-4) : -p.y / min(d.y, -1e-4);
    float tz = sz.z / d.z;
    t = min(tx, min(ty, tz));
    vec3 hp = p + d * t;
    bool office = !isScene && officeB;
    vec3 wall = isScene ? scn(scene, vec2(0.01, 0.99), 0.0).rgb : office ? mix(vec3(0.9, 0.9, 0.93), roomPal(h1), 0.22) : roomPal(h1);
    // the wall's finish: plain paint, stripes, a pattern, tiles, brick or panelling below a rail
    float fin = floor(fract(h1 * 13.7) * 6.0);
    if (t == tz) {
      if (isScene) col = scn(scene, hp.xy / sz.xy, 0.0).rgb;
      else {
        col = wall * 0.92 * wallFinish(office ? 0.0 : fin, hp.xy);
        // something on the back wall: a picture, a poster, a doorway
        vec2 q = hp.xy - vec2(off0, 0.0);
        if (office && h2 < 0.6 && abs(q.x - 1.5) < 0.9 && abs(q.y - 1.5) < 0.45) col = abs(q.y - 1.5 - 0.15 * sin(q.x * 9.0 + h4 * 20.0)) < 0.03 ? vec3(0.3, 0.4, 0.9) : vec3(0.97);
        else if (h2 < 0.45 && abs(q.x - 1.5 + (h3 - 0.5)) < 0.45 && abs(q.y - 1.75) < 0.32) col = h3 < 0.5 ? vec3(0.25, 0.55, 0.95) : vec3(1.0, 0.45, 0.55);
        else if (h2 > 0.8 && abs(q.x - 2.2) < 0.45 && q.y < 2.1) col = wall * 0.55;
        // a loft's gallery: its floor edge and railing across the back
        if (duplex && hp.y > 3.1 && hp.y < 4.25 && hp.x < sz.x * 0.7) col = hp.y < 3.3 ? vec3(0.4, 0.34, 0.32) : (fract(hp.x * 5.0) < 0.12 || hp.y > 4.18 ? vec3(0.2, 0.2, 0.24) : col);
      }
    } else if (t == tx) {
      col = wall * 0.72 * wallFinish(office ? 0.0 : fin, hp.zy);
      // a bookshelf on one side
      if (duplex && hp.z < 4.0 && abs(hp.y - (hp.z - 0.5) * 0.91) < 0.2) col = vec3(0.55, 0.38, 0.27) * (fract(hp.z * 3.6) < 0.5 ? 1.0 : 0.8); // the stairs up
      else if (!isScene && h2 > 0.55 && hp.y > 0.2 && hp.y < 2.2 && hp.z > 0.6 && hp.z < sz.z - 0.4) col = mix(vec3(0.55, 0.36, 0.25), vec3(0.95, 0.6, 0.3), step(0.5, fract(hp.y * 2.6))) * 0.8;
    } else if (d.y < 0.0) {
      if (isScene) col = scn(scene, vec2(0.5, 0.01), 0.0).rgb;
      else {
        // floor: boards or carpet
        col = office ? mix(vec3(0.42, 0.44, 0.5), vec3(0.48, 0.5, 0.56), step(0.5, fract(floor(hp.x * 2.0) * 0.5 + floor(hp.z * 2.0) * 0.5)))
          : fin > 4.5 ? mix(vec3(0.92, 0.9, 0.86), vec3(0.3, 0.3, 0.36), step(0.5, fract(floor(hp.x * 3.0) * 0.5 + floor(hp.z * 3.0) * 0.5)))
          : h3 < 0.5 ? mix(vec3(0.62, 0.42, 0.3), vec3(0.55, 0.36, 0.26), step(0.5, fract(hp.x * 3.0))) : vec3(0.45, 0.48, 0.62);
        if (!office && length((hp.xz - vec2(sz.x * 0.5, sz.z * 0.55)) * vec2(3.0 / sz.x, 1.4)) < 0.9) col = vec3(0.85, 0.35, 0.4);
      }
    } else {
      col = vec3(0.8, 0.79, 0.86);
      // the ceiling light
      if (office) { if (abs(fract(hp.x / 1.5) - 0.5) < 0.2 && abs(fract(hp.z / 1.2) - 0.5) < 0.25) col = h3 < 0.55 ? vec3(1.4, 1.4, 1.35) : vec3(0.72, 0.72, 0.78); else if (fract(hp.x / 0.6) < 0.03 || fract(hp.z / 0.6) < 0.03) col *= 0.88; }
      else if (abs(fract(hp.x / 3.0) - 0.5) * 3.0 < 0.5 && abs(hp.z - sz.z * 0.5) < 0.18) col = (h3 < 0.55 || isScene) ? vec3(1.4, 1.35, 1.2) : vec3(0.7, 0.7, 0.75);
    }
    lit = h3 < 0.55 || isScene;
    if (isScene) {
      // the scene's cut-out layer stands partway in, moving a little
      vec4 an = uSceneAnim[int(scene)];
      float ph = uRoomTime * an.z + h4 * 6.28;
      float tc = (sz.z * 0.3) / d.z;
      if (tc < t) {
        vec2 cp = (p + d * tc).xy - vec2(sin(ph) * an.x, abs(sin(ph)) * an.y);
        vec4 fr = scn(scene, cp / sz.xy, 1.0);
        if (fr.a > 0.5 && cp.x > 0.0 && cp.x < sz.x && cp.y > 0.0) { col = fr.rgb; t = tc; }
      }
      // lamps, screens and flames in the scene flicker
      glow = mod(an.w, 10.0) * (0.5 + 0.5 * sin(uRoomTime * 11.0 + h5 * 30.0) * sin(uRoomTime * 4.3));
    } else {
      // furniture: a flat card standing halfway in (in a wide room, in one part of it)
      float tc = (sz.z * 0.55) / d.z;
      vec2 fq = (p + d * tc).xy;
      // (an open-plan office has a piece in every bay: desks in rows)
      float bay = floor(fq.x / 3.0), kh = office && span > 1.5 ? rh(vec2(bay, rid.y) + seed * 0.9) : h2;
      float kind = office ? 10.0 + floor(kh * 5.0) : floor(h2 * 15.0);
      if (!office && kind >= 10.0) kind += 5.0;
      float off = (office && span > 1.5 ? bay * 3.0 : off0) + (h5 - 0.5) * 0.5;
      if (tc < t) {
        float fg;
        vec4 fu = furn(kind, fq - vec2(off, 0.0), h3, uRoomTime, fg);
        if (fu.a > 0.5) { col = fu.rgb; t = tc; glow = fg; }
      }
      // in some lit rooms someone is up and about
      if (lit && h5 > 0.86) {
        float tf = sz.z * mix(0.3, 0.8, fract(h5 * 31.0)) / d.z;
        if (tf < t) {
          vec2 fp = (p + d * tf).xy;
          float ph = uRoomTime * 0.25 + h4 * 40.0;
          float px = sz.x * 0.5 + sin(ph) * (sz.x * 0.5 - 0.4);
          // a stride while they cross the room, standing still at either end
          float walk = sin(uRoomTime * 5.0 + h4 * 9.0) * clamp(abs(cos(ph)) * 2.0, 0.0, 1.0);
          float part = figure(fp - vec2(px, 0.0), walk);
          if (part > 0.5) {
            float k = fract(h5 * 57.0), k2 = fract(h5 * 113.0);
            vec3 skin = mix(vec3(0.96, 0.78, 0.62), vec3(0.45, 0.28, 0.18), k2);
            vec3 top = 0.5 + 0.45 * cos(6.2832 * (k + vec3(0.0, 0.33, 0.67)));
            vec3 legs = mix(vec3(0.16, 0.16, 0.3), vec3(0.42, 0.36, 0.3), step(0.6, k));
            vec3 hair = mix(vec3(0.1, 0.07, 0.06), vec3(0.6, 0.4, 0.2), step(0.75, k2));
            col = part < 1.5 ? skin : part < 2.5 ? top : part < 3.5 ? legs : hair;
            // the room light falls from the ceiling: a little shading toward the feet
            col *= 0.75 + 0.25 * clamp(fp.y / 1.6, 0.0, 1.0);
            t = tf; glow = 0.0;
          }
        }
      }
    }
    }
    vec3 raw = col;
    // rooms go dim toward the back; unlit rooms are darker still
    col *= (lit ? 1.0 : 0.5) * mix(1.0, 0.6, clamp(t / (sz.z * 1.6), 0.0, 1.0));
    // seen through tinted glass
    col *= vec3(0.86, 0.92, 1.0);
    // at night the lit rooms glow, the rest go nearly black (but a telly or a lamp still shines)
    col *= mix(1.0, lit ? 1.0 : 0.18, uRoomNight);
    if (!isScene && glow > 0.0) col = raw * vec3(0.9, 0.95, 1.0);
    roomEmit = col * ((lit ? 0.9 : 0.0) + (isScene ? glow * 0.6 : glow * 1.2)) * uRoomNight * roomMask;
    // the glass: its painted reflection streak on top, stronger at grazing angles
    // (where a curtain came down, the painted curtain isn't the reflection: plain glass instead)
    vec3 refl = undressed && mode > 0.5 ? vec3(0.5, 0.58, 0.82) : diffuseColor.rgb;
    float fres = pow(1.0 - abs(dot(V, N)), 3.0);
    float streak = smoothstep(0.82, 0.95, dot(refl, vec3(0.333)));
    vec3 glassC = mix(col, refl, clamp(0.12 + 0.55 * fres + streak * 0.35 * (1.0 - uRoomNight), 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, glassC, roomMask);
  }
}
#endif
`;

// The facade map is an atlas of n x n designs; a wall says which by adding k * 256 to its v. The
// tile is unwrapped here and sampled with the wall's own gradients (so the fract() seam between
// repeats doesn't drop to the smallest mip).
const ATLAS_MAP = `
vec2 wUv = vec2(0.0), tuv = vec2(0.0), tgx = vec2(0.0), tgy = vec2(0.0); bool atlasSeam = false; float roomCls = 0.0;
#ifdef USE_MAP
{
  float tileK = floor((vMapUv.y + 64.0) / 256.0);
  // (the building's interior class rides on u as a whole multiple of 1024: see buildings.ts)
  roomCls = floor(vMapUv.x / 1024.0 + 0.5);
  wUv = vec2(vMapUv.x - roomCls * 1024.0, vMapUv.y - tileK * 256.0);
  tuv = (fract(wUv) + vec2(mod(tileK, uAtlasN), floor(tileK / uAtlasN))) / uAtlasN;
  tgx = dFdx(wUv) / uAtlasN; tgy = dFdy(wUv) / uAtlasN;
  // (only where a repeat's seam runs through the pixel quad do the wall's own gradients matter;
  // elsewhere the plain lookup is the same and, on some GPUs, much cheaper)
  atlasSeam = max(fwidth(tuv).x, fwidth(tuv).y) > 0.25 / uAtlasN;
  vec4 texel = texture2D(map, tuv);
  if (atlasSeam) texel = textureGrad(map, tuv, tgx, tgy);
  diffuseColor *= texel;
}
#endif
`;
const ATLAS_EMISSIVE = `
#ifdef USE_EMISSIVEMAP
vec4 emTexel = texture2D(emissiveMap, tuv);
if (atlasSeam) emTexel = textureGrad(emissiveMap, tuv, tgx, tgy);
totalEmissiveRadiance *= emTexel.rgb;
#endif
`;

/** add the rooms to a facade material whose texture carries a glass mask */
export function addRooms(m: THREE.MeshToonMaterial, glass: THREE.Texture, depth = 3.6, atlasN = 1) {
  // (only the shader sees the glass mask: listed here so disposing the material frees it too)
  ((m.userData.textures ??= []) as THREE.Texture[]).push(glass);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    shader.uniforms.uGlass = { value: glass };
    shader.uniforms.uAtlasN = { value: atlasN };
    shader.uniforms.uRoomNight = ROOMS.uRoomNight;
    shader.uniforms.uRoomsOn = ROOMS.uRoomsOn;
    shader.uniforms.uRoomDepth = { value: depth };
    shader.uniforms.uRoomTime = ROOMS.uRoomTime;
    shader.uniforms.uScenes = { value: sceneAtlas() };
    shader.uniforms.uSceneAnim = { value: sceneAnims() };
    shader.uniforms.uSceneRate = ROOMS.uSceneRate;
    shader.uniforms.uSceneForce = ROOMS.uSceneForce;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <map_fragment>', ATLAS_MAP)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`)
      // lit rooms replace the old flat lit-window glow on the glass
      .replace('#include <emissivemap_fragment>', `${ATLAS_EMISSIVE}\ntotalEmissiveRadiance = totalEmissiveRadiance * (1.0 - roomMask) + roomEmit;`);
  };
  m.customProgramCacheKey = () => 'rooms';
}
