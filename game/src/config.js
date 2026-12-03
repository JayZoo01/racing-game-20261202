// Golden Hour Grand Prix — tuning constants, palette, track points, rivals.
// Original code, written from scratch for this game. Plain ES module, no deps.

export const CANVAS_W = 1280;
export const CANVAS_H = 720;

// World-space circuit control points (y down, world ~4200 x 2600).
// Shape: long start/finish straight along the bottom with a slight kink,
// a tight hairpin at the east end (track doubles back on itself), then an
// S-curve section across the north before the west side drops back down.
export const TRACK_POINTS = [
  [740, 2080],
  [1350, 2120],
  [2050, 2050],
  [2700, 2100],
  [3300, 2070],
  [3750, 1960],
  [3920, 1700],
  [3780, 1440],
  [3350, 1360],
  [2850, 1180],
  [2350, 1330],
  [1850, 1140],
  [1350, 1250],
  [1150, 1180],
  [989, 1129],
  [791, 1211],
  [709, 1409],
  [560, 1750],
];

export const TRACK_HALF_WIDTH = 58;
export const CHECKPOINT_COUNT = 8;
export const TOTAL_LAPS = 3;

export const PLAYER = { name: 'You', color: '#f5b301', number: 7 };

export const RIVALS = [
  { name: 'Mara', color: '#e63946', number: 3, pace: 1.0, offset: -18 },
  { name: 'Kito', color: '#2a9d8f', number: 12, pace: 0.985, offset: 20 },
  { name: 'Sable', color: '#7b5cff', number: 21, pace: 0.97, offset: -8 },
  { name: 'Rosa', color: '#ff7bac', number: 44, pace: 0.955, offset: 14 },
  { name: 'Finn', color: '#3fa7ff', number: 9, pace: 0.94, offset: 0 },
];

// Speeds in px/s, turn rates in rad/s.
export const TUNING = {
  accel: 520,
  brake: 950,
  reverseMax: 170,
  maxSpeed: 640,
  boostMax: 840,
  boostAccel: 950,
  turnBase: 2.7,
  driftTurn: 3.6,
  offTrackDrag: 0.55,
  wallScrub: 0.55,
};

// Golden-hour sunset palette.
export const PALETTE = {
  skyTop: '#2b1a5e',
  skyMid: '#c2410c',
  skyLow: '#f59e0b',
  sea: '#1d4e6b',
  grass: '#7c8f3d',
  grassDark: '#687e31',
  grassLight: '#93a94e',
  asphalt: '#3a3a40',
  asphaltEdge: '#e8e8e8',
  curbRed: '#d43d2a',
  curbWhite: '#f5f0e6',
  sand: '#d9b380',
};

// mulberry32 — small deterministic seeded RNG returning () => [0, 1).
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
