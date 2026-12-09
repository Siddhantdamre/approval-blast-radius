import { test } from "node:test";
import assert from "node:assert/strict";
import { degreeStats, R, burden, outbreakProbability, finalSize, criticalBurden } from "../src/network/theory.mjs";
import { worstCase, writeShare, nodeShare, measure, STRATEGIES } from "../src/network/sim.mjs";
import { rng, configurationModel, poissonDegrees, degreesOf } from "../src/network/graphs.mjs";

const fromEdges = (N, edges) => {
  const l = Array.from({ length: N }, () => []);
  for (const [a, b] of edges) { l[a].push(b); l[b].push(a); }
  return l.map((x) => Int32Array.from(x));
};

test("3-regular, no gates: R = T(k-1) = 2T, so the threshold is T = 1/2 (hand computed)", () => {
  const st = degreeStats([3, 3, 3, 3], null);
  assert.equal(R(st, 0.5), 1);
  assert.equal(R(st, 0.25), 0.5);
  assert.ok(outbreakProbability(st, 0.4) < 1e-9); // subcritical: no giant outbreak
  assert.ok(outbreakProbability(st, 0.8) > 0.5);
});

test("critical random write burden for k-regular is 1 - 1/(T(k-1)) (hand computed: k=5, T=0.5 -> 1/2)", () => {
  const st = degreeStats(new Array(10).fill(5), null);
  const c = criticalBurden(st, 0.5);
  assert.ok(Math.abs(c.random.writes - 0.5) < 1e-12);
  assert.ok(Math.abs(c.targeted.writes - 0.5) < 1e-12); // all degrees equal: targeting cannot help
});

test("burden counts writes, not agents: a star's hub is 1 agent of 5 but half of all writes", () => {
  const star = fromEdges(5, [[0, 1], [0, 2], [0, 3], [0, 4]]);
  const gate = Uint8Array.from([1, 0, 0, 0, 0]);
  assert.equal(writeShare(star, gate), 0.5);
  assert.equal(nodeShare(gate), 0.2);
  const b = burden(degreeStats(degreesOf(star), gate));
  assert.equal(b.writes, 0.5);
  assert.ok(Math.abs(b.nodes - 0.2) < 1e-12);
});

test("with uniform T and no gates, P(outbreak) equals final size (SIR symmetry)", () => {
  const st = degreeStats(poissonDegrees(5000, 4, rng(3)), null);
  for (const T of [0.4, 0.6, 0.9]) assert.ok(Math.abs(outbreakProbability(st, T) - finalSize(st, T)) < 1e-9);
});

test("gating breaks that symmetry: gated agents get infected but cannot seed an outbreak", () => {
  const deg = poissonDegrees(5000, 4, rng(3));
  const gate = Uint8Array.from(deg.map((_, i) => (i % 4 === 0 ? 1 : 0)));
  const st = degreeStats(deg, gate);
  assert.ok(finalSize(st, 0.7) > outbreakProbability(st, 0.7));
});

test("worst case on a path 0-1-2-3-4 with agent 2 gated: {0,1} plus 2 = 3 agents (hand computed)", () => {
  const path = fromEdges(5, [[0, 1], [1, 2], [2, 3], [3, 4]]);
  assert.equal(worstCase(path, Uint8Array.from([0, 0, 1, 0, 0])), 3);
  assert.equal(worstCase(path, new Uint8Array(5)), 5);
  assert.equal(worstCase(path, Uint8Array.from([1, 1, 1, 1, 1])), 1);
});

test("worst case: gating the hub of a star caps any worm at leaf + hub = 2", () => {
  const star = fromEdges(5, [[0, 1], [0, 2], [0, 3], [0, 4]]);
  assert.equal(worstCase(star, Uint8Array.from([1, 0, 0, 0, 0])), 2);
});

test("theory matches simulation on a random graph within 5 points (seeded, so deterministic)", () => {
  const adj = configurationModel(poissonDegrees(6000, 5, rng(5)), rng(6));
  const deg = degreesOf(adj);
  for (const f of [0, 0.3]) {
    const gate = STRATEGIES.random(adj, f, rng(9));
    const th = outbreakProbability(degreeStats(deg, gate), 0.35);
    const sim = measure(adj, gate, 0.35, 600, rng(10)).pOutbreak;
    assert.ok(Math.abs(th - sim) < 0.05, `f=${f}: theory ${th} vs sim ${sim}`);
  }
});

test("degree targeting needs a smaller write budget than random gating on a heterogeneous graph", () => {
  const deg = [...new Array(900).fill(2), ...new Array(100).fill(30)];
  const c = criticalBurden(degreeStats(deg, null), 0.3);
  assert.ok(c.targeted.writes < c.random.writes);
});
