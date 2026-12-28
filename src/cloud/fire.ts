import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, deleteUser, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth,
  onAuthStateChanged, reauthenticateWithPopup, signInWithCredential, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import { Bytes, collection, connectFirestoreEmulator, deleteDoc, doc, getDocs, getFirestore, increment, runTransaction, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore/lite';
import { cellOf, type Hunt } from '../game/hunts';
import type { CloudConfig } from './config';

// Firebase, and nothing else that knows it's Firebase. Only fetched by those who sign in (sync.ts).

export interface Kept { v: number; z: Uint8Array }

export function connect(config: CloudConfig, emulator?: { auth: string; store: number }) {
  const app = initializeApp(config);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  const db = getFirestore(app);
  if (emulator) { connectAuthEmulator(auth, emulator.auth, { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', emulator.store); }
  const google = () => { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };
  const mine = (u: User) => doc(db, 'saves', u.uid);
  const who = () => { if (!auth.currentUser) throw Object.assign(new Error('signed out'), { code: 'auth/signed-out' }); return auth.currentUser; };
  return {
    ready: () => auth.authStateReady(),
    get uid() { return auth.currentUser?.uid ?? null; },
    get email() { return auth.currentUser?.email ?? ''; },
    onUser: (f: () => void) => onAuthStateChanged(auth, f),
    /** (straight from a click: the browser won't open the window otherwise) */
    async signIn(test?: string) { await (test ? signInWithCredential(auth, GoogleAuthProvider.credential(test)) : signInWithPopup(auth, google())); },
    signOut: () => signOut(auth),
    /** read the save and put `next` in its place, nobody else's writing getting in between */
    async exchange(next: (had: Kept | null) => Promise<Kept | null>) {
      const ref = mine(who());
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref), d = s.data() as { v: number; z: Bytes } | undefined;
        const out = await next(d ? { v: d.v, z: d.z.toUint8Array() } : null);
        if (out) tx.set(ref, { v: out.v, z: Bytes.fromUint8Array(out.z), t: serverTimestamp() });
      });
    },
    /** set a photo hunt for everyone, in one of your ten places (whatever was there goes); its id */
    async post(h: Hunt, slot: number) {
      const id = `${who().uid}_${slot}`, r = (v: number, n: number) => Number(v.toFixed(n));
      await setDoc(doc(db, 'hunts', id), { v: 1, lat: r(h.lat, 6), lon: r(h.lon, 6), h: r(h.h, 1), yaw: r(h.yaw, 0), pitch: r(h.pitch, 0), fov: r(h.fov, 0), clue: h.clue, who: h.who, cell: cellOf(h.lat, h.lon), n: h.n, found: 0, t: serverTimestamp() });
      return id;
    },
    drop: (id: string) => deleteDoc(doc(db, 'hunts', id)),
    /** you've found one: whoever set it sees one more (once: there's a note of it by your save) */
    async foundIt(h: Hunt) {
      const u = who();
      if (!h.id || h.id.startsWith(`${u.uid}_`)) return;
      const b = writeBatch(db);
      b.set(doc(db, 'saves', u.uid, 'found', `${h.id}_${h.n}`), { t: serverTimestamp() });
      b.update(doc(db, 'hunts', h.id), { found: increment(1) });
      await b.commit();
    },
    /** the save, the hunts, the notes and the account, gone */
    async remove() {
      const u = who();
      // (Google wants to see you again first, if it's been a while)
      if (Date.now() - Date.parse(u.metadata.lastSignInTime ?? '0') > 240_000) await reauthenticateWithPopup(u, google());
      const notes = await getDocs(collection(db, 'saves', u.uid, 'found')).catch(() => null), all = [...Array.from({ length: 10 }, (_, i) => doc(db, 'hunts', `${u.uid}_${i}`)), ...(notes?.docs.map((d) => d.ref) ?? []), mine(u)];
      for (let i = 0; i < all.length; i += 400) { const b = writeBatch(db); for (const d of all.slice(i, i + 400)) b.delete(d); await b.commit(); }
      await deleteUser(u);
    },
  };
}
export type Fire = ReturnType<typeof connect>;
