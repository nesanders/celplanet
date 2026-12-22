// Sharing the main thread with the loading screen. Loading does its work in slices and lets a frame
// be drawn in between; several strands of it (the map, the paint) can be at it at once and share
// the one budget, which runs from the last frame.

import type * as THREE from 'three';

let frameAt = 0;
/** how much of the time between two of the loading screen's frames (at 60 Hz, every other one) is for work */
const SLICE = 27;

/** let the loading screen draw a frame */
export const breathe = () => new Promise<void>((r) => requestAnimationFrame(() => { frameAt = performance.now(); setTimeout(r, 0); }));
/** has it waited long enough for one? */
export const due = () => performance.now() - frameAt > SLICE;
/** let it draw one if it's due */
export const pause = async () => { if (due()) await breathe(); };

/** wait until the GPU has done all it's been given (or for `most` ms: a lost context never answers) */
export async function drawn(r: THREE.WebGLRenderer, stop: AbortSignal, most = 20000) {
  const gl = r.getContext() as WebGL2RenderingContext, fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t0 = performance.now();
  gl.flush();
  do await breathe();
  while (fence && !stop.aborted && !gl.isContextLost() && performance.now() - t0 < most && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED);
  gl.deleteSync(fence);
}
