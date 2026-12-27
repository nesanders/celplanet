// The Firebase project the optional sign-in uses (Firebase console → Project settings → Your apps).
// These aren't secrets: they only say which project; firebase/firestore.rules says who may read what.
// Null: no sign-in anywhere in the game.

export interface CloudConfig { apiKey: string; authDomain: string; projectId: string; appId: string }
export const CLOUD: CloudConfig | null = null;
