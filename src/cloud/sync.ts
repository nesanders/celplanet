import { CLOUD, type CloudConfig } from './config';
import type { Fire, Kept } from './fire';
import { gather, pack, store, unpack } from './keep';
import { digest, merge, rejoin, type Save } from './merge';

// The same progress on all your devices, for those who sign in (Settings; nobody's ever asked to).
// The save in this browser stays the one the game reads and writes. The cloud has one document per
// player: their save, packed, with a note for each device of what it held when it last synced, which
// is what the merge (merge.ts) works out the difference from. The note is in there because writing
// to the cloud and writing here can't be done in one go: if the page goes away in between, the next
// sync can tell. A square being skated has its state in memory, so what comes from the cloud is only
// put in this browser's store on the globe; while you skate, a sync just sends.

const NOTE = 'celplanet.cloud', DEVICE = 'celplanet.device', V = 1, BIGGEST = 1_000_000, DEVICES = 20;
/**
 * this browser's note: whose save it's synced with (`on`: still is), how many times, and what was here
 * then. `line` names the save and any started afresh from a device that had it: signed in to another
 * of the same line, it's known what the two already have in common
 */
interface Note { uid: string; on: boolean; line: string; n: number; at: number; base: Save }
interface Doc { line: string; save: Save; dev: Record<string, { n: number; t: number; base: Save }> }

export type CloudState = 'off' | 'busy' | 'on' | 'error';

const readNote = (): Note | null => { try { const n = JSON.parse(localStorage.getItem(NOTE) ?? 'null'); return n && typeof n.uid === 'string' ? n : null; } catch { return null; } };
const name = () => Math.random().toString(36).slice(2, 12);
const device = () => { let d = localStorage.getItem(DEVICE); if (!d) localStorage.setItem(DEVICE, (d = name())); return d; };
/** not signed in any more; `gone`: nor is the save there */
const leaveNote = (gone: boolean) => { const n = readNote(); if (n) store({}, { [NOTE]: JSON.stringify({ ...n, on: false, uid: gone ? '' : n.uid } satisfies Note) }); };
const once = async <T>(name: string, f: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(name, f) as Promise<T> : f());
class Gone extends Error {}
class Told extends Error {}

const SAY: Record<string, string> = {
  'auth/popup-blocked': 'YOUR BROWSER BLOCKED THE SIGN-IN WINDOW: ALLOW POP-UPS HERE, THEN TRY AGAIN', 'auth/popup-closed-by-user': 'NOT SIGNED IN', 'auth/cancelled-popup-request': 'NOT SIGNED IN', 'auth/user-cancelled': 'NOT SIGNED IN',
  'auth/network-request-failed': 'NO CONNECTION', 'auth/unauthorized-domain': 'SIGN-IN ISN’T SET UP FOR THIS ADDRESS', 'auth/user-token-expired': 'SIGN IN AGAIN', 'auth/user-not-found': 'SIGN IN AGAIN', 'auth/signed-out': 'SIGN IN AGAIN',
  unavailable: 'NO CONNECTION', 'resource-exhausted': 'BUSY TODAY: IT’LL TRY AGAIN LATER', 'permission-denied': 'THE CLOUD SAID NO', unauthenticated: 'SIGN IN AGAIN',
};

export class Cloud {
  state: CloudState = 'off';
  /** what to say about it, if anything */
  word = '';
  private fire: Fire | null = null;
  private loading: Promise<Fire> | null = null;
  private run: Promise<void> | null = null;
  private last = 0;
  private sent = '';
  private letGo: (() => void) | null = null;

  /**
   * `canTake`: nothing in memory would write over what's put in the store now; `took`: something new was
   * put there, and these favourites went from it; `changed`: the state or the word did
   */
  constructor(private config: CloudConfig | null, private hooks: { canTake(): boolean; took(gone: { lat: number; lon: number }[]): void; changed(): void }, private emulator?: { auth: string; store: number }) {}

