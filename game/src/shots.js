// shots.js — deterministic screenshot scenes for Golden Hour Grand Prix.
// Each scene configures game.state for a frozen, fully-rendered frame using
// the REAL game renderer + HUD (never composited images). All car positions
// are physically on the track (sampleAt + lateral offsets) and seeded via
// makeRng(seed) so repeated loads are identical.
// Original code written from scratch for this game.
import { TOTAL_LAPS, PLAYER, RIVALS, makeRng } from './config.js';
import { track, sampleAt, checkpointS } from './track.js';
import { makeCar } from './cars.js';

function nextCheckpointIndex(s) {
  const n = (track.checkpoints && track.checkpoints.length) || 0;
  if (!n) return 0;
  for (let i = 0; i < n; i++) {
    try {
      if (checkpointS(i) > s) return i;
    } catch (e) { /* fall through */ }
  }
  return 0;
}

// Place a car on the track at arc-length s, laterally offset from the centre
// line, with a heading and speed. lap is 0-based (lap 0 = first lap).
function placeCar(car, s, lateral, speed, angleOffset, lap) {
  const pose = sampleAt(s);
  const nx = -Math.sin(pose.angle);
  const ny = Math.cos(pose.angle);
  car.x = pose.x + nx * lateral;
  car.y = pose.y + ny * lateral;
  car.angle = pose.angle + (angleOffset || 0);
  car.speed = speed || 0;
  car.lap = lap || 0;
  car.progress = s;
  car.totalProgress = (lap || 0) * track.length + s;
  car.nextCheckpoint = nextCheckpointIndex(s);
  // Keep the cars.js continuous-progress bookkeeping consistent with the
  // placed position, so lap/checkpoint logic stays sane if the scene later
  // unfreezes and the race runs.
  car._unwrapped = car.totalProgress;
  car._unwrappedPrev = car.totalProgress;
  car._cpBase = lap || 0;
  car.drifting = false;
  car.boosting = false;
  car.offTrack = false;
  if (!car.smoke) car.smoke = [];
  if (!car.lapTimes) car.lapTimes = [];
  return car;
}

function freshCars(game) {
  const cars = [makeCar(PLAYER, 0, track)];
  const rivals = RIVALS || [];
  for (let i = 0; i < rivals.length; i++) cars.push(makeCar(rivals[i], i + 1, track));
  game.state.cars = cars;
  game.state.player = cars[0];
  return cars;
}

function smokeBehind(car, count, rng, spread) {
  car.smoke = car.smoke || [];
  for (let i = 0; i < count; i++) {
    const back = 26 + i * 9 + rng() * 8;
    const side = (rng() - 0.5) * (spread || 26);
    const nx = -Math.sin(car.angle);
    const ny = Math.cos(car.angle);
    car.smoke.push({
      x: car.x - Math.cos(car.angle) * back + nx * side,
      y: car.y - Math.sin(car.angle) * back + ny * side,
      life: 0.35 + rng() * 0.55,
      size: 8 + rng() * 10,
    });
  }
}

function setCameraOnPlayer(game) {
  const p = game.state.player;
  const cam = game.state.camera;
  cam.x = p.x + Math.cos(p.angle) * 110;
  cam.y = p.y + Math.sin(p.angle) * 110;
  cam.zoom = 0.95;
  cam.angle = 0;
}

