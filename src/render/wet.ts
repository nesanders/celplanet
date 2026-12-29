import * as THREE from 'three';

// Wet streets. While it rains, and for a couple of minutes after, the ground darkens and puddles stand
// on whatever's paved. The ground only says where they are (its shader works out the shapes, and marks
// them in the picture's spare alpha); the last pass over the finished picture (post.ts) follows the
// light back from each marked pixel to whatever's in view that way, so what's in a puddle is what's
// really there: neon, windows, people, you. Dry, none of it runs.

/** x: how wet the ground is, y: how far the puddles have spread, z: how hard it's raining into them, w: seconds (for the ripples) */
export const WET = { uWet: { value: new THREE.Vector4(0, 0, 0, 0) } };
/** how a puddle's pixels are marked */
export const PUDDLE_ALPHA = 0.9;

/** more than 0 where there'd be water standing, with the puddles this far out. The same sum as `standing` */
const POOLS = /* glsl */ `
uniform highp vec4 uWet;
float poolAt(highp vec2 s) {
  highp vec2 q = s + vec2(sin(s.y * 0.53 + 1.0), sin(s.x * 0.47)) * 0.9;
  float v = sin(q.x * 0.36) + sin(q.y * 0.41 + 0.7) + 0.7 * sin(q.x * 0.83 + q.y * 0.52) + 0.5 * sin(q.y * 1.31 - q.x * 0.74) + 0.45 * sin((q.x + q.y) * 0.071);
  return v - mix(3.2, 1.08, uWet.y);
}`;
export function standing(x: number, z: number): boolean {
  if (WET.uWet.value.y <= 0.02) return false;
  const a = x + Math.sin(z * 0.53 + 1) * 0.9, b = z + Math.sin(x * 0.47) * 0.9;
  return Math.sin(a * 0.36) + Math.sin(b * 0.41 + 0.7) + 0.7 * Math.sin(a * 0.83 + b * 0.52) + 0.5 * Math.sin(b * 1.31 - a * 0.74) + 0.45 * Math.sin((a + b) * 0.071) > 3.2 + (1.08 - 3.2) * WET.uWet.value.y;
}

/** ground that gets wet (toon.ts materials with surface detail: it needs to know where it is) */
export function addWet(m: THREE.Material) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    prev.call(m, s, r);
    s.uniforms.uWet = WET.uWet;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${POOLS}\nfloat gPool = 0.0;`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
        if (uWet.x > 0.0) {
          // (paving, not grass or sand: those are green, or have no blue in them)
          vec3 c0 = diffuseColor.rgb; float hard = smoothstep(0.62, 0.8, c0.b / max(max(c0.r, c0.g), 0.01));
          diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.86, 0.88, 0.9), vec3(0.66, 0.66, 0.78), hard), uWet.x);
          if (uWet.y > 0.0 && hard > 0.5 && normalize(vWNrm).y > 0.985) {
            float v = poolAt(vWPos.xz);
            // (a pale lip to it, as if it were inked in white)
            if (v > 0.0) { gPool = 1.0; diffuseColor.rgb = v < 0.05 ? mix(c0, vec3(0.75, 0.8, 1.0), 0.55) : diffuseColor.rgb * vec3(0.55, 0.56, 0.78); }
          }
        }`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n if (gPool > 0.5) gl_FragColor.a = ${PUDDLE_ALPHA.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => `${key()}|wet`;
  m.needsUpdate = true;
}

/** for the last pass: what's reflected at a marked pixel */
export const MIRROR_GLSL = /* glsl */ `
uniform vec4 uWet; uniform mat4 uProject; uniform vec3 uEye, uSkyIn;
/** follow the ray up from the water, further at each step, till it's behind something in the picture */
vec3 mirror(vec3 col, vec2 uv, float dz) {
  vec4 h = uUnproject * vec4(vec3(uv, dz) * 2.0 - 1.0, 1.0); vec3 w = h.xyz / h.w, e = w - uEye; float dist = length(e);
  // (rings where the drops land, a slow slop otherwise)
  vec2 rp = w.xz * 2.2, id = floor(rp), f = fract(rp) - 0.5; float k = fract(uWet.w * 1.7 + h2(id)), rr = length(f - (vec2(h2(id + 3.0), h2(id + 9.0)) - 0.5) * 0.4);
  vec2 n = vec2(sin(w.x * 5.0 + uWet.w * 1.9 + w.z * 2.0), sin(w.z * 6.0 - uWet.w * 1.6)) * (0.006 + 0.012 * uWet.z);
  n += normalize(f + 0.001) * smoothstep(0.07, 0.0, abs(rr - k * 0.42)) * (1.0 - k) * 0.16 * uWet.z;
  // (far off, the ripples are too fine to see)
  n /= 1.0 + max(0.0, dist - 6.0) * 0.12;
  vec3 d = reflect(e / dist, normalize(vec3(n.x, 1.0, n.y))); d.y = max(d.y, 0.02);
  vec3 got = uSkyIn; float s = 0.35 + dist * 0.015, was = 0.0;
  for (int i = 0; i < 15; i++) {
    vec4 c = uProject * vec4(w + d * s, 1.0); vec2 q = c.xy / c.w * 0.5 + 0.5;
    if (c.w <= 0.0 || q.x < 0.0 || q.x > 1.0 || q.y > 1.0 || q.y < 0.0) break;
    float z = lin(texture2D(tDepth, q).r);
    if (z < c.w - 0.02 && z > c.w - (s - was) * 1.3 - 0.8) {
      // back half way once or twice, for where exactly
      float a = was, b = s; for (int j = 0; j < 3; j++) { float m = (a + b) * 0.5; vec4 cm = uProject * vec4(w + d * m, 1.0); vec2 qm = cm.xy / cm.w * 0.5 + 0.5; if (lin(texture2D(tDepth, qm).r) < cm.w - 0.02) { b = m; q = qm; } else a = m; }
      got = texture2D(tDiffuse, q).rgb; break;
    }
    was = s; s *= 1.42;
  }
  // more of a mirror the lower you look along it
  float glance = 0.5 + 0.4 * pow(1.0 - clamp(-e.y / dist, 0.0, 1.0), 3.0);
  // (lights burn a little brighter in black water than out of it)
  float bright = max(got.r, max(got.g, got.b)), pure = (bright - min(got.r, min(got.g, got.b))) / max(bright, 0.02);
  got *= vec3(0.86, 0.88, 1.0) * (1.0 + 0.75 * smoothstep(0.35, 0.8, bright) * smoothstep(0.25, 0.6, pure));
  return mix(col, got, glance);
}`;
