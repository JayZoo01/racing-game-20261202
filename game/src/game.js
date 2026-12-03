// game.js — state machine + main loop for Golden Hour Grand Prix.
// Modes: 'title' | 'countdown' | 'race' | 'paused' | 'finish'.
// Original code written from scratch for this game.
import { TOTAL_LAPS, PLAYER, RIVALS, TUNING } from './config.js';
import { track } from './track.js';
import {
  makeCar, updatePlayerCar, updateRivalCar,
  advanceLapLogic, speedKmh, rankCars,
} from './cars.js';
import { audio } from './audio.js';
import { input } from './input.js';
import { drawFrame } from './render.js';
import { applyShot } from './shots.js';

const TOP_SPEED_PX = (TUNING && (TUNING.topSpeedPx || TUNING.maxSpeed || TUNING.topSpeed)) || 900;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function safeAudio(fn) {
  try { fn(); } catch (e) { /* audio is best-effort; never break the loop */ }
}

export function createGame(canvas) {
  const ctx = canvas.getContext('2d');

  function buildCars() {
    const cars = [makeCar(PLAYER, 0, track)];
    const rivals = RIVALS || [];
    for (let i = 0; i < rivals.length; i++) cars.push(makeCar(rivals[i], i + 1, track));
    return cars;
  }

  const cars0 = buildCars();
  const state = {
    mode: 'title',
    cars: cars0,
    player: cars0[0],
    camera: {
      x: cars0[0] ? cars0[0].x : 0,
      y: cars0[0] ? cars0[0].y : 0,
      zoom: 1,
      angle: 0,
    },
    race: {
      lap: 1,
      position: cars0.length,
      totalCars: cars0.length,
      raceTimeMs: 0,
      bestLapMs: 0,
      lastLapMs: 0,
      countdown: 3,
      results: null,
      finished: false,
    },
    particles: [],
    timeMs: 0,
    muted: false,
    // internal bookkeeping (not drawn directly)
    _countdownT: 3,
    _lastCountdownInt: 3,
    _raceClockMs: 0,
    _finishTimer: 0,
    _prevBoost: false,
    _raf: 0,
    _lastT: 0,
  };

  function resetRace() {
    const cars = buildCars();
    state.cars = cars;
    state.player = cars[0];
    state.race.lap = 1;
    state.race.position = cars.length;
    state.race.totalCars = cars.length;
    state.race.raceTimeMs = 0;
    state.race.lastLapMs = 0;
    state.race.countdown = 3;
    state.race.results = null;
    state.race.finished = false;
    // bestLapMs persists across restarts within the session (title shows it)
    state.particles = [];
    state._raceClockMs = 0;
    state._countdownT = 3;
    state._lastCountdownInt = 3;
    state._finishTimer = 0;
    state._prevBoost = false;
    if (state.player) {
      state.camera.x = state.player.x;
      state.camera.y = state.player.y;
      state.camera.zoom = 1;
    }
  }

  // UI keys (Enter / P / M / R) are not tracked by input.js — its KEY_MAP
  // only covers driving keys — so game.js listens for them itself. This is
  // a plain window listener, registered once per game, browser-only.
  const uiPressed = new Set();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', (e) => {
      if (!e.repeat && (e.code === 'Enter' || e.code === 'KeyP' || e.code === 'KeyM' || e.code === 'KeyR')) {
        uiPressed.add(e.code);
      }
    });
  }
  function uiWasPressed(code) {
    if (uiPressed.has(code)) { uiPressed.delete(code); return true; }
    try { if (input.wasPressed(code)) return true; } catch (e) { /* ignore */ }
    return false;
  }

  function startCountdown() {
    resetRace();
    state.mode = 'countdown';
    safeAudio(() => audio.ensure());
    safeAudio(() => audio.beep(false)); // first light beep
  }

  function updateCamera(dt) {
    const player = state.player;
    if (!player || player.x == null) return;
    const cam = state.camera;
    const speedNorm = clamp((player.speed || 0) / TOP_SPEED_PX, 0, 1);
    const look = 60 + speedNorm * 100;
    const tx = player.x + Math.cos(player.angle || 0) * look;
    const ty = player.y + Math.sin(player.angle || 0) * look;
    const k = Math.min(1, dt * 4);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    const zoomTarget = 1.15 - speedNorm * 0.3; // 1.15 slow -> 0.85 top speed
    cam.zoom += (zoomTarget - cam.zoom) * Math.min(1, dt * 3);
  }

  function updatePositions() {
    let ranked = state.cars;
    try { ranked = rankCars(state.cars) || state.cars; } catch (e) { ranked = state.cars; }
    const idx = ranked.indexOf(state.player);
    if (idx >= 0) state.race.position = idx + 1;
  }

  function update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 1 / 30); // fixed-dt, clamped
    state.timeMs += dt * 1000;

    // global keys (checked every frame; edge-triggered, consumed on read)
    const pressedEnter = uiWasPressed('Enter');
    const pressedP = uiWasPressed('KeyP');
    const pressedM = uiWasPressed('KeyM');
    const pressedR = uiWasPressed('KeyR');

    if (pressedM) {
      safeAudio(() => { state.muted = audio.toggleMute(); });
    }

    // particles decay in every mode
    if (state.particles.length) {
      for (const p of state.particles) p.life -= dt;
      state.particles = state.particles.filter((p) => p.life > 0);
    }

    if (state.mode === 'title') {
      if (pressedEnter || pressedR || input.consumeClick()) startCountdown();
      updateCamera(dt);
      return;
    }

    if (state.mode === 'countdown') {
      if (pressedR) { startCountdown(); return; }
      state._countdownT -= dt;
      const n = Math.ceil(state._countdownT);
      state.race.countdown = Math.max(0, n);
      if (n < state._lastCountdownInt && n > 0) {
        state._lastCountdownInt = n;
        safeAudio(() => audio.beep(false));
      }
      if (state._countdownT <= 0) {
        state.race.countdown = 0;
        state.mode = 'race';
        state._raceClockMs = 0;
        safeAudio(() => audio.beep(true));
      }
      updateCamera(dt);
      return;
    }

    if (state.mode === 'paused') {
      if (pressedP) state.mode = 'race';
      if (pressedR) startCountdown();
      return;
    }

    if (state.mode === 'finish') {
      if (pressedR || pressedEnter) startCountdown();
      updateCamera(dt);
      return;
    }

    // --- mode 'race'
    if (pressedP) {
      state.mode = 'paused';
      safeAudio(() => audio.setEngine(0, false));
      return;
    }
    if (pressedR) { startCountdown(); return; }

    state._raceClockMs += dt * 1000;
    state.race.raceTimeMs = state._raceClockMs;
    const raceClockMs = state._raceClockMs;
    const player = state.player;

    // updatePlayerCar / updateRivalCar already integrate the car (they call
    // stepCarCommon internally), so no extra step pass here — calling it
    // again would move every car twice per frame.
    updatePlayerCar(player, input, dt);
    for (const car of state.cars) {
      if (!car.isPlayer) updateRivalCar(car, dt, raceClockMs, player.totalProgress || 0);
    }

    // laps / finish
    for (const car of state.cars) {
      const ev = advanceLapLogic(car, dt, raceClockMs);
      if (!ev) continue;
      if (car.isPlayer) {
        if (ev === 'lap') {
          state.race.lastLapMs = car.lastLapMs || 0;
          if (car.bestLapMs) {
            state.race.bestLapMs = state.race.bestLapMs
              ? Math.min(state.race.bestLapMs, car.bestLapMs)
              : car.bestLapMs;
          }
          state.race.lap = Math.min((car.lap || 0) + 1, TOTAL_LAPS);
        } else if (ev === 'finish') {
          state.race.lap = TOTAL_LAPS;
          state.race.finished = true;
          if (car.bestLapMs) {
            state.race.bestLapMs = state.race.bestLapMs
              ? Math.min(state.race.bestLapMs, car.bestLapMs)
              : car.bestLapMs;
          }
          if (!state._finishTimer) state._finishTimer = 1.2;
        }
      }
    }

    updatePositions();

    // audio: engine hum + boost whoosh on boost start
    const speedNorm = clamp((player.speed || 0) / TOP_SPEED_PX, 0, 1);
    safeAudio(() => audio.setEngine(speedNorm, !!player.drifting));
    if (player.boosting && !state._prevBoost) safeAudio(() => audio.boostWhoosh());
    state._prevBoost = !!player.boosting;

    updateCamera(dt);

    // finish: short delay so the player sees the line, then results + jingle
    if (state.race.finished && state._finishTimer > 0) {
      state._finishTimer -= dt;
      if (state._finishTimer <= 0) {
        let ranked = state.cars;
        try { ranked = rankCars(state.cars) || state.cars; } catch (e) { ranked = state.cars; }
        state.race.results = ranked.slice();
        const idx = ranked.indexOf(player);
        if (idx >= 0) state.race.position = idx + 1;
        state.mode = 'finish';
        safeAudio(() => audio.jingle());
        safeAudio(() => audio.setEngine(0, false));
      }
    }
  }

  function render() {
    drawFrame(ctx, state);
  }

  function start() {
    state._lastT = performance.now();
    const loop = (t) => {
      const dt = (t - state._lastT) / 1000;
      state._lastT = t;
      update(dt);
      render();
      state._raf = requestAnimationFrame(loop);
    };
    state._raf = requestAnimationFrame(loop);
  }

  const api = {
    start,
    state,
    update,
    render,
    resetRace,
    startCountdown,
    setShotScene(name, seed) { applyShot(api, name, seed == null ? 1 : seed); },
  };
  return api;
}
