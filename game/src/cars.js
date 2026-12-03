// Golden Hour Grand Prix — player + AI car physics, laps, ranking.
// Original code, written from scratch. Plain ES module, no deps, no DOM access.
// All speeds px/s, angles radians (0 = +x).

import {
  TRACK_HALF_WIDTH,
  TOTAL_LAPS,
  TUNING,
  PLAYER,
} from './config.js';
import {
  track,
  sampleAt,
  nearestS,
  lateralAt,
  onTrack,
} from './track.js';

const { length: TRACK_LEN } = track;
const TAU = Math.PI * 2;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

// Signed shortest arc-length delta from `from` to `to` (in (-L/2, L/2]).
function wrapDelta(to, from) {
  let d = (to - from) % TRACK_LEN;
  if (d > TRACK_LEN / 2) d -= TRACK_LEN;
  if (d <= -TRACK_LEN / 2) d += TRACK_LEN;
  return d;
}

// Turn-rate shape: weak at a standstill, strong mid-speed, easing at top.
function turnShape(speedRatio) {
  const r = clamp(speedRatio, 0, 1);
  return 0.12 + r * (1.35 - 0.75 * r);
}

export function makeCar(def, gridSlot, trackArg) {
  const t = trackArg || track;
  const slot = clamp(gridSlot | 0, 0, 5);
  const row = Math.floor(slot / 2); // 0 = front row
  const col = slot % 2; // 0 = left, 1 = right
  const back = 46 * (row + 1); // distance behind the start line
  const lateral = col === 0 ? -26 : 26;
  const s = (t.length - back) % t.length;
  const pose = sampleAt(s);
  const nx = -Math.sin(pose.angle);
  const ny = Math.cos(pose.angle);
  const x = pose.x + nx * lateral;
  const y = pose.y + ny * lateral;
  const progress = nearestS(x, y, s);
  const car = {
    name: def.name,
    color: def.color,
    number: def.number,
    isPlayer: def.name === PLAYER.name && def.number === PLAYER.number,
    x,
    y,
    angle: pose.angle,
    speed: 0,
    lap: 0,
    progress,
    totalProgress: progress, // lap 0: lap*length + progress
    nextCheckpoint: 0,
    lapTimes: [],
    lapStart: 0,
    raceTime: 0,
    finished: false,
    finishTime: null,
    boost: 0,
    boosting: false,
    drifting: false,
    offTrack: false,
    smoke: [],
    bestLapMs: null,
    lastLapMs: null,
    // Internal (not part of the display contract).
    slideX: 0,
    slideY: 0,
    pace: typeof def.pace === 'number' ? def.pace : 1,
    offset: typeof def.offset === 'number' ? def.offset : 0,
    wobblePhase: slot * 1.7 + 0.6,
    _unwrapped: progress - t.length,
    _unwrappedPrev: progress - t.length,
    _cpBase: 0, // laps completed for checkpoint counting
    _wallCooldown: 0,
  };
  return car;
}

function ageSmoke(car, dt) {
  for (let i = car.smoke.length - 1; i >= 0; i--) {
    const p = car.smoke[i];
    p.life -= dt;
    if (p.life <= 0) car.smoke.splice(i, 1);
  }
}

