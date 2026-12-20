// The drawing kit for the big rooms (see bigrooms.ts for the recipes that combine it). Everything
// is drawn in metres in the room's own frame: x along the window wall (0..bW), y up from the floor
// (0..bHt), z into the room (0..bD). Uses rh, roomPal, box2, disc, capsule, figure, person, walker,
// shelf and wallFinish from rooms.ts, and the W_/F_/C_/B_/R_/D_ names defined from bigrooms.ts.
export const BIG_GLSL = /* glsl */ `
uniform highp sampler2D uBig;
vec4 bigP(float k, int c) { return texelFetch(uBig, ivec2(c, int(k + 0.5)), 0); }
// the room being drawn: its paint and accent, its own dice, the time, its size, its back wall
vec3 bPaint = vec3(0.9), bAcc = vec3(0.85, 0.25, 0.35);
float bH = 0.0, bTm = 0.0, bGlow = 0.0, bW = 12.0, bHt = 3.2, bD = 9.0, bBack = 0.0;
float bBox(vec2 q, vec2 lo, vec2 hi) { return box2(q, lo, hi); }
// a dash of writing: rows of short bars, as signs and boards read from the street
float scrawl(vec2 q, vec2 lo, vec2 hi, float rows, float salt) {
  if (box2(q, lo, hi) < 0.5) return 0.0;
  vec2 u = (q - lo) / (hi - lo);
  float r = floor(u.y * rows), fy = fract(u.y * rows);
  float w = rh(vec2(floor(u.x * 9.0), r + salt));
  return step(0.3, fy) * step(fy, 0.7) * step(0.25, w) * step(u.x, 0.35 + 0.6 * rh(vec2(r, salt)));
}
// The people in the big rooms are drawn once, not where they're asked for: the figure is big
// code, and a GPU's compiler copies a function's whole body everywhere it's called, so fifty-odd
// calls (times every place a row is drawn) made a shader some drivers gave up compiling. Instead
// personD only checks the figure's box; inside it, it notes who and returns alpha 2, and the
// caller (rooms.ts) draws that one figure with bigFig(), or, where the figure misses the pixel,
// draws the row again with pSkip set to see what's behind.
float pSkip = 0.0, pMan = 0.0, pArmsR = 0.0;
vec4 pArg0 = vec4(0.0), pArg1 = vec4(0.0); vec2 pQ = vec2(0.0);
vec4 personD(vec2 q, float x0, float dy, float s, float w, float k, float cut, float back) {
  if (pSkip > 0.5 || q.y < cut) return vec4(0.0);
  vec2 l = (q - vec2(x0, dy)) / s;
  if (abs(l.x) > 0.46 || l.y < -0.06 || l.y > 1.78 + 0.25 * figArms) return vec4(0.0);
  pQ = q; pArg0 = vec4(x0, dy, s, w); pArg1 = vec4(k, cut, back, 0.0); pArmsR = figArms; pMan = 0.0;
  return vec4(0.0, 0.0, 0.0, 2.0);
}
// a change to the noted figure's colours, applied when it's drawn: 1 darker or lighter by v,
// 2 light clothes turned white (a chef's or a doctor's) above v, 3 light clothes in the accent
float pPostV = 0.0;
vec4 pPost(vec4 p, float mode, float v) { pArg1.w = mode; pPostV = v; return p; }
vec4 walkerD(vec2 q, float W, float k, float tm) {
  float ph = tm * (0.12 + 0.1 * k) + k * 40.0;
  float w = sin(tm * 5.0 + k * 9.0) * clamp(abs(cos(ph)) * 2.0, 0.0, 1.0);
  return personD(q, W * 0.5 + sin(ph) * (W * 0.5 - 0.5), 0.0, 1.0, w, k, -1.0, 0.0);
}
// the figure personD noted (a mannequin if pMan), or nothing where it misses
vec4 bigFig() {
  float fa = figArms; figArms = pArmsR;
  vec4 r = vec4(0.0);
  if (pMan > 0.5) {
    float part = figure((pQ - pArg0.xy) / pArg0.z, 0.0), hh = pArg1.x;
    if (part > 0.5) r = vec4(part < 1.5 || part > 3.5 ? vec3(0.93, 0.92, 0.9) : part < 2.5 ? roomPal(hh) : roomPal(fract(hh * 7.0)) * 0.7, 1.0);
  } else r = person(pQ, pArg0.x, pArg0.y, pArg0.z, pArg0.w, pArg1.x, pArg1.y, pArg1.z);
  if (r.a > 0.5) {
    if (pArg1.w > 0.5 && pArg1.w < 1.5) r.rgb *= pPostV;
    else if (pArg1.w > 1.5 && pArg1.w < 2.5 && dot(r.rgb, vec3(0.33)) > pPostV) r.rgb = vec3(0.96);
    else if (pArg1.w > 2.5 && dot(r.rgb, vec3(0.3)) > pPostV) r.rgb = bAcc;
  }
  figArms = fa;
  return r;
}
// someone standing in each slot sw wide along a card, present with chance p; back: the chance
// they face away; sway rocks them a little
vec4 crowd(vec2 q, float sw, float p, float salt, float sway, float back) {
  float n = floor(q.x / sw), hh = rh(vec2(n, salt) + bH * 7.0);
  if (hh > p) return vec4(0.0);
  float x0 = (n + 0.3 + 0.4 * fract(hh * 13.0)) * sw;
  return personD(q, x0 + sin(bTm * 0.7 + hh * 20.0) * sway, 0.0, mix(0.9, 1.06, fract(hh * 7.0)), 0.0, fract(hh * 31.0), -1.0, step(fract(hh * 17.0), back));
}
// someone sitting at x0 (facing the street unless back), the seat at y = 0.45
vec4 sitter(vec2 q, float x0, float k, float cut, float back) { return personD(q, x0, -0.4, 1.0, 0.0, k, cut, back); }
// product boxes on shelving: shelves every sp metres up to top
vec4 goods(vec2 q, float sp, float top, float salt) {
  if (q.y > top || q.y < 0.0) return vec4(0.0);
  float sy = fract(q.y / sp), si = floor(q.y / sp);
  if (sy < 0.07) return vec4(0.74, 0.75, 0.8, 1.0);
  float pi = floor(q.x / 0.17), ph = rh(vec2(pi, si + salt));
  if (sy < 0.3 + 0.6 * ph && fract(q.x / 0.17) > 0.1) return vec4(roomPal(fract(ph * 5.3)) * mix(0.65, 1.0, fract(ph * 9.1)), 1.0);
  return vec4(0.32, 0.32, 0.36, 1.0);
}

// ---- walls -----------------------------------------------------------------------------------
vec3 bigWall(float st, vec2 q) {
  float sk = q.y < 0.1 ? 0.72 : 1.0;
  if (st < W_stone) return bPaint * sk;
  if (st < W_wood) return vec3(0.88, 0.84, 0.76) * mix(0.94, 1.04, bH) * (fract(q.x / 1.5) < 0.012 || fract(q.y / 1.6) < 0.016 ? 0.8 : 1.0);
  if (st < W_tiles) return mix(vec3(0.55, 0.38, 0.28), bPaint * 0.7, 0.25) * (fract(q.x / 0.6) < 0.035 ? 0.75 : 1.0) * (abs(q.y - 1.0) < 0.03 ? 0.7 : 1.0);
  if (st < W_brick) return q.y < 1.3 ? mix(vec3(0.96), bAcc, 0.22) * wallFinish(3.0, q) : bPaint;
  if (st < W_wainscot) {
    vec2 c = vec2(q.x / 0.24 + 0.5 * step(0.5, fract(q.y / 0.16)), q.y / 0.08);
    if (fract(c.x) < 0.06 || fract(c.y) < 0.13) return vec3(0.8, 0.76, 0.7);
    return mix(vec3(0.6, 0.3, 0.22), vec3(0.72, 0.4, 0.28), rh(floor(c))) * mix(1.0, 0.85, step(0.5, fract(bH * 3.0)));
  }
  if (st < W_concrete) return bPaint * wallFinish(4.0, q);
  if (st < W_mirror) {
    vec2 f = fract(q / vec2(1.2, 0.6));
    return vec3(0.7, 0.71, 0.72) * (f.x < 0.01 || f.y < 0.02 ? 0.85 : 1.0) * (length((f - 0.5) * vec2(1.2, 0.6)) < 0.02 ? 0.6 : 1.0);
  }
  if (st < W_books) {
    if (q.y < 0.3) return vec3(0.25, 0.25, 0.3);
    if (fract(q.x / 1.2) < 0.015) return vec3(0.4, 0.42, 0.46);
    float s = fract((q.x * 0.7 + q.y) * 0.8);
    return mix(vec3(0.72, 0.8, 0.88), vec3(0.9, 0.95, 1.0), step(0.86, s) * step(s, 0.95));
  }
  if (st < W_goods) return shelf(q);
  if (st < W_paper) { vec4 g = goods(q, 0.45, 2.1, 3.0); if (g.a > 0.5) return g.rgb; return q.y < 2.4 ? vec3(0.32, 0.32, 0.36) : bPaint; }
  if (st < W_dark) {
    if (abs(q.y - 1.0) < 0.04) return vec3(0.5, 0.36, 0.22);
    if (q.y < 1.0) return bPaint * 0.62;
    vec2 f = fract(q * vec2(3.0, 2.4)) - 0.5;
    return bPaint * (abs(f.x) + abs(f.y) < 0.22 ? 0.86 : 1.0);
  }
  if (st < W_marble) { vec2 f = fract(q / vec2(1.2, 0.9)); return bPaint * 0.35 * (f.x < 0.03 || f.y < 0.04 ? 0.7 : 1.0); }
  if (st < W_gallery) {
    float v = smoothstep(0.75, 1.0, sin(q.x * 2.3 + sin(q.y * 1.9 + bH * 7.0) * 2.2) * 0.5 + 0.5);
    vec3 m = mix(bPaint, vec3(0.62, 0.6, 0.6), v * 0.45);
    float pil = abs(fract(q.x / 3.0) - 0.5) * 3.0;
    return pil > 1.25 ? m * 1.04 * (pil > 1.4 ? 0.85 : 1.0) : m;
  }
  if (st < W_metal) return vec3(0.95, 0.94, 0.92) * sk;
  if (st < W_clinic) return bPaint * (0.86 + 0.14 * step(0.5, fract(q.x * 5.0))) * (fract(q.y / 2.0) < 0.02 ? 0.7 : 1.0);
  if (st < W_mural) {
    if (abs(q.y - 0.95) < 0.04) return vec3(0.6, 0.45, 0.3);
    return q.y < 0.95 ? bPaint * 0.82 : mix(bPaint, vec3(1.0), 0.35);
  }
  // a nursery's murals: a rainbow, a sun, bands of colour
  float rb = length(q - vec2(bW * 0.3, 0.6));
  if (rb > 1.4 && rb < 2.3 && q.y > 0.6) return roomPal(fract((rb - 1.4) / 0.9 * 0.99));
  if (length(q - vec2(bW * 0.75, 2.3)) < 0.45) return vec3(1.0, 0.85, 0.3);
  return q.y < 0.6 ? roomPal(fract(floor(q.x / 0.8) * 0.37)) * 0.9 : bPaint;
}

// ---- floors ----------------------------------------------------------------------------------
float bPolish = 0.0;
vec3 bigFloor(float st, vec2 c) {
  bPolish = 0.0;
  float chk = step(0.5, fract(floor(c.x / 1.2) * 0.5 + floor(c.y / 1.2) * 0.5));
  if (st < F_lino) { bPolish = 0.3; return mix(vec3(0.85, 0.83, 0.79), vec3(0.62, 0.6, 0.58), chk); }
  if (st < F_boards) return mix(vec3(0.93, 0.91, 0.86), bAcc * 0.8 + 0.1, step(0.5, fract(floor(c.x * 2.0) * 0.5 + floor(c.y * 2.0) * 0.5)));
  if (st < F_court) { bPolish = 0.12; vec2 b = vec2(c.x * 5.0, c.y / 1.8 + rh(vec2(floor(c.x * 5.0), 1.0))); return mix(vec3(0.72, 0.52, 0.34), vec3(0.64, 0.45, 0.3), rh(floor(b))) * (fract(b.x) < 0.06 || fract(b.y) < 0.02 ? 0.8 : 1.0); }
  if (st < F_planks) {
    bPolish = 0.15;
    float l = min(abs(c.x - bW * 0.5), min(abs(length(c - vec2(bW * 0.5, bD * 0.5)) - 1.8), min(abs(c.y - 0.6), min(abs(c.x - 0.6), abs(c.x - bW + 0.6)))));
    return l < 0.05 ? vec3(0.96) : mix(vec3(0.85, 0.62, 0.38), vec3(0.8, 0.57, 0.34), step(0.5, fract(c.x * 4.0)));
  }
  if (st < F_carpet) return mix(vec3(0.4, 0.25, 0.17), vec3(0.34, 0.21, 0.14), step(0.5, fract(c.x * 2.5 + step(0.5, fract(c.y * 0.6)) * 0.5)));
  if (st < F_concrete) { vec2 f = fract(c * 1.4) - 0.5; return bAcc * 0.55 * (abs(f.x) + abs(f.y) < 0.15 ? 1.25 : 1.0); }
  if (st < F_terrazzo) { float l = abs(fract(c.x / 6.0) - 0.5) * 6.0; return l > 2.85 ? vec3(0.9, 0.75, 0.2) : vec3(0.6, 0.6, 0.6) * (0.95 + 0.08 * rh(floor(c * 3.0))); }
  if (st < F_rubber) { bPolish = 0.2; float sp = rh(floor(c * 25.0)); return vec3(0.86, 0.84, 0.8) * (sp > 0.93 ? 0.7 : sp < 0.05 ? 1.08 : 1.0); }
  if (st < F_pool) return vec3(0.2, 0.2, 0.22) * (rh(floor(c * 30.0)) > 0.9 ? 1.6 : 1.0) * (fract(c.x / 1.0) < 0.02 ? 0.7 : 1.0);
  if (st < F_dance) {
    // the deck round the pool, then the water: lane lines on the bottom, ropes on top, ripples
    if (c.x < 0.9 || c.x > bW - 0.9 || c.y < 1.2 || c.y > bD - 1.0) return vec3(0.9, 0.92, 0.94) * (fract(c.x * 4.0) < 0.06 || fract(c.y * 4.0) < 0.06 ? 0.85 : 1.0);
    float lane = abs(fract((c.x - 0.9) / 2.5) - 0.5) * 2.5;
    if (lane > 1.2) return mix(vec3(1.0, 0.3, 0.3), vec3(1.0), step(0.5, fract(c.y * 2.0)));
    float rip = sin(c.x * 3.1 + bTm * 1.3) * sin(c.y * 2.7 - bTm * 1.1) + sin((c.x + c.y) * 5.0 + bTm * 2.0) * 0.5;
    vec3 w = mix(vec3(0.25, 0.62, 0.85), vec3(0.45, 0.82, 0.95), smoothstep(0.6, 1.2, rip));
    return abs(lane - 0.0) < 0.12 ? w * 0.72 : w;
  }
  if (st < F_gloss) {
    vec2 g = floor(c / 0.9);
    float on = step(0.45, rh(g + floor(bTm * 2.0)));
    bGlow = on;
    vec3 col = 0.5 + 0.5 * cos(6.2832 * (rh(g * 1.3) + vec3(0.0, 0.33, 0.67)));
    return fract(c.x / 0.9) < 0.05 || fract(c.y / 0.9) < 0.05 ? vec3(0.1) : mix(vec3(0.15, 0.12, 0.2), col, on * 0.9);
  }
  if (st < F_hex) { bPolish = 0.45; return vec3(0.94, 0.94, 0.95) * (fract(c.x / 0.8) < 0.012 || fract(c.y / 0.8) < 0.012 ? 0.86 : 1.0); }
  if (st < F_cobble) {
    vec2 h = vec2(c.x / 0.2 + 0.5 * step(0.5, fract(c.y / 0.34)), c.y / 0.17);
    return mix(vec3(0.95, 0.95, 0.93), bAcc * 0.5 + 0.45, step(0.82, rh(floor(h)))) * (fract(h.x) < 0.08 || fract(h.y) < 0.08 ? 0.82 : 1.0);
  }
  vec2 s = vec2(c.x / 0.35 + 0.5 * step(0.5, fract(c.y / 0.5)), c.y / 0.25);
  return vec3(0.5, 0.48, 0.47) * (0.85 + 0.25 * rh(floor(s))) * (fract(s.x) < 0.1 || fract(s.y) < 0.12 ? 0.7 : 1.0);
}

// ---- ceilings (and where their lights fall on the floor) ------------------------------------
vec3 bigCeil(float st, vec2 c) {
  if (st < C_bulbs) { vec2 g = fract(c / 3.0) - 0.5; if (length(g) < 0.19) return vec3(1.5, 1.4, 1.2); return vec3(0.9, 0.88, 0.85) * (abs(g.x) > 0.46 || abs(g.y) > 0.46 ? 0.78 : abs(g.x) > 0.43 || abs(g.y) > 0.43 ? 1.05 : 1.0); }
  if (st < C_strips) { vec2 g = fract(c / vec2(2.0, 2.4)) - 0.5; if (length(g) < 0.09) return vec3(1.7, 1.25, 0.7); return vec3(0.3, 0.24, 0.22) * (fract(c.y / 1.2) < 0.06 ? 0.7 : 1.0); }
  if (st < C_girders) { if (abs(fract(c.x / 2.0) - 0.5) < 0.07 && fract(c.y / 1.6) < 0.8) return vec3(1.45, 1.45, 1.4); return vec3(0.86, 0.86, 0.84) * (fract(c.x / 0.6) < 0.03 || fract(c.y / 0.6) < 0.03 ? 0.9 : 1.0); }
  if (st < C_chandelier) {
    vec2 g = fract(c / 4.0) - 0.5;
    if (length(g) < 0.09) return vec3(1.6, 1.55, 1.4);
    if (fract(c.y / 3.0) < 0.07 || fract(c.x / 0.8) < 0.04 && fract(c.y / 3.0) < 0.5) return vec3(0.38, 0.4, 0.46);
    return vec3(0.62, 0.64, 0.7);
  }
  if (st < C_track) {
    vec2 g = fract(c / 3.6) - 0.5;
    float r = length(g);
    if (r < 0.16) return vec3(1.7, 1.5, 1.1) * (fract(atan(g.y, g.x) * 2.0) < 0.5 ? 1.0 : 0.85);
    if (abs(r - 0.42) < 0.03) return vec3(0.95, 0.8, 0.5);
    return vec3(0.93, 0.88, 0.8) * (abs(fract(c.x / 3.6) - 0.5) < 0.006 || abs(fract(c.y / 3.6) - 0.5) < 0.006 ? 0.85 : 1.0);
  }
  if (st < C_disco) {
    float tr = abs(fract(c.y / 2.0) - 0.5);
    if (tr < 0.02) return vec3(0.12);
    if (tr < 0.09 && fract(c.x / 1.2) < 0.18) return vec3(1.6, 1.5, 1.3);
    return vec3(0.95, 0.94, 0.92);
  }
  if (st < C_ducts) {
    vec2 m = vec2(sin(bTm * 0.9), cos(bTm * 0.7)) * 1.5;
    for (int i = 0; i < 3; i++) { vec2 cc = vec2(bW * (0.25 + 0.25 * float(i)), bD * 0.5) + m * (float(i) - 1.0); if (length(c - cc) < 0.5) { bGlow = 1.0; return 0.6 + 0.6 * cos(6.2832 * (float(i) * 0.33 + bTm * 0.1 + vec3(0.0, 0.33, 0.67))); } }
    return vec3(0.08, 0.07, 0.1);
  }
  if (st < C_skylight) {
    if (abs(fract(c.y / 3.0) - 0.5) < 0.12) return vec3(0.75, 0.76, 0.8) * (fract(c.x * 2.0) < 0.5 ? 1.0 : 0.9);
    if (length(fract(c / 3.0) - vec2(0.5, 0.15)) < 0.06) return vec3(1.5, 1.4, 1.2);
    return vec3(0.3, 0.3, 0.34) * (fract(c.x / 1.5) < 0.04 ? 0.6 : 1.0);
  }
  // glass overhead: sky by day, dark at night, with its frames
  vec2 f = fract(c / vec2(1.5, 2.0));
  if (f.x < 0.05 || f.y < 0.04) return vec3(0.3, 0.32, 0.4);
  return mix(vec3(0.75, 0.88, 1.15), vec3(0.08, 0.1, 0.22), uRoomNight) * (f.x + f.y > 1.4 ? 1.08 : 1.0);
}
// how much a ceiling's lights brighten the floor below
float bigPool(float st, vec2 c) {
  if (st < C_bulbs) return 1.0 - smoothstep(0.2, 1.2, length(fract(c / 3.0) - 0.5) * 3.0);
  if (st < C_strips) return 1.0 - smoothstep(0.1, 0.9, length((fract(c / vec2(2.0, 2.4)) - 0.5) * vec2(2.0, 2.4)));
  if (st < C_girders) return 1.0 - smoothstep(0.2, 0.8, abs(fract(c.x / 2.0) - 0.5) * 2.0);
  if (st < C_chandelier) return 1.0 - smoothstep(0.3, 1.8, length(fract(c / 4.0) - 0.5) * 4.0);
  if (st < C_track) return 1.0 - smoothstep(0.4, 1.8, length(fract(c / 3.6) - 0.5) * 3.6);
  if (st < C_disco) return 1.0 - smoothstep(0.1, 0.9, length((fract(c / vec2(1.2, 2.0)) - vec2(0.09, 0.5)) * vec2(1.2, 2.0)));
  if (st < C_ducts) return 0.0;
  if (st < C_skylight) return 1.0 - smoothstep(0.2, 1.4, length((fract(c / 3.0) - vec2(0.5, 0.15)) * 3.0));
  return 1.0 - uRoomNight;
}
`;

