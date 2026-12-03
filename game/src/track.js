// Golden Hour Grand Prix — track: closed Catmull-Rom spline circuit.
// Original code, written from scratch. Plain ES module, no deps, no DOM access.

import {
  TRACK_POINTS,
  TRACK_HALF_WIDTH,
  CHECKPOINT_COUNT,
  makeRng,
} from './config.js';

const SAMPLE_SPACING = 8; // target px between dense samples
const SCENERY_SEED = 20261203;

// ---- Closed Catmull-Rom spline -------------------------------------------
// One Catmull-Rom segment per control point, with wraparound neighbours,
// so the loop closes seamlessly (segment N-1 flows into segment 0).

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function splinePoint(u) {
  // u in [0, N): segment index + local t.
  const n = TRACK_POINTS.length;
  const i = Math.floor(u) % n;
  const t = u - Math.floor(u);
  const p0 = TRACK_POINTS[(i - 1 + n) % n];
  const p1 = TRACK_POINTS[i];
  const p2 = TRACK_POINTS[(i + 1) % n];
  const p3 = TRACK_POINTS[(i + 2) % n];
  return {
    x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
    y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
  };
}

// Dense polyline first (fine subdivision), then re-walk it at uniform
// ~8px spacing so samples are evenly spaced and the seam is invisible.
function buildSamples() {
  const n = TRACK_POINTS.length;
  const fine = [];
  const SUB = 64; // subdivisions per segment
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < SUB; k++) {
      fine.push(splinePoint(i + k / SUB));
    }
  }
  // Cumulative lengths of the fine polyline (closed).
  const cum = [0];
  for (let i = 0; i < fine.length; i++) {
    const a = fine[i];
    const b = fine[(i + 1) % fine.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[fine.length];
  const count = Math.max(64, Math.round(total / SAMPLE_SPACING));
  const spacing = total / count;
  const samples = [];
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const target = i * spacing;
    while (seg < fine.length - 1 && cum[seg + 1] < target) seg++;
    const a = fine[seg];
    const b = fine[(seg + 1) % fine.length];
    const segLen = cum[seg + 1] - cum[seg] || 1;
    const f = Math.min(1, Math.max(0, (target - cum[seg]) / segLen));
    samples.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  // Angles + curvature from neighbours (wraparound, so the seam is smooth).
  const m = samples.length;
  for (let i = 0; i < m; i++) {
    const prev = samples[(i - 1 + m) % m];
    const next = samples[(i + 1) % m];
    samples[i].angle = Math.atan2(next.y - prev.y, next.x - prev.x);
  }
  for (let i = 0; i < m; i++) {
    const prev = samples[(i - 1 + m) % m];
    const next = samples[(i + 1) % m];
    let dAngle = next.angle - prev.angle;
    while (dAngle > Math.PI) dAngle -= 2 * Math.PI;
    while (dAngle < -Math.PI) dAngle += 2 * Math.PI;
    // Angle change over ~2 spacings of arc length.
    samples[i].curvature = dAngle / (2 * spacing);
  }
  return { samples, length: total };
}

const { samples, length } = buildSamples();

// Checkpoints: 8 evenly spaced, first just past the start line.
const checkpoints = [];
for (let i = 0; i < CHECKPOINT_COUNT; i++) {
  checkpoints.push((length * (i + 0.5)) / CHECKPOINT_COUNT);
}

function wrapS(s) {
  let r = s % length;
  if (r < 0) r += length;
  return r;
}

function sampleAt(s) {
  const w = wrapS(s);
  const f = (w / length) * samples.length;
  const i = Math.floor(f) % samples.length;
  const j = (i + 1) % samples.length;
  const t = f - Math.floor(f);
  const a = samples[i];
  const b = samples[j];
  // Interpolate position; blend angle across the seam safely.
  let dAngle = b.angle - a.angle;
  while (dAngle > Math.PI) dAngle -= 2 * Math.PI;
  while (dAngle < -Math.PI) dAngle += 2 * Math.PI;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle + dAngle * t,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
  };
}