export function stepCarCommon(car, dt) {
  if (dt <= 0) return;
  // Integrate: forward motion plus any drift slide velocity.
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  car.x += (fx * car.speed + car.slideX) * dt;
  car.y += (fy * car.speed + car.slideY) * dt;
  // Slide decays quickly once it stops being fed.
  const slideDecay = Math.max(0, 1 - 3.2 * dt);
  car.slideX *= slideDecay;
  car.slideY *= slideDecay;
  if (Math.abs(car.slideX) < 1) car.slideX = 0;
  if (Math.abs(car.slideY) < 1) car.slideY = 0;

  // Off-track drag + speed cap, and the wall clamp.
  const sHint = car.progress;
  car._wallCooldown = Math.max(0, (car._wallCooldown || 0) - dt);
  let s = nearestS(car.x, car.y, sHint);
  let lat = lateralAt(car.x, car.y, s);
  const limit = TRACK_HALF_WIDTH + 26;
  if (Math.abs(lat) > limit) {
    const c = sampleAt(s);
    const nx = -Math.sin(c.angle);
    const ny = Math.cos(c.angle);
    const cl = clamp(lat, -limit, limit);
    car.x = c.x + nx * cl;
    car.y = c.y + ny * cl;
    // Scrub speed at most once per 0.4s: without the cooldown the scrub
    // would fire every frame while the car slides along the wall and pin
    // its speed near zero, so it could never drive away again.
    if (car._wallCooldown <= 0) {
      car.speed *= TUNING.wallScrub;
      car._wallCooldown = 0.4;
    }
    s = nearestS(car.x, car.y, sHint);
    lat = lateralAt(car.x, car.y, s);
  }
  car.offTrack = !onTrack(car.x, car.y, s);
  if (car.offTrack) {
    // Extra rolling drag on grass/sand, and a lower effective top speed.
    car.speed -= car.speed * TUNING.offTrackDrag * dt;
    const cap = TUNING.maxSpeed * 0.55;
    if (car.speed > cap) car.speed = Math.max(cap, car.speed - 700 * dt);
    if (car.speed < -TUNING.reverseMax) car.speed = -TUNING.reverseMax;
  }

  // Progress (continuous unwrapped position for lap/checkpoint logic).
  car._unwrappedPrev = car._unwrapped;
  car._unwrapped += wrapDelta(s, car.progress);
  car.progress = s;
  car.totalProgress = car.lap * TRACK_LEN + car.progress;
  ageSmoke(car, dt);
}

export function updatePlayerCar(car, input, dt) {
  if (dt <= 0 || car.finished) {
    if (car.finished) stepCarCommon(car, dt);
    return;
  }
  const t = TUNING;
  const speedRatio = Math.abs(car.speed) / t.maxSpeed;

  // --- Longitudinal ---
  const boostingNow = !!(
    input.boost &&
    car.boost >= 0.25 &&
    car.speed >= 0
  );
  car.boosting = boostingNow;
  if (boostingNow) {
    car.boost = Math.max(0, car.boost - 0.45 * dt);
    if (car.boost <= 0) car.boosting = false;
  }
  const topSpeed = car.boosting ? t.boostMax : t.maxSpeed;
  const accelRate = car.boosting ? t.boostAccel : t.accel;
  if (input.up) {
    car.speed += accelRate * dt;
  } else if (input.down) {
    if (car.speed > 5) {
      car.speed -= t.brake * dt; // braking
    } else {
      car.speed -= t.accel * 0.6 * dt; // reversing
    }
  } else {
    // Gentle coast drag.
    car.speed -= car.speed * 0.35 * dt;
    if (Math.abs(car.speed) < 4) car.speed = 0;
  }
  if (car.speed > topSpeed) car.speed = Math.max(topSpeed, car.speed - 900 * dt);
  if (car.speed < -t.reverseMax) car.speed = -t.reverseMax;

  // --- Steering ---
  const steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  const drifting = !!input.handbrake && Math.abs(car.speed) > 200;
  car.drifting = drifting;
  const turnRate = drifting ? t.driftTurn : t.turnBase;
  const dir = car.speed >= 0 ? 1 : -1;
  car.angle += steer * turnRate * turnShape(speedRatio) * dir * dt;
  car.angle = wrapAngle(car.angle);

  if (drifting) {
    // Rear slides: velocity direction lags the heading — add lateral slide.
    const px = -Math.sin(car.angle); // left normal
    const py = Math.cos(car.angle);
    const slideMag = car.speed * 0.55;
    car.slideX += px * -steer * slideMag * dt * 2.2;
    car.slideY += py * -steer * slideMag * dt * 2.2;
    // Cap slide magnitude.
    const sm = Math.hypot(car.slideX, car.slideY);
    const smMax = 260;
    if (sm > smMax) {
      car.slideX = (car.slideX / sm) * smMax;
      car.slideY = (car.slideY / sm) * smMax;
    }
    // Smoke from the rear wheels + boost charge.
    const bx = car.x - Math.cos(car.angle) * 14;
    const by = car.y - Math.sin(car.angle) * 14;
    car.smoke.push({ x: bx, y: by, life: 0.55, size: 7 + Math.random() * 6 });
    if (car.smoke.length > 40) car.smoke.splice(0, car.smoke.length - 40);
    car.boost = Math.min(1, car.boost + 0.25 * dt);
  }

  stepCarCommon(car, dt);
}

