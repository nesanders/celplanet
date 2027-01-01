import * as THREE from 'three';

// Phones' graphics chips read textures packed in little blocks (ASTC), a quarter of the size of plain
// ones and quicker to look up, but somebody has to pack them, and everything here is painted as the
// square loads. So the phone's own graphics chip does it: a shader works out the 16 bytes of each 4 x 4
// block, which come out as a picture of numbers, go into a buffer and from there straight into the
// packed texture, never passing through the page. A block is two colours and how far each texel is
// from one to the other, which suits flat paint with ink round it: most blocks have only two in them.
//
// Each one is checked against what it was made from before that's let go of, so a phone that gets any
// of this wrong just keeps the plain ones.

const SRGB_4x4 = 0x93d0, LINEAR_4x4 = 0x93b0;
/** the picture of numbers is this many blocks across */
const ACROSS = 2048;

const VERT = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const TEXEL = (array: boolean) => `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform ${array ? 'sampler2DArray' : 'sampler2D'} uFrom; uniform int uLod; uniform bool uSrgb;
vec4 texel(ivec2 p, int layer) {
  vec4 c = texelFetch(uFrom, ${array ? 'ivec3(p, layer)' : 'p'}, uLod);
  // (read as light, packed as the paint it was)
  if (uSrgb) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c.rgb));
  return floor(clamp(c, 0.0, 1.0) * 255.0 + 0.5);
}`;

const PACK = (array: boolean) => `#version 300 es
${TEXEL(array)}
uniform ivec2 uSize;
out uvec4 block;
vec4 c[16]; float w[16];
/** how far along from a to b each texel is, in \`n\` steps; gives back how wrong that comes out */
float fit(vec4 a, vec4 b, float n) {
  vec4 d = b - a; float l = dot(d, d), e = 0.0;
  for (int i = 0; i < 16; i++) {
    float t = l > 0.0 ? floor(clamp(dot(c[i] - a, d) / l, 0.0, 1.0) * n + 0.5) : 0.0;
    w[i] = t; vec4 o = a + d * (t / n) - c[i]; e += dot(o, o);
  }
  return e;
}
void put(inout uvec4 o, int at, uint v, int n) { int k = at >> 5, s = at & 31; o[k] |= v << s; if (s + n > 32) o[k + 1] |= v >> (32 - s); }
void main() {
  // (the blocks of every layer end to end, row after row)
  ivec2 n = (uSize + 3) / 4;
  int at = int(gl_FragCoord.y) * ${ACROSS} + int(gl_FragCoord.x), each = n.x * n.y, layer = at / each, k = at - layer * each;
  ivec2 o = ivec2(k % n.x, k / n.x) * 4;
  float least = 255.0;
  for (int i = 0; i < 16; i++) { c[i] = texel(min(o + ivec2(i & 3, i >> 2), uSize - 1), layer); least = min(least, c[i].a); }
  bool clear = least < 254.5;
  float steps = clear ? 3.0 : 7.0;
  // the two that are least alike
  vec4 a = c[0], b = c[0]; float far = -1.0;
  for (int i = 0; i < 15; i++) for (int j = i + 1; j < 16; j++) { vec4 d = c[i] - c[j]; float l = dot(d, d); if (l > far) { far = l; a = c[i]; b = c[j]; } }
  float e = fit(a, b, steps);
  // then nudged to what suits all sixteen best, as long as that's an improvement
  for (int r = 0; r < 3 && e > 24.0; r++) {
    float aa = 0.0, ab = 0.0, bb = 0.0; vec4 A = vec4(0.0), B = vec4(0.0);
    for (int i = 0; i < 16; i++) { float t = w[i] / steps, s = 1.0 - t; aa += s * s; ab += s * t; bb += t * t; A += s * c[i]; B += t * c[i]; }
    float det = aa * bb - ab * ab; if (abs(det) < 1e-4) break;
    vec4 a1 = floor(clamp((A * bb - B * ab) / det, 0.0, 255.0) + 0.5), b1 = floor(clamp((B * aa - A * ab) / det, 0.0, 255.0) + 0.5);
    float e1 = fit(a1, b1, steps);
    if (e1 >= e) break;
    e = e1; a = a1; b = b1;
  }
  fit(a, b, steps);
  // (the brighter one goes second, or it's taken for the other way of writing them)
  bool turn = dot(b.rgb, vec3(1.0)) < dot(a.rgb, vec3(1.0));
  uvec4 p = uvec4(turn ? b : a), q = uvec4(turn ? a : b), z = uvec4(0u);
  put(z, 0, clear ? 0x42u : 0x53u, 11);
  put(z, 13, clear ? 12u : 8u, 4);
  for (int i = 0; i < (clear ? 4 : 3); i++) { put(z, 17 + i * 16, p[i], 8); put(z, 25 + i * 16, q[i], 8); }
  // (the steps are written from the far end, back to front)
  int bits = clear ? 2 : 3;
  for (int i = 0; i < 16; i++) {
    uint t = uint(turn ? steps - w[i] : w[i]);
    for (int j = 0; j < bits; j++) if (((t >> j) & 1u) != 0u) { int g = 127 - i * bits - j; z[g >> 5] |= 1u << (g & 31); }
  }
  block = z;
}`;

