// The network study as a city: the same graph generator, gating rules and outbreak rule as
// src/network, plus a record of who infected whom so the spread can be drawn.
import { rng, configurationModel, powerLawDegrees } from "../src/network/graphs.mjs";
import { STRATEGIES, measure } from "../src/network/sim.mjs";

export const T = 0.561; // measured for Qwen2.5 7B, results/llm-transmission-qwen2.5-7b.md

export const makeNetwork = (N, seed = 7) => { const r = rng(seed); return configurationModel(powerLawDegrees(N, 2.5, 2, Math.floor(Math.sqrt(N) * 2), r), r); };
export const makeGate = (adj, strategy, share, seed = 11) => STRATEGIES[strategy](adj, share, rng(seed));
export const chance = (adj, gate, runs = 400, seed = 23) => measure(adj, gate, T, runs, rng(seed));

// Same rule and same random-number order as outbreak() in src/network/sim.mjs.
export function trace(adj, gate, start, rand, t = T) {
  const generation = new Int16Array(adj.length).fill(-1), links = [], queue = [start];
  generation[start] = 0;
  for (let h = 0; h < queue.length; h++) {
    const u = queue[h];
    if (gate[u]) continue;
    for (const v of adj[u]) if (generation[v] < 0 && rand() < t) { generation[v] = generation[u] + 1; links.push([u, v]); queue.push(v); }
  }
  return { generation, links, reached: queue.length, last: generation[queue[queue.length - 1]] };
}