export function applyShot(game, shotName, seed) {
  const rng = makeRng(seed == null ? 1 : seed);
  const state = game.state;
  const L = track.length || 4000;
  state.timeMs = 4000; // fixed clock so smoke/glitter/title blink are identical
  state.particles = [];
  state.muted = false;
  state.race.results = null;
  state.race.finished = false;
  state.race.countdown = 0;

  if (shotName === 'title') {
    freshCars(game);
    state.mode = 'title';
    state.race.lap = 1;
    state.race.position = 6;
    state.race.totalCars = state.cars.length;
    state.race.raceTimeMs = 0;
    state.race.bestLapMs = 79200; // best-lap note on the title screen
    state.race.lastLapMs = 0;
    setCameraOnPlayer(game);
    return;
  }

  if (shotName === 'play') {
    const cars = freshCars(game);
    state.mode = 'race';
    const s = 0.30 * L; // right-side hairpin
    // player 3rd, mid-pack, lap 2
    placeCar(cars[0], s, -12, 540, 0, 1);
    cars[0].boosting = true;
    cars[0].boost = 0.62;
    smokeBehind(cars[0], 7, rng, 22);
    // two rivals just ahead, one alongside
    placeCar(cars[1], s + 62, 26, 555, 0, 1);
    placeCar(cars[2], s + 108, -30, 560, 0, 1);
    placeCar(cars[3], s + 8, 50, 545, 0, 1);
    smokeBehind(cars[3], 4, rng, 18);
    // rest of the pack behind
    placeCar(cars[4], s - 85, -24, 530, 0, 1);
    placeCar(cars[5], s - 150, 30, 525, 0, 1);
    state.race.lap = 2;
    state.race.position = 3;
    state.race.totalCars = cars.length;
    state.race.raceTimeMs = 83400; // 01:23.4
    state.race.bestLapMs = 79200;
    state.race.lastLapMs = 80100;
    setCameraOnPlayer(game);
    return;
  }

  if (shotName === 'drift') {
    const cars = freshCars(game);
    state.mode = 'race';
    const s = 0.62 * L; // S-curves
    // player drifting hard through the S-curves, big drift angle
    placeCar(cars[0], s, -8, 480, 0.52, 1);
    cars[0].drifting = true;
    cars[0].boost = 0.35;
    // long smoke trail arcing behind along the travelled path
    cars[0].smoke = [];
    for (let i = 0; i < 16; i++) {
      const back = s - 12 - i * 11;
      const pose = sampleAt(((back % L) + L) % L);
      const side = Math.sin(i * 0.55) * 26 + (rng() - 0.5) * 10;
      const nx = -Math.sin(pose.angle);
      const ny = Math.cos(pose.angle);
      cars[0].smoke.push({
        x: pose.x + nx * side,
        y: pose.y + ny * side,
        life: 0.3 + rng() * 0.6,
        size: 9 + rng() * 12,
      });
    }
    // rivals alongside, door to door (inside the 58px half-width)
    placeCar(cars[1], s + 18, 50, 490, 0.1, 1);
    placeCar(cars[2], s - 14, -50, 475, -0.12, 1);
    smokeBehind(cars[2], 5, rng, 20);
    placeCar(cars[3], s + 95, 20, 500, 0, 1);
    placeCar(cars[4], s - 90, 28, 470, 0, 1);
    placeCar(cars[5], s - 170, -30, 465, 0, 1);
    state.race.lap = 2;
    state.race.position = 3;
    state.race.totalCars = cars.length;
    state.race.raceTimeMs = 125400; // 02:05.4
    state.race.bestLapMs = 79200;
    state.race.lastLapMs = 80100;
    setCameraOnPlayer(game);
    return;
  }

  if (shotName === 'finish') {
    const cars = freshCars(game);
    state.mode = 'finish';
    // sample final standing: player 2nd, full 6-car order, plausible times
    const order = [1, 0, 2, 3, 4, 5]; // car indices in finishing order
    const times = [238200, 241700, 243900, 247100, 251800, 256400];
    const bests = [78100, 79200, 79900, 80400, 81200, 82000];
    const s = 0.985 * L; // just past the line, spread across the straight
    for (let pos = 0; pos < order.length; pos++) {
      const car = cars[order[pos]];
      const ahead = pos * 46;
      placeCar(car, s - ahead, pos % 2 === 0 ? -26 : 30, pos === 0 ? 120 : 60 - pos * 8, 0, TOTAL_LAPS - 1);
      car.finished = true;
      car.finishTime = times[pos];
      car.raceTime = times[pos];
      car.bestLapMs = bests[pos];
      car.lastLapMs = bests[pos] + 400;
      car.totalProgress = TOTAL_LAPS * L + (L - ahead);
    }
    // keep the cars array in finishing order for the results panel fallback
    state.cars = order.map((i) => cars[i]);
    state.player = cars[0];
    state.race.results = state.cars.slice();
    state.race.lap = TOTAL_LAPS;
    state.race.position = 2;
    state.race.totalCars = cars.length;
    state.race.raceTimeMs = times[1];
    state.race.bestLapMs = 79200;
    state.race.lastLapMs = 79600;
    state.race.finished = true;
    setCameraOnPlayer(game);
    return;
  }

  // unknown shot name: fall back to the title screen
  applyShot(game, 'title', seed);
}
