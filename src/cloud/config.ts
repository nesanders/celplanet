// The Firebase project the optional sign-in uses (Firebase console → Project settings → Your apps).
// These aren't secrets: they only say which project; firebase/firestore.rules says who may read what.
// Null: no sign-in anywhere in the game.

export interface CloudConfig { apiKey: string; authDomain: string; projectId: string; appId: string }
export const CLOUD: CloudConfig | null = {
  apiKey: 'AIzaSyApEXALbIFLXYCDwl4z83zfR5hP0JSHHFU',
  authDomain: 'celplanet.firebaseapp.com',
  projectId: 'celplanet',
  appId: '1:934062633696:web:cdbb9adacd6a88b18e5685',
};
