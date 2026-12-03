[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/JayZoo01/racing-game-20261202/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/JayZoo01/racing-game-20261202/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# Golden Hour Grand Prix

A sunset coastal circuit racer. Six cars race three laps around a seaside
track at golden hour — drift through the corners to keep your speed, hit
the boost pads on the straights, and mind the checkpoints: cutting a
corner costs you the lap. Warm low sun, long shadows, and the sea beside
the road all the way round.

## How to play

- **Steer / accelerate / brake** — arrow keys or WASD.
- **Drift** — Space. Hold it through a corner to slide and keep speed;
  drifting builds boost.
- **Boost** — Shift. Spend your boost meter for a burst of speed.
- **P** pause · **M** mute · **R** restart · **Enter** start the race.

Three laps against five AI rivals. Checkpoints around the circuit must be
passed in order, so cutting across the infield never counts. Glowing boost
pads on the straights give a free burst, and running off the track onto
the sand slows you down. First across the line after lap three wins.

## Running it

Serve `game/` with any static server and open `index.html` in a desktop
browser — the game makes no network requests and needs no build step:

```
node serve.ts
```

then open http://localhost:8080

## Screenshot modes

For taking screenshots, the game accepts `?shot=title`, `?shot=play`
(a fixed mid-race scene), `?shot=drift` (a drift through a corner) or
`?shot=finish` (a sample results screen). Add `&seed=1` for the exact
scene used in the submitted screenshots. With no parameter it starts on
the normal title screen.

## Files

- `game/index.html` — the page, a 1280×720 canvas and nothing else
- `game/src/config.js` — tuning, palette, track layout, seeded random
- `game/src/audio.js` — synthesized WebAudio engine hum and sound effects
- `game/src/input.js` — keyboard state
- `game/src/track.js` — circuit definition, checkpoints, boost pads, off-track checks
- `game/src/cars.js` — player and AI cars: physics, drifting, boost
- `game/src/render.js` — all canvas drawing: coast, track, cars, HUD, screens
- `game/src/game.js` — state machine, laps, checkpoints, positions, main loop
- `game/src/shots.js` — fixed screenshot scenes for `?shot=`
- `game/src/main.js` — entry point: canvas sizing and loop start
- `main.ts` — the hand-in program: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` with the vendored make.fun library
- `serve.ts` — a tiny static server for local play-testing on port 8080
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
