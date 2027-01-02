// When the browser takes the graphics away. A phone short of memory (or a graphics driver stuck
// on something too long) drops the page's WebGL context: the canvas goes blank and nothing can be
// drawn any more, though the page carries on. The city's arrays are let go of once they're on the
// GPU, so it can't be put back: the page is reloaded into the same square, lighter than before.

/** how light the graphics are: 0 as painted, 1 smaller textures and no cast shadows; and whether there are rooms behind the windows */
export const GPU = { safe: 0, rooms: true };

/** the longest side of the globe's texture. (Safari doesn't say how much memory there is: a phone
 * or tablet never gets the big one, 180 MB of graphics memory and nearly as much again to paint it) */
export function globeWidth(maxTex: number) {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const small = matchMedia('(pointer: coarse)').matches || mem <= 4;
  return Math.min(maxTex, GPU.safe ? 2048 : small ? 4096 : 8192);
}

/** calls back once, when the graphics are lost; away: while the page was out of sight, or just had been */
export function onGpuLost(canvas: HTMLCanvasElement, f: (away: boolean) => void) {
  let back = -1e9;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) back = performance.now(); });
  canvas.addEventListener('webglcontextlost', () => f(document.hidden || performance.now() - back < 3000), { once: true });
}
