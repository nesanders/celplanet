import * as THREE from 'three';

// Instanced meshes spread over the whole square (trees, grass, bins, bikes, lamps) are one draw
// call each, so they're never frustum culled: every instance in the square costs vertex work every
// frame, mostly for things too far off to make out. This keeps the full set aside and, as the
// player moves, packs only the instances within a radius into the buffer that's drawn.

const ALL = new Set<NearInstances>();

export class NearInstances {
  /** every instance's matrix (and colour), by its own index */
  readonly m: Float32Array;
  readonly c: Float32Array | null;
  /** where each instance sits in the drawn buffer, or -1 when it isn't drawn */
  readonly slot: Int32Array;
  readonly total: number;

  constructor(readonly mesh: THREE.InstancedMesh, public radius: number) {
    this.total = mesh.count;
    this.m = (mesh.instanceMatrix.array as Float32Array).slice(0, this.total * 16);
    this.c = mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice(0, this.total * 3) : null;
    this.slot = new Int32Array(this.total).fill(-1);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ALL.add(this);
  }

  /** move one instance (its own index): kept in the full set and, if drawn, in the buffer */
  setMatrix(idx: number, mtx: THREE.Matrix4) {
    mtx.toArray(this.m, idx * 16);
    let s = this.slot[idx];
    // something that moved into range since the last packing (a can just dropped) joins at the end
    if (s < 0 && (mtx.elements[12] - this.cx) ** 2 + (mtx.elements[14] - this.cz) ** 2 < this.radius * this.radius && this.mesh.count < this.total) {
      s = this.slot[idx] = this.mesh.count++;
      const dc = this.mesh.instanceColor?.array as Float32Array | undefined;
      if (this.c && dc) { dc.set(this.c.subarray(idx * 3, idx * 3 + 3), s * 3); this.mesh.instanceColor!.needsUpdate = true; }
    }
    if (s >= 0) { mtx.toArray(this.mesh.instanceMatrix.array, s * 16); this.mesh.instanceMatrix.needsUpdate = true; }
  }
  private cx = Infinity;
  private cz = Infinity;

  cull(x: number, z: number) {
    this.cx = x; this.cz = z;
    const { m, c, slot, mesh } = this, r2 = this.radius * this.radius;
    const dm = mesh.instanceMatrix.array as Float32Array, dc = mesh.instanceColor?.array as Float32Array | undefined;
    let n = 0;
    for (let i = 0; i < this.total; i++) {
      const dx = m[i * 16 + 12] - x, dz = m[i * 16 + 14] - z;
      if (dx * dx + dz * dz > r2) { slot[i] = -1; continue; }
      slot[i] = n;
      dm.set(m.subarray(i * 16, i * 16 + 16), n * 16);
      if (c && dc) dc.set(c.subarray(i * 3, i * 3 + 3), n * 3);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

/** draw only the instances within `radius` of the player (call once the mesh is filled in) */
export function nearOnly(mesh: THREE.InstancedMesh, radius: number) {
  return new NearInstances(mesh, radius);
}

let lx = Infinity, lz = Infinity, lt = -Infinity;
/** repack every near-only mesh around (x, z): after the player has moved a few metres, or now and then */
export function cullNear(x: number, z: number, now: number, force = false) {
  if (!force && Math.hypot(x - lx, z - lz) < 5 && now - lt < 0.6) return;
  lx = x; lz = z; lt = now;
  for (const n of ALL) n.cull(x, z);
}

/** forget them all (the city is being torn down) */
export function clearNear() { ALL.clear(); lx = lz = Infinity; lt = -Infinity; }
