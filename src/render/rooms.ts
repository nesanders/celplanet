import * as THREE from 'three';

// Interior mapping: the rooms behind the windows. Every 3 x 3.2 m bay of a facade texture is the
// front of an imaginary box-shaped room; the fragment shader casts the view ray into it and paints
// whichever surface it meets (back wall, side walls, floor, ceiling) in flat cel colours, with a
// piece of furniture standing in the room and the ceiling light on or off. No extra geometry: the
// parallax comes from the ray maths, so the rooms shift correctly as you skate past. The facade
// texture's glass mask (streetart.ts) says where the windows are; the pane's own reflection streak
// stays on top, stronger at grazing angles.

/** shared by every wall material: night (0..1) lights the rooms up, on (0/1) switches them off for comparison */
export const ROOMS = { uRoomNight: { value: 0 }, uRoomsOn: { value: 1 } };

const VERT_DECL = 'varying vec3 vRWPos; varying vec3 vRWNrm;';
const VERT = `vRWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vRWNrm = normalize(mat3(modelMatrix) * objectNormal);`;

const FRAG_DECL = `
varying vec3 vRWPos; varying vec3 vRWNrm;
uniform sampler2D uGlass; uniform float uRoomNight; uniform float uRoomsOn; uniform float uRoomDepth;
vec3 roomEmit = vec3(0.0); float roomMask = 0.0;
float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 roomPal(float h) {
  // cel pastels for walls
  vec3 a = vec3(1.0, 0.76, 0.56), b = vec3(0.56, 0.76, 1.0), c = vec3(1.0, 0.6, 0.74), d = vec3(0.58, 0.9, 0.68), e = vec3(0.76, 0.64, 1.0), f = vec3(1.0, 0.92, 0.55);
  return h < 0.17 ? a : h < 0.33 ? b : h < 0.5 ? c : h < 0.67 ? d : h < 0.83 ? e : f;
}
`;

