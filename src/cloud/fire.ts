import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, deleteUser, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth,
  onAuthStateChanged, reauthenticateWithPopup, signInWithCredential, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import { Bytes, connectFirestoreEmulator, deleteDoc, doc, getFirestore, runTransaction, serverTimestamp } from 'firebase/firestore/lite';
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
    /** the save and the account, gone */
    async remove() {
      const u = who();
      // (Google wants to see you again first, if it's been a while)
      if (Date.now() - Date.parse(u.metadata.lastSignInTime ?? '0') > 240_000) await reauthenticateWithPopup(u, google());
      await deleteDoc(mine(u));
      await deleteUser(u);
    },
  };
}
export type Fire = ReturnType<typeof connect>;
