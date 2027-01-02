import { gather, pack, takeIn, unpack } from './keep';

// The site answers at http:// and at https://, and a browser keeps a separate store for each: what
// you'd earned at one wasn't there at the other. So the http one hands its store over (packed, in
// the address after the #, which never leaves the browser) and sends you to https, where it's added
// to what's there. ?stay=1 stays on http.

const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** the longest address every browser takes, near enough */
const LONGEST = 900_000;

async function leave() {
  const to = `https://${location.host}${location.pathname}`;
  // (only if there's an https to go to)
  await fetch(`${to}favicon.svg`, { mode: 'no-cors', cache: 'no-store' });
  const { save } = gather();
  let hash = location.hash;
  if (Object.keys(save).length) {
    const id = localStorage.getItem('celplanet.carryid') ?? Math.random().toString(36).slice(2, 12);
    localStorage.setItem('celplanet.carryid', id);
    hash = `#carry=${b64(await pack({ id, save, settings: localStorage.getItem('celplanet-settings') }))}`;
    if (hash.length > LONGEST) return;
  }
  location.replace(to + location.search + hash);
}

async function arrive() {
  const text = location.hash.slice('#carry='.length);
  history.replaceState(null, '', location.pathname + location.search);
  const v = (await unpack(un64(text))) as { id?: unknown; save?: unknown; settings?: unknown };
  if (typeof v.id !== 'string' || !v.save || typeof v.save !== 'object') return;
  // (anyone can make a link: only the http page's own hand-over goes in without asking)
  if (!document.referrer.startsWith(`http://${location.host}/`) && !confirm('This link contains Cel Planet progress. Add it to yours?')) return;
  if (!takeIn(v.id, v.save as Record<string, unknown>)) return;
  if (typeof v.settings === 'string' && !localStorage.getItem('celplanet-settings')) localStorage.setItem('celplanet-settings', v.settings);
  // (the game was already reading its store)
  location.reload();
}

/** a real name on the web, not this machine or an address on the local network */
const named = /[a-z]/i.test(location.hostname) && location.hostname.includes('.');
if (location.protocol === 'http:' && named && new URLSearchParams(location.search).get('stay') !== '1') leave().catch(() => { /* no https here, or offline: carry on */ });
else if (location.hash.startsWith('#carry=')) arrive().catch(() => { /* not a save */ });
