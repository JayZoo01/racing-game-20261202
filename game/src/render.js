// render.js — ALL canvas drawing for Golden Hour Grand Prix.
// Original code written from scratch for this game. Top-down 2D sunset
// coastal circuit: grass, sea, beach, asphalt ribbon, curbs, scenery,
// detailed cars, and the full HUD (lap, speed, time, boost, minimap,
// position tower, countdown, title and results screens).
import { CANVAS_W, CANVAS_H, TRACK_HALF_WIDTH, TOTAL_LAPS, PLAYER, RIVALS, PALETTE, makeRng } from './config.js';
import { track, sampleAt } from './track.js';
import { rankCars, speedKmh } from './cars.js';

// ---------------------------------------------------------------- palette
const P = PALETTE || {};
const GRASS = P.grass || '#7c8f3d';
const GRASS_DARK = P.grassDark || '#687e31';
const GRASS_LIGHT = P.grassLight || '#93a94e';
const SEA = P.sea || '#166b7a';
const SEA_DEEP = P.seaDeep || '#0e4d5e';
const SAND = P.sand || '#e8cf96';
const ASPHALT = P.asphalt || '#3a3d44';
const ASPHALT_DARK = P.asphaltDark || '#33363d';
const EDGE_WHITE = '#f4f2ea';
const CURB_RED = '#d23b2e';
const CURB_WHITE = '#f4f2ea';
const GOLD = '#f7b733';
const GOLD_DARK = '#c98a1b';
const INK = '#14121a';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

// Golden-hour sun sits low in the west: every shadow falls east, long & soft.
const SHADOW_DX = 30, SHADOW_DY = 17;
const SHADOW_ANGLE = Math.atan2(SHADOW_DY, SHADOW_DX);

// ---------------------------------------------------------------- helpers
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }

function fmtTime(ms) {
  if (ms == null || !isFinite(ms) || ms < 0) return '--:--.-';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  const d = Math.floor((ms % 1000) / 100);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + d;
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return n + 'th';
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function pill(ctx, x, y, w, h, fill) {
  ctx.fillStyle = fill || 'rgba(10, 10, 18, 0.62)';
  rr(ctx, x, y, w, h, 12);
  ctx.fill();
}

function text(ctx, str, x, y, size, color, weight, align, baseline) {
  ctx.font = (weight || 700) + ' ' + size + 'px ' + FONT;
  ctx.fillStyle = color || '#ffffff';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'alphabetic';
  ctx.fillText(str, x, y);
}

// ------------------------------------------------------- world measurements
const SAMPLES = (track && track.samples) || [];
let BOUNDS = { minX: -600, minY: -400, maxX: 600, maxY: 400 };
if (SAMPLES.length) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of SAMPLES) {
    if (s.x < minX) minX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
  }
  BOUNDS = { minX, minY, maxX, maxY };
}
// Sea runs along the east side of the circuit; sand sits between grass & sea.
const SEA_X = BOUNDS.maxX + 190;
const BEACH_X0 = SEA_X - 64;

// Seeded, deterministic texture: grass patches + sea glitter (fixed seed so
// every frame and every load looks identical).
const TEXTURE = (function buildTexture() {
  const rng = makeRng(20261203);
  const patches = [];
  const w = BOUNDS.maxX - BOUNDS.minX + 800;
  const h = BOUNDS.maxY - BOUNDS.minY + 800;
  for (let i = 0; i < 260; i++) {
    patches.push({
      x: BOUNDS.minX - 400 + rng() * w,
      y: BOUNDS.minY - 400 + rng() * h,
      rx: 26 + rng() * 90,
      ry: 18 + rng() * 60,
      light: rng() > 0.5,
      a: 0.05 + rng() * 0.08,
    });
  }
  const glitter = [];
  for (let i = 0; i < 90; i++) {
    glitter.push({
      x: SEA_X + 20 + rng() * 900,
      y: BOUNDS.minY - 300 + rng() * (h + 200),
      len: 14 + rng() * 60,
      a: 0.10 + rng() * 0.30,
    });
  }
  const crowd = [];
  for (let i = 0; i < 160; i++) {
    crowd.push({ u: rng(), v: rng(), c: i % 5 });
  }
  return { patches, glitter, crowd };
})();

const CROWD_COLORS = ['#f2ede4', '#e2574c', '#4c8de2', '#f7b733', '#7bc96f'];

