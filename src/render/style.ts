// The look, in one place. Everything in the game is drawn as if it were painted on a cel, after the
// street-cartoon games of the turn of the century:
//
//  - one ink: every outline in the world, on the people, in the painted walls and signs is this colour;
//  - flat paint: a colour, and a darker flat shape with a hard edge where there's shade, dirt or a
//    pattern. Nothing's airbrushed: a gradient is a few hard steps (`stepped`), a glow a disc or two;
//  - two tones and a middle one, the shade a cooler, darker version of the colour itself (toon.ts);
//  - no light round the edges of things, and none of what a camera lens does.

export const INK = '#14082b', INK_HEX = 0x14082b;
/** what black things are painted (cloth, boots, tyres, speakers): ink is for lines, and has to show on them */
export const COAL = 0x302a5c;
/** the same in linear light, for shaders */
export const INK_GLSL = 'vec3(0.00700, 0.00243, 0.02416)';

const rgba = (c: string): [number, number, number, number] => {
  if (c[0] === '#') { const h = c.length < 6 ? [...c.slice(1)].map((v) => v + v).join('') : c.slice(1); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1) as [number, number, number, number]; }
  const m = c.match(/[\d.]+/g)!.map(Number); return [m[0], m[1], m[2], m[3] ?? 1];
};
/** give a canvas gradient a few flat steps between two colours, hard edges between them */
export function stepped(gr: CanvasGradient, from: string, to: string, n = 4): CanvasGradient {
  const a = rgba(from), b = rgba(to);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), c = a.map((v, k) => v + (b[k] - v) * t), s = `rgba(${c.slice(0, 3).map(Math.round).join()},${c[3].toFixed(3)})`;
    gr.addColorStop(i / n, s); gr.addColorStop((i + 1) / n, s);
  }
  return gr;
}
/** a flat blot of paint: a few round dabs run together, all of them the one tone */
export function blot(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, alpha: number, squash = 1) {
  g.save(); g.globalAlpha = alpha; g.fillStyle = colour; g.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, d = 0.52 + 0.1 * Math.sin(i * 2.4 + x), q = 0.36 + 0.1 * Math.sin(i * 4.1 + y);
    const cx = x + Math.cos(a) * r * d, cy = y + Math.sin(a) * r * d * squash;
    g.moveTo(cx + r * q, cy); g.ellipse(cx, cy, r * q, r * q * squash, 0, 0, 7);
  }
  g.moveTo(x + r * 0.62, y); g.ellipse(x, y, r * 0.62, r * 0.62 * squash, 0, 0, 7);
  g.fill('nonzero'); g.restore();
}
