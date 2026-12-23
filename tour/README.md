# 3D tour

`npm run tour`, then open http://localhost:8137/tour/ (add `#network` for the city).

- `story.mjs`: turns a recorded run from `results/guard-llm.jsonl` into a timeline. Pure and tested.
- `worm.mjs`: the study's graph, gating and outbreak rule, plus who infected whom. Tested against `src/network/sim.mjs`.
- `campus.mjs`, `city.mjs`: the 3D models, all built in code. `main.mjs`: camera, light and controls.
- `vendor/three/`: unmodified files from three.js 0.188.0 (MIT, licence included). Nothing loads from the internet.

What is real: the calls, the reasons for holding, the outcomes and the answers. What is illustration: the places, the people and the travel times. If you choose differently from the recorded reviewer, the page says that no recorded answer exists.
