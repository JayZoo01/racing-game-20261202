// main.js — entry point for Golden Hour Grand Prix.
// Fixed 1280x720 canvas; no resize handling. ?shot=title|play|drift|finish
// renders a frozen screenshot scene, otherwise the normal title-first loop.
import { createGame } from './game.js';
import { input } from './input.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game');
const game = createGame(canvas);
input.attach();

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot === 'title' || shot === 'play' || shot === 'drift' || shot === 'finish') {
  const seed = Number(params.get('seed') || 1) || 1;
  applyShot(game, shot, seed);
  // Frozen state, but keep rendering via rAF so the frame stays live.
  const renderLoop = () => {
    game.render();
    requestAnimationFrame(renderLoop);
  };
  requestAnimationFrame(renderLoop);
} else {
  game.start();
}