// ------------------------------------------------------------ viewport cull
function viewRect(camera) {
  const hw = CANVAS_W / 2 / camera.zoom;
  const hh = CANVAS_H / 2 / camera.zoom;
  return {
    x0: camera.x - hw - 80, y0: camera.y - hh - 80,
    x1: camera.x + hw + 80, y1: camera.y + hh + 80,
  };
}
function inView(v, x, y, m) {
  const mm = m || 0;
  return x > v.x0 - mm && x < v.x1 + mm && y > v.y0 - mm && y < v.y1 + mm;
}

function traceSamples(ctx) {
  ctx.beginPath();
  for (let i = 0; i < SAMPLES.length; i++) {
    const s = SAMPLES[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.closePath();
}

// ------------------------------------------------------------------- world
function drawWorld(ctx, state, camera) {
  const v = viewRect(camera);
  const timeMs = state.timeMs || 0;

  // --- grass base
  ctx.fillStyle = GRASS;
  ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);

  // --- mowing stripes (wide alternating bands, diagonal-ish via x bands)
  ctx.fillStyle = GRASS_LIGHT;
  const stripeW = 170;
  const firstStripe = Math.floor(v.x0 / stripeW);
  const lastStripe = Math.ceil(v.x1 / stripeW);
  for (let i = firstStripe; i <= lastStripe; i++) {
    if (((i % 2) + 2) % 2 === 0) continue;
    ctx.globalAlpha = 0.16;
    ctx.fillRect(i * stripeW, v.y0, stripeW, v.y1 - v.y0);
  }
  ctx.globalAlpha = 1;

  // --- seeded grass patches
  for (const p of TEXTURE.patches) {
    if (!inView(v, p.x, p.y, Math.max(p.rx, p.ry))) continue;
    ctx.globalAlpha = p.a;
    ctx.fillStyle = p.light ? GRASS_LIGHT : GRASS_DARK;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // --- beach + sea (east side)
  if (v.x1 > BEACH_X0) {
    ctx.fillStyle = SAND;
    ctx.fillRect(Math.max(BEACH_X0, v.x0), v.y0, SEA_X - Math.max(BEACH_X0, v.x0), v.y1 - v.y0);
    // wet-sand edge
    ctx.fillStyle = 'rgba(190, 160, 110, 0.55)';
    ctx.fillRect(Math.max(SEA_X - 10, v.x0), v.y0, 10, v.y1 - v.y0);
  }
  if (v.x1 > SEA_X) {
    const seaGrad = ctx.createLinearGradient(SEA_X, 0, SEA_X + 700, 0);
    seaGrad.addColorStop(0, SEA);
    seaGrad.addColorStop(1, SEA_DEEP);
    ctx.fillStyle = seaGrad;
    ctx.fillRect(Math.max(SEA_X, v.x0), v.y0, v.x1 - Math.max(SEA_X, v.x0), v.y1 - v.y0);
    // sun glitter streaks (sun low in the west, glitter runs east-west)
    ctx.strokeStyle = GOLD;
    ctx.lineCap = 'round';
    for (const g of TEXTURE.glitter) {
      if (!inView(v, g.x, g.y, 40)) continue;
      const wob = Math.sin(timeMs / 900 + g.y * 0.01) * 0.5 + 0.5;
      ctx.globalAlpha = g.a * (0.4 + 0.6 * wob);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      ctx.lineTo(g.x + g.len, g.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // --- track ribbon: soft shoulder, white edges, asphalt, centre dashes
  if (SAMPLES.length > 2) {
    const half = TRACK_HALF_WIDTH;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = half * 2 + 26;
    traceSamples(ctx);
    ctx.stroke();
    ctx.strokeStyle = EDGE_WHITE;
    ctx.lineWidth = half * 2 + 7;
    traceSamples(ctx);
    ctx.stroke();
    ctx.strokeStyle = ASPHALT;
    ctx.lineWidth = half * 2;
    traceSamples(ctx);
    ctx.stroke();
    // subtle darker inner band for tyre-worn look
    ctx.strokeStyle = ASPHALT_DARK;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = half * 2 - 14;
    traceSamples(ctx);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // centre dashes
    ctx.strokeStyle = 'rgba(244, 242, 234, 0.5)';
    ctx.lineWidth = 4;
    ctx.setLineDash([30, 40]);
    traceSamples(ctx);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // --- red/white curbs on corners (|curvature| high), both edges
  drawCurbs(ctx, v);

  // --- checkered start/finish line at s = 0
  drawStartLine(ctx, v);

  // --- boost pads: glowing gold chevrons
  drawBoostPads(ctx, v, timeMs);

  // --- scenery
  drawScenery(ctx, v, timeMs);

  // --- loose particles (dust / sparks) in world space
  const parts = state.particles || [];
  for (const p of parts) {
    if (!inView(v, p.x, p.y, 30)) continue;
    const a = clamp(p.life == null ? 0.5 : p.life, 0, 1);
    ctx.globalAlpha = a * 0.4;
    ctx.fillStyle = p.color || '#cfc8bd';
    ctx.beginPath();
    ctx.arc(p.x, p.y, (p.size || 8) * (1 + (1 - a) * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // --- cars (smoke first, then bodies so cars sit on top)
  const cars = state.cars || [];
  for (const car of cars) drawSmoke(ctx, car);
  for (const car of cars) drawCar(ctx, car, timeMs);
}

function drawCurbs(ctx, v) {
  if (SAMPLES.length < 4) return;
  const half = TRACK_HALF_WIDTH;
  const n = SAMPLES.length;
  const step = Math.max(1, Math.round(26 / Math.max(1, (track.length || 4000) / n)));
  let block = 0;
  for (let i = 0; i < n; i += step) {
    const s = SAMPLES[i];
    if (Math.abs(s.curvature || 0) < 0.0012) continue;
    if (!inView(v, s.x, s.y, half + 30)) continue;
    const nx = -Math.sin(s.angle);
    const ny = Math.cos(s.angle);
    const along = 26;
    ctx.fillStyle = block % 2 === 0 ? CURB_RED : CURB_WHITE;
    for (const side of [-1, 1]) {
      const cx = s.x + nx * side * (half + 2);
      const cy = s.y + ny * side * (half + 2);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.angle);
      ctx.fillRect(-along / 2, -7, along, 14);
      ctx.restore();
    }
    block++;
  }
}

function drawStartLine(ctx, v) {
  if (!SAMPLES.length) return;
  const pose = sampleAt(0);
  if (!pose || !inView(v, pose.x, pose.y, TRACK_HALF_WIDTH + 40)) return;
  const half = TRACK_HALF_WIDTH;
  const cols = 8;
  const rows = 2;
  const cw = (half * 2) / cols;
  const ch = 9;
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.angle);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111116' : '#f4f2ea';
      ctx.fillRect(-half + c * cw, -ch + r * ch, cw, ch);
    }
  }
  ctx.restore();
}

function drawBoostPads(ctx, v, timeMs) {
  const pads = (track && track.boostPads) || [];
  for (const pad of pads) {
    let pose = null;
    if (pad.s != null) pose = sampleAt(pad.s);
    else if (pad.x != null && pad.y != null) pose = { x: pad.x, y: pad.y, angle: pad.angle || 0 };
    if (!pose || !inView(v, pose.x, pose.y, 80)) continue;
    const pulse = 0.65 + 0.35 * Math.sin(timeMs / 240);
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.angle);
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 18 * pulse;
    ctx.fillStyle = 'rgba(247, 183, 51, ' + (0.75 * pulse + 0.2).toFixed(2) + ')';
    // two chevrons pointing along the track direction
    for (const off of [-14, 6]) {
      ctx.beginPath();
      ctx.moveTo(off - 10, -16);
      ctx.lineTo(off + 10, 0);
      ctx.lineTo(off - 10, 16);
      ctx.lineTo(off - 2, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawScenery(ctx, v, timeMs) {
  const sc = (track && track.scenery) || {};

  const trees = sc.trees || [];
  for (const t of trees) {
    if (!inView(v, t.x, t.y, 60)) continue;
    const r = t.r || 20;
    ctx.fillStyle = 'rgba(20, 30, 14, 0.26)';
    ctx.beginPath();
    ctx.ellipse(t.x + SHADOW_DX, t.y + SHADOW_DY, r * 1.3, r * 0.62, SHADOW_ANGLE, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5d3a1e';
    ctx.beginPath();
    ctx.arc(t.x, t.y, Math.max(3, r * 0.16), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3f7a33';
    ctx.beginPath();
    ctx.arc(t.x - r * 0.25, t.y - r * 0.2, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4c8f3c';
    ctx.beginPath();
    ctx.arc(t.x + r * 0.3, t.y + r * 0.15, r * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(247, 183, 51, 0.20)';
    ctx.beginPath();
    ctx.arc(t.x - r * 0.3, t.y - r * 0.35, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  const stacks = sc.tireStacks || [];
  for (const st of stacks) {
    if (!inView(v, st.x, st.y, 40)) continue;
    ctx.fillStyle = 'rgba(20, 30, 14, 0.26)';
    ctx.beginPath();
    ctx.ellipse(st.x + 20, st.y + 11, 18, 9, SHADOW_ANGLE, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d1e22';
    ctx.beginPath();
    ctx.arc(st.x, st.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3c3e45';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(st.x, st.y, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#0f1013';
    ctx.beginPath();
    ctx.arc(st.x, st.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  const stands = sc.grandstands || [];
  for (let gi = 0; gi < stands.length; gi++) {
    const g = stands[gi];
    if (!inView(v, g.x, g.y, 120)) continue;
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.angle || 0);
    ctx.fillStyle = 'rgba(20, 30, 14, 0.26)';
    ctx.fillRect(-58 + SHADOW_DX, -22 + SHADOW_DY, 120, 52);
    ctx.fillStyle = '#8a6b4a';
    rr(ctx, -60, -26, 120, 52, 6);
    ctx.fill();
    ctx.fillStyle = '#6d5439';
    rr(ctx, -60, -26, 120, 12, 6);
    ctx.fill();
    // crowd: rows of coloured dots
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 14; c++) {
        const idx = (gi * 42 + r * 14 + c) % TEXTURE.crowd.length;
        const dot = TEXTURE.crowd[idx];
        ctx.fillStyle = CROWD_COLORS[dot.c];
        ctx.beginPath();
        ctx.arc(-52 + c * 8 + dot.u * 2, -8 + r * 12 + dot.v * 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  const flags = sc.flags || [];
  for (let fi = 0; fi < flags.length; fi++) {
    const f = flags[fi];
    if (!inView(v, f.x, f.y, 50)) continue;
    const wave = Math.sin(timeMs / 300 + fi * 1.7) * 3;
    ctx.strokeStyle = '#e8e2d2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(f.x, f.y);
    ctx.lineTo(f.x, f.y - 34);
    ctx.stroke();
    ctx.fillStyle = fi % 2 === 0 ? GOLD : '#d23b2e';
    ctx.beginPath();
    ctx.moveTo(f.x, f.y - 34);
    ctx.lineTo(f.x + 20, f.y - 29 + wave);
    ctx.lineTo(f.x, f.y - 23);
    ctx.closePath();
    ctx.fill();
  }
}

// -------------------------------------------------------------------- cars
function drawSmoke(ctx, car) {
  const smoke = car.smoke || [];
  for (const s of smoke) {
    const life = clamp(s.life == null ? 0.5 : s.life, 0, 1);
    ctx.globalAlpha = life * 0.32;
    ctx.fillStyle = '#d8d2c6';
    ctx.beginPath();
    ctx.arc(s.x, s.y, (s.size || 9) * (1.6 - life * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function shade(hex, amt) {
  // amt -1..1: darken / lighten a #rrggbb colour
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt < 0) { r *= 1 + amt; g *= 1 + amt; b *= 1 + amt; }
  else { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; }
  return 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';
}

function drawCar(ctx, car, timeMs) {
  if (car == null || car.x == null) return;
  const color = car.color || '#e2574c';
  const isPlayer = !!car.isPlayer;

  // soft shadow, offset east and stretched along the sun direction
  ctx.fillStyle = 'rgba(15, 20, 12, 0.28)';
  ctx.beginPath();
  ctx.ellipse(car.x + 20, car.y + 12, 26, 10, SHADOW_ANGLE, 0, Math.PI * 2);
  ctx.fill();

  // boost flame flicker behind the car (drawn in world space, unrotated)
  if (car.boosting) {
    const flick = 0.6 + 0.4 * Math.sin(timeMs / 45 + car.x * 0.01);
    const bx = car.x - Math.cos(car.angle) * 22;
    const by = car.y - Math.sin(car.angle) * 22;
    const len = 20 * flick + 8;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(247, 183, 51, 0.9)';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(-len, 0);
    ctx.lineTo(0, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 236, 170, 0.95)';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(-len * 0.55, 0);
    ctx.lineTo(0, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);

  // gold outline ring for the player car
  if (isPlayer) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 10;
    rr(ctx, -21, -13, 42, 26, 9);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // body: rounded rect, ~36 x 20
  ctx.fillStyle = color;
  rr(ctx, -18, -10, 36, 20, 7);
  ctx.fill();
  ctx.strokeStyle = shade(color, -0.45);
  ctx.lineWidth = 2;
  rr(ctx, -18, -10, 36, 20, 7);
  ctx.stroke();

  // nose highlight + hood line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  rr(ctx, 8, -8, 9, 16, 4);
  ctx.fill();

  // rear spoiler
  ctx.fillStyle = shade(color, -0.55);
  rr(ctx, -19, -12, 5, 24, 2);
  ctx.fill();

  // cockpit + windshield
  ctx.fillStyle = 'rgba(16, 20, 28, 0.88)';
  rr(ctx, -5, -7, 11, 14, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(140, 190, 220, 0.75)';
  rr(ctx, 6, -6, 4, 12, 2);
  ctx.fill();

  // headlights: two pale dots at the front
  ctx.fillStyle = '#fff6c9';
  ctx.beginPath();
  ctx.arc(17, -6, 1.8, 0, Math.PI * 2);
  ctx.arc(17, 6, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // race number on the roof
  if (car.number != null) {
    text(ctx, String(car.number), -1, 4.5, 11, '#ffffff', 800, 'center', 'middle');
  }
  ctx.restore();

  // "YOU" tag above the player car (screen-aligned, world space)
  if (isPlayer) {
    ctx.font = '800 12px ' + FONT;
    const w = ctx.measureText('YOU').width + 12;
    pill(ctx, car.x - w / 2, car.y - 44, w, 18, 'rgba(20, 16, 8, 0.78)');
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.5;
    rr(ctx, car.x - w / 2, car.y - 44, w, 18, 9);
    ctx.stroke();
    text(ctx, 'YOU', car.x, car.y - 31, 12, GOLD, 800, 'center', 'middle');
  }
}

// --------------------------------------------------------------------- HUD
function drawHUD(ctx, state) {
  const race = state.race || {};
  const player = state.player || (state.cars && state.cars[0]) || {};
  const cars = state.cars || [];
  const mode = state.mode;

  if (mode === 'title') return;

  // --- top-left: LAP + position
  const lap = race.lap || 1;
  pill(ctx, 18, 16, 190, 86);
  text(ctx, 'LAP ' + lap + '/' + TOTAL_LAPS, 34, 52, 30, '#ffffff', 800);
  const pos = race.position || 1;
  const total = race.totalCars || cars.length || 6;
  text(ctx, ordinal(pos) + ' / ' + total, 34, 84, 22, GOLD, 800);

  // --- top-right: speed + speed bar. Everything is right-aligned inside
  //     the panel (panel right edge 1262 = 18px off the canvas edge) and
  //     the unit width is measured, so no text can cross the canvas edge.
  let kmh = 0;
  try { kmh = Math.round(speedKmh(player) || 0); } catch (e) { kmh = Math.round((player.speed || 0) * 0.36); }
  const spX = CANVAS_W - 218, spW = 200; // panel: x 1062..1262
  pill(ctx, spX, 16, spW, 86);
  const unitRight = spX + spW - 16; // 1246
  ctx.font = '700 16px ' + FONT;
  const unitW = ctx.measureText('km/h').width;
  text(ctx, String(kmh), unitRight - unitW - 10, 62, 40, '#ffffff', 800, 'right');
  text(ctx, 'km/h', unitRight, 62, 16, '#cfc8bd', 700, 'right');
  const speedFrac = clamp(kmh / 300, 0, 1);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  rr(ctx, spX + 16, 78, spW - 32, 10, 5);
  ctx.fill();
  ctx.fillStyle = speedFrac > 0.85 ? '#ff5a3c' : GOLD;
  rr(ctx, spX + 16, 78, Math.max(10, (spW - 32) * speedFrac), 10, 5);
  ctx.fill();

  // --- top-centre: race time + best lap
  pill(ctx, CANVAS_W / 2 - 105, 16, 210, 64);
  text(ctx, fmtTime(race.raceTimeMs || 0), CANVAS_W / 2, 44, 26, '#ffffff', 800, 'center');
  text(ctx, 'BEST ' + fmtTime(race.bestLapMs), CANVAS_W / 2, 68, 14, GOLD, 700, 'center');

  // --- boost meter, bottom-centre
  const boost = clamp(player.boost == null ? 0 : player.boost, 0, 1);
  pill(ctx, CANVAS_W / 2 - 170, CANVAS_H - 52, 340, 36);
  text(ctx, 'BOOST — SHIFT', CANVAS_W / 2, CANVAS_H - 36, 13, '#cfc8bd', 700, 'center');
  ctx.fillStyle = 'rgba(255, 255, 255, 0.20)';
  rr(ctx, CANVAS_W / 2 - 156, CANVAS_H - 30, 312, 12, 6);
  ctx.fill();
  if (boost > 0.01) {
    ctx.fillStyle = player.boosting ? '#ffd964' : GOLD;
    if (player.boosting) { ctx.shadowColor = GOLD; ctx.shadowBlur = 12; }
    rr(ctx, CANVAS_W / 2 - 156, CANVAS_H - 30, Math.max(12, 312 * boost), 12, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // --- minimap, bottom-right
  drawMinimap(ctx, state);

  // --- position tower, right edge
  drawTower(ctx, state);

  // --- mute indicator
  if (state.muted) {
    pill(ctx, 18, CANVAS_H - 52, 118, 36);
    text(ctx, 'MUTED (M)', 77, CANVAS_H - 28, 14, '#ffffff', 700, 'center', 'middle');
  }

  // --- countdown lights / GO
  if (mode === 'countdown') {
    const cd = race.countdown;
    const cy = CANVAS_H / 2 - 40;
    const cx = CANVAS_W / 2;
    if (cd > 0) {
      const lit = clamp(4 - cd, 1, 3);
      for (let i = 0; i < 3; i++) {
        const x = cx + (i - 1) * 84;
        ctx.beginPath();
        ctx.arc(x, cy, 30, 0, Math.PI * 2);
        ctx.fillStyle = i < lit ? '#ff2e2e' : 'rgba(20, 10, 10, 0.75)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 3;
        ctx.stroke();
        if (i < lit) { ctx.shadowColor = '#ff2e2e'; ctx.shadowBlur = 24; ctx.fill(); ctx.shadowBlur = 0; }
      }
      text(ctx, String(cd), cx, cy + 84, 44, '#ffffff', 800, 'center');
    } else {
      text(ctx, 'GO!', cx, cy + 10, 92, '#58e06a', 800, 'center', 'middle');
    }
  } else if (mode === 'race' && (race.raceTimeMs || 0) < 900) {
    text(ctx, 'GO!', CANVAS_W / 2, CANVAS_H / 2 - 40, 92, '#58e06a', 800, 'center', 'middle');
  }

  // --- pause overlay
  if (mode === 'paused') {
    ctx.fillStyle = 'rgba(10, 8, 20, 0.55)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    text(ctx, 'PAUSED', CANVAS_W / 2, CANVAS_H / 2 - 10, 64, '#ffffff', 800, 'center', 'middle');
    text(ctx, 'P to resume  ·  R to restart  ·  M to mute', CANVAS_W / 2, CANVAS_H / 2 + 44, 20, GOLD, 700, 'center', 'middle');
  }
}

function drawMinimap(ctx, state) {
  const cars = state.cars || [];
  const MW = 200, MH = 130;
  const x0 = CANVAS_W - MW - 18, y0 = CANVAS_H - MH - 18;
  pill(ctx, x0, y0, MW, MH, 'rgba(10, 10, 18, 0.66)');
  if (SAMPLES.length < 3) return;
  const pad = 12;
  const w = BOUNDS.maxX - BOUNDS.minX || 1;
  const h = BOUNDS.maxY - BOUNDS.minY || 1;
  const sc = Math.min((MW - pad * 2) / w, (MH - pad * 2) / h);
  const ox = x0 + (MW - w * sc) / 2;
  const oy = y0 + (MH - h * sc) / 2;
  const mx = (x) => ox + (x - BOUNDS.minX) * sc;
  const my = (y) => oy + (y - BOUNDS.minY) * sc;
  // sea tint in the east corner of the minimap
  ctx.fillStyle = 'rgba(22, 107, 122, 0.55)';
  const seaMapX = mx(SEA_X);
  if (seaMapX < x0 + MW) {
    ctx.fillRect(Math.max(seaMapX, x0), y0, x0 + MW - Math.max(seaMapX, x0), MH);
  }
  // circuit shape
  ctx.strokeStyle = '#f4f2ea';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < SAMPLES.length; i++) {
    const s = SAMPLES[i];
    if (i === 0) ctx.moveTo(mx(s.x), my(s.y));
    else ctx.lineTo(mx(s.x), my(s.y));
  }
  ctx.closePath();
  ctx.stroke();
  // start line tick
  const start = sampleAt(0);
  if (start) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mx(start.x) - 5, my(start.y));
    ctx.lineTo(mx(start.x) + 5, my(start.y));
    ctx.stroke();
  }
  // car dots
  for (const car of cars) {
    if (car.x == null) continue;
    ctx.beginPath();
    ctx.arc(mx(car.x), my(car.y), car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = car.color || '#ffffff';
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawTower(ctx, state) {
  const cars = state.cars || [];
  if (!cars.length) return;
  let ranked = cars;
  try { ranked = rankCars(cars) || cars; } catch (e) { ranked = cars; }
  const W = 148, RH = 30;
  const x0 = CANVAS_W - W - 18;
  const y0 = 128;
  pill(ctx, x0, y0, W, RH * ranked.length + 16, 'rgba(10, 10, 18, 0.62)');
  for (let i = 0; i < ranked.length; i++) {
    const car = ranked[i];
    const y = y0 + 8 + i * RH;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(247, 183, 51, 0.85)';
      rr(ctx, x0 + 5, y, W - 10, RH - 4, 7);
      ctx.fill();
    }
    const name = (car.name || 'RACER').toUpperCase().slice(0, 8);
    text(ctx, (i + 1) + '  ' + name, x0 + 14, y + 18, 15, car.isPlayer ? INK : '#ffffff', 800);
  }
}

// ------------------------------------------------------- title & results
function drawTitle(ctx, state) {
  const race = state.race || {};
  // sunset sky
  const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  sky.addColorStop(0, '#2b1055');
  sky.addColorStop(0.38, '#7a2d5e');
  sky.addColorStop(0.62, '#e8734a');
  sky.addColorStop(0.8, '#f7b733');
  sky.addColorStop(1, '#f7b733');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  // low sun
  const sunX = CANVAS_W * 0.24, sunY = 330;
  const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
  glow.addColorStop(0, 'rgba(255, 236, 170, 0.95)');
  glow.addColorStop(0.35, 'rgba(247, 183, 51, 0.55)');
  glow.addColorStop(1, 'rgba(247, 183, 51, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#ffdf8a';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 46, 0, Math.PI * 2);
  ctx.fill();
  // sea horizon
  const sea = ctx.createLinearGradient(0, 400, 0, 470);
  sea.addColorStop(0, '#166b7a');
  sea.addColorStop(1, '#0e4d5e');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 400, CANVAS_W, 70);
  ctx.strokeStyle = 'rgba(247, 183, 51, 0.7)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const y = 412 + i * 8;
    const len = 120 - i * 10;
    ctx.beginPath();
    ctx.moveTo(sunX - len / 2, y);
    ctx.lineTo(sunX + len / 2, y);
    ctx.stroke();
  }
  // circuit drawn small as art, over the lower half
  if (SAMPLES.length > 2) {
    const w = BOUNDS.maxX - BOUNDS.minX || 1;
    const h = BOUNDS.maxY - BOUNDS.minY || 1;
    const sc = Math.min(760 / w, 150 / h);
    const ox = CANVAS_W / 2 - (w * sc) / 2;
    const oy = 500 - (h * sc) / 2;
    ctx.strokeStyle = 'rgba(244, 242, 234, 0.9)';
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < SAMPLES.length; i++) {
      const s = SAMPLES[i];
      const x = ox + (s.x - BOUNDS.minX) * sc;
      const y = oy + (s.y - BOUNDS.minY) * sc;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = '#3a3d44';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  // title
  text(ctx, 'GOLDEN HOUR', CANVAS_W / 2, 108, 64, GOLD, 800, 'center');
  text(ctx, 'GRAND PRIX', CANVAS_W / 2, 172, 64, '#ffffff', 800, 'center');
  text(ctx, 'a sunset coastal circuit racer  ·  6 cars  ·  ' + TOTAL_LAPS + ' laps', CANVAS_W / 2, 214, 20, '#ffe9c4', 600, 'center');

  // 6-car grid preview
  const grid = [PLAYER].concat(RIVALS || []).slice(0, 6);
  const gy = 648;
  const gw = 150;
  const startX = CANVAS_W / 2 - ((grid.length - 1) * gw) / 2;
  for (let i = 0; i < grid.length; i++) {
    const def = grid[i] || {};
    const x = startX + i * gw;
    ctx.fillStyle = def.color || '#e2574c';
    rr(ctx, x - 26, gy - 9, 52, 18, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    rr(ctx, x - 26, gy - 9, 52, 18, 8);
    ctx.stroke();
    text(ctx, String(def.number != null ? def.number : i + 1), x, gy + 4, 11, '#ffffff', 800, 'center', 'middle');
    text(ctx, (def.name || 'RACER').toUpperCase(), x, gy + 30, 12, '#ffffff', 700, 'center');
  }

  // controls
  const blink = Math.floor((state.timeMs || 0) / 500) % 2 === 0;
  text(ctx, 'Arrows / WASD — drive      Space — drift      Shift — boost', CANVAS_W / 2, 262, 19, '#ffffff', 600, 'center');
  text(ctx, 'P — pause      M — mute      R — restart', CANVAS_W / 2, 292, 19, '#ffffff', 600, 'center');
  if (blink) text(ctx, 'Press ENTER to race', CANVAS_W / 2, 352, 30, '#ffffff', 800, 'center');
  if (race.bestLapMs) {
    text(ctx, 'Best lap this session: ' + fmtTime(race.bestLapMs), CANVAS_W / 2, 386, 16, GOLD, 700, 'center');
  }
}

function drawResults(ctx, state) {
  const race = state.race || {};
  const results = race.results || [];
  ctx.fillStyle = 'rgba(8, 6, 18, 0.72)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const PW = 680, PH = 500;
  const px = (CANVAS_W - PW) / 2, py = (CANVAS_H - PH) / 2;
  pill(ctx, px, py, PW, PH, 'rgba(16, 14, 26, 0.92)');
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  rr(ctx, px, py, PW, PH, 16);
  ctx.stroke();

  const pos = race.position || 1;
  const headline = pos === 1 ? 'YOU WIN!' : 'YOU FINISHED ' + ordinal(pos).toUpperCase() + '!';
  text(ctx, 'RACE COMPLETE', CANVAS_W / 2, py + 52, 22, GOLD, 800, 'center');
  text(ctx, headline, CANVAS_W / 2, py + 104, 44, '#ffffff', 800, 'center');

  const player = state.player || {};
  const totalMs = player.finishTime || race.raceTimeMs || 0;
  text(ctx, 'Total time  ' + fmtTime(totalMs) + '      Best lap  ' + fmtTime(race.bestLapMs), CANVAS_W / 2, py + 148, 19, '#cfc8bd', 700, 'center');

  // finishing order
  const rows = results.length ? results : (state.cars || []);
  const rowY0 = py + 178;
  for (let i = 0; i < rows.length; i++) {
    const car = rows[i];
    const y = rowY0 + i * 38;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(247, 183, 51, 0.22)';
      rr(ctx, px + 24, y - 4, PW - 48, 32, 8);
      ctx.fill();
    }
    const t = car.finishTime != null ? fmtTime(car.finishTime)
      : (i === 0 ? fmtTime(totalMs) : '+ ' + fmtTime((car.finishTime || totalMs) - totalMs));
    text(ctx, (i + 1) + '.', px + 48, y + 20, 19, GOLD, 800);
    text(ctx, (car.name || 'RACER').toUpperCase(), px + 92, y + 20, 19, car.isPlayer ? GOLD : '#ffffff', car.isPlayer ? 800 : 600);
    text(ctx, t, px + PW - 48, y + 20, 19, '#ffffff', 700, 'right');
  }
  text(ctx, 'Press R to race again', CANVAS_W / 2, py + PH - 28, 20, '#ffffff', 800, 'center');
}

// ------------------------------------------------------------------ entry
// Golden-hour light over the race view (screen space, drawn under the HUD
// so panels stay crisp): a faint warm wash from the west + a warm vignette.
function applyGoldenLight(ctx) {
  let wash = ctx.createLinearGradient(0, 0, CANVAS_W * 0.45, 0);
  wash.addColorStop(0, 'rgba(247, 183, 51, 0.07)');
  wash.addColorStop(1, 'rgba(247, 183, 51, 0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const vg = ctx.createRadialGradient(
    CANVAS_W / 2, CANVAS_H / 2, Math.min(CANVAS_W, CANVAS_H) * 0.42,
    CANVAS_W / 2, CANVAS_H / 2, Math.max(CANVAS_W, CANVAS_H) * 0.72);
  vg.addColorStop(0, 'rgba(214, 120, 40, 0)');
  vg.addColorStop(0.7, 'rgba(214, 120, 40, 0.03)');
  vg.addColorStop(1, 'rgba(214, 120, 40, 0.13)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

export function drawFrame(ctx, state) {
  if (!ctx || !state) return;
  const mode = state.mode || 'title';
  ctx.save();
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  if (mode === 'title') {
    drawTitle(ctx, state);
    ctx.restore();
    return;
  }

  // world (camera transform)
  const camera = state.camera || { x: 0, y: 0, zoom: 1, angle: 0 };
  ctx.save();
  ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
  ctx.scale(camera.zoom || 1, camera.zoom || 1);
  if (camera.angle) ctx.rotate(-camera.angle);
  ctx.translate(-camera.x, -camera.y);
  drawWorld(ctx, state, camera);
  ctx.restore();

  // Golden-hour light over the race view (under the HUD, so panels stay crisp).
  applyGoldenLight(ctx);

  // HUD + overlays (screen space)
  drawHUD(ctx, state);
  if (mode === 'finish') drawResults(ctx, state);

  ctx.restore();
}
