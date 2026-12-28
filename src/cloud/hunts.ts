import { cellsOf, tidyHunt, type Hunt } from '../game/hunts';
import { CLOUD } from './config';

// The hunts players have set, read straight over the web: anyone can, signed in or not, and none of
// Firebase has to be fetched for it. Kept a while in the browser, so a square asks once in a few hours.

const emu = import.meta.env.DEV && localStorage.getItem('cel.emulator');
const P = emu ? 'demo-cel' : CLOUD?.projectId;
const URL_ = `${emu ? 'http://127.0.0.1:8085' : 'https://firestore.googleapis.com'}/v1/projects/${P}/databases/(default)/documents:runQuery${emu ? '' : `?key=${CLOUD?.apiKey}`}`;
const KEY = 'celplanet.hunts.cache';
type Cache = Record<string, { t: number; l: Hunt[] }>;
const cache = (): Cache => { try { const c = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return c && typeof c === 'object' ? c : {}; } catch { return {}; } };

interface Val { stringValue?: string; integerValue?: string; doubleValue?: number }
async function ask(name: string, keep: number, query: object): Promise<Hunt[]> {
  if (!P) return [];
  const c = cache(), had = c[name];
  if (had && Date.now() - had.t < keep) return had.l;
  try {
    const r = await fetch(URL_, { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'hunts' }], ...query } }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const l: Hunt[] = [];
    for (const { document: d } of (await r.json()) as { document?: { name: string; fields: Record<string, Val> } }[]) {
      if (!d) continue;
      const f = Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, v.doubleValue ?? v.integerValue ?? v.stringValue])), h = tidyHunt({ ...f, id: d.name.split('/').pop() });
      if (h) l.push(h);
    }
    const now = Object.entries({ ...c, [name]: { t: Date.now(), l } }).sort((a, b) => b[1].t - a[1].t).slice(0, 12);
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(now))); } catch { /* full */ }
    return l;
  } catch (e) { console.info('hunts', e); return had?.l ?? []; }
}

const PROJECT = `projects/${P}/databases/(default)/documents/hunts`;
/** those in a square */
export const huntsIn = (lat: number, lon: number, half: number) => ask(`${lat},${lon}`, 4 * 3600_000, {
  where: { fieldFilter: { field: { fieldPath: 'cell' }, op: 'IN', value: { arrayValue: { values: cellsOf(lat, lon, half).map((s) => ({ stringValue: s })) } } } }, limit: 24,
});
/** the latest from anywhere */
export const newHunts = () => ask('new', 600_000, { orderBy: [{ field: { fieldPath: 't' }, direction: 'DESCENDING' }], limit: 12 });
/** one player's own */
export const huntsBy = (uid: string) => ask('mine', 60_000, {
  where: { compositeFilter: { op: 'AND', filters: [['GREATER_THAN_OR_EQUAL', `${uid}_0`], ['LESS_THAN_OR_EQUAL', `${uid}_9`]].map(([op, id]) => ({ fieldFilter: { field: { fieldPath: '__name__' }, op, value: { referenceValue: `${PROJECT}/${id}` } } })) } }, limit: 10,
});
/** something's changed: ask again next time */
export const forgetHunts = () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } };
