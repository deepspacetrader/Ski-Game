# Powder Line

### A Three.js skiing game featuring two racing modes and a terrain park

Ski, carve, race gates and throw tricks across an alpine resort. Ride the chairlift up, drop in, and chase the clock — or just session the park.

**Watch out for other skiers!**

**Play now: [https://ski-game-e8e14.web.app/](https://ski-game-e8e14.web.app/)**

## Features

- **Chairlift ride** — spawn on a working lift with animated chairs and passengers; hold forward to hop off early or upload at the bottom station
- **Downhill race** — timed race course with paired gates; missed gates add escalating time penalties (+1s, +2s, +3s…)
- **Slalom race** — a separate timed course near the top; blue gates = pass left, red = pass right, same escalating penalties
- **Terrain park** — half-pipe, jumps and grindable rails plus the lift cables themselves (jump the towers!)
- **Freestyle scoring** — grabs, spins, flips and rails feed a combo multiplier with a 5-second window between tricks; crash and you lose it
- **Randomized NPCs** — ~20 NPC skiers (5 course racers + randomized freerider groups that session near the top), snowfall, drifting cirrus clouds, dynamic sun
- **Crash physics** — tumbling ragdoll that inherits your speed and spin, then SPACE to get back up
- **Camera** — drag to orbit around your skier; it eases back to chase view on release
- **PWA** — installable on iPhone via Add to Home Screen, fullscreen standalone

## Controls

### Keyboard

| Input | Action |
|---|---|
| `W` / `S` | Ski forward (tuck) / brake & back up |
| `A` / `D` | Carve left / right |
| `SPACE` (hold) | Charge jump — release to pop; also gets you up after a crash |
| `W` / `S` (air) | Frontflip / backflip |
| `A` / `D` (air) | Spin |
| `Q` / `E` (air) | Cork roll left / right |
| `SHIFT` / `C` (air) | Nose grab / tail grab |
| `X` (air) | Ski cross |
| `SPACE` (on rail) | Hop off a grind |
| `A` / `D` (on rail) | Balance the grind |
| `R` | Restart / ride the lift again |
| `H` | Toggle help overlay |
| `M` | Mute audio |
| `ESC` | Leave the lift-station menu |

Click and drag on the game view to orbit the camera; release to snap back.

### Mobile (touch devices, small screens)

- **Left joystick** — steer; push up to tuck, down to brake
- **JUMP** — hold to charge, release to jump (also get-up)
- **L / R** — cork rolls · **NOS / TAIL** — grabs · **X** — ski cross
- **RESTART** (top-right) — same as `R`

## Running locally

```bash
bun install     # or npm install
bun dev         # serves the game on http://localhost:8931 (no build needed)
bun run build   # bundles js/ → dist/ (game.js + index.html + PWA assets)
```

`dist/` is fully self-contained — `dist/index.html` can be opened directly or deployed anywhere static.

## Project layout

```
js/
  main.js       bootstrap, game loop, HUD, input (keyboard + touch), camera
  player.js     ski physics, tricks, grinding, crashes
  terrain.js    procedural heightfield, trees, rocks, collision volumes
  parkdef.js    park layout: half-pipe, jumps, slalom course, race course
  park.js       park meshes (rails, jumps, pipe coping)
  gates.js      downhill course gates + start/finish arches
  slalom.js     slalom gate logic
  chairlift.js  lift cables, chairs, stations, tower collision
  actors.js     skier model builder, ragdoll, NPCs
  props.js      debris, snow spray, ski tracks
  snow.js       camera-following snowfall
  audio.js      WebAudio sound effects
vendor/         three.module.js (no build-time framework)
dist/           bundled output — deploy this folder
```

## Tips

- Tuck (`W`) + (`Space`) for max speed, but know that extreme speed adds drag, wobble and sketchy landings.
- Combo multiplier rewards linking tricks within ~5 seconds — style over speed.
