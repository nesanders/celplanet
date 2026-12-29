/** a stable 32-bit seed for a location, so street life starts out the same for everyone */
export function seedFor(lat: number, lon: number): number {
  let h = 2166136261;
  for (const ch of `${lat.toFixed(5)},${lon.toFixed(5)}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
