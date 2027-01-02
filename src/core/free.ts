// Giving memory back. The browser clears up what's finished with in its own time, and while a city's being
// built that let half a gigabyte pile up, on phones with four to go round: for a minute after, everything
// ran at a fraction of its speed while the phone put memory away. A big array that's done with can be
// handed back there and then.

type Movable = ArrayBuffer & { transfer?(bytes?: number): ArrayBuffer };

/** done with, for good: nothing may look at them again (they come out empty) */
export function freeNow(...l: (ArrayLike<number> | ArrayBufferView | null | undefined)[]) {
  for (const a of l) {
    const b = a && ArrayBuffer.isView(a) ? (a.buffer as Movable) : null;
    if (b?.byteLength && b.transfer) try { b.transfer(0); } catch { /* (somebody else's: a canvas's pixels, say) */ }
  }
}
/** the same numbers in an array this long, in the same place if there's room; the old one's gone */
export function resize<T extends Float32Array | Uint32Array | Uint16Array | Int8Array | Uint8Array | Int32Array>(a: T, n: number): T {
  const T = a.constructor as new (b: ArrayBuffer | number) => T, b = a.buffer as Movable;
  if (b.transfer && a.byteOffset === 0 && b.byteLength) return new T(b.transfer(n * a.BYTES_PER_ELEMENT));
  const out = new T(n); out.set(a.subarray(0, Math.min(n, a.length)) as never); return out;
}
