# First Steps

A four-legged robot learns to walk in a physics simulation, live in your browser.

**Play:** https://kartikey54.github.io/first-steps/

Nobody wrote the gait. The robot's brain is 33 numbers that drive 8 joint motors (one rhythm, plus an offset, swing, timing and balance reflex per joint). Evolution does the rest: every generation tries 48 brains for 10 simulated seconds, and the 10 that walk furthest, without tipping over or dragging their belly, become the parents of the next generation.

- **Evolution race:** six generations from one training run (0 to 149) start side by side. Generation 0 flails; generation 149 walks more than 8 m in 10 s.
- **Train from scratch:** a Web Worker runs the same evolution from a random seed, about one generation a second, and the newest champion walks next to its generation-0 ancestor.
- **Shove:** push the robots sideways. They never trained for pushes, but the evolved gaits stumble and keep walking.

## How it works

- Physics: [Rapier](https://rapier.rs) (WASM), 60 Hz, position-controlled revolute joints with limits. The same deterministic code runs offline in Node (`train.mjs`) and in the browser, so the replayed champions are exact.
- Learning: cross-entropy method (population 48, elite 10, log-weighted mean, per-parameter sigma). Fitness = distance - drift - fall penalty - belly-drag penalty - tilt penalty.
- Rendering: Three.js, one shadowed sun, footprints from foot contacts, live fitness chart.
- Robot body: generated with [Meshy](https://www.meshy.ai) (image to 3D), simplified and fitted to the physics torso by `tools/bake-robot.mjs`.

## Run locally

    npm install
    node train.mjs 150 23 public/training.json   # optional, about 3 minutes
    node build.mjs
    npx serve docs

## Credits

- Robot body model generated with Meshy (meshy.ai), CC BY 4.0.
- Code: MIT, Kartikey Sharma. Built with help from Claude Code.
