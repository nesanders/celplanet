/** the fonts painted into textures (signs, tags, shop fronts), waited for once, and not for ever */
let ready: Promise<unknown> | null = null;
export const gameFonts = () => (ready ??= Promise.race([
  Promise.all(['40px "Bungee"', '40px "Permanent Marker"', '20px "Rubik Mono One"'].map((f) => document.fonts.load(f))).catch(() => { /* fall back to system fonts */ }),
  new Promise((r) => setTimeout(r, 3000)),
]));