  get available() { return !!this.config; }
  get signedIn() { return !!this.fire?.uid; }
  get email() { return this.fire?.email ?? ''; }
  get at() { return readNote()?.at ?? 0; }
  /** (or was last time, and it hasn't been looked at yet) */
  get wanted() { return this.available && !!readNote()?.on; }

  private set(state: CloudState, word = '') { this.state = state; this.word = word; this.hooks.changed(); }

  /** fetch what signing in takes (ahead of the click that opens the window, which has to be quick) */
  load(): Promise<Fire> {
    if (!this.config) return Promise.reject(new Error('no cloud'));
    return (this.loading ??= import('./fire').then(async (m) => {
      const f = m.connect(this.config!, this.emulator);
      await f.ready();
      this.fire = f;
      f.onUser(() => { if (!f.uid && this.state !== 'off') this.set('off', this.word); });
      this.hooks.changed();
      return f;
    }).catch((e) => { this.loading = null; throw e; }));
  }
  get loaded() { return !!this.fire; }

  /** at the start: if this browser was signed in, catch up */
  async start() {
    if (!this.wanted) return;
    this.set('busy');
    try { const f = await this.load(); if (!f.uid) { this.set('off', 'SIGN IN AGAIN'); return; } } catch { this.set('error', 'NO CONNECTION'); return; }
    await this.sync();
  }

  async signIn(test?: string) {
    if (!this.fire) { this.set(this.state, 'ONE MOMENT…'); await this.load().then(() => this.set(this.state), () => this.set('error', 'NO CONNECTION')); return; }
    try { const p = this.fire.signIn(test); this.set('busy', 'IN THE OTHER WINDOW…'); await p; } catch (e) { this.set('off', this.words(e)); return; }
    void navigator.storage?.persist?.();
    await this.sync();
  }
  async signOut() {
    await this.sync();
    try { await this.fire?.signOut(); } catch { /* it's only this browser's */ }
    // (the note stays, so signing in again carries on from here)
    leaveNote(false);
    this.set('off', 'SIGNED OUT · YOUR PROGRESS IS STILL ON THIS DEVICE');
  }
  async remove() {
    if (!this.fire) return;
    await this.run;
    const p = this.fire.remove();
    this.set('busy');
    try { await p; } catch (e) { this.set('error', `NOT DELETED: ${this.words(e)}`); return; }
    leaveNote(true);
    this.set('off', 'CLOUD SAVE DELETED · YOUR PROGRESS IS STILL ON THIS DEVICE');
  }

  get uid() { return this.fire?.uid ?? null; }
  /** something to do with the cloud, signed in; what went wrong, in words, or null */
  async act(f: (fire: Fire) => Promise<unknown>): Promise<string | null> {
    if (!this.fire?.uid) return 'SIGN IN FIRST';
    try { await f(this.fire); return null; } catch (e) { return this.words(e); }
  }

  /** while a square's being skated (other tabs of the game can tell) */
  playing(on: boolean) {
    this.letGo?.(); this.letGo = null;
    if (on && this.available && navigator.locks) void navigator.locks.request('celplanet-play', { mode: 'shared' }, () => new Promise<void>((r) => { this.letGo = r; }));
  }

  /** now and then: not if there's been one in the last `gap` seconds */
  nudge(gap: number) {
    // (it couldn't be reached at the start: from the top)
    if (!this.fire) { if (this.state === 'error' && navigator.onLine) void this.start(); return; }
    if (this.signedIn && !this.run && Date.now() - this.last > gap * 1000) void this.sync();
  }
  /** the one under way, if there is, or `ms` if that's sooner */
  settled(ms: number): Promise<unknown> { return this.state === 'busy' && this.wanted ? Promise.race([this.run ?? this.loading, new Promise((r) => setTimeout(r, ms))]).catch(() => {}) : Promise.resolve(); }

  sync(): Promise<void> { return (this.run ??= this.go().finally(() => { this.run = null; })); }