// ---- what stands against the back wall: rgb and whether it's there ----------------------------
export const BIG_BACK = /* glsl */ `
vec4 bigBack(float st, vec2 q) {
  float W = bW, H = bHt, cx = W * 0.5;
  vec4 o = vec4(0.0);
  if (st < B_lifts) return o;
  if (st < B_serving) { // two lifts, their lights, the company's name
    for (int i = 0; i < 2; i++) {
      float lx = W * (0.3 + 0.4 * float(i));
      if (abs(q.x - lx) < 0.62 && q.y < 2.4) return vec4(abs(q.x - lx) < 0.02 ? vec3(0.3) : abs(q.x - lx) > 0.56 ? vec3(0.5, 0.5, 0.55) : vec3(0.72, 0.74, 0.8), 1.0);
      if (abs(q.x - lx) < 0.3 && abs(q.y - 2.6) < 0.08) { bGlow = 1.0; return vec4(1.0, 0.7, 0.3, 1.0); }
    }
    float sy = min(4.5, H - 0.9);
    if (H > 4.0 && abs(q.x - cx) < 2.6 && abs(q.y - sy) < 0.4) return vec4(bAcc * (scrawl(q, vec2(cx - 2.3, sy - 0.2), vec2(cx + 2.3, sy + 0.2), 1.0, bH) > 0.5 ? 0.45 : 1.0), 1.0);
    return o;
  }
  if (st < B_board) { // the serving counter under its sneeze guard, the menu board, the cooks
    if (q.x > 1.0 && q.x < W - 1.0) {
      if (q.y < 0.92) return vec4(fract(q.x / 1.2) < 0.03 ? vec3(0.45, 0.47, 0.52) : vec3(0.68, 0.7, 0.75), 1.0);
      if (q.y < 1.02) return vec4(roomPal(rh(vec2(floor(q.x / 0.5), 3.0))) * 0.9, 1.0);
      vec4 p = personD(q, W * 0.35 + sin(bTm * 0.3 + bH * 9.0) * 1.5, 0.0, 1.0, 0.0, 0.93, 1.02, 0.0);
      if (p.a > 0.5) return pPost(p, 1.0, 0.92);
      if (q.y < 1.4 && fract(q.x / 1.2) > 0.04) return vec4(0.75, 0.88, 0.95, 1.0);
    }
    if (abs(q.x - cx) < 2.4 && abs(q.y - 2.2) < 0.45) return vec4(scrawl(q, vec2(cx - 2.2, 1.85), vec2(cx + 2.2, 2.55), 5.0, 2.0) > 0.5 ? vec3(0.95, 0.95, 0.85) : vec3(0.15, 0.25, 0.2), 1.0);
    return o;
  }
  if (st < B_hoop) { // the board, a clock, the alphabet along the top
    if (q.x > 0.9 && q.x < W - 0.9 && q.y > 0.85 && q.y < 2.15) {
      if (q.y < 0.92 || q.y > 2.08 || q.x < 0.97 || q.x > W - 0.97) return vec4(0.55, 0.38, 0.25, 1.0);
      vec2 r = q - vec2(1.3, 1.6);
      return vec4((abs(r.y - 0.12 * sin(r.x * 7.0 + bH * 9.0)) < 0.018 && r.x > 0.0 && r.x < 2.2) || scrawl(q, vec2(1.4, 0.95), vec2(W - 1.4, 1.35), 2.0, bH * 5.0) > 0.5 ? vec3(0.92) : vec3(0.14, 0.28, 0.22), 1.0);
    }
    float cl = length(q - vec2(W - 0.55, 2.55));
    if (cl < 0.2) return vec4(cl < 0.17 ? (abs(q.x - W + 0.55) < 0.01 && q.y > 2.55 ? vec3(0.1) : vec3(0.97)) : vec3(0.2), 1.0);
    if (q.y > 2.3 && q.y < 2.62 && q.x < W - 1.0) return vec4(roomPal(fract(floor(q.x / 0.36) * 0.17)), 1.0);
    return o;
  }
  if (st < B_bar) { // a hoop, the wall bars, mats
    vec2 b = abs(q - vec2(cx, 3.25));
    if (b.x < 0.24 && abs(q.y - 3.0) < 0.03) return vec4(0.95, 0.45, 0.15, 1.0);
    if (b.x < 0.9 && abs(q.y - 3.5) < 0.6) return vec4(b.x < 0.3 && b.y < 0.22 && (b.x > 0.26 || b.y > 0.18) ? vec3(0.95, 0.45, 0.15) : vec3(0.97), 1.0);
    if (q.x < 2.6 && q.y < 2.8 && (fract(q.x / 0.65) < 0.08 || fract(q.y / 0.3) < 0.12)) return vec4(0.75, 0.55, 0.35, 1.0);
    if (q.y < 1.8) return vec4(mix(bAcc, bAcc * 0.8, step(0.5, fract(q.x))), 1.0);
    return o;
  }
  if (st < B_keys) { // the bar: counter, taps, bottles on lit shelves, a mirror, the barman
    float x0 = W * 0.3;
    if (q.x < x0) {
      vec2 fr = vec2(abs(fract(q.x / 2.0) - 0.5) * 2.0, abs(q.y - 1.75));
      if (fr.x < 0.44 && fr.y < 0.35) return vec4(fr.x > 0.38 || fr.y > 0.3 ? vec3(0.8, 0.65, 0.3) : roomPal(fract(floor(q.x / 2.0) * 0.37 + bH)), 1.0);
      return o;
    }
    if (q.y < 1.1) return vec4(q.y > 1.04 ? vec3(0.25, 0.15, 0.1) : vec3(0.4, 0.24, 0.15) * (fract(q.x / 0.8) < 0.04 ? 0.7 : 1.0), 1.0);
    if (q.y < 1.35 && abs(fract(q.x / 0.5) - 0.5) < 0.05) return vec4(0.85, 0.85, 0.9, 1.0);
    vec4 p = personD(q, x0 + (W - x0) * (0.5 + 0.4 * sin(bTm * 0.21 + bH * 7.0)), 0.0, 1.0, 0.0, 0.41, 1.1, 0.0);
    if (p.a > 0.5) return p;
    if (q.y > 1.4 && q.y < 2.5) {
      float fy = fract((q.y - 1.4) / 0.55), hb = rh(vec2(floor(q.x / 0.16), floor((q.y - 1.4) / 0.55)));
      if (fy < 0.07) { bGlow = 0.5; return vec4(1.0, 0.85, 0.6, 1.0); }
      if (fy < 0.45 + 0.4 * hb && abs(fract(q.x / 0.16) - 0.5) < 0.28 - step(0.35 + 0.3 * hb, fy) * 0.18) { bGlow = 0.35; return vec4(mix(vec3(0.3, 0.7, 0.35), vec3(0.9, 0.6, 0.2), hb), 1.0); }
      return vec4(0.56, 0.5, 0.42, 1.0);
    }
    return o;
  }
  if (st < B_tellers) { // reception: the key wall, clocks for the world's cities, the hotel's name
    if (abs(q.x - cx) < 2.0 && q.y > 1.3 && q.y < 2.3) { vec2 f = fract((q - vec2(cx - 2.0, 1.3)) / vec2(0.25, 0.2)); return vec4(f.x < 0.1 || f.y < 0.12 ? vec3(0.4, 0.26, 0.16) : (rh(floor(q / vec2(0.25, 0.2))) < 0.3 ? vec3(0.85, 0.75, 0.4) : vec3(0.22, 0.14, 0.1)), 1.0); }
    for (int i = 0; i < 4; i++) { float lx = cx - 1.5 + float(i); float d = length(q - vec2(lx, 2.75)); if (d < 0.16) return vec4(d < 0.13 ? (abs(q.x - lx) < 0.012 && q.y > 2.75 ? vec3(0.1) : vec3(0.97, 0.95, 0.88)) : vec3(0.7, 0.55, 0.25), 1.0); }
    if (H > 3.6 && abs(q.x - cx) < 2.4 && abs(q.y - 3.35) < 0.22) return vec4(scrawl(q, vec2(cx - 2.2, 3.2), vec2(cx + 2.2, 3.5), 1.0, 4.0) > 0.5 ? vec3(0.9, 0.78, 0.4) : bAcc, 1.0);
    return o;
  }
  if (st < B_screen) { // tellers behind glass, a number over each window
    if (q.x > 0.6 && q.x < W - 0.6) {
      float s = fract((q.x - 0.6) / 1.8), n = floor((q.x - 0.6) / 1.8);
      if (q.y < 1.1) return vec4(q.y > 1.03 ? vec3(0.95, 0.93, 0.9) : vec3(0.5, 0.36, 0.26) * (s < 0.02 ? 0.7 : 1.0), 1.0);
      if (rh(vec2(n, 4.0) + bH) < 0.7) { vec4 p = sitter(q, 0.6 + (n + 0.5) * 1.8, rh(vec2(n, 9.0) + bH), 1.1, 0.0); if (p.a > 0.5) return pPost(p, 1.0, 0.85); }
      if (q.y < 2.2) return vec4(s < 0.03 ? vec3(0.6, 0.6, 0.62) : vec3(0.78, 0.88, 0.92), 1.0);
      if (abs(q.y - 2.4) < 0.1 && abs(s - 0.5) < 0.1) { bGlow = 1.0; return vec4(bAcc * 1.3, 1.0); }
    }
    return o;
  }
  if (st < B_stage) { // the screen and whatever is showing, drapes either side
    if (q.x > 0.7 && q.x < W - 0.7 && q.y > 1.0 && q.y < H - 0.4) {
      vec2 u = (q - vec2(0.7, 1.0)) / vec2(W - 1.4, H - 1.4);
      float sc = floor(bTm / 6.0 + bH * 10.0);
      vec3 a = 0.5 + 0.45 * cos(6.2832 * (rh(vec2(sc, 1.0)) + vec3(0.0, 0.33, 0.67)));
      vec3 b = 0.5 + 0.45 * cos(6.2832 * (rh(vec2(sc, 2.0)) + vec3(0.0, 0.33, 0.67)));
      vec3 c = mix(a, b, step(0.45 + 0.1 * sin(bTm * 0.5), u.y));
      if (length((u - vec2(0.5 + 0.2 * sin(bTm * 0.4), 0.4)) * vec2(2.0, 1.0)) < 0.18) c = vec3(0.1);
      bGlow = 1.0; return vec4(c * 1.1, 1.0);
    }
    if (q.x < 0.7 || q.x > W - 0.7) return vec4(bAcc * (0.7 + 0.3 * sin(q.x * 25.0)), 1.0);
    return o;
  }
  if (st < B_departures) { // a stage, its drapes and a spotlight, someone on it
    if (q.y < 0.9) return vec4(q.y > 0.85 ? vec3(0.2) : vec3(0.35, 0.22, 0.14) * (fract(q.x / 0.3) < 0.05 ? 0.8 : 1.0), 1.0);
    if (q.x < 1.0 || q.x > W - 1.0 || q.y > H - 0.6) return vec4(bAcc * (0.65 + 0.35 * sin(q.x * 22.0)), 1.0);
    float sp = cx + sin(bTm * 0.2 + bH * 8.0) * W * 0.25;
    vec4 p = personD(q, sp, 0.9, 1.0, sin(bTm * 3.0) * 0.4, bH, -1.0, 0.0);
    if (p.a > 0.5) return pPost(p, 1.0, 1.15);
    if (rh(vec2(bH, 3.0)) < 0.5) { if (abs(q.x - cx + 1.8) < 0.25 && q.y < 2.0 && q.y > 0.9) return vec4(0.4, 0.28, 0.18, 1.0); }
    float spot = 1.0 - smoothstep(0.6, 1.2, length(q - vec2(sp, 1.9)));
    return vec4(mix(bAcc * 0.4, vec3(1.0, 0.92, 0.7), spot * 0.6), 1.0);
  }
  if (st < B_aisleSigns) { // the departures board and the clock over it
    if (abs(q.x - cx) < 3.0 && q.y > 2.2 && q.y < 3.6) {
      if (abs(q.x - cx) > 2.92 || q.y < 2.26 || q.y > 3.54) return vec4(0.2, 0.2, 0.24, 1.0);
      vec2 u = (q - vec2(cx - 2.9, 2.26)) / vec2(5.8, 1.28);
      float row = floor(u.y * 7.0), on = scrawl(q, vec2(cx - 2.8, 2.3), vec2(cx + 2.8, 3.5), 7.0, row * 0.0 + floor(bTm / 9.0 + row * 0.13));
      bGlow = on; return vec4(on > 0.5 ? vec3(1.0, 0.72, 0.2) : vec3(0.06, 0.06, 0.08), 1.0);
    }
    float d = length(q - vec2(cx, 4.3));
    if (H > 5.0 && d < 0.5) return vec4(d < 0.45 ? (abs(dot(normalize(q - vec2(cx, 4.3)), vec2(sin(bTm * 0.1), cos(bTm * 0.1)))) > 0.995 ? vec3(0.1) : vec3(0.97)) : vec3(0.25), 1.0);
    if (q.y < 0.15) return vec4(0.3, 0.3, 0.32, 1.0);
    return o;
  }
  if (st < B_clothes) { // aisle signs hung over the shelves
    if (q.y > 2.3 && q.y < 2.75 && abs(fract(q.x / 3.0) - 0.5) < 0.3) return vec4(scrawl(q, vec2(floor(q.x / 3.0) * 3.0 + 0.7, 2.4), vec2(floor(q.x / 3.0) * 3.0 + 2.3, 2.65), 1.0, floor(q.x / 3.0)) > 0.5 ? vec3(1.0) : bAcc, 1.0);
    return o;
  }
  if (st < B_paintings) { // a rail of clothes along the wall, folded stacks in cubbies above
    if (q.y > 2.0 && q.y < 2.9 && q.x > 0.3 && q.x < W - 0.3) { vec2 f = fract(q / vec2(0.6, 0.45)); if (f.x < 0.06 || f.y < 0.08) return vec4(0.9, 0.88, 0.85, 1.0); return vec4(f.y < 0.6 ? roomPal(rh(floor(q / vec2(0.6, 0.45)))) * (fract(f.y * 6.0) < 0.2 ? 0.8 : 1.0) : vec3(0.95), 1.0); }
    if (abs(q.y - 1.65) < 0.02 && q.x > 0.3 && q.x < W - 0.3) return vec4(0.7, 0.7, 0.75, 1.0);
    float g = floor(q.x / 0.14), gh = rh(vec2(g, 5.0) + bH);
    if (q.y < 1.62 && q.y > 1.62 - 0.55 - gh * 0.4 && fract(q.x / 0.14) > 0.12 && q.x > 0.4 && q.x < W - 0.4) return vec4(roomPal(fract(gh * 7.0)) * mix(0.55, 0.95, fract(gh * 13.0)), 1.0);
    return o;
  }
  if (st < B_kitchen) { // pictures on the wall, lit from above
    float n = floor(q.x / 2.4), ph = rh(vec2(n, 7.0) + bH);
    vec2 c = vec2((n + 0.5) * 2.4, 1.7), hs = vec2(0.4 + 0.4 * ph, 0.35 + 0.35 * fract(ph * 7.0));
    vec2 d = abs(q - c);
    if (d.x < hs.x && d.y < hs.y) {
      if (d.x > hs.x - 0.07 || d.y > hs.y - 0.07) return vec4(0.78, 0.6, 0.25, 1.0);
      vec2 u = (q - c + hs) / (2.0 * hs);
      float kind = fract(ph * 3.0);
      vec3 col = kind < 0.33 ? (u.y < 0.4 + 0.08 * sin(u.x * 9.0 + ph * 5.0) ? vec3(0.3, 0.55, 0.3) : length(u - vec2(0.7, 0.75)) < 0.1 ? vec3(1.0, 0.85, 0.3) : vec3(0.55, 0.75, 0.95))
        : kind < 0.66 ? roomPal(floor(u.x * 3.0 + u.y * 2.0) * 0.21 + ph)
        : (length((u - vec2(0.5, 0.55)) * vec2(1.4, 1.0)) < 0.25 ? vec3(0.9, 0.72, 0.58) : vec3(0.25, 0.2, 0.3));
      return vec4(col, 1.0);
    }
    if (d.x < hs.x && abs(q.y - c.y - hs.y - 0.25) < 0.04) { bGlow = 0.6; return vec4(0.25, 0.25, 0.25, 1.0); }
    return o;
  }
  if (st < B_menuBox) { // the kitchen pass: chefs in whites under the heat lamps
    if (abs(q.x - cx) < 2.5 && q.y > 0.95 && q.y < 2.1) {
      if (q.y < 1.08) return vec4(0.8, 0.82, 0.86, 1.0);
      if (q.y > 1.92) { bGlow = 1.0; return vec4(1.0, 0.55, 0.2, 1.0); }
      if (q.y < 1.13 && abs(fract(q.x / 0.6) - 0.5) < 0.3) return vec4(0.96, 0.96, 0.94, 1.0);
      for (int i = 0; i < 2; i++) {
        vec4 p = personD(q, cx + (float(i) - 0.5) * 2.0 + sin(bTm * 0.5 + float(i) * 3.0) * 0.6, 0.0, 1.0, 0.0, 0.93 + float(i) * 0.01, 1.08, 0.0);
        if (p.a > 0.5) return pPost(p, 2.0, 0.4);
        if (box2(q, vec2(cx + (float(i) - 0.5) * 2.0 + sin(bTm * 0.5 + float(i) * 3.0) * 0.6 - 0.1, 1.72), vec2(cx + (float(i) - 0.5) * 2.0 + sin(bTm * 0.5 + float(i) * 3.0) * 0.6 + 0.1, 1.92)) > 0.5) return vec4(0.97, 0.97, 0.97, 1.0);
      }
      return vec4(0.55, 0.57, 0.6, 1.0);
    }
    return o;
  }
  if (st < B_dj) { // the counter, the lit menu over it, the crew in caps
    if (q.x > 0.8 && q.x < W - 0.8) {
      if (q.y < 1.05) return vec4(q.y > 0.98 ? vec3(0.8) : bAcc * 0.9, 1.0);
      vec4 p = personD(q, W * 0.5 + sin(bTm * 0.4 + bH * 5.0) * W * 0.3, 0.0, 1.0, 0.0, 0.2, 1.05, 0.0);
      if (p.a > 0.5) return pPost(p, 3.0, 0.5);
      if (q.y > 2.0 && q.y < 2.75) {
        float n = floor((q.x - 0.8) / 1.6); vec2 u = vec2(fract((q.x - 0.8) / 1.6), (q.y - 2.0) / 0.75);
        if (u.x < 0.05) return vec4(0.15, 0.15, 0.18, 1.0);
        bGlow = 1.0;
        float bun = length((u - vec2(0.5, 0.45)) * vec2(1.6, 3.2));
        vec3 c = bun < 0.5 ? (abs(u.y - 0.45) < 0.05 ? vec3(0.45, 0.25, 0.15) : abs(u.y - 0.53) < 0.03 ? vec3(0.4, 0.75, 0.3) : vec3(0.95, 0.7, 0.35)) : u.y < 0.2 ? vec3(1.0) : mix(vec3(1.0, 0.9, 0.5), bAcc, step(0.5, fract(n * 0.5)));
        return vec4(c, 1.0);
      }
    }
    return o;
  }
  if (st < B_tvWall) { // the DJ behind the decks, speaker stacks, lights behind
    if (abs(q.x - cx) < 1.5 && q.y < 1.15) return vec4(abs(q.y - 1.0) < 0.04 ? bAcc * 1.5 : vec3(0.08, 0.08, 0.1), 1.0);
    figArms = step(0.5, fract(bTm * 0.5));
    vec4 p = personD(q, cx + sin(bTm * 1.3) * 0.2, abs(sin(bTm * 4.0)) * 0.06, 1.0, 0.0, 0.6, 1.15, 0.0);
    figArms = 0.0;
    if (p.a > 0.5) return p;
    for (int i = 0; i < 2; i++) { float sx = i == 0 ? 1.0 : W - 1.0; if (abs(q.x - sx) < 0.55 && q.y < 2.2) return vec4(length(vec2(q.x - sx, fract(q.y / 0.73) * 0.73 - 0.36)) < 0.22 ? vec3(0.25) : vec3(0.06), 1.0); }
    if (abs(q.x - cx) < 2.5 && q.y > 1.6 && q.y < 3.0) { bGlow = 1.0; float b = step(0.5, fract(q.x * 2.0 + bTm * 3.0)) * step(0.5, fract(q.y * 2.0 - bTm * 2.0)); return vec4(mix(bAcc, vec3(0.3, 0.9, 1.0), b), 1.0); }
    return o;
  }
  if (st < B_fireplace) { // screens on the wall, all showing something, phones on a shelf below
    if (q.x > 0.5 && q.x < W - 0.5 && q.y > 1.0 && q.y < 2.65) {
      vec2 f = fract((q - vec2(0.5, 1.0)) / vec2(1.0, 0.55));
      if (f.x < 0.08 || f.y < 0.1) return vec4(0.15, 0.15, 0.17, 1.0);
      vec2 n = floor((q - vec2(0.5, 1.0)) / vec2(1.0, 0.55));
      bGlow = 1.0;
      return vec4(0.5 + 0.45 * cos(6.2832 * (rh(n) + f.x * 0.3 + bTm * 0.05 + vec3(0.0, 0.33, 0.67))), 1.0);
    }
    if (abs(q.y - 0.9) < 0.03 && q.x > 0.5 && q.x < W - 0.5) return vec4(0.9, 0.9, 0.92, 1.0);
    return o;
  }
  if (st < B_lockers) { // the fireplace, a fire in it, a portrait over the mantel
    if (abs(q.x - cx) < 1.0 && q.y < 1.25) {
      if (q.y > 1.12) return vec4(0.85, 0.82, 0.76, 1.0);
      if (abs(q.x - cx) < 0.6 && q.y < 0.85) {
        float fl = (0.85 - q.y) * (1.0 + 0.3 * sin(q.x * 20.0 + bTm * 9.0)) - abs(q.x - cx) * 0.9;
        if (fl > 0.3) { bGlow = 1.0; return vec4(mix(vec3(1.0, 0.4, 0.1), vec3(1.0, 0.85, 0.35), smoothstep(0.3, 0.6, fl)), 1.0); }
        return vec4(0.1, 0.08, 0.08, 1.0);
      }
      return vec4(0.7, 0.66, 0.6, 1.0);
    }
    vec2 d = abs(q - vec2(cx, 1.95));
    if (d.x < 0.45 && d.y < 0.55) return vec4(d.x > 0.39 || d.y > 0.49 ? vec3(0.78, 0.6, 0.25) : length((q - vec2(cx, 2.05)) * vec2(1.3, 1.0)) < 0.22 ? vec3(0.9, 0.75, 0.62) : vec3(0.2, 0.25, 0.22), 1.0);
    return o;
  }
  if (st < B_machines) { // a row of lockers
    if (q.y < 2.0 && q.x > 0.3 && q.x < W - 0.3) { vec2 f = fract(q / vec2(0.4, 1.0)); vec3 c = bAcc * 0.8; if (f.x < 0.04) c *= 0.6; if (abs(f.y - 0.85) < 0.08 && fract(f.y * 30.0) < 0.5 && abs(f.x - 0.5) < 0.3) c *= 0.7; if (abs(f.x - 0.85) < 0.04 && abs(f.y - 0.5) < 0.06) c = vec3(0.8); return vec4(c, 1.0); }
    return o;
  }
  if (st < B_cross) { // machines along the wall, pipes over them, hazard stripes along the floor
    if (q.y < 0.16) return vec4(fract((q.x + q.y) * 2.5) < 0.5 ? vec3(0.95, 0.8, 0.15) : vec3(0.1), 1.0);
    if (abs(q.y - 2.9) < 0.12 || abs(q.y - 3.2) < 0.06) return vec4(vec3(0.55, 0.6, 0.65) * (abs(q.y - 2.9) < 0.04 ? 1.2 : 1.0), 1.0);
    float n = floor(q.x / 3.0), s = fract(q.x / 3.0) * 3.0;
    if (s > 0.3 && s < 2.6 && q.y < 2.2 - rh(vec2(n, 2.0)) * 0.6) {
      if (length(vec2(s - 0.9, q.y - 1.3)) < 0.14) return vec4(0.95, 0.95, 0.9, 1.0);
      if (abs(s - 2.0) < 0.08 && abs(q.y - 1.3) < 0.08) { bGlow = step(0.5, fract(bTm * 0.7 + n * 0.3)); return vec4(bGlow > 0.5 ? vec3(1.0, 0.3, 0.2) : vec3(0.3, 0.1, 0.1), 1.0); }
      return vec4(mix(bPaint * 0.6, bAcc, 0.35) * (fract(q.y / 0.5) < 0.03 ? 0.7 : 1.0), 1.0);
    }
    return o;
  }
  if (st < B_washers) { // the counter, a green cross lit over it, shelves of packets behind
    if (abs(q.x - cx) < 2.0 && q.y < 1.0) return vec4(q.y > 0.94 ? vec3(0.95) : bAcc * 0.7, 1.0);
    vec4 p = personD(q, cx + 0.5, 0.0, 1.0, 0.0, 0.95, 1.0, 0.0);
    if (p.a > 0.5) return pPost(p, 2.0, 0.45);
    vec2 cr = abs(q - vec2(cx, 2.45));
    if ((cr.x < 0.32 && cr.y < 0.11) || (cr.x < 0.11 && cr.y < 0.32)) { bGlow = 1.0; return vec4(bAcc * 1.3, 1.0); }
    vec4 g = goods(q - vec2(0.0, 1.0), 0.4, 0.95, 7.0);
    if (g.a > 0.5 && abs(q.x - cx) > 0.6) return g;
    return o;
  }
  if (st < B_bread) { // dryers along the wall, the washing turning in them
    if (q.y > 0.1 && q.y < 1.9 && q.x > 0.4 && q.x < W - 0.4) {
      vec2 n = floor((q - vec2(0.4, 0.1)) / vec2(0.75, 0.9)), f = fract((q - vec2(0.4, 0.1)) / vec2(0.75, 0.9));
      vec2 c = (f - vec2(0.5, 0.45)) * vec2(0.75, 0.9);
      float d = length(c);
      if (f.x < 0.04 || f.y < 0.03) return vec4(0.55, 0.57, 0.6, 1.0);
      if (d < 0.24) {
        if (d > 0.2) return vec4(0.6, 0.62, 0.68, 1.0);
        if (rh(n + bH) < 0.6) { float a = atan(c.y, c.x) + bTm * 6.0; return vec4(roomPal(fract(floor(a / 1.57) * 0.25 + rh(n))) * (d < 0.12 ? 0.6 : 0.9), 1.0); }
        return vec4(0.25, 0.32, 0.45, 1.0);
      }
      if (f.y > 0.88 && abs(f.x - 0.2) < 0.08) { bGlow = 1.0; return vec4(0.4, 1.0, 0.5, 1.0); }
      return vec4(0.95, 0.95, 0.96, 1.0);
    }
    return o;
  }
  if (st < B_conveyor) { // loaves in baskets, the glass case of pastries, the baker
    if (q.y < 1.0 && q.x > 0.6 && q.x < W - 0.6) {
      if (q.y > 0.55 && q.y < 0.97) { if (q.y < 0.62) return vec4(0.95, 0.92, 0.86, 1.0); float p = rh(floor(q * vec2(6.0, 8.0))); if (length(fract(q * vec2(6.0, 8.0)) - 0.5) < 0.32) { bGlow = 0.3; return vec4(mix(vec3(0.85, 0.55, 0.3), roomPal(p), step(0.6, p)), 1.0); } return vec4(0.9, 0.95, 1.0, 1.0); }
      return vec4(0.55, 0.38, 0.25, 1.0);
    }
    vec4 p = personD(q, cx + sin(bTm * 0.3) * 1.5, 0.0, 1.0, 0.0, 0.95, 1.0, 0.0);
    if (p.a > 0.5) return pPost(p, 2.0, 0.4);
    if (q.y > 1.2 && q.y < 2.5 && q.x > 0.5 && q.x < W - 0.5) {
      float fy = fract((q.y - 1.2) / 0.43);
      if (fy < 0.1) return vec4(0.5, 0.33, 0.2, 1.0);
      vec2 l = vec2(fract(q.x / 0.42) - 0.5, fy - 0.4);
      if (length(l * vec2(1.0, 1.4)) < 0.36) return vec4(mix(vec3(0.82, 0.55, 0.28), vec3(0.65, 0.4, 0.2), rh(floor(q / vec2(0.42, 0.43)))), 1.0);
      return vec4(0.7, 0.55, 0.35, 1.0);
    }
    return o;
  }
  if (st < B_neon) { // the sushi belt going round, the chef behind it, a cloth over the door
    if (q.y < 0.95) return vec4(q.y > 0.88 ? vec3(0.75, 0.6, 0.4) : vec3(0.5, 0.33, 0.22), 1.0);
    if (q.y < 1.1) {
      float x = q.x + bTm * 0.25, n = floor(x / 0.45);
      if (length(vec2(fract(x / 0.45) - 0.5, (q.y - 1.0) * 3.0)) < 0.3 && rh(vec2(n, 1.0)) < 0.7) return vec4(fract(x / 0.45) < 0.35 || fract(x / 0.45) > 0.65 ? roomPal(rh(vec2(n, 2.0))) : vec3(0.96), 1.0);
      return vec4(0.7, 0.72, 0.76, 1.0);
    }
    vec4 p = personD(q, cx + sin(bTm * 0.25) * 2.0, 0.0, 1.0, 0.0, 0.94, 1.1, 0.0);
    if (p.a > 0.5) return pPost(p, 2.0, 0.4);
    if (q.y > 2.2 && q.y < 2.8 && abs(q.x - W * 0.15) < 0.6) return vec4(fract(q.x / 0.3) < 0.08 ? vec3(0.9) : bAcc, 1.0);
    return o;
  }
  if (st < B_sign) { // a neon sign, glowing
    vec2 u = q - vec2(cx, 2.3);
    float w = abs(u.y - 0.15 * sin(u.x * 5.0 + bH * 9.0)), r = abs(length(u - vec2(-1.2, 0.0)) - 0.25);
    if (abs(u.x) < 1.6 && min(w, r) < 0.035) { bGlow = 1.0; return vec4(bAcc * 1.6 + 0.3, 1.0); }
    if (abs(u.x) < 1.6 && min(w, r) < 0.1) return vec4(mix(bPaint, bAcc, 0.4), 1.0);
    return o;
  }
  if (st < B_coffee) { // the name on a band across the back
    float sy = min(H - 0.8, 2.8);
    if (abs(q.y - sy) < 0.32 && abs(q.x - cx) < min(3.0, W * 0.4)) { bGlow = 0.6; return vec4(scrawl(q, vec2(cx - 2.6, sy - 0.18), vec2(cx + 2.6, sy + 0.18), 1.0, bH * 3.0) > 0.5 ? vec3(1.0) : bAcc, 1.0); }
    return o;
  }
  if (st < B_poolClock) { // the espresso counter: the machine, the case of cakes, the board, the barista
    if (q.x > 0.6 && q.x < W * 0.7) {
      if (q.y < 1.0) {
        if (q.x > W * 0.45 && q.y > 0.6) { bGlow = 0.4; return vec4(length(fract(q * vec2(5.0, 6.0)) - 0.5) < 0.3 ? roomPal(rh(floor(q * vec2(5.0, 6.0)))) : vec3(0.95, 0.95, 1.0), 1.0); }
        return vec4(q.y > 0.95 ? vec3(0.3, 0.22, 0.16) : vec3(0.55, 0.38, 0.25), 1.0);
      }
      if (q.x < 1.6 && q.y < 1.45) return vec4(q.y > 1.4 ? vec3(0.4) : vec3(0.8, 0.82, 0.86) * (abs(q.x - 1.1) < 0.04 ? 0.6 : 1.0), 1.0);
      if (q.x < 1.6 && q.y < 1.6 + 0.2 * fract(bTm) && abs(q.x - 1.1 + 0.05 * sin(q.y * 20.0 + bTm * 4.0)) < 0.03) return vec4(0.95, 0.95, 0.95, 1.0);
      vec4 p = personD(q, W * 0.35 + sin(bTm * 0.35) * 0.8, 0.0, 1.0, 0.0, 0.31, 1.0, 0.0);
      if (p.a > 0.5) return p;
      if (q.y > 1.8 && q.y < 2.6) return vec4(scrawl(q, vec2(0.8, 1.9), vec2(W * 0.68, 2.5), 4.0, 6.0) > 0.5 ? vec3(0.95) : vec3(0.14, 0.16, 0.15), 1.0);
    }
    return o;
  }
  if (st < B_racks) { // a big clock, bunting across
    float d = length(q - vec2(cx, 2.4));
    if (d < 0.5) return vec4(d < 0.44 ? (abs(dot(normalize(q - vec2(cx, 2.4)), vec2(sin(bTm), cos(bTm)))) > 0.995 ? vec3(0.9, 0.1, 0.1) : vec3(0.97)) : vec3(0.2), 1.0);
    float by = H - 0.7 - 0.25 * (1.0 - pow(abs(fract(q.x / 4.0) * 2.0 - 1.0), 2.0));
    if (q.y < by && q.y > by - 0.3 && fract(q.x / 0.4) < 0.75 - (by - q.y) * 2.5) return vec4(roomPal(fract(floor(q.x / 0.4) * 0.29)), 1.0);
    return o;
  }
  if (st < B_mural) { // racking against the wall, loaded
    float s = fract(q.x / 2.7);
    if (s < 0.04 || q.y > H - 0.6) return s < 0.04 ? vec4(bAcc, 1.0) : o;
    float l = fract(q.y / 1.5);
    if (l < 0.07) return vec4(bAcc * 0.9, 1.0);
    if (l < 0.12) return vec4(0.6, 0.45, 0.3, 1.0);
    if (l < 0.75 && rh(floor(q / vec2(0.9, 1.5)) + bH) < 0.75) return vec4(mix(vec3(0.78, 0.6, 0.4), vec3(0.85, 0.85, 0.82), step(0.7, rh(floor(q / vec2(0.9, 1.5)) * 1.3))) * (fract(q.x / 0.45) < 0.04 ? 0.8 : 1.0), 1.0);
    return o;
  }
  // coats on pegs under the mural
  if (abs(q.y - 1.25) < 0.03 && q.x < W * 0.4) return vec4(0.6, 0.45, 0.3, 1.0);
  if (q.y < 1.25 && q.y > 0.7 && q.x < W * 0.4 && abs(fract(q.x / 0.4) - 0.5) < 0.16 - (1.25 - q.y) * 0.05) return vec4(roomPal(fract(floor(q.x / 0.4) * 0.41)), 1.0);
  return o;
}
`;

