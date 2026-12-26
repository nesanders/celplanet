// A rough climate for any point on Earth, good enough to paint the ground: how dry it is, how cold,
// how tropical, and where the snowline sits. Dry belts are hand-drawn boxes around the world's
// deserts and steppes (soft at the edges); cold and snow come from latitude, raised where it's dry.

export interface Climate {
  /** 0 wet .. 1 desert */
  arid: number;
  /** 0 temperate .. 1 polar */
  cold: number;
  /** 0 .. 1 lush tropics */
  tropic: number;
  /** metres above sea level where the permanent snow starts */
  snowline: number;
  /** metres above sea level where trees stop */
  treeline: number;
}

/** [latS, latN, lonW, lonE, aridity] */
const DRY: [number, number, number, number, number][] = [
  [15, 32, -17, 35, 1], // Sahara
  [12, 32, 35, 60, 1], // Arabia
  [25, 38, 55, 72, 0.8], // Iran, Afghanistan, Pakistan
  [24, 30, 69, 75, 0.7], // Thar
  [36, 42, 76, 92, 1], // Taklamakan
  [38, 48, 55, 76, 0.65], // Central Asian steppe and deserts
  [40, 47, 92, 115, 0.8], // Gobi
  [28, 37, 78, 100, 0.55], // Tibetan plateau: cold and dry
  [-32, -18, 118, 145, 0.85], // Australian interior
  [-30, -17, 12, 26, 0.8], // Kalahari and Namib
  [0, 12, 40, 51, 0.6], // Horn of Africa
  [12, 17, -17, 38, 0.45], // Sahel
  [23, 38, -118, -103, 0.8], // US South-West and northern Mexico
  [37, 43, -120, -110, 0.55], // Great Basin
  [-30, -5, -76, -68, 0.9], // Atacama and the Peruvian coast
  [-50, -38, -72, -64, 0.5], // Patagonia
  // summer-dry Mediterranean climates: the hills go gold and grey-green, not lawn green
  [36, 41.5, 19.5, 29, 0.5], // Greece and the Aegean
  [36, 40.5, -9.5, 0.5, 0.5], // central and southern Iberia
  [36.5, 38.5, 12, 16.5, 0.45], // Sicily and Calabria
  [31, 37.5, 34, 43, 0.7], // the Levant's interior
  [34, 39, -123, -119, 0.45], // coastal California
  [-35.5, -31, -72, -70, 0.45], // central Chile
  [-34.5, -32, 17.5, 20, 0.45], // the Western Cape
];

export function climateAt(lat: number, lon: number): Climate {
  let arid = 0;
  for (const [s, n, w, e, a] of DRY) {
    // distance outside the box, in degrees (0 inside): fade over ~3 degrees
    const dLat = Math.max(s - lat, 0, lat - n), dLon = Math.max(w - lon, 0, lon - e);
    const d = Math.hypot(dLat, dLon * Math.cos((lat * Math.PI) / 180));
    arid = Math.max(arid, a * Math.max(0, 1 - d / 3));
  }
  // Antarctica: ice, and bare rock and scree where the wind keeps it clear
  if (lat < -60) return { arid: 1, cold: 1, tropic: 0, snowline: 90, treeline: -2000 };
  const al = Math.abs(lat);
  const cold = Math.min(1, Math.max(0, (al - 55) / 20));
  const tropic = Math.max(0, 1 - al / 22) * (1 - arid);
  // the snowline: ~5 km in the tropics, falling toward the poles, higher where it's dry
  const snowline = Math.max(150, (al <= 25 ? 5000 : 5000 - (al - 25) * 105) + arid * 600);
  const treeline = Math.max(0, snowline - 1100 - cold * 300);
  return { arid, cold, tropic, snowline, treeline };
}