function nearestS(x, y, hint) {
  const m = samples.length;
  const dist2 = (i) => {
    const p = samples[i];
    const dx = p.x - x;
    const dy = p.y - y;
    return dx * dx + dy * dy;
  };
  let bestI = 0;
  let bestD = Infinity;
  if (Number.isFinite(hint)) {
    const hintS = wrapS(hint);
    const hintI = Math.floor((hintS / length) * m) % m;
    const WINDOW = 90; // samples each side (~720px of track)
    let edge = false;
    for (let k = -WINDOW; k <= WINDOW; k++) {
      const i = (hintI + k + m) % m;
      const d = dist2(i);
      if (d < bestD) {
        bestD = d;
        bestI = i;
        edge = Math.abs(k) >= WINDOW;
      }
    }
    if (!edge) return (bestI / m) * length;
    // Best was at the window edge: the hint was stale, fall back to full scan.
  }
  for (let i = 0; i < m; i++) {
    const d = dist2(i);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  return (bestI / m) * length;
}

function lateralAt(x, y, s) {
  const c = sampleAt(s);
  const nx = -Math.sin(c.angle); // left normal
  const ny = Math.cos(c.angle);
  return (x - c.x) * nx + (y - c.y) * ny;
}

function onTrack(x, y, s) {
  return Math.abs(lateralAt(x, y, s)) <= TRACK_HALF_WIDTH;
}

function checkpointS(i) {
  return checkpoints[((i % CHECKPOINT_COUNT) + CHECKPOINT_COUNT) % CHECKPOINT_COUNT];
}

// ---- Scenery (seeded, always off the track) -------------------------------

function pointAtLateral(s, lateral) {
  const c = sampleAt(s);
  return {
    x: c.x + -Math.sin(c.angle) * lateral,
    y: c.y + Math.cos(c.angle) * lateral,
  };
}

function buildScenery() {
  const rng = makeRng(SCENERY_SEED);
  const trees = [];
  const tireStacks = [];
  const grandstands = [];
  const flags = [];

  // Trees: random points in the world, kept well clear of the asphalt.
  let guard = 0;
  while (trees.length < 90 && guard++ < 4000) {
    const x = 80 + rng() * 4040;
    const y = 80 + rng() * 2440;
    const s = nearestS(x, y, NaN);
    if (Math.abs(lateralAt(x, y, s)) > TRACK_HALF_WIDTH + 40) {
      trees.push({ x, y, r: 10 + rng() * 14 });
    }
  }

  // Tire stacks: just outside the sharpest corners.
  const byCurve = samples
    .map((p, i) => ({ i, c: Math.abs(p.curvature) }))
    .sort((a, b) => b.c - a.c);
  const used = new Set();
  for (const { i, c } of byCurve) {
    if (tireStacks.length >= 14) break;
    if (c < 0.00035) break;
    // Keep stacks spread out along the track.
    let tooClose = false;
    for (const u of used) {
      const d = Math.min(Math.abs(i - u), samples.length - Math.abs(i - u));
      if (d < 45) { tooClose = true; break; }
    }
    if (tooClose) continue;
    used.add(i);
    const s = (i / samples.length) * length;
    const p = samples[i];
    // Outside of the corner: opposite side to the turn direction.
    const side = p.curvature > 0 ? -1 : 1;
    const pos = pointAtLateral(s, side * (TRACK_HALF_WIDTH + 52));
    tireStacks.push({ x: pos.x, y: pos.y });
  }

  // Grandstands + flags along the start straight (both sides).
  const gs1 = sampleAt(length * 0.02);
  const gs2 = sampleAt(length * 0.97);
  const g1 = pointAtLateral(length * 0.02, TRACK_HALF_WIDTH + 150);
  const g2 = pointAtLateral(length * 0.97, -(TRACK_HALF_WIDTH + 150));
  grandstands.push({ x: g1.x, y: g1.y, angle: gs1.angle });
  grandstands.push({ x: g2.x, y: g2.y, angle: gs2.angle });
  for (let k = 0; k < 6; k++) {
    const s = length * (0.005 + k * 0.008);
    const side = k % 2 === 0 ? 1 : -1;
    const pos = pointAtLateral(s, side * (TRACK_HALF_WIDTH + 22));
    flags.push({ x: pos.x, y: pos.y });
  }

  return { trees, tireStacks, grandstands, flags };
}

const scenery = buildScenery();

// Boost pads on straights (low curvature), near the target fractions.
function buildBoostPads() {
  const pads = [];
  for (const frac of [0.18, 0.52, 0.86]) {
    const targetS = frac * length;
    // Walk forward a short way looking for the straightest nearby sample,
    // but stay close to the target fraction.
    let bestS = targetS;
    let bestC = Infinity;
    for (let d = -240; d <= 240; d += 16) {
      const s = wrapS(targetS + d);
      const c = Math.abs(sampleAt(s).curvature);
      if (c < bestC) {
        bestC = c;
        bestS = s;
      }
    }
    const p = sampleAt(bestS);
    pads.push({ s: bestS, x: p.x, y: p.y, angle: p.angle });
  }
  return pads;
}

const boostPads = buildBoostPads();
const startPose = (() => {
  const p = sampleAt(0);
  return { x: p.x, y: p.y, angle: p.angle };
})();

export const track = {
  length,
  samples,
  checkpoints,
  boostPads,
  startPose,
  scenery,
};

export { sampleAt, nearestS, lateralAt, onTrack, checkpointS };
