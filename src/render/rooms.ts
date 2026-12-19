import * as THREE from 'three';
import { SCENE_ATLAS, SCENE_COUNT, sceneAnims, sceneAtlas } from './windowscenes';

// Interior mapping: the rooms behind the windows. Every 3 x 3.2 m bay of a facade texture is the
// front of an imaginary box-shaped room; the fragment shader casts the view ray into it and paints
// whichever surface it meets (back wall, side walls, floor, ceiling) in flat cel colours, with a
// piece of furniture standing in the room (ten kinds, some that glow: a telly, a lamp, a fish tank)
// and the ceiling light on or off. Rooms vary in depth, now and then two bays share one wide room,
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
`;

const FRAG = `
#ifdef USE_MAP
if (uRoomsOn > 0.5) {
  float gm = atlasSeam ? textureGrad(uGlass, tuv, tgx, tgy).r : texture2D(uGlass, tuv).r;
  vec3 V = vRWPos - cameraPosition;
  float dist = length(V);
  roomMask = smoothstep(0.45, 0.55, gm) * (1.0 - smoothstep(180.0, 260.0, dist));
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
    // now and then two bays share one wide open-plan room
    bool wide = rh(vec2(floor(id.x * 0.5), id.y) + seed * 1.3) < 0.22;
    vec2 rid = wide ? vec2(floor(id.x * 0.5) * 2.0, id.y) : id;
    float h1 = rh(rid + seed), h2 = rh(rid.yx + 7.3 + seed * 0.7), h3 = rh(rid * 1.7 + 3.1 + seed * 0.3);
    float h4 = rh(rid * 2.3 + 11.0 + seed), h5 = rh(rid * 0.37 + 5.7 + seed * 1.9);
    // a slice of life (rare): one of the painted scenes instead of an ordinary room
    float scene = -1.0;
    // (two dice, each against the square root: a single sin-hash is only good to about 1/256 in
    // float, so one roll against 1/1500 came up either never or far too often depending on the GPU)
    float sr = sqrt(uSceneRate);
    if (!wide && rh(rid * 0.71 + 19.0 + seed * 2.9) < sr && rh(rid.yx * 1.93 + 41.0 + seed * 0.37) < sr)
      scene = uSceneForce >= 0.0 ? uSceneForce : floor(rh(rid * 1.37 + 3.3 + seed * 0.5) * ${SCENE_COUNT}.0 * 0.9999);
    bool isScene = scene >= 0.0;
    sceneFlip = isScene && uSceneAnim[int(scene)].w >= 5.0 && h5 < 0.5 ? 1.0 : 0.0;
    vec3 sz = vec3(wide ? 6.0 : 3.0, 3.2, isScene ? 3.2 : uRoomDepth * mix(0.7, 1.4, h4));
    // (a scene's floor sits higher than a room's, so from the street you see the people, not the ceiling)
    vec3 p = vec3(((wide ? mod(id.x, 2.0) : 0.0) + f.x) * 3.0, f.y * sz.y - (isScene ? 0.75 : 0.0), 0.0);
    float tx = d.x > 0.0 ? (sz.x - p.x) / max(d.x, 1e-4) : -p.x / min(d.x, -1e-4);
    float ty = d.y > 0.0 ? (sz.y - p.y) / max(d.y, 1e-4) : -p.y / min(d.y, -1e-4);
    float tz = sz.z / d.z;
    float t = min(tx, min(ty, tz));
    vec3 hp = p + d * t;
    // offices in most towers and the odd block of flats; homes everywhere else
    bool office = !isScene && rh(seed * 0.173 + 9.1) < (uRoomDepth > 4.5 ? 0.75 : 0.1);
    vec3 wall = isScene ? scn(scene, vec2(0.01, 0.99), 0.0).rgb : office ? mix(vec3(0.9, 0.9, 0.93), roomPal(h1), 0.22) : roomPal(h1);
    // the wall's finish: plain paint, stripes, a pattern, tiles, brick or panelling below a rail
    float fin = floor(fract(h1 * 13.7) * 6.0);
    vec3 col;
    if (t == tz) {
      if (isScene) col = scn(scene, hp.xy / sz.xy, 0.0).rgb;
      else {
        col = wall * 0.92 * wallFinish(office ? 0.0 : fin, hp.xy);
        // something on the back wall: a picture, a poster, a doorway
        vec2 q = hp.xy - vec2(wide ? (h4 < 0.5 ? 0.0 : 3.0) : 0.0, 0.0);
        if (office && h2 < 0.6 && abs(q.x - 1.5) < 0.9 && abs(q.y - 1.5) < 0.45) col = abs(q.y - 1.5 - 0.15 * sin(q.x * 9.0 + h4 * 20.0)) < 0.03 ? vec3(0.3, 0.4, 0.9) : vec3(0.97);
        else if (h2 < 0.45 && abs(q.x - 1.5 + (h3 - 0.5)) < 0.45 && abs(q.y - 1.75) < 0.32) col = h3 < 0.5 ? vec3(0.25, 0.55, 0.95) : vec3(1.0, 0.45, 0.55);
        else if (h2 > 0.8 && abs(q.x - 2.2) < 0.45 && q.y < 2.1) col = wall * 0.55;
      }
    } else if (t == tx) {
      col = wall * 0.72 * wallFinish(office ? 0.0 : fin, hp.zy);
      // a bookshelf on one side
      if (!isScene && h2 > 0.55 && hp.y > 0.2 && hp.y < 2.2 && hp.z > 0.6 && hp.z < sz.z - 0.4) col = mix(vec3(0.55, 0.36, 0.25), vec3(0.95, 0.6, 0.3), step(0.5, fract(hp.y * 2.6))) * 0.8;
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
      else if (abs(hp.x - sz.x * 0.5) < 0.5 && abs(hp.z - sz.z * 0.5) < 0.18) col = (h3 < 0.55 || isScene) ? vec3(1.4, 1.35, 1.2) : vec3(0.7, 0.7, 0.75);
    }
    bool lit = h3 < 0.55 || isScene;
    float glow = 0.0;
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
      // furniture: a flat card standing halfway in (in a wide room, in one half of it)
      float tc = (sz.z * 0.55) / d.z;
      float kind = office ? 10.0 + floor(h2 * 5.0) : floor(h2 * 15.0);
      if (!office && kind >= 10.0) kind += 5.0;
      float off = (wide ? (h4 < 0.5 ? 0.0 : 3.0) : 0.0) + (h5 - 0.5) * 0.5;
      if (tc < t) {
        float fg;
        vec4 fu = furn(kind, (p + d * tc).xy - vec2(off, 0.0), h3, uRoomTime, fg);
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
    vec3 refl = diffuseColor.rgb;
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
vec2 wUv = vec2(0.0), tuv = vec2(0.0), tgx = vec2(0.0), tgy = vec2(0.0); bool atlasSeam = false;
#ifdef USE_MAP
{
  float tileK = floor((vMapUv.y + 64.0) / 256.0);
  wUv = vec2(vMapUv.x, vMapUv.y - tileK * 256.0);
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
