import { huntText, readHunt, type Hunt } from './hunts';

// A link to where you are, with as much of how you're playing it as you care to put in. Whoever opens
// it gets those for this visit only: their own settings are as they left them afterwards.
//   ?at=lat,lon &name=…        the square
//   &mode=game|free            game mode, or free skate
//   &time=day|sunset|night     what time it is there
//   &pos=lat,lon,h,facing      where to start (h: metres up from the ground, facing: degrees)
//   &way=lat,lon               a waypoint flag
//   &shot=…                    a photo to find (hunts.ts)

export interface Arrive { pos: { lat: number; lon: number; h: number; yaw: number } | null; way: { lat: number; lon: number } | null; shot: Hunt | null }
/** the parts of a link that are for the first square only */
export const LINK_KEYS = ['mode', 'time', 'pos', 'way', 'shot'];
const nums = (s: string | null, n: number) => { const p = (s ?? '').split(',').map(Number); return p.length >= n && p.every(isFinite) ? p : null; };
export function readLink(q: URLSearchParams): Arrive {
  const p = nums(q.get('pos'), 4), w = nums(q.get('way'), 2);
  return { pos: p && { lat: p[0], lon: p[1], h: Math.max(0, Math.min(900, p[2])), yaw: p[3] }, way: w && { lat: w[0], lon: w[1] }, shot: readHunt(q.get('shot')) };
}

export interface Share { at: { lat: number; lon: number; name: string }; mode?: 'game' | 'free'; time?: string; pos?: Arrive['pos']; way?: Arrive['way']; shot?: Hunt | null }
export function linkTo(s: Share): string {
  const u = new URL(location.origin + location.pathname), set = (k: string, v: string | undefined | null) => { if (v) u.searchParams.set(k, v); };
  set('at', `${s.at.lat.toFixed(5)},${s.at.lon.toFixed(5)}`); set('name', s.at.name); set('mode', s.mode); set('time', s.time);
  if (s.pos) set('pos', [s.pos.lat.toFixed(6), s.pos.lon.toFixed(6), s.pos.h.toFixed(1), s.pos.yaw.toFixed(0)].join());
  if (s.way) set('way', `${s.way.lat.toFixed(6)},${s.way.lon.toFixed(6)}`);
  if (s.shot) set('shot', huntText(s.shot));
  return u.toString().replace(/%2C/g, ',');
}

/** the phone's (or the computer's) own way of sending things, if the browser has it; 'no': it hasn't, or wouldn't */
export async function sendOut(title: string, text: string, url: string): Promise<'sent' | 'stopped' | 'no'> {
  if (!navigator.share) return 'no';
  try { await navigator.share({ title, text, url }); return 'sent'; } catch (e) { return (e as Error).name === 'AbortError' ? 'stopped' : 'no'; }
}
/** an email with it in, in whatever they write emails with */
export function mailOut(subject: string, body: string) {
  const a = document.createElement('a');
  a.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  a.click();
}
