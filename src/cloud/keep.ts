import { digest, merge, type Save } from './merge';

// What of this browser's store is your progress (and goes with you to another device), and reading
// and writing it all at once. The settings that suit you go too (who you skate as, how it's steered,
// how much it helps); the ones that suit the device (graphics, sound) stay behind. So do pictures and
// maps, which are kept elsewhere and are big.

const KEYS = ['celplanet.progress', 'celplanet.guide', 'celplanet.photos', 'celplanet.walls', 'celplanet.tags.geo', 'celplanet.tag', 'celplanet-favs', 'celplanet.routes', 'celplanet.locals', 'cel.secrets', 'celplanet.name'];
/** in with the rest of the settings in the store, and on its own in a save */
const PREFS = 'celplanet.prefs', SETTINGS = 'celplanet-settings';
export const YOURS = ['who', 'keys', 'cam', 'invertY', 'stick', 'shake', 'boost', 'helpers', 'free', 'rooms', 'sights', 'voices', 'menuMusic', 'time', 'map'] as const;
const read = (k: string): Record<string, unknown> => { try { const v = JSON.parse(localStorage.getItem(k) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const FAMILIES = ['celplanet.flair.', 'celplanet.walls2.'];
const mine = (k: string) => KEYS.includes(k) || FAMILIES.some((f) => k.startsWith(f));

/** everything there is to keep, as it is now (the text of it too, to tell if it's changed) */
export function gather(): { save: Save; text: string } {
  const save: Save = {}, text: string[] = [];
  for (const k of Object.keys(localStorage).filter(mine).sort()) {
    const s = localStorage.getItem(k)!;
    try {
      const v = JSON.parse(s);
      if (v === null) continue;
      // (the album's pictures aren't in here, so nor is the list of them)
      save[k] = k === 'celplanet.photos' ? { done: Array.isArray(v.done) ? v.done : [], now: Array.isArray(v.now) ? v.now : [] } : v;
      text.push(k, s);
    } catch { /* not ours, or broken: leave it be */ }
  }
  const all = read(SETTINGS), prefs = Object.fromEntries(YOURS.filter((k) => all[k] !== undefined).map((k) => [k, all[k]]));
  if (Object.keys(prefs).length) { save[PREFS] = prefs; text.push(PREFS, JSON.stringify(prefs)); }
  return { save, text: text.join('\n') };
}

/** put a whole save in the store, with `also` (the note of what's synced): all of it or, if it won't fit, none */
export function store(save: Save, also: Record<string, string> = {}): boolean {
  const was = new Map<string, string | null>();
  try {
    for (const [q, v] of Object.entries(save)) {
      const k = q === PREFS ? SETTINGS : q;
      if (q !== PREFS && !mine(k)) continue;
      const out = q === PREFS ? { ...read(SETTINGS), ...Object.fromEntries(Object.entries((v ?? {}) as object).filter(([f]) => (YOURS as readonly string[]).includes(f))) } : k === 'celplanet.photos' ? { ...JSON.parse(localStorage.getItem(k) ?? '{}'), ...(v as object) } : v;
      const s = JSON.stringify(out), o = localStorage.getItem(k);
      if (s === o) continue;
      was.set(k, o); localStorage.setItem(k, s);
    }
    for (const [k, s] of Object.entries(also)) { was.set(k, localStorage.getItem(k)); localStorage.setItem(k, s); }
    return true;
  } catch {
    for (const [k, o] of was) { try { if (o === null) localStorage.removeItem(k); } catch { /* going back */ } }
    for (const [k, o] of was) { try { if (o !== null) localStorage.setItem(k, o); } catch { /* going back */ } }
    return false;
  }
}

// ---- packed small, for sending -------------------------------------------------------------------
const pipe = async (b: Uint8Array, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(t)).arrayBuffer());
export const pack = (v: unknown) => pipe(new TextEncoder().encode(JSON.stringify(v)), new CompressionStream('gzip'));
export const unpack = async (b: Uint8Array): Promise<unknown> => JSON.parse(new TextDecoder().decode(await pipe(b, new DecompressionStream('gzip'))));

/** take in a save from somewhere else (once: `id` says whose, and what it brought last time) */
export function takeIn(id: string, save: Save): boolean {
  const KEY = 'celplanet.carried', all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Save>;
  // (what's here stands, and what's come is new to it)
  const next = merge(all[id] ?? {}, save, gather().save);
  return store(next, { [KEY]: JSON.stringify({ ...all, [id]: digest(save) }) });
}
