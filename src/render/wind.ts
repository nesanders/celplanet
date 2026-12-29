import * as THREE from 'three';

// One breeze for the whole square: which way it's going, and gusts that travel with it. Whatever
// it touches works out for itself, on the GPU, how hard it's blowing where it stands: treetops lean
// and their leaves shiver, long grass and crops bow as a gust goes by, flags stream, the clouds'
// shadows slide over the ground (sunlight.ts) and leaves are carried along (world/drift.ts).

export const WIND = {
  /** which way it blows (east, south), how hard (1: a breeze), and for how long it has been, seconds */
  uWind: { value: new THREE.Vector4(0.8, 0.6, 1, 0) },
};
/** the clouds overhead: how far they've gone, how much sky they take (higher: less) and whether there are any */
export const CLOUD = { uCloud: { value: new THREE.Vector4(0, 0, 0.92, 0) } };

export const WIND_GLSL = /* glsl */ `
uniform highp vec4 uWind;
/** 0 in a lull, 1 in the middle of a gust */
float gustAt(highp vec2 p) {
  highp float a = dot(p, uWind.xy), b = dot(p, vec2(-uWind.y, uWind.x)), t = uWind.w;
  return smoothstep(-0.5, 1.3, sin(a * 0.062 - t * 0.62 + sin(b * 0.047 + t * 0.19) * 1.7) + 0.6 * sin(a * 0.023 - t * 0.27 + b * 0.015));
}`;
/** the same sum, for whoever isn't a shader */
export function gustAt(x: number, z: number): number {
  const w = WIND.uWind.value, a = x * w.x + z * w.y, b = -x * w.y + z * w.x, t = w.w;
  const v = Math.sin(a * 0.062 - t * 0.62 + Math.sin(b * 0.047 + t * 0.19) * 1.7) + 0.6 * Math.sin(a * 0.023 - t * 0.27 + b * 0.015), k = Math.min(1, Math.max(0, (v + 0.5) / 1.8));
  return k * k * (3 - 2 * k);
}

/** a new square: the way the wind blows there */
export function setWind(seed: number) {
  const a = ((seed >>> 0) % 6283) / 1000;
  WIND.uWind.value.set(Math.cos(a), Math.sin(a), WIND.uWind.value.z, 0);
  CLOUD.uCloud.value.x = (seed >>> 3) % 4000; CLOUD.uCloud.value.y = (seed >>> 7) % 4000;
}
/** (it stops when everything else does) */
export function windOn(dt: number) {
  const w = WIND.uWind.value, c = CLOUD.uCloud.value;
  w.w += dt;
  c.x += w.x * 5.5 * w.z * dt; c.y += w.y * 5.5 * w.z * dt;
}

export type Blown = 'trunk' | 'tree' | 'grass' | 'crop' | 'flag' | 'hang';
const bowing = (most: number) => `{
      float k = (0.08 + ${most.toFixed(2)} * g + 0.06 * sin(uWind.w * 4.3 + root.x * 2.1 + root.z * 1.7)) * uWind.z;
      off.xz = uWind.xy * h * k; off.y = -h * 0.3 * k * k;
      #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
        vColor.xyz *= 1.0 + 0.2 * smoothstep(0.66, 0.74, g) * uWind.z;
      #endif
    }`;
/** what moves: `transformed` is where the vertex is in the thing itself; `off`, how far it's blown, is worked out in the world and put back into that */
const HOW: Record<Blown, string> = {
  // leaning from the root up; a treetop's leaves shiver besides
  trunk: 'off.xz = uWind.xy * lean * 0.0062 * h * h;',
  tree: `off.xz = uWind.xy * lean * 0.0062 * h * h;
    off += sin(uWind.w * vec3(3.1, 3.7, 2.7) + (root + rel) * vec3(1.9, 2.3, 1.7)) * 0.05 * (0.35 + g) * min(1.0, h * 0.3) * uWind.z;`,
  // bowing right over, and a band of lighter blades where the gust is
  grass: bowing(0.75),
  // (what has a stem gives less)
  crop: bowing(0.36),
  // from its pole out: x along it (0..1 of its length), y down it
  flag: `{
      float x = position.x, k = (0.35 + 0.65 * g) * uWind.z, w = x * 6.5 - uWind.w * 7.0 + root.x;
      transformed.z += sin(w) * 0.2 * x * k; transformed.y += sin(w * 0.7 + 1.0) * 0.07 * x * k; transformed.x *= 1.0 - 0.12 * x * (1.0 - k); transformed.y -= x * x * 0.5 * (1.0 - k);
      #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
        vColor.xyz *= cos(w) > 0.1 ? 1.0 : 0.76;
      #endif
    }`,
  // hung from its top edge
  hang: 'off.xz = uWind.xy * -rel.y * (0.12 + 0.6 * g + 0.16 * sin(uWind.w * 5.0 + root.x * 3.0 + root.z * 2.3)) * uWind.z;',
};
/** an instanced material's things are blown about */
export function blow(m: THREE.Material, how: Blown) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    prev.call(m, s, r);
    s.uniforms.uWind = WIND.uWind;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${WIND_GLSL}`).replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      if (uWind.z > 0.0) {
        mat3 turn = mat3(instanceMatrix); vec3 root = instanceMatrix[3].xyz, rel = turn * position, off = vec3(0.0);
        float h = max(rel.y, 0.0), g = gustAt(root.xz), lean = (0.25 + 0.75 * g) * (0.7 + 0.3 * sin(uWind.w * 1.7 + root.x + root.z * 1.3)) * uWind.z;
        ${HOW[how]}
        transformed += (off * turn) / vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]));
      }
      #endif`);
  };
  m.customProgramCacheKey = () => `${key()}|blown ${how}`;
}
