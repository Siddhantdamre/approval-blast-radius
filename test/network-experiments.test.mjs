import { test } from "node:test";
import assert from "node:assert/strict";
import { stats, R, P, S, tArray, minRejection, measureT } from "../src/network/hetero.mjs";
import { degreeStats, outbreakProbability, finalSize } from "../src/network/theory.mjs";
import { adaptiveOrder, gateFromOrder } from "../src/network/placement.mjs";
import { rng, configurationModel, poissonDegrees, degreesOf } from "../src/network/graphs.mjs";
import { STRATEGIES, worstCase } from "../src/network/sim.mjs";

const fromEdges = (N, edges) => {
  const l = Array.from({ length: N }, () => []);
  for (const [a, b] of edges) { l[a].push(b); l[b].push(a); }
  return l.map((x) => Int32Array.from(x));
};

test("perfect reviewers (r = 1): heterogeneous theory equals the gated theory exactly", () => {
  const deg = poissonDegrees(4000, 5, rng(2));
  const gate = Uint8Array.from(deg.map((_, i) => (i % 3 === 0 ? 1 : 0)));
  const a = stats(deg, tArray(gate, 0.4, 1));
  const b = degreeStats(deg, gate);
  assert.ok(Math.abs(P(a) - outbreakProbability(b, 0.4)) < 1e-9);
  assert.ok(Math.abs(S(a) - finalSize(b, 0.4)) < 1e-9);
});

test("imperfect reviewers: 3-regular, all gated, T = 0.5, r = 0.5 gives R = 0.5 * 0.5 * 2 = 0.5 (hand computed)", () => {
  const deg = [3, 3, 3, 3];
  assert.equal(R(stats(deg, tArray(Uint8Array.from([1, 1, 1, 1]), 0.5, 0.5))), 0.5);
});

test("rejection floor: k-regular k = 5, T = 0.5 -> r_min = 1 - 1/(0.5 * 4) = 0.5 (hand computed)", () => {
  assert.ok(Math.abs(minRejection(new Array(10).fill(5), 0.5) - 0.5) < 1e-12);
  assert.equal(minRejection(new Array(10).fill(2), 0.5), 0); // k = 2 can never be supercritical
});

test("below the rejection floor, gating every agent still leaves a giant outbreak (theory and simulation)", () => {
  const adj = configurationModel(poissonDegrees(6000, 8, rng(4)), rng(5));
  const deg = degreesOf(adj);
  const rmin = minRejection(deg, 0.5);
  const all = new Uint8Array(adj.length).fill(1);
  const below = tArray(all, 0.5, rmin - 0.15);
  const above = tArray(all, 0.5, Math.min(1, rmin + 0.15));
  assert.ok(P(stats(deg, below)) > 0.1);
  assert.ok(measureT(adj, below, 300, rng(6)).pOutbreak > 0.1);
  assert.ok(P(stats(deg, above)) < 1e-6);
  assert.ok(measureT(adj, above, 300, rng(6)).pOutbreak < 0.02);
});

test("collective influence picks the centre of a path first (CI_1: node 2 scores 1*(1+1) = 2, hand computed)", () => {
  const path = fromEdges(5, [[0, 1], [1, 2], [2, 3], [3, 4]]);
  assert.equal(adaptiveOrder(path, { l: 1, batch: 1 })[0], 2);
});

test("per-write budget: gateFromOrder stops once the share of writes is reached", () => {
  const star = fromEdges(5, [[0, 1], [0, 2], [0, 3], [0, 4]]);
  const gate = gateFromOrder(star, [0, 1, 2, 3, 4], 0.5);
  assert.deepEqual([...gate], [1, 0, 0, 0, 0]);
  assert.equal(worstCase(star, gate), 2);
});

test("CI placement beats degree order on a random graph at a write budget near the transition", () => {
  const adj = configurationModel(poissonDegrees(4000, 6, rng(8)), rng(9));
  const byDeg = [...adj.keys()].sort((a, b) => adj[b].length - adj[a].length);
  const f = 0.6;
  const wcDeg = worstCase(adj, gateFromOrder(adj, byDeg, f));
  const wcCI = worstCase(adj, gateFromOrder(adj, adaptiveOrder(adj, { l: 2 }), f));
  assert.ok(wcCI < wcDeg, `CI ${wcCI} vs degree ${wcDeg}`);
});