export function updateRivalCar(car, dt, raceClock, playerTotalProgress) {
  if (dt <= 0 || car.finished) {
    if (car.finished) stepCarCommon(car, dt);
    return;
  }
  const t = TUNING;
  const clockSec = (raceClock || 0) / 1000;

  // Racing line: a lookahead point on the spline, offset sideways with a
  // gentle per-car wobble (occasionally a wider line).
  const lookahead = clamp(120 + Math.abs(car.speed) * 0.35, 120, 360);
  const targetS = car.progress + lookahead;
  const wobble = Math.sin(clockSec * 0.45 + car.wobblePhase) * 14;
  const lat = car.offset + wobble;
  const tp = sampleAt(targetS);
  const tx = tp.x + -Math.sin(tp.angle) * lat;
  const ty = tp.y + Math.cos(tp.angle) * lat;

  // Steer toward the target point.
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const diff = wrapAngle(desired - car.angle);
  const speedRatio = Math.abs(car.speed) / t.maxSpeed;
  const turnRate = t.turnBase * turnShape(speedRatio) * 1.15;
  const maxTurn = turnRate * dt;
  car.angle = wrapAngle(car.angle + clamp(diff, -maxTurn, maxTurn));

  // Target speed: pace * top speed, slower in corners, plus rubber-banding.
  const cornerFactor = clamp(1 / (1 + Math.abs(tp.curvature) * 900), 0.45, 1);
  let targetSpeed = car.pace * t.maxSpeed * cornerFactor;
  const gap = (playerTotalProgress || 0) - car.totalProgress;
  if (gap > 600) targetSpeed *= 1.06; // behind the player: catch up a touch
  else if (gap < -600) targetSpeed *= 0.95; // ahead: ease off a touch

  if (car.speed < targetSpeed) {
    car.speed += t.accel * 0.92 * dt;
    if (car.speed > targetSpeed) car.speed = targetSpeed;
  } else {
    car.speed -= t.brake * 0.7 * dt;
    if (car.speed < targetSpeed) car.speed = targetSpeed;
  }
  car.drifting = false;
  car.boosting = false;

  stepCarCommon(car, dt);
}

export function advanceLapLogic(car, dt, raceClockMs) {
  if (car.finished) return null;
  const now = raceClockMs || 0;

  // Next checkpoint, in unwrapped track coordinates.
  const cpIndex = car.nextCheckpoint;
  const cpS = track.checkpoints[cpIndex];
  const targetUnwrapped = cpS + car._cpBase * TRACK_LEN;

  if (car._unwrappedPrev < targetUnwrapped && car._unwrapped >= targetUnwrapped) {
    // Crossed the next checkpoint (in order; backwards driving can't
    // trigger this, and only one checkpoint advances per call).
    if (cpIndex === track.checkpoints.length - 1) {
      car.nextCheckpoint = 0;
      car._cpBase += 1;
    } else {
      car.nextCheckpoint = cpIndex + 1;
    }
  }

  // Start/finish line: only counts once every checkpoint of the lap is done.
  const lineUnwrapped = (car.lap + 1) * TRACK_LEN;
  const lapDone =
    car.nextCheckpoint === 0 && car._cpBase === car.lap + 1;
  if (
    lapDone &&
    car._unwrappedPrev < lineUnwrapped &&
    car._unwrapped >= lineUnwrapped
  ) {
    const lapMs = now - car.lapStart;
    car.lapTimes.push(lapMs);
    car.lastLapMs = lapMs;
    if (car.bestLapMs === null || lapMs < car.bestLapMs) car.bestLapMs = lapMs;
    car.lapStart = now;
    car.lap += 1;
    car.totalProgress = car.lap * TRACK_LEN + car.progress;
    if (car.lap >= TOTAL_LAPS) {
      car.finished = true;
      car.finishTime = now;
      car.raceTime = now;
      return 'finish';
    }
    return 'lap';
  }

  car.raceTime = now;
  return null;
}

export function speedKmh(car) {
  return Math.round(car.speed * 0.45);
}

export function rankCars(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
}
