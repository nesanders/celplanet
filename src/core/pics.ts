// A little store of pictures on this device (the field guide's, and your photo album): too many
// bytes for localStorage, and not worth losing to a cleared map cache.

const NAME = 'celplanet.pics', STORE = 'pics';
let db: Promise<IDBDatabase | null> | null = null;
const open = () => (db ??= new Promise((ok) => {
  try {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); } // (private browsing: pictures last as long as the page)
}));
const kept = new Map<string, Blob>();

async function ask<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await open();
  if (!d) return undefined;
  return new Promise((ok) => {
    try { const r = f(d.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); } catch { ok(undefined); }
  });
}

export async function putPic(key: string, pic: Blob) { if (!(await open())) kept.set(key, pic); await ask('readwrite', (s) => s.put(pic, key)); }
export async function getPic(key: string) { return kept.get(key) ?? (await ask<Blob>('readonly', (s) => s.get(key) as IDBRequest<Blob>)); }
export async function dropPic(key: string) { kept.delete(key); await ask('readwrite', (s) => s.delete(key)); }
export const toJpeg = (c: HTMLCanvasElement, q = 0.82) => new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q));
