import { INK_HEX } from './render/style';
// Central tuning values. Skating physics are inherited from Tokyo Sky Riot so the feel is the same.

export const GAME_TITLE = 'CEL PLANET';
export const GAME_SUBTITLE = 'SKATE ANY SQUARE MILE ON EARTH';

/** one statute mile in metres: the side of every playable square */
export const MILE = 1609.344;
export const HALF = MILE / 2;
/** the map margin around the square, in metres (roads leaving the square still connect) */
export const MARGIN = 40;
/** the topography grid: a little past the square's edge, a point every 4 m (a preset's bundled
 *  grid, tools/bake_elevation.ts, only matches while these stay the same) */
export const TERRAIN_HALF = HALF + 40;
export const TERRAIN_STEP = 4;

export const PHYS = {
  gravity: 18,
  skaterRadius: 0.42,
  maxSpeed: 12.5,
  /** an ordinary push tops out at this share of maxSpeed (boost is unchanged): slower is easier to steer */
  cruise: 0.7,
  boostSpeed: 19,
  accel: 16,
  boostAccel: 30,
  coastDecel: 2.2,
  brakeDecel: 22,
  turnRate: 7.6, // rad/s at low speed
  turnRateFast: 4.8, // rad/s at max speed
  airControl: 5,
  jumpSpeed: 8.6,
  stepHeight: 0.5,
  groundSnap: 0.18,
  maxSubstep: 0.1, // metres of horizontal travel per physics substep
  grindMinSpeed: 7,
  grindAccelSlope: 14,
  grindFriction: 0.4,
  railCatchRadius: 0.55,
  railMagnet: 1.4,
  boostDrain: 0.38, // per second
  boostRegen: 0.03, // passive per second
};

/** player-adjustable tuning (pause menu): boost lasts `boost` times longer and refills `boost` times faster */
export const TUNE = { boost: 3 };
export const BOOST_LEVELS = [1, 2, 3, 5];

export const STYLE = {
  comboWindow: 1.1, // seconds on the ground before a combo banks
  grindPerSec: 120,
  airPerSec: 90,
  boostPerPoint: 1 / 1800,
};

export const COLORS = {
  ink: INK_HEX,
};
