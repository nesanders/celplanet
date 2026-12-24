import type * as THREE from 'three';
import type { World } from '../world/collision';

export interface Intent {
  moveX: number; moveZ: number; // desired world direction (x, z), magnitude 0..1
  jump: boolean; jumpPressed: boolean;
  boost: boolean;
  trickPressed: boolean;
  /** the trick button is down */
  trick: boolean;
}

export const emptyIntent = (): Intent => ({ moveX: 0, moveZ: 0, jump: false, jumpPressed: false, boost: false, trickPressed: false, trick: false });

/** what a skater needs from the session it skates in */
export interface SkateCtx {
  readonly timeScale?: number;
  world: World;
  time: number;
  canAct(): boolean;
  styleEvent(text: string, points: number): void;
  comboBanked(points: number, names: string[]): void;
  sfx(name: string, pos?: THREE.Vector3, vol?: number): void;
  sparks(pos: THREE.Vector3, dir: THREE.Vector3, n: number): void;
  /** camera punch, shake and hit-pause (seconds) for an impact */
  jolt?(punch: number, shake?: number, pause?: number): void;
  /** something worth watching happened here (0..1): bystanders react */
  bigMoment?(at: THREE.Vector3, k: number): void;
  /** fell in the water */
  splash(at: THREE.Vector3): void;
}
