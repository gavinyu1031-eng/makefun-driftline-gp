# Driftline GP 🏎️

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/gavinyu1031-eng/makefun-driftline-gp/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/gavinyu1031-eng/makefun-driftline-gp/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![No build step](https://img.shields.io/badge/build-none%20(static%20files)-brightgreen)](#run-it)
[![Offline](https://img.shields.io/badge/network-none-lightgrey)](#run-it)

**Eight karts. Three circuits. One very rude shortcut on each.**
A complete top-down kart racer in plain HTML5 canvas — drift-boost through
corners, grab item boxes, and fight seven named rivals over three laps.

![Mid-pack on Harbourlight Circuit, seeker shell ready](screenshots/1-race.jpg)
![Neon Mile at midnight](screenshots/3-neon.jpg)

## The racing

- **Three circuits**, each with its own theme and a signed dirt shortcut
  (dashed on the minimap, if you look): sunny **Harbourlight Circuit**,
  midnight **Neon Mile** with glowing kerbs, and sunset
  **Canyon Switchback**.
- **Drift with intent**: hold `SHIFT` and steer through a corner to charge
  a three-tier boost (blue → orange → purple), release to fire it. Smoke,
  skid audio and a charge meter sell every slide.
- **Items that create comebacks**: 🔥 Turbo Can, 🫧 Bubble Shield,
  🛢️ Oil Slick, 🐚 Seeker Shell (homes on the kart ahead) and the
  ☄️ Comet Star. Loot is weighted by position — leaders get defence,
  trailers get artillery — and the AI uses everything it picks up.
- **Boost pads, off-road slowdown, barrier scrapes** that slide you back
  into the race, wrong-way warnings, live standings, minimap, lap/best-lap
  timing and a results table with gaps.
- **Seven rivals** (Pip, Marlo, June, Vega, Otto, Sable, Rook) with
  individual skill and aggression, racing-line following, corner braking,
  overtaking lane shifts, shortcut dives, occasional mistakes and mild
  rubber-banding. Three difficulties: Rookie, Pro, Turbo.
- A hit spins you **exactly once**, then control returns — no chain-stuns.
- Synthesised WebAudio throughout: engine hum that tracks your speed, skid
  noise, countdown beeps, item jingles, boost whooshes and a chiptune
  bassline. No audio files, no images, no network.

![Title screen over the attract-mode race](screenshots/2-title.jpg)
![Results table](screenshots/4-results.jpg)

## How to play

| Action | How |
|---|---|
| Drive | `↑ ↓ ← →` or `W A S D` |
| Drift | Hold `SHIFT` + steer, release for the boost |
| Use item | `SPACE` (grab a `?` box first) |
| Pause / mute | `P` or `ESC` / `M` |
| Restart | `R` |

Touch buttons appear on coarse pointers; a gamepad works too (stick to
steer, triggers to drive, bumpers to drift, X/Y for items).
Pick your circuit, rival difficulty and kart colour on the select screen.
Screenshot presets: `?shot=race`, `?shot=title`, `?shot=neon`,
`?shot=results`; `?demo` is attract mode, `?track=0|1|2&diff=0|1|2`
jumps straight into a race.

## What's inside

Plain static files, no build step, no library, no network requests. The
circuits are Catmull-Rom splines resampled into 720 centreline points;
progress is measured in those samples, so shortcuts advance honestly and
laps can't be faked. Scenery is pre-rendered per track to an offscreen
canvas; karts, items and HUD are drawn fresh each frame.

- `game/src/tracks.js` — circuit definitions, spline sampling, geometry
- `game/src/race.js` — simulation: physics, drifting, items, AI, laps
- `game/src/render.js` — track pre-render, karts, HUD, menu screens
- `game/src/input.js` — keyboard, touch and gamepad, unified
- `game/src/audio.js` — synthesised engine, effects and music
- `game/src/main.js` — screen state machine, fixed-timestep loop, camera
- `main.ts` — hands the entry in: copies `game/` + `screenshots/` to
  `/output`, writes `dossier.json`
- `vendor/makefun-game.ts` — the make.fun kit library, unchanged

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve `game/` with any static file server and open `index.html`.

Hand in the entry (outside the grader):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