const FRAG = `
#ifdef USE_MAP
if (uRoomsOn > 0.5) {
  float gm = texture2D(uGlass, vMapUv).r;
  vec3 V = vRWPos - cameraPosition;
  float dist = length(V);
  roomMask = smoothstep(0.45, 0.55, gm) * (1.0 - smoothstep(180.0, 260.0, dist));
  if (roomMask > 0.0) {
    V /= dist;
    // the wall's own frame: T along increasing u (from screen derivatives, so mirrored walls work), up, into the room
    vec3 dp1 = dFdx(vRWPos), dp2 = dFdy(vRWPos);
    vec2 du1 = dFdx(vMapUv), du2 = dFdy(vMapUv);
    float det = du1.x * du2.y - du2.x * du1.y;
    vec3 N = normalize(vec3(vRWNrm.x, 0.0, vRWNrm.z));
    // the along-wall direction comes from the geometry; the derivatives only say which way u runs
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    T *= dot((dp1 * du2.y - dp2 * du1.y) * det, T) < 0.0 ? -1.0 : 1.0;
    vec3 d = vec3(dot(V, T), V.y, -dot(V, N));
    d.z = max(d.z, 1e-3);
    vec2 cell = vMapUv * 4.0, id = floor(cell), f = fract(cell);
    vec3 sz = vec3(3.0, 3.2, uRoomDepth);
    vec3 p = vec3(f.x * sz.x, f.y * sz.y, 0.0);
    // the building's tint seeds the dice too, so neighbouring towers differ
    // (rounded: the interpolated colour wobbles in the last bits, and the hash would amplify that)
    vec3 bc = floor(vColor * 255.0 + 0.5) / 255.0;
    float h1 = rh(id + bc.rg * 91.0), h2 = rh(id.yx + 7.3 + bc.gb * 53.0), h3 = rh(id * 1.7 + 3.1 + bc.br * 17.0);
    float tx = d.x > 0.0 ? (sz.x - p.x) / max(d.x, 1e-4) : -p.x / min(d.x, -1e-4);
    float ty = d.y > 0.0 ? (sz.y - p.y) / max(d.y, 1e-4) : -p.y / min(d.y, -1e-4);
    float tz = sz.z / d.z;
    float t = min(tx, min(ty, tz));
    vec3 hp = p + d * t;
    vec3 wall = roomPal(h1);
    vec3 col;
    if (t == tz) {
      col = wall * 0.92;
      // something on the back wall: a picture, a poster, a doorway
      vec2 q = hp.xy;
      if (h2 < 0.45 && abs(q.x - 1.5 + (h3 - 0.5)) < 0.45 && abs(q.y - 1.75) < 0.32) col = h3 < 0.5 ? vec3(0.25, 0.55, 0.95) : vec3(1.0, 0.45, 0.55);
      else if (h2 > 0.8 && abs(q.x - 2.2) < 0.45 && q.y < 2.1) col = wall * 0.55;
    } else if (t == tx) {
      col = wall * 0.72;
      // a bookshelf on one side
      if (h2 > 0.55 && hp.y > 0.2 && hp.y < 2.2 && hp.z > 0.6 && hp.z < sz.z - 0.4) col = mix(vec3(0.55, 0.36, 0.25), vec3(0.95, 0.6, 0.3), step(0.5, fract(hp.y * 2.6))) * 0.8;
    } else if (d.y < 0.0) {
      // floor: boards or carpet
      col = h3 < 0.5 ? mix(vec3(0.62, 0.42, 0.3), vec3(0.55, 0.36, 0.26), step(0.5, fract(hp.x * 3.0))) : vec3(0.45, 0.48, 0.62);
      if (length((hp.xz - vec2(1.5, sz.z * 0.55)) * vec2(1.0, 1.4)) < 0.9) col = vec3(0.85, 0.35, 0.4);
    } else {
      col = vec3(0.8, 0.79, 0.86);
      // the ceiling light
      if (abs(hp.x - 1.5) < 0.5 && abs(hp.z - sz.z * 0.5) < 0.18) col = h3 < 0.55 ? vec3(1.4, 1.35, 1.2) : vec3(0.7, 0.7, 0.75);
    }
    // furniture: a flat card standing halfway in (a desk with a lamp, a sofa, or a big plant)
    float tc = (sz.z * 0.55) / d.z;
    if (tc < t) {
      vec3 cp = p + d * tc;
      float kind = floor(h2 * 3.0);
      bool hit = false; vec3 fc = vec3(0.0);
      if (kind < 1.0) { hit = abs(cp.x - 1.5) < 0.8 && cp.y < 0.8 && cp.y > 0.72 || (abs(abs(cp.x - 1.5) - 0.72) < 0.05 && cp.y < 0.8) || (abs(cp.x - 2.0) < 0.04 && cp.y > 0.8 && cp.y < 1.2) || (length(cp.xy - vec2(1.95, 1.22)) < 0.12); fc = vec3(0.45, 0.3, 0.25); }
      else if (kind < 2.0) { hit = abs(cp.x - 1.4) < 1.0 && cp.y < 0.85 && (cp.y < 0.5 || abs(abs(cp.x - 1.4) - 0.9) < 0.12 || cp.y > 0.5 && cp.y < 0.85 && h3 > 0.0); fc = roomPal(fract(h3 * 7.0)) * vec3(0.5, 0.45, 0.8); }
      else { hit = (cp.y < 0.45 && abs(cp.x - 0.8) < 0.22) || length((cp.xy - vec2(0.8, 0.95)) * vec2(1.0, 0.8)) < 0.45; fc = cp.y < 0.45 ? vec3(0.75, 0.4, 0.3) : vec3(0.25, 0.6, 0.35); }
      if (hit) { col = fc; t = tc; }
    }
    // rooms go dim toward the back; unlit rooms are darker still
    bool lit = h3 < 0.55;
    float light = lit ? 1.0 : 0.5;
    col *= light * mix(1.0, 0.6, clamp(t / (sz.z * 1.6), 0.0, 1.0));
    // seen through tinted glass
    col *= vec3(0.86, 0.92, 1.0);
    // at night the lit rooms glow, the rest go nearly black
    col *= mix(1.0, lit ? 1.0 : 0.18, uRoomNight);
    roomEmit = col * (lit ? uRoomNight * 0.9 : 0.0) * roomMask;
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

/** add the rooms to a facade material whose texture carries a glass mask */
export function addRooms(m: THREE.MeshToonMaterial, glass: THREE.Texture, depth = 3.6) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    shader.uniforms.uGlass = { value: glass };
    shader.uniforms.uRoomNight = ROOMS.uRoomNight;
    shader.uniforms.uRoomsOn = ROOMS.uRoomsOn;
    shader.uniforms.uRoomDepth = { value: depth };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`)
      // lit rooms replace the old flat lit-window glow on the glass
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance = totalEmissiveRadiance * (1.0 - roomMask) + roomEmit;`);
  };
  m.customProgramCacheKey = () => 'rooms';
}