/** how far what comes out is from what went in, here and there all over it */
const CHECK = (array: boolean) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform ${array ? 'sampler2DArray' : 'sampler2D'} uFrom, uTo; uniform ivec3 uSize; out vec4 off;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy); int k = g.y * 32 + g.x;
  ivec2 p = ivec2((k * 7919) % uSize.x, (k * 104729 / 7) % uSize.y);
  ${array ? 'ivec3 q = ivec3(p, k % uSize.z);' : 'ivec2 q = p;'}
  vec4 a = texelFetch(uFrom, q, 0), b = texelFetch(uTo, q, 0);
  off = abs(a - b);
}`;

interface Prog { p: WebGLProgram; at: Record<string, WebGLUniformLocation | null> }

export class Squeezer {
  /** MB there were, and are */
  was = 0;
  is = 0;
  private gl: WebGL2RenderingContext;
  private on: boolean;
  private progs = new Map<string, Prog>();
  private done = new WeakSet<THREE.Texture>();

  constructor(private renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.on = !!this.gl.getExtension('WEBGL_compressed_texture_astc');
  }

  private prog(kind: 'pack' | 'check', array: boolean): Prog {
    const key = kind + array, had = this.progs.get(key); if (had) return had;
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, (kind === 'pack' ? PACK : CHECK)(array)]] as const) {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('squeeze: ' + gl.getProgramInfoLog(p));
    const at: Prog['at'] = {};
    for (const n of ['uFrom', 'uTo', 'uLod', 'uSrgb', 'uSize']) at[n] = gl.getUniformLocation(p, n);
    const o = { p, at }; this.progs.set(key, o); return o;
  }

  /**
   * Pack one that's just gone to the GPU, and put it in place of the plain one. Only those marked
   * (`still`): they're never painted again, and a packed one couldn't be.
   */
  squeeze(t: THREE.Texture): boolean {
    if (!this.on || !t.userData.still || this.done.has(t)) return false;
    const props = this.renderer.properties.get(t) as { __webglTexture?: WebGLTexture }, from = props.__webglTexture;
    const im = t.image as { width: number; height: number; depth?: number } | undefined, size = t.userData.size as [number, number] | undefined;
    const w = size?.[0] ?? im?.width ?? 0, h = size?.[1] ?? im?.height ?? 0;
    if (!from || t.format !== THREE.RGBAFormat || t.type !== THREE.UnsignedByteType || w < 64 || h < 32) return false;
    this.done.add(t);
    const gl = this.gl, array = !!(t as THREE.DataArrayTexture).isDataArrayTexture, n = array ? im!.depth! : 1, target = array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    const srgb = t.colorSpace === THREE.SRGBColorSpace, fmt = srgb ? SRGB_4x4 : LINEAR_4x4, levels = t.generateMipmaps ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    const made: { del: () => void }[] = [], keep = <T>(o: T, del: (o: T) => void): T => { made.push({ del: () => del(o) }); return o; };
    let to: WebGLTexture | null = null, good = false;
    try {
      while (gl.getError() !== gl.NO_ERROR) { /* (somebody else's) */ }
      const sheet = keep(gl.createTexture()!, (o) => gl.deleteTexture(o)), fb = keep(gl.createFramebuffer()!, (o) => gl.deleteFramebuffer(o)), va = keep(gl.createVertexArray()!, (o) => gl.deleteVertexArray(o)), buf = keep(gl.createBuffer()!, (o) => gl.deleteBuffer(o));
      const blocks = (l: number) => [Math.max(1, w >> l), Math.max(1, h >> l)].map((x) => Math.ceil(x / 4)).reduce((a, b) => a * b) * n, tall = Math.ceil(blocks(0) / ACROSS);
      if (tall > (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)) return false;
      gl.bindVertexArray(va);
      for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
      gl.colorMask(true, true, true, true);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sheet); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, ACROSS, tall);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { this.on = false; return false; }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.bufferData(gl.PIXEL_PACK_BUFFER, ACROSS * tall * 16, gl.STREAM_COPY); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      to = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(target, to);
      if (array) gl.texStorage3D(target, levels, fmt, w, h, n); else gl.texStorage2D(target, levels, fmt, w, h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(target, from);
      // (looked up just as the plain one was)
      const any = (this.renderer.extensions.get('EXT_texture_filter_anisotropic') as { TEXTURE_MAX_ANISOTROPY_EXT: number } | null)?.TEXTURE_MAX_ANISOTROPY_EXT;
      const ways = [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].map((k) => [k, gl.getTexParameter(target, k) as number]);
      const fine = any ? (gl.getTexParameter(target, any) as number) : 1;
      for (const k of [gl.PACK_ROW_LENGTH, gl.PACK_SKIP_PIXELS, gl.PACK_SKIP_ROWS, gl.UNPACK_ROW_LENGTH, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_IMAGES]) gl.pixelStorei(k, 0);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.PACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      const pr = this.prog('pack', array);
      gl.useProgram(pr.p); gl.uniform1i(pr.at.uFrom, 0); gl.uniform1i(pr.at.uSrgb, srgb ? 1 : 0);
      let bytes = 0;
      for (let l = 0; l < levels; l++) {
        const lw = Math.max(1, w >> l), lh = Math.max(1, h >> l), b = blocks(l), rows = Math.ceil(b / ACROSS);
        gl.uniform1i(pr.at.uLod, l); gl.uniform2i(pr.at.uSize, lw, lh);
        gl.viewport(0, 0, ACROSS, rows);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.readPixels(0, 0, ACROSS, rows, gl.RGBA_INTEGER, gl.UNSIGNED_INT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.activeTexture(gl.TEXTURE1); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buf);
        if (array) gl.compressedTexSubImage3D(target, l, 0, 0, 0, lw, lh, n, fmt, b * 16, 0); else gl.compressedTexSubImage2D(target, l, 0, 0, lw, lh, fmt, b * 16, 0);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); gl.activeTexture(gl.TEXTURE0);
        bytes += b * 16;
      }
      gl.activeTexture(gl.TEXTURE1);
      for (const [k, v] of ways) gl.texParameteri(target, k, v);
      if (any) gl.texParameterf(target, any, fine);
      good = gl.getError() === gl.NO_ERROR && this.same(target, array, w, h, n, keep);
      if (good) {
        props.__webglTexture = to; gl.deleteTexture(from);
        this.was += (w * h * n * 4 * (levels > 1 ? 4 / 3 : 1)) / 1e6; this.is += bytes / 1e6;
      } else { console.warn('squeeze: came out wrong, left as they were'); this.on = false; }
    } catch (e) { console.warn(e); this.on = false; } finally {
      if (!good && to) gl.deleteTexture(to);
      for (const m of made) m.del();
      this.renderer.resetState();
    }
    return good;
  }

  /** is the packed one (in place 1) the same picture as the plain one (in place 0), near enough? */
  private same(target: number, array: boolean, w: number, h: number, n: number, keep: <T>(o: T, del: (o: T) => void) => T): boolean {
    void target;
    const gl = this.gl, pr = this.prog('check', array), rb = keep(gl.createRenderbuffer()!, (o) => gl.deleteRenderbuffer(o)), fb = keep(gl.createFramebuffer()!, (o) => gl.deleteFramebuffer(o));
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 32, 32);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    gl.viewport(0, 0, 32, 32);
    gl.useProgram(pr.p); gl.uniform1i(pr.at.uFrom, 0); gl.uniform1i(pr.at.uTo, 1); gl.uniform3i(pr.at.uSize, w, h, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const px = new Uint8Array(32 * 32 * 4);
    gl.readPixels(0, 0, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let sum = 0; for (const v of px) sum += v;
    return gl.getError() === gl.NO_ERROR && sum / px.length < 10;
  }

  /** the shaders aren't wanted again till the next square */
  rest() { for (const { p } of this.progs.values()) this.gl.deleteProgram(p); this.progs.clear(); }
}

/** this texture's painted once and never again. `size`: for one whose canvas is let go of as it's sent */
export function still<T extends THREE.Texture>(t: T): T {
  t.userData.still = true;
  const im = t.image as { width?: number; height?: number } | null;
  if (im?.width && im.height) t.userData.size = [im.width, im.height];
  return t;
}