  private async go() {
    const f = this.fire;
    if (!f?.uid) return;
    // (sending only, and nothing new to send)
    if (!this.hooks.canTake() && this.state === 'on' && gather().text === this.sent) { this.last = Date.now(); return; }
    this.set('busy');
    try { await once('celplanet-sync', () => this.meet(f)); this.set('on'); }
    catch (e) {
      if (e instanceof Gone) {
        leaveNote(true);
        await f.signOut().catch(() => {});
        this.set('off', 'THE CLOUD SAVE WAS DELETED ON ANOTHER DEVICE · THIS ONE STILL HAS YOUR PROGRESS');
      } else { this.set(f.uid ? 'error' : 'off', this.words(e)); }
    }
    this.last = Date.now();
  }

  private async meet(f: Fire) {
    const uid = f.uid!, id = device(), old = readNote(), note = old?.uid === uid ? old : null, mine = gather(), held = digest(mine.save);
    let whole: Save = mine.save, n = 0, line = '';
    await f.exchange(async (had: Kept | null) => {
      if (!had && note) throw new Gone();
      if (had && had.v > V) throw new Told('THIS TAB IS AN OLD VERSION OF THE GAME: RELOAD IT');
      const d: Doc = had ? ((await unpack(had.z)) as Doc) : { line: old?.line ?? name(), save: {}, dev: {} }, me = d.dev[id];
      line = d.line;
      // (if the cloud heard from here once more than there's a note of, the page went before it was made)
      const base = me && me.n > (note?.n ?? 0) ? me.base : note?.base ?? {};
      whole = !note && !me && old?.line === d.line ? rejoin(old.base, mine.save, d.save) : merge(base, mine.save, d.save);
      n = Math.max(me?.n ?? 0, note?.n ?? 0);
      if (had && JSON.stringify(whole) === JSON.stringify(d.save)) return null;
      n++;
      const dev = Object.fromEntries(Object.entries({ ...d.dev, [id]: { n, t: Date.now(), base: held } }).sort((a, b) => b[1].t - a[1].t).slice(0, DEVICES));
      const z = await pack({ line, save: whole, dev } satisfies Doc);
      if (z.length > BIGGEST) throw new Told('TOO MUCH TO KEEP IN THE CLOUD');
      return { v: V, z };
    });
    this.sent = mine.text;
    const tell = (base: Save) => ({ [NOTE]: JSON.stringify({ uid, on: true, line, n, at: Date.now(), base } satisfies Note) });
    const others = !!(await navigator.locks?.query())?.held?.some((l) => l.name === 'celplanet-play');
    if (this.hooks.canTake() && !others) {
      // (whatever's changed here in the meantime, on top)
      const now = gather(), out = merge(held, now.save, whole);
      if (store(out, tell(digest(whole)))) {
        const after = gather();
        this.sent = JSON.stringify(out) === JSON.stringify(whole) ? after.text : '';
        if (after.text !== now.text) {
          type F = { lat: number; lon: number }[];
          const left = new Set(((after.save['celplanet-favs'] ?? []) as F).map((v) => `${v.lat},${v.lon}`));
          this.hooks.took(((now.save['celplanet-favs'] ?? []) as F).filter((v) => !left.has(`${v.lat},${v.lon}`)));
        }
        return;
      }
    }
    store({}, tell(held));
  }

  private words(e: unknown) {
    console.warn('sync', e);
    if (e instanceof Told) return e.message;
    return SAY[(e as { code?: string })?.code ?? ''] ?? (navigator.onLine ? 'IT DIDN’T WORK: TRY AGAIN IN A WHILE' : 'NO CONNECTION');
  }
}

/** (tests, on a dev server only, run against Firebase's emulators) */
export const makeCloud = (hooks: ConstructorParameters<typeof Cloud>[1]) => {
  if (import.meta.env.DEV && localStorage.getItem('cel.emulator')) return new Cloud({ apiKey: 'demo', authDomain: 'demo-cel.firebaseapp.com', projectId: 'demo-cel', appId: 'demo' }, hooks, { auth: 'http://127.0.0.1:9099', store: 8085 });
  return new Cloud(CLOUD, hooks);
};
