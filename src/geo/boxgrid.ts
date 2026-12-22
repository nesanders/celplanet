/** Which of many boxes a point might be in, in the order they were given. */
export class BoxGrid {
  private cells = new Map<number, number[]>();
  constructor(boxes: { minX: number; maxX: number; minZ: number; maxZ: number }[], private cell = 40) {
    boxes.forEach((b, i) => {
      for (let cz = Math.floor(b.minZ / cell); cz <= Math.floor(b.maxZ / cell); cz++) for (let cx = Math.floor(b.minX / cell); cx <= Math.floor(b.maxX / cell); cx++) {
        const k = cz * 65536 + cx, l = this.cells.get(k);
        if (l) l.push(i); else this.cells.set(k, [i]);
      }
    });
  }
  at(x: number, z: number): readonly number[] { return this.cells.get(Math.floor(z / this.cell) * 65536 + Math.floor(x / this.cell)) ?? NONE; }
}
const NONE: readonly number[] = [];
