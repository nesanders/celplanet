import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nearOnly } from '../render/nearinst';
import { toon } from '../render/toon';
import { WIND } from '../render/wind';

// Everything that flies from a pole or hangs from a string, all over the square: whoever puts one up
// says so here, and they're made together at the end, two draw calls for the lot, to blow about in the
// wind (render/wind.ts). A flag streams out downwind, whichever way its building faces.

interface Flag { x: number; y: number; z: number; w: number; h: number; hex: number; band: boolean }
interface Pennant { x: number; y: number; z: number; /** along the string */ a: number; w: number; h: number; hex: number }
let flags: Flag[] = [], pennants: Pennant[] = [];

/** a new square: none yet */
export function strikeFlags() { flags = []; pennants = []; }
/** from the top of its hoist, (x, y, z); w long and h deep. `band`: a white stripe across it */
export function fly(x: number, y: number, z: number, w: number, h: number, hex: number, band = false) { flags.push({ x, y, z, w, h, hex, band }); }
/** a little pointed one hung from (x, y, z), on a string running at `a` */
export function hang(x: number, y: number, z: number, a: number, w: number, h: number, hex: number) { pennants.push({ x, y, z, a, w, h, hex }); }

const paintOf = (g: THREE.BufferGeometry, k: number) => { const n = g.getAttribute('position').count; g.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n).fill(k), 1)); g.deleteAttribute('uv'); return g; };
export function raiseFlags(): THREE.Object3D[] {
  const out: THREE.Object3D[] = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  // (its local x runs downwind)
  const d = WIND.uWind.value, yaw = Math.atan2(-d.y, d.x);
  for (const band of [false, true]) {
    const l = flags.filter((f) => f.band === band); if (!l.length) continue;
    const strip = (y0: number, y1: number, k: number) => paintOf(new THREE.PlaneGeometry(1, y0 - y1, 9, 1).translate(0.5, (y0 + y1) / 2, 0), k);
    const g = band ? mergeGeometries([strip(0, -0.36, 1), strip(-0.36, -0.64, 0), strip(-0.64, -1, 1)]) : strip(0, -1, 1);
    const m = new THREE.InstancedMesh(g, toon(0xffffff, { bands: 2, side: THREE.DoubleSide, paintMask: true, detail: false, wind: 'flag' }), l.length);
    l.forEach((f, i) => { m.setMatrixAt(i, M.compose(P.set(f.x, f.y, f.z), Q.setFromAxisAngle(UP, yaw), S.set(f.w, f.h, 1))); m.setColorAt(i, C.setHex(f.hex)); });
    m.name = 'flags'; m.userData.noSun = true; m.computeBoundingSphere(); nearOnly(m, 380); out.push(m);
  }
  if (pennants.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0, -1, 0, 0.5, 0, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    const m = new THREE.InstancedMesh(paintOf(g, 1), toon(0xffffff, { bands: 2, side: THREE.DoubleSide, paintMask: true, detail: false, wind: 'hang' }), pennants.length);
    pennants.forEach((f, i) => { m.setMatrixAt(i, M.compose(P.set(f.x, f.y, f.z), Q.setFromAxisAngle(UP, -f.a), S.set(f.w, f.h, 1))); m.setColorAt(i, C.setHex(f.hex)); });
    m.name = 'pennants'; m.userData.noSun = true; m.computeBoundingSphere(); nearOnly(m, 160); out.push(m);
  }
  strikeFlags();
  return out;
}