// ---- the cards: furniture, fittings and people at three depths --------------------------------
export const BIG_ROWS = /* glsl */ `
vec4 bigRow(float k, float layer, vec2 q) {
  float W = bW, tm = bTm, h = bH;
  vec4 o = vec4(0.0);
  vec3 wood = vec3(0.5, 0.34, 0.24), dark = vec3(0.16, 0.14, 0.2), chrome = vec3(0.72, 0.74, 0.8);
  float kk = rh(vec2(layer * 3.1 + k, h * 17.0));
  if (k < R_walkers) return o;
  if (k < R_longTables) { o = walkerD(q, W, kk, tm); if (o.a > 0.5 || W < 7.0) return o; return walkerD(q, W, fract(kk * 7.3 + 0.5), tm * 0.83); }
  if (k < R_desks) { // long tables and benches, children at lunch
    float x = q.x + layer * 1.3, s = mod(x, 4.0), n = floor(x / 0.75), xc = (n + 0.5) * 0.75, sc = mod(xc, 4.0);
    if (s < 0.3 || s > 3.5) return o;
    if (q.y > 0.7 && q.y < 0.76) return vec4(bAcc * 0.85, 1.0);
    if (q.y > 0.76 && q.y < 0.8 && abs(x - xc) < 0.22 && sc > 0.5 && sc < 3.3 && rh(vec2(n, layer + 9.0) + h) < 0.6) return vec4(roomPal(rh(vec2(n, layer))), 1.0);
    if (q.y > 0.4 && q.y < 0.45) return vec4(0.6, 0.62, 0.66, 1.0);
    if (q.y < 0.7 && (abs(s - 0.5) < 0.03 || abs(s - 3.3) < 0.03)) return vec4(0.4, 0.42, 0.46, 1.0);
    if (sc > 0.5 && sc < 3.3 && rh(vec2(n, layer) + h) < 0.6) return personD(q, xc - layer * 1.3, -0.2, 0.78, 0.0, rh(vec2(n, layer) * 1.7 + h), 0.76, 0.0);
    return o;
  }
  if (k < R_dining) { // rows of desks, pupils at them facing the board
    float x = q.x + layer * 0.5, n = floor(x / 1.5), s = x - n * 1.5;
    if (s < 0.25 || s > 1.25) return o;
    if (rh(vec2(n, layer) + h) < 0.75) { o = personD(q, n * 1.5 + 0.75 - layer * 0.5, -0.25, 0.8, 0.0, rh(vec2(n, layer * 3.0) + h * 1.3), 0.46, 1.0); if (o.a > 0.5) return o; }
    if (q.y > 0.68 && q.y < 0.73) return vec4(0.75, 0.6, 0.42, 1.0);
    if (q.y < 0.68 && (abs(s - 0.32) < 0.025 || abs(s - 1.18) < 0.025)) return vec4(0.45, 0.47, 0.5, 1.0);
    if (q.y > 0.42 && q.y < 0.46) return vec4(bAcc * 0.8, 1.0);
    return o;
  }
  if (k < R_reading) { // dressed tables with candles, diners either side
    float x = q.x + layer * 1.2, n = floor(x / 2.4), s = x - n * 2.4 - 1.2, sd = s < 0.0 ? -1.0 : 1.0;
    if (q.y > 0.4 && q.y < 0.78 && abs(s) < 0.5 - max(0.0, 0.76 - q.y) * 0.3) return vec4(mix(vec3(0.96, 0.95, 0.92), bAcc, step(0.5, fract(h * 3.0)) * 0.25), 1.0);
    if (abs(s) < 0.04 && q.y > 0.78 && q.y < 0.9) { bGlow = 1.0; return vec4(1.0, 0.8 + 0.1 * sin(tm * 13.0 + n), 0.45, 1.0); }
    if (abs(abs(s) - 0.28) < 0.04 && q.y > 0.78 && q.y < 0.86) return vec4(0.9, 0.92, 0.95, 1.0);
    if (abs(s) < 0.05 && q.y < 0.4) return vec4(dark, 1.0);
    if (rh(vec2(n, layer + sd) + h) < 0.7) { o = sitter(q, q.x - s + sd * 0.72, rh(vec2(n * 1.3, sd) + h), 0.0, 0.0); if (o.a > 0.5) return o; }
    float cs = abs(s) - 0.72;
    if ((abs(cs) < 0.2 && q.y > 0.42 && q.y < 0.47) || (abs(cs - 0.18) < 0.025 && q.y < 0.95) || (abs(cs + 0.18) < 0.025 && q.y < 0.45)) return vec4(0.35, 0.22, 0.15, 1.0);
    return o;
  }
  if (k < R_planters) { // reading tables under green lamps, readers
    float n = floor(q.x / 3.0), s = q.x - n * 3.0 - 1.5, sd = s < 0.0 ? -1.0 : 1.0;
    if (abs(s) < 1.2 && q.y > 0.72 && q.y < 0.78) return vec4(0.45, 0.3, 0.2, 1.0);
    if (abs(abs(s) - 1.1) < 0.03 && q.y < 0.72) return vec4(0.35, 0.22, 0.15, 1.0);
    if (q.y > 0.95 && q.y < 1.05 && abs(s) < 0.15 - (q.y - 0.95) * 0.6) { bGlow = 1.0; return vec4(0.3, 0.85, 0.45, 1.0); }
    if (abs(s) < 0.015 && q.y > 0.78 && q.y < 0.97) return vec4(0.8, 0.7, 0.3, 1.0);
    if (rh(vec2(n, sd) + h) < 0.6) return sitter(q, q.x - s + sd * 0.65, rh(vec2(n, sd * 3.0) + h), 0.78, 0.0);
    return o;
  }
  if (k < R_reception) { // planters by the doors, a bench between
    for (int i = 0; i < 2; i++) {
      float px = i == 0 ? 0.9 : W - 0.9;
      if (box2(q, vec2(px - 0.4, 0.0), vec2(px + 0.4, 0.75)) > 0.5) return vec4(0.3, 0.3, 0.34, 1.0);
      vec2 l = (q - vec2(px, 1.55)) * vec2(1.0, 0.6);
      if (length(l) < 0.62) return vec4(vec3(0.25, 0.6, 0.35) * (fract(atan(l.y, l.x) * 1.6 + length(l) * 3.0) < 0.5 ? 1.0 : 0.78), 1.0);
    }
    if (abs(q.x - W * 0.5) < 1.2 && (abs(q.y - 0.45) < 0.04 || (abs(abs(q.x - W * 0.5) - 1.0) < 0.04 && q.y < 0.45))) return vec4(0.25, 0.25, 0.28, 1.0);
    if (rh(vec2(h, 9.0)) < 0.6) return sitter(q, W * 0.5 - 0.4, h, 0.0, 0.0);
    return o;
  }
  if (k < R_bookcases) { // the reception desk and someone behind it
    float c = W * (0.5 + (fract(h * 3.0) - 0.5) * 0.3);
    if (box2(q, vec2(c - 2.2, 0.0), vec2(c + 2.2, 1.1)) > 0.5) return vec4(q.y > 1.03 ? vec3(0.95) : abs(q.y - 0.6) < 0.06 ? bAcc : vec3(0.42, 0.3, 0.24) * (fract(q.x / 0.55) < 0.03 ? 0.8 : 1.0), 1.0);
    o = personD(q, c + 0.7, 0.0, 1.0, 0.0, kk, 1.1, 0.0); if (o.a > 0.5) return o;
    o = personD(q, c - 0.9, 0.0, 1.0, 0.0, fract(kk * 3.0), 1.1, 0.0); if (o.a > 0.5 && W > 7.0) return o;
    if (abs(q.x - c - 1.6) < 0.25 && q.y > 1.1 && q.y < 1.45) { bGlow = 0.4; return vec4(0.6, 0.85, 1.0, 1.0); }
    return vec4(0.0);
  }
  if (k < R_aisle) { // free-standing bookcases
    float n = floor(q.x / 4.0), s = q.x - n * 4.0;
    if (rh(vec2(n, 5.0 + layer) + h) < 0.65 && s > 0.8 && s < 3.2 && q.y < 2.2) return vec4(q.y > 2.12 || s < 0.86 || s > 3.14 ? vec3(0.45, 0.3, 0.2) : shelf(q), 1.0);
    return crowd(q, 2.0, 0.35, layer, 0.04, 0.5);
  }
  if (k < R_checkout) { // shelving aisles end-on, shoppers with trolleys between
    float x = q.x + layer * 1.7, s = mod(x, 5.0), n = floor(x / 5.0);
    if (s < 3.6) {
      if (q.y > 1.62) return o;
      if (q.y > 1.54) return vec4(bAcc, 1.0);
      vec4 g = goods(vec2(x, q.y), 0.45, 1.54, layer);
      return g.a > 0.5 ? g : vec4(0.3, 0.3, 0.34, 1.0);
    }
    if (rh(vec2(n, layer + 2.0) + h) < 0.65) {
      float x0 = n * 5.0 + 4.3 - layer * 1.7;
      o = personD(q, x0, 0.0, 1.0, 0.0, rh(vec2(n, layer) + h * 3.0), -1.0, step(0.5, rh(vec2(n, 3.0))));
      if (o.a > 0.5) return o;
      vec2 t = q - vec2(x0 + 0.3, 0.0);
      if (t.x > 0.0 && t.x < 0.6 && t.y > 0.25 && t.y < 0.95 && (fract(t.x * 14.0) < 0.22 || fract(t.y * 14.0) < 0.22 || t.y > 0.9)) return vec4(chrome, 1.0);
      if ((abs(t.x - 0.08) < 0.05 || abs(t.x - 0.52) < 0.05) && t.y < 0.12) return vec4(dark, 1.0);
      if (t.x > 0.05 && t.x < 0.55 && t.y > 0.3 && t.y < 0.85 && rh(floor(t * 8.0) + n) < 0.4) return vec4(roomPal(rh(floor(t * 8.0))), 1.0);
    }
    return o;
  }
  if (k < R_racks) { // checkouts: the belt, the till, the cashier, a customer
    float n = floor(q.x / 3.0), s = q.x - n * 3.0;
    if (s > 0.3 && s < 2.0 && q.y < 0.9) return vec4(q.y > 0.84 ? vec3(0.12) : bAcc * 0.75 * (s < 0.36 ? 0.7 : 1.0), 1.0);
    if (abs(s - 1.7) < 0.2 && q.y > 0.9 && q.y < 1.25) { bGlow = 0.6; return vec4(q.y > 1.05 ? vec3(0.5, 0.9, 0.7) : vec3(0.3), 1.0); }
    if (s > 0.4 && s < 1.5 && q.y > 0.9 && q.y < 1.05 && rh(floor(q * vec2(7.0, 1.0)) + n) < 0.5) return vec4(roomPal(rh(floor(q * 7.0))), 1.0);
    o = sitter(q, n * 3.0 + 1.6, rh(vec2(n, 1.0) + h), 0.9, 0.0); if (o.a > 0.5) return o;
    if (rh(vec2(n, 2.0) + h) < 0.6) return personD(q, n * 3.0 + 2.5, 0.0, 1.0, 0.0, rh(vec2(n, 4.0) + h), -1.0, 0.0);
    return o;
  }
  if (k < R_mannequins) { // rails of clothes on stands
    float x = q.x + layer * 0.9, n = floor(x / 2.6), s = x - n * 2.6;
    if (s < 0.2 || s > 2.3) return crowd(q, 2.6, 0.3, layer, 0.05, 0.5);
    if (abs(q.y - 1.45) < 0.025 || ((abs(s - 0.25) < 0.025 || abs(s - 2.25) < 0.025) && q.y < 1.45)) return vec4(chrome, 1.0);
    if ((abs(s - 0.25) < 0.15 || abs(s - 2.25) < 0.15) && q.y < 0.04) return vec4(chrome, 1.0);
    float g = floor(x / 0.13), gh = rh(vec2(g, n + layer) + h);
    if (s > 0.35 && s < 2.15 && q.y < 1.43 && q.y > 1.43 - 0.5 - gh * 0.45 && fract(x / 0.13) > 0.14) return vec4(mix(roomPal(fract(h * 5.0 + n * 0.3)), roomPal(fract(gh * 7.0)), 0.35) * mix(0.6, 1.0, fract(gh * 13.0)), 1.0);
    return o;
  }
  if (k < R_plinths) { // mannequins on low plinths, dressed
    float x = q.x + layer * 1.1, n = floor(x / 2.4), xc = n * 2.4 + 1.2 - layer * 1.1;
    if (abs(q.x - xc) < 0.35 && q.y < 0.15) return vec4(0.95, 0.95, 0.95, 1.0);
    if (pSkip < 0.5 && abs(q.x - xc) < 0.46 && q.y > 0.1 && q.y < 2.0) { pQ = q; pArg0 = vec4(xc, 0.15, 1.02, 0.0); pArg1 = vec4(rh(vec2(n, layer) + h), -1.0, 0.0, 0.0); pArmsR = 0.0; pMan = 1.0; return vec4(0.0, 0.0, 0.0, 2.0); }
    return o;
  }
  if (k < R_visitors) { // plinths with sculptures, glass cases with something in them
    float x = q.x + layer * 1.6, n = floor(x / 3.5), xc = n * 3.5 + 1.75 - layer * 1.6, ph = rh(vec2(n, 3.0) + h);
    if (abs(q.x - xc) < 0.35 && q.y < 1.0) return vec4(vec3(0.95, 0.94, 0.92) * (q.y > 0.96 ? 0.85 : 1.0), 1.0);
    if (ph < 0.5) {
      vec2 l = q - vec2(xc, 1.0);
      if (capsule(l, vec2(0.0, 0.0), vec2(0.1 * sin(ph * 20.0), 0.6), 0.09) > 0.5 || length(l - vec2(0.05, 0.75)) < 0.14 || capsule(l, vec2(0.0, 0.4), vec2(0.25 * sign(ph - 0.25), 0.55), 0.05) > 0.5) return vec4(mix(vec3(0.55, 0.42, 0.25), vec3(0.85, 0.85, 0.8), step(0.25, ph)), 1.0);
    } else if (abs(q.x - xc) < 0.33 && q.y < 1.55) {
      vec2 l = q - vec2(xc, 1.2);
      if (length(l * vec2(1.0, 0.8)) < 0.16) return vec4(roomPal(ph) * 0.8, 1.0);
      if (abs(q.x - xc) > 0.31 || q.y > 1.53) return vec4(0.7, 0.75, 0.8, 1.0);
      return vec4(0.82, 0.9, 0.96, 1.0);
    }
    return crowd(q, 3.5, 0.25, layer + 5.0, 0.05, 0.6);
  }
  if (k < R_seats) return crowd(q, 1.4, 0.45, layer, 0.06, 0.6); // people standing about
  if (k < R_treadmills) { // raked rows of seats, the backs of heads over them
    float rk = (2.0 - layer) * 0.3;
    vec2 l = q - vec2(0.0, rk);
    if (l.y < 0.0) return vec4(0.1, 0.08, 0.1, 1.0);
    float n = floor((q.x + layer * 0.27) / 0.55), s = fract((q.x + layer * 0.27) / 0.55);
    if (rh(vec2(n, layer) + h) < 0.75) { o = personD(l, (n + 0.5) * 0.55 - layer * 0.27, -0.45, 1.0, 0.0, rh(vec2(n, layer + 4.0) + h), 0.85, 1.0); if (o.a > 0.5) return o; }
    if (l.y < 0.95 && s > 0.06 && s < 0.94) return vec4(bAcc * (l.y > 0.85 ? 1.15 : 1.0), 1.0);
    if (l.y < 0.6) return vec4(dark, 1.0);
    return o;
  }
  if (k < R_benches) { // treadmills in a row, runners on them
    float x = q.x + layer * 1.1, n = floor(x / 2.2), s = x - n * 2.2;
    if (s < 0.3 || s > 1.9) return o;
    float run = rh(vec2(n, layer) + h);
    if (run < 0.65) { float b = abs(sin(tm * 6.0 + n)) * 0.06; o = personD(q, n * 2.2 + 1.1 - layer * 1.1, 0.2 + b, 1.0, sin(tm * 9.0 + n), run, -1.0, 1.0); if (o.a > 0.5) return o; }
    if (q.y < 0.2 && s > 0.4 && s < 1.8) return vec4(q.y > 0.15 ? vec3(0.15) : vec3(0.3, 0.3, 0.34), 1.0);
    if ((abs(s - 0.45) < 0.03 || abs(s - 1.75) < 0.03) && q.y < 1.25) return vec4(0.35, 0.36, 0.4, 1.0);
    if (q.y > 1.18 && q.y < 1.32 && s > 0.45 && s < 1.75) { if (abs(s - 1.1) < 0.18) { bGlow = 0.6; return vec4(0.4, 0.8, 1.0, 1.0); } return vec4(0.25, 0.25, 0.28, 1.0); }
    return o;
  }
  if (k < R_beds) { // workbenches, someone at each, a lamp hung over
    float x = q.x + layer * 1.4, n = floor(x / 3.0), s = x - n * 3.0;
    if (s < 0.3 || s > 2.7) return o;
    if (q.y > 0.88 && q.y < 0.95) return vec4(0.6, 0.46, 0.3, 1.0);
    if (q.y < 0.88 && (abs(s - 0.4) < 0.05 || abs(s - 2.6) < 0.05 || abs(q.y - 0.2) < 0.03)) return vec4(0.35, 0.37, 0.42, 1.0);
    if (q.y > 0.95 && q.y < 1.15 && abs(s - 2.1) < 0.2) return vec4(0.85, 0.2, 0.15, 1.0);
    if (q.y > 0.95 && q.y < 1.2 && abs(s - 0.8) < 0.08) return vec4(0.3, 0.32, 0.36, 1.0);
    if (abs(s - 1.5) < 0.3 && abs(q.y - 2.1) < 0.1 - abs(s - 1.5) * 0.2) { bGlow = 1.0; return vec4(1.0, 0.9, 0.6, 1.0); }
    if (abs(s - 1.5) < 0.01 && q.y > 2.1) return vec4(dark, 1.0);
    if (rh(vec2(n, layer) + h) < 0.7) return personD(q, n * 3.0 + 1.5 - layer * 1.4 + sin(tm * 0.6 + n) * 0.3, 0.0, 1.0, 0.0, rh(vec2(n, 7.0) + h), 0.95, 0.0);
    return o;
  }
  if (k < R_queue) { // beds, someone in each, a drip stand
    float x = q.x + layer * 1.5, n = floor(x / 3.0), s = x - n * 3.0;
    if (s < 0.3 || s > 2.7) return o;
    if (abs(s - 2.55) < 0.02 && q.y < 1.8) return vec4(chrome, 1.0);
    if (abs(s - 2.55) < 0.09 && abs(q.y - 1.65) < 0.12) return vec4(0.85, 0.92, 1.0, 1.0);
    if (rh(vec2(n, layer) + h) < 0.7) { vec2 hd = q - vec2(n * 3.0 + 0.75 - layer * 1.5, 0.82); if (length(hd) < 0.12) return vec4(hd.y > 0.03 ? vec3(0.25, 0.18, 0.12) : vec3(0.9, 0.74, 0.6), 1.0); }
    if (s > 0.45 && s < 0.95 && q.y > 0.66 && q.y < 0.8) return vec4(0.97, 0.97, 0.97, 1.0);
    if (s > 0.4 && s < 2.4 && q.y > 0.55 && q.y < 0.72 + 0.05 * sin(s * 4.0)) return vec4(bAcc * 0.8 + 0.15, 1.0);
    if ((s > 0.38 && s < 0.45 && q.y < 1.0) || (s > 0.4 && s < 2.4 && abs(q.y - 0.5) < 0.05) || ((abs(s - 0.5) < 0.04 || abs(s - 2.3) < 0.04) && q.y < 0.5)) return vec4(0.85, 0.86, 0.9, 1.0);
    return o;
  }
  if (k < R_lounge) { // a queue between rope posts
    float x = q.x + layer * 0.6;
    if (abs(fract(x / 1.2) - 0.5) * 1.2 > 0.57 && q.y < 0.95) return vec4(q.y > 0.88 ? vec3(0.85, 0.7, 0.3) : chrome, 1.0);
    if (q.y < 0.06 && abs(fract(x / 1.2) - 0.5) * 1.2 > 0.48) return vec4(chrome, 1.0);
    float sag = 0.85 - 0.12 * (1.0 - pow(abs(fract(x / 1.2) * 2.0 - 1.0), 2.0));
    o = crowd(q, 0.75, 0.7, layer + 11.0, 0.03, 0.35); if (o.a > 0.5) return o;
    if (abs(q.y - sag) < 0.025) return vec4(bAcc, 1.0);
    return o;
  }
  if (k < R_swimmers) { // sofas, armchairs, a lamp, someone reading
    float x = q.x + layer * 1.7, n = floor(x / 4.2), s = x - n * 4.2;
    vec3 cl = mix(bAcc, roomPal(rh(vec2(n, layer))), 0.3) * 0.85;
    if (s > 0.4 && s < 2.4) {
      if (rh(vec2(n, layer + 3.0) + h) < 0.6) { o = sitter(q, n * 4.2 + 1.0 + rh(vec2(n, 2.0)) * 0.8 - layer * 1.7, rh(vec2(n, 5.0) + h), 0.0, 0.0); if (o.a > 0.5) return o; }
      if (q.y < 0.45 || (q.y < 0.65 && (s < 0.6 || s > 2.2))) return vec4(cl * (q.y < 0.1 ? 0.6 : 1.0), 1.0);
      if (q.y < 0.95) return vec4(cl * 0.86, 1.0);
    }
    if (s > 2.9 && s < 3.7 && q.y < 0.85) return vec4(cl * (q.y > 0.45 && s > 3.02 && s < 3.58 ? 0.86 : 1.0), 1.0);
    if (abs(s - 4.0) < 0.02 && q.y < 1.4) return vec4(dark, 1.0);
    if (abs(s - 4.0) < 0.2 - (q.y - 1.35) * 0.35 && q.y > 1.35 && q.y < 1.65) { bGlow = 1.0; return vec4(1.0, 0.85, 0.6, 1.0); }
    return o;
  }
  if (k < R_dancers) { // swimmers doing lengths: a head, an arm over
    float lane = floor(q.x / 2.5), lx = (lane + 0.5) * 2.5, ph = rh(vec2(lane, layer) + h);
    if (ph > 0.75) return o;
    float px = lx + sin(tm * 0.15 + ph * 20.0) * 0.1, py = 0.05;
    vec2 l = q - vec2(px, py);
    if (length(l * vec2(1.0, 1.3)) < 0.12) return vec4(roomPal(ph) * (l.y > 0.0 ? 1.0 : 0.8), 1.0);
    float a = tm * 3.0 + ph * 9.0;
    vec2 hand = vec2(px + 0.35 * cos(a), py + max(0.0, 0.45 * sin(a)));
    if (sin(a) > 0.0 && capsule(q, vec2(px + 0.1, py + 0.05), hand, 0.04) > 0.5) return vec4(0.9, 0.72, 0.58, 1.0);
    if (abs(q.y) < 0.015 && abs(q.x - px) < 0.5) return vec4(0.95, 0.98, 1.0, 1.0);
    return o;
  }
  if (k < R_arcade) { // dancing: arms in the air, bouncing to it
    figArms = 0.5 + 0.5 * sin(tm * 4.0 + layer);
    float n = floor(q.x / 0.8), hh = rh(vec2(n, layer) + h);
    o = hh < 0.8 ? personD(q, (n + 0.5) * 0.8 + 0.1 * sin(tm * 2.0 + hh * 9.0), abs(sin(tm * 6.0 + hh * 6.0)) * 0.12, mix(0.92, 1.05, fract(hh * 7.0)), sin(tm * 6.0 + hh * 9.0) * 0.5, fract(hh * 31.0), -1.0, step(0.6, fract(hh * 5.0))) : o;
    figArms = 0.0;
    return o;
  }
  if (k < R_booths) { // arcade cabinets, glowing, players at them
    float x = q.x + layer * 0.7, n = floor(x / 1.4), s = x - n * 1.4;
    if (rh(vec2(n, layer) + h) < 0.5) { o = personD(q, n * 1.4 + 0.7 - layer * 0.7, 0.0, 1.0, 0.0, rh(vec2(n, 3.0) + h), -1.0, 1.0); if (o.a > 0.5) return o; }
    if (s < 0.25 || s > 1.15 || q.y > 1.9) return o;
    if (q.y > 1.7) { bGlow = 1.0; return vec4(roomPal(rh(vec2(n, 2.0))) * 1.2, 1.0); }
    if (q.y > 1.05 && s > 0.35 && s < 1.05) { bGlow = 1.0; return vec4(0.5 + 0.45 * cos(6.2832 * (rh(vec2(n, 1.0)) + q.y + tm * 0.2 + vec3(0.0, 0.33, 0.67))), 1.0); }
    return vec4(mix(dark, roomPal(rh(vec2(n, 2.0))), 0.25), 1.0);
  }
  if (k < R_barStools) { // booths: high-backed seats, diners' heads over them
    float x = q.x + layer * 1.3, n = floor(x / 2.6), s = x - n * 2.6;
    if (s < 0.15 || s > 2.45) return o;
    for (int i = 0; i < 2; i++) { float xc = n * 2.6 + 0.75 + float(i) * 1.1 - layer * 1.3; if (rh(vec2(n * 2.0 + float(i), layer) + h) < 0.65) { o = personD(q, xc, -0.35, 1.0, 0.0, rh(vec2(n, float(i)) + h), 1.12, 0.0); if (o.a > 0.5) return o; } }
    if (q.y < 1.15) return vec4(bAcc * (fract(s / 0.3) < 0.08 && q.y > 0.5 ? 0.75 : 1.0) * (q.y > 1.1 ? 0.8 : 1.0), 1.0);
    return o;
  }
  if (k < R_stalls) { // stools at the counter, drinkers' backs
    float n = floor(q.x / 0.8), s = fract(q.x / 0.8);
    if (rh(vec2(n, layer) + h) < 0.7) { o = personD(q, (n + 0.5) * 0.8, 0.05, 1.0, 0.0, rh(vec2(n, 2.0) + h), -1.0, 1.0); if (o.a > 0.5) return o; }
    if (abs(s - 0.5) < 0.2 && abs(q.y - 0.75) < 0.04) return vec4(bAcc * 0.8, 1.0);
    if (abs(s - 0.5) < 0.02 && q.y < 0.75) return vec4(chrome, 1.0);
    if (abs(s - 0.5) < 0.15 && q.y < 0.03) return vec4(chrome, 1.0);
    return o;
  }
  if (k < R_cars) { // market stalls: produce, striped awnings, the stallholders
    float x = q.x + layer * 2.0, n = floor(x / 4.0), s = x - n * 4.0;
    if (s < 0.3 || s > 3.7) return crowd(q, 1.4, 0.4, layer, 0.05, 0.3);
    float ay = 2.1 + (s - 0.3) * 0.08;
    if (q.y > ay && q.y < ay + 0.3) return vec4(fract(s / 0.5) < 0.5 ? roomPal(rh(vec2(n, layer))) : vec3(0.97), 1.0);
    if ((abs(s - 0.35) < 0.04 || abs(s - 3.65) < 0.04) && q.y < ay) return vec4(0.45, 0.32, 0.22, 1.0);
    if (q.y < 0.9) return vec4(q.y > 0.84 ? vec3(0.55, 0.4, 0.25) : vec3(0.45, 0.32, 0.22) * (fract(s / 0.5) < 0.05 ? 0.7 : 1.0), 1.0);
    if (q.y < 1.15 && length(fract(vec2(s * 6.0, q.y * 7.0)) - 0.5) < 0.45 && q.y < 0.9 + 0.25 * (1.0 - abs(fract(s / 1.2) * 2.0 - 1.0))) return vec4(roomPal(rh(vec2(floor(s / 1.2), n))) * vec3(1.0, 0.95, 0.7), 1.0);
    return personD(q, n * 4.0 + 2.0 - layer * 2.0 + sin(tm * 0.4 + n) * 0.8, 0.0, 1.0, 0.0, rh(vec2(n, 5.0) + h), 0.9, 0.0);
  }
  if (k < R_salon) { // cars on the showroom floor, polished
    float x = q.x + layer * 2.7, n = floor(x / 5.5), s = x - n * 5.5 - 0.6;
    if (s < 0.0 || s > 4.3) return o;
    vec3 body = mix(bAcc, roomPal(rh(vec2(n, layer) + h)), step(0.5, rh(vec2(n, 2.0) + h)));
    float wheel = min(length(q - vec2(q.x - s + 0.9, 0.33)), length(q - vec2(q.x - s + 3.4, 0.33)));
    if (wheel < 0.33) return vec4(wheel < 0.18 ? chrome : dark, 1.0);
    if (q.y > 0.2 && q.y < 0.85 && s > 0.05 && s < 4.25) return vec4(body * (abs(q.y - 0.6) < 0.03 ? 1.35 : 1.0) * (q.y < 0.3 ? 0.7 : 1.0), 1.0);
    if (q.y >= 0.85 && q.y < 1.35 && s > 1.0 + (q.y - 0.85) * 0.8 && s < 3.6 - (q.y - 0.85) * 1.2) return vec4(q.y < 1.3 && s > 1.15 + (q.y - 0.85) * 0.8 && s < 3.45 - (q.y - 0.85) * 1.2 && abs(s - 2.3) > 0.04 ? vec3(0.55, 0.7, 0.85) : body, 1.0);
    return o;
  }
  if (k < R_racking) { // salon chairs, customers in them, the stylists at work
    float n = floor(q.x / 2.4), s = q.x - n * 2.4;
    float sty = rh(vec2(n, layer) + h);
    if (sty < 0.7) {
      o = personD(q, n * 2.4 + 1.6 + sin(tm * 0.8 + n) * 0.15, 0.0, 1.0, 0.0, rh(vec2(n, 3.0)), -1.0, 0.0);
      if (o.a > 0.5) return o;
      o = personD(q, n * 2.4 + 0.9, -0.3, 1.0, 0.0, rh(vec2(n, 5.0) + h), 0.6, 1.0);
      if (o.a > 0.5) return o;
    }
    if (abs(s - 0.9) < 0.3 && q.y < 1.0 && q.y > 0.35) return vec4(dark * (q.y > 0.95 ? 1.5 : 1.0), 1.0);
    if (abs(s - 0.9) < 0.04 && q.y < 0.35) return vec4(chrome, 1.0);
    if (abs(s - 0.9) < 0.25 && q.y < 0.05) return vec4(chrome, 1.0);
    return o;
  }
  if (k < R_kids) { // tall racking, pallets of boxes up to the roof
    float x = q.x + layer * 1.35, s = fract(x / 2.7);
    if (q.y > bHt - 0.5) return o;
    if (s < 0.03) return vec4(bAcc, 1.0);
    float l = fract(q.y / 1.5);
    if (l < 0.06) return vec4(bAcc * 0.85, 1.0);
    if (l < 0.11) return vec4(0.62, 0.48, 0.32, 1.0);
    if (l < 0.75 && rh(floor(vec2(x, q.y) / vec2(0.9, 1.5)) + h + layer) < 0.8) return vec4(mix(vec3(0.78, 0.6, 0.4), vec3(0.86, 0.86, 0.84), step(0.75, rh(floor(vec2(x, q.y) / vec2(0.9, 1.5)) * 1.3))) * (fract(x / 0.45) < 0.04 || abs(l - 0.4) < 0.01 ? 0.8 : 1.0), 1.0);
    return o;
  }
  if (k < R_yoga) { // the little ones at play: blocks, small tables, jumping about
    float n = floor(q.x / 1.1), hh = rh(vec2(n, layer) + h);
    figArms = step(0.6, hh) * (0.5 + 0.5 * sin(tm * 3.0 + hh * 9.0));
    o = hh < 0.7 ? personD(q, (n + 0.5) * 1.1 + sin(tm * 0.6 + hh * 12.0) * 0.3, abs(sin(tm * 4.0 + hh * 7.0)) * 0.15 * step(0.6, hh), 0.62, sin(tm * 6.0 + hh) * 0.6, fract(hh * 31.0), -1.0, 0.0) : o;
    figArms = 0.0;
    if (o.a > 0.5) return o;
    if (q.y < 0.18 && fract(q.x / 0.6) < 0.35 && rh(floor(vec2(q.x / 0.6, layer))) < 0.5) return vec4(roomPal(rh(floor(vec2(q.x / 0.6, 3.0)))), 1.0);
    return o;
  }
  if (k < R_travellers) { // mats on the floor, people holding poses
    float n = floor(q.x / 1.6), hh = rh(vec2(n, layer) + h);
    if (q.y < 0.03 && abs(fract(q.x / 1.6) - 0.5) < 0.38) return vec4(roomPal(fract(hh * 3.0)) * 0.8, 1.0);
    if (hh > 0.75) return o;
    float pose = step(0.5, fract(tm / 8.0 + hh));
    figArms = pose;
    o = personD(q, (n + 0.5) * 1.6, pose > 0.5 ? 0.0 : -0.55, 1.0, pose > 0.5 ? 0.0 : 0.8, fract(hh * 31.0), 0.0, 0.0);
    figArms = 0.0;
    return o;
  }
  if (k < R_washers) { // travellers, wheeling their cases
    for (int i = 0; i < 2; i++) {
      float kq = fract(kk * 7.0 + float(i) * 0.43), ph = tm * (0.1 + 0.07 * kq) + kq * 40.0;
      float dir = cos(ph) > 0.0 ? 1.0 : -1.0, px = W * 0.5 + sin(ph) * (W * 0.5 - 0.5);
      vec4 p = personD(q, px, 0.0, 1.0, sin(tm * 5.0 + kq * 9.0) * clamp(abs(cos(ph)) * 2.0, 0.0, 1.0), kq, -1.0, 0.0);
      if (p.a > 0.5) return p;
      vec2 c = q - vec2(px - dir * 0.45, 0.0);
      if (abs(c.x) < 0.2 && c.y > 0.05 && c.y < 0.65) return vec4(roomPal(fract(kq * 5.0)) * 0.8, 1.0);
      if (capsule(q, vec2(px - dir * 0.45, 0.65), vec2(px - dir * 0.25, 0.85), 0.015) > 0.5) return vec4(dark, 1.0);
      if (abs(c.x) < 0.15 && c.y < 0.05) return vec4(dark, 1.0);
    }
    return o;
  }
  if (k < R_cafe) { // a row of washing machines, the wash going round
    if (q.y > 0.9 || q.x < 0.4 || q.x > W - 0.4) return o;
    vec2 n = vec2(floor((q.x - 0.4) / 0.75), layer), f = vec2(fract((q.x - 0.4) / 0.75), q.y / 0.9);
    vec2 c = (f - vec2(0.5, 0.5)) * vec2(0.75, 0.9);
    float d = length(c);
    if (f.x < 0.04) return vec4(0.6, 0.62, 0.66, 1.0);
    if (d < 0.24) { if (d > 0.2) return vec4(0.6, 0.62, 0.68, 1.0); float a = atan(c.y, c.x) + tm * 5.0; return vec4(rh(n + h) < 0.6 ? roomPal(fract(floor(a / 1.57) * 0.25 + rh(n))) * 0.8 : vec3(0.3, 0.4, 0.55), 1.0); }
    return vec4(0.96, 0.96, 0.97, 1.0);
  }
  if (k < R_display) { // small café tables, people at them with a cup or a laptop
    float x = q.x + layer * 0.9, n = floor(x / 1.8), s = x - n * 1.8 - 0.9, sd = s < 0.0 ? -1.0 : 1.0;
    if (abs(s) < 0.32 && abs(q.y - 0.74) < 0.025) return vec4(mix(vec3(0.95), wood, step(0.5, h)), 1.0);
    if (abs(s) < 0.025 && q.y < 0.74) return vec4(dark, 1.0);
    if (abs(s) < 0.18 && q.y < 0.03) return vec4(dark, 1.0);
    float lap = rh(vec2(n, layer + 8.0) + h);
    if (lap < 0.35 && abs(s + 0.08) < 0.16 && q.y > 0.76 && q.y < 0.95 - (s + 0.08) * 0.2) { bGlow = 0.4; return vec4(0.82, 0.84, 0.88, 1.0); }
    if (lap > 0.6 && abs(s - 0.1) < 0.04 && q.y > 0.76 && q.y < 0.84) return vec4(0.97, 0.97, 0.95, 1.0);
    if (rh(vec2(n, layer + sd) + h) < 0.65) { o = sitter(q, q.x - s + sd * 0.55, rh(vec2(n, sd + 3.0) + h), 0.0, 0.0); if (o.a > 0.5) return o; }
    float cs = abs(s) - 0.55;
    if ((abs(cs) < 0.17 && abs(q.y - 0.45) < 0.025) || (abs(cs - 0.16) < 0.02 && q.y < 0.9) || (abs(cs + 0.15) < 0.02 && q.y < 0.45)) return vec4(wood * 0.8, 1.0);
    return o;
  }
  if (k < R_chairs) { // display tables: books in stacks, or gadgets lit up
    float x = q.x + layer * 1.6, n = floor(x / 3.2), s = x - n * 3.2;
    bool gad = bBack > B_tvWall - 0.5 && bBack < B_tvWall + 0.5;
    if (s > 0.4 && s < 2.4) {
      if (abs(q.y - 0.85) < 0.03) return vec4(gad ? vec3(0.95) : wood * 1.2, 1.0);
      if (q.y < 0.82 && (s < 0.5 || s > 2.3)) return vec4(gad ? vec3(0.9) : wood, 1.0);
      if (q.y > 0.88 && q.y < 1.05) {
        float i = floor(s / 0.33), f = fract(s / 0.33), ih = rh(vec2(i, n) + h);
        if (gad) { if (f > 0.2 && f < 0.8 && q.y < 0.88 + 0.08 + 0.08 * ih) { bGlow = 0.8; return vec4(0.5 + 0.45 * cos(6.2832 * (ih + vec3(0.0, 0.33, 0.67))), 1.0); } }
        else if (f > 0.1 && f < 0.9 && q.y < 0.9 + 0.04 + 0.12 * ih) return vec4(roomPal(fract(ih * 7.0 + floor(q.y * 40.0) * 0.13)) * (fract(q.y * 40.0) < 0.15 ? 0.7 : 0.9), 1.0);
      }
    }
    return crowd(q, 1.6, 0.35, layer + 3.0, 0.05, 0.6);
  }
  if (k < R_teacher) { // rows of chairs, some taken (facing the stage)
    float n = floor((q.x + layer * 0.3) / 0.6), s = fract((q.x + layer * 0.3) / 0.6);
    if (rh(vec2(n, layer) + h) < 0.5) { o = personD(q, (n + 0.5) * 0.6 - layer * 0.3, -0.42, 1.0, 0.0, rh(vec2(n, 3.0) + h), 0.5, 1.0); if (o.a > 0.5) return o; }
    if (s > 0.12 && s < 0.88 && ((q.y > 0.42 && q.y < 0.47) || (q.y > 0.6 && q.y < 0.85))) return vec4(bAcc * 0.85, 1.0);
    if ((abs(s - 0.15) < 0.025 || abs(s - 0.85) < 0.025) && q.y < 0.85) return vec4(chrome * 0.8, 1.0);
    return o;
  }
  if (k < R_players) { // the teacher in front of the board
    figArms = 0.35 * step(0.5, fract(tm / 5.0));
    o = personD(q, W * 0.5 + sin(tm * 0.15 + h * 20.0) * W * 0.25, 0.0, 1.0, 0.0, kk, -1.0, 0.0);
    figArms = 0.0;
    return o;
  }
  if (k < R_forklift) { // someone dribbling a ball about
    float px = W * 0.5 + sin(tm * 0.35 + h * 9.0 + layer) * W * 0.35;
    if (length(q - vec2(px + 0.32, 0.15 + abs(sin(tm * 3.5)) * 0.75)) < 0.12) return vec4(0.95, 0.5, 0.15, 1.0);
    o = personD(q, px, 0.0, 1.0, sin(tm * 7.0), kk, -1.0, 0.0);
    if (o.a > 0.5) return o;
    return walkerD(q, W, fract(kk * 3.0), tm * 2.0);
  }
  if (k < R_waiting) { // a forklift going back and forth
    float px = W * 0.5 + sin(tm * 0.12 + h * 7.0 + layer) * (W * 0.5 - 1.5), dir = cos(tm * 0.12 + h * 7.0 + layer) > 0.0 ? 1.0 : -1.0;
    vec2 l = vec2((q.x - px) * dir, q.y);
    if (length(l - vec2(-0.5, 0.25)) < 0.25 || length(l - vec2(0.45, 0.2)) < 0.2) return vec4(dark, 1.0);
    if (l.x > -0.8 && l.x < 0.6 && l.y > 0.2 && l.y < 1.0) return vec4(bAcc * (l.y > 0.95 ? 0.8 : 1.0), 1.0);
    if ((abs(l.x + 0.7) < 0.04 || abs(l.x - 0.45) < 0.04) && l.y > 1.0 && l.y < 2.05) return vec4(dark, 1.0);
    if (l.y > 2.0 && l.y < 2.08 && l.x > -0.75 && l.x < 0.5) return vec4(dark, 1.0);
    if (l.x > 0.6 && l.x < 0.7 && l.y < 2.2) return vec4(0.3, 0.3, 0.34, 1.0);
    if (l.x > 0.7 && l.x < 1.6 && l.y > 0.12 + 0.3 * step(0.5, fract(tm * 0.05 + layer)) && l.y < 0.17 + 0.3 * step(0.5, fract(tm * 0.05 + layer))) return vec4(0.3, 0.3, 0.34, 1.0);
    vec4 p = personD(vec2(l.x + 0.1, q.y), 0.0, 0.35, 1.0, 0.0, kk, 1.0, 0.0);
    return p;
  }
  if (k < R_machines) { // a row of chairs, people waiting in them, a table of magazines
    float n = floor((q.x + layer * 0.3) / 0.6), s = fract((q.x + layer * 0.3) / 0.6), blk = floor((q.x + layer * 0.3) / 3.6);
    if (mod(n, 6.0) > 4.5) { if (abs(q.y - 0.45) < 0.03 && s > 0.1 && s < 0.9) return vec4(wood, 1.0); if (abs(q.y - 0.48) < 0.02 && fract(s * 3.0) < 0.6) return vec4(roomPal(rh(vec2(n, 1.0))), 1.0); return o; }
    if (rh(vec2(n, layer) + h) < 0.55) { o = sitter(q, (n + 0.5) * 0.6 - layer * 0.3, rh(vec2(n, blk) + h), 0.0, 0.0); if (o.a > 0.5) return o; }
    if (s > 0.06 && s < 0.94 && ((q.y > 0.42 && q.y < 0.47) || (q.y > 0.5 && q.y < 0.85 && s > 0.1 && s < 0.9 && q.y > 0.55))) return vec4(bAcc * 0.8, 1.0);
    if (abs(q.y - 0.2) < 0.02 || (abs(s - 0.5) < 0.03 && q.y < 0.42)) return vec4(chrome * 0.8, 1.0);
    return o;
  }
  if (k < R_cowork) { // big machines, gauges and blinking lights
    float x = q.x + layer * 2.0, n = floor(x / 4.0), s = x - n * 4.0, mh = 1.5 + rh(vec2(n, layer) + h) * 1.2;
    if (s < 0.4 || s > 3.4 || q.y > mh) return o;
    if (length(vec2(s - 1.0, q.y - mh + 0.4)) < 0.15) return vec4(0.95, 0.95, 0.9, 1.0);
    if (abs(s - 2.6) < 0.06 && abs(q.y - mh + 0.4) < 0.06) { bGlow = step(0.5, fract(tm + n * 0.37)); return vec4(bGlow > 0.5 ? vec3(0.3, 1.0, 0.4) : vec3(0.1, 0.3, 0.1), 1.0); }
    vec3 c = mix(bPaint * 0.7, bAcc, step(0.5, rh(vec2(n, 2.0)))) * (fract(q.y / 0.6) < 0.03 || abs(s - 1.9) < 0.02 ? 0.7 : 1.0);
    if (abs(s - 1.9) < 0.5 && q.y < 0.9 && q.y > 0.3) c = vec3(0.25, 0.25, 0.28);
    return vec4(c, 1.0);
  }
  // long shared desks, laptops open, people at them
  float x = q.x + layer * 1.0, n = floor(x / 0.9), s = fract(x / 0.9);
  if (abs(q.y - 0.74) < 0.025) return vec4(mix(wood * 1.3, vec3(0.95), step(0.5, h)), 1.0);
  if (q.y < 0.74 && abs(fract(x / 3.6) - 0.5) > 0.48) return vec4(dark, 1.0);
  if (rh(vec2(n, layer + 4.0) + h) < 0.55 && abs(s - 0.5) < 0.17 && q.y > 0.76 && q.y < 0.98 - (s - 0.33) * 0.2) { bGlow = 0.4; return vec4(0.8, 0.82, 0.86, 1.0); }
  if (rh(vec2(n, layer) + h) < 0.6) return sitter(q, (n + 0.5) * 0.9 - layer * 1.0, rh(vec2(n, 3.0) + h), 0.76, step(0.5, rh(vec2(n, 9.0))));
  return o;
}
`;
